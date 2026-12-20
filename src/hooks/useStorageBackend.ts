// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md
// Contract: specs/roadmap-architecture/notes-02-switch-workspaces.md (D1-D6, D8, D9)
// Contract: specs/roadmap-architecture/editor-03-document-index.md (D8)
// Contract: specs/roadmap-architecture/notes-03-workspace-identity.md (D2, D4, D6)
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  BookStore,
  ConversationStore,
  NotesStore,
} from "../storage/types";
import {
  createFolderConversationStore,
  createLocalConversationStore,
} from "../storage/conversationStore";
import {
  createFolderBookStore,
  createLocalBookStore,
} from "../storage/bookStore";
import type { ProvenanceStore } from "../provenance/store";
import { lazyProvenanceStore } from "../provenance/lazy";
import { createLocalStorageStore } from "../storage/localStorageStore";
import { isFolderStoreSupported } from "../storage/folderSupport";
import { lazyFileSystemStore } from "../storage/lazyFileSystemStore";
import type { LocationEntry, WorkspaceDb } from "../storage/workspaceDb";
import type { FolderProblem } from "../workspace/flow";
import {
  BROWSER_ONLY_LABEL,
  BROWSER_ONLY_WORKSPACE_ID,
} from "../workspace/identity";
import type { AdoptionJournal } from "../workspace/journal";
import {
  readOnlyBookStore,
  readOnlyConversationStore,
  readOnlyNotesStore,
  readOnlyProvenanceStore,
} from "../workspace/readOnly";
import { queryAccess, type Access } from "../workspace/access";
import type { OpenClassification } from "../workspace/recents";
import type { FlowKit } from "./backendFlow";
import {
  createWorkspaceGuard,
  scopeBookStore,
  scopeProvenanceStore,
  scopeConversationStore,
  scopeNotesStore,
  type WorkspaceGuard,
  type WorkspaceScope,
} from "../workspace/scope";
import { errorName, type SourceInventory } from "../workspace/types";
import {
  displayName,
  displayTagline,
  type StoredIdentity,
} from "../workspace/displayName";
import { indexFeedStore } from "../docindex/feed";

/**
 * State of the folder feature.
 *
 * - unsupported: browser has no File System Access API. The Browser-only
 *   workspace is the only option. UI must say so plainly.
 * - disconnected: browser supports it but no folder is open. User can connect
 *   one.
 * - connected: a folder workspace is open and reads and writes work.
 * - needs-reconnect: a folder was chosen on a previous session, or is gone.
 *   Chrome requires a user gesture to re-grant, so this never calls
 *   requestPermission by itself.
 * - denied: the folder was chosen previously but permission is denied.
 *
 * None of these states opens the Browser-only workspace on its own. That is
 * always an explicit choice, or the only workspace there is.
 */
export type FolderState =
  "unsupported" | "disconnected" | "connected" | "needs-reconnect" | "denied";

export type UnavailableReason =
  "needs-reconnect" | "denied" | "missing" | "disconnected" | "cancelled";

/** A screen that stands in front of the app until the writer decides. */
export type WorkspaceGate =
  | {
      kind: "adoption";
      root: FileSystemDirectoryHandle;
      folderName: string;
      /** The manifest's id, or a fresh one for a folder that has none. */
      workspaceId: string;
      hasManifest: boolean;
      inventories: SourceInventory[];
      /** Set when adoption was started earlier and did not finish. */
      journal: AdoptionJournal | null;
    }
  | {
      kind: "folder-problem";
      root: FileSystemDirectoryHandle;
      problem: FolderProblem;
    }
  | {
      kind: "unavailable";
      reason: UnavailableReason;
      folderName: string | null;
    };

/** Lost: the open folder refused a read or write mid-session (D4). */
export type WorkspaceAccess = "readwrite" | "read" | "lost";

