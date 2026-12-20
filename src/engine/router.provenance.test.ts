import { describe, it, expect } from "vitest";
import { createIndex, route, type AuthorshipMap } from "./router";
import { COPY } from "./copy";
import type { Clock } from "./clock";
import type { Note } from "../types";
import { lookup, record, typed } from "./explore.fixtures";

/* AI 03: the router's part in imports. Owner exclusion, undated imports,
   and authorship recorded but never used to filter. */

const utc: Clock = { now: new Date("2026-03-14T12:00:00Z"), timeZone: "UTC" };

const note = (id: string, body: string, extra: Partial<Note> = {}): Note => ({
  id,
  title: `Note ${id}`,
  body,
  tags: [],
  createdAt: "2026-01-10T12:00:00.000Z",
  updatedAt: "2026-01-10T12:00:00.000Z",
  ...extra,
});

const ask = (raw: string, notes: Note[], authorship?: AuthorshipMap) =>
  route(raw, notes, createIndex(notes, authorship), utc, undefined, authorship);

describe("no-ask", () => {
  it("keeps a note tagged no-ask out of answers like ai-generated", () => {
    const notes = [
      note("kept", "lighthouse keeper logbook", { tags: ["no-ask"] }),
    ];
    expect(ask("lighthouse keeper logbook", notes).sources).toHaveLength(0);
    expect(ask("how many notes do I have", notes).text).toBe(COPY.count(0));
  });

  it("rebuilds the corpus when exclusion changes, because the index is derived from notes", () => {
    const open = [note("a", "lighthouse keeper logbook")];
    expect(ask("lighthouse keeper logbook", open).sources).toHaveLength(1);
    const excluded = [{ ...open[0], tags: ["no-ask"] }];
    expect(ask("lighthouse keeper logbook", excluded).sources).toHaveLength(0);
  });
});

describe("notes whose source gave no date", () => {
  it("never places them in a period, even though createdAt holds the import time", () => {
    const notes = [
      note("undated", "imported fragment about kites", {
        createdAt: "2026-01-10T12:00:00.000Z",
        dateUnknown: true,
      }),
      note("dated", "dated piece about kites"),
    ];
    const result = ask("what did I write in January 2026", notes);
    expect(result.text).toContain("Note dated");
    expect(result.text).not.toContain("Note undated");
  });
});

describe("authorship", () => {
  const notes = [
    note("mine", "the orchard in winter was quiet"),
    note("legacy", "the orchard in winter smelled of smoke"),
  ];
  const map: AuthorshipMap = new Map([
    ["mine", { classification: "owner", metaRevision: 1 }],
  ]);

  it("records each candidate's declared authorship, unknown for notes without a record", () => {
    const result = ask("orchard winter", notes, map);
    const byId = new Map(
      (result.decisions ?? []).map((d) => [d.chunk.noteId, d.authorship]),
    );
    expect(byId.get("mine")).toBe("owner");
    expect(byId.get("legacy")).toBe("unknown");
  });

  it("never filters by authorship", () => {
    const withMap = ask("orchard winter", notes, map);
    const without = ask("orchard winter", notes);
    expect(withMap.sources.map((s) => s.noteId)).toEqual(
      without.sources.map((s) => s.noteId),
    );
  });

  it("leaves authorship unset when no map is passed, as the retrieval bench does", () => {
    const result = ask("orchard winter", notes);
    expect(result.decisions?.every((d) => d.authorship === undefined)).toBe(
      true,
    );
  });

  it("stamps the metadata revision on indexed chunks", () => {
    const index = createIndex(notes, map);
    const ofMine = index.chunks.find((c) => c.noteId === "mine");
    expect(ofMine?.metaRevision).toBe(1);
  });

  it("says authorship isn't verified when a first-person question is answered from undeclared notes", () => {
    const result = ask("did I write about the orchard in winter", notes, map);
    expect(result.decisions?.filter((d) => d.eligible)).toHaveLength(2);
    expect(result.limitations).toContain(COPY.selfAttributionLimit(1));
    expect(COPY.selfAttributionLimit(1)).toBe(
      "Glassbox doesn't verify who wrote a note. 1 of these passages has no owner-authorship declaration.",
    );
  });

  it("adds no self-attribution limitation when every shown passage is owner-declared", () => {
    const owned: AuthorshipMap = new Map([
      ["mine", { classification: "owner", metaRevision: 1 }],
      ["legacy", { classification: "owner", metaRevision: 1 }],
    ]);
    const result = ask("did I write about the orchard in winter", notes, owned);
    expect(
      (result.limitations ?? []).some((l) => l.includes("doesn't verify")),
    ).toBe(false);
  });

  it("adds no self-attribution limitation to a question that is not first-person", () => {
    const result = ask("orchard winter", notes, map);
    expect(
      (result.limitations ?? []).some((l) => l.includes("doesn't verify")),
    ).toBe(false);
  });
});

describe("typed dates in Ask (AI 04 D2)", () => {
  /* Disclosed behaviour change: an import whose only date is a publication
     date has no Source created date, so a created range leaves it out. */
  const imported = note("pub", "imported essay about kites", {
    createdAt: "2019-04-02T12:00:00.000Z",
    updatedAt: "2026-01-10T12:00:00.000Z",
  });
  const records = lookup(
    record("pub", "2026-01-10T12:00:00.000Z", [
      typed("published", "2019-04-02T12:00:00.000Z", "day"),
    ]),
  );

  it("leaves a published-only import out of a created range", () => {
    const result = route(
      "what did I write in 2019",
      [imported],
      createIndex([imported]),
      utc,
      undefined,
      undefined,
      records,
    );
    expect(result.text).not.toContain("Note pub");
  });

  it("still lists it without import records, by its stored date", () => {
    const result = route(
      "what did I write in 2019",
      [imported],
      createIndex([imported]),
      utc,
    );
    expect(result.text).toContain("Note pub");
  });
});
