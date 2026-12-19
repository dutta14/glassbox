// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md
import type {
  BrowserSourceId,
  Decision,
  SourceId,
  SourceInventory,
} from "./types";
import { BROWSER_SOURCES } from "./types";

/**
 * The legacy localStorage data, used as a workspace only by explicit choice
 * (and always when the browser has no folder support). It is not a folder, so
 * it has no manifest and no identity of its own to read.
 */
export const BROWSER_ONLY_WORKSPACE_ID = "browser-only";

export const BROWSER_ONLY_LABEL = "Browser-only workspace";

/**
 * Per-device UI state such as the last note opened is keyed by note or book
 * id, so the same id in two workspaces would otherwise share one entry. The
 * Browser-only workspace keeps the original keys, so nothing already saved is
 * lost.
 */
export const workspaceKey = (base: string, workspaceId?: string): string =>
  workspaceId === undefined || workspaceId === BROWSER_ONLY_WORKSPACE_ID
    ? base
    : `${base}:${workspaceId}`;

export const DECISIONS_KEY = "glassbox.adoption-decisions.v1";

export interface StoredDecision {
  decision: Decision;
  checksum: string;
}

type DecisionTable = Record<
  string,
  Partial<Record<BrowserSourceId, StoredDecision>>
>;

const isDecision = (value: unknown): value is Decision =>
  value === "adopt" || value === "export" || value === "leave";

const readTable = (storage: Storage): DecisionTable => {
  let raw: string | null;
  try {
    raw = storage.getItem(DECISIONS_KEY);
  } catch {
    return {};
  }
  if (raw === null) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return {};
    const table: DecisionTable = {};
    for (const [workspaceId, sources] of Object.entries(parsed)) {
      if (typeof sources !== "object" || sources === null) continue;
      const entry: Partial<Record<BrowserSourceId, StoredDecision>> = {};
      for (const sourceId of BROWSER_SOURCES) {
        const stored: unknown = (sources as Record<string, unknown>)[sourceId];
        if (typeof stored !== "object" || stored === null) continue;
        const { decision, checksum } = stored as Record<string, unknown>;
        if (isDecision(decision) && typeof checksum === "string") {
          entry[sourceId] = { decision, checksum };
        }
      }
      table[workspaceId] = entry;
    }
    return table;
  } catch {
    return {};
  }
};

export const loadDecisions = (
  workspaceId: string,
  storage: Storage = localStorage,
): Partial<Record<BrowserSourceId, StoredDecision>> =>
  readTable(storage)[workspaceId] ?? {};

/**
 * Remembers what the writer chose for each browser source, against the
 * source's checksum. A write failure costs only the memory: the writer is
 * asked again next time.
 */
export const saveDecisions = (
  workspaceId: string,
  decisions: Partial<Record<BrowserSourceId, Decision>>,
  checksums: Partial<Record<SourceId, string>>,
  storage: Storage = localStorage,
): void => {
  const table = readTable(storage);
  const entry = { ...(table[workspaceId] ?? {}) };
  for (const sourceId of BROWSER_SOURCES) {
    const decision = decisions[sourceId];
    const checksum = checksums[sourceId];
    if (decision === undefined || checksum === undefined) continue;
    entry[sourceId] = { decision, checksum };
  }
  table[workspaceId] = entry;
  try {
    storage.setItem(DECISIONS_KEY, JSON.stringify(table));
  } catch {
    // The writer is asked again next time.
  }
};

export const checksumsOf = (
  inventories: { sourceId: SourceId; checksum: string }[],
): Partial<Record<SourceId, string>> =>
  Object.fromEntries(inventories.map((inv) => [inv.sourceId, inv.checksum]));

export const hasData = (inventory: SourceInventory): boolean =>
  inventory.items.length > 0 || inventory.corrupt.length > 0;

/**
 * Browser sources whose data was adopted into this workspace and has not
 * changed since. They are finished: the folder already holds their records,
 * so showing them again would offer the same notes as conflicts with their
 * own copies. A source whose checksum moved is new data and is undecided.
 */
export const settledSources = (
  workspaceId: string,
  inventories: SourceInventory[],
  storage: Storage = localStorage,
): Set<BrowserSourceId> => {
  const stored = loadDecisions(workspaceId, storage);
  const settled = new Set<BrowserSourceId>();
  for (const inv of inventories) {
    if (inv.sourceId === "folder") continue;
    const entry = stored[inv.sourceId];
    if (entry?.decision === "adopt" && entry.checksum === inv.checksum) {
      settled.add(inv.sourceId);
    }
  }
  return settled;
};

/**
 * Browser sources that hold data nobody has decided about. A decision stands
 * only while the source is exactly as it was when the decision was made.
 */
export const undecidedSources = (
  workspaceId: string,
  inventories: SourceInventory[],
  storage: Storage = localStorage,
): BrowserSourceId[] => {
  const stored = loadDecisions(workspaceId, storage);
  return inventories
    .filter((inv) => inv.sourceId !== "folder" && hasData(inv))
    .map((inv) => inv.sourceId as BrowserSourceId)
    .filter((sourceId) => {
      const inventory = inventories.find((inv) => inv.sourceId === sourceId);
      return stored[sourceId]?.checksum !== inventory?.checksum;
    });
};
