import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Routes,
  Route,
  Navigate,
  useLocation,
  useMatch,
  useNavigate,
  useNavigationType,
  useParams,
} from "react-router-dom";
import type {
  Answer,
  Book,
  ExploreScope,
  Note,
  NoteFormat,
  StoryMark,
} from "./types";
import { useNotes, type SaveStatus } from "./hooks/useNotes";
import { useConversations } from "./hooks/useConversations";
import { useBooks } from "./hooks/useBooks";
import { useReadingPosition } from "./hooks/useReadingPosition";
import {
  useStorageBackend,
  type IdentityQuestion,
  type SwitchOutcome,
  type SwitchTarget,
  type UseStorageBackendResult,
  type WorkspaceGate,
} from "./hooks/useStorageBackend";
import { useWorkspaceSwitch } from "./hooks/useWorkspaceSwitch";
import type { WorkspaceDb } from "./storage/workspaceDb";
import { WorkspaceButton } from "./components/WorkspaceButton";
import { READ_ONLY_REASON } from "./workspace/readOnly";
import { displayName } from "./workspace/displayName";
import { useTheme } from "./hooks/useTheme";
import {
  ProvenanceContext,
  useProvenance,
  useProvenanceView,
} from "./hooks/useProvenance";
import type { ProvenanceStore } from "./provenance/store";
import { createIndex, execute, route } from "./engine/router";
import { systemClock } from "./engine/clock";
import { commandRequest, type RequestScope } from "./engine/request";
import { explorePath } from "./engine/exploreUrl";
import type { ExploreReturnState } from "./components/explore/ExploreReturn";
import type { TfIdfIndex } from "./engine/tfidf";
import {
  notePath,
  noteEditPath,
  bookPath,
  isEditSearch,
} from "./engine/routes";
import { COPY } from "./engine/copy";
import { NotesRail } from "./components/NotesRail";
import { AddToBookModal } from "./components/AddToBookModal";
import { BookStage } from "./components/BookStage";
import { AskFab } from "./components/AskFab";
import { AskPane } from "./components/AskPane";
import { AskResizer } from "./components/AskResizer";
import { useAskPane } from "./hooks/useAskPane";
import { Library } from "./components/Library";
import { useNoteNeighbours } from "./hooks/useNoteNeighbours";
import { groupByYear } from "./utils/groupByYear";
import { searchNotes } from "./utils/searchNotes";
import { NoteEditor } from "./components/NoteEditor";
import type { EditorSession } from "./components/editor/session";
import { useEditorSession } from "./hooks/useEditorSession";
import { editorComposing, isComposingKey } from "./editor/shortcuts";
import { NoteFeed, type ScrollRequest } from "./components/NoteFeed";
import { ChatPanel } from "./components/ChatPanel";
import { FolderProblemPanel } from "./components/FolderProblemPanel";
import { FolderUnavailable } from "./components/FolderUnavailable";
import { isFolderStoreSupported } from "./storage/folderSupport";
import {
  BROWSER_ONLY_LABEL,
  BROWSER_ONLY_WORKSPACE_ID,
  workspaceKey,
} from "./workspace/identity";
import {
  scopeKey,
  type WorkspaceGuard,
  type WorkspaceScope,
} from "./workspace/scope";
import { useDocumentIndex } from "./docindex/useDocumentIndex";
import { NotFound } from "./components/NotFound";
import { DocumentLinksContext, documentResolver } from "./document/links";
import "./styles/App.css";

/* The import dialog and the importer behind it are only needed once someone
   asks to import, so they stay out of the first load (AI 03, D2). */
const ImportDialog = lazy(() =>
  import("./components/ImportDialog").then((m) => ({
    default: m.ImportDialog,
  })),
);

/* Workspace UI loads once it is asked for (notes-02 D13). */
const WorkspaceOverlays = lazy(() =>
  import("./components/WorkspaceOverlays").then((m) => ({
    default: m.WorkspaceOverlays,
  })),
);
const IdentityQuestionDialog = lazy(() =>
  import("./components/WorkspaceOverlays").then((m) => ({
    default: m.IdentityQuestionDialog,
  })),
);
const RecoveryDrafts = lazy(() =>
  import("./components/RecoveryDrafts").then((m) => ({
    default: m.RecoveryDrafts,
  })),
);
/* The adoption review shows only when a folder needs adopting, so it and the
   adoption flow behind it stay out of the first load (Notes 05, D18.5). */
const AdoptionGate = lazy(() =>
  import("./components/AdoptionGate").then((m) => ({
    default: m.AdoptionGate,
  })),
);
/* AI 04: Explore and its way back are only needed once someone goes there. */
const ExplorePage = lazy(() => import("./components/explore/ExplorePage"));
const ExploreReturn = lazy(() => import("./components/explore/ExploreReturn"));

const exploreReturnOf = (state: unknown): ExploreReturnState | null =>
  typeof state === "object" &&
  state !== null &&
  typeof (state as { exploreReturn?: unknown }).exploreReturn === "string"
    ? (state as ExploreReturnState)
    : null;

export const ACCESS_LOST_TEXT =
  "Folder access is unavailable. Reconnect to continue.";
export const ASK_NOT_SAVED =
  "This conversation is not saved because the folder is read-only.";

type PendingFocus = "note-list" | "feed" | null;

/* A draft counts as empty until something is typed. Spaces alone are not
   writing, so a draft holding only those is thrown away too. */
const isEmptyNote = (note: Note): boolean =>
  note.title.trim() === "" && note.body.trim() === "";

/* The router itself lives in main.tsx as a HashRouter, matching the finance app.
   A HashRouter keeps the whole route after the '#', so GitHub Pages never sees
   it and serves index.html for every deep link with no 404.html trick and no
   basename to thread through the build. The tradeoff the finance app already
   accepts is the visible hash: /chat/<id> is really /#/chat/<id> in the address
   bar, and likewise /#/note/<id>. */

interface GateScreenProps {
  gate: WorkspaceGate;
  hasWorkspace: boolean;
  connectError: string | null;
  onConnect: () => void;
  onReconnect: () => void;
  onRetry: () => void;
  onOpenBrowserOnly: () => void;
  onCancel: () => void;
  onOpenAdopted: (workspaceId: string) => void;
}

/* Everything that stands between the writer and the app until they decide:
   adoption review, a folder that cannot be used, a folder that is not
   available. None of them opens a workspace by itself. */
const GateScreen = ({
  gate,
  hasWorkspace,
  connectError,
  onConnect,
  onReconnect,
  onRetry,
  onOpenBrowserOnly,
  onCancel,
  onOpenAdopted,
}: GateScreenProps) => {
  const canChooseFolder = isFolderStoreSupported();
  switch (gate.kind) {
    case "adoption":
      return (
        // Keyed by the journal too, so a gate re-inspected after a discard starts clean.
        <Suspense fallback={null}>
          <AdoptionGate
            key={`${gate.folderName}:${gate.workspaceId}:${gate.journal?.startedAt ?? "review"}`}
            gate={gate}
            onOpen={onOpenAdopted}
            onCancel={onCancel}
            onRediscover={onRetry}
          />
        </Suspense>
      );
    case "folder-problem":
      return (
        <FolderProblemPanel
          problem={gate.problem}
          canChooseFolder={canChooseFolder}
          onKeepCurrent={hasWorkspace ? onCancel : null}
          onTryAgain={onRetry}
          onChooseAnother={onConnect}
          onOpenBrowserOnly={hasWorkspace ? null : onOpenBrowserOnly}
        />
      );
    case "unavailable":
      return (
        <FolderUnavailable
          reason={gate.reason}
          folderName={gate.folderName}
          canChooseFolder={canChooseFolder}
          error={connectError}
          onReconnect={onReconnect}
          onChooseAnother={onConnect}
          onOpenBrowserOnly={onOpenBrowserOnly}
        />
      );
  }
};

