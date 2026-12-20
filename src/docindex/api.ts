// Contract: specs/roadmap-architecture/editor-03-document-index.md (D9, D15)
import { openWorkspaceDb } from "../storage/workspaceDb";
import { BROWSER_ONLY_WORKSPACE_ID } from "../workspace/identity";
import { sweepOrphanIndexes } from "./db";
import { documentIndexFeed, type DocumentIndexFeed } from "./feed";
import { createIndexer, type Indexer, type IndexMatch } from "./indexer";
import type {
  IndexedHeading,
  IndexStatus,
  NotIndexed,
  OutgoingLink,
  Pending,
} from "./types";

/**
 * The read API (D15): synchronous, over the in-memory read model, always
 * the open workspace's. Nothing in this milestone calls it from the editor
 * or the rail; Editor 04, 05 and 07 will.
 */

const IDLE: IndexStatus = {
  state: "idle",
  done: 0,
  total: 0,
  notIndexed: 0,
  rebuilding: false,
  durable: true,
};
const PENDING: Pending = { state: "pending" };

let active: Indexer | null = null;
const subscribers = new Set<() => void>();
let frame: number | null = null;

const publish = () => {
  if (frame !== null) return;
  const run = () => {
    frame = null;
    subscribers.forEach((s) => s());
  };
  frame =
    typeof requestAnimationFrame === "function"
      ? requestAnimationFrame(run)
      : (setTimeout(run, 16) as unknown as number);
};

export const status = (): IndexStatus => active?.status() ?? IDLE;
export const headingsOf = (key: string): IndexedHeading[] | Pending =>
  active?.headingsOf(key) ?? PENDING;
export const outgoingLinksOf = (key: string): OutgoingLink[] | Pending =>
  active?.outgoingLinksOf(key) ?? PENDING;
export const findByTitleOrAlias = (text: string): IndexMatch[] =>
  active?.findByTitleOrAlias(text) ?? [];
export const notIndexedList = (): NotIndexed[] => active?.notIndexed() ?? [];
export const excludedPrefixes = (): string[] => active?.excluded() ?? [];
export const setExcludedPrefixes = (prefixes: readonly string[]): void =>
  active?.setExcluded(prefixes);
export const rebuild = (): Promise<void> =>
  active?.rebuild() ?? Promise.resolve();
export const cancelRebuild = (): void => active?.cancel();

/** Notified at most once per animation frame. */
export const subscribe = (listener: () => void): (() => void) => {
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
};

let swept = false;

const sweep = async (workspaceId: string) => {
  if (swept) return;
  swept = true;
  try {
    const db = await openWorkspaceDb();
    if (!db) return;
    const known = new Set<string>([BROWSER_ONLY_WORKSPACE_ID, workspaceId]);
    for (const entry of await db.listLocations())
      if (entry.workspaceId) known.add(entry.workspaceId);
    await sweepOrphanIndexes(known);
  } catch {
    // Orphans are harmless; the next session tries again.
  }
};

/**
 * Starts indexing the open workspace and routes its commit events here.
 * Returns the stop function; a stopped index keeps its database for next time.
 */
export const startDocumentIndex = (
  scope: string,
  workspaceId: string,
  feed: DocumentIndexFeed = documentIndexFeed,
  indexerOptions: { open?: Parameters<typeof createIndexer>[0]["open"] } = {},
): (() => void) => {
  active?.dispose();
  const indexer = createIndexer({
    scope,
    workspaceId,
    writesInFlight: feed.inFlight,
    observeWrites: feed.observe,
    ...indexerOptions,
  });
  active = indexer;
  const unlisten = indexer.onChange(publish);
  const detach = feed.attach(scope, indexer.receive);
  publish();
  void sweep(workspaceId);
  return () => {
    detach();
    unlisten();
    indexer.dispose();
    if (active === indexer) {
      active = null;
      publish();
    }
  };
};
