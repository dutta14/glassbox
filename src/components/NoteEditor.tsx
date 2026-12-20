import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from "react";
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useScrollFades } from "../hooks/useScrollFades";
import type { SaveStatus } from "../hooks/useNotes";
import type { Book, Note } from "../types";
import { COPY } from "../engine/copy";
import { CollectionLine } from "./CollectionLine";
import { NoteColophon } from "./NoteColophon";
import { NoteImage } from "./NoteImage";
import { NoteNav } from "./NoteNav";
import { useNoteReading } from "../hooks/useNoteReading";
import { ReadingView } from "./NoteReading";
import {
  lockedReason,
  metadataPatchable,
  titleDescription,
} from "../document/messages";
import { formatEdit } from "../editor/formatting";
import {
  editorShortcut,
  isComposingKey,
  isMacPlatform,
  setEditorComposing,
} from "../editor/shortcuts";
import * as surface from "../editor/surface";
import { ChangedOnDiskNotice } from "./editor/ChangedOnDiskNotice";
import { EditorFooter } from "./editor/EditorFooter";
import { FormatToolbar, type ToolbarAction } from "./editor/FormatToolbar";
import { ModeTabs } from "./editor/ModeTabs";
import {
  modePanelId,
  modeTabId,
  type EditorMode,
  type EditorSession,
} from "./editor/session";
import "../styles/NoteEditor.css";
import "../styles/EditorChrome.css";

/* Rendering the buffer and changing metadata are never needed to open a
   note, so neither is in the first chunk (D18.5). */
const EditorPreview = lazy(() => import("./editor/EditorPreview"));
const DocumentDetails = lazy(() => import("./editor/DocumentDetails"));

interface NoteEditorProps {
  note: Note;
  scrollToOffset: number | null;
  previousNote: Note | null;
  nextNote: Note | null;
  onChangeTitle: (title: string) => void;
  onChangeBody: (body: string) => void;
  onScrollHandled: () => void;
  onSelectNote: (id: string) => void;
  readAsset: (path: string) => Promise<Blob | null>;
  /** The book holding this note. Null for the great majority of notes. */
  book?: Book | null;
  /** Follows the collection line to the collection's page at this note. */
  onOpenCollection?: (bookId: string, noteId: string) => void;
  /** Set while the note is a fresh draft, which the bar above says. */
  isNew?: boolean;
  /** Done: back to where the note is read. Without it there is no bar. */
  onDone?: () => void;
  /**
   * Where this note's latest edit stands. Undefined leaves the status line out;
   * null is a note not edited since it was opened, which says nothing.
   */
  saveStatus?: SaveStatus | null;
  /** Writes the note again after "Save failed". */
  onRetrySave?: () => void;
  /** Said beside the save status: why a save was refused, or what it changed. */
  saveMessage?: string | null;
  /**
   * The id of the notice saying why the workspace cannot be changed. Set,
   * the note is shown but not editable (notes-02 D4).
   */
  readOnlyReasonId?: string | null;
  /** Saving, files and recovery (Notes 05). Absent, the editor only edits. */
  session?: EditorSession;
}

const SAVE_STATUS_TEXT: Record<SaveStatus, string> = COPY.editor.status;

/**
 * How far right a block of verse has to move to look centred.
 *
 * Centring the block on its bounding box puts the middle of the *longest* line
 * on the page's axis. Every shorter line then stops well before that right
 * edge, so the weight of the text collects on the left and the poem reads as
 * though it has slipped sideways, even though a ruler says it has not. The eye
 * centres on the average line, not the longest one, so the block is nudged by
 * half the gap between the two.
 *
 * It is self-limiting: a poem whose lines are all about the same length has an
 * average near its longest and barely moves, which is right, because a squared
 * off block needs no correction.
 */