export type SwitchTarget =
  | { entryId: string }
  | { browserOnly: true }
  /** A freshly picked folder; `entryId` reuses or relocates a known location. */
  | { picked: FileSystemDirectoryHandle; entryId?: string };

export type SwitchOutcome =
  "committed" | "gated" | "cancelled" | "superseded" | "failed";

export type FolderPick =
  | { kind: "cancelled" }
  | { kind: "error"; message: string }
  | { kind: "picked"; handle: FileSystemDirectoryHandle };

export type {
  CreateClassification,
  OpenClassification,
} from "../workspace/recents";

export interface PendingSwitch {
  /** The entry id, "browser-only", or "picked" for a folder not yet listed. */
  key: string;
  name: string;
}

export interface UseStorageBackendResult {
  /** The open workspace's notes, or null while none is open. */
  store: NotesStore | null;
  /** Always the same workspace as `store`. Built together, never set apart. */
  conversationStore: ConversationStore | null;
  /** Always the same workspace as `store`. Built together, never set apart. */
  bookStore: BookStore | null;
  /** Where imported notes came from. Always the same workspace as `store`. */
  provenanceStore: ProvenanceStore | null;
  /** Identifies the open workspace and the swap that opened it. */
  scope: WorkspaceScope | null;
  guard: WorkspaceGuard;
  /** Present whenever a decision stands between the writer and the app. */
  gate: WorkspaceGate | null;
  folderState: FolderState;
  folderName: string | null;
  connectError: string | null;
  connectFolder: () => Promise<void>;
  reconnectFolder: () => Promise<void>;
  disconnectFolder: () => Promise<void>;
  /** Looks at the folder in the gate again, for example after a repair. */
  retryGate: () => Promise<void>;
  /** The writer's explicit choice. Never a fallback. */
  openBrowserOnly: () => void;
  /** Leaves the gate: back to the open workspace, or to the chooser. */
  cancelGate: () => void;
  /** Opens the folder that the adoption gate was about. */
  openAdoptedWorkspace: (workspaceId: string) => Promise<void>;

  /* Notes 02 */
  /** The open workspace's display name. */
  workspaceName: string | null;
  /** The open folder's tagline to render, or null for no line (Notes 03 D2). */
  workspaceTagline: string | null;
  /** The open folder, for the identity form; null for Browser-only or nothing open. */
  identityTarget: () => IdentityTarget | null;
  /**
   * Shows a saved or freshly read identity in place: no new generation, no
   * remount (Notes 03 D4). A scope that is no longer current is ignored.
   */
  applyIdentity: (scope: WorkspaceScope, identity: StoredIdentity) => void;
  /** The open folder's location, or null for Browser-only. */
  currentEntryId: string | null;
  access: WorkspaceAccess;
  /** Every remembered location, as stored. */
  locations: LocationEntry[];
  /** False when this browser cannot remember folders (D1 rule 7). */
  remembers: boolean;
  /** Set while a switch is resolving, before it commits. */
  pendingSwitch: PendingSwitch | null;
  /** Set when a committed switch could not be remembered for next time. */
  rememberError: string | null;
  /** A known-id pick from the chooser waiting for the identity decision. */
  identityQuestion: IdentityQuestion | null;
  dismissIdentityQuestion: () => void;
  switchTo: (target: SwitchTarget) => Promise<SwitchOutcome>;
  /** Abandons a switch still resolving. The open workspace stays. */
  cancelSwitch: () => void;
  pickFolder: () => Promise<FolderPick>;
  refreshLocations: () => Promise<void>;
  reportAccessLost: () => void;
  /** Asks again for the open folder, in place, without a new generation. */
  regainAccess: () => Promise<boolean>;
  workspaceDb: () => Promise<WorkspaceDb | null>;
}

/** Everything the identity form needs to save to the open folder (Notes 03 D8). */
export interface IdentityTarget {
  root: FileSystemDirectoryHandle;
  scope: WorkspaceScope;
  entryId: string | null;
  folderName: string;
  /** False once a switch has committed: the form must not save to the old folder. */
  isCurrent: () => boolean;
}

