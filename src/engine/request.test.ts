import { describe, expect, it } from "vitest";
import {
  commandRequest,
  describeInterval,
  interpret,
  scopeLabel,
} from "./request";
import type { Clock } from "./clock";
import { tokenize } from "./tokenize";

const utc: Clock = { now: new Date("2026-03-14T12:00:00Z"), timeZone: "UTC" };
const scope = (from: string | null, to: string | null) => ({
  from,
  to,
  contextTerms: [],
});

describe("interpret: commands", () => {
  it.each([
    "help",
    "help?",
    "/help",
    "Help!",
    "what can you do",
    "how do I use this",
  ])('treats "%s" as the help command', (raw) => {
    expect(interpret(raw, utc).command).toBe("help");
  });

  it("searches a question that mentions help instead of answering it with help", () => {
    const r = interpret("What did I write about asking for help?", utc);
    expect(r.command).toBe("none");
    expect(r.topicTerms).toContain("help");
    expect(r.raw).toBe("What did I write about asking for help?");
  });

  it("recognises greetings and counts only as the whole input", () => {
    expect(interpret("hi", utc).command).toBe("greeting");
    expect(interpret("good morning", utc).command).toBe("greeting");
    expect(interpret("how many notes do I have", utc).command).toBe("count");
    expect(interpret("hi from the conference in Lisbon", utc).command).toBe(
      "none",
    );
    expect(
      interpret("how many notes did I take on the trip", utc).command,
    ).toBe("none");
  });

  it("reads a tag and leaves the rest as the topic", () => {
    const r = interpret("postgres #work", utc);
    expect(r.command).toBe("tag");
    expect(r.tag).toBe("work");
    expect(r.topic).toBe("postgres");
  });

  it("builds the Help control's request without parsing text", () => {
    expect(commandRequest("help", "Help").command).toBe("help");
  });
});

describe("interpret: supported date phrases", () => {
  it('keeps the topic of "Postgres recently" and scopes it to the past 30 days', () => {
    const r = interpret("Postgres recently", utc);
    expect(r.topic).toBe("Postgres");
    expect(r.topicTerms).toEqual(tokenize("Postgres"));
    expect(r.date).toMatchObject({
      basis: "created",
      timeZone: "UTC",
      precision: "day",
      capturedNow: "2026-03-14T12:00:00.000Z",
      from: "2026-02-13T00:00:00.000Z",
      to: "2026-03-14T12:00:00.001Z",
      label: "recently",
      source: "phrase",
    });
    expect(r.dateProblem).toBeNull();
  });

  it('caps "today" at the captured now, which it includes', () => {
    expect(interpret("today", utc).date).toMatchObject({
      from: "2026-03-14T00:00:00.000Z",
      to: "2026-03-14T12:00:00.001Z",
    });
  });

  it('bounds "yesterday" to the previous calendar day in UTC', () => {
    expect(interpret("what did I write yesterday", utc).date).toMatchObject({
      from: "2026-03-13T00:00:00.000Z",
      to: "2026-03-14T00:00:00.000Z",
    });
  });

  it.each([
    // Spring forward: the day itself, and the day after (whose yesterday is 23h).
    [
      "2026-03-08T20:00:00Z",
      "2026-03-07T08:00:00.000Z",
      "2026-03-08T08:00:00.000Z",
    ],
    [
      "2026-03-09T20:00:00Z",
      "2026-03-08T08:00:00.000Z",
      "2026-03-09T07:00:00.000Z",
    ],
    // Fall back: the day itself, and the day after (whose yesterday is 25h).
    [
      "2026-11-01T20:00:00Z",
      "2026-10-31T07:00:00.000Z",
      "2026-11-01T07:00:00.000Z",
    ],
    [
      "2026-11-02T20:00:00Z",
      "2026-11-01T07:00:00.000Z",
      "2026-11-02T08:00:00.000Z",
    ],
  ])(
    'bounds "yesterday" at %s in Los Angeles to local midnights',
    (now, from, to) => {
      const clock = { now: new Date(now), timeZone: "America/Los_Angeles" };
      expect(interpret("yesterday", clock).date).toMatchObject({ from, to });
    },
  );

  it("uses Monday-start weeks for this week and last week", () => {
    expect(interpret("this week", utc).date).toMatchObject({
      from: "2026-03-09T00:00:00.000Z",
      to: "2026-03-14T12:00:00.001Z",
    });
    expect(interpret("last week", utc).date).toMatchObject({
      from: "2026-03-02T00:00:00.000Z",
      to: "2026-03-09T00:00:00.000Z",
    });
  });

  it("uses calendar months for this month and last month", () => {
    expect(interpret("this month", utc).date).toMatchObject({
      from: "2026-03-01T00:00:00.000Z",
      to: "2026-03-14T12:00:00.001Z",
    });
    expect(interpret("last month", utc).date).toMatchObject({
      from: "2026-02-01T00:00:00.000Z",
      to: "2026-03-01T00:00:00.000Z",
    });
  });

  it("supports a month with a year", () => {
    const r = interpret("bread in February 2026", utc);
    expect(r.topic).toBe("bread");
    expect(r.date).toMatchObject({
      from: "2026-02-01T00:00:00.000Z",
      to: "2026-03-01T00:00:00.000Z",
      label: "February 2026",
    });
  });

  it("describes an interval with its dates", () => {
    const r = interpret("yesterday", utc);
    expect(describeInterval(r.date!)).toMatch(/^Yesterday: /);
  });
});

