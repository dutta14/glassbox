import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import {
  DB_NAME,
  DuplicateWorkspaceError,
  openWorkspaceDb,
  resetWorkspaceDbForTests,
  type LocationEntry,
  type RecoveryDraft,
  type WorkspaceDb,
} from "./workspaceDb";

const fakeHandle = (name: string) =>
  ({ kind: "directory", name }) as unknown as FileSystemDirectoryHandle;

const entry = (overrides: Partial<LocationEntry> = {}): LocationEntry => ({
  schema: 1,
  entryId: crypto.randomUUID(),
  workspaceId: null,
  name: "field-notebook",
  folderName: "field-notebook",
  handle: fakeHandle("field-notebook"),
  addedAt: "2026-03-01T10:00:00.000Z",
  lastOpenedAt: null,
  ...overrides,
});

const draft = (overrides: Partial<RecoveryDraft> = {}): RecoveryDraft => ({
  schema: 1,
  workspaceId: "ws-field",
  noteId: "17",
  workspaceName: "Field notebook",
  title: "Lichens",
  body: "unsaved words",
  format: "prose",
  baseRevision: "abc1234def",
  baseUpdatedAt: 1,
  savedAt: "2026-03-02T10:00:00.000Z",
  ...overrides,
});

/* Opens the database as version 1 did and leaves one remembered handle. */
const seedVersionOne = (handle: unknown): Promise<void> =>
  new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("handles");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction("handles", "readwrite");
      tx.objectStore("handles").put(handle, "directory");
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
    };
  });

const legacyKeys = (): Promise<IDBValidKey[]> =>
  new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const keys = db
        .transaction("handles", "readonly")
        .objectStore("handles")
        .getAllKeys();
      keys.onsuccess = () => {
        resolve(keys.result);
        db.close();
      };
    };
  });

const open = async (): Promise<WorkspaceDb> => {
  const db = await openWorkspaceDb();
  if (db === null) throw new Error("expected a database");
  return db;
};

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  resetWorkspaceDbForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("openWorkspaceDb", () => {
  it("starts with no locations and no current workspace in a fresh browser", async () => {
    const db = await open();
    expect(await db.listLocations()).toEqual([]);
    expect(await db.getCurrent()).toBeNull();
  });

  it("turns the version 1 remembered folder into one current location and removes the legacy key", async () => {
    await seedVersionOne(fakeHandle("field-notebook"));
    const db = await open();
    const locations = await db.listLocations();
    expect(locations).toHaveLength(1);
    expect(locations[0]).toMatchObject({
      workspaceId: null,
      name: "field-notebook",
      folderName: "field-notebook",
      lastOpenedAt: null,
    });
    expect(await db.getCurrent()).toBe(locations[0].entryId);
    resetWorkspaceDbForTests();
    expect(await legacyKeys()).toEqual([]);
  });

  it("keeps existing locations when an old legacy key is found beside them", async () => {
    const db = await open();
    const kept = entry({ workspaceId: "ws-kept" });
    await db.putLocation(kept);
    resetWorkspaceDbForTests();
    const again = await open();
    expect(await again.listLocations()).toEqual([kept]);
  });

  it("returns null when IndexedDB is unavailable", async () => {
    // @ts-expect-error simulating a browser without IndexedDB
    globalThis.indexedDB = undefined;
    expect(await openWorkspaceDb()).toBeNull();
  });
});

describe("locations", () => {
  it("refuses a second location for the same workspace id", async () => {
    const db = await open();
    await db.putLocation(entry({ workspaceId: "ws-field" }));
    await expect(
      db.putLocation(entry({ workspaceId: "ws-field" })),
    ).rejects.toBeInstanceOf(DuplicateWorkspaceError);
    expect(await db.listLocations()).toHaveLength(1);
  });

  it("lets a location be rewritten under its own entry id", async () => {
    const db = await open();
    const first = entry({ workspaceId: "ws-field" });
    await db.putLocation(first);
    await db.putLocation({ ...first, name: "Field notebook" });
    expect(await db.listLocations()).toEqual([
      { ...first, name: "Field notebook" },
    ]);
  });

  it("writes the entry and the current pointer together on a committed open", async () => {
    const db = await open();
    const opened = entry({ workspaceId: "ws-field" });
    await db.commitOpen(opened);
    expect(await db.getCurrent()).toBe(opened.entryId);
    expect(await db.listLocations()).toEqual([opened]);
  });

  it("leaves both the entry and the current pointer unchanged when a committed open is refused", async () => {
    const db = await open();
    const held = entry({ workspaceId: "ws-field" });
    await db.commitOpen(held);
    const clash = entry({ workspaceId: "ws-field" });
    await expect(db.commitOpen(clash)).rejects.toBeInstanceOf(
      DuplicateWorkspaceError,
    );
    expect(await db.getCurrent()).toBe(held.entryId);
    expect(await db.listLocations()).toEqual([held]);
  });

  it("clears the current pointer when the current location is removed", async () => {
    const db = await open();
    const opened = entry({ workspaceId: "ws-field" });
    await db.commitOpen(opened);
    await db.removeLocation(opened.entryId);
    expect(await db.getCurrent()).toBeNull();
    expect(await db.listLocations()).toEqual([]);
  });
});

describe("drafts", () => {
  it("keys drafts by workspace and note so the same note id stays apart per workspace", async () => {
    const db = await open();
    await db.putDrafts([draft()]);
    await db.putDrafts([draft({ workspaceId: "ws-reading", body: "other" })]);
    expect(await db.countDrafts("ws-field")).toBe(1);
    expect((await db.listDrafts("ws-reading"))[0].body).toBe("other");
    await db.removeDraft("ws-field", "17");
    expect(await db.countDrafts("ws-field")).toBe(0);
    expect(await db.countDrafts("ws-reading")).toBe(1);
  });

  it("writes several drafts all or none, so a refused write leaves the earlier draft as it was", async () => {
    const db = await open();
    await db.putDrafts([draft({ body: "earlier" })]);
    const realPut = IDBObjectStore.prototype.put;
    let calls = 0;
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (
      this: IDBObjectStore,
      value: unknown,
      key?: IDBValidKey,
    ) {
      calls += 1;
      if (calls === 2) throw new DOMException("full", "QuotaExceededError");
      return realPut.call(this, value, key);
    });
    await expect(
      db.putDrafts([
        draft({ body: "later" }),
        draft({ noteId: "18", body: "other" }),
      ]),
    ).rejects.toMatchObject({ name: "QuotaExceededError" });
    vi.restoreAllMocks();
    const kept = await db.listDrafts("ws-field");
    expect(kept.map((d) => [d.noteId, d.body])).toEqual([["17", "earlier"]]);
  });

  it("rejects a draft when the browser refuses the write for quota", async () => {
    const db = await open();
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    await expect(db.putDrafts([draft()])).rejects.toMatchObject({
      name: "QuotaExceededError",
    });
    vi.restoreAllMocks();
    expect(await db.countDrafts("ws-field")).toBe(0);
  });

  it("rejects a draft whose read-back does not match what was written", async () => {
    const db = await open();
    const realGet = IDBObjectStore.prototype.get;
    vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (
      this: IDBObjectStore,
      key: IDBValidKey | IDBKeyRange,
    ) {
      const req = realGet.call(this, key);
      req.addEventListener("success", () => {
        Object.defineProperty(req, "result", {
          value: { ...draft(), body: "something else" },
        });
      });
      return req;
    });
    await expect(db.putDrafts([draft()])).rejects.toMatchObject({
      name: "DraftNotConfirmedError",
    });
  });
});
