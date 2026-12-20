import {
  Fragment,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { KeyboardEvent, ReactNode } from "react";
import type { Book, Note } from "../types";
import { NoteListItem } from "./NoteListItem";
import { BookListItem } from "./BookListItem";
import { NewNoteMenu } from "./NewNoteMenu";
import { useScrollFades } from "../hooks/useScrollFades";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { ConfirmDialog } from "./ConfirmDialog";
import { SettingsModal } from "./SettingsModal";
import { MastheadTagline } from "./WorkspaceButton";
import type { WorkspaceIdentityProps } from "./WorkspaceIdentityForm";
import type { LoadReport } from "../storage/types";
import {
  attentionAnnouncement,
  attentionLabel,
  collectProblems,
  problemCount,
} from "../document/problems";
import type { Theme } from "../hooks/useTheme";
import type { FolderState } from "../hooks/useStorageBackend";
import { COPY } from "../engine/copy";
import { groupByYear, monthDayOf } from "../utils/groupByYear";
import { orderCollections } from "../utils/collectionOrder";
import {
  bodySnippet,
  fullDateOf,
  normalizeQuery,
  searchNotes,
  titleHasHit,
} from "../utils/searchNotes";
import "../styles/NotesRail.css";

/* Clear of the sticky year heading above and of the edge below. */
const RAIL_SCROLL_TOP_MARGIN = 56;
const RAIL_SCROLL_BOTTOM_MARGIN = 16;

/* Under this width the rail is a drawer over the page. Kept in step with the
   900px breakpoints in tokens.css and NoteFeed.css. */
const SMALL_QUERY = "(max-width: 899px)";

const COLLAPSE_KEY = "glassbox.rail.v1";
const TAB_KEY = "glassbox.railTab.v1";

type RailTab = "posts" | "collections";

const TABS: readonly { id: RailTab; label: string }[] = [
  { id: "posts", label: COPY.railTabPosts },
  { id: "collections", label: COPY.railTabCollections },
];

/** Wrapped because localStorage throws in some privacy modes. Anything but a
    known tab falls back to Posts, the tab the rail has always opened on. */
const readTab = (): RailTab => {
  try {
    return localStorage.getItem(TAB_KEY) === "collections"
      ? "collections"
      : "posts";
  } catch {
    return "posts";
  }
};

const writeTab = (tab: RailTab): void => {
  try {
    localStorage.setItem(TAB_KEY, tab);
  } catch {
    // Non-fatal. The tab still holds for this session.
  }
};

/** Points down when the section is open and right when it is shut, the way a
    disclosure triangle has always read. */
const Chevron = ({ open }: { open: boolean }) => (
  <svg
    className={`notes-rail__chevron${open ? " notes-rail__chevron--open" : ""}`}
    width="12"
    height="12"
    viewBox="0 0 12 12"
    fill="none"
    aria-hidden="true"
  >
    <path
      d="m4 2.5 3.5 3.5L4 9.5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** One glyph for the one entry that holds everything the rail used to keep
    loose in its foot. */
const GearIcon = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

/** Wrapped because localStorage throws in some privacy modes. */
const readCollapsed = (): boolean => {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === "collapsed";
  } catch {
    return false;
  }
};

const writeCollapsed = (collapsed: boolean): void => {
  try {
    localStorage.setItem(COLLAPSE_KEY, collapsed ? "collapsed" : "expanded");
  } catch {
    // Non-fatal. The rail still collapses for this session.
  }
};

interface NotesRailProps {
  notes: Note[];
  books: Book[];
  selectedNoteId: string | null;
  /** Null unless a book is the thing currently open. */
  selectedBookId: string | null;
  /** Note ids that belong to at least one book, so a row can show it. */
  /* Note id to the name of the first book holding it. Absent means no book. */
  bookNameByNoteId: ReadonlyMap<string, string>;
  folderState: FolderState;
  folderName: string | null;
  connectError: string | null;
  onSelect: (id: string) => void;
  /** The search text as it changes, and null once search closes, so the
      reading pane can show the same results the rail lists. */
  onSearchChange?: (query: string | null) => void;
  onCreate: () => void;
  /** Opens the Markdown import (AI 03). */
  onImport?: () => void;
  /** Why import is unavailable, shown on the menu item. */
  importDisabledReason?: string | null;
  /** Something other than the open note was started while the editor is open,
      so the app can save and close the editor first. It names the tab the
      reader is going to, or null when no tab is involved. */
  onLeaveWriting?: (tab: "posts" | "collections" | null) => void;
  /** Counts the times a new post was started. Each one moves the rail to
      Posts and closes its search, whichever way New was asked for. The app
      has already dropped the search by then, so it is not told again. */
  newPostCount?: number;
  onSelectBook: (id: string) => void;
  onDeleteBook: (id: string) => void;
  /** Creates an empty collection with this name and opens it. */
  onCreateBook: (title: string) => void;
  onAddNoteToBook: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onToggleNoteFormat: (id: string) => void;
  onConnectFolder: () => void;
  onReconnectFolder: () => void;
  onDisconnectFolder: () => void;
  theme: Theme;
  onToggleTheme: () => void;
  /** What the last read of the folder could not load (notes-04 D6). */
  loadReport?: LoadReport | null;
  /** The masthead's workspace control (notes-02 D12). */
  workspaceButton?: ReactNode;
  /** The open workspace's display name, for the collapsed "Open sidebar" button (notes-03 D10). */
  workspaceName?: string | null;
  /** The open workspace's tagline; null renders no line at all (notes-03 D10). */
  workspaceTagline?: string | null;
  /** The Settings identity editor (notes-03 D8). */
  identity?: WorkspaceIdentityProps;
  /**
   * Set while the workspace cannot be changed. Every disabled control points
   * at this one notice for its reason (notes-02 D4).
   */
  readOnly?: RailReadOnly | null;
}

export interface RailReadOnly {
  /** The notice's id, for aria-describedby on each disabled control. */
  id: string;
  text: string;
  onReconnect: () => void;
}

export const SCOPE_NOTE = "Search & Ask: this workspace only";

/* Only needed once someone asks what went wrong, so it stays out of the first
   load (notes-04 D7). */
const DocumentProblems = lazy(() => import("./DocumentProblems"));

export const NotesRail = ({
  notes,
  books,
  selectedNoteId,
  selectedBookId,
  bookNameByNoteId,
  folderState,
  folderName,
  connectError,
  onSelect,
  onSearchChange,
  onCreate,
  onImport,
  importDisabledReason = null,
  onLeaveWriting,
  newPostCount = 0,
  onSelectBook,
  onDeleteBook,
  onCreateBook,
  onAddNoteToBook,
  onDeleteNote,
  onToggleNoteFormat,
  onConnectFolder,
  onReconnectFolder,
  onDisconnectFolder,
  theme,
  onToggleTheme,
  loadReport = null,
  workspaceButton = null,
  workspaceName = null,
  workspaceTagline = null,
  identity,
  readOnly = null,
}: NotesRailProps) => {
  const lockedId = readOnly?.id ?? null;
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const isSmall = useMediaQuery(SMALL_QUERY);
  const [drawerOpen, setDrawerOpen] = useState(false);
  /* The rail is on screen: the drawer when it is open on a small screen, the
     sidebar when it has not been collapsed on a wide one. The saved collapse
     choice belongs to wide screens and is left alone here. */
  const railShown = isSmall ? drawerOpen : !collapsed;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [problemsOpen, setProblemsOpen] = useState(false);
  const problems = useMemo(
    () => collectProblems(notes, loadReport),
    [notes, loadReport],
  );
  const attentionCount = problemCount(problems);
  const [tab, setTab] = useState<RailTab>(readTab);
  /* Years the reader has folded. Per session: which years were shut last week
     is not worth remembering. */
  const [foldedYears, setFoldedYears] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  /* Null while the "New collection" link shows; a string once it has become
     the name field. */
  const [newName, setNewName] = useState<string | null>(null);

  const chooseTab = useCallback((next: RailTab) => {
    setTab(next);
    writeTab(next);
    setNewName(null);
  }, []);

  const toggleYear = useCallback((key: string) => {
    setFoldedYears((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }, []);

  /* Left and Right move between the two tabs, wrapping; Home and End jump to
     the first and last. The tab that takes focus opens, so what is focused and
     what is shown never disagree. */
  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step =
      event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    const edge = event.key === "Home" ? 0 : event.key === "End" ? -1 : null;
    if (step === 0 && edge === null) return;
    event.preventDefault();
    const index = TABS.findIndex((t) => t.id === tab);
    const next =
      edge !== null
        ? TABS.at(edge)!
        : TABS[(index + step + TABS.length) % TABS.length];
    onLeaveWriting?.(next.id);
    chooseTab(next.id);
    document.getElementById(`rail-tab-${next.id}`)?.focus();
  };
  /** Held here rather than per row, so opening one menu closes any other. */
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Note | null>(null);
  const [pendingBookDelete, setPendingBookDelete] = useState<Book | null>(null);
  /* Ask is a pane beside the note now rather than a place the rail can send
     you, so nothing competes with the open note for aria-current and this is
     simply whichever note is open. */
  const currentNoteId = selectedNoteId;

  /* For a collection row's year range. */
  const noteById = new Map(notes.map((note) => [note.id, note]));
  const orderedBooks = useMemo(
    () => orderCollections(books, notes),
    [books, notes],
  );
  /* Derived from the same map the rows use to name a note's collection, so
     Posts can never show a note that a collection holds. */
  const postNotes = notes.filter((note) => !bookNameByNoteId.has(note.id));
  const yearGroups = groupByYear(postNotes);
  const searchToggleRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  /* Search leaves the tab and the folded years alone, so closing it restores
     them by simply showing them again. */
  const searchQuery = normalizeQuery(query);
  const results = searchOpen ? searchNotes(notes, query) : [];
  useScrollFades(listRef, [notes.length, railShown, tab, searchOpen]);

  /* The marker follows the reader through the feed, so the row has to stay in
     view without the reader having to look for it. Only the list moves, and
     only when the row is outside a margin: the sticky year heading covers the
     top of it, and a row hard against the bottom edge reads as cut off. */
  useEffect(() => {
    const list = listRef.current;
    if (!list || currentNoteId === null) return;
    const row = Array.from(
      list.querySelectorAll<HTMLElement>("[data-note-id]"),
    ).find((el) => el.dataset.noteId === currentNoteId);
    if (!row) return;
    const listBox = list.getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    const above = rowBox.top - (listBox.top + RAIL_SCROLL_TOP_MARGIN);
    const below = rowBox.bottom - (listBox.bottom - RAIL_SCROLL_BOTTOM_MARGIN);
    if (above < 0) list.scrollTop += above;
    else if (below > 0) list.scrollTop += below;
  }, [currentNoteId]);

  const openSearch = useCallback(() => {
    setQuery("");
    setNewName(null);
    setSearchOpen(true);
    onSearchChange?.("");
  }, [onSearchChange]);

  const newBookToggleRef = useRef<HTMLButtonElement>(null);
  const newBookInputRef = useRef<HTMLInputElement>(null);
  /** Set on cancel so the link, which comes back, takes focus rather than
      letting it drop to the body. */
  const refocusNewBook = useRef(false);
  const naming = newName !== null;

  useEffect(() => {
    if (naming) {
      newBookInputRef.current?.focus();
    } else if (refocusNewBook.current) {
      refocusNewBook.current = false;
      newBookToggleRef.current?.focus();
    }
  }, [naming]);

  const cancelNewBook = useCallback(() => {
    refocusNewBook.current = true;
    setNewName(null);
  }, []);

  const onNewBookKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      cancelNewBook();
      return;
    }
    if (event.key !== "Enter") return;
    event.preventDefault();
    const name = (newName ?? "").trim();
    // An empty name is ignored: the field stays open for a real one.
    if (name === "") return;
    setNewName(null);
    chosen(false);
    onCreateBook(name);
  };

  /** Set on close so the Search link, which comes back, takes focus rather
      than letting it drop to the body. */
  const refocusSearchToggle = useRef(false);
  const closeSearch = useCallback(() => {
    refocusSearchToggle.current = true;
    setSearchOpen(false);
    setQuery("");
    onSearchChange?.(null);
  }, [onSearchChange]);

  useEffect(() => {
    if (searchOpen) {
      searchInputRef.current?.focus();
    } else if (refocusSearchToggle.current) {
      refocusSearchToggle.current = false;
      searchToggleRef.current?.focus();
    }
  }, [searchOpen]);

  /* Opening a collection, from its row or from a post's collection line,
     marks it in the Collections tab. Keyed on the collection alone, so choosing
     the Posts tab afterwards is left as the reader chose it. A search that is
     open is over: the page has taken the pane, and results would be left
     listing posts beside it. */
  const searchOpenRef = useRef(searchOpen);
  const onSearchChangeRef = useRef(onSearchChange);
  const seenNewPostCount = useRef(newPostCount);
  useEffect(() => {
    if (newPostCount === seenNewPostCount.current) return;
    seenNewPostCount.current = newPostCount;
    chooseTab("posts");
    setSearchOpen(false);
    setQuery("");
  }, [newPostCount, chooseTab]);
  useEffect(() => {
    searchOpenRef.current = searchOpen;
    onSearchChangeRef.current = onSearchChange;
  });
  useEffect(() => {
    if (selectedBookId === null) return;
    chooseTab("collections");
    if (searchOpenRef.current) {
      setSearchOpen(false);
      setQuery("");
      onSearchChangeRef.current?.(null);
    }
  }, [selectedBookId, chooseTab]);

  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    closeSearch();
  };

  const cancelDelete = useCallback(() => {
    const id = pendingDelete?.id ?? null;
    setPendingDelete(null);
    if (id === null) return;
    // The dialog took focus on open, so it has to be handed back. Deferred
    // past the dialog's own teardown, which clears inert from the app root.
    requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(`[data-menu-for="${id}"]`)?.focus();
    });
  }, [pendingDelete]);

  const confirmDelete = useCallback(() => {
    if (pendingDelete === null) return;
    const id = pendingDelete.id;
    setPendingDelete(null);
    onDeleteNote(id);
  }, [pendingDelete, onDeleteNote]);

  const asideRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  /** Set when the drawer closes, so the menu button, which comes back, takes
      focus rather than letting it drop to the body. */
  const refocusMenuButton = useRef(false);

  const closeDrawer = useCallback((returnFocus: boolean) => {
    refocusMenuButton.current = returnFocus;
    setDrawerOpen(false);
  }, []);

  /* A choice that shows something in the page also puts the drawer away. */
  const chosen = (returnFocus = true) => {
    if (isSmall) closeDrawer(returnFocus);
  };

  useEffect(() => {
    if (!isSmall) setDrawerOpen(false);
  }, [isSmall]);

  useEffect(() => {
    if (!isSmall) return;
    if (drawerOpen) {
      closeButtonRef.current?.focus();
    } else if (refocusMenuButton.current) {
      refocusMenuButton.current = false;
      menuButtonRef.current?.focus();
    }
  }, [isSmall, drawerOpen]);

  /* Escape closes the drawer, unless a menu or dialog has the key first. Those
     close themselves on the same press, so the drawer stays under them. */
  useEffect(() => {
    if (!isSmall || !drawerOpen) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector('[role="menu"], [role="dialog"]')) return;
      e.stopPropagation();
      closeDrawer(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isSmall, drawerOpen, closeDrawer]);

  /* The scrim hides the page, so Tab stays among the drawer's own controls. */
  const onDrawerKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const aside = asideRef.current;
    if (
      event.key !== "Tab" ||
      !isSmall ||
      !drawerOpen ||
      !aside ||
      !aside.contains(event.target as Node)
    ) {
      return;
    }
    const focusable = Array.from(
      aside.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [tabindex="0"]',
      ),
    ).filter((el) => el.offsetParent !== null);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && event.target === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && event.target === last) {
      event.preventDefault();
      first.focus();
    }
  };

  /* Mirrors the note dialog. Focus goes back to the row menu trigger that
     opened it, because the row is still there when you cancel. */
  const toggleCollapsed = useCallback(() => {
    setCollapsed((current) => {
      const next = !current;
      writeCollapsed(next);
      return next;
    });
  }, []);

  const openMenu = () => {
    if (isSmall) setDrawerOpen(true);
    else toggleCollapsed();
  };

  return (
    <>
      {isSmall && drawerOpen && (
        <div
          className="notes-rail__scrim"
          aria-hidden="true"
          onClick={() => closeDrawer(true)}
        />
      )}
      <aside
        ref={asideRef}
        className={`notes-rail${railShown ? "" : " notes-rail--collapsed"}${
          isSmall && drawerOpen ? " notes-rail--drawer" : ""
        }`}
        aria-label="Notes"
        onKeyDown={onDrawerKeyDown}
      >
        {/* Collapsed, there is no rail: only this button, which brings it back.
          On a small screen it is always the way in, and opens the drawer. */}
        {!railShown && (
          <button
            ref={menuButtonRef}
            type="button"
            className="notes-rail__open"
            onClick={openMenu}
            aria-label={
              workspaceName ? `Open sidebar, ${workspaceName}` : "Open sidebar"
            }
            aria-expanded={false}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 20 20"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M3 5.5h14M3 10h14M3 14.5h14"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </button>
        )}

        {railShown && (
          <>
            <div
              className={
                workspaceButton
                  ? "notes-rail__mast notes-rail__mast--workspace"
                  : "notes-rail__mast"
              }
            >
              {/* With a workspace open, the workspace is the masthead (notes-03 D10). */}
              <div className="notes-rail__identity">
                {!workspaceButton && (
                  <div className="notes-rail__brand">Glassbox</div>
                )}
                {workspaceButton}
                {workspaceButton && (
                  <MastheadTagline tagline={workspaceTagline} />
                )}
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                className="notes-rail__toggle"
                onClick={() =>
                  isSmall ? closeDrawer(true) : toggleCollapsed()
                }
                aria-label={isSmall ? "Close sidebar" : "Collapse sidebar"}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 20 20"
                  fill="none"
                  aria-hidden="true"
                >
                  <rect
                    x="2.75"
                    y="3.75"
                    width="14.5"
                    height="12.5"
                    rx="2.5"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  />
                  <path
                    d="M7.75 4v12"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  />
                </svg>
              </button>
            </div>
            {!workspaceButton && (
              <p className="notes-rail__tagline">{COPY.railTagline}</p>
            )}
            {readOnly && (
              <div className="notes-rail__readonly">
                <p id={readOnly.id}>{readOnly.text}</p>
                <button
                  type="button"
                  className="notes-rail__readonly-action"
                  onClick={readOnly.onReconnect}
                >
                  Reconnect folder
                </button>
              </div>
            )}

            <div className="notes-rail__links">
              {searchOpen ? (
                <div className="notes-rail__search">
                  <input
                    ref={searchInputRef}
                    type="search"
                    role="searchbox"
                    className="notes-rail__search-input"
                    placeholder={COPY.searchLabel}
                    aria-label={COPY.searchLabel}
                    autoComplete="off"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      onSearchChange?.(e.target.value);
                    }}
                    onKeyDown={onSearchKeyDown}
                  />
                  <button
                    type="button"
                    className="notes-rail__search-close"
                    aria-label={COPY.searchCloseLabel}
                    onClick={closeSearch}
                  >
                    {COPY.searchClose}
                  </button>
                </div>
              ) : (
                <>
                  <NewNoteMenu
                    onCreate={() => {
                      chosen(false);
                      onCreate();
                    }}
                    onImport={onImport}
                    importDisabledReason={importDisabledReason}
                    disabledReasonId={lockedId}
                  />

                  <button
                    ref={searchToggleRef}
                    type="button"
                    className="notes-rail__entry"
                    onClick={openSearch}
                    aria-label={COPY.searchLabel}
                  >
                    Search
                  </button>
                </>
              )}
            </div>

            {!searchOpen && (
              <div
                className="notes-rail__tabs"
                role="tablist"
                aria-label={COPY.railTabsLabel}
              >
                {TABS.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    id={`rail-tab-${id}`}
                    className="notes-rail__tab"
                    aria-selected={tab === id}
                    aria-controls="rail-panel"
                    tabIndex={tab === id ? 0 : -1}
                    onClick={() => {
                      onLeaveWriting?.(id);
                      chooseTab(id);
                    }}
                    onKeyDown={onTabKeyDown}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            {/* One scroll area for the list, so the rail scrolls as a single
              column. It is the tab panel, so the headings inside are its
              direct children and stick to its top. */}
            <div
              ref={listRef}
              id="rail-panel"
              {...(searchOpen
                ? { role: "region", "aria-label": COPY.searchResultsLabel }
                : { role: "tabpanel", "aria-labelledby": `rail-tab-${tab}` })}
              className="notes-rail__list scroll-fades"
            >
              {searchOpen ? (
                <>
                  <div className="notes-rail__status" aria-live="polite">
                    {searchQuery === "" ? (
                      <p className="notes-rail__empty-body">
                        {COPY.searchPrompt}
                      </p>
                    ) : results.length === 0 ? (
                      <p className="notes-rail__empty-body">
                        {COPY.searchNone(query.trim())}
                      </p>
                    ) : (
                      <p className="notes-rail__count">
                        {COPY.searchCount(results.length)}
                      </p>
                    )}
                  </div>
                  {results.length > 0 && (
                    <ul>
                      {results.map((note) => (
                        <NoteListItem
                          key={note.id}
                          note={note}
                          isSelected={note.id === currentNoteId}
                          menuOpen={openMenuId === note.id}
                          bookName={bookNameByNoteId.get(note.id) ?? null}
                          dateLabel={fullDateOf(note)}
                          query={query}
                          snippet={
                            titleHasHit(note, query)
                              ? null
                              : bodySnippet(note, query)
                          }
                          onSelect={() => {
                            chosen();
                            onSelect(note.id);
                          }}
                          onMenuOpenChange={(menuOpen) =>
                            setOpenMenuId(menuOpen ? note.id : null)
                          }
                          onRequestDelete={() => setPendingDelete(note)}
                          onToggleFormat={() => onToggleNoteFormat(note.id)}
                          onAddToBook={() => onAddNoteToBook(note.id)}
                          lockedReasonId={lockedId}
                        />
                      ))}
                    </ul>
                  )}
                </>
              ) : tab === "posts" ? (
                <>
                  {yearGroups.length === 0 ? (
                    <div className="notes-rail__empty">
                      <p className="notes-rail__empty-body">
                        {/* Telling someone with 566 notes to write their first
                          one would be a lie. When everything is in a
                          collection, that is the news. */}
                        {notes.length > 0
                          ? COPY.emptyNotesAllBooked
                          : COPY.emptyNotesSidebar}
                      </p>
                    </div>
                  ) : (
                    yearGroups.map(({ key, notes: items }) => {
                      const open =
                        !foldedYears.has(key) ||
                        items.some((note) => note.id === currentNoteId);
                      return (
                        <Fragment key={key}>
                          <div className="notes-rail__section notes-rail__section--sticky">
                            <h3
                              className="notes-rail__title"
                              id={`rail-year-${key}`}
                            >
                              <button
                                type="button"
                                className="notes-rail__title-toggle"
                                onClick={() => toggleYear(key)}
                                aria-expanded={open}
                                aria-controls={`rail-year-list-${key}`}
                              >
                                <span className="notes-rail__title-label">
                                  {key}
                                </span>
                                <span
                                  className="notes-rail__title-mark"
                                  aria-hidden="true"
                                />
                                <span
                                  className="notes-rail__title-rule"
                                  aria-hidden="true"
                                />
                                <span className="notes-rail__title-count">
                                  {items.length}
                                </span>
                                <Chevron open={open} />
                              </button>
                            </h3>
                          </div>
                          <ul
                            id={`rail-year-list-${key}`}
                            aria-labelledby={`rail-year-${key}`}
                            hidden={!open}
                          >
                            {items.map((note) => (
                              <NoteListItem
                                key={note.id}
                                note={note}
                                isSelected={note.id === currentNoteId}
                                menuOpen={openMenuId === note.id}
                                dateLabel={monthDayOf(note)}
                                onSelect={() => {
                                  chosen();
                                  onSelect(note.id);
                                }}
                                onMenuOpenChange={(menuOpen) =>
                                  setOpenMenuId(menuOpen ? note.id : null)
                                }
                                onRequestDelete={() => setPendingDelete(note)}
                                onToggleFormat={() =>
                                  onToggleNoteFormat(note.id)
                                }
                                onAddToBook={() => onAddNoteToBook(note.id)}
                                lockedReasonId={lockedId}
                              />
                            ))}
                          </ul>
                        </Fragment>
                      );
                    })
                  )}
                </>
              ) : (
                <>
                  {books.length === 0 ? (
                    <div className="notes-rail__empty">
                      <p className="notes-rail__empty-body">
                        {COPY.emptyBooksSidebar}
                      </p>
                    </div>
                  ) : (
                    <ul>
                      {orderedBooks.map((book) => (
                        <BookListItem
                          key={book.id}
                          book={book}
                          chapters={book.chapterIds.map((id) =>
                            noteById.get(id),
                          )}
                          isSelected={book.id === selectedBookId}
                          menuOpen={openMenuId === book.id}
                          onSelect={() => {
                            chosen();
                            onSelectBook(book.id);
                          }}
                          onMenuOpenChange={(open) =>
                            setOpenMenuId(open ? book.id : null)
                          }
                          onRequestDelete={() => setPendingBookDelete(book)}
                          lockedReasonId={lockedId}
                        />
                      ))}
                    </ul>
                  )}

                  {newName === null ? (
                    <button
                      ref={newBookToggleRef}
                      type="button"
                      className="notes-rail__newbook"
                      disabled={lockedId !== null}
                      aria-describedby={lockedId ?? undefined}
                      onClick={() => {
                        onLeaveWriting?.("collections");
                        setOpenMenuId(null);
                        setNewName("");
                      }}
                    >
                      {COPY.newBook}
                    </button>
                  ) : (
                    <div className="notes-rail__search notes-rail__name-field">
                      <input
                        ref={newBookInputRef}
                        type="text"
                        className="notes-rail__search-input"
                        aria-label={COPY.newCollectionLabel}
                        placeholder="Name this collection"
                        autoComplete="off"
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        onKeyDown={onNewBookKeyDown}
                      />
                      <button
                        type="button"
                        className="notes-rail__search-close"
                        aria-label="Cancel"
                        onClick={cancelNewBook}
                      >
                        {COPY.searchClose}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>

            <footer className="notes-rail__footer">
              {workspaceButton && (
                <p className="notes-rail__notice">{SCOPE_NOTE}</p>
              )}
              {problems.notice && (
                <p className="notes-rail__notice">{problems.notice}</p>
              )}
              {attentionCount > 0 && (
                <button
                  type="button"
                  className="notes-rail__attention"
                  aria-haspopup="dialog"
                  onClick={() => setProblemsOpen(true)}
                >
                  {attentionLabel(attentionCount)}
                </button>
              )}
              {/* Its text changes only when the count does, so a new load
                  with more or fewer problems is said once (notes-04 D7). */}
              <span className="sr-only" aria-live="polite">
                {attentionCount > 0
                  ? attentionAnnouncement(attentionCount)
                  : ""}
              </span>
              <button
                type="button"
                className="notes-rail__settings"
                onClick={() => setSettingsOpen(true)}
              >
                <GearIcon />
                <span>Settings</span>
              </button>
            </footer>
          </>
        )}

        {/* A collection is a running order, not a container. Deleting it must
          leave every chapter in the library, and the description has to say so
          outright: the word implies the pages go with it, and a reader who
          believes that will not press the button. */}
        <ConfirmDialog
          open={pendingBookDelete !== null}
          title={`Delete "${pendingBookDelete?.title.trim() || COPY.untitledBook}"?`}
          description={COPY.deleteCollectionDescription}
          confirmLabel={COPY.deleteCollection}
          onConfirm={() => {
            if (pendingBookDelete) onDeleteBook(pendingBookDelete.id);
            setPendingBookDelete(null);
          }}
          onCancel={() => setPendingBookDelete(null)}
        />

        {/* Names the conversation so the two dialogs in this rail are never
          confusable, and says plainly that notes are unaffected. Deleting a
          transcript that quoted a note must not read as deleting the note. */}

        <ConfirmDialog
          open={pendingDelete !== null}
          title={`Delete "${pendingDelete?.title.trim() || COPY.untitled}"?`}
          description="This cannot be undone."
          confirmLabel="Delete"
          cancelLabel="Cancel"
          destructive
          onConfirm={confirmDelete}
          onCancel={cancelDelete}
        />

        <SettingsModal
          open={settingsOpen}
          folderState={folderState}
          folderName={folderName}
          connectError={connectError}
          theme={theme}
          onConnectFolder={onConnectFolder}
          onReconnectFolder={onReconnectFolder}
          onDisconnectFolder={onDisconnectFolder}
          onToggleTheme={onToggleTheme}
          onClose={() => setSettingsOpen(false)}
          identity={identity}
        />

        {problemsOpen && (
          <Suspense fallback={null}>
            <DocumentProblems
              report={problems}
              onOpen={(id) => {
                setProblemsOpen(false);
                onSelect(id);
              }}
              onClose={() => setProblemsOpen(false)}
            />
          </Suspense>
        )}
      </aside>
    </>
  );
};
