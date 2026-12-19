// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md (Integration, items 1 and 5)
import { beforeEach, describe, expect, it } from "vitest";
import {
  BROWSER_ONLY_WORKSPACE_ID,
  DECISIONS_KEY,
  checksumsOf,
  loadDecisions,
  saveDecisions,
  undecidedSources,
  workspaceKey,
} from "./identity";
import {
  browserNotesInventory,
  emptyBrowserInventory,
  folderInventory,
} from "../test/adoptionFixtures";

describe("workspaceKey", () => {
  it("leaves the original key for the Browser-only workspace and for no workspace", () => {
    expect(workspaceKey("glassbox.lastNote.v1")).toBe("glassbox.lastNote.v1");
    expect(
      workspaceKey("glassbox.lastNote.v1", BROWSER_ONLY_WORKSPACE_ID),
    ).toBe("glassbox.lastNote.v1");
  });

  it("gives each folder workspace its own key, so one note id cannot be shared", () => {
    expect(workspaceKey("glassbox.lastNote.v1", "ws-a")).not.toBe(
      workspaceKey("glassbox.lastNote.v1", "ws-b"),
    );
  });
});

describe("remembered decisions", () => {
  beforeEach(() => localStorage.clear());

  const inventories = () => [
    folderInventory(),
    browserNotesInventory(),
    emptyBrowserInventory("browser-collections", "Browser collections"),
    emptyBrowserInventory("browser-conversations", "Browser conversations"),
  ];

  it("asks about every browser source that holds data when nothing was decided", () => {
    expect(undecidedSources("ws-a", inventories())).toEqual(["browser-notes"]);
  });

  it("does not ask again while the source is exactly as it was", () => {
    const inv = inventories();
    saveDecisions("ws-a", { "browser-notes": "leave" }, checksumsOf(inv));

    expect(undecidedSources("ws-a", inv)).toEqual([]);
    expect(loadDecisions("ws-a")["browser-notes"]?.decision).toBe("leave");
  });

  it("asks again when the source has changed since the decision", () => {
    saveDecisions(
      "ws-a",
      { "browser-notes": "leave" },
      checksumsOf(inventories()),
    );
    const changed = inventories();
    changed[1] = browserNotesInventory({ checksum: "edited" });

    expect(undecidedSources("ws-a", changed)).toEqual(["browser-notes"]);
  });

  it("keeps decisions per workspace", () => {
    const inv = inventories();
    saveDecisions("ws-a", { "browser-notes": "leave" }, checksumsOf(inv));

    expect(undecidedSources("ws-b", inv)).toEqual(["browser-notes"]);
  });

  it("treats a damaged decision store as no decisions", () => {
    localStorage.setItem(DECISIONS_KEY, "{ nope");

    expect(loadDecisions("ws-a")).toEqual({});
    expect(undecidedSources("ws-a", inventories())).toEqual(["browser-notes"]);
  });

  it("does not ask about a source with nothing in it", () => {
    expect(
      undecidedSources("ws-a", [
        folderInventory(),
        emptyBrowserInventory("browser-collections", "Browser collections"),
      ]),
    ).toEqual([]);
  });
});
