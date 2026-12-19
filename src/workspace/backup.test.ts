import { createMemoryFs } from "../test/memoryFs";
import {
  book,
  note,
  seedFolderBook,
  seedFolderNote,
  setBrowserNotes,
} from "../test/workspaceFixtures";
import {
  BACKUP_MANIFEST,
  BackupError,
  createBackup,
  readBackupPayloads,
  verifyBackup,
} from "./backup";
import { discoverAll } from "./discover";

const setup = async () => {
  const workspace = createMemoryFs("Field notebook");
  const destination = createMemoryFs("Backups");
  seedFolderNote(workspace, note("n1", "The footbridge", "Planks."));
  seedFolderBook(workspace, book("b1", "Walks", ["n1"]));
  workspace.seed("notes/torn.md", "no frontmatter");
  setBrowserNotes([note("n2", "Second visit")]);
  const inventories = await discoverAll(workspace.root);
  return { workspace, destination, inventories };
};

describe("createBackup", () => {
  it("writes every payload, verifies it, and leaves the workspace untouched", async () => {
    const { workspace, destination, inventories } = await setup();
    const before = workspace.snapshot();
    workspace.clearMutations();

    const result = await createBackup(
      destination.root,
      workspace.root,
      inventories,
      { now: () => new Date("2026-03-01T10:00:00.000Z") },
    );

    expect(result.name).toBe("glassbox-backup-2026-03-01T10-00-00.000Z");
    expect(result.verification.ok).toBe(true);
    expect(result.fileCount).toBe(4);
    expect(workspace.mutations).toEqual([]);
    expect(workspace.snapshot()).toEqual(before);
    const paths = destination.paths();
    expect(paths).toContain(`${result.name}/${BACKUP_MANIFEST}`);
    expect(paths).toContain(`${result.name}/folder/notes/torn.md`);
    expect(paths).toContain(`${result.name}/browser/glassbox.notes.v1.json`);
  });

  it("can be read back to exactly the original payloads", async () => {
    const { workspace, destination, inventories } = await setup();
    const { dir } = await createBackup(
      destination.root,
      workspace.root,
      inventories,
    );
    const restored = await readBackupPayloads(dir);
    const folder = inventories[0].rawPayloads;
    expect(restored.folder).toHaveLength(folder.length);
    for (const payload of folder) {
      expect(restored.folder).toContainEqual(payload);
    }
    expect(restored.browser).toEqual(inventories[1].rawPayloads);
  });

  it("picks a new name instead of reusing a backup from the same moment", async () => {
    const { workspace, destination, inventories } = await setup();
    const now = () => new Date("2026-03-01T10:00:00.000Z");
    const first = await createBackup(
      destination.root,
      workspace.root,
      inventories,
      { now },
    );
    const second = await createBackup(
      destination.root,
      workspace.root,
      inventories,
      { now },
    );
    expect(second.name).not.toBe(first.name);
    expect((await verifyBackup(first.dir)).ok).toBe(true);
  });

  it("refuses the workspace folder itself", async () => {
    const { workspace, inventories } = await setup();
    await expect(
      createBackup(workspace.root, workspace.root, inventories),
    ).rejects.toMatchObject({ code: "same-location" });
    expect(workspace.mutations).toEqual([]);
  });

  it("refuses a folder inside the workspace", async () => {
    const { workspace, inventories } = await setup();
    workspace.seedDir("exports");
    await expect(
      createBackup(workspace.dirAt("exports"), workspace.root, inventories),
    ).rejects.toMatchObject({ code: "same-location" });
    expect(workspace.mutations).toEqual([]);
  });

  it("stops with a denied error when writing is not allowed", async () => {
    const { workspace, destination, inventories } = await setup();
    const before = workspace.snapshot();
    destination.denyPermission("writes");
    await expect(
      createBackup(destination.root, workspace.root, inventories),
    ).rejects.toMatchObject({ code: "denied" });
    expect(workspace.snapshot()).toEqual(before);
  });

  it("stops with a quota error and reports the partial folder instead of deleting it", async () => {
    const { workspace, destination, inventories } = await setup();
    const before = workspace.snapshot();
    destination.failQuota({ match: "browser/" });
    const error = await createBackup(
      destination.root,
      workspace.root,
      inventories,
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BackupError);
    expect(error).toMatchObject({ code: "quota" });
    expect((error as BackupError).partialName).toMatch(/^glassbox-backup-/);
    expect(destination.mutations.some((m) => m.op === "remove")).toBe(false);
    expect(workspace.snapshot()).toEqual(before);
    // The half-made backup does not verify, so it cannot stand in for one.
    const partial = await destination.root.getDirectoryHandle(
      (error as BackupError).partialName as string,
    );
    expect((await verifyBackup(partial)).ok).toBe(false);
  });

  it("reports any other write failure as write-failed", async () => {
    const { workspace, destination, inventories } = await setup();
    destination.failNextWrite(new Error("disk on fire"));
    await expect(
      createBackup(destination.root, workspace.root, inventories),
    ).rejects.toMatchObject({ code: "write-failed" });
  });
});

