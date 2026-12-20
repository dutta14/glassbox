import {
  displayName,
  displayTagline,
  identityOf,
  UNTITLED_WORKSPACE,
} from "./displayName";

describe("displayName", () => {
  it.each([
    ["empty", ""],
    ["spaces", "   "],
    ["tabs", "\t\t"],
    ["no-break spaces", "\u00a0\u00a0"],
    ["null", null],
    ["undefined", undefined],
  ])("shows Untitled workspace for a %s name", (_label, stored) => {
    expect(displayName(stored)).toBe(UNTITLED_WORKSPACE);
    expect(UNTITLED_WORKSPACE).toBe("Untitled workspace");
  });

  it.each([
    ["internal double spaces", "Small  observations"],
    ["surrounding spaces", "  Field notebook "],
    ["emoji", "Rain \u{1F327}\u{FE0F} log"],
    ["combining marks", "Cafe\u0301"],
    ["right-to-left text", "\u05de\u05d7\u05d1\u05e8\u05ea"],
    ["quotes", `"Field" 'notebook'`],
  ])("returns a name with %s unchanged", (_label, stored) => {
    expect(displayName(stored)).toBe(stored);
  });
});

describe("displayTagline", () => {
  it.each([
    ["empty", ""],
    ["whitespace", "  \t"],
    ["a number", 7],
    ["an object", { text: "x" }],
    ["null", null],
    ["absent", undefined],
  ])("renders no line for a %s tagline", (_label, stored) => {
    expect(displayTagline(stored)).toBeNull();
  });

  it("returns a real tagline as stored", () => {
    expect(displayTagline(" Walks, weather ")).toBe(" Walks, weather ");
  });
});

describe("identityOf", () => {
  it("takes the raw name and tagline from a manifest", () => {
    expect(
      identityOf({
        schema: 1,
        workspaceId: "ws",
        name: "",
        createdAt: "2026-03-01T10:00:00.000Z",
        tagline: 4,
      }),
    ).toEqual({ name: "", tagline: 4 });
  });
});
