// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md (Integration, item 1)
import { beforeEach, describe, expect, it } from "vitest";
import { inspectFolder } from "./flow";
import { resumeAdoption, runAdoption } from "./adopt";
import { createBackup } from "./backup";
import { archiveJournal } from "./journal";
import { MANIFEST_PATH, readManifest } from "./manifest";
import { createManifest } from "./manifestWrite";
import { JOURNAL_PATH } from "./journal";
import { checksumsOf, saveDecisions } from "./identity";
import { discoverAll, discoverBrowser } from "./discover";
import { createMemoryFs, type MemoryFs } from "../test/memoryFs";
import {
  book,
  note,
  setBrowserBooks,
  setBrowserNotes,
} from "../test/workspaceFixtures";

const WS = "ws-field";
const at = () => new Date("2026-03-01T10:00:00.000Z");

const startAdoption = async (workspace: MemoryFs) => {
  const backups = createMemoryFs("Backups");
  const inventories = await discoverAll(workspace.root);
  const { dir } = await createBackup(
    backups.root,
    workspace.root,
    inventories,
    {
      now: at,
    },
  );
  return {
    root: workspace.root,
    inventories,
    plan: {
      destinationWorkspaceId: WS,
      decisions: { "browser-notes": "adopt" as const },
      conflictResolutions: {},
    },
    backupDir: dir,
    now: at,
  };
};

