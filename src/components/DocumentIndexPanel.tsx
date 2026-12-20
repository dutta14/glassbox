// Contract: specs/roadmap-architecture/editor-03-document-index.md (D12, D13, D16, D17)
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import * as api from "../docindex/api";
import type { IndexStatus, NotIndexed } from "../docindex/types";
import { INDEX_COPY } from "./documentIndexCopy";
import "../styles/DocumentIndexPanel.css";

/** What the live region says on entering a state; nothing for progress. */
const ANNOUNCE: Partial<Record<IndexStatus["state"], string>> = {
  ready: INDEX_COPY.ready,
  stale: INDEX_COPY.stale,
  "memory-only": INDEX_COPY.memoryOnly,
};

const statusLine = (status: IndexStatus): string => {
  switch (status.state) {
    case "idle":
      return INDEX_COPY.starting;
    case "building":
      return INDEX_COPY.building(status.done, status.total);
    case "ready":
      return INDEX_COPY.ready;
    case "stale":
      return INDEX_COPY.stale;
    case "memory-only":
      return INDEX_COPY.memoryOnly;
  }
};

export interface DocumentIndexPanelViewProps {
  status: IndexStatus;
  notIndexed: readonly NotIndexed[];
  excluded: readonly string[];
  onRebuild: () => void;
  onCancelRebuild: () => void;
  onSaveExcluded: (prefixes: string[]) => void;
}

