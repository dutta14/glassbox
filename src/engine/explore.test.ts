import { describe, expect, it } from "vitest";
import {
  defaultSplit,
  partition,
  periodLabel,
  runExplore,
  toRequest,
  type ExploreResult,
} from "./explore";
import { exploreOffer, exploreTopic } from "./exploreOffer";
import { createIndex, inScope, route, searchTermsOf } from "./router";
import { interpret } from "./request";
import { passesGate } from "./select";
import { searchTerms } from "./tfidf";
import type { Clock } from "./clock";
import type { Note } from "../types";
import type { RecordLookup } from "./dates";
import {
  BOUNDARY_NOTES,
  ids,
  lookup,
  note,
  record,
  scope,
  typed,
} from "./explore.fixtures";

/* Unrelated notes keep the topic's terms rare enough to score. */
const FILLER: Note[] = [
  note("f1", "sourdough starter and flour", "2020-05-01T12:00:00.000Z"),
  note("f2", "the bus was late again", "2020-05-02T12:00:00.000Z"),
  note("f3", "planting tomatoes in spring", "2020-05-03T12:00:00.000Z"),
  note("f4", "a long walk by the canal", "2020-05-04T12:00:00.000Z"),
];

const run = (
  notes: Note[],
  extra: Parameters<typeof scope>[0] = {},
  options: { records?: RecordLookup; view?: "dated" | "missing" } = {},
): ExploreResult => {
  const corpus = [...notes, ...FILLER];
  return runExplore({
    scope: scope(extra),
    notes: corpus,
    books: [],
    index: createIndex(corpus),
    ...options,
  });
};

const shown = (result: ExploreResult, group = 0): string[] =>
  result.groups[group].passages.map((p) => p.note.id);

describe("runExplore: what runs", () => {
  it("runs nothing without a topic", () => {
    const result = run(BOUNDARY_NOTES, { topic: "  " });
    expect(result.problem).toBe("no-topic");
    expect(result.groups).toEqual([]);
  });

  it("runs nothing for an inverted range, never falling back to no range", () => {
    const result = run(BOUNDARY_NOTES, {
      from: "2021-01-01",
      to: "2020-01-01",
    });
    expect(result.problem).toBe("invalid-date");
    expect(result.groups).toEqual([]);
  });

  it("lists every matching note, with no pool cut", () => {
    const many = Array.from({ length: 45 }, (_, i) =>
      note(
        `n${i}`,
        `lighthouse logbook entry ${i}`,
        "2020-06-01T12:00:00.000Z",
      ),
    );
    const result = run(many, { topic: "lighthouse logbook" });
    expect(result.groups[0].total).toBe(45);
    expect(result.groups[0].passages).toHaveLength(45);
  });

  it("applies the same gate as Ask to every passage, and no other", () => {
    const corpus = [...BOUNDARY_NOTES, ...FILLER];
    const index = createIndex(corpus);
    const result = runExplore({
      scope: scope(),
      notes: corpus,
      books: [],
      index,
    });
    const gated = new Set(
      searchTerms(index, searchTermsOf(toRequest(scope())), Infinity)
        .filter(passesGate)
        .map((c) => c.noteId),
    );
    expect(new Set(shown(result))).toEqual(gated);
    for (const p of result.groups[0].passages)
      expect(passesGate(p.chunk)).toBe(true);
  });
});

describe("runExplore: one passage per note", () => {
  const twice = note(
    "two",
    "lighthouse keeper\n\nlighthouse keeper logbook lighthouse\n\nlighthouse",
    "2020-06-01T12:00:00.000Z",
  );

  it("shows the best-scoring passage and counts the rest", () => {
    const result = run([twice], { topic: "lighthouse keeper logbook" });
    expect(shown(result)).toEqual(["two"]);
    const [p] = result.groups[0].passages;
    expect(p.chunk.text).toBe("lighthouse keeper logbook lighthouse");
    expect(p.moreInNote).toBeGreaterThan(0);
  });

  it("prefers the earliest passage between equal scores", () => {
    const same = note(
      "same",
      "lighthouse keeper\n\nlighthouse keeper",
      "2020-06-01T12:00:00.000Z",
    );
    const [p] = run([same], { topic: "lighthouse keeper" }).groups[0].passages;
    expect(p.chunk.position).toBe(0);
    expect(p.moreInNote).toBe(1);
  });
});

