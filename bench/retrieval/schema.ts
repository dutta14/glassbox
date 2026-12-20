/**
 * The retrieval evaluation's data contracts and their runtime validation.
 *
 * `SCHEMA_VERSION` is bumped only when an existing field changes meaning, as
 * in the editor benchmark. Later adapters (BM25, dense, synthesis) add rows
 * without redefining the ones here.
 */
export const SCHEMA_VERSION = 1;

export const CATEGORIES = [
  "answerable",
  "unanswerable",
  "ambiguous",
  "temporal",
  "paraphrase",
  "overlap-trap",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const ANSWERABILITY = [
  "answerable",
  "unanswerable",
  "ambiguous",
] as const;
export type Answerability = (typeof ANSWERABILITY)[number];

export const PARTITIONS = ["dev", "heldout"] as const;
export type Partition = (typeof PARTITIONS)[number];

/** 2 directly answers, 1 related, 0 (or absent) otherwise. */
export type Grade = 0 | 1 | 2;

/** Every fixture states its licence and who wrote it, and when. */
export interface Attribution {
  licence: string;
  author: string;
  date: string;
}

export type FixtureKind = "note" | "queries" | "judgments";

export interface FixtureEntry extends Attribution {
  id: string;
  kind: FixtureKind;
  /** Relative to bench/retrieval/. */
  path: string;
  provenance: string;
  permittedUses: string[];
}

export interface DateSemantics {
  /** The fixed instant every run treats as now. */
  now: string;
  timezone: "UTC";
  description: string;
}

export interface QueryIndexEntry {
  id: string;
  category: Category;
  partition: Partition;
  family: string;
  answerability: Answerability;
  dateSemantics: string | null;
}

export type DistributionStatus = "Blocked" | "Approved";

export interface Manifest {
  schemaVersion: 1;
  name: string;
  version: string;
  language: string;
  description: string;
  dateSemantics: DateSemantics;
  runner: {
    repeats: number;
    /** Null for deterministic adapters; stochastic adapters record theirs. */
    seeds: number[] | null;
    /** How many ranked chunks an adapter is asked for. */
    rankDepth: number;
  };
  distribution: {
    publicRelease: { status: DistributionStatus; reason: string };
  };
  partitions: Record<Partition, { path: string; count: number }>;
  fixtures: FixtureEntry[];
  /**
   * The membership index: ids, category, partition, family, answerability and
   * date semantics. Question text and relevance labels live in the partition
   * files, so a development run never parses held-out labels.
   */
  queries: QueryIndexEntry[];
}

export interface QueryCase {
  id: string;
  text: string;
  category: Category;
  family: string;
  answerability: Answerability;
  /** Note id to grade. Unlisted notes are grade 0. */
  relevance: Record<string, Grade>;
  dateSemantics: string | null;
  comment?: string;
}

export interface QueryFile extends Attribution {
  schemaVersion: 1;
  partition: Partition;
  queries: QueryCase[];
}

export const SUPPORT_LABELS = ["supported", "partial", "unsupported"] as const;
export type SupportLabel = (typeof SUPPORT_LABELS)[number];

export const FIDELITY_LABELS = ["exact", "altered", "unresolvable"] as const;
export type FidelityLabel = (typeof FIDELITY_LABELS)[number];

/**
 * One human judgment of one selected passage for one case. The three axes are
 * separate (RUBRIC.md). Only an adjudicated judgment counts.
 */
export interface Judgment {
  caseId: string;
  noteId: string;
  chunkId: string;
  rater: string;
  date: string;
  relevance: Grade;
  provenanceFidelity: FidelityLabel;
  support: SupportLabel;
  disputed: boolean;
  adjudicated: boolean;
  adjudication: {
    by: string;
    date: string;
    support: SupportLabel;
    note: string;
  } | null;
  comment: string;
}

export interface JudgmentFile extends Attribution {
  schemaVersion: 1;
  rubric: string;
  judgments: Judgment[];
}

export interface ExposureEntry {
  at: string;
  partition: "heldout";
  who: string;
  command: string;
  commit: string;
}

export interface ExposureLog {
  schemaVersion: 1;
  description: string;
  entries: ExposureEntry[];
}

/** A file that failed validation. The message names the file and the field. */
export class ValidationError extends Error {}

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const fail = (where: string, message: string): never => {
  throw new ValidationError(`${where}: ${message}`);
};

const objectAt = (value: unknown, where: string): JsonObject =>
  isObject(value) ? value : fail(where, "expected an object");

const stringAt = (obj: JsonObject, key: string, where: string): string => {
  const value = obj[key];
  return typeof value === "string" && value.trim() !== ""
    ? value
    : fail(where, `"${key}" must be a non-empty string`);
};

const nullableStringAt = (
  obj: JsonObject,
  key: string,
  where: string,
): string | null => {
  const value = obj[key];
  if (value === null || value === undefined) return null;
  return typeof value === "string"
    ? value
    : fail(where, `"${key}" must be a string or null`);
};

const numberAt = (obj: JsonObject, key: string, where: string): number => {
  const value = obj[key];
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : fail(where, `"${key}" must be a number`);
};

const booleanAt = (obj: JsonObject, key: string, where: string): boolean => {
  const value = obj[key];
  return typeof value === "boolean"
    ? value
    : fail(where, `"${key}" must be true or false`);
};

const arrayAt = (obj: JsonObject, key: string, where: string): Json[] => {
  const value = obj[key];
  return Array.isArray(value) ? value : fail(where, `"${key}" must be a list`);
};

const oneOf = <T extends string>(
  allowed: readonly T[],
  obj: JsonObject,
  key: string,
  where: string,
): T => {
  const value = obj[key];
  const match = allowed.find((a) => a === value);
  return match !== undefined
    ? match
    : fail(where, `"${key}" must be one of ${allowed.join(", ")}`);
};

const gradeOf = (value: Json, where: string): Grade =>
  value === 0 || value === 1 || value === 2
    ? value
    : fail(where, "a grade must be 0, 1 or 2");

const schemaVersionAt = (obj: JsonObject, where: string): 1 =>
  obj.schemaVersion === SCHEMA_VERSION
    ? SCHEMA_VERSION
    : fail(where, `"schemaVersion" must be ${SCHEMA_VERSION}`);

/**
 * Attribution is read leniently here (missing fields become "") so the
 * licence check can name every missing field with an actionable message
 * rather than stopping at the first.
 */
const attributionOf = (obj: JsonObject): Attribution => ({
  licence: typeof obj.licence === "string" ? obj.licence.trim() : "",
  author: typeof obj.author === "string" ? obj.author.trim() : "",
  date: typeof obj.date === "string" ? obj.date.trim() : "",
});

const parseJson = (raw: string, where: string): Json => {
  try {
    return JSON.parse(raw) as Json;
  } catch (error) {
    return fail(
      where,
      `not valid JSON (${error instanceof Error ? error.message : String(error)})`,
    );
  }
};

const uniqueIds = (ids: readonly string[], where: string): void => {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) fail(where, `duplicate id "${id}"`);
    seen.add(id);
  }
};

