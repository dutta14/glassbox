import { describe, expect, it } from "vitest";
import {
  addLocalDays,
  localMidnight,
  parseLocalDate,
  startOfLocalDay,
  startOfLocalMonth,
  startOfLocalWeek,
} from "./clock";

const LA = "America/Los_Angeles";
const iso = (d: Date) => d.toISOString();
const HOUR = 3_600_000;

describe("local calendar math", () => {
  it("finds local midnight in UTC", () => {
    expect(iso(startOfLocalDay(new Date("2026-03-14T12:00:00Z"), "UTC"))).toBe(
      "2026-03-14T00:00:00.000Z",
    );
  });

  it("finds local midnight in Los Angeles in standard and daylight time", () => {
    expect(iso(startOfLocalDay(new Date("2026-01-10T20:00:00Z"), LA))).toBe(
      "2026-01-10T08:00:00.000Z",
    );
    expect(iso(startOfLocalDay(new Date("2026-07-10T20:00:00Z"), LA))).toBe(
      "2026-07-10T07:00:00.000Z",
    );
  });

  it("counts the spring-forward day as 23 hours, not 24", () => {
    const day = startOfLocalDay(new Date("2026-03-08T20:00:00Z"), LA);
    const next = addLocalDays(day, 1, LA);
    expect(iso(day)).toBe("2026-03-08T08:00:00.000Z");
    expect(iso(next)).toBe("2026-03-09T07:00:00.000Z");
    expect(next.getTime() - day.getTime()).toBe(23 * HOUR);
  });

  it("counts the fall-back day as 25 hours, not 24", () => {
    const day = startOfLocalDay(new Date("2026-11-01T20:00:00Z"), LA);
    const next = addLocalDays(day, 1, LA);
    expect(iso(day)).toBe("2026-11-01T07:00:00.000Z");
    expect(iso(next)).toBe("2026-11-02T08:00:00.000Z");
    expect(next.getTime() - day.getTime()).toBe(25 * HOUR);
  });

  it("starts weeks on Monday", () => {
    // Saturday 14 March 2026.
    expect(iso(startOfLocalWeek(new Date("2026-03-14T12:00:00Z"), "UTC"))).toBe(
      "2026-03-09T00:00:00.000Z",
    );
    // A Monday is its own week start.
    expect(iso(startOfLocalWeek(new Date("2026-03-09T00:00:00Z"), "UTC"))).toBe(
      "2026-03-09T00:00:00.000Z",
    );
  });

  it("moves between months across a year boundary", () => {
    const now = new Date("2026-01-15T12:00:00Z");
    expect(iso(startOfLocalMonth(now, "UTC"))).toBe("2026-01-01T00:00:00.000Z");
    expect(iso(startOfLocalMonth(now, "UTC", -1))).toBe(
      "2025-12-01T00:00:00.000Z",
    );
  });

  it("normalises an overflowing day into the next month", () => {
    expect(iso(localMidnight({ year: 2026, month: 2, day: 29 }, "UTC"))).toBe(
      "2026-03-01T00:00:00.000Z",
    );
  });

  it("parses date input values and rejects anything else", () => {
    expect(parseLocalDate("2026-03-01")).toEqual({
      year: 2026,
      month: 3,
      day: 1,
    });
    expect(parseLocalDate("")).toBeNull();
    expect(parseLocalDate("03/01/2026")).toBeNull();
  });
});

/* Zones whose clocks jump forward at midnight: that day has no 00:00, so it
   begins at 01:00, the first instant after the gap. */
describe("days that begin after a midnight gap", () => {
  it.each([
    [
      "America/Santiago",
      { year: 2026, month: 9, day: 6 },
      "2026-09-06T04:00:00.000Z",
    ],
    [
      "America/Havana",
      { year: 2026, month: 3, day: 8 },
      "2026-03-08T05:00:00.000Z",
    ],
  ])(
    "starts the transition day in %s at the end of the gap",
    (zone, date, iso) => {
      expect(localMidnight(date, zone).toISOString()).toBe(iso);
    },
  );

  it("starts the day before and the day after at their own midnights", () => {
    const z = "America/Santiago";
    expect(
      localMidnight({ year: 2026, month: 9, day: 5 }, z).toISOString(),
    ).toBe("2026-09-05T04:00:00.000Z");
    expect(
      localMidnight({ year: 2026, month: 9, day: 7 }, z).toISOString(),
    ).toBe("2026-09-07T03:00:00.000Z");
  });

  it("never returns an instant on the previous local date", () => {
    const z = "America/Santiago";
    const start = startOfLocalDay(new Date("2026-09-06T15:00:00Z"), z);
    expect(start.toISOString()).toBe("2026-09-06T04:00:00.000Z");
    expect(addLocalDays(start, -1, z).toISOString()).toBe(
      "2026-09-05T04:00:00.000Z",
    );
    expect(addLocalDays(start, 1, z).toISOString()).toBe(
      "2026-09-07T03:00:00.000Z",
    );
  });
});
