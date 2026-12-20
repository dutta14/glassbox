// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import {
  clearDirectoryHandle,
  loadDirectoryHandle,
  saveDirectoryHandle,
} from "../storage/handleStore";
import { inspectFolder, type FolderProblem } from "../workspace/flow";
import { BROWSER_ONLY_WORKSPACE_ID } from "../workspace/identity";
import type { AdoptionJournal } from "../workspace/journal";
import {
  createWorkspaceGuard,
  scopeBookStore,
  scopeProvenanceStore,
  scopeConversationStore,
  scopeNotesStore,
  type WorkspaceGuard,
  type WorkspaceScope,
} from "../workspace/scope";
import {
  errorName,
  isNotFound,
  type SourceInventory,
} from "../workspace/types";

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
}

/* Permission can still read "granted" for a folder that was deleted or moved
   after it was chosen, so the permission query cannot be trusted to say the
   folder exists. Listing one entry is a read; it fails where the first real
   read would. Only "not found" counts as gone. Any other error (permission
   revoked, a transient I/O problem) is left to the inspection, which reports
   it as unreadable or denied. */
const folderIsGone = async (
  handle: FileSystemDirectoryHandle,
): Promise<boolean> => {
  try {
    await handle.values().next();
    return false;
  } catch (err) {
    return isNotFound(err);
  }
};

interface ActiveWorkspace {
  store: NotesStore;
  conversationStore: ConversationStore;
  bookStore: BookStore;
  provenanceStore: ProvenanceStore;
  scope: WorkspaceScope;
}

