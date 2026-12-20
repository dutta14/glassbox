import { describe, expect, it } from "vitest";
import { createIndex, route } from "./router";
import { decide } from "./select";
import { COPY } from "./copy";
import type { Clock } from "./clock";
import type { Note, ScoredChunk } from "../types";

const utc: Clock = { now: new Date("2026-03-14T12:00:00Z"), timeZone: "UTC" };

const note = (
  id: string,
  body: string,
  createdAt = "2026-01-01T00:00:00.000Z",
  extra: Partial<Note> = {},
): Note => ({
  id,
  title: extra.title ?? `Note ${id}`,
  body,
  tags: extra.tags ?? [],
  createdAt,
  updatedAt: extra.updatedAt ?? createdAt,
});

const ask = (
  raw: string,
  notes: Note[],
  clock: Clock = utc,
  scope?: { from: string | null; to: string | null; contextTerms: string[] },
) => route(raw, notes, createIndex(notes), clock, scope);

describe("named failure 1: a shared word is not an answer", () => {
  const amazon = [
    note(
      "job",
      "I left Amazon in 2019 after six years on the Alexa team, mostly because the reorg moved me away from the work I cared about.",
    ),
    note(
      "parcel",
      "The Amazon package was waiting at the pickup locker by the station, so I collected it on the way home.",
    ),
    note("bread", "The sourdough came out flat again."),
  ];

  it('asks which meaning was intended for "Why did I leave Amazon?"', () => {
    const a = ask("Why did I leave Amazon?", amazon);
    expect(a.request?.command).toBe("none");
    expect(a.kind).toBe("clarify-meaning");
    expect(a.text).toBe(COPY.clarifyHeading);
    expect(a.sources).toEqual([]);
    const eligible = (a.decisions ?? []).filter((d) => d.eligible);
    expect(new Set(eligible.map((d) => d.chunk.noteId))).toEqual(
      new Set(["job", "parcel"]),
    );
  });

  it("offers distinguishing words for each candidate, never the query's own", () => {
    const a = ask("Why did I leave Amazon?", amazon);
    for (const d of (a.decisions ?? []).filter((x) => x.eligible)) {
      expect(d.meaningTerms?.length).toBeGreaterThan(0);
      expect(d.meaningTerms?.map((w) => w.toLowerCase())).not.toContain(
        "amazon",
      );
    }
  });

  it("asks even when only one candidate is eligible, because a reason cannot be matched", () => {
    const a = ask("why is my bread flat", [
      note("bread", "bread comes out flat when the starter is under-proofed"),
    ]);
    expect(a.kind).toBe("clarify-meaning");
    expect(a.sources).toEqual([]);
    expect(a.decisions?.filter((d) => d.eligible)).toHaveLength(1);
  });

  it("asks when two notes share the same words with similar strength", () => {
    const a = ask("amazon package", [
      note("a", "amazon package arrived"),
      note("b", "amazon package returned"),
    ]);
    expect(a.kind).toBe("clarify-meaning");
    expect(a.sources).toEqual([]);
  });

  it("quotes matching passages when one note clearly leads", () => {
    const a = ask("sourdough flat", amazon);
    expect(a.kind).toBe("passages");
    expect(a.text).toBe("The sourdough came out flat again.");
    expect(a.sources[0].noteId).toBe("bread");
  });
});

describe("named failure 2: help inside a question", () => {
  const notes = [
    note("ask", "Asking for help early saved the project."),
    note("other", "The garden needs water."),
  ];

  it("searches a question that mentions help", () => {
    const a = ask("What did I write about asking for help?", notes);
    expect(a.request?.command).toBe("none");
    expect(a.kind).toBe("passages");
    expect(a.sources[0].noteId).toBe("ask");
  });

  it.each(["help", "/help", "help?"])(
    'answers "%s" with the help command',
    (raw) => {
      const a = ask(raw, notes);
      expect(a.request?.command).toBe("help");
      expect(a.kind).toBe("command");
      expect(a.text).toBe(COPY.help);
    },
  );
});