export interface IdentityQuestion {
  picked: FileSystemDirectoryHandle;
  classification: Extract<OpenClassification, { kind: "known" }>;
}

interface ActiveWorkspace {
  store: NotesStore;
  conversationStore: ConversationStore;
  bookStore: BookStore;
  provenanceStore: ProvenanceStore;
  scope: WorkspaceScope;
  entryId: string | null;
  handle: FileSystemDirectoryHandle | null;
  /** The manifest's name as stored, which may be "". */
  name: string;
  /** The manifest's tagline as stored, any JSON value or absent. */
  tagline: unknown;
  readOnly: boolean;
}

const BROWSER_IDENTITY: StoredIdentity = { name: "", tagline: undefined };

const buildBrowserWorkspace = (
  scope: WorkspaceScope,
  guard: WorkspaceGuard,
): Omit<
  ActiveWorkspace,
  "entryId" | "handle" | "name" | "tagline" | "readOnly"
> => {
  const conversations = createLocalConversationStore();
  const scoped = scopeConversationStore(conversations, scope, guard);
  return {
    store: indexFeedStore(
      scopeNotesStore(createLocalStorageStore(), scope, guard),
    ),
    bookStore: scopeBookStore(createLocalBookStore(), scope, guard),
    provenanceStore: scopeProvenanceStore(
      lazyProvenanceStore("local", (m) =>
        m.createLocalProvenanceStore(scope.workspaceId),
      ),
      scope,
      guard,
    ),
    // The browser copy stays unstamped: a conversation stamped
    // "browser-only" would later read as claimed by another workspace and
    // block its own adoption.
    conversationStore: { ...scoped, put: conversations.put },
    scope,
  };
};

/* A read-only folder opens its directories without creating them, never
   writes the registry, and refuses every write before any I/O (D4). */
const buildFolderWorkspace = (
  handle: FileSystemDirectoryHandle,
  scope: WorkspaceScope,
  guard: WorkspaceGuard,
  readOnly: boolean,
): Omit<
  ActiveWorkspace,
  "entryId" | "handle" | "name" | "tagline" | "readOnly"
> => {
  // Editor 03 D8: inside the scope, outside the read-only refusal.
  const store = indexFeedStore(
    scopeNotesStore(lazyFileSystemStore(handle, { readOnly }), scope, guard),
  );
  const bookStore = scopeBookStore(
    createFolderBookStore(handle, { readOnly }),
    scope,
    guard,
  );
  const provenanceStore = scopeProvenanceStore(
    lazyProvenanceStore("folder", (m) =>
      m.createFolderProvenanceStore(handle, scope.workspaceId),
    ),
    scope,
    guard,
  );
  const conversationStore = scopeConversationStore(
    createFolderConversationStore(handle, { readOnly }),
    scope,
    guard,
  );
  return readOnly
    ? {
        store: readOnlyNotesStore(store),
        bookStore: readOnlyBookStore(bookStore),
        provenanceStore: readOnlyProvenanceStore(provenanceStore),
        conversationStore: readOnlyConversationStore(conversationStore),
        scope,
      }
    : { store, bookStore, provenanceStore, conversationStore, scope };
};

/* The IndexedDB code loads beside the first render, not in it (D13). */
const openWorkspaceDb = async (): Promise<WorkspaceDb | null> =>
  (await import("../storage/workspaceDb")).openWorkspaceDb();

/* Opening a folder loads on first use (D13). */
const loadFlow = () => import("./backendFlow");

/* The folder a switch is resolving, and how it was reached. Kept while a gate
   is up, so opening from the gate commits the same location. */
export interface Resolving {
  handle: FileSystemDirectoryHandle;
  entryId: string | null;
  access: "readwrite" | "read";
}

