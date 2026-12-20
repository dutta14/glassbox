// Contract: specs/roadmap-architecture/ai-03-safe-archive-import.md (D1, D8, D9)
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import type { Note } from "../types";
import type {
  AuthorshipClass,
  ProvenanceDoc,
  TypedDate,
} from "../provenance/types";
import { buildPreview, previewCounts, TAGS_OR_FORMAT } from "../import/preview";
import {
  defaultChoice,
  planImport,
  retryFailed,
  runImport,
  willWrite,
  type RunDeps,
} from "../import/run";
import { isMarkdownName, readSource } from "../import/source";
import type {
  ChangeAction,
  ImportReport,
  PreviewRow,
  RowChoice,
  SourceRecord,
} from "../import/types";
import { createId as defaultCreateId } from "../storage/notes";
import { useMediaQuery } from "../hooks/useMediaQuery";
import "../styles/ImportDialog.css";

export interface ImportDestination {
  label: string;
  kind: "folder" | "browser";
}

export interface ImportDialogProps {
  notes: readonly Note[];
  doc: ProvenanceDoc;
  commit: RunDeps["commit"];
  importNotes: RunDeps["importNotes"];
  destination: ImportDestination;
  onClose: () => void;
  createId?: () => string;
  now?: () => Date;
  /** Starts at the preview with these already read. For stories and tests. */
  initialSources?: readonly SourceRecord[];
}

type Phase = "choose" | "reading" | "preview" | "report";

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

const DESTINATION_KIND: Record<ImportDestination["kind"], string> = {
  folder: "local folder",
  browser: "this browser",
};

const CLASSIFICATION: Record<AuthorshipClass, string> = {
  owner: "Owner-authored",
  other: "Other author",
  unknown: "Unknown",
};

const DECLARATION: Record<PreviewRow["authorship"]["origin"], string> = {
  "source metadata": "Source metadata",
  "owner declaration": "Owner declaration",
  none: "No declaration",
};

const DATE_TYPE: Record<TypedDate["type"], string> = {
  published: "Published",
  created: "Created",
  modified: "Modified",
};

const CHANGE_LABEL: Record<ChangeAction, string> = {
  update: "Update note",
  keep: "Keep current",
  skip: "Skip",
};

const formatDate = (date: TypedDate): string =>
  new Date(date.value).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    ...(date.precision === "instant"
      ? { hour: "numeric", minute: "2-digit" }
      : {}),
  });

const STATUS_CLASS: Record<PreviewRow["status"], string> = {
  Ready: "ready",
  "Needs review": "review",
  Excluded: "excluded",
  "Already imported": "imported",
  "Cannot read": "unreadable",
};

/* Announcements are throttled to every tenth item or once a second, so a
   screen reader is told how far along things are without being talked over. */
const useThrottledAnnouncer = () => {
  const [message, setMessage] = useState("");
  const last = useRef(0);
  const announce = useCallback((text: string, done: number, total: number) => {
    const now = Date.now();
    if (done === total || done % 10 === 0 || now - last.current >= 1000) {
      last.current = now;
      setMessage(text);
    }
  }, []);
  return { message, announce, say: setMessage };
};

const isHidden = (file: File): boolean => {
  const path = file.webkitRelativePath || file.name;
  return path.split("/").some((part) => part.startsWith("."));
};

/**
 * Bring Markdown in without changing it. Reading the files grants nothing:
 * they arrive through file inputs, which give a read-only snapshot and no
 * handle to write back with. Nothing is saved until Import selected.
 */
