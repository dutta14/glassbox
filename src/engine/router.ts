import type {
  Answer,
  Book,
  CandidateDecision,
  DateProblem,
  IntentName,
  Note,
  ResultKind,
  ScoredChunk,
  StructuredRequest,
} from "../types";
import { buildIndex, searchTerms, type TfIdfIndex } from "./tfidf";
import { displayTerms, stem, tokenize } from "./tokenize";
import { COPY } from "./copy";
import { systemClock, type Clock } from "./clock";
import {
  DATE_BASIS,
  describeInterval,
  interpret,
  type RequestScope,
  type RequestVocabulary,
} from "./request";
import { decide, eligibleByNote, excerptOf, GATE, POOL_SIZE } from "./select";
import { basisTimeOf, type RecordLookup } from "./dates";
import { exploreOffer } from "./exploreOffer";
import { EXCLUDED_TAGS } from "../provenance/evidence";
import type { AuthorshipInfo } from "../provenance/types";

/** Authorship by note id, from the provenance store. A note without an entry is unknown. */
export type AuthorshipMap = ReadonlyMap<string, AuthorshipInfo>;

export {
  GATE,
  TIERS,
  POOL_SIZE,
  tierFor,
  passesGate,
  type ConfidenceTier,
} from "./select";

const formatDate = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

const systemZone = (): string =>
  Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * The date a note is measured by, or null when it is missing or unreadable.
 * A note whose source never said when it was written has no creation date to
 * measure, even though createdAt holds its import time; neither does an
 * import whose only date is a publication date (AI 04 D2).
 */
const basisTime = (
  note: Note,
  request: StructuredRequest,
  records?: RecordLookup,
): number | null =>
  basisTimeOf(
    note,
    request.date?.basis ?? DATE_BASIS,
    request.date?.timeZone ?? systemZone(),
    records,
  );

const listTitles = (
  notes: Note[],
  request: StructuredRequest,
  records?: RecordLookup,
): string =>
  notes
    .map((n) => {
      const t = basisTime(n, request, records);
      const date = t === null ? "" : formatDate(new Date(t).toISOString());
      return `${n.title.trim() || COPY.untitled} (${date})`;
    })
    .join("\n");

export interface AnswerParts {
  text: string;
  kind: ResultKind;
  intent: IntentName;
  reason: string;
  request: StructuredRequest;
  queryTerms?: string[];
  candidatesConsidered?: number;
  results?: ScoredChunk[];
  sources?: ScoredChunk[];
  decisions?: CandidateDecision[];
  /** Shown passages with no owner-authorship declaration, when the question
      claims the writing as the asker's own. */
  undeclared?: number;
}

/* First-person authorship: the asker is claiming the passages as their own,
   which is exactly what an archive cannot vouch for. */
export const SELF_ATTRIBUTION = /\b(?:I wrote|did I write|my own words)\b/i;

const limitationsFor = (
  request: StructuredRequest,
  undeclared = 0,
): string[] => {
  const lines: string[] = [
    COPY.keywordDisclaimer,
    COPY.poolLimit,
    COPY.authorshipLimit,
  ];
  if (request.date)
    lines.push(
      COPY.dateLimit(describeInterval(request.date), request.date.timeZone),
    );
  if (undeclared > 0) lines.push(COPY.selfAttributionLimit(undeclared));
  return lines;
};

/** What the clarify-date answer says, and the reason it records. */
const dateProblemCopy = ({
  phrase,
  reason,
}: DateProblem): { text: string; reason: string } => {
  if (reason === "future")
    return {
      text: COPY.clarifyDateFuture(phrase),
      reason: `"${phrase}" starts after the question was asked`,
    };
  if (reason === "inverted")
    return {
      text: COPY.clarifyDateInverted,
      reason: "From is after To",
    };
  return {
    text: COPY.clarifyDate(phrase),
    reason: `could not tell which dates "${phrase}" means`,
  };
};

export const answer = (parts: AnswerParts): Answer => {
  const sources = parts.sources ?? [];
  return {
    text: parts.text,
    sources,
    trace: {
      intent: parts.intent,
      confidence: sources[0]?.score ?? 0,
      queryTerms: parts.queryTerms ?? [],
      candidatesConsidered: parts.candidatesConsidered ?? 0,
      results: parts.results ?? sources,
      reason: parts.reason,
    },
    kind: parts.kind,
    request: parts.request,
    ...(parts.decisions ? { decisions: parts.decisions } : {}),
    limitations: limitationsFor(parts.request, parts.undeclared),
    ...(parts.request.date
      ? { interval: describeInterval(parts.request.date) }
      : {}),
  };
};

