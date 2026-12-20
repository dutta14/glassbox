import { createMemoryFs } from "../test/memoryFs";
import {
  book,
  conversation,
  note,
  seedFolderBook,
  seedFolderChat,
  seedFolderNote,
  setBrowserBooks,
  setBrowserConversations,
  setBrowserNotes,
} from "../test/workspaceFixtures";
import { discoverAll } from "./discover";
import { conflictId, detectConflicts, validatePlan } from "./plan";
import type { AdoptionPlan, PlanBlock } from "./types";

const plan = (over: Partial<AdoptionPlan> = {}): AdoptionPlan => ({
  destinationWorkspaceId: "ws-1",
  decisions: {},
  conflictResolutions: {},
  ...over,
});

const codes = (blocks: PlanBlock[]): string[] => blocks.map((b) => b.code);

describe("detectConflicts", () => {
  it("finds a note id that is in both the folder and the browser", async () => {
    const fs = createMemoryFs();
    seedFolderNote(fs, note("n1", "The footbridge", "Folder version."));
    setBrowserNotes([note("n1", "The footbridge", "Browser version.")]);
    const conflicts = detectConflicts(await discoverAll(fs.root));
    expect(conflicts).toEqual([
      {
        id: conflictId("note", "n1"),
        noteId: "n1",
        kind: "note",
        between: ["folder", "browser-notes"],
      },
    ]);
  });

  it("does not match records by title alone", async () => {
    const fs = createMemoryFs();
    seedFolderNote(fs, note("n1", "The footbridge", "Same words."));
    setBrowserNotes([note("n2", "The footbridge", "Same words.")]);
    expect(detectConflicts(await discoverAll(fs.root))).toEqual([]);
  });

  it("does not match records by file name alone", async () => {
    const fs = createMemoryFs();
    seedFolderNote(fs, note("n1", "The footbridge"));
    // Same title and therefore a similar file name, different id.
    setBrowserNotes([note("n9", "The footbridge")]);
    const inventories = await discoverAll(fs.root);
    expect(detectConflicts(inventories)).toEqual([]);
  });

  it("finds colliding collection and conversation ids too", async () => {
    const fs = createMemoryFs();
    seedFolderBook(fs, book("b1", "Walks", []));
    seedFolderChat(fs, conversation("c1", "Ask"));
    setBrowserBooks([book("b1", "Other walks", [])]);
    setBrowserConversations([conversation("c1", "Other ask")]);
    const conflicts = detectConflicts(await discoverAll(fs.root));
    expect(conflicts.map((c) => c.id).sort()).toEqual([
      "collection:b1",
      "conversation:c1",
    ]);
  });

  it("finds nothing when there is no folder inventory", async () => {
    setBrowserNotes([note("n1", "The footbridge")]);
    const inventories = (await discoverAll(createMemoryFs().root)).slice(1);
    expect(detectConflicts(inventories)).toEqual([]);
  });
});

