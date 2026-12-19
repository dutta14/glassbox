// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md (Integration, items 1, 2, 6)
import { useCallback, useMemo, useRef, useState } from "react";
import type { WorkspaceGate } from "./useStorageBackend";
import type {
  AdoptionBackupSummary,
  AdoptionFailure,
  AdoptionPhase,
  AdoptionReviewProps,
} from "../components/AdoptionReview";
import {
  AdoptionError,
  resumeAdoption,
  runAdoption,
  type AdoptionOutcome,
} from "../workspace/adopt";
import { BackupError, createBackup } from "../workspace/backup";
import {
  checksumsOf,
  loadDecisions,
  saveDecisions,
} from "../workspace/identity";
import {
  JournalArchiveError,
  archiveJournal,
  remainingOps,
  type AdoptionJournal,
} from "../workspace/journal";
import { detectConflicts, validatePlan } from "../workspace/plan";
import {
  BROWSER_SOURCES,
  errorMessage,
  errorName,
  type AdoptionPlan,
  type BrowserSourceId,
  type ConflictResolution,
  type Decision,
} from "../workspace/types";

type AdoptionGate = Extract<WorkspaceGate, { kind: "adoption" }>;

export interface AdoptionSession {
  /** Everything AdoptionReview renders and calls, ready to spread. */
  props: AdoptionReviewProps;
}

const describeOps = (journal: AdoptionJournal): AdoptionFailure["remaining"] =>
  remainingOps(journal).map((op) => ({
    id: op.id,
    label: `${op.kind} ${op.itemId}`,
    ...(op.error ? { error: op.error } : {}),
  }));

const failureOf = (
  journal: AdoptionJournal,
  message: string,
): AdoptionFailure => ({ message, remaining: describeOps(journal) });

const summaryOf = (journal: AdoptionJournal): AdoptionBackupSummary | null =>
  journal.backup
    ? {
        name: journal.backup.name,
        checkedAt: journal.backup.verifiedAt,
        fileCount: journal.backup.fileCount,
      }
    : null;

/**
 * The adoption flow for one folder: decisions, conflict choices, the backup,
 * the run, and a resume. It owns no storage swap; `onOpen` is called when the
 * writer chooses to open the workspace, and everything before that has
 * written only what the core library wrote and journalled.
 */