export const ImportDialog = ({
  notes,
  doc,
  commit,
  importNotes,
  destination,
  onClose,
  createId = defaultCreateId,
  now = () => new Date(),
  initialSources,
}: ImportDialogProps) => {
  const [phase, setPhase] = useState<Phase>(
    initialSources ? "preview" : "choose",
  );
  const [sources, setSources] = useState<readonly SourceRecord[]>(
    initialSources ?? [],
  );
  const [ignored, setIgnored] = useState(0);
  const [emptyPick, setEmptyPick] = useState(false);
  const [reading, setReading] = useState({ done: 0, total: 0 });
  const [saving, setSaving] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [report, setReport] = useState<ImportReport | null>(null);
  const [choices, setChoices] = useState<ReadonlyMap<string, RowChoice>>(
    new Map(),
  );
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const { message, announce, say } = useThrottledAnnouncer();
  const dialogRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();

  /* The preview is computed against the library as it was when the files
     were read. It is a picture of what would happen, held still while the
     owner decides. */
  const [snapshot, setSnapshot] = useState(() => ({ notes, doc }));
  const rows = useMemo(
    () => buildPreview(sources, snapshot.notes, snapshot.doc),
    [sources, snapshot],
  );
  const choiceOf = useCallback(
    (row: PreviewRow) => choices.get(row.key) ?? defaultChoice(row),
    [choices],
  );

  const busy = phase === "reading" || saving !== null;

  useEffect(() => {
    headingRef.current?.focus();
  }, [phase]);

  useEffect(() => {
    const root = document.getElementById("root");
    if (!root) return;
    const hadInert = root.hasAttribute("inert");
    root.setAttribute("inert", "");
    return () => {
      if (!hadInert) root.removeAttribute("inert");
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        // Writes that have started are allowed to finish and be reported.
        if (!busy) onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const root = dialogRef.current;
      if (!root) return;
      const focusables = Array.from(
        root.querySelectorAll<HTMLElement>(FOCUSABLE),
      ).filter((el) => !el.closest("[inert]"));
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === headingRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const readFiles = async (list: FileList | null, fromFolder: boolean) => {
    const all = Array.from(list ?? []);
    if (all.length === 0) return;
    // A folder is filtered to Markdown; a file picked by name is always
    // shown, so a wrong pick is explained rather than silently dropped.
    const picked = fromFolder
      ? all.filter((f) => !isHidden(f) && isMarkdownName(f.name))
      : all;
    const skipped = all.length - picked.length;
    setIgnored(skipped);
    if (picked.length === 0) {
      setEmptyPick(true);
      say(
        `No Markdown files found.${skipped > 0 ? ` ${skipped} other files ignored.` : ""}`,
      );
      return;
    }
    setEmptyPick(false);
    setPhase("reading");
    setReading({ done: 0, total: picked.length });
    const read: SourceRecord[] = [];
    for (const file of picked) {
      read.push(await readSource(file, file.webkitRelativePath || undefined));
      setReading({ done: read.length, total: picked.length });
      announce(
        `Reading ${read.length} of ${picked.length} files`,
        read.length,
        picked.length,
      );
    }
    setSnapshot({ notes, doc });
    setSources(read);
    setChoices(new Map());
    setFocusedKey(null);
    setPhase("preview");
  };

  const onPick =
    (fromFolder: boolean) => (event: ChangeEvent<HTMLInputElement>) => {
      void readFiles(event.target.files, fromFolder);
      event.target.value = "";
    };

  const deps = (): RunDeps => ({
    commit,
    importNotes,
    onProgress: (done, total) => {
      setSaving({ done, total });
      announce(`Saving ${done} of ${total} notes`, done, total);
    },
  });

  const finish = (result: ImportReport) => {
    setSaving(null);
    setReport(result);
    const { saved, skipped, failed, pending } = result.counts;
    say(
      `${failed + pending > 0 ? "Some notes were not saved." : "Import finished."} Saved ${saved}, skipped ${skipped}, failed ${failed + pending}.`,
    );
    setPhase("report");
  };

  const runSelected = async () => {
    const plan = planImport(rows, choices, {
      importedAt: now().toISOString(),
      createId,
      library: notes,
      doc,
    });
    setSaving({ done: 0, total: plan.notes.length });
    finish(await runImport(plan, deps()));
  };

  const retry = async () => {
    if (!report) return;
    const total = report.counts.failed + report.counts.pending;
    setSaving({ done: 0, total });
    finish(await retryFailed(report, deps()));
  };

  const setChoice = (row: PreviewRow, patch: Partial<RowChoice>) =>
    setChoices((current) => {
      const next = new Map(current);
      next.set(row.key, { ...choiceOf(row), ...patch });
      return next;
    });

  const acting = rows.filter((row) => {
    const choice = choiceOf(row);
    return (
      willWrite(row, choice) ||
      (row.changed !== null && row.selectable && choice.changeAction === "keep")
    );
  }).length;

  let body: ReactNode;
  if (phase === "choose")
    body = (
      <ChoosePhase
        headingRef={headingRef}
        titleId={titleId}
        empty={emptyPick}
        ignored={ignored}
        onPickFiles={onPick(false)}
        onPickFolder={onPick(true)}
        onCancel={onClose}
      />
    );
  else if (phase === "reading")
    body = (
      <section className="import-dialog__phase">
        <h2
          id={titleId}
          ref={headingRef}
          tabIndex={-1}
          className="import-dialog__heading"
        >
          Reading files
        </h2>
        <progress
          className="import-dialog__progress"
          value={reading.done}
          max={reading.total}
          aria-label="Files read"
        />
        <p className="import-dialog__muted">
          {reading.done} of {reading.total} files read. Nothing has been saved.
        </p>
      </section>
    );
  else if (phase === "preview")
    body = (
      <PreviewPhase
        headingRef={headingRef}
        titleId={titleId}
        rows={rows}
        ignored={ignored}
        destination={destination}
        choiceOf={choiceOf}
        setChoice={setChoice}
        focusedKey={focusedKey ?? rows[0]?.key ?? null}
        onFocusRow={setFocusedKey}
        acting={acting}
        saving={saving}
        onImport={() => void runSelected()}
        onCancel={onClose}
      />
    );
  else if (report)
    body = (
      <ReportPhase
        headingRef={headingRef}
        titleId={titleId}
        report={report}
        saving={saving}
        onRetry={() => void retry()}
        onClose={onClose}
      />
    );

  return createPortal(
    <div
      className="import-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy && phase !== "report")
          onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={busy || undefined}
        className="import-dialog"
      >
        {body}
        <p className="sr-only" role="status" aria-live="polite">
          {message}
        </p>
      </div>
    </div>,
    document.body,
  );
};

interface HeadingProps {
  headingRef: RefObject<HTMLHeadingElement | null>;
  titleId: string;
}

const ChoosePhase = ({
  headingRef,
  titleId,
  empty,
  ignored,
  onPickFiles,
  onPickFolder,
  onCancel,
}: HeadingProps & {
  empty: boolean;
  ignored: number;
  onPickFiles: (e: ChangeEvent<HTMLInputElement>) => void;
  onPickFolder: (e: ChangeEvent<HTMLInputElement>) => void;
  onCancel: () => void;
}) => (
  <section className="import-dialog__phase">
    <p className="import-dialog__eyebrow">Import Markdown</p>
    <h2
      id={titleId}
      ref={headingRef}
      tabIndex={-1}
      className="import-dialog__heading"
    >
      Keep the writing. Keep its context.
    </h2>
    <p className="import-dialog__lede">
      Choose Markdown files or a folder. You'll see what would happen to each
      one before anything is saved.
    </p>
    <p className="import-dialog__fixed">
      Original files will not be changed. Nothing has been saved yet.
    </p>
    <div className="import-dialog__pickers">
      <label className="import-dialog__picker">
        <input
          type="file"
          className="import-dialog__file"
          multiple
          accept=".md,.markdown,text/markdown"
          onChange={onPickFiles}
        />
        Choose files
      </label>
      <label className="import-dialog__picker">
        <input
          type="file"
          className="import-dialog__file"
          // Not in React's typings, but every current browser supports it.
          {...{ webkitdirectory: "" }}
          multiple
          onChange={onPickFolder}
        />
        Choose a folder
      </label>
    </div>
    {empty && (
      <p className="import-dialog__muted">
        No Markdown files found.
        {ignored > 0 && ` ${ignored} other files ignored.`}
      </p>
    )}
    <div className="import-dialog__footer-actions">
      <button
        type="button"
        className="import-dialog__button"
        onClick={onCancel}
      >
        Cancel
      </button>
    </div>
  </section>
);

const authorshipSummary = (row: PreviewRow, choice: RowChoice) => {
  if (choice.authorship !== null)
    return {
      label: CLASSIFICATION[choice.authorship],
      origin: DECLARATION["owner declaration"],
    };
  const { authorship } = row;
  if (authorship.conflicts.length > 0)
    return { label: "Conflicting declarations", origin: "Not inferred" };
  const names =
    authorship.classification === "other" &&
    authorship.declaredAuthors.length > 0
      ? `: ${authorship.declaredAuthors.join(", ")}`
      : "";
  return {
    label: `${CLASSIFICATION[authorship.classification]}${names}`,
    origin: DECLARATION[authorship.origin],
  };
};

const actionText = (row: PreviewRow, choice: RowChoice): string => {
  if (!row.selectable)
    return row.reason.startsWith("Exact duplicate") ? "Skip duplicate" : "Skip";
  if (row.changed) return CHANGE_LABEL[choice.changeAction];
  return choice.selected ? "Import" : "Skip";
};

interface PreviewPhaseProps extends HeadingProps {
  rows: PreviewRow[];
  ignored: number;
  destination: ImportDestination;
  choiceOf: (row: PreviewRow) => RowChoice;
  setChoice: (row: PreviewRow, patch: Partial<RowChoice>) => void;
  focusedKey: string | null;
  onFocusRow: (key: string) => void;
  acting: number;
  saving: { done: number; total: number } | null;
  onImport: () => void;
  onCancel: () => void;
}

const PreviewPhase = ({
  headingRef,
  titleId,
  rows,
  ignored,
  destination,
  choiceOf,
  setChoice,
  focusedKey,
  onFocusRow,
  acting,
  saving,
  onImport,
  onCancel,
}: PreviewPhaseProps) => {
  const small = useMediaQuery("(max-width: 767px)");
  const detailRef = useRef<HTMLHeadingElement>(null);
  const counts = previewCounts(rows, (row) => choiceOf(row).selected);
  const focused = rows.find((r) => r.key === focusedKey) ?? null;
  const remote = rows.some((r) => r.source.remoteImages > 0);

  const review = (row: PreviewRow) => {
    onFocusRow(row.key);
    requestAnimationFrame(() => detailRef.current?.focus());
  };

  const detail = focused && (
    <DetailPanel
      row={focused}
      choice={choiceOf(focused)}
      setChoice={(patch) => setChoice(focused, patch)}
      headingRef={detailRef}
    />
  );

  return (
    <section className="import-dialog__phase">
      <p className="import-dialog__eyebrow">Import Markdown · Preview only</p>
      <h2
        id={titleId}
        ref={headingRef}
        tabIndex={-1}
        className="import-dialog__heading"
      >
        Keep the writing. Keep its context.
      </h2>
      <p className="import-dialog__lede">
        {rows.length} selected {rows.length === 1 ? "file" : "files"} →
        destination: <strong>{destination.label}</strong> (
        {DESTINATION_KIND[destination.kind]})
        {ignored > 0 && ` · ${ignored} other files ignored`}
      </p>
      <p className="import-dialog__fixed">
        Original files will not be changed. Nothing has been saved yet.
      </p>

      <div className="import-dialog__table-wrap">
        <table className="import-table">
          <thead>
            <tr>
              <th scope="col">Source</th>
              <th scope="col">Status</th>
              <th scope="col">Source date</th>
              <th scope="col">Authorship</th>
              <th scope="col">Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const choice = choiceOf(row);
              const isFocused = row.key === focusedKey;
              return (
                <PreviewTableRow
                  key={row.key}
                  row={row}
                  choice={choice}
                  focused={isFocused}
                  onFocus={() => onFocusRow(row.key)}
                  onToggle={(checked) =>
                    setChoice(
                      row,
                      row.changed
                        ? { changeAction: checked ? "update" : "skip" }
                        : { selected: checked },
                    )
                  }
                  onReview={() => review(row)}
                  detail={small && isFocused ? detail : null}
                />
              );
            })}
          </tbody>
        </table>
      </div>

      {!small && detail}

      <p className="import-dialog__notice">
        Excluded notes stay out of Ask.
        {remote &&
          " Remote images are not fetched during import; HTTP(S) images may contact external hosts when later read."}
      </p>

      <footer className="import-dialog__footer">
        <div className="import-dialog__summary">
          <p>
            {counts.readySelected} ready and selected · {counts.needReview} need
            review · {counts.excluded} excluded · {counts.alreadyImported}{" "}
            already imported
            {counts.cannotRead > 0 && ` · ${counts.cannotRead} cannot read`}
          </p>
          <p className="import-dialog__muted">
            {saving
              ? `Saving ${saving.done} of ${saving.total} notes…`
              : "Only successfully saved imports become searchable."}
          </p>
        </div>
        <div className="import-dialog__footer-actions">
          <button
            type="button"
            className="import-dialog__button"
            onClick={onCancel}
            disabled={saving !== null}
          >
            Cancel
          </button>
          <button
            type="button"
            className="import-dialog__button import-dialog__button--primary"
            onClick={onImport}
            disabled={acting === 0 || saving !== null}
          >
            Import selected ({acting})
          </button>
        </div>
      </footer>
    </section>
  );
};