describe("named failure 3: a date keeps the topic", () => {
  const notes = [
    note("pg", "Postgres vacuum settings need tuning.", "2026-03-10T09:00:00Z"),
    note("garden", "Planted tomatoes.", "2026-03-11T09:00:00Z"),
    note(
      "old-pg",
      "Postgres vacuum settings first try.",
      "2025-06-01T09:00:00Z",
    ),
    note("future-pg", "Postgres vacuum plan.", "2026-04-01T09:00:00Z"),
  ];

  it('scopes "Postgres recently" to the past 30 days without dropping postgres', () => {
    const a = ask("Postgres recently", notes);
    expect(a.request?.topic).toBe("Postgres");
    expect(a.request?.date?.from).toBe("2026-02-13T00:00:00.000Z");
    expect(a.request?.date?.to).toBe("2026-03-14T12:00:00.001Z");
    expect(a.kind).toBe("passages");
    expect(a.sources.map((s) => s.noteId)).toEqual(["pg"]);
    expect(a.trace.results.map((r) => r.noteId)).not.toContain("garden");
    expect(a.trace.results.map((r) => r.noteId)).not.toContain("old-pg");
    expect(a.trace.results.map((r) => r.noteId)).not.toContain("future-pg");
    expect(a.interval).toMatch(/^Recently: /);
  });

  it("lists notes for a date-only question, newest first", () => {
    const a = ask("what did I write recently", notes);
    expect(a.kind).toBe("list");
    expect(a.text.indexOf("Note garden")).toBeLessThan(
      a.text.indexOf("Note pg"),
    );
    expect(a.text).not.toContain("Note old-pg");
    expect(a.text).not.toContain("Note future-pg");
  });

  it("includes a note saved at the captured instant and excludes one a millisecond later", () => {
    const edge = [
      note("now", "Ferry timetable changed.", "2026-03-14T12:00:00.000Z"),
      note("later", "Ferry fares changed.", "2026-03-14T12:00:00.001Z"),
    ];
    const a = ask("what did I write today", edge);
    expect(a.kind).toBe("list");
    expect(a.text).toContain("Note now");
    expect(a.text).not.toContain("Note later");
  });

  it("caps an open From filter at the captured now", () => {
    const a = ask("postgres", notes, utc, {
      from: "2026-03-01",
      to: null,
      contextTerms: [],
    });
    expect(a.sources.map((s) => s.noteId)).toEqual(["pg"]);
    expect(a.trace.results.map((r) => r.noteId)).not.toContain("future-pg");
  });
});