export const useAdoptionSession = (
  gate: AdoptionGate,
  callbacks: {
    onOpen: (workspaceId: string) => void;
    onCancel: () => void;
    /** Looks at the folder again, after an unfinished adoption was set aside. */
    onRediscover: () => void;
  },
): AdoptionSession => {
  const { inventories, root, workspaceId, hasManifest, folderName } = gate;

  const [decisions, setDecisions] = useState<
    Partial<Record<BrowserSourceId, Decision>>
  >(() => {
    /* A decision to leave or export stands while its source is exactly as it
       was. A stored "adopt" is not offered back: that source is finished and
       is left out of the review, or, if its data has changed, it is new data
       the writer has not decided about. */
    const stored = loadDecisions(workspaceId);
    const initial: Partial<Record<BrowserSourceId, Decision>> = {};
    for (const sourceId of BROWSER_SOURCES) {
      const inventory = inventories.find((inv) => inv.sourceId === sourceId);
      const entry = stored[sourceId];
      if (
        entry &&
        entry.decision !== "adopt" &&
        inventory &&
        entry.checksum === inventory.checksum
      ) {
        initial[sourceId] = entry.decision;
      }
    }
    return initial;
  });
  const [resolutions, setResolutions] = useState<
    Record<string, ConflictResolution>
  >({});
  const [backupDir, setBackupDir] = useState<FileSystemDirectoryHandle | null>(
    null,
  );
  const [backupError, setBackupError] = useState<string | null>(null);
  const [phase, setPhase] = useState<AdoptionPhase>(
    gate.journal ? "paused" : "review",
  );
  const [progress, setProgress] = useState<string | null>(null);
  const [journal, setJournal] = useState<AdoptionJournal | null>(gate.journal);
  const [failure, setFailure] = useState<AdoptionFailure | null>(
    gate.journal
      ? failureOf(
          gate.journal,
          "Adoption did not finish last time. Choose Resume adoption to write what is left. If it cannot continue, discard this unfinished adoption to review the folder again, or choose Cancel to leave the folder as it is.",
        )
      : null,
  );
  // A second click while the first is running must not start a second run.
  const busy = useRef(false);

  const conflicts = useMemo(() => detectConflicts(inventories), [inventories]);

  const adopting = BROWSER_SOURCES.some(
    (id) => decisions[id] === "adopt" || decisions[id] === "export",
  );
  const mode: AdoptionReviewProps["mode"] =
    hasManifest && gate.journal === null && !adopting ? "open-only" : "adopt";

  const plan = useMemo<AdoptionPlan>(
    () => ({
      destinationWorkspaceId: workspaceId,
      decisions,
      conflictResolutions: resolutions,
    }),
    [workspaceId, decisions, resolutions],
  );

  /* A chosen location counts as a backup for gating. The copy is created, and
     the core library re-verifies it, before any note is written. */
  const blocks = useMemo(() => {
    if (phase !== "review") return [];
    const all = validatePlan(
      inventories,
      plan,
      backupDir !== null ? "verified" : "none",
    );
    return mode === "open-only"
      ? all.filter(
          (b) => b.code !== "no-backup" && b.code !== "backup-unverified",
        )
      : all;
  }, [inventories, plan, backupDir, mode, phase]);

  const rememberDecisions = useCallback((): void => {
    saveDecisions(workspaceId, decisions, checksumsOf(inventories));
  }, [workspaceId, decisions, inventories]);

  /* The journal holds the plan and the checksums the adoption ran against, so
     a resumed adoption (which has no inventories of its own) remembers
     exactly what the first run would have. */
  const rememberAdopted = useCallback((done: AdoptionJournal): void => {
    saveDecisions(
      done.workspaceId,
      done.plan.decisions,
      checksumsOf(done.inventory),
    );
  }, []);

  const showOutcome = useCallback(
    (outcome: AdoptionOutcome): void => {
      setJournal(outcome.journal);
      if (outcome.kind === "complete") {
        rememberAdopted(outcome.journal);
        setFailure(null);
        setProgress("Workspace ready. Original sources were kept.");
        setPhase("complete");
        return;
      }
      setFailure(
        failureOf(
          outcome.journal,
          "Some items could not be written. Check that the folder is available and has room, then choose Resume adoption.",
        ),
      );
      setProgress(null);
      setPhase("paused");
    },
    [rememberAdopted],
  );

  const showError = useCallback((error: unknown): void => {
    if (error instanceof AdoptionError && error.journal) {
      setJournal(error.journal);
      setFailure(failureOf(error.journal, error.message));
      setProgress(null);
      setPhase("paused");
      return;
    }
    setBackupError(
      error instanceof AdoptionError || error instanceof BackupError
        ? error.message
        : `Adoption could not start: ${errorMessage(error)} Your original sources have not been removed. Try again, or choose Cancel.`,
    );
    setProgress(null);
    setPhase("review");
  }, []);

  const onChooseBackup = useCallback(async (): Promise<void> => {
    if (!window.showDirectoryPicker) {
      setBackupError(
        "This browser cannot choose a backup folder. Open Glassbox in Chrome or Edge to adopt this archive.",
      );
      return;
    }
    try {
      const picked = await window.showDirectoryPicker({ mode: "readwrite" });
      setBackupDir(picked);
      setBackupError(null);
      setProgress(`Backup location chosen: ${picked.name}.`);
    } catch (error) {
      if (errorName(error) === "AbortError") return;
      setBackupError(
        `The backup location could not be opened: ${errorMessage(error)} Choose the location again.`,
      );
    }
  }, []);

  const onConfirm = useCallback(async (): Promise<void> => {
    if (busy.current || backupDir === null || blocks.length > 0) return;
    busy.current = true;
    setBackupError(null);
    setPhase("running");
    setProgress("Creating the backup\u2026");
    try {
      const backup = await createBackup(backupDir, root, inventories);
      setProgress(
        `Backup checked: ${backup.fileCount} ${backup.fileCount === 1 ? "file" : "files"}. Adopting\u2026`,
      );
      const outcome = await runAdoption({
        root,
        inventories,
        plan,
        backupDir: backup.dir,
        workspaceName: folderName,
      });
      showOutcome(outcome);
    } catch (error) {
      if (error instanceof BackupError) setBackupDir(null);
      showError(error);
    } finally {
      busy.current = false;
    }
  }, [
    backupDir,
    blocks.length,
    root,
    inventories,
    plan,
    folderName,
    showOutcome,
    showError,
  ]);

  const onResume = useCallback(async (): Promise<void> => {
    if (busy.current) return;
    busy.current = true;
    setFailure(null);
    setBackupError(null);
    setPhase("running");
    setProgress("Resuming adoption\u2026");
    try {
      const outcome = await resumeAdoption({ root, workspaceName: folderName });
      if (outcome.kind === "sources-changed") {
        const names = outcome.changed.join(", ");
        setFailure({
          message: `The sources changed since adoption started (${names}), so nothing was written. Your original sources have not been removed. Choose Discard this unfinished adoption to set it aside and review the folder again, or choose Cancel to leave it as it is.`,
          remaining: journal ? describeOps(journal) : [],
        });
        setProgress(null);
        setPhase("paused");
        return;
      }
      showOutcome(outcome);
    } catch (error) {
      if (error instanceof AdoptionError && error.journal) {
        setJournal(error.journal);
        setFailure(failureOf(error.journal, error.message));
      } else {
        setFailure({
          message: `${errorMessage(error)} Your original sources have not been removed. Choose Resume adoption to try again.`,
          remaining: journal ? describeOps(journal) : [],
        });
      }
      setProgress(null);
      setPhase("paused");
    } finally {
      busy.current = false;
    }
  }, [root, folderName, journal, showOutcome]);

  /* Sets the journal aside (copied, never deleted) and looks at the folder
     again. What happens next is decided by what the folder now holds: a valid
     manifest opens the workspace or a fresh review, with the files already
     written counted as the folder's own. */
  const onDiscard = useCallback(async (): Promise<void> => {
    if (busy.current) return;
    busy.current = true;
    setBackupError(null);
    setProgress("Setting the unfinished adoption aside\u2026");
    try {
      const archived = await archiveJournal(root);
      setProgress(
        archived
          ? `Adoption record saved as ${archived.archivePath}. Reviewing the folder again.`
          : "No unfinished adoption was found. Reviewing the folder again.",
      );
      callbacks.onRediscover();
    } catch (error) {
      setFailure({
        message:
          error instanceof JournalArchiveError
            ? error.message
            : `${errorMessage(error)} Nothing was changed. Try again, or choose Cancel.`,
        remaining: journal ? describeOps(journal) : [],
      });
      setProgress(null);
    } finally {
      busy.current = false;
    }
  }, [root, callbacks, journal]);

  const onOpenWorkspace = useCallback((): void => {
    if (phase === "review" && mode === "open-only") rememberDecisions();
    callbacks.onOpen(workspaceId);
  }, [callbacks, phase, mode, rememberDecisions, workspaceId]);

  const onBlockedConfirm = useCallback((): void => {
    if (phase === "running") return;
    setProgress(
      blocks.length > 0
        ? "Not ready yet. Choose what happens to each browser source, resolve the items listed, and choose a backup location."
        : null,
    );
  }, [blocks.length, phase]);

  const accounting = journal?.accounting ?? null;

  return {
    props: {
      folderName,
      phase,
      mode,
      inventories,
      conflicts,
      decisions,
      resolutions,
      blocks,
      backupLocation: backupDir?.name ?? null,
      backupError,
      progress,
      failure,
      backupSummary: journal ? summaryOf(journal) : null,
      accounting,
      onDecide: (sourceId, decision) =>
        setDecisions((prev) => ({ ...prev, [sourceId]: decision })),
      onResolve: (conflictId, resolution) =>
        setResolutions((prev) => ({ ...prev, [conflictId]: resolution })),
      onChooseBackup: () => void onChooseBackup(),
      onConfirm: () => void onConfirm(),
      onCancel: callbacks.onCancel,
      onResume: () => void onResume(),
      onDiscard: () => void onDiscard(),
      onOpenWorkspace,
      onBlockedConfirm,
    },
  };
};