const App = () => {
  const backend = useStorageBackend();
  const {
    store,
    conversationStore,
    bookStore,
    provenanceStore,
    scope,
    guard,
    gate,
    folderState,
    folderName,
    connectError,
    connectFolder,
    reconnectFolder,
    disconnectFolder,
    retryGate,
    openBrowserOnly,
    cancelGate,
    openAdoptedWorkspace,
    identityQuestion,
    dismissIdentityQuestion,
    switchTo,
    pendingSwitch,
    workspaceName,
  } = backend;
  const navigate = useNavigate();

  /* A route such as /note/<id> names a note in the workspace that was open.
     Another workspace can hold the same id, so a swap starts from the front
     door instead of reinterpreting the old address. The first workspace opened
     in a session keeps its URL, so a deep link survives a reload. */
  const openedKey = useRef<string | null>(null);
  const currentKey = scope ? scopeKey(scope) : null;
  /* Said once per switch, and never with a note's title or text (D6, AC12). */
  const [switchStatus, setSwitchStatus] = useState("");
  const switchedRef = useRef(false);
  useEffect(() => {
    if (currentKey === null) return;
    if (openedKey.current !== null && openedKey.current !== currentKey) {
      navigate("/", { replace: true });
      switchedRef.current = true;
      setSwitchStatus(`Opening ${workspaceName ?? BROWSER_ONLY_LABEL}…`);
    }
    openedKey.current = currentKey;
  }, [currentKey, navigate, workspaceName]);
  const onLoaded = useCallback(() => {
    if (!switchedRef.current) return;
    switchedRef.current = false;
    setSwitchStatus(`${workspaceName ?? BROWSER_ONLY_LABEL} is open.`);
  }, [workspaceName]);

  /* Picked from a gate or the chooser, where no notes are open to protect. */
  const gateSwitch = useCallback(
    (target: SwitchTarget, _name: string): Promise<SwitchOutcome> =>
      switchTo(target),
    [switchTo],
  );

  const overlays = (
    <>
      <p className="sr-only" role="status" aria-live="polite">
        {pendingSwitch
          ? `Opening ${displayName(pendingSwitch.name)}…`
          : switchStatus}
      </p>
      {identityQuestion && (
        <Suspense fallback={null}>
          <IdentityQuestionDialog
            question={identityQuestion}
            requestSwitch={gateSwitch}
            onDone={dismissIdentityQuestion}
          />
        </Suspense>
      )}
    </>
  );

  if (gate) {
    return (
      <>
        <GateScreen
          gate={gate}
          hasWorkspace={store !== null}
          connectError={connectError}
          onConnect={connectFolder}
          onReconnect={reconnectFolder}
          onRetry={retryGate}
          onOpenBrowserOnly={openBrowserOnly}
          onCancel={cancelGate}
          onOpenAdopted={openAdoptedWorkspace}
        />
        {overlays}
      </>
    );
  }

  if (!store || !scope) {
    return (
      <>
        <main className="app app--booting" aria-label="Glassbox">
          <h1 className="sr-only">Glassbox</h1>
          <div className="app__loading" role="status" aria-live="polite">
            Loading your notes…
          </div>
        </main>
        {overlays}
      </>
    );
  }

  /* Keyed by workspace and generation: a swap discards every piece of state
     built for the previous workspace, including its search index, rather than
     trusting each one to reset itself. */
  return (
    <>
      <AppReady
        key={scopeKey(scope)}
        store={store}
        conversationStore={conversationStore}
        bookStore={bookStore}
        provenanceStore={provenanceStore}
        scope={scope}
        guard={guard}
        folderState={folderState}
        folderName={folderName}
        connectError={connectError}
        onConnect={connectFolder}
        onReconnect={reconnectFolder}
        onDisconnect={disconnectFolder}
        backend={backend}
        onLoaded={onLoaded}
      />
      {overlays}
    </>
  );
};

/* Which note to open when someone lands on '/'.
   Ask used to live here, so the app opened into a question. It is an accessory
   to the notes now, which leaves the front door to the notes themselves, and
   the most useful note to show is the one they were last reading. */
/* One id, shared by the pane, the resizer and the button, so each can say what
   it controls without three of them inventing their own. */
const ASK_PANE_ID = "ask-pane";

const LAST_NOTE_KEY = "glassbox.lastNote.v1";

/* Note ids repeat across workspaces, so a folder workspace remembers its last
   note under its own key. The Browser-only workspace keeps the original key. */
export const rememberLastNote = (id: string, workspaceId?: string): void => {
  try {
    localStorage.setItem(workspaceKey(LAST_NOTE_KEY, workspaceId), id);
  } catch {
    /* A full or blocked store costs the resume, nothing more. */
  }
};

const readLastNote = (workspaceId?: string): string | null => {
  try {
    return localStorage.getItem(workspaceKey(LAST_NOTE_KEY, workspaceId));
  } catch {
    return null;
  }
};

interface HomeRouteProps {
  /** The posts in reading order. Notes inside a collection are not among them. */
  posts: Note[];
  workspaceId?: string;
  readAsset: (path: string) => Promise<Blob | null>;
}

/* Resolved at render rather than in an effect, so there is no frame where the
   reader sees an empty stage before being sent on. The remembered id is
   checked against the posts because a note deleted on another machine, or
   since moved into a collection, would otherwise send every load somewhere
   that is not in the feed. */
const HomeRoute = ({ posts, readAsset, workspaceId }: HomeRouteProps) => {
  if (posts.length === 0) {
    return (
      <NoteFeed
        list={posts}
        query={null}
        currentId={null}
        scrollRequest={null}
        bookByNoteId={new Map()}
        readAsset={readAsset}
        onCurrentChange={() => {}}
      />
    );
  }
  const remembered = readLastNote(workspaceId);
  const target =
    remembered !== null && posts.some((n) => n.id === remembered)
      ? remembered
      : posts[0].id;
  return <Navigate to={notePath(target)} replace />;
};

interface NoteStageProps {
  notes: Note[];
  scrollToOffset: number | null;
  onUpdateNote: (id: string, patch: { title?: string; body?: string }) => void;
  onScrollHandled: () => void;
  onSelectNote: (id: string) => void;
  readAsset: (path: string) => Promise<Blob | null>;
  /* The whole index rather than this note's books, because the stage reads the
     id from the URL and so cannot be handed its own slice from outside. */
  bookByNoteId: Map<string, Book>;
  /** Follows the collection line to the collection's page at this note. */
  onOpenCollection: (bookId: string, noteId: string) => void;
  saveStatusFor: (id: string) => SaveStatus | null;
  onRetrySave: (id: string) => void;
  saveMessageFor: (id: string) => string | null;
  /** Set while the workspace is read-only: the id of the reason to point at. */
  readOnlyReasonId: string | null;
  /** Saving and files for the note open for writing (Notes 05). */
  session?: EditorSession;
  sessionNoteId?: string | null;
}

interface NoteStageEditorProps extends NoteStageProps {
  /** The note is a fresh draft, still being written. */
  isNew: boolean;
  /** Done: back to where this note is read. */
  onDone: () => void;
}

/* The stage for /note/:id. This route only mounts once notes have loaded, since
   the shell gates the whole workspace on status === 'ready'. A missing note
   here is therefore a genuine dead link, deleted or hand-typed, not one still
   on its way in, which is what makes showing "not found" safe without bouncing
   a note deep link on refresh. */
const NoteStage = ({
  notes,
  scrollToOffset,
  onUpdateNote,
  onScrollHandled,
  onSelectNote,
  readAsset,
  bookByNoteId,
  onOpenCollection,
  saveStatusFor,
  onRetrySave,
  saveMessageFor,
  isNew,
  onDone,
  readOnlyReasonId,
  session,
  sessionNoteId,
}: NoteStageEditorProps) => {
  const { id } = useParams();
  const note = notes.find((n) => n.id === id) ?? null;
  const { previous: previousNote, next: nextNote } = useNoteNeighbours(
    notes,
    id ?? null,
  );

  if (!note) {
    return <NotFound what="note" />;
  }

  return (
    <NoteEditor
      note={note}
      scrollToOffset={scrollToOffset}
      onChangeTitle={(title) => onUpdateNote(note.id, { title })}
      onChangeBody={(body) => onUpdateNote(note.id, { body })}
      onScrollHandled={onScrollHandled}
      previousNote={previousNote}
      nextNote={nextNote}
      onSelectNote={onSelectNote}
      readAsset={readAsset}
      book={bookByNoteId.get(note.id) ?? null}
      onOpenCollection={onOpenCollection}
      isNew={isNew}
      onDone={onDone}
      saveStatus={saveStatusFor(note.id)}
      onRetrySave={() => onRetrySave(note.id)}
      saveMessage={saveMessageFor(note.id)}
      readOnlyReasonId={readOnlyReasonId}
      session={sessionNoteId === note.id ? session : undefined}
    />
  );
};

interface NoteRouteProps extends NoteStageProps {
  posts: Note[];
  scrollRequest: ScrollRequest | null;
  onCurrentChange: (id: string) => void;
  /** Previous and next inside the editor stay in the editor. */
  onEditNote: (id: string) => void;
  /** Done, or Escape, in the editor: back to wherever this note is read. */
  onCloseEditor: (id: string) => void;
  /** The note being written as new, if any. */
  draftId: string | null;
}

/* /note/:id reads the note in the feed, scrolled to it. The same path with
   ?edit=1 opens it for writing. A note that is not a post (it sits in a
   collection) has no place in the feed, so it opens only for writing, and
   reaching it any other way lands on the first post. */