export const useStorageBackend = (): UseStorageBackendResult => {
  const [active, setActive] = useState<ActiveWorkspace | null>(null);
  const [gate, setGate] = useState<WorkspaceGate | null>(null);
  const [folderState, setFolderState] = useState<FolderState>("disconnected");
  const [folderName, setFolderName] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [access, setAccess] = useState<WorkspaceAccess>("readwrite");
  const [locations, setLocations] = useState<LocationEntry[]>([]);
  const [remembers, setRemembers] = useState(true);
  const [pendingSwitch, setPendingSwitch] = useState<PendingSwitch | null>(
    null,
  );
  const [rememberError, setRememberError] = useState<string | null>(null);
  const [identityQuestion, setIdentityQuestion] =
    useState<IdentityQuestion | null>(null);
  const [guard] = useState(() =>
    createWorkspaceGuard(BROWSER_ONLY_WORKSPACE_ID),
  );

  // The folder the writer chose, open or not. Reconnect asks it again.
  const handleRef = useRef<FileSystemDirectoryHandle | null>(null);
  // The location behind handleRef, when it is remembered.
  const entryIdRef = useRef<string | null>(null);
  const resolvingRef = useRef<Resolving | null>(null);
  // Bumped by every switch request and cancel; only the latest may commit.
  const switchRequest = useRef(0);
  const activeRef = useRef(active);
  const locationsRef = useRef(locations);
  useLayoutEffect(() => {
    activeRef.current = active;
  }, [active]);
  // Keyed on the state, so a list read and stored directly is not undone.
  useLayoutEffect(() => {
    locationsRef.current = locations;
  }, [locations]);

  const workspaceDb = useCallback(() => openWorkspaceDb(), []);

  const refreshLocations = useCallback(async (): Promise<void> => {
    const db = await openWorkspaceDb();
    setRemembers(db !== null);
    if (db === null) return;
    try {
      const list = await db.listLocations();
      locationsRef.current = list;
      setLocations(list);
    } catch {
      // The list stays as it was.
    }
  }, []);

  /* Notes, books and conversations are built together here and swapped in one
     state update, so they can never point at different workspaces. The guard
     advances first: any list still in flight for the previous workspace now
     resolves as stale and is dropped. */
  const activate = useCallback(
    (
      workspaceId: string,
      handle: FileSystemDirectoryHandle | null,
      entryId: string | null,
      identity: StoredIdentity,
      readOnly = false,
    ): void => {
      const scope = guard.advance(workspaceId);
      const built =
        handle === null
          ? buildBrowserWorkspace(scope, guard)
          : buildFolderWorkspace(handle, scope, guard, readOnly);
      setActive({
        ...built,
        entryId,
        handle,
        name: identity.name,
        tagline: identity.tagline,
        readOnly,
      });
      setAccess(readOnly ? "read" : "readwrite");
      setGate(null);
      setPendingSwitch(null);
      resolvingRef.current = null;
    },
    [guard],
  );

  const showUnavailable = useCallback(
    (reason: UnavailableReason, name: string | null): void => {
      setGate({ kind: "unavailable", reason, folderName: name });
    },
    [],
  );

  const [kit] = useState<FlowKit>(() => ({
    request: switchRequest,
    active: activeRef,
    locations: locationsRef,
    handle: handleRef,
    entryId: entryIdRef,
    resolving: resolvingRef,
    activate,
    refreshLocations,
    db: openWorkspaceDb,
    setGate,
    setPending: setPendingSwitch,
    setFolderName,
    setFolderState,
    setConnectError,
    setRemembers,
    setRememberError,
    setIdentityQuestion,
  }));

  const openIfPresent = useCallback(
    async (resolving: Resolving): Promise<void> =>
      (await loadFlow()).openIfPresent(kit, resolving),
    [kit],
  );

  // Bootstrap on mount, without calling any permission API that needs a gesture.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!isFolderStoreSupported()) {
        if (!cancelled) {
          activate(BROWSER_ONLY_WORKSPACE_ID, null, null, BROWSER_IDENTITY);
          setFolderState("unsupported");
        }
        return;
      }

      const db = await openWorkspaceDb();
      if (cancelled) return;
      setRemembers(db !== null);
      let list: LocationEntry[] = [];
      let currentId: string | null = null;
      if (db !== null) {
        try {
          [list, currentId] = await Promise.all([
            db.listLocations(),
            db.getCurrent(),
          ]);
        } catch {
          list = [];
          currentId = null;
        }
      }
      if (cancelled) return;
      locationsRef.current = list;
      setLocations(list);
      const stored = list.find((e) => e.entryId === currentId);

      if (!stored) {
        activate(BROWSER_ONLY_WORKSPACE_ID, null, null, BROWSER_IDENTITY);
        setFolderState("disconnected");
        return;
      }

      handleRef.current = stored.handle;
      entryIdRef.current = stored.entryId;
      setFolderName(stored.handle.name);

      // queryPermission does not require a user gesture. requestPermission does.
      let permission: PermissionState = "prompt";
      try {
        permission = await stored.handle.queryPermission({ mode: "readwrite" });
      } catch {
        permission = "prompt";
      }
      if (cancelled) return;

      let granted: Access =
        permission === "granted" ? "readwrite" : "unavailable";
      if (granted === "unavailable") {
        granted = await queryAccess(stored.handle);
        if (cancelled) return;
      }
      if (granted !== "unavailable") {
        await openIfPresent({
          handle: stored.handle,
          entryId: stored.entryId,
          access: granted,
        });
      } else if (permission === "denied") {
        setFolderState("denied");
        showUnavailable("denied", stored.name);
      } else {
        // 'prompt': do NOT call requestPermission here.
        setFolderState("needs-reconnect");
        showUnavailable("needs-reconnect", stored.name);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activate, openIfPresent, showUnavailable]);

  const switchTo = useCallback(
    async (target: SwitchTarget): Promise<SwitchOutcome> => {
      const request = ++switchRequest.current;
      setConnectError(null);
      const current = activeRef.current;

      if ("browserOnly" in target) {
        // Never remembered as current, never chosen automatically (D9).
        handleRef.current = null;
        entryIdRef.current = null;
        setFolderName(null);
        setFolderState(
          isFolderStoreSupported() ? "disconnected" : "unsupported",
        );
        activate(BROWSER_ONLY_WORKSPACE_ID, null, null, BROWSER_IDENTITY);
        return "committed";
      }

      return (await loadFlow()).switchFolder(kit, target, request, current);
    },
    [activate, kit],
  );

  const cancelSwitch = useCallback((): void => {
    switchRequest.current += 1;
    setPendingSwitch(null);
  }, []);

  const pickFolder = useCallback(async (): Promise<FolderPick> => {
    if (!isFolderStoreSupported() || !window.showDirectoryPicker) {
      return {
        kind: "error",
        message: "Folders are only available in Chrome or Edge.",
      };
    }
    let picked: FileSystemDirectoryHandle;
    try {
      picked = await window.showDirectoryPicker({ mode: "readwrite" });
    } catch (err) {
      // AbortError when the user dismisses the picker. Not an error worth showing.
      if (errorName(err) === "AbortError") return { kind: "cancelled" };
      return {
        kind: "error",
        message:
          err instanceof Error
            ? err.message
            : "Could not open the folder picker.",
      };
    }
    let permission: PermissionState;
    try {
      permission = await picked.queryPermission({ mode: "readwrite" });
      if (permission !== "granted") {
        permission = await picked.requestPermission({ mode: "readwrite" });
      }
    } catch (err) {
      return {
        kind: "error",
        message:
          err instanceof Error
            ? err.message
            : "Could not get write access to that folder.",
      };
    }
    if (permission !== "granted") {
      return {
        kind: "error",
        message:
          "Write access to the folder was not granted. Choose the folder again and allow access.",
      };
    }
    return { kind: "picked", handle: picked };
  }, []);

  const connectFolder = useCallback(async (): Promise<void> => {
    setConnectError(null);
    const pick = await pickFolder();
    if (pick.kind === "cancelled") return;
    if (pick.kind === "error") {
      setConnectError(pick.message);
      return;
    }
    await (await loadFlow()).connectPicked(kit, pick.handle);
  }, [pickFolder, kit]);

  const reconnectFolder = useCallback(async (): Promise<void> => {
    setConnectError(null);
    const stored = handleRef.current;
    if (!stored) {
      setFolderState("disconnected");
      showUnavailable("disconnected", null);
      return;
    }
    setFolderName(stored.name);

    let permission: PermissionState;
    try {
      permission = await stored.requestPermission({ mode: "readwrite" });
    } catch (err) {
      setConnectError(
        err instanceof Error
          ? err.message
          : "Could not reconnect to the folder. Choose Reconnect folder to try again.",
      );
      return;
    }

    let granted: Access =
      permission === "granted" ? "readwrite" : "unavailable";
    if (granted === "unavailable") granted = await queryAccess(stored);
    if (granted !== "unavailable") {
      switchRequest.current += 1;
      await openIfPresent({
        handle: stored,
        entryId: entryIdRef.current,
        access: granted,
      });
    } else if (permission === "denied") {
      setFolderState("denied");
      showUnavailable("denied", stored.name);
    } else {
      setFolderState("needs-reconnect");
      showUnavailable("needs-reconnect", stored.name);
    }
  }, [openIfPresent, showUnavailable]);

  /* Closes the open workspace and leads to the chooser. The location stays
     in the list; forgetting it is a separate choice (D6, D8). */
  const disconnectFolder = useCallback(async (): Promise<void> => {
    setConnectError(null);
    switchRequest.current += 1;
    const db = await openWorkspaceDb();
    try {
      await db?.setCurrent(null);
    } catch {
      // The folder is closed for this session either way.
    }
    handleRef.current = null;
    entryIdRef.current = null;
    // Nothing is copied out of the folder. Whatever was in flight for it is dropped.
    guard.advance("no-workspace");
    setActive(null);
    setFolderName(null);
    setFolderState("disconnected");
    setPendingSwitch(null);
    showUnavailable("disconnected", null);
  }, [guard, showUnavailable]);

  const retryGate = useCallback(async (): Promise<void> => {
    if (gate === null || gate.kind === "unavailable") return;
    setConnectError(null);
    const resolving = resolvingRef.current;
    await openIfPresent(
      resolving !== null && resolving.handle === gate.root
        ? resolving
        : { handle: gate.root, entryId: null, access: "readwrite" },
    );
  }, [gate, openIfPresent]);

  const openBrowserOnly = useCallback((): void => {
    setConnectError(null);
    switchRequest.current += 1;
    activate(BROWSER_ONLY_WORKSPACE_ID, null, null, BROWSER_IDENTITY);
  }, [activate]);

  const cancelGate = useCallback((): void => {
    setConnectError(null);
    resolvingRef.current = null;
    if (activeRef.current !== null) {
      // Back to the open workspace, whose scope is unchanged.
      setGate(null);
      const open = activeRef.current;
      handleRef.current = open.handle;
      entryIdRef.current = open.entryId;
      setFolderName(open.handle?.name ?? null);
      return;
    }
    showUnavailable("cancelled", handleRef.current?.name ?? null);
  }, [showUnavailable]);

  const openAdoptedWorkspace = useCallback(
    async (workspaceId: string): Promise<void> => {
      if (gate === null || gate.kind !== "adoption") return;
      await (await loadFlow()).openAdopted(kit, gate.root, workspaceId);
    },
    [gate, kit],
  );

  const reportAccessLost = useCallback((): void => {
    if (activeRef.current?.handle) setAccess("lost");
  }, []);

  /* Lost access comes back in place: the same handle and stores, so the guard
     does not advance and nothing remounts (D4). A read-only workspace was built
     with stores that refuse writes, so it opens again as a new generation. */
  const regainAccess = useCallback(async (): Promise<boolean> => {
    const open = activeRef.current;
    const handle = open?.handle;
    if (!handle) return false;
    let permission: PermissionState;
    try {
      permission = await handle.requestPermission({ mode: "readwrite" });
    } catch {
      return false;
    }
    if (permission !== "granted") return false;
    if (open.readOnly) {
      switchRequest.current += 1;
      await openIfPresent({
        handle,
        entryId: open.entryId,
        access: "readwrite",
      });
      return true;
    }
    setAccess((prev) => (prev === "lost" ? "readwrite" : prev));
    return true;
  }, [openIfPresent]);

  const identityTarget = useCallback((): IdentityTarget | null => {
    const open = activeRef.current;
    if (!open?.handle) return null;
    const { scope } = open;
    return {
      root: open.handle,
      scope,
      entryId: open.entryId,
      folderName: open.handle.name,
      isCurrent: () => guard.isCurrent(scope),
    };
  }, [guard]);

  /* The manifest is the truth; the location cache is refreshed best effort so
     the panel can label the row without folder access (D1). */
  const applyIdentity = useCallback(
    (scope: WorkspaceScope, identity: StoredIdentity): void => {
      if (!guard.isCurrent(scope)) return;
      const open = activeRef.current;
      if (!open || open.scope !== scope) return;
      if (open.name === identity.name && open.tagline === identity.tagline)
        return;
      const next = { ...open, name: identity.name, tagline: identity.tagline };
      activeRef.current = next;
      setActive(next);
      const entryId = open.entryId;
      if (entryId === null) return;
      setLocations((list) => {
        const updated = list.map((e) =>
          e.entryId === entryId ? { ...e, name: identity.name } : e,
        );
        locationsRef.current = updated;
        return updated;
      });
      void openWorkspaceDb()
        .then(async (db) => {
          const entry = (await db?.listLocations())?.find(
            (e) => e.entryId === entryId,
          );
          if (db && entry && entry.name !== identity.name)
            await db.putLocation({ ...entry, name: identity.name });
        })
        .catch(() => undefined);
    },
    [guard],
  );

  const dismissIdentityQuestion = useCallback(
    () => setIdentityQuestion(null),
    [],
  );

  return useMemo<UseStorageBackendResult>(
    () => ({
      store: active?.store ?? null,
      conversationStore: active?.conversationStore ?? null,
      bookStore: active?.bookStore ?? null,
      provenanceStore: active?.provenanceStore ?? null,
      scope: active?.scope ?? null,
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
      workspaceName: active
        ? active.handle
          ? displayName(active.name)
          : BROWSER_ONLY_LABEL
        : null,
      workspaceTagline: active?.handle ? displayTagline(active.tagline) : null,
      identityTarget,
      applyIdentity,
      currentEntryId: active?.entryId ?? null,
      access,
      locations,
      remembers,
      pendingSwitch,
      rememberError,
      identityQuestion,
      dismissIdentityQuestion,
      switchTo,
      cancelSwitch,
      pickFolder,
      refreshLocations,
      reportAccessLost,
      regainAccess,
      workspaceDb,
    }),
    [
      active,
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
      access,
      locations,
      remembers,
      pendingSwitch,
      rememberError,
      identityQuestion,
      dismissIdentityQuestion,
      switchTo,
      cancelSwitch,
      pickFolder,
      refreshLocations,
      reportAccessLost,
      regainAccess,
      workspaceDb,
      identityTarget,
      applyIdentity,
    ],
  );
};
