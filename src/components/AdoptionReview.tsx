// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md (Integration, item 6)
import { useId, useLayoutEffect, useRef, useState } from "react";
import type {
  BrowserSourceId,
  Conflict,
  ConflictResolution,
  Decision,
  ItemKind,
  PlanBlock,
  SourceInventory,
} from "../workspace/types";
import "../styles/AdoptionReview.css";

export type AdoptionPhase = "review" | "running" | "paused" | "complete";

export interface AdoptionFailure {
  /** What happened and what to do, in the writer's terms. */
  message: string;
  /** Items still to write, named. */
  remaining: { id: string; label: string; error?: string }[];
}

export interface AdoptionBackupSummary {
  name: string;
  checkedAt: string;
  fileCount: number;
}

export interface AdoptionReviewProps {
  folderName: string;
  phase: AdoptionPhase;
  /**
   * "adopt" writes into the folder and needs a backup. "open-only" is a folder
   * that already has a workspace where every browser source was left alone:
   * nothing is written, so there is nothing to back up.
   */
  mode: "adopt" | "open-only";
  inventories: SourceInventory[];
  conflicts: Conflict[];
  decisions: Partial<Record<BrowserSourceId, Decision>>;
  resolutions: Record<string, ConflictResolution>;
  blocks: PlanBlock[];
  /** Name of the folder chosen for the backup, once chosen. */
  backupLocation: string | null;
  /** Why the last backup attempt stopped. Shown as an alert. */
  backupError: string | null;
  /** The latest progress message for the polite live region. */
  progress: string | null;
  failure: AdoptionFailure | null;
  backupSummary: AdoptionBackupSummary | null;
  accounting: { adopted: number; deferred: number; blocked: number } | null;
  onDecide: (sourceId: BrowserSourceId, decision: Decision) => void;
  onResolve: (conflictId: string, resolution: ConflictResolution) => void;
  onChooseBackup: () => void;
  onConfirm: () => void;
  onCancel: () => void;
  onResume: () => void;
  /**
   * Sets the unfinished adoption aside (its record is copied, not deleted) and
   * reviews the folder again. Called only after the writer confirms.
   */
  onDiscard: () => void;
  onOpenWorkspace: () => void;
  /** Called when a click is refused, so the reason reaches the live region. */
  onBlockedConfirm?: () => void;
}

const DECISION_LABELS: Record<Decision, string> = {
  adopt: "This workspace",
  export: "Export for later",
  leave: "Leave untouched",
};

const DECISION_ORDER: readonly Decision[] = ["adopt", "export", "leave"];

const BROWSER_NOUN: Record<BrowserSourceId, string> = {
  "browser-notes": "browser notes",
  "browser-collections": "browser collections",
  "browser-conversations": "browser conversations",
};

const KIND_PLURAL: Record<ItemKind, [string, string]> = {
  note: ["note", "notes"],
  collection: ["collection", "collections"],
  conversation: ["conversation", "conversations"],
};

const plural = (n: number, [one, many]: [string, string]): string =>
  `${n} ${n === 1 ? one : many}`;

const isBrowserSource = (inv: SourceInventory): boolean =>
  inv.sourceId !== "folder";

const hasData = (inv: SourceInventory): boolean =>
  inv.items.length > 0 || inv.corrupt.length > 0;

const contentsOf = (inv: SourceInventory): string => {
  const parts: string[] = [];
  for (const kind of ["note", "collection", "conversation"] as const) {
    const n = inv.items.filter((item) => item.kind === kind).length;
    if (n > 0) parts.push(plural(n, KIND_PLURAL[kind]));
  }
  if (parts.length === 0 && inv.corrupt.length === 0) {
    return inv.available ? "Nothing found" : "Could not be read";
  }
  if (inv.corrupt.length > 0) {
    parts.push(
      `${inv.corrupt.length} ${inv.corrupt.length === 1 ? "record" : "records"} that cannot be read`,
    );
  }
  if (inv.unresolved.length > 0) {
    parts.push(
      `${inv.unresolved.length} missing note ${inv.unresolved.length === 1 ? "reference" : "references"}`,
    );
  }
  return parts.join(", ");
};

const PHASE_BADGE: Record<AdoptionPhase, string> = {
  review: "Not adopted",
  running: "Adopting",
  paused: "Paused",
  complete: "Adopted",
};

const isDecisionBlock = (b: PlanBlock): boolean =>
  b.code === "undecided-source";