const NoteRoute = ({
  posts,
  scrollRequest,
  onCurrentChange,
  onEditNote,
  onCloseEditor,
  draftId,
  ...stage
}: NoteRouteProps) => {
  const { id } = useParams();
  const { search } = useLocation();
  const editing = isEditSearch(search);
  const exists = stage.notes.some((n) => n.id === id);

  /* Escape leaves the editor for the place this note is read: the feed, or its
     collection's page when it is a chapter. It yields to anything
     that has already used the key, and to a dialog or pane, so closing one of
     those does not also close the note. */
  useEffect(() => {
    if (!editing || !id) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // Escape ends a composition, never the editor (Notes 05 D5.2).
      if (isComposingKey(e) || editorComposing()) return;
      const target = e.target as Element | null;
      const inEditor =
        target === document.body || target?.closest(".editor") != null;
      if (!inEditor) return;
      onCloseEditor(id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing, id, onCloseEditor]);

  if (!exists) return <NotFound what="note" />;

  if (editing && id) {
    return (
      <NoteStage
        {...stage}
        onSelectNote={onEditNote}
        isNew={draftId === id}
        onDone={() => onCloseEditor(id)}
      />
    );
  }

  return (
    <NoteFeed
      list={posts}
      query={null}
      currentId={id ?? null}
      scrollRequest={scrollRequest}
      bookByNoteId={stage.bookByNoteId}
      readAsset={stage.readAsset}
      onCurrentChange={onCurrentChange}
      onOpenCollection={stage.onOpenCollection}
    />
  );
};

interface BookStageRouteProps {
  books: Book[];
  notes: Note[];
  booksLoaded: boolean;
  onReorder: (bookId: string, chapterIds: string[]) => void;
  onRemoveChapter: (bookId: string, noteId: string) => void;
  onSetNumbered: (bookId: string, noteId: string, numbered: boolean) => void;
  onSetStory: (bookId: string, noteId: string, title: string | null) => void;
  onApplyStories: (bookId: string, stories: StoryMark[]) => void;
  onRename: (bookId: string, title: string) => void;
  /** Where reading stopped in each book, so a book reopens where it was left. */
  positionFor: (bookId: string) => string | null;
  onReadChapter: (bookId: string, chapterId: string) => void;
  /** The book and chapter picked from the rail, if the pick is still unspent. */
  openAt: { bookId: string; chapterId: string } | null;
  onOpenedAtChapter: () => void;
}

const BookStageRoute = ({
  books,
  notes,
  booksLoaded,
  onReorder,
  onRemoveChapter,
  onSetNumbered,
  onSetStory,
  onApplyStories,
  onRename,
  positionFor,
  onReadChapter,
  openAt,
  onOpenedAtChapter,
}: BookStageRouteProps) => {
  const { id } = useParams();
  const book = books.find((b) => b.id === id) ?? null;

  /* Bound to the book id rather than rebuilt on every render, because
     BookStage watches this callback in the effect that installs its chapter
     observer. A fresh function each render would tear that observer down and
     rebuild it on every scroll-driven state change. */
  const handleReadChapter = useCallback(
    (chapterId: string) => {
      if (book) onReadChapter(book.id, chapterId);
    },
    [book, onReadChapter],
  );

  /* Books arrive from storage a moment after the first render. Deciding "not
     found" before that load settles would flash a dead-link message at anyone
     who opened a book's URL directly or reloaded on one. */
  if (!book) {
    return booksLoaded ? <NotFound what="book" /> : null;
  }

  /* Positional, not filtered: BookStage pairs chapters[i] with
     book.chapterIds[i], so a note deleted outside the app has to stay in the
     array as a null and be reported in its place. Compacting it here would
     shift every later chapter onto the wrong id. */
  const chapters = book.chapterIds.map(
    (noteId) => notes.find((n) => n.id === noteId) ?? null,
  );

  return (
    <BookStage
      book={book}
      chapters={chapters}
      onReorder={(chapterIds) => onReorder(book.id, chapterIds)}
      onRemoveChapter={(noteId) => onRemoveChapter(book.id, noteId)}
      onSetNumbered={(noteId, numbered) =>
        onSetNumbered(book.id, noteId, numbered)
      }
      onSetStory={(noteId, title) => onSetStory(book.id, noteId, title)}
      onApplyStories={(stories) => onApplyStories(book.id, stories)}
      onRename={(title) => onRename(book.id, title)}
      resumeChapterId={positionFor(book.id)}
      onReadChapter={handleReadChapter}
      /* Only this book's pick counts. A pick left over from another book
         would scroll this one to a chapter it does not contain. */
      openAtChapterId={openAt?.bookId === book.id ? openAt.chapterId : null}
      onOpenedAtChapter={onOpenedAtChapter}
    />
  );
};

interface AppReadyProps {
  store: NonNullable<ReturnType<typeof useStorageBackend>["store"]>;
  conversationStore: ReturnType<typeof useStorageBackend>["conversationStore"];
  bookStore: ReturnType<typeof useStorageBackend>["bookStore"];
  /** Absent in tests that never import; every note then reads as legacy. */
  provenanceStore?: ProvenanceStore | null;
  /** Absent in tests that render one workspace and never swap it. */
  scope?: WorkspaceScope;
  guard?: WorkspaceGuard;
  folderState: ReturnType<typeof useStorageBackend>["folderState"];
  folderName: string | null;
  connectError: string | null;
  onConnect: () => void;
  onReconnect: () => void;
  onDisconnect: () => void | Promise<void>;
  /** The workspace list and switching. Absent in tests of one workspace. */
  backend?: UseStorageBackendResult;
  /** Called once the notes have loaded, so a switch can say it finished. */
  onLoaded?: () => void;
}

export const AppReady = ({
  store,
  conversationStore,
  bookStore,
  provenanceStore = null,
  scope,
  guard,
  folderState,
  folderName,
  connectError,
  onConnect,
  onReconnect,
  onDisconnect,
  backend,
  onLoaded,
}: AppReadyProps) => {
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  // useMatch is react-router's own way to ask, from above <Routes>, "is this the
  // open route and with what id". The rail and the document title live up here,
  // so this is where the URL becomes the source of truth the old navigation
  // state used to be. Which note is selected and which tab is active are read
  // from the route, never stored. The old effect that auto-selected notes[0]
  // whenever selection was null is gone with that state: '/' now means a new
  // chat draft, and reviving that effect would send every empty draft into a
  // note instead.
  const noteMatch = useMatch("/note/:id");
  const location = useLocation();
  const { pathname, search } = location;
  const editing = isEditSearch(search);
  const exploreReturn = exploreReturnOf(location.state);
  const bookMatch = useMatch("/book/:id");
  const selectedNoteId = noteMatch?.params.id ?? null;

  /* Remembered on every visit rather than on close, because the app is more
     often quit than closed politely, and a tab that dies still leaves the
     reader where they were. */
  useEffect(() => {
    if (selectedNoteId !== null) {
      rememberLastNote(selectedNoteId, scope?.workspaceId);
    }
  }, [selectedNoteId, scope?.workspaceId]);
  const selectedBookId = bookMatch?.params.id ?? null;

  /* A commit that is current makes a kept recovery draft redundant (D14.5). */
  const committedRef = useRef<(id: string) => void>(() => {});
  const keptDraftsRef = useRef<Set<string>>(new Set());
  const {
    notes,
    status,
    loaded: notesLoaded,
    error,
    storeKind,
    createDraft,
    createNote,
    discardNote,
    updateNote,
    setNoteFormat,
    deleteNote,
    importNotes,
    readAsset,
    externalConflicts,
    dismissConflict,
    flushPending,
    saveStatusFor,
    retrySave,
    saveMessageFor,
    loadReport,
    unsavedNotes,
    holdPending,
    newDocuments,
    saveNow,
    saveNew,
    patchMeta,
    renameNote,
    reloadFromDisk,
    remountKeyFor,
    changedOnDisk,
    markDraftKept,
    setComposing,
    needsSaving,
    flushNote,
  } = useNotes(store, {
    onAccessLost: backend?.reportAccessLost,
    onCommitted: (id) => committedRef.current(id),
  });
  /* Editor 03: the derived index loads on idle once the list has (D14). */
  useDocumentIndex(scope, notesLoaded);
  /* The editor opens new documents as well as saved ones; the feed, the rail
     and Ask only ever see saved ones (D7). */
  const editableNotes = useMemo(
    () => (newDocuments.length === 0 ? notes : [...newDocuments, ...notes]),
    [newDocuments, notes],
  );
  /* A rendered link to another document opens it in the app (notes-04 D5). */
  const resolveDocument = useMemo(() => documentResolver(notes), [notes]);

  const storageAvailable = storeKind === "local" ? store.isAvailable() : true;

  /* Notes 02: one workspace at a time, and every way out of it asks first
     when something is unsaved (D6, D7). */
  const access = backend?.access ?? "readwrite";
  const readOnlyId = useId();
  const readOnlyReasonId = access === "readwrite" ? null : readOnlyId;
  const workspaceLabel =
    backend?.workspaceName ??
    (storeKind === "folder" ? folderName : BROWSER_ONLY_LABEL);
  const switching = useWorkspaceSwitch({
    workspaceId: scope?.workspaceId ?? BROWSER_ONLY_WORKSPACE_ID,
    workspaceName: workspaceLabel ?? BROWSER_ONLY_LABEL,
    browserOnly: storeKind !== "folder",
    unsavedNotes,
    flushPending,
    retrySave,
    holdPending,
    saveMessageFor,
    switchTo: backend?.switchTo ?? (async () => "cancelled"),
    disconnect: async () => {
      await onDisconnect();
    },
    workspaceDb: backend?.workspaceDb ?? (async () => null),
  });
  const [panelOpen, setPanelOpen] = useState(false);
  const [identity, setIdentity] = useState<IdentityQuestion | null>(null);
  /* Settings goes the same way as the panel, so its Connect and Disconnect
     ask about unsaved notes too. */
  const connectFromSettings = useCallback(() => {
    if (!backend) return onConnect();
    void backend.pickFolder().then(async (pick) => {
      if (pick.kind !== "picked") return;
      const { openPickedFolder } =
        await import("./components/WorkspaceOverlays");
      await openPickedFolder(pick.handle, {
        backend,
        requestSwitch: switching.requestSwitch,
        askIdentity: setIdentity,
      });
    });
  }, [backend, switching, onConnect]);
  const disconnectFromSettings = useCallback(() => {
    if (backend)
      void switching.requestSwitch({ disconnect: true }, "the workspace list");
    else void onDisconnect();
  }, [backend, switching, onDisconnect]);

  const [accessAlert, setAccessAlert] = useState<string | null>(null);
  const regain = useCallback(async () => {
    if (!backend) return;
    setAccessAlert(null);
    const granted = await backend.regainAccess();
    if (!granted) {
      setAccessAlert("Folder access was not granted. Nothing was changed.");
      return;
    }
    for (const n of unsavedNotes()) if (n.failed) retrySave(n.id);
  }, [backend, unsavedNotes, retrySave]);

  useEffect(() => {
    if (notesLoaded) onLoaded?.();
  }, [notesLoaded, onLoaded]);

  /* Counted on every open, which is cheap; the notice itself loads only when
     there is something to show (D7, D13). */
  const [draftsDb, setDraftsDb] = useState<WorkspaceDb | null>(null);
  const openWorkspaceDb = backend?.workspaceDb;
  const workspaceId = scope?.workspaceId;
  useEffect(() => {
    if (!openWorkspaceDb || workspaceId === undefined) return;
    let cancelled = false;
    void openWorkspaceDb().then(async (db) => {
      if (!db) return;
      const count = await db.countDrafts(workspaceId).catch(() => 0);
      if (!cancelled && count > 0) setDraftsDb(db);
    });
    return () => {
      cancelled = true;
    };
  }, [openWorkspaceDb, workspaceId]);
  const clearDrafts = useCallback(() => setDraftsDb(null), []);

  const provenance = useProvenance(provenanceStore, notes, notesLoaded);
  const provenanceView = useProvenanceView(provenance.doc, notes);
  const [importOpen, setImportOpen] = useState(false);
  const importWritable =
    readOnlyReasonId === null &&
    (storeKind === "folder"
      ? folderState !== "needs-reconnect" && folderState !== "denied"
      : storageAvailable);
  const importDisabledReason =
    provenance.status === "error"
      ? COPY.importProvenanceError
      : !importWritable
        ? COPY.importNotWritable
        : provenance.status === "loading"
          ? "the import record is still loading."
          : null;
  const closeImport = useCallback(() => {
    setImportOpen(false);
    // Back to the control that opened it, as the other dialogs do.
    document.querySelector<HTMLElement>(".new-note__disclosure")?.focus();
  }, []);

  const {
    open: askOpen,
    width: askWidth,
    openPane,
    closePane,
    setWidth: setAskWidth,
  } = useAskPane();

  const {
    conversations,
    activeId: activeConversationId,
    messages,
    startDraft,
    select: selectConversation,
    append,
    remove: removeConversation,
    isFirstAssistantMessage,
    skippedCount: skippedChatCount,
  } = useConversations(conversationStore);

  const {
    books,
    loaded: booksLoaded,
    createBook,
    addChapter,
    removeChapter,
    setChapterNumbered,
    setStoryStart,
    setStories,
    reorderChapters,
    deleteBook,
    renameBook,
    bookByNoteId,
    removeNoteFromAllBooks,
  } = useBooks(bookStore);

  /* Per-device UI state, so it lives in localStorage and never enters the
     notes folder. A reading position is not something anyone would want
     syncing between machines or showing up as a file in their archive. */
  const {
    positionFor: readingPositionFor,
    remember: rememberReadingPosition,
    forget: forgetReadingPosition,
  } = useReadingPosition(scope?.workspaceId);

  /* Reduced to a name per note, because that is all a rail row shows. */
  const bookNameByNoteId = useMemo(() => {
    const byNote = new Map<string, string>();
    for (const [noteId, book] of bookByNoteId) {
      byNote.set(noteId, book.title.trim() || COPY.untitledBook);
    }
    return byNote;
  }, [bookByNoteId]);

  /* Posts are the notes no collection holds, in the order the rail lists them,
     so the feed and the rail always agree on what comes next. */
  const posts = useMemo(
    () =>
      groupByYear(notes.filter((n) => !bookByNoteId.has(n.id))).flatMap(
        (group) => group.notes,
      ),
    [notes, bookByNoteId],
  );

  /* The rail's search is shown in the reading pane as well, so its text lives
     here. Null means not searching. */
  const [searchQuery, setSearchQuery] = useState<string | null>(null);
  const searchActiveRef = useRef(false);
  const returnToRef = useRef("/");
  const searchResults = useMemo(
    () => (searchQuery === null ? [] : searchNotes(notes, searchQuery)),
    [notes, searchQuery],
  );
  /* A collection or the shelf, reached by a link in a result, takes the pane
     over from the results; so does the editor. */
  const showSearchFeed =
    searchQuery !== null &&
    !editing &&
    selectedBookId === null &&
    pathname !== "/books" &&
    pathname !== "/explore";

  /* The post being written as new. Nothing is on disk for it until the first
     keystroke, and if it is still empty when the reader leaves it, it goes.
     `prev` is where the reader was, which is where an empty draft returns to.
     `seen` waits for the route to show the editor, so that the moment between
     starting a draft and arriving at it is not taken for leaving it. */
  const [draftId, setDraftId] = useState<string | null>(null);
  const draftRef = useRef<{
    id: string;
    prev: string | null;
    seen: boolean;
  } | null>(null);
  const [newPostCount, setNewPostCount] = useState(0);

  /* Set the moment writing is asked for, before the route has caught up: the
     feed still on screen can report a post in view in that gap, and following
     it would rewrite the address out of the editor. */
  const openingEditorRef = useRef(false);
  useEffect(() => {
    openingEditorRef.current = editing;
  }, [editing]);

  useEffect(() => {
    const draft = draftRef.current;
    if (!draft) return;
    if (editing && selectedNoteId === draft.id) {
      draft.seen = true;
      return;
    }
    if (!draft.seen) return;
    draftRef.current = null;
    setDraftId(null);
    /* Only an empty one goes. One with text was saved, kept as a draft, or is
       still listed among the unsaved, so nothing typed is thrown away. */
    const note = newDocuments.find((n) => n.id === draft.id);
    if (note && isEmptyNote(note)) discardNote(note.id);
  }, [editing, selectedNoteId, newDocuments, discardNote]);

  /* Where the editor sends the reader: the feed at this note, or an empty
     draft's neighbour, since there is no note to land on. The collection, when
     this note is a chapter, is reported separately because it takes more than
     a path to open. */
  const doneTarget = useCallback(
    (id: string): { path: string; bookId: string | null } => {
      const draft = draftRef.current?.id === id ? draftRef.current : null;
      const fresh = newDocuments.some((n) => n.id === id);
      const note = notes.find((n) => n.id === id);
      if (fresh || (draft && note && isEmptyNote(note))) {
        const prev = draft?.prev ?? null;
        const back =
          prev !== null && posts.some((p) => p.id === prev)
            ? prev
            : posts.find((p) => p.id !== id)?.id;
        return { path: back ? notePath(back) : "/", bookId: null };
      }
      return { path: notePath(id), bookId: bookByNoteId.get(id)?.id ?? null };
    },
    [notes, newDocuments, posts, bookByNoteId],
  );

  const editorNote =
    editing && selectedNoteId !== null
      ? (editableNotes.find((n) => n.id === selectedNoteId) ?? null)
      : null;
  const editorApi = useMemo(
    () => ({
      saveNow,
      saveNew,
      patchMeta,
      renameNote,
      reloadFromDisk,
      remountKeyFor,
      changedOnDisk,
      markDraftKept: (id: string) => {
        keptDraftsRef.current.add(id);
        markDraftKept(id);
      },
      setComposing,
      needsSaving,
      flushNote,
      discardNote,
      saveStatusFor,
      unsavedNotes,
    }),
    [
      saveNow,
      saveNew,
      patchMeta,
      renameNote,
      reloadFromDisk,
      remountKeyFor,
      changedOnDisk,
      markDraftKept,
      setComposing,
      needsSaving,
      flushNote,
      discardNote,
      saveStatusFor,
      unsavedNotes,
    ],
  );
  const readDisk = useCallback(
    async (note: Note): Promise<string | null> => {
      if (!store.readDocument) return note.source?.text ?? null;
      try {
        return (await store.readDocument(note)).source?.text ?? null;
      } catch {
        return null;
      }
    },
    [store],
  );
  /* A first save can give the document a new id; a leave that waited on that
     save goes on with the id the document has now. */
  const savedAsRef = useRef<Map<string, string>>(new Map());
  const handleSavedNew = useCallback(
    (fromId: string, toId: string) => {
      savedAsRef.current.set(fromId, toId);
      if (draftRef.current?.id === fromId) {
        draftRef.current = null;
        setDraftId(null);
      }
      if (fromId !== toId) navigate(noteEditPath(toId), { replace: true });
    },
    [navigate],
  );
  const editor = useEditorSession({
    api: editorApi,
    note: editorNote,
    isNew:
      editorNote !== null && newDocuments.some((n) => n.id === editorNote.id),
    notes,
    storeKind,
    readOnly: readOnlyReasonId !== null,
    readDisk,
    workspaceDb: backend?.workspaceDb,
    workspaceId: scope?.workspaceId ?? BROWSER_ONLY_WORKSPACE_ID,
    workspaceName: workspaceLabel ?? BROWSER_ONLY_LABEL,
    onSavedNew: handleSavedNew,
  });
  const guardLeave = editor.guardLeave;

  /* Back and Forward have already moved when the app hears of them. Away
     from text that has nowhere else to be, the editor comes back and asks
     (D15.3); a named document's queued autosave just finishes. */
  const navigationType = useNavigationType();
  const lastEditorRef = useRef<{ url: string; id: string } | null>(null);
  const [popLeave, setPopLeave] = useState<{ id: string; to: string } | null>(
    null,
  );
  useEffect(() => {
    const prev = lastEditorRef.current;
    lastEditorRef.current =
      editing && selectedNoteId !== null
        ? { url: `${pathname}${search}`, id: selectedNoteId }
        : null;
    if (navigationType !== "POP" || !prev) return;
    if (editing && selectedNoteId === prev.id) return;
    const stranded = newDocuments.some((n) => n.id === prev.id)
      ? needsSaving(prev.id)
      : changedOnDisk(prev.id) ||
        unsavedNotes().some((n) => n.id === prev.id && n.failed);
    if (!stranded) return;
    setPopLeave({ id: prev.id, to: `${pathname}${search}` });
    navigate(prev.url);
    // Only the location matters here; the rest is read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, search]);
  useEffect(() => {
    if (!popLeave || !editing || selectedNoteId !== popLeave.id) return;
    const to = popLeave.to;
    setPopLeave(null);
    guardLeave(() => navigate(to, { replace: true }));
  }, [popLeave, editing, selectedNoteId, guardLeave, navigate]);
  useEffect(() => {
    committedRef.current = (id) => {
      if (!keptDraftsRef.current.delete(id)) return;
      void backend
        ?.workspaceDb()
        .then((db) =>
          db?.removeDraft(scope?.workspaceId ?? BROWSER_ONLY_WORKSPACE_ID, id),
        )
        .catch(() => undefined);
    };
  }, [backend, scope?.workspaceId]);

  /* Closing search puts the pane back on whatever was open when it began. The
     address is remembered at that moment, since the feed rewrites it as the
     reader moves through results. */
  const handleSearchChange = useCallback(
    function change(value: string | null) {
      if (value === null) {
        searchActiveRef.current = false;
        setSearchQuery(null);
        // Only the feed was carrying the route. Anywhere else, the reader has
        // already gone somewhere on purpose and stays there.
        if (pathname.startsWith("/note/")) {
          navigate(returnToRef.current, { replace: true });
        }
        return;
      }
      // Searching while writing saves and closes the editor first, so the
      // results take the pane and closing search returns to the same post.
      if (editing && selectedNoteId !== null && editor.unsafeToLeave()) {
        guardLeave(() => change(value));
        return;
      }
      const leaving =
        editing && selectedNoteId !== null ? doneTarget(selectedNoteId) : null;
      if (leaving && selectedNoteId !== null) {
        void flushPending();
        navigate(leaving.path, { replace: true });
      }
      if (!searchActiveRef.current) {
        searchActiveRef.current = true;
        returnToRef.current = leaving
          ? leaving.bookId
            ? bookPath(leaving.bookId)
            : leaving.path
          : `${pathname}${search}`;
      }
      setSearchQuery(value);
    },
    [
      navigate,
      pathname,
      search,
      editing,
      selectedNoteId,
      doneTarget,
      flushPending,
      editor,
      guardLeave,
    ],
  );

  /* Each ask to go to a post carries a number, so asking for the same post
     twice still scrolls twice. */
  const [scrollRequest, setScrollRequest] = useState<ScrollRequest | null>(
    null,
  );
  const scrollRequestCount = useRef(0);

  const [pendingScrollOffset, setPendingScrollOffset] = useState<number | null>(
    null,
  );
  const [pendingFocus, setPendingFocus] = useState<PendingFocus>(null);
  const seenConflictIdsRef = useRef<Set<string>>(new Set());

  /* Built when a question is asked, not when the notes change.
     
     The retrieval index has exactly one reader, the route() call in
     handleSubmit. Holding it in a useMemo keyed on notes meant it was rebuilt
     every time that array got a new identity, and useNotes mints a new array
     on every edit, which the editor fires per keystroke. On the library this
     was built for that is a full pass over 570 notes between one character and
     the next: measured at 80ms, about five dropped frames, for a value nobody
     reads until the reader asks something.

     Cached against the array it was built from rather than a counter or a
     hash. Identity is exactly the right test here: useNotes replaces the array
     on any change and keeps it otherwise, so this rebuilds when the corpus
     moves and holds across repeated questions. */
  const indexCache = useRef<{
    scope: string | null;
    source: Note[];
    authorship: typeof provenance.authorship;
    index: TfIdfIndex;
  } | null>(null);
  const scopeId = scope ? scopeKey(scope) : null;
  const getIndex = useCallback((): TfIdfIndex => {
    /* Also keyed by workspace and generation, so an index built over one
       workspace's notes cannot answer for another's even if the two arrays
       were ever the same object. */
    /* And by the authorship map, which is stable while provenance is: an
       authorship change bumps a note's metaRevision, and chunks carry it. */
    if (
      indexCache.current?.source !== notes ||
      indexCache.current.scope !== scopeId ||
      indexCache.current.authorship !== provenance.authorship
    ) {
      indexCache.current = {
        scope: scopeId,
        source: notes,
        authorship: provenance.authorship,
        index: createIndex(notes, provenance.authorship),
      };
    }
    return indexCache.current.index;
  }, [notes, scopeId, provenance.authorship]);

  /* The tab title is the browser's own record of where you are. Back-button
     menus and a wall of tabs are unreadable when every one says "Glassbox", so
     it names the open note and falls back to the bare app name otherwise.

     Conversations no longer appear here. A question is asked beside whatever
     you are reading rather than instead of it, so the note is still the honest
     answer to "where am I", and a title that flipped to the question would
     misreport the tab the moment the pane opened. */
  useEffect(() => {
    let title = "Glassbox";
    if (selectedNoteId !== null) {
      const note = notes.find((n) => n.id === selectedNoteId);
      if (note) title = `${note.title || "Untitled"} · Glassbox`;
    }
    document.title = title;
  }, [selectedNoteId, notes]);

  /* Always starts in Posts with search closed. The draft is only on screen
     until the first keystroke, so New then Done leaves nothing behind. */
  const handleCreateNote = useCallback(
    (format: NoteFormat = "prose") => {
      if (readOnlyReasonId !== null) return;
      guardLeave(() => {
        void flushPending();
        let prev = selectedNoteId;
        const earlier = draftRef.current;
        if (earlier) {
          if (selectedNoteId === earlier.id) prev = earlier.prev;
          const note = newDocuments.find((n) => n.id === earlier.id);
          if (note && isEmptyNote(note)) discardNote(note.id);
        }
        const note = createDraft(format);
        draftRef.current = { id: note.id, prev, seen: false };
        setDraftId(note.id);
        if (searchActiveRef.current) {
          searchActiveRef.current = false;
          setSearchQuery(null);
        }
        setNewPostCount((count) => count + 1);
        setPendingScrollOffset(null);
        openingEditorRef.current = true;
        navigate(noteEditPath(note.id));
      });
    },
    [
      flushPending,
      selectedNoteId,
      newDocuments,
      discardNote,
      createDraft,
      navigate,
      readOnlyReasonId,
      guardLeave,
    ],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (isComposingKey(e) || editorComposing()) return;
      if (mod && e.key.toLowerCase() === "n") {
        e.preventDefault();
        handleCreateNote();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleCreateNote]);

  const handleSelectNote = useCallback(
    (id: string) =>
      guardLeave(() => {
        if (editing) void flushPending();
        setPendingScrollOffset(null);
        scrollRequestCount.current += 1;
        setScrollRequest({ id, n: scrollRequestCount.current });
        // Choosing the post already open leaves the history alone, unless it
        // is open for writing, which choosing it from the rail closes.
        if (selectedNoteId === id && !editing) return;
        navigate(notePath(id));
      }),
    [selectedNoteId, editing, flushPending, navigate, guardLeave],
  );

  /* The reader moved through the feed. Replace, not push: scrolling is not a
     series of places to go back to. */
  const handleFeedCurrentChange = useCallback(
    (id: string) => {
      if (openingEditorRef.current) return;
      navigate(notePath(id), { replace: true });
    },
    [navigate],
  );

  const handleEditNote = useCallback(
    (id: string) =>
      guardLeave(() => {
        setPendingScrollOffset(null);
        openingEditorRef.current = true;
        navigate(noteEditPath(id));
      }),
    [navigate, guardLeave],
  );

  const handleOpenExploreNote = useCallback(
    (id: string, offset: number, state: ExploreReturnState) => {
      setPendingScrollOffset(offset);
      navigate(noteEditPath(id), { state });
    },
    [navigate],
  );

  const handleExplore = useCallback(
    (exploreScope: ExploreScope) =>
      guardLeave(() => {
        navigate(explorePath(exploreScope), {
          state: { from: `${pathname}${search}` },
        });
      }),
    [navigate, pathname, search, guardLeave],
  );

  const handleJumpToNote = useCallback(
    (noteId: string) => {
      if (!notes.some((n) => n.id === noteId)) return;
      // A jump always scrolls to the top of the target, even when that target
      // is the note already open, so the scroll request is set unconditionally
      // and only the navigation is skipped to avoid a duplicate history entry.
      if (selectedNoteId === noteId && editing) {
        setPendingScrollOffset(0);
        return;
      }
      guardLeave(() => {
        setPendingScrollOffset(0);
        navigate(noteEditPath(noteId));
      });
    },
    [notes, selectedNoteId, editing, navigate, guardLeave],
  );

  /* Reached from any row in the rail, so it works on a note the reader is not
     looking at. It deliberately does not navigate: reshaping a poem three
     rows down should not drag the reader away from what they are reading. */
  const handleToggleNoteFormat = useCallback(
    (id: string) => {
      const note = notes.find((n) => n.id === id);
      // A Markdown document's format is not written (notes-04 D7).
      if (!note || note.source?.metadataLocked) return;
      setNoteFormat(
        id,
        (note.format ?? "prose") === "verse" ? "prose" : "verse",
      );
    },
    [notes, setNoteFormat],
  );

  /* The note whose "Add to collection" was chosen. Held as an id rather than the
     note itself so a rename or edit while the modal is open cannot show a
     stale title. */
  const [addToBookNoteId, setAddToBookNoteId] = useState<string | null>(null);

  const handleRequestAddToBook = useCallback((id: string) => {
    setAddToBookNoteId(id);
  }, []);

  /* Null when the id names a note that no longer exists, which closes the
     modal through `open`. */
  const addToBookNote = useMemo(
    () =>
      addToBookNoteId === null
        ? null
        : (notes.find((n) => n.id === addToBookNoteId) ?? null),
    [addToBookNoteId, notes],
  );

  /* Once a post joins a collection it leaves Posts, so if it was the open one
     the selection moves to the post below it in the rail, else the one above,
     else to nothing. Only the open post moves the URL, as with a delete. */
  const moveSelectionOffPost = useCallback(
    (noteId: string) => {
      if (noteId !== selectedNoteId) return;
      const idx = posts.findIndex((n) => n.id === noteId);
      const neighbour =
        idx >= 0 ? (posts[idx + 1] ?? posts[idx - 1] ?? null) : null;
      navigate(neighbour ? notePath(neighbour.id) : "/", { replace: true });
    },
    [navigate, posts, selectedNoteId],
  );

  const handleAddToBook = useCallback(
    (bookId: string) => {
      if (addToBookNoteId === null) return;
      // The title goes along so the book can tell a prologue from a chapter
      // and suggest whether it takes a number.
      void addChapter(bookId, addToBookNoteId, addToBookNote?.title ?? "");
      moveSelectionOffPost(addToBookNoteId);
      setAddToBookNoteId(null);
    },
    [addChapter, addToBookNote, addToBookNoteId, moveSelectionOffPost],
  );

  /* Creating the book and adding the note are one action to the user, so a
     failure to add must not leave a named but empty book behind as though it
     had worked. Awaiting the create is what makes the new id available to add
     into. */
  const handleCreateBookWithNote = useCallback(
    (title: string) => {
      const noteId = addToBookNoteId;
      if (noteId === null) return;
      const noteTitle = addToBookNote?.title ?? "";
      moveSelectionOffPost(noteId);
      setAddToBookNoteId(null);
      void (async () => {
        const book = await createBook(title);
        await addChapter(book.id, noteId, noteTitle);
      })();
    },
    [
      addChapter,
      addToBookNote,
      createBook,
      addToBookNoteId,
      moveSelectionOffPost,
    ],
  );

  const handleSelectBook = useCallback(
    (id: string) =>
      guardLeave(() => {
        void flushPending();
        navigate(bookPath(id));
      }),
    [flushPending, navigate, guardLeave],
  );

  /* Held in state rather than passed through the URL. The pick is a one-shot
     instruction, and a URL is a place: putting it in the address would make
     reloading or sharing the link repeat a glance that was only meant once. */
  const [openAt, setOpenAt] = useState<{
    bookId: string;
    chapterId: string;
  } | null>(null);

  const handleOpenedAtChapter = useCallback(() => setOpenAt(null), []);

  /* A collection's page, at one of its chapters. Edits still waiting on their
     autosave are written first, so the page reads what was just typed. The
     rail follows the route to the Collections tab on its own. */
  const openCollection = useCallback(
    (bookId: string, noteId: string, replace = false) => {
      void flushPending();
      setOpenAt({ bookId, chapterId: noteId });
      navigate(bookPath(bookId), { replace });
    },
    [flushPending, navigate],
  );
  const handleOpenCollection = useCallback(
    (bookId: string, noteId: string, replace = false) =>
      guardLeave(() => openCollection(bookId, noteId, replace)),
    [openCollection, guardLeave],
  );

  /* Done or Escape in the editor, and anything else that ends the writing.
     What is typed is saved first. A chapter goes back to its collection's page,
     at that chapter; so does any other post, unless a search is open, whose
     results are the place it was reached from. Only Done and Escape put focus
     on the feed, since the other ways out have somewhere of their own to be. */
  const closeEditor = useCallback(
    (openId: string, focusFeed: boolean, toCollection = true) =>
      guardLeave(() => {
        void flushPending();
        const id = savedAsRef.current.get(openId) ?? openId;
        const target = doneTarget(id);
        if (target.bookId && toCollection && searchQuery === null) {
          openCollection(target.bookId, id, true);
          return;
        }
        navigate(target.path, { replace: true });
        if (focusFeed) setPendingFocus("feed");
      }),
    [
      doneTarget,
      flushPending,
      openCollection,
      navigate,
      searchQuery,
      guardLeave,
    ],
  );

  const handleCloseEditor = useCallback(
    (id: string) => closeEditor(id, true),
    [closeEditor],
  );

  /* The rail was used for something else while writing. Going to Posts from a
     chapter leaves the collection behind rather than opening its page, which
     would pull the rail back to Collections. */
  const handleLeaveWriting = useCallback(
    (tab: "posts" | "collections" | null) => {
      if (!editing || selectedNoteId === null) return;
      closeEditor(selectedNoteId, false, tab !== "posts");
    },
    [editing, selectedNoteId, closeEditor],
  );

  /* Lands the reader in the book it just made, which is where naming it and
     adding chapters happens. An untitled book is valid: BookStage can rename
     it, and asking for a name before there is anything to name would put a
     dialog in front of a one-click action. */
  const handleCreateBook = useCallback(() => {
    void createBook(COPY.untitledBook).then((book) => {
      navigate(bookPath(book.id));
    });
  }, [createBook, navigate]);

  /* The rail's inline name field. Creates the empty collection and opens it. */
  const handleCreateCollection = useCallback(
    (title: string) => {
      void createBook(title).then((book) => {
        navigate(bookPath(book.id));
      });
    },
    [createBook, navigate],
  );

  /* Leaving the book's own URL behind matters here. Once the record is gone
     the address points at nothing, so staying put would leave a dead route in
     history for the back button to land on. Only the open book moves the URL;
     deleting some other book from the rail leaves the address bar alone. */
  const handleDeleteBook = useCallback(
    (id: string) => {
      void deleteBook(id);
      // The record would otherwise outlive the book and be handed to a new
      // book that happened to reuse the id.
      forgetReadingPosition(id);
      if (selectedBookId === id) navigate("/", { replace: true });
    },
    [deleteBook, forgetReadingPosition, navigate, selectedBookId],
  );

  const { recordDeletion } = provenance;
  const handleDeleteNote = useCallback(
    (id: string) => {
      const idx = posts.findIndex((n) => n.id === id);
      const neighbour =
        idx >= 0 ? (posts[idx + 1] ?? posts[idx - 1] ?? null) : null;
      const note = notes.find((n) => n.id === id);
      /* The tombstone is written before the file is removed, so an answer
         quoting this note can never outlive it unnoticed (AI 03, D4). */
      deleteNote(
        id,
        note ? { beforeRemove: () => recordDeletion(note) } : undefined,
      );
      /* A book holding a deleted note would render a missing chapter forever.
         The book view tolerates that for a file deleted outside the app, but
         a deletion we performed ourselves should not leave the wreckage. */
      void removeNoteFromAllBooks(id);
      // Only the note actually on screen moves the URL. Deleting some other
      // note from the rail leaves the address bar alone, because the URL is the
      // truth about what is open and nothing open changed. The old code always
      // moved selection; staying put is the behaviour the route now demands.
      // The replace, not a push, is deliberate: the deleted note's URL is dead
      // and must not sit in history waiting for the back button to resurrect a
      // blank stage.
      if (id === selectedNoteId) {
        navigate(neighbour ? notePath(neighbour.id) : "/", { replace: true });
      }
      setPendingFocus("note-list");
    },
    [
      deleteNote,
      removeNoteFromAllBooks,
      navigate,
      posts,
      selectedNoteId,
      notes,
      recordDeletion,
    ],
  );

  /* removeConversation already moves the selection to a neighbour, and the
     pane reads that selection directly. Deleting the open question used to
     have to rewrite the URL as well; with conversations out of the address bar
     there is no second copy of the truth to keep in step. */
  const handleDeleteConversation = useCallback(
    (id: string) => {
      removeConversation(id);
    },
    [removeConversation],
  );

  useEffect(() => {
    if (pendingFocus === null) return;
    // Waits for the editor to give way, so the feed it returns to is there to
    // take focus.
    if (pendingFocus === "feed" && editing) return;
    const raf = requestAnimationFrame(() => {
      if (pendingFocus === "feed") {
        document
          .querySelector<HTMLElement>(".note-feed")
          ?.focus({ preventScroll: true });
      }
      if (pendingFocus === "note-list") {
        const selected =
          selectedNoteId !== null
            ? document.querySelector<HTMLElement>(
                `[data-note-id="${selectedNoteId}"]`,
              )
            : null;
        const target =
          selected ?? document.querySelector<HTMLElement>(".notes-rail__new");
        target?.focus();
      }
      setPendingFocus(null);
    });
    return () => cancelAnimationFrame(raf);
  }, [pendingFocus, selectedNoteId, editing]);

  const appendAnswer = useCallback(
    (text: string, answer: Answer) => {
      /* A draft mints a new conversation, anything else extends the open one.
         This used to need two refs to survive the gap between append setting
         the active id and a replace-navigate landing on an async hashchange.
         The pane does not navigate, so activeConversationId is simply true at
         the moment it is read and the explicit null is enough. */
      const wasDraft = activeConversationId === null;
      append(text, answer, wasDraft ? null : undefined);
    },
    [activeConversationId, append],
  );

  /* A question asked before the import record has loaded waits for it.
     Answered now, its chunks would carry every note's revision without its
     authorship, and later read as "changed" forever. The record is one small
     file, so the wait is normally shorter than a frame; nothing is disabled
     or shown for it. Held with the workspace it was asked in, and dropped if
     that is no longer the open one. */
  const queuedAsk = useRef<{
    scope: string | null;
    text: string;
    askScope?: RequestScope;
  } | null>(null);

  const handleSubmit = useCallback(
    (text: string, askScope?: RequestScope) => {
      /* An answer is computed for the workspace the question was asked in.
         If another has been opened since, it is dropped, not shown. */
      if (scope && guard && !guard.isCurrent(scope)) return;
      if (provenance.status === "loading") {
        queuedAsk.current = { scope: scopeId, text, askScope };
        return;
      }
      /* The clock is captured once here, so every date bound in one request
         agrees, and the zone is the reader's own. */
      const answer: Answer = route(
        text,
        notes,
        getIndex(),
        systemClock(),
        askScope,
        provenance.authorship,
        provenanceView.recordFor,
      );
      appendAnswer(text, answer);
    },
    [
      appendAnswer,
      getIndex,
      notes,
      scope,
      scopeId,
      guard,
      provenance.authorship,
      provenance.status,
      provenanceView.recordFor,
    ],
  );

  useEffect(() => {
    const queued = queuedAsk.current;
    if (!queued || provenance.status === "loading") return;
    queuedAsk.current = null;
    if (queued.scope === scopeId) handleSubmit(queued.text, queued.askScope);
  }, [provenance.status, scopeId, handleSubmit]);

  /* The Help control never goes through text parsing, so it works whatever
     the input says and nothing typed can trigger it by accident. */
  const handleHelp = useCallback(() => {
    if (scope && guard && !guard.isCurrent(scope)) return;
    const answer = execute(
      commandRequest("help", COPY.helpAction),
      notes,
      getIndex(),
    );
    appendAnswer(COPY.helpAction, answer);
  }, [appendAnswer, getIndex, notes, scope, guard]);

  const handleExamplePrompt = useCallback(
    (text: string, askScope: RequestScope) => {
      handleSubmit(text, askScope);
    },
    [handleSubmit],
  );

  const chatPanel = (
    <ChatPanel
      messages={messages}
      notes={notes}
      onSubmit={handleSubmit}
      onHelp={handleHelp}
      onJumpToNote={handleJumpToNote}
      onExamplePrompt={handleExamplePrompt}
      onExplore={handleExplore}
      isFirstAssistantMessage={isFirstAssistantMessage}
    />
  );

  return (
    <ProvenanceContext.Provider value={provenanceView}>
      <DocumentLinksContext.Provider value={resolveDocument}>
        <div className="app">
          <a className="skip-link" href="#stage">
            Skip to main workspace
          </a>

          {status === "loading" && (
            <div className="app__loading" role="status" aria-live="polite">
              Loading your notes…
            </div>
          )}

          {status === "error" && (
            <div className="app__error" role="alert">
              <p>Could not load your notes.</p>
              {error && <p className="app__error-detail">{error}</p>}
              {/* The rail, and the settings that disconnect a folder, are not
              drawn in this state. Without a way out here, a folder that fails
              to load would fail the same way on every launch. */}
              {folderState === "connected" && (
                <>
                  <p>
                    Nothing in the folder was changed. Disconnect it to choose
                    another folder or the Browser-only workspace.
                  </p>
                  <button
                    type="button"
                    className="app__error-action"
                    onClick={() => void onDisconnect()}
                  >
                    Disconnect this folder
                  </button>
                </>
              )}
            </div>
          )}

          {status === "ready" && (
            <>
              <NotesRail
                notes={notes}
                selectedNoteId={selectedNoteId}
                folderState={folderState}
                folderName={folderName}
                connectError={connectError}
                onSelect={handleSelectNote}
                onSearchChange={handleSearchChange}
                onCreate={handleCreateNote}
                onImport={
                  provenance.status === "none"
                    ? undefined
                    : () => setImportOpen(true)
                }
                importDisabledReason={importDisabledReason}
                onLeaveWriting={handleLeaveWriting}
                newPostCount={newPostCount}
                books={books}
                selectedBookId={selectedBookId}
                bookNameByNoteId={bookNameByNoteId}
                onSelectBook={handleSelectBook}
                onDeleteBook={handleDeleteBook}
                onCreateBook={handleCreateCollection}
                onAddNoteToBook={handleRequestAddToBook}
                onDeleteNote={handleDeleteNote}
                onToggleNoteFormat={handleToggleNoteFormat}
                onConnectFolder={connectFromSettings}
                onReconnectFolder={onReconnect}
                onDisconnectFolder={disconnectFromSettings}
                theme={theme}
                onToggleTheme={toggleTheme}
                loadReport={loadReport}
                workspaceName={backend ? workspaceLabel : null}
                workspaceTagline={backend?.workspaceTagline ?? null}
                identity={
                  backend
                    ? {
                        kind:
                          storeKind === "folder" ? "folder" : "browser-only",
                        target: backend.identityTarget(),
                        pending: backend.pendingSwitch
                          ? displayName(backend.pendingSwitch.name)
                          : null,
                        access,
                        readOnlyReason: READ_ONLY_REASON,
                        workspaceName: workspaceLabel ?? BROWSER_ONLY_LABEL,
                        onSaved: backend.applyIdentity,
                        onAccessLost: backend.reportAccessLost,
                        onReconnect: () => void regain(),
                      }
                    : undefined
                }
                workspaceButton={
                  backend ? (
                    <WorkspaceButton
                      name={workspaceLabel}
                      expanded={panelOpen}
                      onOpen={() => setPanelOpen(true)}
                    />
                  ) : null
                }
                readOnly={
                  readOnlyReasonId === null
                    ? null
                    : {
                        id: readOnlyReasonId,
                        text: READ_ONLY_REASON,
                        onReconnect: () => void regain(),
                      }
                }
              />

              {/* Resolved from the id every render rather than captured when the
              menu was clicked, so an edit to the title while the modal is open
              shows the note's real name. A note deleted underneath it resolves
              to null and the modal closes rather than naming something gone. */}
              <AddToBookModal
                open={addToBookNote !== null}
                noteTitle={addToBookNote?.title.trim() || COPY.untitled}
                books={books}
                currentBookId={
                  addToBookNote
                    ? (bookByNoteId.get(addToBookNote.id)?.id ?? null)
                    : null
                }
                onClose={() => setAddToBookNoteId(null)}
                onAddToBook={handleAddToBook}
                onCreateBook={handleCreateBookWithNote}
              />

              <main
                id="stage"
                className="stage"
                aria-label="Main workspace"
                tabIndex={-1}
              >
                <h1 className="sr-only">Glassbox: ask your notes</h1>

                {!storageAvailable && (
                  <div className="stage__banner" role="status">
                    {COPY.storageUnavailable}
                  </div>
                )}

                {/* Buffers and failed saves stay where they are; nothing falls
                back to browser storage (D4, AC8). */}
                {access === "lost" && (
                  <div
                    className="stage__banner stage__banner--warn"
                    role="alert"
                  >
                    <span>{ACCESS_LOST_TEXT}</span>
                    <button
                      type="button"
                      className="stage__banner-dismiss"
                      onClick={() => void regain()}
                    >
                      Reconnect folder
                    </button>
                  </div>
                )}
                {accessAlert && (
                  <div
                    className="stage__banner stage__banner--warn"
                    role="alert"
                  >
                    {accessAlert}
                  </div>
                )}

                {draftsDb && scope && (
                  <Suspense fallback={null}>
                    <RecoveryDrafts
                      workspaceId={scope.workspaceId}
                      workspaceName={workspaceLabel ?? undefined}
                      db={draftsDb}
                      notes={notes}
                      readOnlyReasonId={readOnlyReasonId}
                      updateNote={updateNote}
                      createNote={createNote}
                      saveStatusFor={saveStatusFor}
                      onEmpty={clearDrafts}
                    />
                  </Suspense>
                )}

                {/* AC 60. Skipping unreadable chats without saying so leaves the
                rail looking like a complete list that is quietly short. This
                is status rather than alert: nothing the user just did caused
                it, and it is already true by the time they see the app. */}
                {skippedChatCount > 0 && (
                  <div
                    className="stage__banner stage__banner--warn"
                    role="status"
                  >
                    <span>
                      {skippedChatCount === 1
                        ? "1 chat could not be loaded. Your notes are unaffected."
                        : `${skippedChatCount} chats could not be loaded. Your notes are unaffected.`}
                    </span>
                  </div>
                )}

                {externalConflicts.map((c) => {
                  // The open editor says this itself, with what to do (D12).
                  if (editorNote?.id === c.id && changedOnDisk(c.id))
                    return null;
                  const isNew = !seenConflictIdsRef.current.has(c.id);
                  if (isNew) seenConflictIdsRef.current.add(c.id);
                  return (
                    <div
                      key={c.id}
                      className="stage__banner stage__banner--warn"
                      role={isNew ? "alert" : "status"}
                    >
                      <span>
                        &ldquo;{c.title}&rdquo; changed on disk while you were
                        editing it. Your unsaved edits are kept.
                      </span>
                      <button
                        type="button"
                        className="stage__banner-dismiss"
                        onClick={() => dismissConflict(c.id)}
                        aria-label={`Dismiss warning for ${c.title}`}
                      >
                        Dismiss
                      </button>
                    </div>
                  );
                })}

                {exploreReturn && (
                  <Suspense fallback={null}>
                    <ExploreReturn state={exploreReturn} />
                  </Suspense>
                )}
                <div className="stage__panels">
                  {showSearchFeed ? (
                    <NoteFeed
                      list={searchResults}
                      query={searchQuery}
                      currentId={selectedNoteId}
                      scrollRequest={scrollRequest}
                      bookByNoteId={bookByNoteId}
                      readAsset={readAsset}
                      onCurrentChange={handleFeedCurrentChange}
                      onOpenCollection={handleOpenCollection}
                    />
                  ) : (
                    <Routes>
                      <Route
                        path="/"
                        element={
                          <HomeRoute
                            posts={posts}
                            readAsset={readAsset}
                            workspaceId={scope?.workspaceId}
                          />
                        }
                      />
                      {/* Conversations used to be places you could link to. They are
                    not any more: Ask opens beside whatever you are reading
                    rather than replacing it, and a pane is not a location.
                    Old links still resolve rather than dying, they just land
                    home, and the stored chats themselves are untouched. */}
                      <Route
                        path="/chat/:id"
                        element={<Navigate to="/" replace />}
                      />
                      <Route
                        path="/note/:id"
                        element={
                          <NoteRoute
                            notes={editableNotes}
                            posts={posts}
                            scrollToOffset={pendingScrollOffset}
                            onUpdateNote={updateNote}
                            onScrollHandled={() => setPendingScrollOffset(null)}
                            onSelectNote={handleSelectNote}
                            onEditNote={handleEditNote}
                            onCloseEditor={handleCloseEditor}
                            draftId={draftId}
                            onOpenCollection={handleOpenCollection}
                            scrollRequest={scrollRequest}
                            onCurrentChange={handleFeedCurrentChange}
                            readAsset={readAsset}
                            bookByNoteId={bookByNoteId}
                            saveStatusFor={saveStatusFor}
                            onRetrySave={retrySave}
                            saveMessageFor={saveMessageFor}
                            readOnlyReasonId={readOnlyReasonId}
                            session={editor.session}
                            sessionNoteId={editorNote?.id ?? null}
                          />
                        }
                      />
                      {/* Any path that is not the draft, a chat, or a note is sent
                    home rather than shown as an error, matching the finance
                    app's catch-all. A dead /chat/<id> or /note/<id> still
                    resolves to a calm "not found" inside its own route, because
                    those paths match above and never reach this line. */}
                      <Route
                        path="/book/:id"
                        element={
                          <BookStageRoute
                            books={books}
                            notes={notes}
                            booksLoaded={booksLoaded}
                            onReorder={reorderChapters}
                            onRemoveChapter={removeChapter}
                            onSetNumbered={setChapterNumbered}
                            onSetStory={setStoryStart}
                            onApplyStories={setStories}
                            onRename={(bookId, title) => {
                              void renameBook(bookId, title);
                            }}
                            positionFor={readingPositionFor}
                            onReadChapter={rememberReadingPosition}
                            openAt={openAt}
                            onOpenedAtChapter={handleOpenedAtChapter}
                          />
                        }
                      />
                      {/* Before the catch-all, or it would redirect away. */}
                      <Route
                        path="/books"
                        element={
                          <Library
                            notes={notes}
                            books={books}
                            onOpenSpine={(spine) => {
                              if (spine.kind === "book")
                                handleSelectBook(spine.id);
                            }}
                            onCreate={handleCreateBook}
                          />
                        }
                      />
                      <Route
                        path="/explore"
                        element={
                          <Suspense fallback={<p role="status">Loading…</p>}>
                            <ExplorePage
                              notes={notes}
                              books={books}
                              getIndex={getIndex}
                              records={provenanceView.recordFor}
                              authorship={provenance.authorship}
                              ready={provenance.status !== "loading"}
                              onOpenNote={handleOpenExploreNote}
                            />
                          </Suspense>
                        }
                      />
                      <Route path="*" element={<Navigate to="/" replace />} />
                    </Routes>
                  )}
                </div>

                {/* Only when the pane is shut. A button that opens something, still
                sitting on top of that thing once open, was the first flaw the
                mockups showed. Closing belongs in the pane's own header. */}
                {!askOpen && (
                  <AskFab onOpen={openPane} controls={ASK_PANE_ID} />
                )}
              </main>

              {askOpen && (
                <>
                  <AskResizer
                    width={askWidth}
                    onWidth={setAskWidth}
                    controls={ASK_PANE_ID}
                  />
                  <AskPane
                    id={ASK_PANE_ID}
                    width={askWidth}
                    conversations={conversations}
                    activeConversationId={activeConversationId}
                    onSelectConversation={selectConversation}
                    onNewQuestion={startDraft}
                    onDeleteConversation={handleDeleteConversation}
                    onClose={closePane}
                    workspaceName={backend ? workspaceLabel : null}
                    notice={readOnlyReasonId === null ? null : ASK_NOT_SAVED}
                  >
                    {/* Mounted here rather than under a Route, which is what used
                    to make this fragile. The old '/' and '/chat/:id' routes
                    both had to resolve to the same component or the composer
                    would remount and eat a prompt typed the instant after
                    hitting Ask. Outside the router that cannot happen: moving
                    between notes, books and search never touches this tree. */}
                    {chatPanel}
                  </AskPane>
                </>
              )}
            </>
          )}
          {backend && (panelOpen || identity || switching.ask) && (
            <Suspense fallback={null}>
              <WorkspaceOverlays
                backend={backend}
                panelOpen={panelOpen}
                supported={isFolderStoreSupported()}
                setPanelOpen={setPanelOpen}
                identity={identity}
                setIdentity={setIdentity}
                switching={switching}
              />
            </Suspense>
          )}
          {editor.dialogs}
          {importOpen && provenance.doc && (
            <Suspense fallback={null}>
              <ImportDialog
                notes={notes}
                doc={provenance.doc}
                commit={provenance.commit}
                importNotes={importNotes}
                destination={{
                  label:
                    storeKind === "folder"
                      ? (folderName ?? "Glassbox notes")
                      : "Browser-only workspace",
                  kind: storeKind === "folder" ? "folder" : "browser",
                }}
                onClose={closeImport}
              />
            </Suspense>
          )}
        </div>
      </DocumentLinksContext.Provider>
    </ProvenanceContext.Provider>
  );
};

export default App;
