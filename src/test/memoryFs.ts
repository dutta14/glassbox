/**
 * In-memory stand-in for a FileSystemDirectoryHandle tree, shared by the
 * workspace tests and usable by any store test that needs nested folders.
 *
 * It models what the real API does and the stores depend on: nested
 * directories, async iteration, removeEntry, File objects that read as text or
 * bytes, a writable that only commits on close (an aborted or failed write
 * leaves the old bytes in place), isSameEntry and resolve.
 *
 * Every mutation is recorded so a test can assert that a read-only operation
 * wrote nothing, and failures can be injected: the next write, a quota error,
 * a revoked permission, an unreadable file.
 */

interface FileNode {
  kind: "file";
  name: string;
  data: Uint8Array<ArrayBuffer>;
  lastModified: number;
}
interface DirNode {
  kind: "directory";
  name: string;
  children: Map<string, FileNode | DirNode>;
}
type FsNode = FileNode | DirNode;

export interface FsMutation {
  op: "write" | "mkdir" | "create-file" | "remove";
  path: string;
}

type PathMatcher = string | RegExp | ((path: string) => boolean);

export interface FailureOptions {
  /** Which file paths the failure applies to. Default: every write. */
  match?: PathMatcher;
  error?: Error;
  /** How many writes fail before the rule is spent. Default 1. */
  times?: number;
  /** Fail while writing the data, or only when the file is closed. */
  stage?: "write" | "close";
}

export type PermissionDenial = "all" | "writes";

export interface MemoryFs {
  readonly root: FileSystemDirectoryHandle;
  /** Every directory creation, file creation, write and removal, in order. */
  readonly mutations: FsMutation[];
  clearMutations(): void;
  /** Paths written through createWritable, in order. */
  writes(): string[];
  /** Create a file (and any parent directories) without recording a mutation. */
  seed(path: string, contents: string | Uint8Array<ArrayBuffer>): void;
  seedDir(path: string): void;
  read(path: string): string | null;
  readBytes(path: string): Uint8Array<ArrayBuffer> | null;
  exists(path: string): boolean;
  /** Every file path under the root, sorted. */
  paths(): string[];
  /** Every file path mapped to its text, for before/after comparisons. */
  snapshot(): Record<string, string>;
  /** A handle for an existing directory, relative to the root. */
  dirAt(path: string): FileSystemDirectoryHandle;
  failNextWrite(error?: Error): void;
  failWrites(options?: FailureOptions): void;
  failQuota(options?: Omit<FailureOptions, "error">): void;
  failReads(match: PathMatcher, error?: Error): void;
  denyPermission(scope?: PermissionDenial): void;
  restorePermission(): void;
}

export const domError = (name: string, message: string): DOMException =>
  new DOMException(message, name);

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const matches = (matcher: PathMatcher | undefined, path: string): boolean => {
  if (matcher === undefined) return true;
  if (typeof matcher === "string") return path.includes(matcher);
  if (matcher instanceof RegExp) return matcher.test(path);
  return matcher(path);
};

const checkName = (name: string): void => {
  if (name === "" || name === "." || name === ".." || /[/\\]/.test(name)) {
    throw new TypeError(`Name is not allowed: ${JSON.stringify(name)}`);
  }
};

const toBytes = (
  data: unknown,
): Promise<Uint8Array<ArrayBuffer>> | Uint8Array<ArrayBuffer> => {
  if (typeof data === "string") return encoder.encode(data);
  if (data instanceof Blob) {
    return data.arrayBuffer().then((buffer) => new Uint8Array(buffer));
  }
  // jsdom and Node have separate ArrayBuffer classes, so instanceof is unreliable.
  if (Object.prototype.toString.call(data) === "[object ArrayBuffer]") {
    return new Uint8Array((data as ArrayBuffer).slice(0));
  }
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(
      data.buffer.slice(
        data.byteOffset,
        data.byteOffset + data.byteLength,
      ) as ArrayBuffer,
    );
  }
  throw new TypeError("Unsupported write payload");
};

interface Meta {
  fs: symbol;
  node: FsNode;
  segments: string[];
}