describe("runExplore: order", () => {
  const three = [
    note("c", "lighthouse", "2021-01-01T12:00:00.000Z"),
    note("a", "lighthouse", "2019-01-01T12:00:00.000Z"),
    note("b", "lighthouse", "2019-01-01T12:00:00.000Z"),
  ];

  it("orders a dated result oldest first, breaking ties by note id", () => {
    expect(shown(run(three, { from: "2018-01-01" }))).toEqual(["a", "b", "c"]);
  });

  it("orders an undated result by relevance, breaking ties by note id", () => {
    const result = run([
      note("z", "lighthouse lighthouse keeper", "2019-01-01T12:00:00.000Z"),
      ...three,
    ]);
    expect(result.dated).toBe(false);
    expect(shown(result)).toEqual(["a", "b", "c", "z"]);
  });
});

describe("runExplore: the D14 boundary fixtures", () => {
  const la = { timeZone: "America/Los_Angeles" };

  it("splits the Los Angeles year boundary between Dec 31 23:30 and Jan 1 00:00", () => {
    expect(
      shown(
        run(BOUNDARY_NOTES, { ...la, from: "2019-12-31", to: "2019-12-31" }),
      ),
    ).toEqual(["nye"]);
    expect(
      shown(
        run(BOUNDARY_NOTES, { ...la, from: "2020-01-01", to: "2020-01-01" }),
      ),
    ).toEqual(["ny"]);
  });

  it("finds the leap day alone on Feb 29, and leaves it out of a range ending Feb 28", () => {
    expect(
      shown(run(BOUNDARY_NOTES, { from: "2020-02-29", to: "2020-02-29" })),
    ).toEqual(["leap"]);
    expect(
      ids(
        run(BOUNDARY_NOTES, {
          from: "2020-02-01",
          to: "2020-02-28",
        }).groups[0].passages.map((p) => p.note),
      ),
    ).toEqual(["feb28"]);
  });

  it("keeps the whole 23-hour spring-forward day in Los Angeles, and only that day", () => {
    expect(
      ids(
        run(BOUNDARY_NOTES, {
          ...la,
          from: "2021-03-14",
          to: "2021-03-14",
        }).groups[0].passages.map((p) => p.note),
      ),
    ).toEqual(["spring-early", "spring-late"]);
  });

  it("keeps the whole 25-hour fall-back day in Los Angeles, and only that day", () => {
    expect(
      ids(
        run(BOUNDARY_NOTES, {
          ...la,
          from: "2021-11-07",
          to: "2021-11-07",
        }).groups[0].passages.map((p) => p.note),
      ),
    ).toEqual(["fall-early", "fall-late"]);
  });

  it("ends the Europe/London spring-forward day at 23:00 UTC", () => {
    expect(
      shown(
        run(BOUNDARY_NOTES, {
          timeZone: "Europe/London",
          from: "2021-03-28",
          to: "2021-03-28",
        }),
      ),
    ).toEqual(["london-late"]);
  });

  it("treats a basis alone as no filter at all", () => {
    const result = run(BOUNDARY_NOTES, { basis: "updated" });
    expect(result.dated).toBe(false);
    expect(result.groups[0].total).toBe(BOUNDARY_NOTES.length);
  });
});