export const parseManifest = (raw: string, where: string): Manifest => {
  const obj = objectAt(parseJson(raw, where), where);
  const dates = objectAt(obj.dateSemantics, `${where} dateSemantics`);
  const now = stringAt(dates, "now", `${where} dateSemantics`);
  if (Number.isNaN(new Date(now).getTime())) {
    fail(where, `dateSemantics.now "${now}" is not a date`);
  }
  if (dates.timezone !== "UTC") {
    fail(where, 'dateSemantics.timezone must be "UTC"');
  }
  const runner = objectAt(obj.runner, `${where} runner`);
  const seeds = runner.seeds;
  const distribution = objectAt(obj.distribution, `${where} distribution`);
  const publicRelease = objectAt(
    distribution.publicRelease,
    `${where} distribution.publicRelease`,
  );
  const partitionsObj = objectAt(obj.partitions, `${where} partitions`);
  const partition = (name: Partition) => {
    const p = objectAt(partitionsObj[name], `${where} partitions.${name}`);
    return {
      path: stringAt(p, "path", `${where} partitions.${name}`),
      count: numberAt(p, "count", `${where} partitions.${name}`),
    };
  };

  const fixtures = arrayAt(obj, "fixtures", where).map((f, i) => {
    const at = `${where} fixtures[${i}]`;
    const entry = objectAt(f, at);
    return {
      ...attributionOf(entry),
      id: stringAt(entry, "id", at),
      kind: oneOf(["note", "queries", "judgments"], entry, "kind", at),
      path: stringAt(entry, "path", at),
      provenance: typeof entry.provenance === "string" ? entry.provenance : "",
      permittedUses: Array.isArray(entry.permittedUses)
        ? entry.permittedUses.filter((u): u is string => typeof u === "string")
        : [],
    } satisfies FixtureEntry;
  });
  uniqueIds(
    fixtures.map((f) => f.id),
    `${where} fixtures`,
  );

  const queries = arrayAt(obj, "queries", where).map((q, i) => {
    const at = `${where} queries[${i}]`;
    const entry = objectAt(q, at);
    return {
      id: stringAt(entry, "id", at),
      category: oneOf(CATEGORIES, entry, "category", at),
      partition: oneOf(PARTITIONS, entry, "partition", at),
      family: stringAt(entry, "family", at),
      answerability: oneOf(ANSWERABILITY, entry, "answerability", at),
      dateSemantics: nullableStringAt(entry, "dateSemantics", at),
    } satisfies QueryIndexEntry;
  });
  uniqueIds(
    queries.map((q) => q.id),
    `${where} queries`,
  );

  return {
    schemaVersion: schemaVersionAt(obj, where),
    name: stringAt(obj, "name", where),
    version: stringAt(obj, "version", where),
    language: stringAt(obj, "language", where),
    description: stringAt(obj, "description", where),
    dateSemantics: {
      now,
      timezone: "UTC",
      description: stringAt(dates, "description", `${where} dateSemantics`),
    },
    runner: {
      repeats: numberAt(runner, "repeats", `${where} runner`),
      seeds:
        seeds === null || seeds === undefined
          ? null
          : Array.isArray(seeds) && seeds.every((s) => typeof s === "number")
            ? seeds.filter((s): s is number => typeof s === "number")
            : fail(where, "runner.seeds must be null or a list of numbers"),
      rankDepth: numberAt(runner, "rankDepth", `${where} runner`),
    },
    distribution: {
      publicRelease: {
        status: oneOf(
          ["Blocked", "Approved"],
          publicRelease,
          "status",
          `${where} distribution.publicRelease`,
        ),
        reason: stringAt(
          publicRelease,
          "reason",
          `${where} distribution.publicRelease`,
        ),
      },
    },
    partitions: { dev: partition("dev"), heldout: partition("heldout") },
    fixtures,
    queries,
  };
};