/** The panel without its data source, for stories and tests. */
export const DocumentIndexPanelView = ({
  status,
  notIndexed,
  excluded,
  onRebuild,
  onCancelRebuild,
  onSaveExcluded,
}: DocumentIndexPanelViewProps) => {
  const statusId = useId();
  const confirmTextId = useId();
  const prefixesId = useId();
  const [confirming, setConfirming] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [announcedFor, setAnnouncedFor] = useState(status.state);
  const [draft, setDraft] = useState(() => excluded.join("\n"));
  const [draftFor, setDraftFor] = useState(excluded);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  /* One announcement per transition; progress ticks never reach the region.
     States without a message empty it, so the same message after a rebuild
     is a text change that screen readers announce again. */
  if (announcedFor !== status.state) {
    setAnnouncedFor(status.state);
    setAnnouncement(ANNOUNCE[status.state] ?? "");
  }

  if (draftFor !== excluded) {
    setDraftFor(excluded);
    setDraft(excluded.join("\n"));
  }

  // Focus moves in the same commit the confirmation or the trigger appears.
  useLayoutEffect(() => {
    if (confirming) confirmRef.current?.focus();
    else if (returnFocus.current) {
      returnFocus.current = false;
      triggerRef.current?.focus();
    }
  }, [confirming]);

  const dismiss = () => {
    returnFocus.current = true;
    setConfirming(false);
  };

  const onConfirmKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape") return;
    // Escape closes the confirmation, not the settings dialog around it.
    event.stopPropagation();
    event.nativeEvent.stopImmediatePropagation();
    dismiss();
  };

  const showProgress = status.total > 0 && status.done < status.total;

  return (
    <div className="index-panel">
      <p className="index-panel__intro">{INDEX_COPY.intro}</p>

      <div className="index-panel__status">
        <p id={statusId} className="index-panel__line">
          {statusLine(status)}
        </p>
        {status.state === "ready" && (
          <p className="index-panel__detail">
            {INDEX_COPY.readyDetail(status.total, status.notIndexed)}
          </p>
        )}
        {showProgress && (
          <progress
            className="index-panel__progress"
            aria-labelledby={statusId}
            value={status.done}
            max={status.total}
          />
        )}
      </div>
      <div role="status" className="sr-only">
        {announcement}
      </div>

      {confirming ? (
        <div
          className="index-panel__confirm"
          role="group"
          aria-labelledby={confirmTextId}
          onKeyDown={onConfirmKey}
        >
          <p id={confirmTextId} className="index-panel__detail">
            {INDEX_COPY.confirm}
          </p>
          <div className="index-panel__actions">
            <button
              ref={confirmRef}
              type="button"
              className="index-panel__action index-panel__action--primary"
              onClick={() => {
                returnFocus.current = true;
                setConfirming(false);
                onRebuild();
              }}
            >
              {INDEX_COPY.rebuild}
            </button>
            <button
              type="button"
              className="index-panel__action"
              onClick={dismiss}
            >
              {INDEX_COPY.cancel}
            </button>
          </div>
        </div>
      ) : (
        <div className="index-panel__actions">
          {/* One element for both labels, so focus stays put when a
              confirmed rebuild turns the trigger into its cancel. */}
          <button
            ref={triggerRef}
            type="button"
            className="index-panel__action"
            onClick={
              status.rebuilding ? onCancelRebuild : () => setConfirming(true)
            }
          >
            {status.rebuilding ? INDEX_COPY.cancelRebuild : INDEX_COPY.rebuild}
          </button>
        </div>
      )}

      {notIndexed.length > 0 && (
        <div className="index-panel__group">
          <h4 className="index-panel__heading">{INDEX_COPY.notIndexed}</h4>
          <ul className="index-panel__list">
            {notIndexed.map((entry) => (
              <li key={entry.key} className="index-panel__item">
                <span className="index-panel__path">
                  {entry.path ?? entry.key}
                </span>
                <span className="index-panel__reason">
                  {INDEX_COPY.reasons[entry.reason]}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="index-panel__group">
        <h4 className="index-panel__heading">{INDEX_COPY.excluded}</h4>
        {excluded.length === 0 ? (
          <p className="index-panel__detail">{INDEX_COPY.none}</p>
        ) : (
          <ul className="index-panel__list">
            {excluded.map((prefix) => (
              <li key={prefix} className="index-panel__path">
                {prefix}
              </li>
            ))}
          </ul>
        )}
        <details className="index-panel__edit">
          <summary className="index-panel__summary">
            {INDEX_COPY.editExcluded}
          </summary>
          <form
            className="index-panel__form"
            onSubmit={(event) => {
              event.preventDefault();
              onSaveExcluded(
                draft
                  .split("\n")
                  .map((line) => line.trim())
                  .filter((line) => line !== ""),
              );
            }}
          >
            <label htmlFor={prefixesId} className="index-panel__detail">
              {INDEX_COPY.excludedLabel}
            </label>
            <textarea
              id={prefixesId}
              className="index-panel__input"
              rows={3}
              spellCheck={false}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
            <div className="index-panel__actions">
              <button type="submit" className="index-panel__action">
                {INDEX_COPY.save}
              </button>
            </div>
          </form>
        </details>
      </div>
    </div>
  );
};

interface Snapshot {
  status: IndexStatus;
  notIndexed: NotIndexed[];
  excluded: string[];
}

const read = (): Snapshot => ({
  status: api.status(),
  notIndexed: api.notIndexedList(),
  excluded: api.excludedPrefixes(),
});

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/** The settings panel, reading the open workspace's index. */
const DocumentIndexPanel = () => {
  const [snapshot, setSnapshot] = useState(read);
  useEffect(() => {
    const update = () =>
      setSnapshot((previous) => {
        const next = read();
        // Keep the old array when unchanged, so the editor draft is not reset.
        if (sameList(previous.excluded, next.excluded))
          next.excluded = previous.excluded;
        return next;
      });
    update();
    return api.subscribe(update);
  }, []);
  return (
    <DocumentIndexPanelView
      status={snapshot.status}
      notIndexed={snapshot.notIndexed}
      excluded={snapshot.excluded}
      onRebuild={() => void api.rebuild()}
      onCancelRebuild={api.cancelRebuild}
      onSaveExcluded={api.setExcludedPrefixes}
    />
  );
};

export default DocumentIndexPanel;