describe("runExplore: dates that are missing", () => {
  const undated = note("u", "lighthouse fragment", "2026-01-10T12:00:00.000Z", {
    dateUnknown: true,
  });
  const dated = note("d", "lighthouse piece", "2020-06-01T12:00:00.000Z");

  it("never places an undated note in a dated group, and counts it", () => {
    const result = run([undated, dated], { from: "2019-01-01" });
    expect(shown(result)).toEqual(["d"]);
    expect(result.missing).toEqual({ count: 1, basis: "created" });
  });

  it("lists undated notes in the missing view, and only them", () => {
    const result = run(
      [undated, dated],
      { from: "2019-01-01" },
      { view: "missing" },
    );
    expect(result.groups.map((g) => g.id)).toEqual(["missing"]);
    expect(shown(result)).toEqual(["u"]);
  });

  it("keeps undated notes without a date constraint, shown as Unknown", () => {
    const result = run([undated, dated]);
    expect(new Set(shown(result))).toEqual(new Set(["u", "d"]));
    expect(result.groups[0].passages.find((p) => p.note.id === "u")?.date).toBe(
      null,
    );
    expect(result.missing.count).toBe(0);
  });

  it("puts every topic-matching note in exactly one of in range, out of range or missing", () => {
    const entries = [
      { id: "in", time: Date.parse("2020-06-01T00:00Z") },
      { id: "before", time: Date.parse("2018-06-01T00:00Z") },
      { id: "end", time: Date.parse("2021-01-01T00:00Z") },
      { id: "none", time: null },
    ];
    const date = toRequest(
      scope({ from: "2019-01-01", to: "2020-12-31" }),
    ).date!;
    const parts = partition(entries, date);
    expect(parts.inRange.map((e) => e.id)).toEqual(["in"]);
    expect(parts.outOfRange.map((e) => e.id)).toEqual(["before", "end"]);
    expect(parts.missing.map((e) => e.id)).toEqual(["none"]);
  });
});

describe("runExplore: imported dates", () => {
  const imported = note("imp", "lighthouse memoir", "2021-06-01T10:00:00.000Z");
  const backdated = lookup(
    record("imp", "2021-06-01T10:00:00.000Z", [
      typed("created", "2017-03-05T08:00:00.000Z"),
    ]),
  );
  const publishedOnly = lookup(
    record("imp", "2021-06-01T10:00:00.000Z", [
      typed("published", "2018-04-02T12:00:00.000Z", "day"),
    ]),
  );

  it("places a backdated import in 2017 on Source created", () => {
    const result = run(
      [imported],
      { from: "2017-01-01", to: "2017-12-31" },
      { records: backdated },
    );
    expect(shown(result)).toEqual(["imp"]);
  });

  it("places a backdated import in 2021 on Last modified, from its import time", () => {
    const result = run(
      [imported],
      { basis: "updated", from: "2021-01-01", to: "2021-12-31" },
      { records: backdated },
    );
    expect(shown(result)).toEqual(["imp"]);
    expect(result.groups[0].passages[0].date?.origin).toBe("Import time");
  });

  it("never counts a published-only import as Source created", () => {
    const created = run(
      [imported],
      { from: "2018-01-01" },
      { records: publishedOnly },
    );
    expect(shown(created)).toEqual([]);
    expect(created.missing.count).toBe(1);
    const published = run(
      [imported],
      { basis: "published", from: "2018-01-01", to: "2018-12-31" },
      { records: publishedOnly },
    );
    expect(shown(published)).toEqual(["imp"]);
  });
});

describe("runExplore: scope", () => {
  it("never shows a note tagged ai-generated or no-ask", () => {
    const result = run([
      note("ok", "lighthouse", "2020-01-01T12:00:00.000Z"),
      note("ai", "lighthouse", "2020-01-01T12:00:00.000Z", {
        tags: ["ai-generated"],
      }),
      note("na", "lighthouse", "2020-01-01T12:00:00.000Z", {
        tags: ["no-ask"],
      }),
    ]);
    expect(shown(result)).toEqual(["ok"]);
  });

  it("matches any selected tag, together with the topic", () => {
    const result = run(
      [
        note("w", "lighthouse", "2020-01-01T12:00:00.000Z", { tags: ["work"] }),
        note("t", "lighthouse", "2020-01-01T12:00:00.000Z", {
          tags: ["travel"],
        }),
        note("x", "lighthouse", "2020-01-01T12:00:00.000Z"),
      ],
      { tags: ["travel", "work"] },
    );
    expect(ids(result.groups[0].passages.map((p) => p.note))).toEqual([
      "t",
      "w",
    ]);
  });

  it("names collections this workspace does not have, without failing", () => {
    expect(
      run(BOUNDARY_NOTES, { collections: ["gone"] }).unknownCollections,
    ).toEqual(["gone"]);
  });
});

