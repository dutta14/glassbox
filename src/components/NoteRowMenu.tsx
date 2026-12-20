import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useDismissable } from "../hooks/useDismissable";
import type { NoteFormat } from "../types";
import { COPY } from "../engine/copy";
import { createPortal } from "react-dom";
import "../styles/NoteRowMenu.css";

interface NoteRowMenuProps {
  /** Generic on purpose. Used by note rows and by conversation rows. */
  itemId: string;
  itemLabel: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRequestDelete: () => void;
  /**
   * Both optional because this menu serves conversation rows too, and a chat
   * has no shape to change. Passing neither leaves the menu exactly as it was.
   */
  format?: NoteFormat;
  onToggleFormat?: () => void;
  /**
   * Why the format cannot change, for a Markdown document whose metadata is
   * never written (notes-04 D7). The item stays in the menu, disabled, with
   * this as its description.
   */
  formatLockedReason?: string | null;
  /**
   * Optional for the same reason as the format action: a chat cannot be a
   * chapter, so a conversation row passes nothing and no book item renders.
   */
  onAddToBook?: () => void;
  /** Collection rows name what they delete; note and chat rows say "Delete". */
  deleteLabel?: string;
  /** Set when the workspace cannot change: the id of the notice saying why. */
  lockedReasonId?: string | null;
}

interface MenuPosition {
  top: number;
  left: number;
}

/** Kept off screen until measured, so the first paint is never in the wrong
    place. */
const OFFSCREEN: MenuPosition = { top: -9999, left: -9999 };

const VIEWPORT_MARGIN = 8;

export const NoteRowMenu = ({
  itemId,
  itemLabel,
  open,
  onOpenChange,
  onRequestDelete,
  format,
  onToggleFormat,
  formatLockedReason = null,
  onAddToBook,
  deleteLabel = "Delete",
  lockedReasonId = null,
}: NoteRowMenuProps) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const firstItemRef = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = useState<MenuPosition>(OFFSCREEN);

  /**
   * The menu is portalled to the body rather than nested in the row, because
   * the rail's note list scrolls and would otherwise clip it at the right and
   * bottom edges. Escaping the rail means positioning it by hand.
   */
  useLayoutEffect(() => {
    if (!open) {
      setPosition(OFFSCREEN);
      return;
    }
    const trigger = triggerRef.current?.getBoundingClientRect();
    const list = listRef.current?.getBoundingClientRect();
    if (!trigger || !list) return;

    // Dropping the menu below the trigger left it level with the row beneath,
    // so it read as belonging to that row instead. It opens level with the top
    // of its own row, which is the list item the trigger sits in.
    const row = triggerRef.current?.closest("li")?.getBoundingClientRect();

    // Left edges line up, so the menu hangs off the trigger instead of
    // floating back across the row.
    let left = trigger.left;
    let top = (row ?? trigger).top;
    if (left + list.width > window.innerWidth - VIEWPORT_MARGIN) {
      left = Math.max(VIEWPORT_MARGIN, trigger.right - list.width);
    }
    // Pulled back onto screen rather than flipped, so it stays anchored near
    // the row it came from.
    if (top + list.height > window.innerHeight - VIEWPORT_MARGIN) {
      top = Math.max(
        VIEWPORT_MARGIN,
        window.innerHeight - VIEWPORT_MARGIN - list.height,
      );
    }
    setPosition({ top, left });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    firstItemRef.current?.focus();
  }, [open]);

  const close = useCallback(() => onOpenChange(false), [onOpenChange]);

  /* A chat row passes neither, and gets the menu it has always had. */
  const showFormat = format !== undefined && onToggleFormat !== undefined;
  const showAddToBook = onAddToBook !== undefined;
  const toVerse = format === "prose";

  useDismissable({
    open,
    onClose: close,
    parts: [rootRef, listRef],
    returnFocusTo: triggerRef,
  });

  return (
    <div className="note-row__menu" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="note-row__menu-trigger"
        data-menu-for={itemId}
        aria-haspopup="menu"
        aria-expanded={open}
        // Twenty identical "More actions" buttons are unusable in a screen
        // reader's element list, so each one names its own note.
        aria-label={`More actions for ${itemLabel}`}
        disabled={lockedReasonId !== null}
        aria-describedby={lockedReasonId ?? undefined}
        onClick={() => onOpenChange(!open)}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="3.5" cy="8" r="1.4" fill="currentColor" />
          <circle cx="8" cy="8" r="1.4" fill="currentColor" />
          <circle cx="12.5" cy="8" r="1.4" fill="currentColor" />
        </svg>
      </button>

      {open &&
        createPortal(
          <div
            ref={listRef}
            className="note-row__menu-list"
            role="menu"
            style={{ top: position.top, left: position.left }}
          >
            {showFormat && (
              <button
                ref={firstItemRef}
                type="button"
                role="menuitem"
                className="note-row__menu-item"
                aria-disabled={formatLockedReason ? "true" : undefined}
                aria-describedby={
                  formatLockedReason ? `format-locked-${itemId}` : undefined
                }
                onClick={() => {
                  if (formatLockedReason) return;
                  onOpenChange(false);
                  onToggleFormat?.();
                }}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                >
                  {/* Three ragged lines against one long one: the shape of the
                      change, rather than a letterform that would need reading. */}
                  <path
                    d={
                      toVerse
                        ? "M2.5 4h11M2.5 8h7M2.5 12h9"
                        : "M2.5 4h7M2.5 8h11M2.5 12h11"
                    }
                    stroke="currentColor"
                    strokeWidth="1.2"
                    strokeLinecap="round"
                  />
                </svg>
                {toVerse ? "Turn into verse" : "Turn into prose"}
              </button>
            )}
            {showFormat && formatLockedReason && (
              <p id={`format-locked-${itemId}`} className="note-row__menu-note">
                {formatLockedReason}
              </p>
            )}

            {showAddToBook && (
              <button
                // First only when no format action sits above it.
                ref={!showFormat ? firstItemRef : undefined}
                type="button"
                role="menuitem"
                className="note-row__menu-item"
                onClick={() => {
                  onOpenChange(false);
                  onAddToBook?.();
                }}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                >
                  {/* A bookmark: an ordered sequence marked, rather than a
                      letterform that would need reading. */}
                  <path
                    d="M4 2.5h8v11l-4-2.6-4 2.6z"
                    stroke="currentColor"
                    strokeWidth="1.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                {COPY.addToCollection}
              </button>
            )}

            <button
              ref={!showFormat && !showAddToBook ? firstItemRef : undefined}
              type="button"
              role="menuitem"
              className="note-row__menu-item note-row__menu-item--danger"
              onClick={() => {
                onOpenChange(false);
                onRequestDelete();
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
                  d="M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.7 8.2a1 1 0 0 0 1 .8h4.6a1 1 0 0 0 1-.8l.7-8.2"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              {deleteLabel}
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
};