const isBackupBlock = (b: PlanBlock): boolean =>
  b.code === "no-backup" || b.code === "backup-unverified";

export const AdoptionReview = ({
  folderName,
  phase,
  mode,
  inventories,
  conflicts,
  decisions,
  resolutions,
  blocks,
  backupLocation,
  backupError,
  progress,
  failure,
  backupSummary,
  accounting,
  onDecide,
  onResolve,
  onChooseBackup,
  onConfirm,
  onCancel,
  onResume,
  onDiscard,
  onOpenWorkspace,
  onBlockedConfirm,
}: AdoptionReviewProps) => {
  const uid = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const failureRef = useRef<HTMLDivElement>(null);
  const successRef = useRef<HTMLDivElement>(null);
  const backupDetailsRef = useRef<HTMLDetailsElement>(null);
  const discardRef = useRef<HTMLButtonElement>(null);
  const confirmDiscardRef = useRef<HTMLDivElement>(null);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);

  // Focus moves in layout effects, in the same commit that shows their target.
  // A passive effect runs later, so for a moment the alert is on screen while
  // focus is still on the button that was pressed.

  // Focus starts on the heading so a keyboard or screen reader user begins at
  // the top of the review, not on a button that would change something.
  useLayoutEffect(() => {
    headingRef.current?.focus();
  }, []);

  // A failure takes focus once, when it appears, so it is not missed. Progress
  // and the in-flight button never take focus.
  const hasFailure = failure !== null;
  useLayoutEffect(() => {
    if (hasFailure) failureRef.current?.focus();
  }, [hasFailure]);

  useLayoutEffect(() => {
    if (phase === "complete") successRef.current?.focus();
  }, [phase]);

  // Opening the confirmation moves focus into it, so the question is read
  // before the choice. Closing it returns focus to the button that opened it.
  const confirmingBefore = useRef(false);
  useLayoutEffect(() => {
    if (confirmingDiscard) confirmDiscardRef.current?.focus();
    else if (confirmingBefore.current) discardRef.current?.focus();
    confirmingBefore.current = confirmingDiscard;
  }, [confirmingDiscard]);

  const folder = inventories.find((inv) => inv.sourceId === "folder");
  const browserSources = inventories.filter(isBrowserSource);
  const decisionBlocks = blocks.filter(isDecisionBlock);
  const backupBlocks = blocks.filter(isBackupBlock);
  const otherBlocks = blocks.filter(
    (b) => !isDecisionBlock(b) && !isBackupBlock(b),
  );
  const blocked = blocks.length > 0;

  const adoptedConflicts = conflicts.filter((c) => {
    const source = c.between.find((s) => s !== "folder");
    return (
      source !== undefined && decisions[source as BrowserSourceId] === "adopt"
    );
  });

  const titleOf = (conflict: Conflict): string => {
    const found = folder?.items.find(
      (item) => item.id === conflict.noteId && item.kind === conflict.kind,
    );
    return found?.title ? `"${found.title}"` : conflict.noteId;
  };

  const reasonId = `${uid}-reason`;
  const confirmDiscardId = `${uid}-discard`;
  const liveId = `${uid}-live`;

  const confirmLabel =
    mode === "open-only" ? "Open workspace" : "Create backup and adopt";
  const running = phase === "running";

  const handleConfirm = (): void => {
    if (blocked || running) {
      onBlockedConfirm?.();
      return;
    }
    if (mode === "open-only") onOpenWorkspace();
    else onConfirm();
  };

  const blockedSummary = ((): string => {
    if (running) return "Adoption is in progress. This button is unavailable.";
    const reasons: string[] = [];
    if (decisionBlocks.length > 0) {
      reasons.push(
        "choose what happens to each browser source that holds data",
      );
    }
    if (otherBlocks.length > 0) reasons.push("resolve the items listed above");
    if (backupBlocks.length > 0 && mode === "adopt") {
      reasons.push("choose a backup location");
    }
    return reasons.length > 0
      ? `${confirmLabel} is unavailable until you ${reasons.join(", ")}.`
      : "";
  })();

  const showSources = phase === "review";

  return (
    <main className="adoption" aria-labelledby={`${uid}-title`}>
      <header className="adoption__header">
        <div>
          <p className="adoption__eyebrow">
            Existing archive &middot; adoption preview
          </p>
          <h1
            id={`${uid}-title`}
            ref={headingRef}
            tabIndex={-1}
            className="adoption__title"
          >
            Set up this workspace
          </h1>
          <p className="adoption__lede">
            Review ownership before anything changes. Opening this screen writes
            no note files.
          </p>
        </div>
        <p className="adoption__badge" data-phase={phase}>
          {PHASE_BADGE[phase]}
        </p>
      </header>

      <section className="adoption__card" aria-labelledby={`${uid}-dest`}>
        <h2 id={`${uid}-dest`} className="adoption__label">
          Destination folder
        </h2>
        <p className="adoption__folder">{folderName}</p>
      </section>

      {showSources && (
        <section aria-labelledby={`${uid}-review`} className="adoption__block">
          <h2 id={`${uid}-review`} className="adoption__heading">
            Review adoption
          </h2>
          <ul className="adoption__sources">
            {folder && (
              <li className="adoption__source">
                <div className="adoption__source-main">
                  <h3 className="adoption__source-name">Selected folder</h3>
                  <p className="adoption__source-contents">
                    {contentsOf(folder)}
                  </p>
                </div>
                <p className="adoption__owner">This workspace</p>
              </li>
            )}
            {browserSources.map((inv) => {
              const sourceId = inv.sourceId as BrowserSourceId;
              const chosen = decisions[sourceId];
              const legendId = `${uid}-${sourceId}-legend`;
              return (
                <li className="adoption__source" key={sourceId}>
                  <div className="adoption__source-main">
                    <h3 className="adoption__source-name">{inv.label}</h3>
                    <p className="adoption__source-contents">
                      {contentsOf(inv)}
                    </p>
                    <p className="adoption__source-origin">
                      Legacy unscoped storage
                    </p>
                  </div>
                  {hasData(inv) ? (
                    <fieldset
                      className="adoption__decision"
                      aria-describedby={`${uid}-${sourceId}-state`}
                    >
                      <legend id={legendId} className="adoption__legend">
                        Where do the {BROWSER_NOUN[sourceId]} belong?
                      </legend>
                      <div className="adoption__choices">
                        {DECISION_ORDER.map((decision) => (
                          <label className="adoption__choice" key={decision}>
                            <input
                              type="radio"
                              name={`${uid}-${sourceId}`}
                              value={decision}
                              checked={chosen === decision}
                              disabled={running}
                              onChange={() => onDecide(sourceId, decision)}
                            />
                            <span>{DECISION_LABELS[decision]}</span>
                          </label>
                        ))}
                      </div>
                      <p
                        id={`${uid}-${sourceId}-state`}
                        className={`adoption__state${chosen === undefined ? " adoption__state--open" : ""}`}
                      >
                        {chosen === undefined
                          ? "Needs your decision"
                          : DECISION_LABELS[chosen]}
                      </p>
                    </fieldset>
                  ) : (
                    <p className="adoption__owner">Nothing to decide</p>
                  )}
                </li>
              );
            })}
          </ul>

          {decisionBlocks.length > 0 && (
            <p className="adoption__warning">
              {decisionBlocks.length === 1
                ? "One ownership decision is unresolved."
                : `${decisionBlocks.length} ownership decisions are unresolved.`}{" "}
              Choose where each browser source belongs, export it for later, or
              leave it untouched. Nothing will be combined automatically.
            </p>
          )}

          {adoptedConflicts.length > 0 && (
            <div className="adoption__conflicts">
              <h3 className="adoption__subheading">Records in both places</h3>
              <p className="adoption__note">
                These share an id with a record in the folder. Choose what
                happens to the browser copy. Neither is overwritten.
              </p>
              {adoptedConflicts.map((conflict) => (
                <fieldset className="adoption__conflict" key={conflict.id}>
                  <legend className="adoption__legend">
                    The folder already has {KIND_PLURAL[conflict.kind][0]}{" "}
                    {titleOf(conflict)}
                  </legend>
                  <div className="adoption__choices">
                    <label className="adoption__choice">
                      <input
                        type="radio"
                        name={`${uid}-${conflict.id}`}
                        checked={resolutions[conflict.id] === "keep-existing"}
                        disabled={running}
                        onChange={() => onResolve(conflict.id, "keep-existing")}
                      />
                      <span>Keep the folder&rsquo;s copy</span>
                    </label>
                    <label className="adoption__choice">
                      <input
                        type="radio"
                        name={`${uid}-${conflict.id}`}
                        checked={resolutions[conflict.id] === "keep-both"}
                        disabled={running}
                        onChange={() => onResolve(conflict.id, "keep-both")}
                      />
                      <span>Keep both (browser copy gets a new id)</span>
                    </label>
                  </div>
                </fieldset>
              ))}
            </div>
          )}

          {otherBlocks.length > 0 && (
            <div className="adoption__warning">
              <p className="adoption__warning-lead">
                This choice cannot go ahead yet.
              </p>
              <ul className="adoption__reasons">
                {otherBlocks.map((b, i) => (
                  <li key={`${b.code}-${i}`}>{b.message}</li>
                ))}
              </ul>
            </div>
          )}

          <details className="adoption__details">
            <summary>Review missing references &amp; source details</summary>
            <SourceDetails inventories={inventories} />
          </details>
        </section>
      )}

      {phase === "paused" && (
        <section className="adoption__block" aria-label="Interrupted adoption">
          <p className="adoption__note">
            Adoption stopped part of the way. Resume it to write what is left;
            anything already written is kept and not rewritten.
          </p>
        </section>
      )}

      {mode === "adopt" && phase !== "complete" && (
        <section aria-labelledby={`${uid}-backup`} className="adoption__block">
          <h2 id={`${uid}-backup`} className="adoption__heading">
            Originals &amp; backup
          </h2>
          <p className="adoption__note">
            Original files and browser records stay in place. A separate
            recovery copy must be created and checked before adoption.
          </p>
          {phase === "review" && (
            <>
              <button
                type="button"
                className="adoption__button"
                onClick={onChooseBackup}
              >
                Choose backup location
              </button>
              <p className="adoption__status-line">
                {backupLocation
                  ? `Backup location: ${backupLocation}. The copy is created and checked when you continue.`
                  : "No backup selected. Nothing verified yet."}
              </p>
            </>
          )}
          {backupError && (
            <p className="adoption__error" role="alert">
              {backupError}
            </p>
          )}
        </section>
      )}

      {phase !== "complete" && (
        <section
          aria-labelledby={`${uid}-boundary`}
          className="adoption__block"
        >
          <h2 id={`${uid}-boundary`} className="adoption__heading">
            The workspace boundary
          </h2>
          <p className="adoption__note">
            Notes, collections, search, conversations and Ask stay with this
            workspace. Other folders remain independent.
          </p>
        </section>
      )}

      {phase === "paused" && failure && (
        <div
          className="adoption__failure"
          role="alert"
          tabIndex={-1}
          ref={failureRef}
        >
          <p className="adoption__failure-title">
            Adoption paused. Your original sources have not been removed.
          </p>
          <p>{failure.message}</p>
          {failure.remaining.length > 0 && (
            <>
              <p>
                {plural(failure.remaining.length, ["item", "items"])} still to
                write:
              </p>
              <ul className="adoption__reasons">
                {failure.remaining.map((op) => (
                  <li key={op.id}>
                    {op.label}
                    {op.error ? ` (${op.error})` : ""}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      {phase === "paused" && (
        <details className="adoption__details" ref={backupDetailsRef}>
          <summary>Review backup</summary>
          <p className="adoption__note">
            {backupSummary
              ? `Backup ${backupSummary.name}, checked ${backupSummary.checkedAt}, ${plural(backupSummary.fileCount, ["file", "files"])}.`
              : "No backup is recorded for this adoption."}
          </p>
        </details>
      )}

      {phase === "paused" && confirmingDiscard && (
        <div
          id={confirmDiscardId}
          className="adoption__confirm"
          role="group"
          aria-labelledby={`${confirmDiscardId}-title`}
          tabIndex={-1}
          ref={confirmDiscardRef}
        >
          <p
            id={`${confirmDiscardId}-title`}
            className="adoption__failure-title"
          >
            Discard this unfinished adoption?
          </p>
          <p>
            Glassbox saves a copy of the adoption record in .glassbox as
            adoption-journal.discarded and a timestamp, then reviews the folder
            again. Files already written to the folder, your browser data and
            your backup are not touched. Notes that were already written will
            appear in the new review as notes the folder already has.
          </p>
          <div className="adoption__actions">
            <button
              type="button"
              className="adoption__button"
              onClick={() => setConfirmingDiscard(false)}
            >
              Keep this adoption
            </button>
            <button
              type="button"
              className="adoption__button adoption__button--primary"
              onClick={() => {
                setConfirmingDiscard(false);
                onDiscard();
              }}
            >
              Discard and review again
            </button>
          </div>
        </div>
      )}

      {phase === "complete" && (
        <div
          className="adoption__success"
          ref={successRef}
          tabIndex={-1}
          role="status"
        >
          <p className="adoption__success-title">
            Workspace ready. Original sources were kept.
          </p>
          {accounting && (
            <p>
              {accounting.adopted} adopted, {accounting.deferred} left for
              later, {accounting.blocked} not adopted.
            </p>
          )}
        </div>
      )}

      <p id={liveId} className="adoption__progress" role="status">
        {progress ?? ""}
      </p>

      <footer className="adoption__footer">
        <p className="adoption__footnote">
          Review is not a migration. Backup failure stops adoption.
        </p>
        <div className="adoption__actions">
          {(phase === "review" || phase === "paused") && (
            <button
              type="button"
              className="adoption__button"
              onClick={onCancel}
            >
              Cancel
            </button>
          )}
          {phase === "paused" && (
            <button
              type="button"
              className="adoption__button"
              onClick={() => {
                if (backupDetailsRef.current)
                  backupDetailsRef.current.open = true;
                backupDetailsRef.current?.querySelector("summary")?.focus();
              }}
            >
              Review backup
            </button>
          )}
          {phase === "paused" && (
            <button
              type="button"
              ref={discardRef}
              className="adoption__button"
              aria-expanded={confirmingDiscard}
              aria-controls={confirmDiscardId}
              onClick={() => setConfirmingDiscard((open) => !open)}
            >
              Discard this unfinished adoption
            </button>
          )}
          {/* One element from review through paused to running, so the
              button that was pressed keeps focus when the run starts. */}
          {(phase === "review" || phase === "paused" || running) && (
            <button
              type="button"
              className="adoption__button adoption__button--primary"
              aria-disabled={running || (phase === "review" && blocked)}
              aria-describedby={
                running || (phase === "review" && blocked)
                  ? reasonId
                  : undefined
              }
              onClick={phase === "paused" ? onResume : handleConfirm}
            >
              {running
                ? "Adopting\u2026"
                : phase === "paused"
                  ? "Resume adoption"
                  : confirmLabel}
            </button>
          )}
          {phase === "complete" && (
            <button
              type="button"
              className="adoption__button adoption__button--primary"
              onClick={onOpenWorkspace}
            >
              Open workspace
            </button>
          )}
        </div>
        {(blocked || running) && phase !== "complete" && (
          <p id={reasonId} className="adoption__note">
            {blockedSummary}
          </p>
        )}
      </footer>
    </main>
  );
};

const SourceDetails = ({ inventories }: { inventories: SourceInventory[] }) => {
  const titleOf = (inv: SourceInventory, id: string): string => {
    const found = inv.items.find((item) => item.id === id);
    return found?.title ? `"${found.title}"` : id;
  };
  return (
    <div className="adoption__detail-list">
      {inventories.map((inv) => (
        <section key={inv.sourceId}>
          <h3 className="adoption__subheading">{inv.label}</h3>
          {!hasData(inv) && <p className="adoption__note">Nothing found.</p>}
          {inv.corrupt.length > 0 && (
            <>
              <p className="adoption__note">Records that cannot be read:</p>
              <ul className="adoption__reasons">
                {inv.corrupt.map((c) => (
                  <li key={`${c.path}`}>
                    {c.path}: {c.reason}
                  </li>
                ))}
              </ul>
            </>
          )}
          {inv.unresolved.length > 0 && (
            <>
              <p className="adoption__note">
                Notes that a collection or conversation points at and that were
                not found:
              </p>
              <ul className="adoption__reasons">
                {inv.unresolved.map((u) => (
                  <li key={`${u.fromId}-${u.where}`}>
                    {u.fromKind} {titleOf(inv, u.fromId)} points at note{" "}
                    {u.missingNoteId} ({u.where})
                  </li>
                ))}
              </ul>
            </>
          )}
          {inv.items.length > 0 && (
            <ul className="adoption__reasons">
              {inv.items.map((item) => (
                <li key={`${item.kind}-${item.id}-${item.path}`}>
                  {item.kind} {item.title ? `"${item.title}"` : item.id}, id{" "}
                  {item.id}, from {item.provenance}
                  {item.annotations.length > 0
                    ? `, ${item.annotations.join(", ")}`
                    : ""}
                  {item.collection
                    ? `, ${plural(item.collection.chapterIds.length, ["chapter", "chapters"])}`
                    : ""}
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
};
