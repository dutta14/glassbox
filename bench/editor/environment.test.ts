import { describe, expect, it } from "vitest";
import { changedPaths, onlyTestBlockChanged } from "./environment.ts";

const config = (testBody: string, plugins = "react()") =>
  [
    "export default defineConfig({",
    `  plugins: [${plugins}],`,
    "  test: {",
    '    environment: "jsdom",',
    testBody,
    "  },",
    "});",
  ].join("\n");

describe("onlyTestBlockChanged", () => {
  it("ignores lines added inside the vitest test block", () => {
    const before = config("    css: false,");
    const after = config('    css: false,\n    include: ["src/**"],');
    expect(onlyTestBlockChanged(before, after, "@@ -5,0 +6 @@\n+x")).toBe(true);
  });

  it("counts a change outside the test block as an app change", () => {
    const before = config("    css: false,");
    const after = config("    css: false,", "react(), other()");
    expect(onlyTestBlockChanged(before, after, "@@ -2 +2 @@\n-a\n+b")).toBe(
      false,
    );
  });

  it("counts a renamed test key as an app change", () => {
    const before = config("    css: false,");
    const after = before.replace("  test: {", "  build: {");
    expect(onlyTestBlockChanged(before, after, "@@ -3 +3 @@\n-a\n+b")).toBe(
      false,
    );
  });
});

describe("changedPaths", () => {
  it("keeps the first path whole", () => {
    expect(
      changedPaths("vite.config.ts\nsrc/App.tsx", "public/x.svg\n"),
    ).toEqual(["vite.config.ts", "src/App.tsx", "public/x.svg"]);
    expect(changedPaths("", "")).toEqual([]);
  });
});
