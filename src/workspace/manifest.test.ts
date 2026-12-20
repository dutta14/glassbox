import { createMemoryFs } from "../test/memoryFs";
import { ManifestUnavailableError, readManifest } from "./manifest";
import {
  createManifest,
  ManifestExistsError,
  writeManifest,
} from "./manifestWrite";
import { reidentifyManifest } from "./identityChange";

const MANIFEST = ".glassbox/workspace.json";
const valid = {
  schema: 1 as const,
  workspaceId: "ws-field-notebook",
  name: "Field notebook",
  createdAt: "2026-03-01T10:00:00.000Z",
};

describe("readManifest", () => {
  it("reports a folder with no manifest as missing and writes nothing", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/a.md", "x");
    expect(await readManifest(fs.root)).toEqual({ kind: "missing" });
    expect(fs.mutations).toEqual([]);
  });

  it("reports a .glassbox folder without a manifest as missing", async () => {
    const fs = createMemoryFs();
    fs.seed(".glassbox/adoption-journal.json", "{}");
    expect(await readManifest(fs.root)).toEqual({ kind: "missing" });
  });

  it("reads a valid manifest, keeping unknown keys", async () => {
    const fs = createMemoryFs();
    fs.seed(MANIFEST, JSON.stringify({ ...valid, theme: "moss" }));
    expect(await readManifest(fs.root)).toEqual({
      kind: "ok",
      manifest: { ...valid, theme: "moss" },
    });
  });

  it.each([
    ["not JSON", "{oops"],
    ["a JSON array", "[]"],
    ["no schema", JSON.stringify({ workspaceId: "a" })],
    ["no workspace id", JSON.stringify({ ...valid, workspaceId: "" })],
    ["a non-string name", JSON.stringify({ ...valid, name: 4 })],
    ["missing its name", JSON.stringify({ ...valid, name: undefined })],
  ])("reports a manifest that is %s as malformed", async (_label, text) => {
    const fs = createMemoryFs();
    fs.seed(MANIFEST, text);
    expect((await readManifest(fs.root)).kind).toBe("malformed");
  });

  it("opens a manifest whose name is blank (Notes 03 D3)", async () => {
    const fs = createMemoryFs();
    fs.seed(MANIFEST, JSON.stringify({ ...valid, name: "" }));
    expect(await readManifest(fs.root)).toEqual({
      kind: "ok",
      manifest: { ...valid, name: "" },
    });
    expect(fs.mutations).toEqual([]);
  });

  it.each([
    ["a number", 7],
    ["an object", { text: "x" }],
    ["null", null],
  ])("opens a manifest whose tagline is %s", async (_label, tagline) => {
    const fs = createMemoryFs();
    fs.seed(MANIFEST, JSON.stringify({ ...valid, tagline }));
    expect(await readManifest(fs.root)).toEqual({
      kind: "ok",
      manifest: { ...valid, tagline },
    });
  });

  it("reports a newer or unknown schema as unsupported with the schema", async () => {
    const fs = createMemoryFs();
    fs.seed(MANIFEST, JSON.stringify({ ...valid, schema: 2 }));
    expect(await readManifest(fs.root)).toEqual({
      kind: "unsupported",
      schema: 2,
    });
  });

  it("reports a refused read as unreadable", async () => {
    const fs = createMemoryFs();
    fs.seed(MANIFEST, JSON.stringify(valid));
    fs.denyPermission("all");
    expect((await readManifest(fs.root)).kind).toBe("unreadable");
  });

  it("reports a manifest that fails to read as unreadable", async () => {
    const fs = createMemoryFs();
    fs.seed(MANIFEST, JSON.stringify(valid));
    fs.failReads(MANIFEST);
    expect((await readManifest(fs.root)).kind).toBe("unreadable");
  });
});

describe("createManifest", () => {
  it("creates a manifest with a fresh id for a folder that has none", async () => {
    const fs = createMemoryFs();
    const manifest = await createManifest(fs.root, "Field notebook");
    expect(manifest.schema).toBe(1);
    expect(manifest.name).toBe("Field notebook");
    expect(manifest.workspaceId).toMatch(/[0-9a-f-]{36}/);
    expect(await readManifest(fs.root)).toEqual({ kind: "ok", manifest });
  });

  it("uses the id and date it is given", async () => {
    const fs = createMemoryFs();
    const manifest = await createManifest(fs.root, "Field notebook", {
      workspaceId: "ws-1",
      createdAt: "2026-03-01T10:00:00.000Z",
    });
    expect(manifest).toMatchObject({
      workspaceId: "ws-1",
      createdAt: "2026-03-01T10:00:00.000Z",
    });
  });

  it.each([
    ["valid", JSON.stringify(valid)],
    ["malformed", "{oops"],
    ["unsupported", JSON.stringify({ ...valid, schema: 9 })],
  ])("refuses to replace a %s manifest", async (_label, text) => {
    const fs = createMemoryFs();
    fs.seed(MANIFEST, text);
    fs.clearMutations();
    await expect(createManifest(fs.root, "New")).rejects.toBeInstanceOf(
      ManifestExistsError,
    );
    expect(fs.read(MANIFEST)).toBe(text);
    expect(fs.writes()).toEqual([]);
  });
});

describe("writeManifest", () => {
  it("keeps unknown keys on disk that the caller did not pass", async () => {
    const fs = createMemoryFs();
    fs.seed(MANIFEST, JSON.stringify({ ...valid, futureField: { a: 1 } }));
    await writeManifest(fs.root, { ...valid, name: "Renamed" });
    expect(await readManifest(fs.root)).toMatchObject({
      kind: "ok",
      manifest: { name: "Renamed", futureField: { a: 1 } },
    });
  });

  it("never changes the workspace id", async () => {
    const fs = createMemoryFs();
    fs.seed(MANIFEST, JSON.stringify(valid));
    await expect(
      writeManifest(fs.root, { ...valid, workspaceId: "someone-else" }),
    ).rejects.toBeInstanceOf(ManifestUnavailableError);
    expect(JSON.parse(fs.read(MANIFEST) as string).workspaceId).toBe(
      valid.workspaceId,
    );
  });

  it.each([
    ["missing", null],
    ["malformed", "{oops"],
  ])("does not write when the manifest is %s", async (_label, text) => {
    const fs = createMemoryFs();
    if (text !== null) fs.seed(MANIFEST, text);
    await expect(writeManifest(fs.root, valid)).rejects.toBeInstanceOf(
      ManifestUnavailableError,
    );
    expect(fs.read(MANIFEST)).toBe(text);
  });
});

describe("reidentifyManifest", () => {
  it("refuses a manifest whose id is neither the expected one nor the new one", async () => {
    const fs = createMemoryFs();
    fs.seed(MANIFEST, JSON.stringify(valid));
    await expect(
      reidentifyManifest(fs.root, { from: "ws-other", to: "ws-new" }),
    ).rejects.toBeInstanceOf(ManifestUnavailableError);
    expect(fs.mutations).toEqual([]);
  });

  it("does nothing when the manifest already carries the new id", async () => {
    const fs = createMemoryFs();
    fs.seed(MANIFEST, JSON.stringify({ ...valid, workspaceId: "ws-new" }));
    await reidentifyManifest(fs.root, {
      from: valid.workspaceId,
      to: "ws-new",
    });
    expect(fs.mutations).toEqual([]);
  });
});