describe("named failure 4: yesterday is a calendar day", () => {
  const LA = "America/Los_Angeles";
  const titlesFor = (now: string, timeZone: string, notes: Note[]) =>
    ask("what did I write yesterday", notes, { now: new Date(now), timeZone })
      .text;

  it.each([
    // [now, inside yesterday, start of today, later today]
    [
      "2026-03-09T20:00:00Z",
      "2026-03-08T08:00:00Z",
      "2026-03-09T07:00:00Z",
      "2026-03-09T19:00:00Z",
    ],
    [
      "2026-11-02T20:00:00Z",
      "2026-11-01T07:00:00Z",
      "2026-11-02T08:00:00Z",
      "2026-11-02T19:00:00Z",
    ],
  ])(
    "in Los Angeles at %s includes only the previous calendar day",
    (now, yesterday, todayStart, laterToday) => {
      const notes = [
        note("y", "a", yesterday, { title: "Yesterday" }),
        note("t", "b", todayStart, { title: "TodayStart" }),
        note("l", "c", laterToday, { title: "LaterToday" }),
        note("f", "d", "2027-01-01T00:00:00Z", { title: "Future" }),
      ];
      const text = titlesFor(now, LA, notes);
      expect(text).toContain("Yesterday");
      expect(text).not.toContain("TodayStart");
      expect(text).not.toContain("LaterToday");
      expect(text).not.toContain("Future");
    },
  );

  it("in UTC includes only the previous calendar day", () => {
    const notes = [
      note("y", "a", "2026-03-13T23:59:59Z", { title: "LateYesterday" }),
      note("t", "b", "2026-03-14T00:00:00Z", { title: "Midnight" }),
      note("e", "c", "2026-03-12T23:59:59Z", { title: "DayBefore" }),
    ];
    const text = titlesFor("2026-03-14T12:00:00Z", "UTC", notes);
    expect(text).toContain("LateYesterday");
    expect(text).not.toContain("Midnight");
    expect(text).not.toContain("DayBefore");
  });

  /* Clocks jump from 23:59:59 to 01:00 at midnight, so the transition day
     begins at 01:00 local. Each row: zone, question, now, notes inside, notes
     outside. */
  it.each([
    [
      "America/Santiago",
      "what did I write today",
      "2026-09-06T15:00:00Z",
      ["2026-09-06T04:00:00Z", "2026-09-06T14:00:00Z"],
      ["2026-09-06T03:30:00Z"],
    ],
    [
      "America/Santiago",
      "what did I write yesterday",
      "2026-09-06T15:00:00Z",
      ["2026-09-05T04:00:00Z", "2026-09-06T03:30:00Z"],
      ["2026-09-05T03:59:00Z", "2026-09-06T04:00:00Z"],
    ],
    [
      "America/Santiago",
      "what did I write yesterday",
      "2026-09-07T15:00:00Z",
      ["2026-09-06T04:00:00Z", "2026-09-07T02:59:00Z"],
      ["2026-09-06T03:30:00Z", "2026-09-07T03:00:00Z"],
    ],
    [
      "America/Havana",
      "what did I write today",
      "2026-03-08T16:00:00Z",
      ["2026-03-08T05:00:00Z", "2026-03-08T15:00:00Z"],
      ["2026-03-08T04:30:00Z"],
    ],
    [
      "America/Havana",
      "what did I write yesterday",
      "2026-03-09T16:00:00Z",
      ["2026-03-08T05:00:00Z", "2026-03-09T03:59:00Z"],
      ["2026-03-08T04:30:00Z", "2026-03-09T04:00:00Z"],
    ],
  ])(
    "in %s, %s at %s covers exactly one local day across a midnight gap",
    (timeZone, question, now, inside, outside) => {
      const notes = [
        ...inside.map((t, i) => note(`in${i}`, "a", t, { title: `In${i}` })),
        ...outside.map((t, i) => note(`out${i}`, "b", t, { title: `Out${i}` })),
      ];
      const a = ask(question, notes, { now: new Date(now), timeZone });
      expect(a.kind).toBe("list");
      inside.forEach((_, i) => expect(a.text).toContain(`In${i}`));
      outside.forEach((_, i) => expect(a.text).not.toContain(`Out${i}`));
    },
  );
});

describe("named failure 5: each candidate is judged on its own", () => {
  it("leads with an eligible second candidate and records why the first failed", () => {
    const results: ScoredChunk[] = [
      {
        noteId: "a",
        noteTitle: "A",
        text: "x",
        position: 0,
        score: 0.6,
        coverage: 0.33,
        matchedTerms: ["revenu"],
      },
      {
        noteId: "b",
        noteTitle: "B",
        text: "y",
        position: 0,
        score: 0.3,
        coverage: 0.67,
        matchedTerms: ["revenu", "forecast"],
      },
    ];
    const [first, second] = decide(results);
    expect(first).toMatchObject({
      rank: 1,
      eligible: false,
      scorePass: true,
      coveragePass: false,
      rejections: ["coverage-below-threshold"],
    });
    expect(second).toMatchObject({ rank: 2, eligible: true, rejections: [] });
  });

  it("quotes an eligible passage ranked below rejected ones through route", () => {
    const notes = [
      note("a", "revenue", undefined, { title: "Revenue" }),
      note(
        "b",
        "The quarterly forecast went out late because the spreadsheet broke twice during the review meeting with finance and legal.",
      ),
      note("c", "Unrelated baking."),
      note("d", "More baking bread."),
      note("e", "Revenue was up."),
    ];
    const a = ask("quarterly revenue forecast", notes);
    const [first] = a.decisions ?? [];
    expect(first.chunk.noteId).toBe("a");
    expect(first.eligible).toBe(false);
    expect(first.rejections).toEqual(["coverage-below-threshold"]);
    expect(a.kind).toBe("passages");
    expect(a.sources[0].noteId).toBe("b");
    expect(a.text).toBe(a.sources[0].text);
  });
});

