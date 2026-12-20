import { describe, it, expect, vi, beforeEach } from "vitest";
import { createMemoryFs, domError } from "../test/memoryFs";
import {
  commitWithRetry,
  createFolderProvenanceStore,
  createLocalProvenanceStore,
  ProvenanceConflict,
  PROVENANCE_KEY,
  PROVENANCE_PATH,
  reconcilePending,
  TOMBSTONE_CAP,
  withTombstone,
  type ProvenanceStore,
} from "./store";
import { contentRevision } from "./evidence";
import {
  emptyProvenance,
  type ImportRecord,
  type ProvenanceDoc,
} from "./types";

const pendingRecord = (
  noteId: string,
  importedRevision: string,
  previous?: ImportRecord,
): ImportRecord => ({
  noteId,
  state: "pending",
  source: {
    path: `${noteId}.md`,
    name: `${noteId}.md`,
    size: 1,
    bytesFingerprint: `bytes-${noteId}`,
    fileModified: null,
  },
  importedAt: "2026-01-01T00:00:00.000Z",
  importedRevision,
  sourceDate: null,
  otherDates: [],
  titleOrigin: "file name",
  rawFrontMatter: null,
  metadataIssues: [],
  conversions: [],
  seenSourceFingerprints: [],
  authorship: {
    classification: "unknown",
    declaredAuthors: [],
    origin: "none",
    conflicts: [],
    quotation: null,
    metaRevision: 1,
  },
  ...(previous ? { previous } : {}),
});

const addRecord =
  (r: ImportRecord) =>
  (doc: ProvenanceDoc): ProvenanceDoc => ({
    ...doc,
    records: { ...doc.records, [r.noteId]: r },
  });

