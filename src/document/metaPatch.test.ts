import { describe, it, expect } from "vitest";
import { isPatchable, planMetaPatch, type MetaDocument } from "./metaPatch";

const doc = (
  raw: string | null,
  newline: "lf" | "crlf" = "lf",
): MetaDocument => ({
  raw,
  state: raw ? "parsed" : null,
  gap: newline === "crlf" ? "\r\n" : "\n",
  newline,
});

const patched = (
  d: MetaDocument,
  change: Parameters<typeof planMetaPatch>[1],
) => {
  const plan = planMetaPatch(d, change);
  if (!plan.ok) throw new Error(`blocked: ${plan.reason}`);
  return plan.raw;
};

describe("planMetaPatch: title", () => {
  it("rewrites only the title value, keeping comments, order and blank lines", () => {
    const raw =
      "---\n# kept\nauthor: Ann\n\ntitle: Old  # not a comment? no\n---\n";
    const plain = "---\n# kept\nauthor: Ann\n\ntitle: Old\nzeta: 1\n---\n";
    expect(planMetaPatch(doc(raw), { kind: "title", value: "New" }).ok).toBe(
      false,
    );
    expect(patched(doc(plain), { kind: "title", value: "New" })).toBe(
      "---\n# kept\nauthor: Ann\n\ntitle: New\nzeta: 1\n---\n",
    );
  });

  it("keeps CRLF line endings", () => {
    const raw = "---\r\ntitle: Old\r\ntags: [a]\r\n---\r\n";
    expect(patched(doc(raw, "crlf"), { kind: "title", value: "New" })).toBe(
      "---\r\ntitle: New\r\ntags: [a]\r\n---\r\n",
    );
  });

  it("keeps the existing quoting style and quotes values YAML would retype", () => {
    expect(
      patched(doc('---\ntitle: "Old"\n---\n'), {
        kind: "title",
        value: "A: b",
      }),
    ).toBe('---\ntitle: "A: b"\n---\n');
    expect(
      patched(doc("---\ntitle: 'Old'\n---\n"), {
        kind: "title",
        value: "It's",
      }),
    ).toBe("---\ntitle: 'It''s'\n---\n");
    expect(
      patched(doc("---\ntitle: Old\n---\n"), { kind: "title", value: "true" }),
    ).toBe('---\ntitle: "true"\n---\n');
  });

  it("adds a title before the closing line when absent", () => {
    expect(
      patched(doc("---\nauthor: Ann\n---\n"), { kind: "title", value: "Hi" }),
    ).toBe("---\nauthor: Ann\ntitle: Hi\n---\n");
  });

  it("creates a block in the document's newline style when there is none", () => {
    const plan = planMetaPatch(doc(null, "crlf"), {
      kind: "title",
      value: "Hi",
    });
    expect(plan).toEqual({
      ok: true,
      raw: "---\r\ntitle: Hi\r\n---\r\n",
      gap: "\r\n",
      changed: true,
    });
  });

  it("reports no change for the same value", () => {
    const plan = planMetaPatch(doc("---\ntitle: Same\n---\n"), {
      kind: "title",
      value: "Same",
    });
    expect(plan).toMatchObject({ ok: true, changed: false });
  });

  it("blocks folded, anchored and multi-line titles", () => {
    expect(
      planMetaPatch(doc("---\ntitle: >\n  folded\n---\n"), {
        kind: "title",
        value: "x",
      }).ok,
    ).toBe(false);
    expect(
      planMetaPatch(doc("---\ntitle: &a x\n---\n"), {
        kind: "title",
        value: "x",
      }).ok,
    ).toBe(false);
    expect(
      planMetaPatch(doc("---\ntitle: x\n---\n"), {
        kind: "title",
        value: "a\nb",
      }).ok,
    ).toBe(false);
  });
});

