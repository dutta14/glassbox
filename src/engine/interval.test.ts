import { describe, expect, it } from "vitest";
import {
  boundsLabel,
  boundsOf,
  ceilingOf,
  resolveInterval,
  type DateBounds,
} from "./interval";
import type { Clock } from "./clock";
import type { DateConstraint } from "../types";

const at = (now: string, timeZone = "UTC"): Clock => ({
  now: new Date(now),
  timeZone,
});
const utc = at("2026-03-14T12:00:00.000Z");
const la = at("2026-03-14T12:00:00.000Z", "America/Los_Angeles");

const ok = (bounds: DateBounds, clock: Clock = utc): DateConstraint => {
  const result = resolveInterval(bounds, "created", clock, "filter");
  if (result.kind !== "ok") throw new Error(`expected ok, got ${result.kind}`);
  return result.date;
};

describe("resolveInterval: the D1 rules", () => {
  it("starts at local midnight of From and ends at local midnight of the day after To", () => {
    const date = ok({ from: "2019-01-01", to: "2019-12-31" }, la);
    expect(date.from).toBe("2019-01-01T08:00:00.000Z");
    expect(date.to).toBe("2020-01-01T08:00:00.000Z");
  });

  it("leaves an omitted From open and ends an omitted To at the captured now", () => {
    const date = ok({ from: null, to: "2020-06-30" });
    expect(date.from).toBeNull();
    expect(date.to).toBe("2020-07-01T00:00:00.000Z");
    const open = ok({ from: "2026-01-01", to: null });
    expect(open.to).toBe(ceilingOf(utc.now).toISOString());
  });

  it("caps a To in the future at the captured now, which it includes", () => {
    const date = ok({ from: "2026-03-01", to: "2027-01-01" });
    expect(date.to).toBe("2026-03-14T12:00:00.001Z");
  });

  it("is no constraint at all when both ends are omitted", () => {
    expect(
      resolveInterval({ from: null, to: null }, "created", utc, "filter"),
    ).toEqual({ kind: "none" });
  });

  it("records the zone, the precision, the basis and the captured now it was resolved at", () => {
    const date = resolveInterval(
      { from: "2021-01-01", to: "2021-12-31" },
      "published",
      la,
      "filter",
    );
    expect(date).toMatchObject({
      kind: "ok",
      date: {
        basis: "published",
        timeZone: "America/Los_Angeles",
        precision: "day",
        capturedNow: "2026-03-14T12:00:00.000Z",
        source: "filter",
      },
    });
  });
});

describe("resolveInterval: input that must not run", () => {
  it("rejects a To before From as inverted, naming both days", () => {
    const result = resolveInterval(
      { from: "2021-12-31", to: "2019-01-01" },
      "created",
      utc,
      "filter",
    );
    expect(result).toMatchObject({ kind: "invalid", problem: "inverted" });
    if (result.kind === "invalid")
      expect(result.label).toBe("From Dec 31, 2021, To Jan 1, 2019");
  });

  it("rejects a From after the captured now as future", () => {
    expect(
      resolveInterval(
        { from: "2027-01-01", to: null },
        "created",
        utc,
        "filter",
      ),
    ).toMatchObject({ kind: "invalid", problem: "future" });
  });

  it("rejects an impossible day like 2021-02-30 as unreadable, without widening the range", () => {
    expect(
      resolveInterval(
        { from: "2021-02-30", to: "2021-03-31" },
        "created",
        utc,
        "filter",
      ),
    ).toMatchObject({ kind: "invalid", problem: "unreadable" });
  });

  it("rejects an interval whose ceiling falls past the last representable date, instead of returning an Invalid Date", () => {
    const edge = at("+275760-09-13T00:00:00.000Z");
    expect(
      resolveInterval(
        { from: "2019-01-01", to: null },
        "created",
        edge,
        "filter",
      ),
    ).toMatchObject({ kind: "invalid", problem: "unreadable" });
  });

  it("rejects text that is not a date as unreadable", () => {
    expect(
      resolveInterval({ from: null, to: "soon" }, "created", utc, "filter"),
    ).toMatchObject({ kind: "invalid", problem: "unreadable" });
  });
});

describe("resolveInterval: the D14 boundaries", () => {
  it("gives Feb 29 in a leap year exactly one day", () => {
    const date = ok({ from: "2020-02-29", to: "2020-02-29" });
    expect(date.from).toBe("2020-02-29T00:00:00.000Z");
    expect(date.to).toBe("2020-03-01T00:00:00.000Z");
  });

  it("ends a range through Feb 28 of a leap year before the leap day", () => {
    expect(ok({ from: "2020-02-01", to: "2020-02-28" }).to).toBe(
      "2020-02-29T00:00:00.000Z",
    );
  });

  it("makes the Los Angeles spring-forward day 23 hours long", () => {
    const date = ok({ from: "2021-03-14", to: "2021-03-14" }, la);
    expect(Date.parse(date.to!) - Date.parse(date.from!)).toBe(23 * 3600_000);
  });

  it("makes the Los Angeles fall-back day 25 hours long", () => {
    const date = ok({ from: "2021-11-07", to: "2021-11-07" }, la);
    expect(Date.parse(date.to!) - Date.parse(date.from!)).toBe(25 * 3600_000);
  });

  it("makes the Europe/London spring-forward day 23 hours long", () => {
    const date = ok(
      { from: "2021-03-28", to: "2021-03-28" },
      at("2026-03-14T12:00:00.000Z", "Europe/London"),
    );
    expect(date.from).toBe("2021-03-28T00:00:00.000Z");
    expect(date.to).toBe("2021-03-28T23:00:00.000Z");
  });

  it("ends a year at the next local new year, across the year boundary", () => {
    const date = ok({ from: "2019-12-31", to: "2019-12-31" }, la);
    expect(date.from).toBe("2019-12-31T08:00:00.000Z");
    expect(date.to).toBe("2020-01-01T08:00:00.000Z");
  });

  it("treats an equal start and end as that single day", () => {
    const date = ok({ from: "2021-06-01", to: "2021-06-01" });
    expect(date.label).toBe("Jun 1, 2021");
  });
});

describe("labels and editing", () => {
  it("labels a range, a From-only and a To-only bound", () => {
    expect(boundsLabel({ from: "2019-01-01", to: "2021-12-31" }, utc)).toBe(
      "Jan 1, 2019 – Dec 31, 2021",
    );
    expect(boundsLabel({ from: "2019-01-01", to: null }, utc)).toBe(
      "From Jan 1, 2019",
    );
    expect(boundsLabel({ from: null, to: "2019-12-31" }, utc)).toBe(
      "To Dec 31, 2019",
    );
    expect(boundsLabel({ from: null, to: null }, utc)).toBeNull();
  });

  it("returns the typed days from a resolved interval, reading an end capped at now as open", () => {
    expect(boundsOf(ok({ from: "2019-01-01", to: "2021-12-31" }, la))).toEqual({
      from: "2019-01-01",
      to: "2021-12-31",
    });
    expect(boundsOf(ok({ from: "2019-01-01", to: null }, la))).toEqual({
      from: "2019-01-01",
      to: null,
    });
  });

  it("returns an open From after clearing it, keeping To", () => {
    expect(boundsOf(ok({ from: null, to: "2019-12-31" }))).toEqual({
      from: null,
      to: "2019-12-31",
    });
  });
});
