// Contract: specs/roadmap-architecture/ai-03-safe-archive-import.md (D4, D7, D8)
import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Chunk, Note } from "../types";
import {
  authorshipMapOf,
  effectiveRecord,
  evidenceStatus,
} from "../provenance/evidence";
import type { ProvenanceStore } from "../provenance/store";
import { provenanceOps } from "../provenance/lazy";
import type {
  AuthorshipInfo,
  EvidenceStatus,
  ImportRecord,
  ProvenanceDoc,
} from "../provenance/types";
import { StaleWorkspaceError } from "../workspace/scope";

export type ProvenanceStatus = "none" | "loading" | "ready" | "error";

export interface UseProvenanceResult {
  doc: ProvenanceDoc | null;
  status: ProvenanceStatus;
  error: string | null;
  /** Stable while the document is, so it can key the index cache. */
  authorship: ReadonlyMap<string, AuthorshipInfo>;
  /** Commits against the latest document, reloading on conflict. */
  commit: (
    mutate: (doc: ProvenanceDoc) => ProvenanceDoc,
  ) => Promise<ProvenanceDoc>;
  /** Appends a tombstone for a note about to be removed. */
  recordDeletion: (note: Note) => Promise<void>;
}

const NO_AUTHORSHIP: ReadonlyMap<string, AuthorshipInfo> = new Map();

/**
 * Loads the workspace's provenance and keeps it settled against the notes.
 * With no store (tests that render one workspace by hand) it reports `none`
 * and every note reads as legacy.
 */
export const useProvenance = (
  store: ProvenanceStore | null | undefined,
  notes: readonly Note[],
  /** Every note has been read (useNotes' `loaded`), not just the first batch. */
  notesLoaded: boolean,
): UseProvenanceResult => {
  const [doc, setDoc] = useState<ProvenanceDoc | null>(null);
  const [status, setStatus] = useState<ProvenanceStatus>(
    store ? "loading" : "none",
  );
  const [error, setError] = useState<string | null>(null);

  /* A commit that resolves after a workspace swap describes the old
     workspace, so it must not become this one's document. */
  const storeRef = useRef(store);
  useEffect(() => {
    storeRef.current = store;
  }, [store]);
  const adopt = useCallback((from: ProvenanceStore, next: ProvenanceDoc) => {
    if (storeRef.current === from) setDoc(next);
  }, []);

  const [seenStore, setSeenStore] = useState(store);
  if (seenStore !== store) {
    setSeenStore(store);
    setDoc(null);
    setStatus(store ? "loading" : "none");
    setError(null);
  }

  useEffect(() => {
    if (!store) return;
    let cancelled = false;
    store.load().then(
      (loaded) => {
        if (cancelled) return;
        setDoc(loaded);
        setStatus("ready");
      },
      (err: unknown) => {
        if (cancelled || err instanceof StaleWorkspaceError) return;
        setStatus("error");
        setError(err instanceof Error ? err.message : String(err));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [store]);

  /* Once per load, after the whole library is in: a run interrupted between
     writing notes and recording them is settled here. Keyed on the store, so
     a workspace swap settles the new workspace in turn. A settle that fails
     clears the key, so the next change to the notes or record tries again. */
  const reconciledFor = useRef<ProvenanceStore | null>(null);
  useEffect(() => {
    if (!store || !doc || !notesLoaded || reconciledFor.current === store)
      return;
    reconciledFor.current = store;
    const byId = new Map(notes.map((n) => [n.id, n]));
    provenanceOps()
      .then(({ commitWithRetry, reconcilePending }) => {
        if (reconcilePending(doc, byId) === doc) return;
        return commitWithRetry(
          store,
          (d) => reconcilePending(d, byId),
          doc,
        ).then((next) => adopt(store, next));
      })
      .catch((err: unknown) => {
        if (reconciledFor.current === store) reconciledFor.current = null;
        console.error("Failed to settle pending imports", err);
      });
  }, [store, doc, notes, notesLoaded, adopt]);

  const commit = useCallback(
    async (
      mutate: (d: ProvenanceDoc) => ProvenanceDoc,
    ): Promise<ProvenanceDoc> => {
      if (!store) throw new Error("This workspace has no import record.");
      const { commitWithRetry } = await provenanceOps();
      const next = await commitWithRetry(store, mutate);
      adopt(store, next);
      return next;
    },
    [store, adopt],
  );

  const recordDeletion = useCallback(
    async (note: Note): Promise<void> => {
      if (!store || status !== "ready") return;
      const deletedAt = new Date().toISOString();
      const { withTombstone } = await provenanceOps();
      await commit((d) => withTombstone(d, note, deletedAt));
    },
    [commit, status, store],
  );

  /* Authorship a document declares in its own front matter (notes-04 D2).
     Reduced to a string so the map below keeps its identity through edits
     that do not change any declaration. */
  const declared = useMemo(
    () =>
      notes
        .flatMap((n) =>
          n.source?.declaredAuthorship
            ? [`${n.id}\u0000${n.source.declaredAuthorship}`]
            : [],
        )
        .join("\u0001"),
    [notes],
  );

  const authorship = useMemo(() => {
    const fromRecords = doc ? authorshipMapOf(doc) : NO_AUTHORSHIP;
    if (declared === "") return fromRecords;
    const merged = new Map(fromRecords);
    for (const entry of declared.split("\u0001")) {
      const [id, classification] = entry.split("\u0000");
      // An import record is the more specific statement, so it stands.
      if (merged.has(id)) continue;
      merged.set(id, {
        classification: classification === "owner" ? "owner" : "other",
        metaRevision: 0,
      });
    }
    return merged;
  }, [doc, declared]);

  return { doc, status, error, authorship, commit, recordDeletion };
};

/** What the reading surfaces need: a citation's standing and a note's record. */
export interface ProvenanceView {
  statusOf: (chunk: Chunk) => EvidenceStatus;
  recordFor: (noteId: string) => ImportRecord | undefined;
}

export const useProvenanceView = (
  doc: ProvenanceDoc | null,
  notes: readonly Note[],
): ProvenanceView =>
  useMemo(() => {
    const byId = new Map(notes.map((n) => [n.id, n]));
    return {
      statusOf: (chunk) => evidenceStatus(chunk, byId, doc),
      recordFor: (noteId) => effectiveRecord(doc, noteId),
    };
  }, [doc, notes]);

/**
 * Null outside the app shell, so a component rendered on its own (a story, a
 * unit test) shows every citation as it always has.
 */
export const ProvenanceContext = createContext<ProvenanceView | null>(null);
