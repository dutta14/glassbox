// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md (Integration, item 1)
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useStorageBackend } from "./useStorageBackend";
import * as workspaceDbModule from "../storage/workspaceDb";
import * as folderSupport from "../storage/folderSupport";
import { NOTES_KEY } from "../storage/notes";
import { createMemoryFs, domError, type MemoryFs } from "../test/memoryFs";
import {
  createMemoryWorkspaceDb,
  locationFor,
  type MemoryWorkspaceDb,
} from "../test/memoryWorkspaceDb";
import {
  note,
  setBrowserNotes,
  seedFolderNote,
} from "../test/workspaceFixtures";
import { MANIFEST_PATH } from "../workspace/manifest";
import { createManifest } from "../workspace/manifestWrite";
import { JOURNAL_PATH } from "../workspace/journal";
import { BROWSER_ONLY_WORKSPACE_ID } from "../workspace/identity";

/* The folder is a real in-memory directory, so what these tests assert about
   "nothing was written" is measured on the folder itself. Only the browser
   APIs the hook cannot reach in jsdom are stubbed. */

type PermissionHandle = {
  queryPermission: (o?: unknown) => Promise<PermissionState>;
  requestPermission: (o?: unknown) => Promise<PermissionState>;
};

const withPermission = (
  fs: MemoryFs,
  initial: PermissionState,
  onRequest: PermissionState = "granted",
): { requests: () => number } => {
  let current = initial;
  let requests = 0;
  const handle = fs.root as unknown as PermissionHandle;
  handle.queryPermission = async () => current;
  handle.requestPermission = async () => {
    requests += 1;
    current = onRequest;
    return onRequest;
  };
  return { requests: () => requests };
};

let db: MemoryWorkspaceDb;

/* The folder this browser remembers as current, as the registry holds it. */
const storeHandle = (fs: MemoryFs | null): void => {
  const entry = fs ? locationFor(fs.root) : null;
  db = createMemoryWorkspaceDb({
    locations: entry ? [entry] : [],
    current: entry?.entryId ?? null,
  });
  vi.spyOn(workspaceDbModule, "openWorkspaceDb").mockResolvedValue(db);
};

const committed = () => db.calls.filter((c) => c.startsWith("commitOpen"));

const withManifest = async (fs: MemoryFs): Promise<string> => {
  const manifest = await createManifest(fs.root, "Archive", {
    workspaceId: "ws-folder",
  });
  fs.clearMutations();
  return manifest.workspaceId;
};

const browserNotes = () => localStorage.getItem(NOTES_KEY);