export const createMemoryFs = (name = "picked-folder"): MemoryFs => {
  const fsId = Symbol("memory-fs");
  const rootNode: DirNode = { kind: "directory", name, children: new Map() };
  const mutations: FsMutation[] = [];
  const meta = new WeakMap<object, Meta>();
  const handles = new WeakMap<FsNode, object>();

  interface FailureRule {
    options: FailureOptions;
    remaining: number;
  }
  const failures: FailureRule[] = [];
  const readFailures: { match: PathMatcher; error: Error }[] = [];
  let denial: PermissionDenial | null = null;

  const record = (op: FsMutation["op"], segments: string[]): void => {
    mutations.push({ op, path: segments.join("/") });
  };

  const guardRead = (): void => {
    if (denial === "all") {
      throw domError("NotAllowedError", "Permission to the folder was denied.");
    }
  };
  const guardWrite = (): void => {
    if (denial !== null) {
      throw domError("NotAllowedError", "Permission to write was denied.");
    }
  };

  const takeFailure = (
    stage: "write" | "close",
    path: string,
  ): Error | null => {
    for (const rule of failures) {
      if (rule.remaining <= 0) continue;
      if ((rule.options.stage ?? "write") !== stage) continue;
      if (!matches(rule.options.match, path)) continue;
      rule.remaining -= 1;
      return (
        rule.options.error ?? domError("InvalidStateError", "Write failed.")
      );
    }
    return null;
  };

  const walk = (path: string): FsNode | null => {
    let node: FsNode = rootNode;
    for (const part of path.split("/").filter((p) => p !== "")) {
      if (node.kind !== "directory") return null;
      const next: FsNode | undefined = node.children.get(part);
      if (!next) return null;
      node = next;
    }
    return node;
  };

  const seedDirNode = (path: string): DirNode => {
    let node: DirNode = rootNode;
    for (const part of path.split("/").filter((p) => p !== "")) {
      let next = node.children.get(part);
      if (!next) {
        next = { kind: "directory", name: part, children: new Map() };
        node.children.set(part, next);
      }
      if (next.kind !== "directory") throw new Error(`${path} crosses a file`);
      node = next;
    }
    return node;
  };

  const makeHandle = (node: FsNode, segments: string[]): object => {
    const cached = handles.get(node);
    if (cached) return cached;
    const handle =
      node.kind === "file"
        ? fileHandle(node, segments)
        : directoryHandle(node, segments);
    meta.set(handle, { fs: fsId, node, segments });
    handles.set(node, handle);
    return handle;
  };

  const sameEntry = (node: FsNode) => async (other: unknown) => {
    const m =
      typeof other === "object" && other !== null ? meta.get(other) : undefined;
    return m !== undefined && m.fs === fsId && m.node === node;
  };

  const permission = async (): Promise<PermissionState> =>
    denial === "all" ? "denied" : "granted";

  const fileHandle = (node: FileNode, segments: string[]): object => ({
    kind: "file" as const,
    name: node.name,
    isSameEntry: sameEntry(node),
    queryPermission: permission,
    requestPermission: permission,
    getFile: async (): Promise<File> => {
      guardRead();
      const path = segments.join("/");
      const failure = readFailures.find((f) => matches(f.match, path));
      if (failure) throw failure.error;
      return new File([node.data], node.name, {
        lastModified: node.lastModified,
      });
    },
    createWritable: async () => {
      guardWrite();
      const path = segments.join("/");
      record("write", segments);
      const chunks: Uint8Array<ArrayBuffer>[] = [];
      let broken: Error | null = null;
      let finished = false;
      const ensureOpen = (): void => {
        if (broken) throw broken;
        if (finished) throw new TypeError("The writable stream is closed.");
      };
      return {
        write: async (chunk: unknown): Promise<void> => {
          ensureOpen();
          const failure = takeFailure("write", path);
          if (failure) {
            broken = failure;
            throw failure;
          }
          const data =
            typeof chunk === "object" &&
            chunk !== null &&
            "type" in chunk &&
            chunk.type === "write" &&
            "data" in chunk
              ? chunk.data
              : chunk;
          chunks.push(await toBytes(data));
        },
        close: async (): Promise<void> => {
          ensureOpen();
          const failure = takeFailure("close", path);
          if (failure) {
            broken = failure;
            throw failure;
          }
          finished = true;
          const size = chunks.reduce((n, c) => n + c.byteLength, 0);
          const next = new Uint8Array(size);
          let offset = 0;
          for (const c of chunks) {
            next.set(c, offset);
            offset += c.byteLength;
          }
          node.data = next;
          node.lastModified = Date.now();
        },
        abort: async (): Promise<void> => {
          finished = true;
        },
      };
    },
  });

  const directoryHandle = (node: DirNode, segments: string[]): object => {
    const childSegments = (childName: string): string[] => [
      ...segments,
      childName,
    ];
    const children = (): FsNode[] => [...node.children.values()];

    return {
      kind: "directory" as const,
      name: node.name,
      isSameEntry: sameEntry(node),
      queryPermission: permission,
      requestPermission: permission,
      resolve: async (possible: unknown): Promise<string[] | null> => {
        guardRead();
        const m =
          typeof possible === "object" && possible !== null
            ? meta.get(possible)
            : undefined;
        if (!m || m.fs !== fsId) return null;
        if (m.segments.length < segments.length) return null;
        if (!segments.every((part, i) => m.segments[i] === part)) return null;
        return m.segments.slice(segments.length);
      },
      getFileHandle: async (
        childName: string,
        options?: { create?: boolean },
      ): Promise<object> => {
        guardRead();
        checkName(childName);
        let child = node.children.get(childName);
        if (child && child.kind !== "file") {
          throw domError("TypeMismatchError", `${childName} is a directory.`);
        }
        if (!child) {
          if (!options?.create) {
            throw domError("NotFoundError", `${childName} was not found.`);
          }
          guardWrite();
          child = {
            kind: "file",
            name: childName,
            data: new Uint8Array(0),
            lastModified: Date.now(),
          };
          node.children.set(childName, child);
          record("create-file", childSegments(childName));
        }
        return makeHandle(child, childSegments(childName));
      },
      getDirectoryHandle: async (
        childName: string,
        options?: { create?: boolean },
      ): Promise<object> => {
        guardRead();
        checkName(childName);
        let child = node.children.get(childName);
        if (child && child.kind !== "directory") {
          throw domError("TypeMismatchError", `${childName} is a file.`);
        }
        if (!child) {
          if (!options?.create) {
            throw domError("NotFoundError", `${childName} was not found.`);
          }
          guardWrite();
          child = { kind: "directory", name: childName, children: new Map() };
          node.children.set(childName, child);
          record("mkdir", childSegments(childName));
        }
        return makeHandle(child, childSegments(childName));
      },
      removeEntry: async (
        childName: string,
        options?: { recursive?: boolean },
      ): Promise<void> => {
        guardWrite();
        checkName(childName);
        const child = node.children.get(childName);
        if (!child) {
          throw domError("NotFoundError", `${childName} was not found.`);
        }
        if (
          child.kind === "directory" &&
          child.children.size > 0 &&
          !options?.recursive
        ) {
          throw domError(
            "InvalidModificationError",
            `${childName} is not empty.`,
          );
        }
        node.children.delete(childName);
        record("remove", childSegments(childName));
      },
      values: async function* () {
        guardRead();
        for (const child of children()) {
          yield makeHandle(child, childSegments(child.name));
        }
      },
      keys: async function* () {
        guardRead();
        for (const child of children()) yield child.name;
      },
      entries: async function* () {
        guardRead();
        for (const child of children()) {
          yield [child.name, makeHandle(child, childSegments(child.name))];
        }
      },
      [Symbol.asyncIterator]: async function* () {
        guardRead();
        for (const child of children()) {
          yield [child.name, makeHandle(child, childSegments(child.name))];
        }
      },
    };
  };

  const rootHandle = makeHandle(rootNode, []) as FileSystemDirectoryHandle;

  const allPaths = (node: DirNode, prefix: string[]): string[] => {
    const out: string[] = [];
    for (const child of node.children.values()) {
      const here = [...prefix, child.name];
      if (child.kind === "file") out.push(here.join("/"));
      else out.push(...allPaths(child, here));
    }
    return out;
  };

  const fileAt = (path: string): FileNode | null => {
    const node = walk(path);
    return node && node.kind === "file" ? node : null;
  };

  return {
    root: rootHandle,
    mutations,
    clearMutations: () => {
      mutations.length = 0;
    },
    writes: () => mutations.filter((m) => m.op === "write").map((m) => m.path),
    seed: (path, contents) => {
      const parts = path.split("/").filter((p) => p !== "");
      const fileName = parts.pop();
      if (!fileName) throw new Error("seed needs a file path");
      const dir = seedDirNode(parts.join("/"));
      dir.children.set(fileName, {
        kind: "file",
        name: fileName,
        data:
          typeof contents === "string" ? encoder.encode(contents) : contents,
        lastModified: Date.parse("2026-01-01T00:00:00.000Z"),
      });
    },
    seedDir: (path) => {
      seedDirNode(path);
    },
    read: (path) => {
      const file = fileAt(path);
      return file ? decoder.decode(file.data) : null;
    },
    readBytes: (path) => fileAt(path)?.data ?? null,
    exists: (path) => walk(path) !== null,
    paths: () => allPaths(rootNode, []).sort(),
    snapshot: () => {
      const out: Record<string, string> = {};
      for (const path of allPaths(rootNode, []).sort()) {
        out[path] = decoder.decode(fileAt(path)?.data ?? new Uint8Array(0));
      }
      return out;
    },
    dirAt: (path) => {
      const node = walk(path);
      if (!node || node.kind !== "directory")
        throw new Error(`${path} is not a directory`);
      return makeHandle(
        node,
        path.split("/").filter((p) => p !== ""),
      ) as FileSystemDirectoryHandle;
    },
    failNextWrite: (error) => {
      failures.push({ options: { error }, remaining: 1 });
    },
    failWrites: (options = {}) => {
      failures.push({ options, remaining: options.times ?? 1 });
    },
    failQuota: (options = {}) => {
      failures.push({
        options: {
          ...options,
          error: domError("QuotaExceededError", "The quota has been exceeded."),
        },
        remaining: options.times ?? 1,
      });
    },
    failReads: (
      match,
      error = domError("NotReadableError", "The file could not be read."),
    ) => {
      readFailures.push({ match, error });
    },
    denyPermission: (scope = "all") => {
      denial = scope;
    },
    restorePermission: () => {
      denial = null;
    },
  };
};