describe("interpret: dates it cannot read", () => {
  it.each([
    ["what did I write the other day", "the other day", "ambiguous"],
    ["bread a while ago", "a while ago", "ambiguous"],
    ["what did I say earlier", "earlier", "ambiguous"],
    ["what did I write last time", "last time", "ambiguous"],
    ["back then", "back then", "ambiguous"],
    ["what did I write last summer", "last summer", "unsupported"],
    ["bread in May", "in May", "unsupported"],
  ])(
    'asks about "%s" instead of searching every date',
    (raw, phrase, reason) => {
      const r = interpret(raw, utc);
      expect(r.date).toBeNull();
      expect(r.dateProblem).toEqual({ phrase, reason });
    },
  );

  it('reads "before" inside a question as an ordinary word', () => {
    const r = interpret("what I did before the launch", utc);
    expect(r.dateProblem).toBeNull();
    expect(r.date).toBeNull();
  });
});

describe("interpret: From and To", () => {
  it("applies a From-only bound, still capped at the captured now", () => {
    const r = interpret("bread", utc, scope("2026-03-01", null));
    expect(r.date).toMatchObject({
      from: "2026-03-01T00:00:00.000Z",
      to: "2026-03-14T12:00:00.001Z",
      source: "filter",
    });
  });

  it("stores an inclusive To date as the start of the next day", () => {
    const r = interpret("bread", utc, scope(null, "2026-03-05"));
    expect(r.date).toMatchObject({
      from: null,
      to: "2026-03-06T00:00:00.000Z",
    });
  });

  it("applies both bounds", () => {
    const r = interpret("bread", utc, scope("2026-03-01", "2026-03-05"));
    expect(r.date).toMatchObject({
      from: "2026-03-01T00:00:00.000Z",
      to: "2026-03-06T00:00:00.000Z",
    });
  });

  it("returns to no date filter once the last bound is cleared", () => {
    expect(interpret("bread", utc, scope(null, null)).date).toBeNull();
  });

  it("lets a filter win over a phrase, and says so", () => {
    const r = interpret("bread recently", utc, scope("2026-03-01", null));
    expect(r.date?.source).toBe("filter");
    expect(r.date?.label).toContain("filter replaces");
    expect(r.date?.label).toContain("recently");
  });

  it("lets a filter settle a phrase it could not read", () => {
    const r = interpret("bread the other day", utc, scope("2026-03-01", null));
    expect(r.dateProblem).toBeNull();
    expect(r.date?.source).toBe("filter");
  });
});

describe("interpret: ranges with no day to search", () => {
  it("asks about a month that has not started instead of inverting it", () => {
    const r = interpret("notes in March 2027", utc);
    expect(r.date).toBeNull();
    expect(r.dateProblem).toEqual({ phrase: "March 2027", reason: "future" });
  });

  it("still reads the current month up to the captured now", () => {
    const r = interpret("notes in March 2026", utc);
    expect(r.dateProblem).toBeNull();
    expect(r.date).toMatchObject({
      from: "2026-03-01T00:00:00.000Z",
      to: "2026-03-14T12:00:00.001Z",
    });
  });

  it("asks about a From date after the captured now", () => {
    const r = interpret("bread", utc, scope("2026-04-01", null));
    expect(r.date).toBeNull();
    expect(r.dateProblem?.reason).toBe("future");
  });

  it("asks when From is after To, even over a phrase it could read", () => {
    const r = interpret(
      "bread recently",
      utc,
      scope("2026-03-10", "2026-03-01"),
    );
    expect(r.date).toBeNull();
    expect(r.dateProblem?.reason).toBe("inverted");
  });

  it("accepts From and To on the same day", () => {
    const r = interpret("bread", utc, scope("2026-03-10", "2026-03-10"));
    expect(r.dateProblem).toBeNull();
    expect(r.date).toMatchObject({
      from: "2026-03-10T00:00:00.000Z",
      to: "2026-03-11T00:00:00.000Z",
    });
  });
});

