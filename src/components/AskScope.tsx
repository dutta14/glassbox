import { useId, useRef, useState } from "react";
import { COPY } from "../engine/copy";
import "../styles/AskScope.css";

export interface ScopeChip {
  label: string;
  onRemove: () => void;
}

interface AskScopeProps {
  /** The applied interval, from a filter or the last question's date phrase. */
  dateChip: ScopeChip | null;
  /** Words added by Search this meaning. */
  meaningTerms: string[];
  onRemoveMeaning: () => void;
  from: string | null;
  to: string | null;
  onChangeDates: (from: string | null, to: string | null) => void;
  /** Where focus goes when the last chip is removed. */
  onFocusInput: () => void;
  disabled?: boolean;
}

/**
 * What the next question will be searched within, made visible and editable.
 * Nothing here runs a search on its own: a scope applies to the next question
 * asked, so changing a filter never replaces an answer the reader is reading.
 */
export const AskScope = ({
  dateChip,
  meaningTerms,
  onRemoveMeaning,
  from,
  to,
  onChangeDates,
  onFocusInput,
  disabled = false,
}: AskScopeProps) => {
  const [open, setOpen] = useState(from !== null || to !== null);
  const panelId = useId();
  const fromId = useId();
  const toId = useId();
  const meaningRemoveRef = useRef<HTMLButtonElement>(null);
  const meaningLabel =
    meaningTerms.length > 0 ? COPY.scopeMeaning(meaningTerms.join(", ")) : null;

  const removeDate = () => {
    dateChip?.onRemove();
    if (meaningRemoveRef.current) meaningRemoveRef.current.focus();
    else onFocusInput();
  };

  const removeMeaning = () => {
    onRemoveMeaning();
    onFocusInput();
  };

  return (
    <div className="ask-scope" role="group" aria-label={COPY.scopeRegion}>
      <div className="ask-scope__row">
        {dateChip && (
          <span className="ask-scope__chip">
            <span className="ask-scope__chip-text">{dateChip.label}</span>
            <button
              type="button"
              className="ask-scope__remove"
              aria-label={COPY.removeScope(dateChip.label)}
              onClick={removeDate}
              disabled={disabled}
            >
              <span aria-hidden="true">×</span>
            </button>
          </span>
        )}
        {meaningLabel && (
          <span className="ask-scope__chip">
            <span className="ask-scope__chip-text">{meaningLabel}</span>
            <button
              ref={meaningRemoveRef}
              type="button"
              className="ask-scope__remove"
              aria-label={COPY.removeScope(meaningLabel)}
              onClick={removeMeaning}
              disabled={disabled}
            >
              <span aria-hidden="true">×</span>
            </button>
          </span>
        )}
        <button
          type="button"
          className="ask-scope__toggle"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((v) => !v)}
          disabled={disabled}
        >
          <span className="ask-scope__chevron" aria-hidden="true" />
          {COPY.scopeDates}
        </button>
      </div>
      <div id={panelId} className="ask-scope__dates" hidden={!open}>
        <label className="ask-scope__field" htmlFor={fromId}>
          <span>{COPY.scopeFrom}</span>
          <input
            id={fromId}
            type="date"
            value={from ?? ""}
            max={to ?? undefined}
            disabled={disabled}
            onChange={(e) => onChangeDates(e.target.value || null, to)}
          />
        </label>
        <label className="ask-scope__field" htmlFor={toId}>
          <span>{COPY.scopeTo}</span>
          <input
            id={toId}
            type="date"
            value={to ?? ""}
            min={from ?? undefined}
            disabled={disabled}
            onChange={(e) => onChangeDates(from, e.target.value || null)}
          />
        </label>
      </div>
    </div>
  );
};