describe("validatePlan", () => {
  it("allows an empty archive with nothing to decide", async () => {
    const inventories = await discoverAll(createMemoryFs().root);
    expect(validatePlan(inventories, plan(), "verified")).toEqual([]);
  });

  it("blocks a source with data and no decision", async () => {
    setBrowserNotes([note("n1", "The footbridge")]);
    const inventories = await discoverAll(createMemoryFs().root);
    const blocks = validatePlan(inventories, plan(), "verified");
    expect(blocks).toEqual([
      expect.objectContaining({
        code: "undecided-source",
        sourceId: "browser-notes",
      }),
    ]);
  });

  it("is satisfied by any explicit decision, adopt, export or leave", async () => {
    setBrowserNotes([note("n1", "The footbridge")]);
    const inventories = await discoverAll(createMemoryFs().root);
    for (const decision of ["adopt", "export", "leave"] as const) {
      expect(
        validatePlan(
          inventories,
          plan({ decisions: { "browser-notes": decision } }),
          "verified",
        ),
      ).toEqual([]);
    }
  });

  it("blocks adopting a source until each conflict has a resolution", async () => {
    const fs = createMemoryFs();
    seedFolderNote(fs, note("n1", "The footbridge", "Folder."));
    setBrowserNotes([note("n1", "The footbridge", "Browser.")]);
    const inventories = await discoverAll(fs.root);
    const decisions = { "browser-notes": "adopt" } as const;

    expect(codes(validatePlan(inventories, plan({ decisions }), true))).toEqual(
      ["unresolved-conflict"],
    );
    for (const resolution of ["keep-existing", "keep-both"] as const) {
      expect(
        validatePlan(
          inventories,
          plan({
            decisions,
            conflictResolutions: { [conflictId("note", "n1")]: resolution },
          }),
          true,
        ),
      ).toEqual([]);
    }
  });

  it("does not ask about a conflict in a source that is exported or left", async () => {
    const fs = createMemoryFs();
    seedFolderNote(fs, note("n1", "The footbridge"));
    setBrowserNotes([note("n1", "The footbridge")]);
    const inventories = await discoverAll(fs.root);
    expect(
      validatePlan(
        inventories,
        plan({ decisions: { "browser-notes": "export" } }),
        true,
      ),
    ).toEqual([]);
  });

  it("blocks adopting a source that has corrupt records, but not exporting it", async () => {
    setBrowserNotes([note("n1", "The footbridge"), { id: "n2" }]);
    const inventories = await discoverAll(createMemoryFs().root);
    expect(
      codes(
        validatePlan(
          inventories,
          plan({ decisions: { "browser-notes": "adopt" } }),
          true,
        ),
      ),
    ).toEqual(["corrupt-in-adopted-source"]);
    expect(
      validatePlan(
        inventories,
        plan({ decisions: { "browser-notes": "export" } }),
        true,
      ),
    ).toEqual([]);
  });

  it("does not let corrupt folder files block, because the folder is already the destination", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/torn.md", new Uint8Array([0xff]));
    const inventories = await discoverAll(fs.root);
    expect(inventories[0].corrupt).toHaveLength(1);
    expect(validatePlan(inventories, plan(), true)).toEqual([]);
  });

  it("blocks a collection that points at a note which would not come from the same source", async () => {
    const fs = createMemoryFs();
    seedFolderNote(fs, note("n1", "The footbridge"));
    setBrowserBooks([book("b1", "Walks", ["n1", "missing"])]);
    const inventories = await discoverAll(fs.root);
    const blocks = validatePlan(
      inventories,
      plan({
        decisions: { "browser-collections": "adopt" },
      }),
      true,
    );
    expect(codes(blocks)).toEqual(["ambiguous-relationship"]);
    expect(blocks[0].message).toMatch(/n1/);
  });

  it("allows a collection whose notes are all adopted with it", async () => {
    setBrowserNotes([note("n1", "The footbridge")]);
    setBrowserBooks([book("b1", "Walks", ["n1"])]);
    const inventories = await discoverAll(createMemoryFs().root);
    expect(
      validatePlan(
        inventories,
        plan({
          decisions: {
            "browser-notes": "adopt",
            "browser-collections": "adopt",
          },
        }),
        true,
      ),
    ).toEqual([]);
  });

  it("blocks a collection whose notes are exported rather than adopted", async () => {
    setBrowserNotes([note("n1", "The footbridge")]);
    setBrowserBooks([book("b1", "Walks", ["n1"])]);
    const inventories = await discoverAll(createMemoryFs().root);
    expect(
      codes(
        validatePlan(
          inventories,
          plan({
            decisions: {
              "browser-notes": "export",
              "browser-collections": "adopt",
            },
          }),
          true,
        ),
      ),
    ).toEqual(["ambiguous-relationship"]);
  });

  it("blocks a collection that cites a note whose id also exists in the folder, whatever the resolution", async () => {
    const fs = createMemoryFs();
    seedFolderNote(fs, note("n1", "Folder footbridge"));
    setBrowserNotes([note("n1", "Browser footbridge")]);
    setBrowserBooks([book("b1", "Walks", ["n1"])]);
    const inventories = await discoverAll(fs.root);
    const blocks = validatePlan(
      inventories,
      plan({
        decisions: {
          "browser-notes": "adopt",
          "browser-collections": "adopt",
        },
        conflictResolutions: { [conflictId("note", "n1")]: "keep-both" },
      }),
      true,
    );
    expect(codes(blocks)).toEqual(["ambiguous-relationship"]);
    expect(blocks[0].sourceId).toBe("browser-collections");
  });

  it("blocks a conversation already stamped for another workspace", async () => {
    setBrowserNotes([note("n1", "The footbridge")]);
    setBrowserConversations([
      conversation("c1", "Ask", ["n1"], { workspaceId: "ws-other" }),
    ]);
    const inventories = await discoverAll(createMemoryFs().root);
    expect(
      codes(
        validatePlan(
          inventories,
          plan({
            decisions: {
              "browser-notes": "adopt",
              "browser-conversations": "adopt",
            },
          }),
          true,
        ),
      ),
    ).toEqual(["ambiguous-relationship"]);
  });

  it("blocks without a backup, or with one that was not verified", async () => {
    const inventories = await discoverAll(createMemoryFs().root);
    expect(codes(validatePlan(inventories, plan(), false))).toEqual([
      "no-backup",
    ]);
    expect(codes(validatePlan(inventories, plan(), "none"))).toEqual([
      "no-backup",
    ]);
    expect(codes(validatePlan(inventories, plan(), "unverified"))).toEqual([
      "backup-unverified",
    ]);
  });

  it("reports one source's problem without blocking another", async () => {
    setBrowserNotes([note("n1", "The footbridge")]);
    setBrowserBooks([book("b1", "Walks", ["n1"])]);
    const inventories = await discoverAll(createMemoryFs().root);
    const blocks = validatePlan(
      inventories,
      plan({
        decisions: {
          "browser-notes": "adopt",
          "browser-collections": "export",
        },
      }),
      true,
    );
    expect(blocks).toEqual([]);
  });
});
