import type { DocumentSource } from "./document/types";
/**
 * How a note is set. Prose wraps into paragraphs and can carry a drop cap;
 * verse keeps the line breaks it was typed with.
 */
export type NoteFormat = "prose" | "verse";

export interface Note {
  id: string;
  title: string;
  body: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  /**
   * Absent means prose. Optional rather than required so that the notes
   * already on disk, and every fixture that builds a Note, stay valid without
   * a migration.
   */
  format?: NoteFormat;
  /**
   * The source never said when this was written. createdAt then holds the
   * import time, so storage and sorting stay valid, but nothing may present
   * it as the date of the writing: the rail files the note under Undated and
   * a date question leaves it out. Absent on every note that has a date.
   */
  dateUnknown?: true;
  /**
   * Where a note read from a folder came from, and what may be written back
   * (notes-04 D1). Absent for browser storage. Held in memory only: it is
   * never serialised into a note file.
   */
  source?: DocumentSource;
}

export interface Chunk {
  noteId: string;
  noteTitle: string;
  position: number;
  text: string;
  /* Evidence identity (AI 03). Optional, so chunks saved inside conversations
     before it existed still type-check; they read as legacy evidence. */
  /** Content fingerprint of the note this was cut from. */
  revision?: string;
  /** The note's authorship metadata revision when it was indexed. 0: none. */
  metaRevision?: number;
  chunker?: "para-v1";
  /** UTF-16 offsets into the line-ending-normalised body, covering the
      paragraph before whitespace was collapsed. */
  locator?: { start: number; end: number };
  /** fingerprint(text). */
  spanHash?: string;
}

export interface ScoredChunk extends Chunk {
  score: number;
  matchedTerms: string[];
  /** Fraction of distinct query terms this chunk matched, 0 to 1. */
  coverage: number;
}

export type IntentName =
  "search" | "count" | "recent" | "tag" | "help" | "greeting" | "unknown";

export interface Trace {
  intent: IntentName;
  confidence: number;
  queryTerms: string[];
  candidatesConsidered: number;
  results: ScoredChunk[];
  reason: string;
}

/**
 * What a question was taken to mean, before anything was ranked. Kept on the
 * answer so the reader can see exactly what was searched, and so Search again
 * can hand back the question as it was typed.
 */
export type CommandKind = "help" | "greeting" | "count" | "tag" | "none";

/** Which of a note's dates a date question is measured against. "updated"
    is the Last modified date; "published" was added by AI 04. */
export type DateBasis = "created" | "published" | "updated";

export interface DateConstraint {
  basis: DateBasis;
  timeZone: string;
  precision: "day";
  /** ISO of the clock captured for this request. */
  capturedNow: string;
  /** ISO instants, half-open [from, to). Null is an open side. */
  from: string | null;
  to: string | null;
  /** "yesterday", "recently", "Mar 1 – Mar 14", "From Mar 1". */
  label: string;
  source: "phrase" | "filter";
}

export interface DateProblem {
  phrase: string;
  /** "future": the range starts after the question was asked.
      "inverted": From is after To. Both leave no day to search. */
  reason: "unsupported" | "ambiguous" | "future" | "inverted";
}

export interface StructuredRequest {
  /** Preserved verbatim. */
  raw: string;
  command: CommandKind;
  /** The question with the date phrase and tag removed. */
  topic: string;
  topicTerms: string[];
  /** Words added by Search this meaning, as shown, before stemming. */
  contextTerms: string[];
  tag: string | null;
  /** Every selected tag, matched any-of (AI 04). Absent: just `tag`. */
  tags?: string[];
  /** Null means no date filter, and notes with unknown dates stay eligible. */
  date: DateConstraint | null;
  dateProblem: DateProblem | null;
}

export type Rejection = "score-below-threshold" | "coverage-below-threshold";

/** One candidate in the pool, judged on its own against the gate. */
export interface CandidateDecision {
  chunk: ScoredChunk;
  /** 1-based rank within the scoped pool. */
  rank: number;
  scorePass: boolean;
  coveragePass: boolean;
  eligible: boolean;
  rejections: Rejection[];
  /**
   * Content words from this candidate's excerpt that are not already in the
   * question, highest IDF first. What Search this meaning adds.
   */
  meaningTerms?: string[];
  /**
   * Who wrote the passage, as declared at import or by the owner. "unknown"
   * for every note without a declaration: archive membership never
   * establishes that the owner wrote something. Unset when the caller passed
   * no authorship (the retrieval bench) and on answers saved before AI 03.
   */
  authorship?: "owner" | "other" | "unknown";
  /* Set only on answers ranked through the provider seam (AI 05). */
  /** Position in the keyword ranking; null when keyword did not rank it. */
  keywordRank?: number | null;
  /** The semantic provider's verdict on this candidate, judged on its own. */
  semantic?: {
    /** Position in the semantic ranking; null when it did not rank it. */
    rank: number | null;
    eligible: boolean;
    /** Why semantic set it aside, when it ranked it and it fell short. */
    rejection?: "similarity-below-threshold";
    /** Verbatim offsets in chunk.text of the sentence closest to the question. */
    closest?: { start: number; end: number };
  };
  /** 1-based position after reciprocal rank fusion. */
  fusedRank?: number;
}

