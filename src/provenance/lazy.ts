// Contract: specs/roadmap-architecture/ai-03-safe-archive-import.md (D2, D4)
import type { ProvenanceStore } from "./store";

type StoreModule = typeof import("./store");

/**
 * Every store call is already async, so the parsing, serialising and commit
 * logic is fetched on first use instead of riding in the initial route, which
 * D2 asks to keep small. The first load() at boot pulls it in.
 */
export const lazyProvenanceStore = (
  kind: ProvenanceStore["kind"],
  create: (module: StoreModule) => ProvenanceStore,
): ProvenanceStore => {
  let store: Promise<ProvenanceStore> | null = null;
  const get = () => (store ??= import("./store").then(create));
  return {
    kind,
    load: async () => (await get()).load(),
    commit: async (expectedRevision, mutate) =>
      (await get()).commit(expectedRevision, mutate),
  };
};

/** The document operations, loaded with the store. */
export const provenanceOps = (): Promise<StoreModule> => import("./store");
