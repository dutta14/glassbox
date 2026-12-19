// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md (Integration, items 1, 2, 6)
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useAdoptionSession } from "./useAdoptionSession";
import type { WorkspaceGate } from "./useStorageBackend";
import { inspectFolder } from "../workspace/flow";
import { MANIFEST_PATH } from "../workspace/manifest";
import {
  checksumsOf,
  loadDecisions,
  saveDecisions,
} from "../workspace/identity";
import { discoverBrowser } from "../workspace/discover";
import { JOURNAL_PATH, readJournal } from "../workspace/journal";
import { NOTES_KEY } from "../storage/notes";
import { createMemoryFs, type MemoryFs } from "../test/memoryFs";
import { note, setBrowserNotes } from "../test/workspaceFixtures";

type AdoptionGate = Extract<WorkspaceGate, { kind: "adoption" }>;

const gateFor = async (fs: MemoryFs): Promise<AdoptionGate> => {
  const result = await inspectFolder(fs.root);
  if (result.kind !== "review")
    throw new Error(`Expected review, got ${result.kind}`);
  return {
    kind: "adoption",
    root: fs.root,
    folderName: fs.root.name,
    workspaceId: "ws-new",
    hasManifest: result.manifest.kind === "ok",
    inventories: result.inventories,
    journal: null,
  };
};

const pickFolder = (fs: MemoryFs): void => {
  (window as { showDirectoryPicker?: unknown }).showDirectoryPicker = vi
    .fn()
    .mockResolvedValue(fs.root);
};

const setup = async (fs: MemoryFs) => {
  const callbacks = {
    onOpen: vi.fn(),
    onCancel: vi.fn(),
    onRediscover: vi.fn(),
  };
  const gate = await gateFor(fs);
  const hook = renderHook(() => useAdoptionSession(gate, callbacks));
  return { ...hook, ...callbacks };
};