/**
 * The original tag that takes a note out of the answerable corpus. Kept as a
 * name for it; the full set, which adds the owner's own `no-ask`, is
 * EXCLUDED_TAGS.
 *
 * Some writing in the library was not written by the person who owns it. It is
 * kept, because it is part of the record, but this product answers by quoting
 * the user's own words back at them, and quoting a machine's words as though
 * they were theirs would be the worst thing it could do.
 */
export const EXCLUDED_TAG = "ai-generated";
export { EXCLUDED_TAGS };

/**
 * The notes a question may be answered from.
 *
 * Applied inside both route and createIndex rather than at the call site. The
 * router reads the note list directly for counts, tags and recency while the
 * index is built separately, so a filter applied to only one of them would let
 * the two disagree about what exists. Putting it here means there is no way to
 * assemble an answer that saw an excluded note.
 */
export const answerable = (notes: Note[]): Note[] =>
  notes.filter((note) => !note.tags.some((tag) => EXCLUDED_TAGS.has(tag)));

/** What else, besides the request, decides which notes are in scope. */
export interface ScopeOptions {
  /** Selected collections; a note in any of them is in. Empty: no filter. */
  collections?: readonly Book[];
  /** Import records, for typed dates (AI 04 D2). */
  records?: RecordLookup;
}

/** The tags a request selects, matched any-of. */
export const tagsOf = (request: StructuredRequest): readonly string[] =>
  request.tags ?? (request.tag !== null ? [request.tag] : []);

/**
 * The one note-eligibility function, for Ask and Explore alike (AI 04 D4):
 * answerable first, then any selected tag, then any selected collection, then
 * the half-open date interval on the declared basis. Every kind of filter is
 * conjunctive. A note with no usable date on the basis is outside any date
 * constraint, but stays in when there is none.
 */
export const inScope = (
  request: StructuredRequest,
  notes: readonly Note[],
  options: ScopeOptions = {},
): Note[] => {
  const date = request.date;
  const from = date?.from ? Date.parse(date.from) : null;
  const to = date?.to ? Date.parse(date.to) : null;
  const tags = tagsOf(request);
  const chapters =
    options.collections && options.collections.length > 0
      ? new Set(options.collections.flatMap((b) => b.chapterIds))
      : null;
  return answerable([...notes]).filter((note) => {
    if (tags.length > 0 && !tags.some((t) => note.tags.includes(t)))
      return false;
    if (chapters && !chapters.has(note.id)) return false;
    if (!date) return true;
    const t = basisTimeOf(note, date.basis, date.timeZone, options.records);
    if (t === null) return false;
    if (from !== null && t < from) return false;
    if (to !== null && t >= to) return false;
    return true;
  });
};

/** Every stemmed term a request searches for: its topic and its added meaning. */
export const searchTermsOf = (request: StructuredRequest): string[] => {
  const terms = [...request.topicTerms];
  const seen = new Set(terms);
  for (const term of tokenize(request.contextTerms.join(" "))) {
    if (seen.has(term)) continue;
    seen.add(term);
    terms.push(term);
  }
  return terms;
};

/**
 * Ranks only inside the request's scope. The scope is applied inside search,
 * before the top-k cut, so a note outside it never takes a pool slot.
 */
export const rankScoped = (
  request: StructuredRequest,
  notes: readonly Note[],
  index: TfIdfIndex,
  depth = POOL_SIZE,
  options: ScopeOptions = {},
): ScoredChunk[] => {
  const terms = searchTermsOf(request);
  const scoped =
    tagsOf(request).length > 0 ||
    request.date !== null ||
    (options.collections?.length ?? 0) > 0;
  const noteIds = scoped
    ? new Set(inScope(request, notes, options).map((n) => n.id))
    : undefined;
  return searchTerms(index, terms, depth, { noteIds });
};

/* Words that describe the list being asked for rather than its subject:
   "what did I write yesterday", "show me #work notes". When nothing else is
   left the question is a listing. They are only stripped to make that
   decision; the search itself keeps every word the tokenizer keeps. */