/**
 * Decided in the engine, never inferred from the copy. Absent on answers saved
 * before it existed.
 */
export type ResultKind =
  | "passages"
  | "clarify-meaning"
  | "clarify-date"
  | "no-match"
  | "list"
  | "command";

export interface Answer {
  text: string;
  sources: ScoredChunk[];
  trace: Trace;
  /* Every field below is optional: saved conversations hold answers written
     before they existed, and those must still render. */
  kind?: ResultKind;
  request?: StructuredRequest;
  decisions?: CandidateDecision[];
  limitations?: string[];
  /** The applied date interval, for display. */
  interval?: string;
  /** The Explore scope this question can be seen across time in (AI 04). */
  explore?: ExploreScope;
  /** Which providers ranked this answer (AI 05). Absent: keyword only. */
  retrieval?: AnswerRetrieval;
}

/**
 * How an answer was ranked through the provider seam (AI 05 D8). An answer
 * without it is a keyword answer, as every answer saved before AI 05 is.
 */
export interface AnswerRetrieval {
  /** "semantic-only" is an evaluation candidate; the app never ships it. */
  mode: "keyword" | "hybrid" | "semantic-only";
  /** Why semantic did not take part, when it was on. */
  fallback?: "timeout" | "starting" | "paused" | "unavailable" | "stale";
  /** Versioned policy ids, e.g. "keyword-tfidf@1". */
  policies: string[];
  embedderId?: string;
  coverage?: { indexed: number; eligible: number };
  /** Which provider made the leading passage eligible. */
  lead?: "keyword" | "semantic" | "both";
}

/** One comparison period, as typed: inclusive "YYYY-MM-DD" days. */
export interface ExplorePeriod {
  from: string | null;
  to: string | null;
}

/**
 * Everything an Explore view was computed from (AI 04 D4). Plain data: it is
 * the URL, and it is saved with an answer, so a saved scope reruns exactly.
 */
export interface ExploreScope {
  topic: string;
  /** "YYYY-MM-DD", inclusive. */
  from: string | null;
  /** "YYYY-MM-DD", inclusive as typed. */
  to: string | null;
  basis: DateBasis;
  /** Sorted, unique. Matched any-of. */
  tags: string[];
  /** Book ids, sorted, unique. Matched any-of. */
  collections: string[];
  /** IANA. */
  timeZone: string;
  /** ISO of the clock captured when the scope was applied. */
  capturedNow: string;
  compare: { a: ExplorePeriod; b: ExplorePeriod } | null;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  answer?: Answer;
  createdAt: string;
}

/**
 * One chat thread. `title` is the user's first prompt, stored verbatim rather
 * than derived at render: there is no model here to name a thread, and
 * inventing text would break the one promise the product makes. Storing it
 * also keeps the name stable if the messages are ever trimmed.
 *
 * A conversation only exists once it has a message. Clicking "Ask" puts
 * the user in a draft that has no record, so the rail never fills with empty
 * threads.
 */
export interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
  /**
   * The workspace this thread belongs to. Stamped by the scoped store on
   * write and used to exclude a record that was copied into the wrong
   * workspace. Absent on threads written before workspaces existed.
   */
  workspaceId?: string;
}

/**
 * An ordered sequence of existing notes, read as chapters.
 *
 * The book holds note ids and the notes hold nothing about the book. Order is
 * a relationship between chapters, not a property of any one chapter. Storing a
 * position in each note's front matter would make reordering fifteen chapters a
 * fifteen file write that can fail halfway and leave the library in a state
 * nobody can reason about. One book is one file and one atomic write, so adding
 * or reordering a book never rewrites any of the archive notes.
 *
 * The accepted cost is that a chapterId can point at a note deleted by hand
 * outside the app. A dangling id is rendered as a missing chapter, never a
 * crash.
 */
/** Where a story begins within a book's single flat run of chapters. */
export interface StoryMark {
  /** The chapter that opens the story. */
  startsAt: string;
  title: string;
}

export interface Book {
  id: string;
  title: string;
  /** Note ids, in reading order. The order IS the book. */
  chapterIds: string[];
  /**
   * Chapters that take no number: a prologue, an interlude, an epilogue.
   * Numbering counts only the chapters outside this set, so front matter
   * cannot consume chapter one and an epilogue costs nothing at the end.
   *
   * Held on the book rather than the note, for the same reason the order is:
   * the same note can be a prologue in one book and chapter three in another.
   * Optional, because books written before numbering existed do not have it.
   */
  unnumberedIds?: string[];
  /**
   * Where each story begins, for a book that collects several of them.
   * Numbering restarts at one with every story, so an anthology has as many
   * chapter ones as it has stories.
   *
   * A story is marked by the chapter that opens it rather than by listing
   * what it holds. That makes a story contiguous by construction: there is no
   * arrangement of this data that interleaves two of them, which is a thing a
   * book cannot be.
   */
  stories?: StoryMark[];
  createdAt: string;
  updatedAt: string;
}