const buildBrowserWorkspace = (
  scope: WorkspaceScope,
  guard: WorkspaceGuard,
): ActiveWorkspace => {
  const conversations = createLocalConversationStore();
  const scoped = scopeConversationStore(conversations, scope, guard);
  return {
    store: scopeNotesStore(createLocalStorageStore(), scope, guard),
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

const buildFolderWorkspace = (
  handle: FileSystemDirectoryHandle,
  scope: WorkspaceScope,
  guard: WorkspaceGuard,
): ActiveWorkspace => ({
  store: scopeNotesStore(lazyFileSystemStore(handle), scope, guard),
  bookStore: scopeBookStore(createFolderBookStore(handle), scope, guard),
  provenanceStore: scopeProvenanceStore(
    lazyProvenanceStore("folder", (m) =>
      m.createFolderProvenanceStore(handle, scope.workspaceId),
    ),
    scope,
    guard,
  ),
  conversationStore: scopeConversationStore(
    createFolderConversationStore(handle),
    scope,
    guard,
  ),
  scope,
});

export const useStorageBackend = (): UseStorageBackendResult => {
  const [active, setActive] = useState<ActiveWorkspace | null>(null);
  const [gate, setGate] = useState<WorkspaceGate | null>(null);
  const [folderState, setFolderState] = useState<FolderState>("disconnected");
  const [folderName, setFolderName] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [guard] = useState(() =>
    createWorkspaceGuard(BROWSER_ONLY_WORKSPACE_ID),
  );

  // The folder the writer chose, open or not. Reconnect asks it again.
  const handleRef = useRef<FileSystemDirectoryHandle | null>(null);

  /* Notes, books and conversations are built together here and swapped in one
     state update, so they can never point at different workspaces. The guard
     advances first: any list still in flight for the previous workspace now
     resolves as stale and is dropped. */
  const activate = useCallback(
    (workspaceId: string, handle: FileSystemDirectoryHandle | null): void => {
      const scope = guard.advance(workspaceId);
      setActive(
        handle === null
          ? buildBrowserWorkspace(scope, guard)
          : buildFolderWorkspace(handle, scope, guard),
      );
      setGate(null);
    },
    [guard],
  );

  const openFolderWorkspace = useCallback(
    async (
      handle: FileSystemDirectoryHandle,
      workspaceId: string,
    ): Promise<void> => {
      try {
        await saveDirectoryHandle(handle);
      } catch {
        // Persisting the handle is best-effort. The store still works this session.
      }
      handleRef.current = handle;
      setFolderName(handle.name);
      setFolderState("connected");
      activate(workspaceId, handle);
    },
    [activate],
  );

  /* Turns what a folder holds into the next screen. It reads and decides;
     the only way into the workspace is a manifest that is already valid. */
  const present = useCallback(
    async (handle: FileSystemDirectoryHandle): Promise<void> => {
      const result = await inspectFolder(handle);
      switch (result.kind) {
        case "open":
          await openFolderWorkspace(handle, result.manifest.workspaceId);
          return;
        case "review":
          setGate({
            kind: "adoption",
            root: handle,
            folderName: handle.name,
            workspaceId:
              result.manifest.kind === "ok"
                ? result.manifest.manifest.workspaceId
                : crypto.randomUUID(),
            hasManifest: result.manifest.kind === "ok",
            inventories: result.inventories,
            journal: null,
          });
          return;
        case "resume":
          setGate({
            kind: "adoption",
            root: handle,
            folderName: handle.name,
            workspaceId: result.journal.workspaceId,
            hasManifest: result.manifest.kind === "ok",
            inventories: [],
            journal: result.journal,
          });
          return;
        case "problem":
          setGate({
            kind: "folder-problem",
            root: handle,
            problem: result.problem,
          });
          return;
      }
    },
    [openFolderWorkspace],
  );

  const showUnavailable = useCallback(
    (reason: UnavailableReason, name: string | null): void => {
      setGate({ kind: "unavailable", reason, folderName: name });
    },
    [],
  );

  const openIfPresent = useCallback(
    async (handle: FileSystemDirectoryHandle): Promise<void> => {
      handleRef.current = handle;
      setFolderName(handle.name);
      if (await folderIsGone(handle)) {
        setFolderState("needs-reconnect");
        showUnavailable("missing", handle.name);
        return;
      }
      await present(handle);
    },
    [present, showUnavailable],
  );

  // Bootstrap on mount, without calling any permission API that needs a gesture.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!isFolderStoreSupported()) {
        if (!cancelled) {
          activate(BROWSER_ONLY_WORKSPACE_ID, null);
          setFolderState("unsupported");
        }
        return;
      }

      const stored = await loadDirectoryHandle();
      if (cancelled) return;

      if (!stored) {
        activate(BROWSER_ONLY_WORKSPACE_ID, null);
        setFolderState("disconnected");
        return;
      }

      handleRef.current = stored;
      setFolderName(stored.name);

      // queryPermission does not require a user gesture. requestPermission does.
      let permission: PermissionState = "prompt";
      try {
        permission = await stored.queryPermission({ mode: "readwrite" });
      } catch {
        permission = "prompt";
      }
      if (cancelled) return;

      if (permission === "granted") {
        await openIfPresent(stored);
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

  const connectFolder = useCallback(async (): Promise<void> => {
    setConnectError(null);
    if (!isFolderStoreSupported() || !window.showDirectoryPicker) {
      setConnectError("Folders are only available in Chrome or Edge.");
      return;
    }

    let picked: FileSystemDirectoryHandle;
    try {
      picked = await window.showDirectoryPicker({ mode: "readwrite" });
    } catch (err) {
      // AbortError when the user dismisses the picker. Not an error worth showing.
      if (errorName(err) === "AbortError") return;
      setConnectError(
        err instanceof Error
          ? err.message
          : "Could not open the folder picker.",
      );
      return;
    }

    let permission: PermissionState;
    try {
      permission = await picked.queryPermission({ mode: "readwrite" });
      if (permission !== "granted") {
        permission = await picked.requestPermission({ mode: "readwrite" });
      }
    } catch (err) {
      setConnectError(
        err instanceof Error
          ? err.message
          : "Could not get write access to that folder.",
      );
      return;
    }
    if (permission !== "granted") {
      setConnectError(
        "Write access to the folder was not granted. Choose the folder again and allow access.",
      );
      return;
    }

    /* Nothing is saved or swapped here. The handle is remembered and the
       workspace opened only once the folder has a valid manifest and the
       writer has decided about the browser data. */
    await present(picked);
  }, [present]);

  const reconnectFolder = useCallback(async (): Promise<void> => {
    setConnectError(null);
    const stored = handleRef.current ?? (await loadDirectoryHandle());
    if (!stored) {
      setFolderState("disconnected");
      showUnavailable("disconnected", null);
      return;
    }
    handleRef.current = stored;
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

    if (permission === "granted") {
      await openIfPresent(stored);
    } else if (permission === "denied") {
      setFolderState("denied");
      showUnavailable("denied", stored.name);
    } else {
      setFolderState("needs-reconnect");
      showUnavailable("needs-reconnect", stored.name);
    }
  }, [openIfPresent, showUnavailable]);

  const disconnectFolder = useCallback(async (): Promise<void> => {
    setConnectError(null);
    try {
      await clearDirectoryHandle();
    } catch {
      // The handle is forgotten for this session either way.
    }
    handleRef.current = null;
    // Nothing is copied out of the folder. Whatever was in flight for it is dropped.
    guard.advance("no-workspace");
    setActive(null);
    setFolderName(null);
    setFolderState("disconnected");
    showUnavailable("disconnected", null);
  }, [guard, showUnavailable]);

  const retryGate = useCallback(async (): Promise<void> => {
    if (gate === null || gate.kind === "unavailable") return;
    setConnectError(null);
    await openIfPresent(gate.root);
  }, [gate, openIfPresent]);

  const openBrowserOnly = useCallback((): void => {
    setConnectError(null);
    activate(BROWSER_ONLY_WORKSPACE_ID, null);
  }, [activate]);

  const cancelGate = useCallback((): void => {
    setConnectError(null);
    if (active !== null) {
      setGate(null);
      return;
    }
    showUnavailable("cancelled", handleRef.current?.name ?? null);
  }, [active, showUnavailable]);

  const openAdoptedWorkspace = useCallback(
    async (workspaceId: string): Promise<void> => {
      if (gate === null || gate.kind !== "adoption") return;
      await openFolderWorkspace(gate.root, workspaceId);
    },
    [gate, openFolderWorkspace],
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
    ],
  );
};