describe("labels carry the year when it matters", () => {
  it("leaves the year off a range inside the current year", () => {
    expect(scopeLabel(scope("2026-03-01", "2026-03-05"), utc)).not.toMatch(
      /2026/,
    );
  });

  it("puts the year on both ends of a range that crosses years", () => {
    const label = scopeLabel(scope("2025-12-20", "2026-01-05"), utc) ?? "";
    expect(label).toMatch(/2025/);
    expect(label).toMatch(/2026/);
  });

  it("puts the year on a range in an earlier year", () => {
    expect(scopeLabel(scope(null, "2025-06-01"), utc)).toMatch(/2025/);
  });

  it("puts the year on a phrase interval that reaches into last year", () => {
    const jan: Clock = {
      now: new Date("2026-01-03T12:00:00Z"),
      timeZone: "UTC",
    };
    const r = interpret("last month", jan);
    expect(describeInterval(r.date!)).toMatch(/2025/);
  });
});

describe("interpret: year phrases (AI 04)", () => {
  it.each([
    [
      "notes on hiring between 2019 and 2021",
      "2019-01-01",
      "2022-01-01",
      "2019–2021",
    ],
    ["hiring from 2019 to 2021", "2019-01-01", "2022-01-01", "2019–2021"],
    ["hiring 2019-2021", "2019-01-01", "2022-01-01", "2019–2021"],
    ["hiring in 2020", "2020-01-01", "2021-01-01", "2020"],
    ["hiring during 2020", "2020-01-01", "2021-01-01", "2020"],
    ["hiring before 2020", null, "2020-01-01", "before 2020"],
  ])('reads "%s" as whole calendar years', (raw, from, to, label) => {
    const r = interpret(raw, utc);
    expect(r.topic).toBe(
      raw.startsWith("notes") ? "notes on hiring" : "hiring",
    );
    expect(r.date).toMatchObject({
      from: from && `${from}T00:00:00.000Z`,
      to: `${to}T00:00:00.000Z`,
      label,
      source: "phrase",
    });
  });

  it('reads "since 2019" from Jan 1, 2019 and "after 2019" from Jan 1, 2020, both to now', () => {
    expect(interpret("hiring since 2019", utc).date).toMatchObject({
      from: "2019-01-01T00:00:00.000Z",
      to: "2026-03-14T12:00:00.001Z",
    });
    expect(interpret("hiring after 2019", utc).date).toMatchObject({
      from: "2020-01-01T00:00:00.000Z",
    });
  });

  it('keeps "the 2019 budget" as a topic, because the year follows no date word', () => {
    const r = interpret("the 2019 budget", utc);
    expect(r.date).toBeNull();
    expect(r.dateProblem).toBeNull();
    expect(r.topic).toBe("the 2019 budget");
  });

  it("reports a reversed year range as inverted and runs nothing", () => {
    const r = interpret("hiring between 2021 and 2019", utc);
    expect(r.date).toBeNull();
    expect(r.dateProblem).toEqual({ phrase: "2021–2019", reason: "inverted" });
  });

  it.each([
    ["write it in 5000 words", "write it in 5000 words"],
    ["postgres in 2030", "postgres in 2030"],
    ["hiring between 2019 and 2030", "hiring between 2019 and 2030"],
  ])(
    'keeps the number in "%s" as topic, because it is not a year that has begun',
    (raw, topic) => {
      const r = interpret(raw, utc);
      expect(r.date).toBeNull();
      expect(r.dateProblem).toBeNull();
      expect(r.topic).toBe(topic);
    },
  );

  it("reads the current local year as a year, from Jan 1 to now", () => {
    expect(interpret("postgres in 2026", utc).date).toMatchObject({
      from: "2026-01-01T00:00:00.000Z",
      to: "2026-03-14T12:00:00.001Z",
      label: "2026",
    });
  });

  it("uses the clock's local year, so 2026 is not yet a year on Dec 31, 2025 in Los Angeles", () => {
    const newYearUtc = {
      now: new Date("2026-01-01T03:00:00.000Z"),
      timeZone: "America/Los_Angeles",
    };
    expect(interpret("postgres in 2026", newYearUtc).topic).toBe(
      "postgres in 2026",
    );
  });

  it('still reads "last month" as the previous calendar month', () => {
    expect(interpret("last month", utc).date).toMatchObject({
      from: "2026-02-01T00:00:00.000Z",
      to: "2026-03-01T00:00:00.000Z",
    });
  });
});

describe("interpret: tags named in prose (AI 04)", () => {
  const vocabulary = { tags: new Set(["work"]) };

  it('reads "in my work notes" as the work tag when the workspace has it', () => {
    const r = interpret("hiring in my work notes", utc, undefined, vocabulary);
    expect(r.tag).toBe("work");
    expect(r.topic).toBe("hiring");
  });

  it('reads "tagged work" as the work tag', () => {
    expect(
      interpret("hiring tagged work", utc, undefined, vocabulary).tag,
    ).toBe("work");
  });

  it("leaves the words in the topic when the workspace has no such tag", () => {
    const r = interpret(
      "hiring in my garden notes",
      utc,
      undefined,
      vocabulary,
    );
    expect(r.tag).toBeNull();
    expect(r.topic).toBe("hiring in my garden notes");
  });

  it("reads no prose tags without a vocabulary", () => {
    expect(interpret("hiring in my work notes", utc).tag).toBeNull();
  });
});