describe("inspectFolder", () => {
  beforeEach(() => localStorage.clear());

  it("reviews a folder that has no manifest, and writes nothing", async () => {
    const fs = createMemoryFs("Archive");
    setBrowserNotes([note("b1", "Browser note")]);

    const result = await inspectFolder(fs.root);

    expect(result.kind).toBe("review");
    expect(fs.mutations).toEqual([]);
    expect(fs.exists(MANIFEST_PATH)).toBe(false);
  });

  it("opens a folder with a manifest and no undecided browser data", async () => {
    const fs = createMemoryFs("Archive");
    await createManifest(fs.root, "Archive", { workspaceId: "ws-a" });

    const result = await inspectFolder(fs.root);

    expect(result).toMatchObject({
      kind: "open",
      manifest: { workspaceId: "ws-a" },
    });
  });

  it("opens, rather than asks again, once the browser data was decided about", async () => {
    const fs = createMemoryFs("Archive");
    await createManifest(fs.root, "Archive", { workspaceId: "ws-a" });
    setBrowserNotes([note("b1", "Browser note")]);
    const browser = await discoverBrowser(localStorage);
    saveDecisions("ws-a", { "browser-notes": "leave" }, checksumsOf(browser));

    expect((await inspectFolder(fs.root)).kind).toBe("open");

    setBrowserNotes([note("b1", "Browser note"), note("b2", "Another")]);
    expect((await inspectFolder(fs.root)).kind).toBe("review");
  });

  it.each([
    ["not json", "malformed"],
    [JSON.stringify({ schema: 7, workspaceId: "x" }), "unsupported"],
  ])(
    "reports %s in the manifest as %s without touching it",
    async (text, kind) => {
      const fs = createMemoryFs("Archive");
      fs.seed(MANIFEST_PATH, text);
      fs.clearMutations();

      const result = await inspectFolder(fs.root);

      expect(result).toMatchObject({
        kind: "problem",
        problem: { subject: "manifest", kind },
      });
      expect(fs.read(MANIFEST_PATH)).toBe(text);
      expect(fs.mutations).toEqual([]);
    },
  );

  it("reports a damaged journal and leaves it in place", async () => {
    const fs = createMemoryFs("Archive");
    await createManifest(fs.root, "Archive", { workspaceId: "ws-a" });
    fs.seed(JOURNAL_PATH, "{ broken");
    fs.clearMutations();

    const result = await inspectFolder(fs.root);

    expect(result).toMatchObject({
      kind: "problem",
      problem: { subject: "journal", kind: "malformed" },
    });
    expect(fs.read(JOURNAL_PATH)).toBe("{ broken");
    expect(fs.mutations).toEqual([]);
  });

  describe("after an adoption that did not finish", () => {
    it("offers to resume when the manifest write failed and left an empty file", async () => {
      const fs = createMemoryFs("Archive");
      setBrowserNotes([
        note("b1", "Morning pages"),
        note("b2", "Reading list"),
      ]);
      const input = await startAdoption(fs);
      fs.failWrites({ match: MANIFEST_PATH });
      expect((await runAdoption(input)).kind).toBe("paused");
      expect(fs.read(MANIFEST_PATH)).toBe("");
      fs.clearMutations();

      const result = await inspectFolder(fs.root);

      expect(result.kind).toBe("resume");
      expect(fs.mutations).toEqual([]);

      const outcome = await resumeAdoption({ root: fs.root, now: at });
      expect(outcome.kind).toBe("complete");
      expect((await readManifest(fs.root)).kind).toBe("ok");
      expect((await inspectFolder(fs.root)).kind).not.toBe("problem");
    });

    it("still reports a manifest with content that does not parse, and never offers to overwrite it", async () => {
      const fs = createMemoryFs("Archive");
      setBrowserNotes([note("b1", "Morning pages")]);
      const input = await startAdoption(fs);
      fs.failWrites({ match: MANIFEST_PATH });
      await runAdoption(input);
      fs.seed(MANIFEST_PATH, "{ not json");
      fs.clearMutations();

      const result = await inspectFolder(fs.root);

      expect(result).toMatchObject({
        kind: "problem",
        problem: { subject: "manifest", kind: "malformed" },
      });
      expect(fs.read(MANIFEST_PATH)).toBe("{ not json");
      expect(fs.mutations).toEqual([]);
    });

    it("reviews a folder whose manifest is an empty file and which has no adoption record", async () => {
      const fs = createMemoryFs("Archive");
      fs.seed(MANIFEST_PATH, "");
      setBrowserNotes([note("b1", "Morning pages")]);
      fs.clearMutations();

      const result = await inspectFolder(fs.root);

      expect(result).toMatchObject({
        kind: "review",
        manifest: { kind: "missing" },
      });
      expect(fs.mutations).toEqual([]);
    });

    it("can be set aside after the sources changed, and the folder is then looked at again", async () => {
      const fs = createMemoryFs("Archive");
      setBrowserNotes([
        note("b1", "Morning pages"),
        note("b2", "Reading list"),
      ]);
      const input = await startAdoption(fs);
      fs.failWrites({ match: /^notes\//, times: 1000 });
      expect((await runAdoption(input)).kind).toBe("paused");
      setBrowserNotes([note("b1", "Morning pages, rewritten")]);
      expect((await resumeAdoption({ root: fs.root, now: at })).kind).toBe(
        "sources-changed",
      );
      expect((await inspectFolder(fs.root)).kind).toBe("resume");

      const archived = await archiveJournal(fs.root, at);

      expect(archived?.archivePath).toMatch(/adoption-journal\.discarded-/);
      expect(fs.mutations.some((m) => m.op === "remove")).toBe(false);
      const result = await inspectFolder(fs.root);
      expect(result.kind).toBe("review");
    });

    it("leaves an adopted, unchanged browser source out of the review of another", async () => {
      const fs = createMemoryFs("Archive");
      await createManifest(fs.root, "Archive", { workspaceId: "ws-a" });
      setBrowserNotes([note("b1", "Morning pages")]);
      const browser = await discoverBrowser(localStorage);
      saveDecisions("ws-a", { "browser-notes": "adopt" }, checksumsOf(browser));
      expect((await inspectFolder(fs.root)).kind).toBe("open");

      setBrowserBooks([book("c1", "Walks", ["b1"])]);
      const result = await inspectFolder(fs.root);

      expect(result.kind).toBe("review");
      if (result.kind !== "review") return;
      const sourceIds = result.inventories.map((inv) => inv.sourceId);
      expect(sourceIds).toContain("browser-collections");
      expect(sourceIds).not.toContain("browser-notes");
    });
  });
});