const FRAMING = new Set(
  tokenize(
    "write wrote written writing note notes noted anything something show list entries entry tagged tag post posts",
  ),
);

/* A question that asks for a reason. Term overlap can find a passage that
   mentions the same things; it cannot establish that the passage is the
   reason. */
export const EXPLANATION =
  /^\s*why\b|\bwhat made me\b|\bthe reason\b|\bhow come\b/i;

/** Runner-up scores within this share of the leader count as a tie. */
const TIE_SHARE = 0.8;

const sameTerms = (a: readonly string[], b: readonly string[]): boolean => {
  const sa = new Set(a);
  const sb = new Set(b);
  return sa.size === sb.size && [...sa].every((t) => sb.has(t));
};

/**
 * When to ask which meaning was intended instead of presenting a passage. A
 * heuristic, not a meaning detector: it catches the two cases lexical scores
 * cannot settle, and says nothing about the rest.
 */
export const needsMeaning = (
  request: StructuredRequest,
  eligible: readonly CandidateDecision[],
): boolean => {
  if (eligible.length === 0) return false;
  if (EXPLANATION.test(request.raw)) return true;
  const [leader, runnerUp] = eligible;
  return (
    runnerUp !== undefined &&
    runnerUp.chunk.score >= TIE_SHARE * leader.chunk.score &&
    sameTerms(leader.chunk.matchedTerms, runnerUp.chunk.matchedTerms)
  );
};

export const meaningTermsOf = (
  decision: CandidateDecision,
  request: StructuredRequest,
  index: TfIdfIndex,
): string[] => {
  const excerpt = excerptOf(decision.chunk.text, decision.chunk.matchedTerms);
  const taken = new Set(searchTermsOf(request));
  const picked: { word: string; idf: number; at: number }[] = [];
  const seen = new Set<string>();
  displayTerms(excerpt.text).forEach((word, at) => {
    const s = stem(word);
    if (taken.has(s) || seen.has(s) || /^\d+$/.test(word)) return;
    seen.add(s);
    picked.push({ word, idf: index.idf.get(s) ?? 0, at });
  });
  return picked
    .sort((a, b) => b.idf - a.idf || a.at - b.at)
    .slice(0, 3)
    .map((p) => p.word);
};

const notFoundReason = (top: ScoredChunk | undefined): string => {
  if (!top) return "no passage shared any content word with the query";
  if (top.coverage < GATE.minCoverage) {
    return `best passage matched only ${Math.round(top.coverage * 100)}% of your words, below the ${Math.round(
      GATE.minCoverage * 100,
    )}% needed`;
  }
  return `best passage scored ${top.score.toFixed(2)}, below the ${GATE.minScore} threshold`;
};

const SHOWN = 3;

/** Records declared authorship on each decision. Never filters by it. */
export const withAuthorship = (
  decisions: CandidateDecision[],
  authorship: AuthorshipMap | undefined,
): CandidateDecision[] =>
  authorship
    ? decisions.map((d) => ({
        ...d,
        authorship: authorship.get(d.chunk.noteId)?.classification ?? "unknown",
      }))
    : decisions;