const parseCase = (value: Json, where: string): QueryCase => {
  const obj = objectAt(value, where);
  const relevanceObj = objectAt(obj.relevance, `${where} relevance`);
  const relevance: Record<string, Grade> = {};
  for (const [noteId, grade] of Object.entries(relevanceObj)) {
    relevance[noteId] = gradeOf(grade, `${where} relevance.${noteId}`);
  }
  const comment = obj.comment;
  return {
    id: stringAt(obj, "id", where),
    text: stringAt(obj, "text", where),
    category: oneOf(CATEGORIES, obj, "category", where),
    family: stringAt(obj, "family", where),
    answerability: oneOf(ANSWERABILITY, obj, "answerability", where),
    relevance,
    dateSemantics: nullableStringAt(obj, "dateSemantics", where),
    ...(typeof comment === "string" ? { comment } : {}),
  };
};

export const parseQueryFile = (raw: string, where: string): QueryFile => {
  const obj = objectAt(parseJson(raw, where), where);
  const queries = arrayAt(obj, "queries", where).map((q, i) =>
    parseCase(q, `${where} queries[${i}]`),
  );
  uniqueIds(
    queries.map((q) => q.id),
    `${where} queries`,
  );
  return {
    ...attributionOf(obj),
    schemaVersion: schemaVersionAt(obj, where),
    partition: oneOf(PARTITIONS, obj, "partition", where),
    queries,
  };
};

export const parseJudgmentFile = (raw: string, where: string): JudgmentFile => {
  const obj = objectAt(parseJson(raw, where), where);
  const judgments = arrayAt(obj, "judgments", where).map((j, i): Judgment => {
    const at = `${where} judgments[${i}]`;
    const entry = objectAt(j, at);
    const adjudicated = booleanAt(entry, "adjudicated", at);
    const adj = entry.adjudication;
    const adjudication =
      adj === null || adj === undefined
        ? null
        : (() => {
            const a = objectAt(adj, `${at} adjudication`);
            return {
              by: stringAt(a, "by", `${at} adjudication`),
              date: stringAt(a, "date", `${at} adjudication`),
              support: oneOf(
                SUPPORT_LABELS,
                a,
                "support",
                `${at} adjudication`,
              ),
              note: typeof a.note === "string" ? a.note : "",
            };
          })();
    if (adjudicated && adjudication === null) {
      fail(at, "adjudicated is true but there is no adjudication record");
    }
    if (!adjudicated && adjudication !== null) {
      fail(at, "an adjudication record is present but adjudicated is false");
    }
    return {
      caseId: stringAt(entry, "caseId", at),
      noteId: stringAt(entry, "noteId", at),
      chunkId: stringAt(entry, "chunkId", at),
      rater: stringAt(entry, "rater", at),
      date: stringAt(entry, "date", at),
      relevance: gradeOf(entry.relevance ?? null, `${at} relevance`),
      provenanceFidelity: oneOf(
        FIDELITY_LABELS,
        entry,
        "provenanceFidelity",
        at,
      ),
      support: oneOf(SUPPORT_LABELS, entry, "support", at),
      disputed: booleanAt(entry, "disputed", at),
      adjudicated,
      adjudication,
      comment: typeof entry.comment === "string" ? entry.comment : "",
    };
  });
  return {
    ...attributionOf(obj),
    schemaVersion: schemaVersionAt(obj, where),
    rubric: stringAt(obj, "rubric", where),
    judgments,
  };
};

export const parseExposureLog = (raw: string, where: string): ExposureLog => {
  const obj = objectAt(parseJson(raw, where), where);
  return {
    schemaVersion: schemaVersionAt(obj, where),
    description: stringAt(obj, "description", where),
    entries: arrayAt(obj, "entries", where).map((e, i) => {
      const at = `${where} entries[${i}]`;
      const entry = objectAt(e, at);
      if (entry.partition !== "heldout") {
        fail(at, '"partition" must be "heldout"');
      }
      return {
        at: stringAt(entry, "at", at),
        partition: "heldout",
        who: stringAt(entry, "who", at),
        command: stringAt(entry, "command", at),
        commit: stringAt(entry, "commit", at),
      };
    }),
  };
};
