// Contract: specs/roadmap-architecture/editor-03-document-index.md (D14, D16)
import { useEffect } from "react";
import { scopeKey, type WorkspaceScope } from "../workspace/scope";
import { documentIndexFeed } from "./feed";

const onIdle = (run: () => void): (() => void) => {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(run, { timeout: 200 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(run, 200);
  return () => window.clearTimeout(id);
};

/**
 * Loads the index on the first idle moment after the workspace's notes have
 * loaded, so opening the list never waits for it (P3a). The indexer and the
 * read API stay in a lazy chunk; this hook is all the initial route carries.
 */
export const useDocumentIndex = (
  scope: WorkspaceScope | undefined,
  loaded: boolean,
): void => {
  const key = scope ? scopeKey(scope) : null;
  const workspaceId = scope?.workspaceId ?? null;

  useEffect(() => {
    if (key !== null) documentIndexFeed.activate(key);
  }, [key]);

  useEffect(() => {
    if (key === null || workspaceId === null || !loaded) return;
    let live = true;
    let stop: (() => void) | null = null;
    const cancel = onIdle(() => {
      void import("./api")
        .then((api) => {
          if (live) stop = api.startDocumentIndex(key, workspaceId);
        })
        .catch(() => {
          // The index is optional; the app works fully without it.
        });
    });
    return () => {
      live = false;
      cancel();
      stop?.();
    };
  }, [key, workspaceId, loaded]);
};