/** Runs a structured request. Pure: everything it reads is passed in. */
export const execute = (
  request: StructuredRequest,
  notes: Note[],
  index: TfIdfIndex,
  authorship?: AuthorshipMap,
  records?: RecordLookup,
): Answer => {
  const corpus = answerable(notes);

  if (request.command === "greeting")
    return answer({
      text: COPY.greeting,
      kind: "command",
      intent: "greeting",
      reason: "matched a greeting",
      request,
    });
  if (request.command === "help")
    return answer({
      text: COPY.help,
      kind: "command",
      intent: "help",
      reason: "asked for help",
      request,
    });
  if (request.command === "count") {
    const n = corpus.length;
    return answer({
      text: n === 1 ? COPY.countOne : COPY.count(n),
      kind: "command",
      intent: "count",
      reason: "counted notes directly, no retrieval needed",
      request,
    });
  }

  /* Nothing is searched. An unclear date is never treated as no date, which
     would quietly widen the question to every note ever written. */
  if (request.dateProblem)
    return answer({
      ...dateProblemCopy(request.dateProblem),
      kind: "clarify-date",
      intent: "search",
      request,
      queryTerms: request.topicTerms,
    });

  const terms = searchTermsOf(request);
  const subject = terms.filter((t) => !FRAMING.has(t));
  const scoped = request.tag !== null || request.date !== null;

  if (scoped && subject.length === 0) {
    const listed = inScope(request, corpus, { records }).sort(
      (a, b) =>
        (basisTime(b, request, records) ?? -Infinity) -
        (basisTime(a, request, records) ?? -Infinity),
    );
    const tag = request.tag;
    const empty =
      tag !== null && request.date === null
        ? COPY.tagEmpty(tag)
        : COPY.recentEmpty;
    const filters = [
      ...(tag !== null ? [`by tag #${tag}`] : []),
      ...(request.date ? [`created ${describeInterval(request.date)}`] : []),
    ];
    return answer({
      text: listed.length === 0 ? empty : listTitles(listed, request, records),
      kind: "list",
      intent: tag !== null ? "tag" : "recent",
      reason: `filtered notes ${filters.join(" and ")}`,
      request,
      candidatesConsidered: corpus.length,
    });
  }

  if (terms.length === 0)
    return answer({
      text: COPY.unknown,
      kind: "no-match",
      intent: "unknown",
      reason: "no content words in query after removing common words",
      request,
    });

  const results = rankScoped(request, corpus, index, POOL_SIZE, { records });
  const decisions = withAuthorship(decide(results), authorship);
  const eligible = eligibleByNote(decisions, SHOWN);
  const base = {
    request,
    queryTerms: terms,
    candidatesConsidered: index.size,
    results,
  };

  if (eligible.length === 0)
    return answer({
      ...base,
      text: COPY.notFound,
      kind: "no-match",
      intent: "search",
      reason: notFoundReason(results[0]),
      decisions,
    });

  const withMeaning = decisions.map((d) =>
    d.eligible ? { ...d, meaningTerms: meaningTermsOf(d, request, index) } : d,
  );
  const undeclared =
    authorship && SELF_ATTRIBUTION.test(request.raw)
      ? eligible.filter((d) => d.authorship !== "owner").length
      : 0;

  /* Shown as candidates, never as the answer: sources stays empty, so
     nothing downstream can mistake one of them for a supported reply. */
  if (needsMeaning(request, eligible))
    return answer({
      ...base,
      text: COPY.clarifyHeading,
      kind: "clarify-meaning",
      intent: "search",
      reason: EXPLANATION.test(request.raw)
        ? "the question asks for a reason, which shared terms cannot establish"
        : "passages from different notes share the same words with similar strength",
      decisions: withMeaning,
      undeclared,
    });

  // The answer IS the passage. No connector prose is added, because any sentence
  // the user did not write is a sentence this product could be wrong about.
  const sources = eligible.map((d) => d.chunk);
  return answer({
    ...base,
    text: sources[0].text,
    kind: "passages",
    intent: "search",
    reason:
      eligible[0].rank === 1
        ? "quoted the highest scoring eligible passage"
        : `quoted the first eligible passage, rank ${eligible[0].rank}; higher ranks failed the gate`,
    sources,
    decisions: withMeaning,
    undeclared,
  });
};

/**
 * Interprets and runs one question. The clock is captured once per request so
 * every date bound in it agrees. A bare Date is still accepted and read in the
 * system time zone, so existing callers keep compiling.
 */
export const route = (
  raw: string,
  notes: Note[],
  index: TfIdfIndex,
  clock: Clock | Date = systemClock(),
  scope?: RequestScope,
  authorship?: AuthorshipMap,
  records?: RecordLookup,
): Answer => {
  const resolved = clock instanceof Date ? systemClock(clock) : clock;
  const request = interpret(raw, resolved, scope, vocabularyOf(notes));
  const result = execute(request, notes, index, authorship, records);
  /* Offered, never followed: Ask's own answer is the same either way. */
  const explore = request.dateProblem ? null : exploreOffer(request, resolved);
  return explore ? { ...result, explore } : result;
};

/** The tags prose may name: those the answerable notes carry. */
export const vocabularyOf = (notes: readonly Note[]): RequestVocabulary => {
  const tags = new Set<string>();
  for (const note of answerable([...notes]))
    for (const tag of note.tags) tags.add(tag);
  return { tags };
};

/** Without an authorship map every chunk is indexed at metaRevision 0. */
export const createIndex = (
  notes: Note[],
  authorship?: AuthorshipMap,
): TfIdfIndex =>
  buildIndex(answerable(notes), (id) => authorship?.get(id)?.metaRevision ?? 0);
