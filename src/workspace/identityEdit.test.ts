// Contract: specs/roadmap-architecture/notes-03-workspace-identity.md (Validation)
import { createMemoryFs, domError, type MemoryFs } from "../test/memoryFs";
import { readManifest } from "./manifest";
import {
  countGraphemes,
  draftOf,
  isLegacyOverLimit,
  saveIdentity,
  validateIdentity,
  type IdentityBase,
} from "./identityEdit";

const MANIFEST = ".glassbox/workspace.json";
const ID = "ws-field";

interface Seed {
  name?: string;
  tagline?: unknown;
  extra?: Record<string, unknown>;
}

const manifestOf = ({ name = "Field notebook", tagline, extra }: Seed) => ({
  schema: 1,
  workspaceId: ID,
  name,
  createdAt: "2026-03-01T10:00:00.000Z",
  ...(tagline === undefined ? {} : { tagline }),
  ...extra,
});

const seed = (fs: MemoryFs, value: Seed = {}) =>
  fs.seed(MANIFEST, `${JSON.stringify(manifestOf(value), null, 2)}\n`);

const setup = (value: Seed = {}) => {
  const fs = createMemoryFs("field-notebook");
  seed(fs, value);
  fs.seed("notes/17.md", "# Tide tables\n");
  fs.clearMutations();
  const base: IdentityBase = {
    workspaceId: ID,
    name: value.name ?? "Field notebook",
    tagline: value.tagline,
  };
  return { fs, base };
};

const onDisk = (fs: MemoryFs) => JSON.parse(fs.read(MANIFEST) ?? "null");

const repeat = (unit: string, n: number) => Array(n).fill(unit).join("");

describe("countGraphemes", () => {
  it.each([
    ["a family emoji ZWJ sequence", "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}"],
    ["a flag", "\u{1F1EF}\u{1F1F5}"],
    ["e with a combining acute", "e\u0301"],
    ["a Hangul jamo sequence", "\u1100\u1161\u11A8"],
  ])("counts %s as one character", (_label, value) => {
    expect(countGraphemes(value)).toBe(1);
  });

  it("falls back to code points without Intl.Segmenter, which never under-counts", () => {
    const intl = Intl as { Segmenter?: unknown };
    const original = intl.Segmenter;
    intl.Segmenter = undefined;
    try {
      const value = repeat("e\u0301", 61);
      expect(countGraphemes(value)).toBe(122);
      const base: IdentityBase = {
        workspaceId: ID,
        name: "x",
        tagline: undefined,
      };
      expect(
        validateIdentity({ name: repeat("a", 121), tagline: "" }, base).name,
      ).toEqual({ kind: "too-long", limit: 120, count: 121 });
    } finally {
      intl.Segmenter = original;
    }
  });
});

describe("validateIdentity", () => {
  const base: IdentityBase = {
    workspaceId: ID,
    name: "Field",
    tagline: undefined,
  };

  it.each([
    ["name", 120, true],
    ["name", 121, false],
    ["tagline", 240, true],
    ["tagline", 241, false],
  ] as const)("checks the %s at %i grapheme clusters", (field, n, ok) => {
    // Each unit is one cluster of several code points.
    const value = repeat("\u{1F1EF}\u{1F1F5}", n);
    const draft = { name: "Field", tagline: "", [field]: value };
    const error = validateIdentity(draft, base)[field];
    expect(error ?? null).toEqual(
      ok
        ? null
        : { kind: "too-long", limit: field === "name" ? 120 : 240, count: n },
    );
  });

  it.each([
    ["a line break", "a\nb"],
    ["a tab", "a\tb"],
    ["U+0000", "a\u0000b"],
  ])("rejects %s as a control character", (_label, value) => {
    expect(validateIdentity({ name: value, tagline: value }, base)).toEqual({
      name: { kind: "control" },
      tagline: { kind: "control" },
    });
  });

  it("rejects an unpaired surrogate", () => {
    expect(
      validateIdentity({ name: "a\uD83Db", tagline: "" }, base).name,
    ).toEqual({ kind: "surrogate" });
  });

  it("measures the trimmed value", () => {
    expect(
      validateIdentity({ name: `  ${repeat("a", 120)}  `, tagline: "" }, base),
    ).toEqual({});
  });

  it("never checks a legacy over-limit value that was not edited, and checks it once it is", () => {
    const long = repeat("n", 500);
    const legacy: IdentityBase = {
      workspaceId: ID,
      name: long,
      tagline: undefined,
    };
    expect(isLegacyOverLimit("name", legacy)).toBe(true);
    expect(validateIdentity({ name: long, tagline: "New" }, legacy)).toEqual(
      {},
    );
    expect(
      validateIdentity({ name: `${long}x`, tagline: "" }, legacy).name,
    ).toEqual({ kind: "too-long", limit: 120, count: 501 });
  });
});

