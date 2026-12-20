import type { Browser } from "@playwright/test";
import type { BenchNote } from "../browser/library.ts";
import type { LibrarySource } from "../browser/subject.ts";
import type { SampleSizes, Tier } from "../types.ts";

/** Everything a scenario needs, built once per run by the runner. */
export interface ScenarioContext {
  browser: Browser;
  /** Origin serving dist/ and the in-memory library route. */
  origin: string;
  tier: Tier;
  sizes: SampleSizes;
  /** Every note in the corpus, in corpus order. */
  notes: readonly BenchNote[];
  /** The 20,000-word document. */
  longDocument: BenchNote;
  /** The 5,000-word note P2 opens. */
  openNote: BenchNote;
  /** How the page receives the whole corpus. */
  library: LibrarySource;
  /** The smaller library P1 is judged against, and its size. */
  p1Library: LibrarySource;
  p1LibraryNoteCount: number;
  log: (line: string) => void;
}
