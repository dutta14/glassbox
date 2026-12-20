// Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md (D2)
import type { TypedDate } from "./types";

/**
 * Which front-matter key holds which kind of date. Shared by the importer
 * (AI 03) and the folder reader (Notes 04) so the two cannot disagree about
 * whether `date` is a publication date.
 */
export const DATE_KEYS: readonly { key: string; type: TypedDate["type"] }[] = [
  { key: "published", type: "published" },
  { key: "date", type: "published" },
  { key: "created", type: "created" },
  { key: "updated", type: "modified" },
  { key: "modified", type: "modified" },
];