describe("planMetaPatch: tags", () => {
  it("appends to a flow list keeping its spacing", () => {
    expect(
      patched(doc("---\ntags: [a, b]\n---\n"), { kind: "addTag", tag: "#C" }),
    ).toBe("---\ntags: [a, b, c]\n---\n");
  });

  it("removes from a flow list", () => {
    expect(
      patched(doc("---\ntags: [a, b, c]\n---\n"), {
        kind: "removeTag",
        tag: "b",
      }),
    ).toBe("---\ntags: [a, c]\n---\n");
    expect(
      patched(doc("---\ntags: [a, b]\n---\n"), { kind: "removeTag", tag: "a" }),
    ).toBe("---\ntags: [b]\n---\n");
  });

  it("edits a block list at its indentation, keeping CRLF", () => {
    const raw = "---\r\ntags:\r\n  - a\r\n  - b\r\nauthor: x\r\n---\r\n";
    expect(patched(doc(raw, "crlf"), { kind: "addTag", tag: "c" })).toBe(
      "---\r\ntags:\r\n  - a\r\n  - b\r\n  - c\r\nauthor: x\r\n---\r\n",
    );
    expect(patched(doc(raw, "crlf"), { kind: "removeTag", tag: "a" })).toBe(
      "---\r\ntags:\r\n  - b\r\nauthor: x\r\n---\r\n",
    );
  });

  it("adds a tags line, or a block, when absent", () => {
    expect(
      patched(doc("---\ntitle: T\n---\n"), { kind: "addTag", tag: "x" }),
    ).toBe("---\ntitle: T\ntags: [x]\n---\n");
    expect(patched(doc(null), { kind: "addTag", tag: "x" })).toBe(
      "---\ntags: [x]\n---\n",
    );
  });

  it("keeps a comma or space separated scalar in its style", () => {
    expect(
      patched(doc("---\ntags: a, b\n---\n"), { kind: "addTag", tag: "c" }),
    ).toBe("---\ntags: a, b, c\n---\n");
    expect(
      patched(doc("---\ntags: a b\n---\n"), { kind: "removeTag", tag: "a" }),
    ).toBe("---\ntags: b\n---\n");
  });

  it("does nothing when the tag is already there", () => {
    expect(
      planMetaPatch(doc("---\ntags: [a]\n---\n"), { kind: "addTag", tag: "A" }),
    ).toMatchObject({
      ok: true,
      changed: false,
    });
  });

  it("refuses protected tags and invalid names", () => {
    expect(
      planMetaPatch(doc("---\ntags: [no-ask]\n---\n"), {
        kind: "removeTag",
        tag: "no-ask",
      }),
    ).toEqual({
      ok: false,
      reason: "protected",
    });
    expect(
      planMetaPatch(doc("---\ntags: [a]\n---\n"), {
        kind: "addTag",
        tag: "two words",
      }),
    ).toEqual({
      ok: false,
      reason: "invalid-tag",
    });
  });

  it("blocks lists it cannot edit exactly", () => {
    expect(
      planMetaPatch(doc('---\ntags: ["a", "b"]\n---\n'), {
        kind: "addTag",
        tag: "c",
      }).ok,
    ).toBe(false);
    expect(
      planMetaPatch(doc("---\ntags:\n  - 'a'\n---\n"), {
        kind: "addTag",
        tag: "c",
      }).ok,
    ).toBe(false);
    expect(
      planMetaPatch(doc("---\nkeywords: [a]\n---\n"), {
        kind: "removeTag",
        tag: "a",
      }).ok,
    ).toBe(false);
  });
});

describe("isPatchable", () => {
  it("allows parsed blocks and no block; blocks partial, unclosed and duplicate keys", () => {
    expect(isPatchable({ raw: null, state: null })).toBe(true);
    expect(isPatchable({ raw: "---\na: 1\n---\n", state: "parsed" })).toBe(
      true,
    );
    for (const state of ["partial", "unclosed", "duplicate-keys"] as const)
      expect(isPatchable({ raw: "---\nx\n", state })).toBe(false);
    expect(
      planMetaPatch(
        { raw: "---\nx: [\n---\n", state: "partial", gap: "\n", newline: "lf" },
        { kind: "title", value: "a" },
      ),
    ).toEqual({
      ok: false,
      reason: "blocked",
    });
  });
});