const behavesAsAStore = (
  name: string,
  make: () => {
    store: ProvenanceStore;
    corrupt: () => void;
    failQuota: () => void;
  },
) => {
  describe(name, () => {
    it("reads a missing document as empty at revision 0", async () => {
      const { store } = make();
      const doc = await store.load();
      expect(doc.revision).toBe(0);
      expect(doc.records).toEqual({});
    });

    it("increments the revision on every commit", async () => {
      const { store } = make();
      const one = await store.commit(0, addRecord(pendingRecord("a", "r")));
      expect(one.revision).toBe(1);
      const two = await store.commit(1, (d) => d);
      expect(two.revision).toBe(2);
      expect((await store.load()).records.a.noteId).toBe("a");
    });

    it("refuses a commit made against a stale revision", async () => {
      const { store } = make();
      await store.commit(0, (d) => d);
      await expect(store.commit(0, (d) => d)).rejects.toBeInstanceOf(
        ProvenanceConflict,
      );
    });

    it("throws on a malformed document rather than reading it as empty", async () => {
      const { store, corrupt } = make();
      corrupt();
      await expect(store.load()).rejects.toThrow(/couldn't be read/);
      await expect(store.commit(0, (d) => d)).rejects.toThrow();
    });

    it("rejects a commit the storage refuses for quota, leaving the old document", async () => {
      const { store, failQuota } = make();
      await store.commit(0, addRecord(pendingRecord("a", "r")));
      failQuota();
      await expect(
        store.commit(1, addRecord(pendingRecord("b", "r"))),
      ).rejects.toThrow();
      const doc = await store.load();
      expect(doc.revision).toBe(1);
      expect(doc.records.b).toBeUndefined();
    });

    it("keeps unknown keys on rewrite", async () => {
      const { store } = make();
      await store.commit(0, (d) => ({ ...d, futureField: { kept: true } }));
      const doc = await store.commit(1, (d) => d);
      expect(doc.futureField).toEqual({ kept: true });
    });

    it("caps tombstones, dropping the oldest", async () => {
      const { store } = make();
      const doc = await store.commit(0, (d) => ({
        ...d,
        tombstones: Array.from({ length: TOMBSTONE_CAP + 5 }, (_, i) => ({
          noteId: `n${i}`,
          revision: "r",
          metaRevision: 0,
          deletedAt: "2026-01-01T00:00:00.000Z",
        })),
      }));
      expect(doc.tombstones).toHaveLength(TOMBSTONE_CAP);
      expect(doc.tombstones[0].noteId).toBe("n5");
    });
  });
};

beforeEach(() => localStorage.clear());

behavesAsAStore("folder provenance store", () => {
  const fs = createMemoryFs();
  return {
    store: createFolderProvenanceStore(fs.root, "ws-1"),
    corrupt: () => fs.seed(PROVENANCE_PATH, "{not json"),
    failQuota: () => fs.failQuota(),
  };
});

behavesAsAStore("browser provenance store", () => {
  let quota = false;
  const storage: Storage = {
    get length() {
      return localStorage.length;
    },
    clear: () => localStorage.clear(),
    key: (i) => localStorage.key(i),
    getItem: (k) => localStorage.getItem(k),
    removeItem: (k) => localStorage.removeItem(k),
    setItem: (k, v) => {
      if (quota) {
        quota = false;
        throw domError("QuotaExceededError", "quota");
      }
      localStorage.setItem(k, v);
    },
  };
  return {
    store: createLocalProvenanceStore("browser-only", storage),
    corrupt: () => localStorage.setItem(PROVENANCE_KEY, "[]"),
    failQuota: () => {
      quota = true;
    },
  };
});

describe("folder provenance store", () => {
  it("writes only .glassbox/provenance.json", async () => {
    const fs = createMemoryFs();
    const store = createFolderProvenanceStore(fs.root, "ws-1");
    await store.commit(0, (d) => d);
    expect(fs.writes()).toEqual([PROVENANCE_PATH]);
    expect(JSON.parse(fs.read(PROVENANCE_PATH)!).workspaceId).toBe("ws-1");
  });

  it("rejects a commit when write permission is revoked", async () => {
    const fs = createMemoryFs();
    const store = createFolderProvenanceStore(fs.root);
    fs.denyPermission("writes");
    await expect(store.commit(0, (d) => d)).rejects.toMatchObject({
      name: "NotAllowedError",
    });
  });
});

describe("browser provenance store", () => {
  it("refuses a document stamped for another workspace", async () => {
    localStorage.setItem(
      PROVENANCE_KEY,
      JSON.stringify({ ...emptyProvenance("other"), revision: 3 }),
    );
    await expect(
      createLocalProvenanceStore("browser-only").load(),
    ).rejects.toThrow(/another workspace/);
  });
});

describe("commitWithRetry", () => {
  it("reloads and re-applies after a conflict", async () => {
    const fs = createMemoryFs();
    const store = createFolderProvenanceStore(fs.root);
    const stale = await store.load();
    // Another tab commits in between.
    await store.commit(0, addRecord(pendingRecord("other-tab", "r")));
    const doc = await commitWithRetry(
      store,
      addRecord(pendingRecord("mine", "r")),
      stale,
    );
    expect(doc.revision).toBe(2);
    expect(Object.keys(doc.records).sort()).toEqual(["mine", "other-tab"]);
  });

  it("gives up after three conflicting attempts", async () => {
    const store: ProvenanceStore = {
      kind: "local",
      load: async () => emptyProvenance(),
      commit: vi.fn(async () => {
        throw new ProvenanceConflict(0, 1);
      }),
    };
    await expect(commitWithRetry(store, (d) => d)).rejects.toBeInstanceOf(
      ProvenanceConflict,
    );
    expect(store.commit).toHaveBeenCalledTimes(3);
  });
});

describe("reconcilePending", () => {
  const note = { id: "a", title: "A", body: "Body" };
  const revision = contentRevision(note);

  it("marks a pending record saved when its note exists at the planned revision", () => {
    const doc = addRecord(pendingRecord("a", revision))(emptyProvenance());
    const next = reconcilePending(doc, new Map([["a", note]]));
    expect(next.records.a.state).toBe("saved");
  });

  it("leaves a pending record without a note pending", () => {
    const doc = addRecord(pendingRecord("a", revision))(emptyProvenance());
    expect(reconcilePending(doc, new Map())).toBe(doc);
  });

  it("restores the replaced record when a pending update never landed", () => {
    const previous = { ...pendingRecord("a", "old"), state: "saved" as const };
    const doc = addRecord(pendingRecord("a", "planned", previous))(
      emptyProvenance(),
    );
    const next = reconcilePending(doc, new Map([["a", note]]));
    expect(next.records.a).toEqual(previous);
  });
});

describe("withTombstone", () => {
  it("records the note's revision and metadata revision", () => {
    const doc = withTombstone(
      emptyProvenance(),
      { id: "a", title: "A", body: "B" },
      "t",
    );
    expect(doc.tombstones).toEqual([
      {
        noteId: "a",
        revision: contentRevision({ title: "A", body: "B" }),
        metaRevision: 0,
        deletedAt: "t",
      },
    ]);
  });
});
