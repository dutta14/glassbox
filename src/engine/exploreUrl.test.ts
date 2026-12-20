import { describe, expect, it } from "vitest";
import { explorePath, exploreSearch } from "./exploreUrl";
import { parseExploreUrl } from "./exploreParse";
import { scope } from "./explore.fixtures";
import type { Clock } from "./clock";

const clock: Clock = {
  now: new Date("2026-03-14T12:00:00.000Z"),
  timeZone: "Europe/London",
};

describe("the Explore URL", () => {
  it("round-trips a full scope, compare periods and the missing view included", () => {
    const full = scope({
      topic: "hiring",
      from: "2019-01-01",
      to: "2021-12-31",
      basis: "published",
      tags: ["travel", "work"],
      collections: ["b1", "b2"],
      timeZone: "America/Los_Angeles",
      compare: {
        a: { from: "2019-01-01", to: "2020-12-31" },
        b: { from: "2021-01-01", to: null },
      },
    });
    expect(parseExploreUrl(exploreSearch(full, "missing"), clock)).toEqual({
      scope: full,
      view: "missing",
      missingAt: false,
    });
  });

  it("writes a path under /explore", () => {
    expect(explorePath(scope())).toMatch(/^\/explore\?topic=lighthouse&/);
  });

  it("drops junk parameters, an unknown basis, a bad zone and malformed days", () => {
    const parsed = parseExploreUrl(
      "topic=x&basis=vibes&tz=Mars/Base&from=2019-1-1&to=yesterday&a=1..2&view=grid&junk=1&at=2026-01-01T00:00:00.000Z",
      clock,
    );
    expect(parsed).toEqual({
      scope: {
        topic: "x",
        from: null,
        to: null,
        basis: "created",
        tags: [],
        collections: [],
        timeZone: "Europe/London",
        capturedNow: "2026-01-01T00:00:00.000Z",
        compare: null,
      },
      view: "dated",
      missingAt: false,
    });
  });

  it("keeps an impossible day so the resolver can report it", () => {
    expect(parseExploreUrl("topic=x&from=2021-02-30", clock).scope.from).toBe(
      "2021-02-30",
    );
  });

  it("uses now when the URL has no captured time, and says so", () => {
    const parsed = parseExploreUrl("topic=x", clock);
    expect(parsed.missingAt).toBe(true);
    expect(parsed.scope.capturedNow).toBe("2026-03-14T12:00:00.000Z");
  });

  it("treats an at whose interval ceiling cannot be represented as missing, and captures now instead", () => {
    const parsed = parseExploreUrl(
      `topic=x&at=${encodeURIComponent("+275760-09-13T00:00:00.000Z")}`,
      clock,
    );
    expect(parsed.missingAt).toBe(true);
    expect(parsed.scope.capturedNow).toBe("2026-03-14T12:00:00.000Z");
  });

  it("keeps an at one millisecond before the last representable date", () => {
    const parsed = parseExploreUrl(
      `topic=x&at=${encodeURIComponent("+275760-09-12T23:59:59.999Z")}`,
      clock,
    );
    expect(parsed.missingAt).toBe(false);
  });

  it("lowercases, sorts and de-duplicates tags", () => {
    expect(
      parseExploreUrl("tag=Work&tag=art&tag=work&tag=", clock).scope.tags,
    ).toEqual(["art", "work"]);
  });

  it("never throws, whatever it is given", () => {
    for (const junk of ["", "%", "&&&", "?topic=%E0%A4%A", "a=..&b=..."])
      expect(() => parseExploreUrl(junk, clock)).not.toThrow();
  });
});