const PreviewTableRow = ({
  row,
  choice,
  focused,
  onFocus,
  onToggle,
  onReview,
  detail,
}: {
  row: PreviewRow;
  choice: RowChoice;
  focused: boolean;
  onFocus: () => void;
  onToggle: (checked: boolean) => void;
  onReview: () => void;
  detail: ReactNode;
}) => {
  const { source } = row;
  const date = source.sourceDate;
  const authorship = authorshipSummary(row, choice);
  const checked = row.changed
    ? choice.changeAction === "update"
    : choice.selected;
  const updateLocked = row.changed?.updateLocked ?? null;
  const lockedId = useId();
  return (
    <>
      <tr
        className="import-table__row"
        data-focused={focused || undefined}
        onFocusCapture={onFocus}
        onClick={onFocus}
      >
        <td data-label="Source">
          <label className="import-table__source">
            <input
              type="checkbox"
              checked={row.selectable && checked}
              disabled={!row.selectable || updateLocked !== null}
              aria-describedby={updateLocked ? lockedId : undefined}
              onChange={(e) => onToggle(e.target.checked)}
            />
            <span className="import-table__name">{source.path}</span>
          </label>
          <span className="import-table__reason">{row.reason}</span>
          {updateLocked && (
            <span id={lockedId} className="import-table__sub">
              {updateLocked}
            </span>
          )}
        </td>
        <td data-label="Status">
          <span
            className={`import-status import-status--${STATUS_CLASS[row.status]}`}
          >
            {row.status}
          </span>
        </td>
        <td data-label="Source date">
          {date ? (
            <>
              <span>{formatDate(date)}</span>
              <span className="import-table__sub">
                {DATE_TYPE[date.type]} · {date.origin}
              </span>
            </>
          ) : row.status === "Cannot read" ? (
            <span className="import-table__sub">Not read</span>
          ) : (
            <>
              <span>Unknown</span>
              <span className="import-table__sub">
                Import time kept separately
              </span>
            </>
          )}
        </td>
        <td data-label="Authorship">
          <span>{authorship.label}</span>
          <span className="import-table__sub">{authorship.origin}</span>
        </td>
        <td data-label="Action">
          <span className="import-table__action">
            {actionText(row, choice)}
          </span>
          <button
            type="button"
            className="import-dialog__link"
            aria-label={`Review ${source.path}`}
            onClick={onReview}
          >
            Review
          </button>
        </td>
      </tr>
      {detail && (
        <tr className="import-table__detail-row">
          <td colSpan={5}>{detail}</td>
        </tr>
      )}
    </>
  );
};

