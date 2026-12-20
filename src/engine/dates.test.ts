import { describe, expect, it } from "vitest";
import { basisTimeOf, comparableTime, datesOf, ORIGIN } from "./dates";
import { lookup, markdown, note, record, typed } from "./explore.fixtures";

describe("datesOf: imported notes", () => {
  it("types each date by its declared kind and never substitutes another", () => {
    const n = note("a", "x", "2021-05-01T09:00:00.000Z");
    const r = record("a", "2021-05-01T09:00:00.000Z", [
      typed("published", "2018-04-02T12:00:00.000Z", "day"),
    ]);
    const dates = datesOf(n, r);
    expect(dates.created).toBeNull();
    expect(dates.published).toEqual({
      instant: "2018-04-02T12:00:00.000Z",
      precision: "day",
      origin: ORIGIN.source,
    });
  });

  it("places a backdated import in its source year as created, and in its import year as modified with the origin Import time", () => {
    const n = note("old", "x", "2021-06-01T10:00:00.000Z", {
      updatedAt: "2021-06-01T10:00:00.000Z",
    });
    const r = record("old", "2021-06-01T10:00:00.000Z", [
      typed("created", "2017-03-05T08:00:00.000Z"),
    ]);
    const dates = datesOf(n, r);
    expect(dates.created?.instant).toBe("2017-03-05T08:00:00.000Z");
    expect(dates.modified).toEqual({
      instant: "2021-06-01T10:00:00.000Z",
      precision: "instant",
      origin: ORIGIN.importTime,
    });
  });

  it("drops a typed date that cannot be read rather than guessing", () => {
    const r = record("a", "2021-01-01T00:00:00.000Z", [
      typed("created", "not a date"),
    ]);
    expect(
      datesOf(note("a", "x", "2021-01-01T00:00:00.000Z"), r).created,
    ).toBeNull();
  });
});

describe("datesOf: notes that were never imported", () => {
  it("reads a Markdown note's typed front-matter dates, with File modified time as its last change", () => {
    const n = markdown("m", "x", "2024-02-02T00:00:00.000Z", [
      typed("created", "2019-07-01T12:00:00.000Z", "day"),
    ]);
    const dates = datesOf(n, undefined);
    expect(dates.created?.precision).toBe("day");
    expect(dates.published).toBeNull();
    expect(dates.modified?.origin).toBe(ORIGIN.fileTime);
  });

  it("gives a Markdown note with no typed dates no created date", () => {
    expect(
      datesOf(markdown("m", "x", "2024-02-02T00:00:00.000Z", []), undefined)
        .created,
    ).toBeNull();
  });

  it("dates a Glassbox note by its own createdAt, saved in Glassbox", () => {
    const dates = datesOf(
      note("g", "x", "2022-01-01T00:00:00.000Z"),
      undefined,
    );
    expect(dates.created?.origin).toBe(ORIGIN.glassbox);
    expect(dates.published).toBeNull();
    expect(dates.modified?.origin).toBe(ORIGIN.saved);
  });

  it("gives a note marked dateUnknown no created date", () => {
    expect(
      datesOf(
        note("u", "x", "2022-01-01T00:00:00.000Z", { dateUnknown: true }),
        undefined,
      ).created,
    ).toBeNull();
  });

  it("returns the same object for the same note and record", () => {
    const n = note("g", "x", "2022-01-01T00:00:00.000Z");
    expect(datesOf(n, undefined)).toBe(datesOf(n, undefined));
  });
});

describe("comparableTime: day precision", () => {
  /* A day-precision date is stored at 12:00 importer-local time. It is
     placed at the start of its calendar day in the viewing zone. */
  const day = {
    instant: "2019-07-01T12:00:00.000Z",
    precision: "day" as const,
    origin: ORIGIN.source,
  };

  it("places a day at local midnight in UTC", () => {
    expect(comparableTime(day, "UTC")).toBe(Date.parse("2019-07-01T00:00Z"));
  });

  it("places a day at local midnight in America/Los_Angeles, on the same calendar day", () => {
    expect(comparableTime(day, "America/Los_Angeles")).toBe(
      Date.parse("2019-07-01T07:00Z"),
    );
  });

  it("moves a day to the next calendar day in Pacific/Kiritimati, the documented risk of a zone more than 12 hours away", () => {
    expect(comparableTime(day, "Pacific/Kiritimati")).toBe(
      Date.parse("2019-07-01T10:00Z"),
    );
  });

  it("leaves an instant where it is", () => {
    expect(
      comparableTime({ ...day, precision: "instant" }, "Pacific/Kiritimati"),
    ).toBe(Date.parse(day.instant));
  });
});

describe("basisTimeOf", () => {
  it("measures a note on the requested basis using its import record", () => {
    const n = note("old", "x", "2021-06-01T10:00:00.000Z");
    const records = lookup(
      record("old", "2021-06-01T10:00:00.000Z", [
        typed("created", "2017-03-05T08:00:00.000Z"),
      ]),
    );
    expect(basisTimeOf(n, "created", "UTC", records)).toBe(
      Date.parse("2017-03-05T08:00:00.000Z"),
    );
    expect(basisTimeOf(n, "updated", "UTC", records)).toBe(
      Date.parse("2021-06-01T10:00:00.000Z"),
    );
    expect(basisTimeOf(n, "published", "UTC", records)).toBeNull();
  });
});