describe("saveIdentity", () => {
  it("trims, writes only workspace.json, keeps unknown keys and their order, and never changes the ids", async () => {
    const { fs, base } = setup({
      extra: { copiedFrom: "ws-old", theme: { moss: true } },
    });
    const notesBefore = fs.read("notes/17.md");
    const outcome = await saveIdentity(fs.root, base, {
      name: "  Small  observations  ",
      tagline: " Walks, weather, and unfinished thoughts. ",
    });
    expect(outcome).toEqual({
      kind: "saved",
      name: "Small  observations",
      tagline: "Walks, weather, and unfinished thoughts.",
    });
    expect(fs.mutations).toEqual([{ op: "write", path: MANIFEST }]);
    const written = onDisk(fs);
    expect(Object.keys(written)).toEqual([
      "schema",
      "workspaceId",
      "name",
      "createdAt",
      "copiedFrom",
      "theme",
      "tagline",
    ]);
    expect(written).toMatchObject({
      workspaceId: ID,
      createdAt: "2026-03-01T10:00:00.000Z",
      copiedFrom: "ws-old",
      theme: { moss: true },
    });
    expect(fs.read("notes/17.md")).toBe(notesBefore);
  });

  it("stores a whitespace-only name as an empty string and a blank tagline as no key", async () => {
    const { fs, base } = setup({ tagline: "Old line" });
    const outcome = await saveIdentity(fs.root, base, {
      name: "   ",
      tagline: "  ",
    });
    expect(outcome).toEqual({ kind: "saved", name: "", tagline: undefined });
    const written = onDisk(fs);
    expect(written.name).toBe("");
    expect("tagline" in written).toBe(false);
    expect((await readManifest(fs.root)).kind).toBe("ok");
  });

  it.each([
    "\u202eevil",
    "<img src=x onerror=alert(1)>",
    "[x](javascript:alert(1))",
    '"quotes" and \\ backslash',
  ])("round-trips %s byte-exactly", async (value) => {
    const { fs, base } = setup();
    expect(
      await saveIdentity(fs.root, base, { name: value, tagline: value }),
    ).toEqual({
      kind: "saved",
      name: value,
      tagline: value,
    });
    const manifest = await readManifest(fs.root);
    expect(manifest.kind === "ok" && manifest.manifest.name).toBe(value);
    expect(manifest.kind === "ok" && manifest.manifest.tagline).toBe(value);
  });

  it("keeps a legacy 500-character name byte-identical when only the tagline changes", async () => {
    const long = repeat("n", 500);
    const { fs, base } = setup({ name: long });
    const outcome = await saveIdentity(fs.root, base, {
      name: long,
      tagline: "Short",
    });
    expect(outcome.kind).toBe("saved");
    expect(onDisk(fs).name).toBe(long);
  });

  it("refuses an over-limit edit with no I/O and reports the count", async () => {
    const { fs, base } = setup();
    const outcome = await saveIdentity(fs.root, base, {
      name: repeat("a", 121),
      tagline: "",
    });
    expect(outcome).toEqual({
      kind: "invalid",
      errors: { name: { kind: "too-long", limit: 120, count: 121 } },
    });
    expect(fs.mutations).toEqual([]);
  });

  it("keeps a hand-edited non-string tagline when only the name changes", async () => {
    const { fs, base } = setup({ tagline: { odd: 1 } });
    expect(draftOf(base)).toEqual({ name: "Field notebook", tagline: "" });
    await saveIdentity(fs.root, base, { name: "Renamed", tagline: "" });
    expect(onDisk(fs)).toMatchObject({ name: "Renamed", tagline: { odd: 1 } });
  });

  it.each<[string, { name?: string; tagline?: string }]>([
    ["name", { name: "Edited elsewhere" }],
    ["tagline", { tagline: "Edited elsewhere" }],
  ])(
    "reports changed-elsewhere when the %s on disk differs, and writes nothing",
    async (_label, change) => {
      const { fs, base } = setup();
      seed(fs, change);
      fs.clearMutations();
      const outcome = await saveIdentity(fs.root, base, {
        name: "Mine",
        tagline: "",
      });
      expect(outcome).toEqual({
        kind: "changed-elsewhere",
        disk: {
          name: change.name ?? "Field notebook",
          tagline: change.tagline,
        },
      });
      expect(fs.mutations).toEqual([]);
    },
  );

  it("is not a conflict when only an unknown key changed, and keeps that key", async () => {
    const { fs, base } = setup();
    seed(fs, { extra: { addedLater: [1, 2] } });
    const outcome = await saveIdentity(fs.root, base, {
      name: "Mine",
      tagline: "",
    });
    expect(outcome.kind).toBe("saved");
    expect(onDisk(fs)).toMatchObject({ name: "Mine", addedLater: [1, 2] });
  });

  it("refuses a folder that now holds a different workspace", async () => {
    const { fs, base } = setup();
    fs.seed(
      MANIFEST,
      JSON.stringify({ ...manifestOf({}), workspaceId: "ws-other" }),
    );
    fs.clearMutations();
    expect(
      await saveIdentity(fs.root, base, { name: "Mine", tagline: "" }),
    ).toEqual({ kind: "other-workspace" });
    expect(fs.mutations).toEqual([]);
  });

  it.each([
    ["missing", null],
    ["malformed", "{oops"],
    ["unsupported", JSON.stringify({ ...manifestOf({}), schema: 2 })],
  ])(
    "fails as unavailable for a %s manifest without creating one",
    async (_label, text) => {
      const fs = createMemoryFs("field-notebook");
      if (text !== null) fs.seed(MANIFEST, text);
      else fs.seedDir(".glassbox");
      fs.clearMutations();
      const outcome = await saveIdentity(
        fs.root,
        { workspaceId: ID, name: "Field notebook", tagline: undefined },
        { name: "Mine", tagline: "" },
      );
      expect(outcome).toMatchObject({ kind: "failed", reason: "unavailable" });
      expect(fs.mutations).toEqual([]);
      expect(fs.read(MANIFEST)).toBe(text);
    },
  );

  it("reports a refused write as a permission failure", async () => {
    const { fs, base } = setup();
    const before = fs.read(MANIFEST);
    fs.denyPermission("writes");
    expect(
      await saveIdentity(fs.root, base, { name: "Mine", tagline: "" }),
    ).toMatchObject({ kind: "failed", reason: "permission" });
    expect(fs.read(MANIFEST)).toBe(before);
  });

  it("reports a refused read as a permission failure", async () => {
    const { fs, base } = setup();
    fs.denyPermission("all");
    expect(
      await saveIdentity(fs.root, base, { name: "Mine", tagline: "" }),
    ).toMatchObject({ kind: "failed", reason: "permission" });
  });

  it("reports a full disk as a quota failure", async () => {
    const { fs, base } = setup();
    fs.failQuota();
    expect(
      await saveIdentity(fs.root, base, { name: "Mine", tagline: "" }),
    ).toMatchObject({ kind: "failed", reason: "quota" });
    expect(onDisk(fs).name).toBe("Field notebook");
  });

  it("reports an interrupted write and leaves the previous manifest readable with the old name", async () => {
    const { fs, base } = setup();
    fs.failWrites({ stage: "close" });
    expect(
      await saveIdentity(fs.root, base, { name: "Mine", tagline: "" }),
    ).toMatchObject({ kind: "failed", reason: "write" });
    const manifest = await readManifest(fs.root);
    expect(manifest.kind === "ok" && manifest.manifest.name).toBe(
      "Field notebook",
    );
  });

  it("reports a failed first write the same way", async () => {
    const { fs, base } = setup();
    fs.failNextWrite();
    expect(
      await saveIdentity(fs.root, base, { name: "Mine", tagline: "" }),
    ).toMatchObject({ kind: "failed", reason: "write" });
    expect(onDisk(fs).name).toBe("Field notebook");
  });

  it("reports a read-back that does not match what was written", async () => {
    const { fs, base } = setup();
    let reads = 0;
    const tampering = {
      getDirectoryHandle: async (
        name: string,
        options?: { create?: boolean },
      ) => {
        const dir = await fs.root.getDirectoryHandle(name, options);
        return {
          getFileHandle: async (file: string, opts?: { create?: boolean }) => {
            const handle = await dir.getFileHandle(file, opts);
            return {
              createWritable: () => handle.createWritable(),
              getFile: async () => {
                reads += 1;
                return reads === 2 ? new File(["{}"], file) : handle.getFile();
              },
            };
          },
        };
      },
    } as unknown as FileSystemDirectoryHandle;
    expect(
      await saveIdentity(tampering, base, { name: "Mine", tagline: "" }),
    ).toMatchObject({ kind: "failed", reason: "verify" });
  });

  it("writes nothing when the edit trims back to what is stored", async () => {
    const { fs, base } = setup();
    expect(
      await saveIdentity(fs.root, base, {
        name: "Field notebook ",
        tagline: "",
      }),
    ).toMatchObject({ kind: "saved", name: "Field notebook" });
    expect(fs.mutations).toEqual([]);
  });

  it("maps a refusal raised mid-write to permission", async () => {
    const { fs, base } = setup();
    fs.failWrites({ error: domError("NotAllowedError", "No.") });
    expect(
      await saveIdentity(fs.root, base, { name: "Mine", tagline: "" }),
    ).toMatchObject({ kind: "failed", reason: "permission" });
  });
});