describe("verifyBackup", () => {
  it("passes a backup made from the same inventories", async () => {
    const { workspace, destination, inventories } = await setup();
    const { dir } = await createBackup(
      destination.root,
      workspace.root,
      inventories,
    );
    const check = await verifyBackup(dir, inventories);
    expect(check).toMatchObject({ ok: true, fileCount: 4 });
  });

  it("detects a file that was changed after the backup", async () => {
    const { workspace, destination, inventories } = await setup();
    const { dir, name } = await createBackup(
      destination.root,
      workspace.root,
      inventories,
    );
    destination.seed(`${name}/folder/notes/torn.md`, "tampered");
    const check = await verifyBackup(dir);
    expect(check.ok).toBe(false);
    expect(check.files.filter((f) => !f.ok)).toEqual([
      { path: "folder/notes/torn.md", ok: false, reason: "changed" },
    ]);
  });

  it("detects a missing file", async () => {
    const { workspace, destination, inventories } = await setup();
    const { dir, name } = await createBackup(
      destination.root,
      workspace.root,
      inventories,
    );
    const folder = await destination.root
      .getDirectoryHandle(name)
      .then((d) => d.getDirectoryHandle("folder"))
      .then((d) => d.getDirectoryHandle("notes"));
    await folder.removeEntry("torn.md");
    const check = await verifyBackup(dir);
    expect(check.files.find((f) => !f.ok)).toMatchObject({ reason: "missing" });
  });

  it("detects a backup that is older than the sources", async () => {
    const { workspace, destination, inventories } = await setup();
    const { dir } = await createBackup(
      destination.root,
      workspace.root,
      inventories,
    );
    setBrowserNotes([note("n2", "Second visit, edited")]);
    const fresh = await discoverAll(workspace.root);
    const check = await verifyBackup(dir, fresh);
    expect(check.ok).toBe(false);
    expect(check.files.find((f) => !f.ok)).toMatchObject({ reason: "stale" });
  });

  it("detects a payload that is not in the backup at all", async () => {
    const { workspace, destination, inventories } = await setup();
    const { dir } = await createBackup(
      destination.root,
      workspace.root,
      inventories,
    );
    workspace.seed("notes/new.md", "---\nid: n9\n---\nx");
    const fresh = await discoverAll(workspace.root);
    expect((await verifyBackup(dir, fresh)).files).toContainEqual({
      path: "folder/notes/new.md",
      ok: false,
      reason: "not-in-backup",
    });
  });

  it("explains a folder that is not a backup", async () => {
    const destination = createMemoryFs();
    destination.seedDir("empty");
    const check = await verifyBackup(destination.dirAt("empty"));
    expect(check).toMatchObject({ ok: false, fileCount: 0 });
    expect(check.problem).toBeTruthy();
  });
});