describe("no match and empty archives", () => {
  it("preserves the query and returns no sources when nothing is eligible", () => {
    const a = ask("quarterly revenue forecast", [
      note("a", "revenue revenue revenue"),
    ]);
    expect(a.kind).toBe("no-match");
    expect(a.text).toBe(COPY.notFound);
    expect(a.sources).toEqual([]);
    expect(a.request?.raw).toBe("quarterly revenue forecast");
    expect(a.decisions?.[0].eligible).toBe(false);
  });

  it("answers from an empty archive without error", () => {
    const a = ask("postgres", []);
    expect(a.kind).toBe("no-match");
    expect(a.sources).toEqual([]);
  });

  it("states its limitations on every searched answer", () => {
    const a = ask("postgres", [note("a", "postgres")]);
    expect(a.limitations).toEqual(
      expect.arrayContaining([
        COPY.keywordDisclaimer,
        COPY.poolLimit,
        COPY.authorshipLimit,
      ]),
    );
  });
});

describe("dates the router cannot read", () => {
  it.each([
    "postgres the other day",
    "postgres last summer",
    "postgres in May",
  ])('clarifies "%s" and searches nothing', (raw) => {
    const a = ask(raw, [note("a", "postgres tuning")]);
    expect(a.kind).toBe("clarify-date");
    expect(a.sources).toEqual([]);
    expect(a.trace.results).toEqual([]);
    expect(a.request?.date).toBeNull();
  });
});

describe("ranges with no day to search", () => {
  it("says a future month is in the future and searches nothing", () => {
    const a = ask("postgres in March 2027", [note("a", "postgres tuning")]);
    expect(a.kind).toBe("clarify-date");
    expect(a.text).toBe(COPY.clarifyDateFuture("March 2027"));
    expect(a.sources).toEqual([]);
    expect(a.trace.results).toEqual([]);
  });

  it("says From is after To and searches nothing", () => {
    const a = ask("postgres", [note("a", "postgres tuning")], utc, {
      from: "2026-03-10",
      to: "2026-03-01",
      contextTerms: [],
    });
    expect(a.kind).toBe("clarify-date");
    expect(a.text).toBe(COPY.clarifyDateInverted);
    expect(a.trace.results).toEqual([]);
  });
});

describe("scope", () => {
  const undated = note("u", "postgres tuning notes", "not a date");

  it("keeps notes with an unreadable date when there is no date filter", () => {
    const a = ask("postgres", [undated]);
    expect(a.sources.map((s) => s.noteId)).toEqual(["u"]);
  });

  it("leaves notes with an unreadable date out of a date filter", () => {
    const a = ask("postgres", [undated], utc, {
      from: "2026-01-01",
      to: null,
      contextTerms: [],
    });
    expect(a.kind).toBe("no-match");
  });

  it("applies From and To before ranking, so an out-of-scope note takes no pool slot", () => {
    // Six strong matches outside the window would fill the top five on their own.
    const outside = Array.from({ length: 6 }, (_, i) =>
      note(`out${i}`, "postgres postgres vacuum", "2025-01-01T00:00:00Z"),
    );
    const inside = note(
      "in",
      "a long paragraph that mentions postgres once among many other words about the week",
      "2026-03-03T10:00:00Z",
    );
    const a = ask("postgres vacuum", [...outside, inside], utc, {
      from: "2026-03-01",
      to: "2026-03-05",
      contextTerms: [],
    });
    expect(a.trace.results.map((r) => r.noteId)).toEqual(["in"]);
  });

  it("adds context terms from Search this meaning to the search", () => {
    const a = ask(
      "amazon",
      [note("a", "amazon locker pickup"), note("b", "amazon reorg team")],
      utc,
      {
        from: null,
        to: null,
        contextTerms: ["reorg"],
      },
    );
    expect(a.kind).toBe("passages");
    expect(a.sources[0].noteId).toBe("b");
  });
});
