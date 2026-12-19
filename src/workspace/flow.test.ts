// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md (Integration, item 1)
import { beforeEach, describe, expect, it } from "vitest";
import { inspectFolder } from "./flow";
import { createManifest, MANIFEST_PATH } from "./manifest";
import { JOURNAL_PATH } from "./journal";
import { checksumsOf, saveDecisions } from "./identity";
import { discoverBrowser } from "./discover";
import { createMemoryFs } from "../test/memoryFs";
import { note, setBrowserNotes } from "../test/workspaceFixtures";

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
});
