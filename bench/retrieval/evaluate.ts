import type { Note } from "../../src/types.ts";
import type { RetrievalAdapter, Selection } from "./adapter.ts";
import { checkCitation, type CitationCheck } from "./citations.ts";
import type {
  Answerability,
  Category,
  Grade,
  Judgment,
  QueryCase,
  SupportLabel,
} from "./schema.ts";
import {
  classifyCase,
  TOP_K,
  type AnswerKind,
  type FailureLabel,
  type SupportStatus,
} from "./taxonomy.ts";

export interface ListedResult {
  noteId: string;
  /** `<noteId>#title`: a listed note is cited by its title. */
  key: string;
  grade: Grade;
  /** Synthetic fixture text only. */
  quote: string;
  citation: CitationCheck;
}

export interface CaseResult {
  id: string;
  category: Category;
  family: string;
  answerability: Answerability;
  route: string;
  refused: boolean;
  /** The first five notes of the ranking, de-duplicated by note. */
  topNotes: string[];
  /** 1-based rank of the first grade-2 note among de-duplicated notes. */
  firstRelevantRank: number | null;
  relevantInTop5: boolean;
  /** Null when refused. */
  answerKind: AnswerKind | null;
  /** The passage presented, for a passage answer. */
  selected: {
    noteId: string;
    /** The chunk id. */
    key: string;
    grade: Grade;
    /** Synthetic fixture text only. */
    quote: string;
  } | null;
  /** Every note presented, for a list answer; empty otherwise. */
  listed: ListedResult[];
  /**
   * What a judgment must name to rate this answer: the passage's chunk id,
   * or `list:<noteId>,<noteId>,…` for a list.
   */
  answerKey: string | null;
  /** The passage's grade, or the best grade among listed notes. */
  answerGrade: Grade | null;
  /** For a list, valid only when every listed citation is valid. */
  citation: CitationCheck | null;
  support: SupportStatus;
  /** The judgment's draft label when it is not adjudicated. */
  draftSupport: SupportLabel | null;
  /**
   * Answerable, answered, a grade-2 note in the top five, valid citations and
   * an answer graded above 0: everything but human support is in place.
   */
  supportCandidate: boolean;
  /** A support candidate adjudicated supported. */
  supportedRetrieved: boolean;
  label: FailureLabel | null;
  reason: string;
}

export const selectionKey = (selection: Selection): string =>
  selection.chunkId ?? `${selection.noteId}#title`;

export const listKey = (listed: readonly Selection[]): string =>
  `list:${listed.map((l) => l.noteId).join(",")}`;

const combinedCitation = (checks: readonly CitationCheck[]): CitationCheck =>
  checks.find((c) => !c.valid) ?? { valid: true, problem: null };

const maxGrade = (grades: readonly Grade[]): Grade =>
  grades.includes(2) ? 2 : grades.includes(1) ? 1 : 0;

export const gradeFor = (c: QueryCase, noteId: string): Grade =>
  c.relevance[noteId] ?? 0;

const dedupeNotes = (ids: readonly string[]): string[] => [...new Set(ids)];

export interface EvaluateInput {
  cases: readonly QueryCase[];
  notes: readonly Note[];
  adapter: RetrievalAdapter;
  now: Date;
  rankDepth: number;
  judgments: readonly Judgment[];
}

export const evaluateCases = (input: EvaluateInput): CaseResult[] => {
  const notesById = new Map(input.notes.map((n) => [n.id, n]));
  const judgmentFor = (caseId: string, key: string): Judgment | undefined =>
    input.judgments.find((j) => j.caseId === caseId && j.chunkId === key);
  const corpus = { notes: input.notes, rankDepth: input.rankDepth };

  return input.cases.map((c): CaseResult => {
    const r = input.adapter.retrieve(c.text, corpus, input.now);
    const rankedNotes = dedupeNotes(r.ranked.map((x) => x.noteId));
    const firstIndex = rankedNotes.findIndex((id) => gradeFor(c, id) === 2);
    const firstRelevantRank = firstIndex === -1 ? null : firstIndex + 1;
    const relevantInTop5 =
      firstRelevantRank !== null && firstRelevantRank <= TOP_K;

    const passage = r.refused ? null : r.selected;
    const list = r.refused || passage !== null ? [] : r.listed;
    const answerKind: AnswerKind | null =
      passage !== null ? "passage" : list.length > 0 ? "list" : null;
    const refused = answerKind === null;

    const listed = list.map((l): ListedResult => ({
      noteId: l.noteId,
      key: selectionKey(l),
      grade: gradeFor(c, l.noteId),
      quote: l.quote,
      citation: checkCitation(l, notesById),
    }));
    const answerKey = passage
      ? selectionKey(passage)
      : listed.length > 0
        ? listKey(list)
        : null;
    const citation = passage
      ? checkCitation(passage, notesById)
      : listed.length > 0
        ? combinedCitation(listed.map((l) => l.citation))
        : null;
    const answerGrade: Grade | null = passage
      ? gradeFor(c, passage.noteId)
      : listed.length > 0
        ? maxGrade(listed.map((l) => l.grade))
        : null;
    const judgment = answerKey ? judgmentFor(c.id, answerKey) : undefined;
    const support: SupportStatus = refused
      ? "not applicable"
      : judgment?.adjudicated && judgment.adjudication
        ? judgment.adjudication.support
        : "not adjudicated";

    const { label, reason } = classifyCase({
      answerability: c.answerability,
      refused,
      answerKind,
      selectedNoteId: passage
        ? passage.noteId
        : listed.length > 0
          ? listed.map((l) => l.noteId).join(", ")
          : null,
      selectedGrade: answerGrade,
      citation,
      support,
      firstRelevantRank,
    });
    const supportCandidate =
      c.answerability === "answerable" &&
      !refused &&
      relevantInTop5 &&
      citation?.valid === true &&
      answerGrade !== null &&
      answerGrade > 0;

    return {
      id: c.id,
      category: c.category,
      family: c.family,
      answerability: c.answerability,
      route: r.route,
      refused,
      topNotes: rankedNotes.slice(0, TOP_K),
      firstRelevantRank,
      relevantInTop5,
      answerKind,
      selected:
        passage && answerGrade !== null
          ? {
              noteId: passage.noteId,
              key: selectionKey(passage),
              grade: answerGrade,
              quote: passage.quote,
            }
          : null,
      listed,
      answerKey,
      answerGrade,
      citation,
      support,
      draftSupport: judgment && !judgment.adjudicated ? judgment.support : null,
      supportCandidate,
      supportedRetrieved: supportCandidate && support === "supported",
      label,
      reason,
    };
  });
};