const verseOpticalShift = (read: HTMLElement, columnWidth: number): number => {
  // Range measurement is not universal; jsdom has no getClientRects at all.
  // The shift is a refinement on top of an already correct layout, so when it
  // cannot be measured the honest answer is to leave the poem where it is
  // rather than to guess or to throw and take the editor down with it.
  if (typeof document.createRange().getClientRects !== "function") return 0;

  /* The text is one node, or, when the poem has numbered sections, one node
     per stretch between them, each wrapped in a span. The drawn breaks are
     not lines of the poem and are left out. */
  const nodes: Text[] = [];
  for (const child of read.childNodes) {
    const node =
      child.nodeType === Node.TEXT_NODE
        ? child
        : child instanceof HTMLElement &&
            child.dataset.offset !== undefined &&
            !child.dataset.break &&
            child.childNodes.length === 1
          ? child.firstChild
          : null;
    if (node?.nodeType === Node.TEXT_NODE) nodes.push(node as Text);
  }

  const widths: number[] = [];
  for (const node of nodes) {
    const text = node.textContent ?? "";
    let at = 0;
    for (const line of text.split("\n")) {
      if (line.trim() !== "") {
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + line.length);
        // Per rect rather than the union, so a line long enough to wrap counts
        // as the two lines it is drawn as and does not report the whole column.
        for (const rect of range.getClientRects()) widths.push(rect.width);
      }
      at += line.length + 1;
    }
  }
  if (widths.length === 0) return 0;

  const longest = Math.max(...widths);
  const mean = widths.reduce((sum, w) => sum + w, 0) / widths.length;
  // Never past the point where the longest line would leave the column.
  const room = Math.max(0, (columnWidth - longest) / 2);
  return Math.min((longest - mean) / 2, room);
};

/** Matches .editor__body's line-height, as a floor if the computed value is
    unreadable. */
const FALLBACK_LINE_HEIGHT = 31.5;

/**
 * Where in the text a click landed. The reading view holds the body as text
 * nodes, each carrying the offset it starts at in the note, so the offset
 * within a node plus that base is the offset within the note, and the caret
 * can be put exactly where the reader pointed rather than at the end.
 *
 * Two spellings because the standard one is recent and the WebKit one is what
 * older engines shipped. Returning null when neither is available is fine: the
 * caller falls back to the end of the text.
 */
const caretOffsetFromPoint = (
  x: number,
  y: number,
  root: HTMLElement,
): number | null => {
  const doc = root.ownerDocument;
  const hit: { node: Node; offset: number } | null = (() => {
    const pos = doc.caretPositionFromPoint?.(x, y);
    if (pos) return { node: pos.offsetNode, offset: pos.offset };
    const range = doc.caretRangeFromPoint?.(x, y);
    if (range) return { node: range.startContainer, offset: range.startOffset };
    return null;
  })();
  if (!hit || !root.contains(hit.node)) return null;

  const marked = (node: Node | null): HTMLElement | null => {
    const el =
      node instanceof HTMLElement ? node : (node?.parentElement ?? null);
    return el?.closest<HTMLElement>("[data-offset]") ?? null;
  };
  const owner = marked(hit.node);
  if (owner && root.contains(owner)) {
    const base = Number(owner.dataset.offset);
    // A break is drawn, not typed, so a click on it lands at its start.
    return hit.node.nodeType === Node.TEXT_NODE && !owner.dataset.break
      ? base + hit.offset
      : base;
  }
  // Landed on the container itself: the offset is a child index.
  if (hit.node === root) {
    const child = root.childNodes[hit.offset];
    const el = child instanceof HTMLElement ? child : null;
    return el?.dataset.offset !== undefined ? Number(el.dataset.offset) : null;
  }
  return hit.node.nodeType === Node.TEXT_NODE ? hit.offset : null;
};