const DetailPanel = ({
  row,
  choice,
  setChoice,
  headingRef,
}: {
  row: PreviewRow;
  choice: RowChoice;
  setChoice: (patch: Partial<RowChoice>) => void;
  headingRef: RefObject<HTMLHeadingElement | null>;
}) => {
  const { source } = row;
  const authorshipName = useId();
  const changeName = useId();
  const changeLockedId = useId();
  const declared = row.authorship;
  const problems = [
    ...row.reviewReasons.filter((r) => r !== row.reason),
    ...source.metadataIssues,
    ...declared.conflicts,
  ];
  const editable = row.selectable;

  return (
    <section className="import-detail" aria-labelledby={`${authorshipName}-h`}>
      <h3
        id={`${authorshipName}-h`}
        ref={headingRef}
        tabIndex={-1}
        className="import-detail__heading"
      >
        Selected: {source.path}
      </h3>
      <div className="import-detail__grid">
        <dl className="import-detail__facts">
          <dt>Title</dt>
          <dd>
            {source.title || "Untitled"}{" "}
            <span className="import-table__sub">from {source.titleOrigin}</span>
          </dd>
          <dt>Source date</dt>
          <dd>
            {source.sourceDate
              ? `${formatDate(source.sourceDate)} (${DATE_TYPE[source.sourceDate.type]} · ${source.sourceDate.origin})`
              : "Unknown. Import time kept separately"}
          </dd>
          {source.otherDates.map((d) => (
            <dd key={`${d.type}-${d.value}`} className="import-table__sub">
              Also {DATE_TYPE[d.type].toLowerCase()} {formatDate(d)} ({d.origin}
              )
            </dd>
          ))}
          <dt>Source author</dt>
          <dd>
            {declared.declaredAuthors.length > 0
              ? declared.declaredAuthors.join(", ")
              : "None declared"}
          </dd>
          <dt>Declaration source</dt>
          <dd>{DECLARATION[declared.origin]}</dd>
          {declared.quotation && (
            <>
              <dt>Quoted from</dt>
              <dd>{declared.quotation}</dd>
            </>
          )}
        </dl>

        <div className="import-detail__choices">
          <fieldset className="import-detail__group" disabled={!editable}>
            <legend>Authorship</legend>
            <label>
              <input
                type="radio"
                name={authorshipName}
                checked={choice.authorship === null}
                onChange={() => setChoice({ authorship: null })}
              />
              As the source declares (
              {declared.conflicts.length > 0
                ? "conflicting"
                : CLASSIFICATION[declared.classification]}
              )
            </label>
            {(["owner", "other", "unknown"] as const).map((c) => (
              <label key={c}>
                <input
                  type="radio"
                  name={authorshipName}
                  checked={choice.authorship === c}
                  onChange={() => setChoice({ authorship: c })}
                />
                {CLASSIFICATION[c]}
              </label>
            ))}
            <p className="import-table__sub">
              Recorded as your declaration. Glassbox doesn't verify who wrote
              it.
            </p>
          </fieldset>

          <label className="import-detail__check">
            <input
              type="checkbox"
              checked={choice.keepOutOfAsk || source.excluded}
              disabled={!editable || source.excluded}
              onChange={(e) => setChoice({ keepOutOfAsk: e.target.checked })}
            />
            Keep out of Ask
          </label>

          {row.changed && (
            <fieldset
              className="import-detail__group"
              disabled={!editable}
              aria-describedby={
                row.changed.updateLocked ? changeLockedId : undefined
              }
            >
              <legend>This file changed since you imported it</legend>
              {(row.changed.updateLocked
                ? (["keep", "skip"] as const)
                : (["update", "keep", "skip"] as const)
              ).map((a) => (
                <label key={a}>
                  <input
                    type="radio"
                    name={changeName}
                    checked={choice.changeAction === a}
                    onChange={() => setChoice({ changeAction: a })}
                  />
                  {CHANGE_LABEL[a]}
                </label>
              ))}
              {row.changed.updateLocked && (
                <p id={changeLockedId} className="import-detail__warning">
                  {row.changed.updateLocked}
                </p>
              )}
              {!row.changed.updateLocked && row.changed.editedSinceImport && (
                <p className="import-detail__warning">
                  Edited in Glassbox since import. Updating replaces those
                  edits.
                </p>
              )}
              {!row.changed.updateLocked && row.changed.tagsOrFormatDiffer && (
                <p className="import-detail__warning">{TAGS_OR_FORMAT}</p>
              )}
            </fieldset>
          )}
        </div>

        <div className="import-detail__conversion">
          <h4 className="import-detail__subheading">Conversion</h4>
          <ul>
            <li>A new Markdown copy in Glassbox. The original is unchanged.</li>
            {source.conversions.map((c) => (
              <li key={c}>{c}</li>
            ))}
            {source.remoteImages > 0 && (
              <li>
                {source.remoteImages} remote{" "}
                {source.remoteImages === 1 ? "image" : "images"}, not fetched
              </li>
            )}
          </ul>
          {problems.length > 0 && (
            <>
              <h4 className="import-detail__subheading">Needs your eye</h4>
              <ul>
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
      <details className="import-detail__original">
        <summary>Inspect original</summary>
        <pre>
          {source.rawFrontMatter ??
            (source.frontMatterState === "unclosed"
              ? "The metadata block was never closed, so the whole file is kept as text."
              : "No metadata block.")}
        </pre>
      </details>
    </section>
  );
};

const OUTCOME: Record<ImportReport["rows"][number]["outcome"], string> = {
  saved: "Saved",
  skipped: "Skipped",
  failed: "Failed",
  pending: "Not saved yet",
};

const ReportPhase = ({
  headingRef,
  titleId,
  report,
  saving,
  onRetry,
  onClose,
}: HeadingProps & {
  report: ImportReport;
  saving: { done: number; total: number } | null;
  onRetry: () => void;
  onClose: () => void;
}) => {
  const { saved, skipped, failed, pending } = report.counts;
  const unsaved = failed + pending;
  return (
    <section className="import-dialog__phase">
      <p className="import-dialog__eyebrow">Import Markdown</p>
      <h2
        id={titleId}
        ref={headingRef}
        tabIndex={-1}
        className="import-dialog__heading"
      >
        {unsaved > 0 ? "Some notes were not saved" : "Import finished"}
      </h2>
      <p className="import-dialog__lede">
        Saved {saved} · Skipped {skipped} · Failed {failed}
        {pending > 0 && ` · Not saved yet ${pending}`}
      </p>
      {unsaved > 0 && (
        <p className="import-dialog__notice import-dialog__notice--warning">
          Some notes were not saved. Review failures before retrying.
        </p>
      )}
      <ul className="import-report">
        {report.rows.map((r, i) => (
          <li
            key={`${i}:${r.path}`}
            className="import-report__row"
            data-outcome={r.outcome}
          >
            <span className="import-table__name">{r.path}</span>
            <span className="import-report__outcome">{OUTCOME[r.outcome]}</span>
            {r.reason && r.reason !== OUTCOME[r.outcome] && (
              <span className="import-table__sub">{r.reason}</span>
            )}
          </li>
        ))}
      </ul>
      <footer className="import-dialog__footer">
        <p className="import-dialog__muted">
          {saving
            ? `Saving ${saving.done} of ${saving.total} notes…`
            : "Only successfully saved imports become searchable."}
        </p>
        <div className="import-dialog__footer-actions">
          {unsaved > 0 && (
            <button
              type="button"
              className="import-dialog__button"
              onClick={onRetry}
              disabled={saving !== null}
            >
              Retry failed files
            </button>
          )}
          <button
            type="button"
            className="import-dialog__button import-dialog__button--primary"
            onClick={onClose}
            disabled={saving !== null}
          >
            Close import
          </button>
        </div>
      </footer>
    </section>
  );
};