describe("runExplore: compare periods", () => {
  const years = [
    note("y19", "lighthouse", "2019-06-01T12:00:00.000Z"),
    note("y20", "lighthouse", "2020-06-01T12:00:00.000Z"),
    note("y21", "lighthouse", "2021-06-01T12:00:00.000Z"),
  ];

  it("shows Period A then Period B, each oldest first", () => {
    const result = run(years, {
      compare: {
        a: { from: "2019-01-01", to: "2019-12-31" },
        b: { from: "2020-01-01", to: "2021-12-31" },
      },
    });
    expect(result.groups.map((g) => g.id)).toEqual(["a", "b"]);
    expect(shown(result, 0)).toEqual(["y19"]);
    expect(shown(result, 1)).toEqual(["y20", "y21"]);
    expect(result.overlap).toEqual({ overlaps: false, bounds: null, count: 0 });
  });

  it("discloses an overlap and marks the passages that appear in both", () => {
    const result = run(years, {
      compare: {
        a: { from: "2019-01-01", to: "2020-12-31" },
        b: { from: "2020-01-01", to: "2021-12-31" },
      },
    });
    expect(result.overlap).toEqual({
      overlaps: true,
      bounds: { from: "2020-01-01", to: "2020-12-31" },
      count: 1,
    });
    expect(
      result.groups[0].passages.find((p) => p.note.id === "y20")?.alsoIn,
    ).toBe("b");
    expect(
      result.groups[1].passages.find((p) => p.note.id === "y20")?.alsoIn,
    ).toBe("a");
  });

  it("asks for a date on an empty period and runs nothing in it", () => {
    const result = run(years, {
      compare: {
        a: { from: "2019-01-01", to: "2019-12-31" },
        b: { from: null, to: null },
      },
    });
    expect(result.groups[1]).toMatchObject({ problem: "needs-date", total: 0 });
  });

  it("splits whole years in half, the first half rounded up", () => {
    expect(defaultSplit({ from: "2019-01-01", to: "2021-12-31" })).toEqual({
      a: { from: "2019-01-01", to: "2020-12-31" },
      b: { from: "2021-01-01", to: "2021-12-31" },
    });
  });

  it("splits a span under two years by whole months", () => {
    expect(defaultSplit({ from: "2021-01-01", to: "2021-03-31" })).toEqual({
      a: { from: "2021-01-01", to: "2021-02-28" },
      b: { from: "2021-03-01", to: "2021-03-31" },
    });
  });

  it("starts both periods as the range when it cannot be split cleanly", () => {
    const bounds = { from: "2021-01-05", to: "2021-03-31" };
    expect(defaultSplit(bounds)).toEqual({ a: bounds, b: bounds });
  });

  it("labels periods as calendar text", () => {
    expect(periodLabel({ from: "2019-01-01", to: "2020-12-31" })).toBe(
      "2019–2020",
    );
    expect(periodLabel({ from: "2021-01-01", to: "2021-12-31" })).toBe("2021");
    expect(periodLabel({ from: "2019-01-01", to: null })).toBe("since 2019");
    expect(periodLabel({ from: null, to: "2019-12-31" })).toBe("through 2019");
  });
});

describe("eligibility parity", () => {
  const clock: Clock = {
    now: new Date("2026-03-14T12:00:00.000Z"),
    timeZone: "America/Los_Angeles",
  };
  const notes: Note[] = [
    ...BOUNDARY_NOTES.map((n) => ({ ...n, tags: ["work"] })),
    note("undated", "x", "2020-05-01T12:00:00.000Z", {
      tags: ["work"],
      dateUnknown: true,
    }),
    note("imp", "x", "2023-01-01T12:00:00.000Z", { tags: ["work"] }),
    note("other", "x", "2020-05-01T12:00:00.000Z", { tags: ["home"] }),
  ];
  const records = lookup(
    record("imp", "2023-01-01T12:00:00.000Z", [
      typed("created", "2020-07-01T12:00:00.000Z"),
    ]),
  );

  it("gives the same notes for a typed request, an Ask phrase and an Explore scope", () => {
    const asked = interpret("lighthouse between 2020 and 2021 #work", clock);
    const explored = toRequest(
      scope({
        from: "2020-01-01",
        to: "2021-12-31",
        tags: ["work"],
        timeZone: clock.timeZone,
        capturedNow: clock.now.toISOString(),
      }),
    );
    const direct = {
      ...explored,
      date: { ...explored.date!, source: "filter" as const },
    };
    const a = ids(inScope(asked, notes, { records }));
    expect(ids(inScope(explored, notes, { records }))).toEqual(a);
    expect(ids(inScope(direct, notes, { records }))).toEqual(a);
    expect(a).toContain("imp");
    expect(a).not.toContain("undated");
    expect(a).not.toContain("other");
    expect(a).not.toContain("nye");
    expect(a).toContain("ny");
  });

  it("gives the same notes for an open From in Ask's scope and in Explore", () => {
    const asked = interpret("lighthouse", clock, {
      from: "2021-03-14",
      to: null,
      contextTerms: [],
    });
    const explored = toRequest(
      scope({
        from: "2021-03-14",
        timeZone: clock.timeZone,
        capturedNow: clock.now.toISOString(),
      }),
    );
    expect(ids(inScope(explored, notes, { records }))).toEqual(
      ids(inScope(asked, notes, { records })),
    );
  });
});