describe("useStorageBackend", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.spyOn(folderSupport, "isFolderStoreSupported").mockReturnValue(true);
  });

  afterEach(() => {
    delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
  });

  describe("without a folder", () => {
    it("opens the Browser-only workspace when no folder was ever chosen", async () => {
      storeHandle(null);
      const { result } = renderHook(() => useStorageBackend());

      await waitFor(() => expect(result.current.store).not.toBeNull());

      expect(result.current.store?.label).toBe("Browser-only workspace");
      expect(result.current.scope?.workspaceId).toBe(BROWSER_ONLY_WORKSPACE_ID);
      expect(result.current.folderState).toBe("disconnected");
      expect(result.current.gate).toBeNull();
    });

    it("opens the Browser-only workspace when the browser has no folder support", async () => {
      vi.spyOn(folderSupport, "isFolderStoreSupported").mockReturnValue(false);
      storeHandle(null);
      const { result } = renderHook(() => useStorageBackend());

      await waitFor(() => expect(result.current.store).not.toBeNull());

      expect(result.current.folderState).toBe("unsupported");
    });

    it("gives notes, books and conversations the same backend", async () => {
      storeHandle(null);
      const { result } = renderHook(() => useStorageBackend());
      await waitFor(() => expect(result.current.store).not.toBeNull());

      expect(result.current.conversationStore?.kind).toBe("local");
      expect(result.current.bookStore?.kind).toBe("local");
    });
  });

  describe("a remembered folder", () => {
    it("opens a folder that has a valid manifest and nothing to adopt, writing nothing", async () => {
      const fs = createMemoryFs("Archive");
      const id = await withManifest(fs);
      withPermission(fs, "granted");
      storeHandle(fs);
      const { result } = renderHook(() => useStorageBackend());

      await waitFor(() => expect(result.current.store).not.toBeNull());

      expect(result.current.folderState).toBe("connected");
      expect(result.current.scope?.workspaceId).toBe(id);
      expect(result.current.store?.kind).toBe("folder");
      expect(result.current.conversationStore?.kind).toBe("folder");
      expect(result.current.bookStore?.kind).toBe("folder");
      expect(fs.mutations).toEqual([]);
    });

    it("shows the adoption review for a folder without a manifest and creates none", async () => {
      const fs = createMemoryFs("Archive");
      seedFolderNote(fs, note("n1", "Already here"));
      withPermission(fs, "granted");
      storeHandle(fs);
      const { result } = renderHook(() => useStorageBackend());

      await waitFor(() => expect(result.current.gate).not.toBeNull());

      expect(result.current.gate).toMatchObject({
        kind: "adoption",
        hasManifest: false,
        folderName: "Archive",
      });
      expect(result.current.store).toBeNull();
      expect(fs.exists(MANIFEST_PATH)).toBe(false);
      expect(fs.mutations).toEqual([]);
    });

    it("shows the review, and copies nothing, when the browser holds notes the writer has not decided about", async () => {
      const fs = createMemoryFs("Archive");
      await withManifest(fs);
      setBrowserNotes([note("b1", "Browser note")]);
      const before = browserNotes();
      withPermission(fs, "granted");
      storeHandle(fs);
      const { result } = renderHook(() => useStorageBackend());

      await waitFor(() => expect(result.current.gate).not.toBeNull());

      expect(result.current.gate).toMatchObject({
        kind: "adoption",
        hasManifest: true,
      });
      expect(result.current.store).toBeNull();
      expect(fs.paths().filter((p) => p.startsWith("notes/"))).toEqual([]);
      expect(browserNotes()).toBe(before);
    });

    it("offers to resume when an adoption journal was left paused", async () => {
      const fs = createMemoryFs("Archive");
      await withManifest(fs);
      fs.seed(
        JOURNAL_PATH,
        JSON.stringify({
          schema: 1,
          workspaceId: "ws-folder",
          startedAt: "2026-03-01T00:00:00.000Z",
          updatedAt: "2026-03-01T00:01:00.000Z",
          status: "paused",
          plan: {
            destinationWorkspaceId: "ws-folder",
            decisions: { "browser-notes": "adopt" },
            conflictResolutions: {},
          },
          inventory: [],
          backup: null,
          operations: [],
          accounting: { adopted: 0, deferred: 1, blocked: 0 },
        }),
      );
      withPermission(fs, "granted");
      storeHandle(fs);
      const { result } = renderHook(() => useStorageBackend());

      await waitFor(() => expect(result.current.gate).not.toBeNull());

      expect(result.current.gate).toMatchObject({ kind: "adoption" });
      expect(
        result.current.gate?.kind === "adoption" &&
          result.current.gate.journal?.status,
      ).toBe("paused");
      expect(result.current.store).toBeNull();
    });

    it.each([
      ["malformed", "{ not json", "malformed"],
      [
        "unsupported",
        JSON.stringify({ schema: 99, workspaceId: "x" }),
        "unsupported",
      ],
    ])(
      "stops on a %s manifest, leaves it as it was and never replaces it",
      async (_label, text, kind) => {
        const fs = createMemoryFs("Archive");
        fs.seed(MANIFEST_PATH, text);
        withPermission(fs, "granted");
        storeHandle(fs);
        const { result } = renderHook(() => useStorageBackend());

        await waitFor(() => expect(result.current.gate).not.toBeNull());

        expect(result.current.gate).toMatchObject({
          kind: "folder-problem",
          problem: { subject: "manifest", kind },
        });
        expect(result.current.store).toBeNull();
        expect(fs.read(MANIFEST_PATH)).toBe(text);
        expect(fs.mutations).toEqual([]);
      },
    );

    it("asks the writer to reconnect, without requesting permission, when permission has lapsed", async () => {
      const fs = createMemoryFs("Archive");
      await withManifest(fs);
      const permission = withPermission(fs, "prompt");
      storeHandle(fs);
      setBrowserNotes([note("b1", "Browser note")]);
      const { result } = renderHook(() => useStorageBackend());

      await waitFor(() => expect(result.current.gate).not.toBeNull());

      expect(result.current.gate).toEqual({
        kind: "unavailable",
        reason: "needs-reconnect",
        folderName: "Archive",
      });
      expect(result.current.folderState).toBe("needs-reconnect");
      expect(result.current.store).toBeNull();
      expect(permission.requests()).toBe(0);
    });

    it("does not fall back to the browser when permission was denied", async () => {
      const fs = createMemoryFs("Archive");
      await withManifest(fs);
      withPermission(fs, "denied");
      storeHandle(fs);
      const { result } = renderHook(() => useStorageBackend());

      await waitFor(() => expect(result.current.gate).not.toBeNull());

      expect(result.current.gate).toMatchObject({
        kind: "unavailable",
        reason: "denied",
      });
      expect(result.current.folderState).toBe("denied");
      expect(result.current.store).toBeNull();
    });

    it("reports a deleted folder, keeps the remembered handle and does not fall back to the browser", async () => {
      const fs = createMemoryFs("Archive");
      withPermission(fs, "granted");
      (fs.root as unknown as { values: () => unknown }).values = () => ({
        next: async () => {
          throw domError("NotFoundError", "The folder is gone.");
        },
      });
      storeHandle(fs);
      const { result } = renderHook(() => useStorageBackend());

      await waitFor(() => expect(result.current.gate).not.toBeNull());

      expect(result.current.gate).toEqual({
        kind: "unavailable",
        reason: "missing",
        folderName: "Archive",
      });
      expect(result.current.store).toBeNull();
      expect(db.locations.size).toBe(1);
      expect(db.current).not.toBeNull();
    });
  });

  describe("reconnectFolder", () => {
    it("requests permission, then opens the folder, without merging browser notes into it", async () => {
      const fs = createMemoryFs("Archive");
      await withManifest(fs);
      withPermission(fs, "prompt", "granted");
      storeHandle(fs);
      setBrowserNotes([note("b1", "Browser note")]);
      const before = browserNotes();
      localStorage.setItem(
        "glassbox.adoption-decisions.v1",
        JSON.stringify({}),
      );
      const { result } = renderHook(() => useStorageBackend());
      await waitFor(() =>
        expect(result.current.folderState).toBe("needs-reconnect"),
      );

      await act(async () => {
        await result.current.reconnectFolder();
      });

      // The undecided browser notes keep the folder behind the review.
      expect(result.current.gate).toMatchObject({ kind: "adoption" });
      expect(fs.paths().filter((p) => p.startsWith("notes/"))).toEqual([]);
      expect(browserNotes()).toBe(before);
    });

    it("opens a reconnected folder that has nothing to adopt", async () => {
      const fs = createMemoryFs("Archive");
      await withManifest(fs);
      withPermission(fs, "prompt", "granted");
      storeHandle(fs);
      const { result } = renderHook(() => useStorageBackend());
      await waitFor(() =>
        expect(result.current.folderState).toBe("needs-reconnect"),
      );

      await act(async () => {
        await result.current.reconnectFolder();
      });

      expect(result.current.folderState).toBe("connected");
      expect(result.current.store?.kind).toBe("folder");
      expect(result.current.gate).toBeNull();
    });

    it("stays on the reconnect screen and swaps no store when permission is denied", async () => {
      const fs = createMemoryFs("Archive");
      await withManifest(fs);
      withPermission(fs, "prompt", "denied");
      storeHandle(fs);
      const { result } = renderHook(() => useStorageBackend());
      await waitFor(() =>
        expect(result.current.folderState).toBe("needs-reconnect"),
      );

      await act(async () => {
        await result.current.reconnectFolder();
      });

      expect(result.current.folderState).toBe("denied");
      expect(result.current.store).toBeNull();
      expect(result.current.gate).toMatchObject({
        kind: "unavailable",
        reason: "denied",
      });
    });
  });

  describe("connectFolder", () => {
    it("reviews the chosen folder and neither saves it nor swaps stores until it is opened", async () => {
      storeHandle(null);
      const fs = createMemoryFs("Chosen");
      withPermission(fs, "granted");
      (window as { showDirectoryPicker?: unknown }).showDirectoryPicker = vi
        .fn()
        .mockResolvedValue(fs.root);
      const { result } = renderHook(() => useStorageBackend());
      await waitFor(() => expect(result.current.store).not.toBeNull());
      const browserStore = result.current.store;

      await act(async () => {
        await result.current.connectFolder();
      });

      expect(result.current.gate).toMatchObject({
        kind: "adoption",
        folderName: "Chosen",
      });
      expect(result.current.store).toBe(browserStore);
      expect(db.locations.size).toBe(0);
      expect(committed()).toEqual([]);
      expect(fs.mutations).toEqual([]);
    });

    it("saves the handle and opens the folder once the adoption review hands over", async () => {
      storeHandle(null);
      const fs = createMemoryFs("Chosen");
      withPermission(fs, "granted");
      (window as { showDirectoryPicker?: unknown }).showDirectoryPicker = vi
        .fn()
        .mockResolvedValue(fs.root);
      const { result } = renderHook(() => useStorageBackend());
      await waitFor(() => expect(result.current.store).not.toBeNull());
      await act(async () => {
        await result.current.connectFolder();
      });

      await act(async () => {
        await result.current.openAdoptedWorkspace("ws-new");
      });

      expect([...db.locations.values()]).toEqual([
        expect.objectContaining({ handle: fs.root, workspaceId: "ws-new" }),
      ]);
      expect(db.current).toBe([...db.locations.keys()][0]);
      expect(result.current.folderState).toBe("connected");
      expect(result.current.scope?.workspaceId).toBe("ws-new");
      expect(result.current.gate).toBeNull();
    });

    it("says nothing when the picker is dismissed", async () => {
      storeHandle(null);
      (window as { showDirectoryPicker?: unknown }).showDirectoryPicker = vi
        .fn()
        .mockRejectedValue(domError("AbortError", "dismissed"));
      const { result } = renderHook(() => useStorageBackend());
      await waitFor(() => expect(result.current.store).not.toBeNull());

      await act(async () => {
        await result.current.connectFolder();
      });

      expect(result.current.connectError).toBeNull();
      expect(result.current.gate).toBeNull();
    });
  });

  describe("choosing the Browser-only workspace", () => {
    it("opens it only when asked, and does not forget the folder", async () => {
      const fs = createMemoryFs("Archive");
      await withManifest(fs);
      withPermission(fs, "prompt");
      storeHandle(fs);
      const { result } = renderHook(() => useStorageBackend());
      await waitFor(() => expect(result.current.gate).not.toBeNull());
      expect(result.current.store).toBeNull();

      act(() => result.current.openBrowserOnly());

      expect(result.current.store?.label).toBe("Browser-only workspace");
      expect(result.current.scope?.workspaceId).toBe(BROWSER_ONLY_WORKSPACE_ID);
      expect(result.current.gate).toBeNull();
      expect(result.current.folderState).toBe("needs-reconnect");
      expect(db.locations.size).toBe(1);
    });
  });

  describe("disconnectFolder", () => {
    it("closes the folder, keeps its location, copies nothing out of it and shows the chooser", async () => {
      const fs = createMemoryFs("Archive");
      await withManifest(fs);
      seedFolderNote(fs, note("f1", "Folder note"));
      withPermission(fs, "granted");
      storeHandle(fs);
      const { result } = renderHook(() => useStorageBackend());
      await waitFor(() => expect(result.current.store).not.toBeNull());
      const opened = result.current.scope;
      fs.clearMutations();

      await act(async () => {
        await result.current.disconnectFolder();
      });

      expect(db.current).toBeNull();
      expect(db.locations.size).toBe(1);
      expect(result.current.store).toBeNull();
      expect(result.current.folderState).toBe("disconnected");
      expect(result.current.gate).toEqual({
        kind: "unavailable",
        reason: "disconnected",
        folderName: null,
      });
      expect(browserNotes()).toBeNull();
      expect(fs.mutations).toEqual([]);
      expect(opened && result.current.guard.isCurrent(opened)).toBe(false);
    });
  });

  describe("the workspace guard", () => {
    it("advances on every swap, so the earlier workspace's scope is no longer current", async () => {
      storeHandle(null);
      const { result } = renderHook(() => useStorageBackend());
      await waitFor(() => expect(result.current.store).not.toBeNull());
      const first = result.current.scope;

      act(() => result.current.openBrowserOnly());

      const second = result.current.scope;
      expect(first).not.toBeNull();
      expect(second?.generation).toBeGreaterThan(first?.generation ?? 0);
      expect(first && result.current.guard.isCurrent(first)).toBe(false);
      expect(second && result.current.guard.isCurrent(second)).toBe(true);
    });
  });

  describe("switching between remembered workspaces", () => {
    const folder = async (name: string, id: string) => {
      const fs = createMemoryFs(name);
      await createManifest(fs.root, name, { workspaceId: id });
      fs.clearMutations();
      withPermission(fs, "granted");
      return fs;
    };

    /* Opens `current` and remembers `others`, all granted. */
    const openWith = async (current: MemoryFs, ...others: MemoryFs[]) => {
      const entries = [current, ...others].map((fs) => locationFor(fs.root));
      db = createMemoryWorkspaceDb({
        locations: entries,
        current: entries[0].entryId,
      });
      vi.spyOn(workspaceDbModule, "openWorkspaceDb").mockResolvedValue(db);
      const hook = renderHook(() => useStorageBackend());
      await waitFor(() => expect(hook.result.current.store).not.toBeNull());
      return { ...hook, entries };
    };

    /* Holds a folder's permission answer until the test lets it go. */
    const holdPermission = (fs: MemoryFs) => {
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      (fs.root as unknown as PermissionHandle).queryPermission = async () => {
        await gate;
        return "granted";
      };
      return () => release();
    };

    it("commits only the last of rapid clicks, advancing the guard once", async () => {
      const c = await folder("current", "ws-c");
      const a = await folder("field-notebook", "ws-a");
      const b = await folder("reading-room", "ws-b");
      const { result, entries } = await openWith(c, a, b);
      const before = result.current.scope?.generation ?? 0;
      const commitsBefore = committed().length;
      const releaseA = holdPermission(a);
      const releaseB = holdPermission(b);

      let outcomes: string[] = [];
      await act(async () => {
        const first = result.current.switchTo({ entryId: entries[1].entryId });
        const second = result.current.switchTo({ entryId: entries[2].entryId });
        const third = result.current.switchTo({ entryId: entries[1].entryId });
        releaseB();
        releaseA();
        outcomes = await Promise.all([first, second, third]);
      });

      expect(outcomes).toEqual(["superseded", "superseded", "committed"]);
      expect(result.current.scope).toEqual({
        workspaceId: "ws-a",
        generation: before + 1,
      });
      expect(committed().slice(commitsBefore)).toEqual([
        `commitOpen:${entries[1].entryId}`,
      ]);
    });

    it("keeps the open workspace's scope when a switch is cancelled while it resolves", async () => {
      const a = await folder("field-notebook", "ws-a");
      const b = await folder("reading-room", "ws-b");
      const { result, entries } = await openWith(a, b);
      const opened = result.current.scope;
      const release = holdPermission(b);

      let outcome = "";
      await act(async () => {
        const pending = result.current.switchTo({
          entryId: entries[1].entryId,
        });
        result.current.cancelSwitch();
        release();
        outcome = await pending;
      });

      expect(outcome).toBe("superseded");
      expect(result.current.scope).toBe(opened);
      expect(result.current.pendingSwitch).toBeNull();
    });

    it("keeps the open workspace when the other folder's permission is refused", async () => {
      const a = await folder("field-notebook", "ws-a");
      const b = await folder("reading-room", "ws-b");
      withPermission(b, "denied");
      const { result, entries } = await openWith(a, b);
      const opened = result.current.scope;

      let outcome = "";
      await act(async () => {
        outcome = await result.current.switchTo({
          entryId: entries[1].entryId,
        });
      });

      expect(outcome).toBe("failed");
      expect(result.current.scope).toBe(opened);
      expect(result.current.gate).toBeNull();
    });

    it("keeps the open workspace when the other folder is missing", async () => {
      const a = await folder("field-notebook", "ws-a");
      const b = await folder("reading-room", "ws-b");
      (b.root as unknown as { values: () => unknown }).values = () => ({
        next: async () => {
          throw domError("NotFoundError", "The folder is gone.");
        },
      });
      const { result, entries } = await openWith(a, b);
      const opened = result.current.scope;

      let outcome = "";
      await act(async () => {
        outcome = await result.current.switchTo({
          entryId: entries[1].entryId,
        });
      });

      expect(outcome).toBe("failed");
      expect(result.current.scope).toBe(opened);
    });

    it("opens a folder read-only when the browser grants only read access", async () => {
      const a = await folder("field-notebook", "ws-a");
      const b = await folder("reading-room", "ws-b");
      (b.root as unknown as PermissionHandle).queryPermission = async (o) =>
        (o as { mode: string }).mode === "read" ? "granted" : "prompt";
      const { result, entries } = await openWith(a, b);

      await act(async () => {
        await result.current.switchTo({ entryId: entries[1].entryId });
      });

      expect(result.current.scope?.workspaceId).toBe("ws-b");
      expect(result.current.access).toBe("read");
      await expect(
        result.current.store?.put(note("n1", "Refused")),
      ).rejects.toMatchObject({ name: "ReadOnlyWorkspaceError" });
      expect(b.mutations).toEqual([]);
    });

    it("regains access in place without advancing the guard", async () => {
      const a = await folder("field-notebook", "ws-a");
      const { result } = await openWith(a);
      const opened = result.current.scope;

      act(() => result.current.reportAccessLost());
      expect(result.current.access).toBe("lost");
      let regained = false;
      await act(async () => {
        regained = await result.current.regainAccess();
      });

      expect(regained).toBe(true);
      expect(result.current.access).toBe("readwrite");
      expect(result.current.scope).toBe(opened);
    });
  });

  // Contract: specs/roadmap-architecture/notes-03-workspace-identity.md (D2, D4, D6)
  describe("workspace identity", () => {
    const openFolder = async (manifest: Record<string, unknown>) => {
      const fs = createMemoryFs("field-notebook");
      fs.seed(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
      fs.clearMutations();
      withPermission(fs, "granted");
      storeHandle(fs);
      const hook = renderHook(() => useStorageBackend());
      await waitFor(() => expect(hook.result.current.store).not.toBeNull());
      return { fs, ...hook };
    };
    const manifest = (extra: Record<string, unknown> = {}) => ({
      schema: 1,
      workspaceId: "ws-id",
      name: "Field notebook",
      createdAt: "2024-01-01T00:00:00.000Z",
      ...extra,
    });

    it("reads the name and tagline from the manifest and writes nothing on open", async () => {
      const { fs, result } = await openFolder(
        manifest({ tagline: "Small observations" }),
      );

      expect(result.current.workspaceName).toBe("Field notebook");
      expect(result.current.workspaceTagline).toBe("Small observations");
      expect(fs.mutations).toEqual([]);
    });

    it("shows Untitled workspace and no tagline for a blank name and a non-string tagline", async () => {
      const { fs, result } = await openFolder(
        manifest({ name: "", tagline: 42 }),
      );

      expect(result.current.workspaceName).toBe("Untitled workspace");
      expect(result.current.workspaceTagline).toBeNull();
      expect(fs.mutations).toEqual([]);
    });

    it("applies a saved identity in place, keeping the scope and the store", async () => {
      const { result } = await openFolder(manifest());
      const scope = result.current.scope!;
      const store = result.current.store;

      act(() =>
        result.current.applyIdentity(scope, {
          name: "Small observations",
          tagline: "Kept daily",
        }),
      );

      expect(result.current.workspaceName).toBe("Small observations");
      expect(result.current.workspaceTagline).toBe("Kept daily");
      expect(result.current.scope).toBe(scope);
      expect(result.current.store).toBe(store);
      expect(result.current.locations[0].name).toBe("Small observations");
      await waitFor(async () =>
        expect((await db.listLocations())[0].name).toBe("Small observations"),
      );
    });

    it("ignores an identity for a scope that is no longer current", async () => {
      const { result } = await openFolder(manifest());
      const stale = { workspaceId: "ws-id", generation: -1 };

      act(() =>
        result.current.applyIdentity(stale, {
          name: "Elsewhere",
          tagline: undefined,
        }),
      );

      expect(result.current.workspaceName).toBe("Field notebook");
    });

    it("gives the identity form the open folder, which stops being current after a switch", async () => {
      const { fs, result } = await openFolder(manifest());

      const target = result.current.identityTarget();

      expect(target?.root).toBe(fs.root);
      expect(target?.folderName).toBe("field-notebook");
      expect(target?.isCurrent()).toBe(true);
      await act(async () => {
        await result.current.disconnectFolder();
      });
      expect(target?.isCurrent()).toBe(false);
    });

    it("has no identity target in the Browser-only workspace", async () => {
      storeHandle(null);
      const { result } = renderHook(() => useStorageBackend());
      await waitFor(() => expect(result.current.store).not.toBeNull());

      expect(result.current.identityTarget()).toBeNull();
      expect(result.current.workspaceTagline).toBeNull();
    });
  });
});