describe("useAdoptionSession", () => {
  beforeEach(() => {
    localStorage.clear();
    setBrowserNotes([note("b1", "Morning pages"), note("b2", "Reading list")]);
  });
  afterEach(() => {
    delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
  });

  it("starts undecided and blocked, and refuses to run", async () => {
    const workspace = createMemoryFs("Archive");
    const { result } = await setup(workspace);

    expect(result.current.props.phase).toBe("review");
    expect(result.current.props.decisions).toEqual({});
    expect(result.current.props.blocks.map((b) => b.code)).toEqual(
      expect.arrayContaining(["undecided-source", "no-backup"]),
    );

    await act(async () => result.current.props.onConfirm());

    expect(workspace.mutations).toEqual([]);
  });

  it("rejects the workspace folder as the backup location and shows why", async () => {
    const workspace = createMemoryFs("Archive");
    const { result } = await setup(workspace);
    act(() => result.current.props.onDecide("browser-notes", "adopt"));
    pickFolder(workspace);
    await act(async () => result.current.props.onChooseBackup());
    await waitFor(() => expect(result.current.props.blocks).toHaveLength(0));

    await act(async () => result.current.props.onConfirm());

    await waitFor(() =>
      expect(result.current.props.backupError).not.toBeNull(),
    );
    expect(result.current.props.backupError).toMatch(/workspace folder/i);
    expect(result.current.props.phase).toBe("review");
    expect(result.current.props.backupLocation).toBeNull();
    expect(workspace.exists(MANIFEST_PATH)).toBe(false);
  });

  it("backs up, adopts, keeps the originals and remembers the decision", async () => {
    const workspace = createMemoryFs("Archive");
    const backup = createMemoryFs("Backups");
    const before = localStorage.getItem(NOTES_KEY);
    const { result, onOpen } = await setup(workspace);
    act(() => {
      result.current.props.onDecide("browser-notes", "adopt");
    });
    pickFolder(backup);
    await act(async () => result.current.props.onChooseBackup());
    await waitFor(() => expect(result.current.props.blocks).toHaveLength(0));

    await act(async () => result.current.props.onConfirm());

    await waitFor(() => expect(result.current.props.phase).toBe("complete"));
    expect(workspace.exists(MANIFEST_PATH)).toBe(true);
    expect(
      workspace.paths().filter((p) => p.startsWith("notes/")),
    ).toHaveLength(2);
    expect(backup.paths().length).toBeGreaterThan(0);
    expect(localStorage.getItem(NOTES_KEY)).toBe(before);
    expect(result.current.props.accounting?.adopted).toBeGreaterThan(0);
    expect(loadDecisions("ws-new")["browser-notes"]?.decision).toBe("adopt");

    act(() => result.current.props.onOpenWorkspace());
    expect(onOpen).toHaveBeenCalledWith("ws-new");
  });

  it("pauses with the original sources intact when a write fails, then resumes", async () => {
    const workspace = createMemoryFs("Archive");
    const backup = createMemoryFs("Backups");
    const before = localStorage.getItem(NOTES_KEY);
    const { result } = await setup(workspace);
    act(() => result.current.props.onDecide("browser-notes", "adopt"));
    pickFolder(backup);
    await act(async () => result.current.props.onChooseBackup());
    await waitFor(() => expect(result.current.props.blocks).toHaveLength(0));
    let failing = true;
    workspace.failWrites({
      match: (path) => failing && path.startsWith("notes/"),
      times: 1000,
    });

    await act(async () => result.current.props.onConfirm());

    await waitFor(() => expect(result.current.props.phase).toBe("paused"));
    expect(result.current.props.failure?.remaining.length).toBeGreaterThan(0);
    expect(localStorage.getItem(NOTES_KEY)).toBe(before);
    expect(loadDecisions("ws-new")["browser-notes"]).toBeUndefined();

    failing = false;
    await act(async () => result.current.props.onResume());

    await waitFor(() => expect(result.current.props.phase).toBe("complete"));
    expect(
      workspace.paths().filter((p) => p.startsWith("notes/")),
    ).toHaveLength(2);
  });

  it("cancels through the callback without writing", async () => {
    const workspace = createMemoryFs("Archive");
    const { result, onCancel } = await setup(workspace);

    act(() => result.current.props.onCancel());

    expect(onCancel).toHaveBeenCalledOnce();
    expect(workspace.mutations).toEqual([]);
  });

  describe("an unfinished adoption found on the folder", () => {
    const pauseFirstRun = async (workspace: MemoryFs) => {
      const backup = createMemoryFs("Backups");
      const first = await setup(workspace);
      act(() => first.result.current.props.onDecide("browser-notes", "adopt"));
      pickFolder(backup);
      await act(async () => first.result.current.props.onChooseBackup());
      await waitFor(() =>
        expect(first.result.current.props.blocks).toHaveLength(0),
      );
      let failing = true;
      workspace.failWrites({
        match: (path) => failing && path.startsWith("notes/"),
        times: 1000,
      });
      await act(async () => first.result.current.props.onConfirm());
      await waitFor(() =>
        expect(first.result.current.props.phase).toBe("paused"),
      );
      first.unmount();
      return {
        allowWrites: () => {
          failing = false;
        },
      };
    };

    const resumeSession = async (workspace: MemoryFs) => {
      const inspected = await inspectFolder(workspace.root);
      if (inspected.kind !== "resume")
        throw new Error(`Expected resume, got ${inspected.kind}`);
      const gate: AdoptionGate = {
        kind: "adoption",
        root: workspace.root,
        folderName: workspace.root.name,
        workspaceId: inspected.journal.workspaceId,
        hasManifest: true,
        inventories: [],
        journal: inspected.journal,
      };
      const callbacks = {
        onOpen: vi.fn(),
        onCancel: vi.fn(),
        onRediscover: vi.fn(),
      };
      const hook = renderHook(() => useAdoptionSession(gate, callbacks));
      return { ...hook, ...callbacks };
    };

    it("remembers what was adopted when the resumed run completes, so it is not asked about again", async () => {
      const workspace = createMemoryFs("Archive");
      const { allowWrites } = await pauseFirstRun(workspace);
      expect(loadDecisions("ws-new")["browser-notes"]).toBeUndefined();
      const { result } = await resumeSession(workspace);
      allowWrites();

      await act(async () => result.current.props.onResume());

      await waitFor(() => expect(result.current.props.phase).toBe("complete"));
      expect(loadDecisions("ws-new")["browser-notes"]?.decision).toBe("adopt");
      expect((await inspectFolder(workspace.root)).kind).toBe("open");
    });

    it("sets the journal aside and asks the app to look at the folder again", async () => {
      const workspace = createMemoryFs("Archive");
      await pauseFirstRun(workspace);
      setBrowserNotes([note("b1", "Morning pages, rewritten")]);
      const { result, onRediscover } = await resumeSession(workspace);
      await act(async () => result.current.props.onResume());
      await waitFor(() =>
        expect(result.current.props.failure?.message).toMatch(
          /sources changed/i,
        ),
      );
      expect(result.current.props.failure?.message).toMatch(/Discard/);

      await act(async () => result.current.props.onDiscard());

      await waitFor(() => expect(onRediscover).toHaveBeenCalledOnce());
      expect(await readJournal(workspace.root)).toEqual({ kind: "missing" });
      expect(
        workspace
          .paths()
          .some((p) => p.includes("adoption-journal.discarded-")),
      ).toBe(true);
      expect(workspace.mutations.some((m) => m.op === "remove")).toBe(false);
    });

    it("keeps the journal and shows why when it cannot be set aside", async () => {
      const workspace = createMemoryFs("Archive");
      await pauseFirstRun(workspace);
      const { result, onRediscover } = await resumeSession(workspace);
      workspace.failWrites({ match: /discarded/ });

      await act(async () => result.current.props.onDiscard());

      await waitFor(() => expect(result.current.props.failure).not.toBeNull());
      expect(onRediscover).not.toHaveBeenCalled();
      expect(workspace.exists(JOURNAL_PATH)).toBe(true);
      expect((await readJournal(workspace.root)).kind).toBe("ok");
    });
  });

  describe("decisions remembered from an earlier launch", () => {
    it("brings back leave, but never pre-selects a stored adopt", async () => {
      const workspace = createMemoryFs("Archive");
      const browser = await discoverBrowser(localStorage);
      saveDecisions(
        "ws-new",
        { "browser-notes": "adopt" },
        checksumsOf(browser),
      );
      const adopted = await setup(workspace);
      expect(adopted.result.current.props.decisions).toEqual({});

      localStorage.clear();
      setBrowserNotes([
        note("b1", "Morning pages"),
        note("b2", "Reading list"),
      ]);
      const again = await discoverBrowser(localStorage);
      saveDecisions("ws-new", { "browser-notes": "leave" }, checksumsOf(again));
      const left = await setup(workspace);

      expect(left.result.current.props.decisions).toEqual({
        "browser-notes": "leave",
      });
    });
  });
});