describe("exploreOffer", () => {
  const utc: Clock = { now: new Date("2026-03-14T12:00:00Z"), timeZone: "UTC" };
  const offer = (raw: string) => exploreOffer(interpret(raw, utc), utc);

  it("offers Explore for a topic over a range longer than a month", () => {
    expect(
      offer("What did I write about hiring between 2019 and 2021?"),
    ).toMatchObject({
      topic: "hiring",
      from: "2019-01-01",
      to: "2021-12-31",
      basis: "created",
      compare: null,
    });
  });

  it.each([
    "hiring over time",
    "hiring across the years",
    "how has my thinking on hiring changed",
    "how did hiring evolve",
  ])('offers Explore for the cue in "%s"', (raw) => {
    expect(offer(raw)).not.toBeNull();
  });

  it("strips the question around the topic", () => {
    expect(exploreTopic("how has my thinking on hiring changed")).toBe(
      "thinking on hiring",
    );
    expect(exploreTopic("hiring over time?")).toBe("hiring");
  });

  it("reads an open From as a long span", () => {
    expect(offer("hiring since 2019")).toMatchObject({
      from: "2019-01-01",
      to: null,
    });
  });

  it.each([
    "hiring",
    "hiring last week",
    "hiring last month",
    "help",
    "between 2019 and 2021",
  ])('offers nothing for "%s"', (raw) => {
    expect(offer(raw)).toBeNull();
  });
});

describe("route: the offer on an Ask answer", () => {
  const utc: Clock = { now: new Date("2026-03-14T12:00:00Z"), timeZone: "UTC" };
  const notes = [note("h", "hiring loop notes", "2020-01-01T12:00:00.000Z")];

  it("attaches the Explore scope to the answer, leaving the answer itself unchanged", () => {
    const raw = "hiring between 2019 and 2021";
    const answer = route(raw, notes, createIndex(notes), utc);
    expect(answer.explore?.topic).toBe("hiring");
    const { explore: _offer, ...rest } = answer;
    const plain = route("hiring", notes, createIndex(notes), utc);
    expect(rest.sources).toEqual(plain.sources);
  });

  it("offers nothing when the dates could not be read", () => {
    const answer = route(
      "hiring between 2021 and 2019",
      notes,
      createIndex(notes),
      utc,
    );
    expect(answer.explore).toBeUndefined();
  });
});

describe("timing smoke", () => {
  it("explores one topic over a 5,000-note corpus once the index exists", () => {
    const words = ["harbour", "keeper", "storm", "lamp", "rocks", "fog"];
    const corpus = Array.from({ length: 5000 }, (_, i) =>
      note(
        `t${i}`,
        `${words[i % 6]} ${words[(i * 7) % 6]} entry ${i}\n\nmore about ${words[(i * 5) % 6]} and the weather`,
        new Date(Date.UTC(2015, 0, 1) + i * 86_400_000).toISOString(),
      ),
    );
    const index = createIndex(corpus);
    const started = performance.now();
    const result = runExplore({
      scope: scope({
        topic: "keeper storm",
        from: "2016-01-01",
        to: "2025-12-31",
      }),
      notes: corpus,
      books: [],
      index,
    });
    const elapsed = performance.now() - started;
    console.info(`runExplore over 5,000 notes: ${elapsed.toFixed(1)} ms`);
    expect(result.groups[0].total).toBeGreaterThan(0);
  });
});
