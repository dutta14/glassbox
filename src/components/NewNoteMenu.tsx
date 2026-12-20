import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useDismissable } from "../hooks/useDismissable";
import type { NoteFormat } from "../types";
import { COPY } from "../engine/copy";
import "../styles/NewNoteMenu.css";

interface NewNoteMenuProps {
  onCreate: (format: NoteFormat) => void;
  /** Opens the Markdown import. Absent where importing has no place. */
  onImport?: () => void;
  /** Why import can't be used right now. The item stays visible, with it. */
  importDisabledReason?: string | null;
  /** Set when nothing can be created: the id of the notice saying why. */
  disabledReasonId?: string | null;
}

/**
 * A split control rather than a menu, because the two choices are not equal.
 * Almost everything written here is prose, so "New note" stays a single click
 * and verse costs one deliberate extra step. Making both live behind one menu
 * would tax the common case to advertise the rare one.
 *
 * Not portalled, unlike the row menu: this sits above the rail's scroll area,
 * so nothing clips it and it can be positioned in normal flow.
 */
export const NewNoteMenu = ({
  onCreate,
  onImport,
  importDisabledReason = null,
  disabledReasonId = null,
}: NewNoteMenuProps) => {
  const [open, setOpen] = useState(false);
  const importReasonId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const firstItemRef = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => setOpen(false), []);

  useDismissable({
    open,
    onClose: close,
    parts: [rootRef, listRef],
    returnFocusTo: triggerRef,
  });

  useEffect(() => {
    if (!open) return;
    firstItemRef.current?.focus();
  }, [open]);

  /* Closed before the note is made, so focus can land on the new note's title
     instead of being pulled back to a menu that is still open. */
  const choose = (format: NoteFormat) => {
    setOpen(false);
    onCreate(format);
  };

  return (
    <div className="new-note" ref={rootRef}>
      <div className="new-note__row">
        {/* The link reads "New" and its name says what it makes, so the
            visible text stays a prefix of the spoken one. */}
        <button
          type="button"
          className="notes-rail__entry notes-rail__new new-note__primary"
          aria-label="New note"
          disabled={disabledReasonId !== null}
          aria-describedby={disabledReasonId ?? undefined}
          onClick={() => onCreate("prose")}
        >
          New
        </button>

        <button
          ref={triggerRef}
          type="button"
          className="new-note__disclosure"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label="New note options"
          disabled={disabledReasonId !== null}
          aria-describedby={disabledReasonId ?? undefined}
          onClick={() => setOpen(!open)}
        >
          <svg
            width="10"
            height="10"
            viewBox="0 0 12 12"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="m2.5 4.5 3.5 3.5 3.5-3.5"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>

      {open && (
        <div ref={listRef} className="new-note__list" role="menu">
          <button
            ref={firstItemRef}
            type="button"
            role="menuitem"
            className="new-note__item"
            onClick={() => choose("prose")}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              {/* Full measure lines for prose, ragged ones for verse: the
                  shape of the result, not a letterform to be read. */}
              <path
                d="M2.5 4h7M2.5 8h11M2.5 12h11"
                stroke="currentColor"
                strokeWidth="1.2"
                strokeLinecap="round"
              />
            </svg>
            Note
          </button>

          <button
            type="button"
            role="menuitem"
            className="new-note__item"
            onClick={() => choose("verse")}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M2.5 4h11M2.5 8h7M2.5 12h9"
                stroke="currentColor"
                strokeWidth="1.2"
                strokeLinecap="round"
              />
            </svg>
            Verse
          </button>

          {onImport && (
            <>
              <div className="new-note__separator" role="separator" />
              {/* aria-disabled rather than disabled, so the item can still
                  be reached and its reason read. */}
              <button
                type="button"
                role="menuitem"
                className="new-note__item"
                aria-disabled={importDisabledReason ? true : undefined}
                aria-describedby={
                  importDisabledReason ? importReasonId : undefined
                }
                onClick={() => {
                  if (importDisabledReason) return;
                  setOpen(false);
                  onImport();
                }}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M8 2.5v7m0 0-3-3m3 3 3-3M3 11.5v2h10v-2"
                    stroke="currentColor"
                    strokeWidth="1.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                {COPY.importMarkdown}
              </button>
              {importDisabledReason && (
                <p id={importReasonId} className="new-note__reason">
                  {COPY.importUnavailable}
                  {importDisabledReason}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