export const NoteEditor = ({
  note,
  scrollToOffset,
  previousNote,
  nextNote,
  onChangeTitle,
  onChangeBody,
  onScrollHandled,
  onSelectNote,
  readAsset,
  book = null,
  onOpenCollection,
  isNew = false,
  onDone,
  saveStatus,
  onRetrySave,
  saveMessage = null,
  readOnlyReasonId = null,
  session,
}: NoteEditorProps) => {
  const scrollRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const readRef = useRef<HTMLDivElement>(null);
  const wasEmptyOnMountRef = useRef<string | null>(null);
  const pendingCaretRef = useRef<number | null>(null);
  const editAnchorRef = useRef<{ width: number; shift: number } | null>(null);

  /**
   * A drop cap cannot be drawn on a textarea. ::first-letter matches one and is
   * then silently ignored, and getComputedStyle happily reports the styles it
   * did not apply, so the only way to see it is to render.
   *
   * So the note is read as prose and typed into as a field. The field stays
   * mounted underneath the whole time rather than being swapped in on demand:
   * it keeps the accessible name, the value and the caret in one place, so
   * assistive technology sees an ordinary textarea throughout and none of the
   * focus juggling a swap would need can go wrong.
   */
  const [editing, setEditing] = useState(false);
  const [verseWidth, setVerseWidth] = useState<number>();
  const [verseShift, setVerseShift] = useState(0);
  const [fontsReady, setFontsReady] = useState(false);
  const [mode, setMode] = useState<EditorMode>("write");
  const snapRef = useRef<surface.SurfaceSnapshot | null>(null);
  const scrollByMode = useRef<Partial<Record<EditorMode, number>>>({});
  const [detailsOpen, setDetailsOpen] = useState(false);
  /* A front matter title is typed here and committed on Enter or blur, as
     one metadata transaction (D1.4, D9). */
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const [titleError, setTitleError] = useState<string | null>(null);
  const idBase = useId().replace(/:/g, "");
  const mac = isMacPlatform();

  // A poem is set as it was written. The capital that opens a chapter would
  // indent the first three lines of it out of shape, so verse never takes one.
  const reading = useNoteReading(note);
  const { verse, image, readOffset } = reading;

  // One scroller, not two. The body grows to fit its text rather than scrolling
  // inside itself, so the note reads as a single document and the navigation at
  // its foot is reached by scrolling past the writing, the way it is under a
  // blog post.
  useScrollFades(scrollRef, [note.id, note.body, editing]);

  /**
   * Collapses first, because scrollHeight can only grow while the old height is
   * still applied.
   *
   * That collapse is momentarily destructive: for the length of it the section
   * has far less to scroll, so the browser clamps scrollTop to the new maximum
   * and does not put it back when the height returns. Typing near the foot of a
   * long note would jump the view upward and take the caret off screen with it.
   * The position is therefore saved and restored around the measurement. By the
   * time this runs the browser has already scrolled to reveal the caret, so the
   * saved value is the one that keeps it in sight.
   */
  // Both fields, because the title wraps too. It has to be a textarea to be
  // centred at all: an input cannot wrap, so a long title scrolled sideways
  // and sat hard against the left edge, which is the one thing a centred
  // chapter heading must not do.
  const fitToContent = useCallback(() => {
    const scroller = scrollRef.current;
    const restore = scroller?.scrollTop;
    for (const el of [titleRef.current, bodyRef.current]) {
      if (!el) continue;
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    }
    if (scroller && restore !== undefined && scroller.scrollTop !== restore) {
      scroller.scrollTop = restore;
    }
  }, []);

  useLayoutEffect(fitToContent, [
    fitToContent,
    note.body,
    note.title,
    note.id,
    verseWidth,
  ]);

  /**
   * A title is one line. An input enforced that for free; a textarea does not,
   * so both ways of getting a newline in are closed here. It matters beyond
   * looks: the title is written to the note's front matter as `title: ...`,
   * where a newline would break the file.
   */
  const handleTitleChange = (value: string) =>
    onChangeTitle(value.replace(/\s*\n+\s*/g, " "));

  const handleTitleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    bodyRef.current?.focus();
  };

  // Width changes reflow the text, which changes how many lines it needs. The
  // section is observed rather than the textarea, since resizing the textarea
  // is what this callback does and observing it would feed itself.
  useEffect(() => {
    const section = scrollRef.current;
    if (!section || typeof ResizeObserver === "undefined") return;
    let lastWidth = section.clientWidth;
    const observer = new ResizeObserver(() => {
      if (section.clientWidth === lastWidth) return;
      lastWidth = section.clientWidth;
      fitToContent();
    });
    observer.observe(section);
    return () => observer.disconnect();
  }, [fitToContent]);

  useLayoutEffect(() => {
    if (
      note.title === "" &&
      note.body === "" &&
      wasEmptyOnMountRef.current !== note.id
    ) {
      wasEmptyOnMountRef.current = note.id;
      titleRef.current?.focus();
    }
  }, [note.id, note.title, note.body]);

  // Switching notes starts you at the top of the new one. Without this a click
  // on the navigation at the foot of a long note lands you the same distance
  // down its neighbour, halfway through a sentence you have not read. Skipped
  // when a citation is steering, since that effect sets its own position.
  useLayoutEffect(() => {
    setMode("write");
    snapRef.current = null;
    scrollByMode.current = {};
    setTitleDraft(null);
    setTitleError(null);
    if (scrollToOffset !== null) return;
    setEditing(false);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id]);

  /* Measured once the serif has actually loaded. Measuring before it does
     reports the fallback font's wider metrics, and that stale number then sets
     the width of the field for the life of the note. */
  useEffect(() => {
    let live = true;
    void document.fonts?.ready.then(() => {
      if (live) setFontsReady(true);
    });
    return () => {
      live = false;
    };
  }, []);

  /* The width of the poem's longest line, taken from the reading view, which
     is laid out at max-content and so is exactly that wide. Only the field
     needs it. While editing, the reading view stays mounted but hidden (see
     data-measuring), so the width follows the longest line as it is typed
     instead of freezing at what it was when the field took focus, which
     wrapped every longer line inside the old, narrower poem.

     Centring is another matter. Left to follow the text it moves the block on
     every keystroke: the block is centred on its widest line, so the left edge
     retreats as that line grows, and the optical nudge is driven by the mean
     line length, so it swells on a fresh short line and drains as the line
     fills. The poem would slide right and back left under the caret. So while
     writing, the left edge is pinned to where it was when the field took focus
     (until the column itself is the limit), and the poem settles back to the
     centre on blur. */
  const measureVerse = useCallback(() => {
    if (!verse) {
      setVerseWidth(undefined);
      setVerseShift(0);
      editAnchorRef.current = null;
      return;
    }
    const read = readRef.current;
    const inner = read?.closest<HTMLElement>(".editor__inner");
    // Hidden in Read and narrow Preview: nothing to measure until it shows.
    if (!read || !inner || read.getClientRects().length === 0) return;
    const style = getComputedStyle(inner);
    const column =
      inner.clientWidth -
      (parseFloat(style.paddingLeft) || 0) -
      (parseFloat(style.paddingRight) || 0);
    const width = Math.min(read.getBoundingClientRect().width, column);
    let shift = verseOpticalShift(read, column);
    if (editing) {
      editAnchorRef.current ??= { width, shift };
      const anchor = editAnchorRef.current;
      // Growing by w moves a centred block's left edge by w / 2, so the shift
      // that cancels it is the same amount the other way.
      const room = Math.max(0, (column - width) / 2);
      shift = Math.max(
        -room,
        Math.min(anchor.shift + (width - anchor.width) / 2, room),
      );
    } else {
      editAnchorRef.current = null;
    }
    setVerseWidth(width);
    setVerseShift(shift);
  }, [verse, editing]);

  useLayoutEffect(measureVerse, [
    measureVerse,
    note.body,
    note.id,
    editing,
    fontsReady,
    mode,
  ]);

  // A narrower window can wrap a line that fitted a moment ago.
  useEffect(() => {
    const section = scrollRef.current;
    if (!section || typeof ResizeObserver === "undefined") return;
    let lastWidth = section.clientWidth;
    const observer = new ResizeObserver(() => {
      if (section.clientWidth === lastWidth) return;
      lastWidth = section.clientWidth;
      measureVerse();
    });
    observer.observe(section);
    return () => observer.disconnect();
  }, [measureVerse]);

  /* Runs after the swap, because setSelectionRange on a field that is still
     hidden and unsized does not survive it being laid out. */
  useLayoutEffect(() => {
    if (!editing) return;
    const field = bodyRef.current;
    const at = pendingCaretRef.current;
    if (!field || at === null) return;
    pendingCaretRef.current = null;
    const clamped = Math.min(Math.max(0, at), note.body.length);
    field.setSelectionRange(clamped, clamped);
    fitToContent();
  }, [editing, note.body.length, fitToContent]);

  useLayoutEffect(() => {
    if (scrollToOffset === null) return;
    const el = bodyRef.current;
    const scroller = scrollRef.current;
    if (!el || !scroller) return;
    el.focus();
    const clamped = Math.min(Math.max(0, scrollToOffset), note.body.length);
    el.setSelectionRange(clamped, clamped);

    // The textarea no longer scrolls, so the section is moved instead. Measured
    // rather than read off offsetTop, which would be wrong the moment anything
    // between the two gained a position.
    const lineHeight =
      parseFloat(getComputedStyle(el).lineHeight) || FALLBACK_LINE_HEIGHT;
    const linesBefore = note.body.slice(0, clamped).split("\n").length;
    const bodyTop =
      el.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top +
      scroller.scrollTop;
    // Three lines of lead-in, so the passage lands inside its context rather
    // than flush against the top edge.
    scroller.scrollTop = Math.max(0, bodyTop + (linesBefore - 3) * lineHeight);
    onScrollHandled();
  }, [scrollToOffset, note.body, onScrollHandled]);

  /**
   * Puts the caret where the reader actually pointed. Without this, moving from
   * reading to writing would drop you at one fixed place in the note and you
   * would have to find your way back to the sentence you meant to change.
   *
   * preventDefault stops the div taking focus, so the only thing that ever
   * holds it is the field.
   */
  const handleReadMouseDown = useCallback(
    (e: ReactMouseEvent<HTMLDivElement>) => {
      const root = readRef.current;
      const field = bodyRef.current;
      if (!root || !field) return;
      e.preventDefault();
      /* Offsets come back relative to the text on screen, which starts after
         any picture lifted off the top. Adding that back is what keeps a
         click landing on the word it was aimed at rather than that many
         characters earlier in the note. */
      const at = caretOffsetFromPoint(e.clientX, e.clientY, root);
      pendingCaretRef.current =
        at === null ? note.body.length : at + readOffset;
      field.focus();
    },
    [note.body.length, readOffset],
  );

  /* The field keeps its value, selection and undo history across modes:
     it is hidden, never unmounted (D2.3). */
  const changeMode = (next: EditorMode) => {
    if (next === mode) return;
    const field = bodyRef.current;
    if (mode === "write" && field) snapRef.current = surface.snapshot(field);
    if (scrollRef.current)
      scrollByMode.current[mode] = scrollRef.current.scrollTop;
    setMode(next);
  };

  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    const at = scrollByMode.current[mode];
    if (scroller && at !== undefined) scroller.scrollTop = at;
    if (mode !== "write") return;
    const field = bodyRef.current;
    const snap = snapRef.current;
    if (!field || !snap) return;
    snapRef.current = null;
    surface.restore(field, snap);
    fitToContent();
  }, [mode, fitToContent]);

  const readOnly = readOnlyReasonId !== null;

  const runAction = (action: ToolbarAction) => {
    const field = bodyRef.current;
    if (!field || readOnly || mode === "read") return;
    if (action === "undo") return surface.undo(field);
    if (action === "redo") return surface.redo(field);
    const edit = formatEdit(action, field.value, {
      start: field.selectionStart,
      end: field.selectionEnd,
    });
    surface.applyEdit(field, edit);
  };

  /* Cmd/Ctrl+S anywhere in the editor; B, I and K in the body only. Nothing
     while an input method is composing (D5.2), and the browser's own Save
     page is held back then too, so the key is simply ignored. */
  const handleKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (isComposingKey(e)) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s")
        e.preventDefault();
      return;
    }
    const shortcut = editorShortcut(e, mac);
    if (shortcut === null) return;
    if (shortcut === "save") {
      if (!session) return;
      e.preventDefault();
      session.onSave();
      return;
    }
    if (e.target !== bodyRef.current || readOnly || mode === "read") return;
    e.preventDefault();
    runAction(shortcut);
  };

  const source = note.source;
  const markdown = source?.kind === "markdown";
  const lockReason = lockedReason(source);
  const patchable =
    source !== undefined && markdown && metadataPatchable(source);
  const onPatchMeta = session?.onPatchMeta;
  const frontMatterTitle =
    patchable &&
    source.titleSource === "front matter" &&
    onPatchMeta !== undefined;
  const titleLocked = markdown ? !frontMatterTitle : lockReason !== null;
  const canSetTitle =
    patchable && !frontMatterTitle && onPatchMeta !== undefined && !readOnly;
  const titleNoteId = `editor-title-note-${note.id}`;

  const commitTitle = () => {
    if (titleDraft === null || !onPatchMeta) return;
    const value = titleDraft.trim();
    if (value === note.title || value === "") {
      setTitleDraft(null);
      return;
    }
    void onPatchMeta({ kind: "title", value }).then((result) => {
      if (result.ok) {
        setTitleDraft(null);
        setTitleError(null);
      } else
        setTitleError(
          result.reason === "failed"
            ? (result.message ?? COPY.editor.status.failed)
            : result.reason === "conflict"
              ? COPY.editor.changedOnDisk
              : COPY.editor.metaBlocked,
        );
    });
  };

  const isNewDoc = session?.isNew ?? isNew;
  const dirty = session?.dirty ?? false;

  const status = saveStatus === undefined ? undefined : saveStatus;
  const failed = status === "failed";

  return (
    <section
      id="editor-panel"
      aria-label="Note editor"
      className={`editor scroll-fades editor--${mode}`}
      ref={scrollRef}
      onKeyDown={handleKeyDown}
    >
      <h2 className="sr-only">Editor</h2>
      <div
        className={`editor__inner${mode === "preview" ? " editor__inner--split" : ""}`}
      >
        {onDone && (
          <div className="editor__bar">
            <span>{isNewDoc ? COPY.editor.newBar : ""}</span>
            <button type="button" className="editor__done" onClick={onDone}>
              {COPY.editorDone}
            </button>
          </div>
        )}
        <textarea
          ref={titleRef}
          className="editor__title"
          aria-label="Note title"
          rows={1}
          placeholder={
            isNewDoc ? COPY.editor.newTitlePlaceholder : COPY.placeholderTitle
          }
          value={frontMatterTitle ? (titleDraft ?? note.title) : note.title}
          /* A Markdown title is the front matter's, changed as metadata; any
             other Markdown title is shown, not edited (D1.4). */
          readOnly={titleLocked || readOnly}
          aria-invalid={titleError !== null || undefined}
          aria-describedby={
            titleLocked || titleError !== null
              ? titleNoteId
              : (readOnlyReasonId ?? undefined)
          }
          onKeyDown={(e) => {
            if (frontMatterTitle && e.key === "Enter" && !isComposingKey(e))
              commitTitle();
            handleTitleKeyDown(e);
          }}
          onBlur={frontMatterTitle ? commitTitle : undefined}
          onChange={(e) => {
            if (titleLocked || readOnly) return;
            if (frontMatterTitle)
              setTitleDraft(e.target.value.replace(/\s*\n+\s*/g, " "));
            else handleTitleChange(e.target.value);
          }}
        />
        {((titleLocked && source) || titleError !== null) && (
          <p id={titleNoteId} className="editor__title-note">
            {titleError ??
              (source && (
                <>
                  {titleDescription(source)}
                  {lockReason && (
                    <>
                      {" "}
                      <span className="editor__title-lock">{lockReason}</span>
                    </>
                  )}
                </>
              ))}
          </p>
        )}
        {canSetTitle && onPatchMeta && (
          <button
            type="button"
            className="editor-action editor__set-title"
            onClick={() =>
              void onPatchMeta({
                kind: "title",
                value: note.title.trim() || COPY.editor.newTitlePlaceholder,
              })
            }
          >
            {COPY.editor.setTitle}
          </button>
        )}
        <div className="editor-controls">
          <ModeTabs idBase={idBase} mode={mode} onChange={changeMode} />
          {status !== undefined && (
            <div className="editor-controls__save">
              <span
                role="status"
                className={`editor__save-text${failed ? " editor__save-text--failed" : ""}`}
              >
                {status === null
                  ? isNewDoc && dirty
                    ? SAVE_STATUS_TEXT.unsaved
                    : ""
                  : SAVE_STATUS_TEXT[status]}
                {status !== null && saveMessage ? `. ${saveMessage}` : ""}
              </span>
              {session && (
                <button
                  type="button"
                  className="editor-save"
                  aria-keyshortcuts={mac ? "Meta+S" : "Control+S"}
                  disabled={readOnly && !isNewDoc}
                  onClick={session.onSave}
                >
                  {COPY.editor.save}
                </button>
              )}
            </div>
          )}
          {mode !== "read" && (
            <FormatToolbar mac={mac} disabled={readOnly} onAction={runAction} />
          )}
        </div>
        {failed && !session?.conflict && (onRetrySave || session) && (
          <div className="editor-failed" role="alert">
            <div className="editor-failed__actions">
              {onRetrySave && (
                <button
                  type="button"
                  className="editor-action"
                  onClick={onRetrySave}
                >
                  {COPY.editor.tryAgain}
                </button>
              )}
              {session && (
                <>
                  <button
                    type="button"
                    className="editor-action"
                    onClick={session.onCopy}
                  >
                    {COPY.editor.copyMarkdown}
                  </button>
                  <button
                    type="button"
                    className="editor-action"
                    onClick={session.onKeepDraft}
                  >
                    {COPY.editor.keepDraft}
                  </button>
                </>
              )}
            </div>
            {session && (
              <button
                type="button"
                className="editor-action"
                onClick={session.onDownload}
              >
                {COPY.editor.download}
              </button>
            )}
          </div>
        )}
        {session?.conflict && (
          <ChangedOnDiskNotice
            onReview={session.onReview}
            onCopy={session.onCopy}
            onReload={session.onReload}
          />
        )}
        {session && (
          <p className="editor__notice" role="status">
            {session.notice ?? ""}
          </p>
        )}
        {/* Placed above the rule rather than below it, because it says where
            this note sits rather than anything about the writing that follows. */}
        {book && (
          <CollectionLine
            book={book}
            noteId={note.id}
            onOpen={onOpenCollection}
          />
        )}

        {/* A chapter rule. Decorative only, so it is kept out of the
            accessibility tree: there is nothing here to announce. */}
        <div className="editor__ornament" aria-hidden="true">
          <span className="editor__ornament-mark" />
        </div>
        <div className={`editor-panes editor-panes--${mode}`}>
          <div
            className="editor-panes__source"
            id={mode === "write" ? modePanelId(idBase, "write") : undefined}
            role={mode === "write" ? "tabpanel" : "group"}
            aria-labelledby={
              mode === "write" ? modeTabId(idBase, "write") : undefined
            }
            aria-label={
              mode === "preview" ? COPY.editor.previewSource : undefined
            }
            hidden={mode === "read"}
          >
            {mode === "preview" && (
              <p className="editor-panes__label" aria-hidden="true">
                {COPY.editor.previewSource}
              </p>
            )}
            {image && (
              <NoteImage
                src={image.src}
                alt={image.alt}
                readAsset={readAsset}
              />
            )}
            <div
              className={`editor__bodywrap${verse ? " editor__bodywrap--verse" : ""}`}
              /* Moves the reading view and the field together, so the poem is
             optically centred whether it is being read or written. */
              style={
                verse && verseShift !== 0
                  ? { transform: `translateX(${verseShift}px)` }
                  : undefined
              }
            >
              {(!editing || verse) && (
                /* Hidden from assistive technology on purpose. It is a second copy
               of text the field below already exposes, and a screen reader
               meeting both would hear the note twice. Sighted readers get the
               prose, everyone else gets the textarea, and neither knows about
               the other. */
                <ReadingView
                  ref={readRef}
                  reading={reading}
                  decorative
                  measuring={editing}
                  onMouseDown={handleReadMouseDown}
                />
              )}
              <textarea
                key={session?.remountKey ?? 0}
                ref={bodyRef}
                className="editor__body"
                /* The reading view centres itself on its longest line without any
               help. A textarea cannot: it has no max-content width to take. So
               it is given the width the reading view worked out, which is what
               keeps the poem from jumping sideways the moment it is clicked. */
                style={
                  verse && verseWidth !== undefined
                    ? { width: verseWidth }
                    : undefined
                }
                data-editing={editing ? "on" : undefined}
                aria-label="Note body"
                placeholder={
                  isNewDoc
                    ? COPY.editor.newBodyPlaceholder
                    : COPY.placeholderBody
                }
                value={note.body}
                readOnly={readOnly}
                aria-describedby={readOnlyReasonId ?? undefined}
                onFocus={() => setEditing(true)}
                onBlur={() => setEditing(false)}
                onCompositionStart={() => {
                  setEditorComposing(true);
                  session?.onComposing(true);
                }}
                onCompositionEnd={() => {
                  setEditorComposing(false);
                  session?.onComposing(false);
                }}
                onChange={(e) => {
                  if (!readOnly) onChangeBody(e.target.value);
                }}
              />
            </div>
          </div>
          {mode !== "write" && (
            <div
              className="editor-panes__rendered"
              id={modePanelId(idBase, mode)}
              role="tabpanel"
              aria-labelledby={modeTabId(idBase, mode)}
            >
              {(mode === "preview" || dirty) && (
                <p className="editor-panes__label">
                  {mode === "preview"
                    ? COPY.editor.previewRendered(dirty)
                    : COPY.editor.readDirty}
                </p>
              )}
              <Suspense fallback={null}>
                <EditorPreview
                  note={note}
                  idle={mode === "preview"}
                  readAsset={readAsset}
                />
              </Suspense>
            </div>
          )}
        </div>
        {session?.onPatchMeta && !isNewDoc && (
          <div className="editor-details">
            <button
              type="button"
              className="editor-action editor-details__toggle"
              aria-expanded={detailsOpen}
              aria-controls={`${idBase}-details`}
              onClick={() => setDetailsOpen((open) => !open)}
            >
              {COPY.editor.details}
            </button>
            <div id={`${idBase}-details`} hidden={!detailsOpen}>
              {detailsOpen && (
                <Suspense fallback={null}>
                  <DocumentDetails
                    note={note}
                    readOnly={readOnly}
                    onPatchMeta={session.onPatchMeta}
                  />
                </Suspense>
              )}
            </div>
          </div>
        )}
        {session && (
          <EditorFooter
            source={source}
            isNew={isNewDoc}
            onRename={session.onRename}
            onShortcuts={session.onShortcuts}
          />
        )}
        <NoteColophon note={note} />
        <NoteNav
          previous={previousNote}
          next={nextNote}
          onSelect={onSelectNote}
        />
      </div>
    </section>
  );
};
