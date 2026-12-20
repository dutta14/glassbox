import { describe, it, expect, vi } from "vitest";
import type { Note } from "../types";
import type { ImportWriteResult } from "../hooks/useNotes";
import { emptyProvenance, type ProvenanceDoc } from "../provenance/types";
import { contentRevision } from "../provenance/evidence";
import { buildPreview, TAGS_OR_FORMAT, UPDATE_LOCKED } from "./preview";
import { readSource } from "./source";
import {
  COMMIT_FAILED,
  NOT_SAVED_YET,
  defaultChoice,
  planImport,
  retryFailed,
  runImport,
  type RunDeps,
} from "./run";
import type { PreviewRow, RowChoice } from "./types";

const src = (text: string, path: string) =>
  readSource(new File([text], path.split("/").pop()!), path);

/** A library and provenance document that behave like the real stores. */
const harness = (
  initial: Note[] = [],
  doc: ProvenanceDoc = emptyProvenance(),
) => {
  const state = {
    notes: [...initial],
    doc,
    commits: 0,
    writes: [] as string[],
  };
  const failWrite = new Map<
    string,
    Extract<ImportWriteResult, { ok: false }>
  >();
  let failCommit: number | null = null;
  const deps: RunDeps = {
    commit: async (mutate) => {
      state.commits += 1;
      if (failCommit === state.commits) throw new Error("commit failed");
      state.doc = { ...mutate(state.doc), revision: state.doc.revision + 1 };
      return state.doc;
    },
    importNotes: async (notes, onResult) => {
      for (const n of notes) {
        state.writes.push(n.id);
        const failure = failWrite.get(n.id);
        if (failure) {
          onResult(n.id, failure);
          continue;
        }
        state.notes = [...state.notes.filter((x) => x.id !== n.id), n];
        onResult(n.id, { ok: true });
      }
    },
  };
  return {
    state,
    deps,
    failWrite,
    failCommitNumber: (n: number) => {
      failCommit = n;
    },
  };
};

let counter = 0;
const plan = (
  rows: PreviewRow[],
  h: ReturnType<typeof harness>,
  choices = new Map<string, RowChoice>(),
) =>
  planImport(rows, choices, {
    importedAt: "2026-03-01T10:00:00.000Z",
    createId: () => `new-${++counter}`,
    library: h.state.notes,
    doc: h.state.doc,
  });

const quiet = () =>
  vi.spyOn(console, "error").mockImplementation(() => undefined);

describe("planImport", () => {
  it("keeps the source date as createdAt and marks undated notes", async () => {
    const h = harness();
    const rows = buildPreview(
      [
        await src("---\ndate: 2019-11-06\n---\nDated", "d.md"),
        await src("Undated", "u.md"),
      ],
      [],
      h.state.doc,
    );
    const [dated, undated] = plan(rows, h).notes.map((p) => p.note);
    expect(new Date(dated.createdAt).getDate()).toBe(6);
    expect(dated.dateUnknown).toBeUndefined();
    expect(undated.createdAt).toBe("2026-03-01T10:00:00.000Z");
    expect(undated.dateUnknown).toBe(true);
  });

  it("adds no-ask when the owner keeps a note out of Ask, and records the owner's authorship", async () => {
    const h = harness();
    const rows = buildPreview([await src("Words", "a.md")], [], h.state.doc);
    const choices = new Map([
      [
        rows[0].key,
        {
          ...defaultChoice(rows[0]),
          keepOutOfAsk: true,
          authorship: "owner" as const,
        },
      ],
    ]);
    const [planned] = plan(rows, h, choices).notes;
    expect(planned.note.tags).toEqual(["no-ask"]);
    expect(planned.record.authorship).toMatchObject({
      classification: "owner",
      origin: "owner declaration",
      metaRevision: 1,
    });
    expect(planned.record.importedRevision).toBe(contentRevision(planned.note));
  });

  it("skips rows that are not selected, with a reason", async () => {
    const h = harness();
    const rows = buildPreview(
      [await src("---\ntags: [no-ask]\n---\nx", "x.md")],
      [],
      h.state.doc,
    );
    const p = plan(rows, h);
    expect(p.notes).toEqual([]);
    expect(p.skipped).toEqual([{ path: "x.md", reason: "Not selected" }]);
  });
});

describe("runImport", () => {
  it("commits pending, writes, then records saved", async () => {
    const h = harness();
    const rows = buildPreview([await src("Words", "a.md")], [], h.state.doc);
    const p = plan(rows, h);
    const id = p.notes[0].note.id;
    const commit = h.deps.commit;
    const states: string[] = [];
    h.deps.commit = async (mutate) => {
      const doc = await commit(mutate);
      states.push(doc.records[id].state);
      return doc;
    };
    const report = await runImport(p, h.deps);
    expect(states).toEqual(["pending", "saved"]);
    expect(report.counts).toEqual({
      saved: 1,
      skipped: 0,
      failed: 0,
      pending: 0,
    });
    expect(h.state.notes.map((n) => n.id)).toEqual([id]);
  });

  it("reports quota and permission failures per row and leaves them pending", async () => {
    const h = harness();
    const rows = buildPreview(
      [
        await src("One", "1.md"),
        await src("Two", "2.md"),
        await src("Three", "3.md"),
      ],
      [],
      h.state.doc,
    );
    const p = plan(rows, h);
    h.failWrite.set(p.notes[1].note.id, {
      ok: false,
      failure: "quota",
      message: "full",
    });
    h.failWrite.set(p.notes[2].note.id, {
      ok: false,
      failure: "permission",
      message: "no",
    });
    const report = await runImport(p, h.deps);
    expect(report.rows.map((r) => [r.path, r.outcome, r.reason])).toEqual([
      ["1.md", "saved", undefined],
      ["2.md", "failed", "Not saved: there's no storage space left"],
      ["3.md", "failed", "Not saved: Glassbox isn't allowed to write here"],
    ]);
    expect(h.state.doc.records[p.notes[1].note.id].state).toBe("pending");
  });

  it("retries only the failed rows, with the same ids, and never doubles a note", async () => {
    const h = harness();
    const rows = buildPreview(
      [await src("One", "1.md"), await src("Two", "2.md")],
      [],
      h.state.doc,
    );
    const p = plan(rows, h);
    const failedId = p.notes[1].note.id;
    h.failWrite.set(failedId, { ok: false, failure: "quota", message: "full" });
    const first = await runImport(p, h.deps);
    h.failWrite.clear();
    h.state.writes = [];
    const second = await retryFailed(first, h.deps);
    expect(h.state.writes).toEqual([failedId]);
    expect(second.counts).toEqual({
      saved: 2,
      skipped: 0,
      failed: 0,
      pending: 0,
    });
    expect(h.state.notes).toHaveLength(2);
    expect(h.state.doc.records[failedId].state).toBe("saved");
  });

  it("a new preview after a failure reuses the pending id", async () => {
    const h = harness();
    const rows = buildPreview([await src("One", "1.md")], [], h.state.doc);
    const p = plan(rows, h);
    h.failWrite.set(p.notes[0].note.id, {
      ok: false,
      failure: "other",
      message: "x",
    });
    await runImport(p, h.deps);
    const again = buildPreview(
      [await src("One", "1.md")],
      h.state.notes,
      h.state.doc,
    );
    expect(again[0].noteId).toBe(p.notes[0].note.id);
  });

  it("re-importing the same selection writes nothing at all", async () => {
    const h = harness();
    const sources = [await src("One", "1.md"), await src("Two", "2.md")];
    await runImport(plan(buildPreview(sources, [], h.state.doc), h), h.deps);
    const commits = h.state.commits;
    const writes = h.state.writes.length;
    const rows = buildPreview(sources, h.state.notes, h.state.doc);
    expect(rows.map((r) => r.status)).toEqual([
      "Already imported",
      "Already imported",
    ]);
    const report = await runImport(plan(rows, h), h.deps);
    expect(h.state.commits).toBe(commits);
    expect(h.state.writes).toHaveLength(writes);
    expect(report.counts.saved).toBe(0);
  });

  it("aborts without writing when the first commit fails", async () => {
    const restore = quiet();
    const h = harness();
    h.failCommitNumber(1);
    const rows = buildPreview([await src("One", "1.md")], [], h.state.doc);
    const report = await runImport(plan(rows, h), h.deps);
    restore.mockRestore();
    expect(report.aborted).toBe(true);
    expect(report.rows[0]).toMatchObject({
      outcome: "failed",
      reason: COMMIT_FAILED,
    });
    expect(h.state.writes).toEqual([]);
  });

  it("keeps a saved note saved when only the final commit fails", async () => {
    const restore = quiet();
    const h = harness();
    h.failCommitNumber(2);
    const rows = buildPreview([await src("One", "1.md")], [], h.state.doc);
    const report = await runImport(plan(rows, h), h.deps);
    restore.mockRestore();
    expect(report.rows[0]).toMatchObject({
      outcome: "saved",
      reason:
        "Saved. Where it came from will be recorded the next time this workspace opens.",
    });
  });

  describe("a pending record whose note was written", () => {
    /* The final commit fails: the note is in the library, its record still
       pending. A second import must not treat it as new and write over it. */
    const landedButPending = async () => {
      const restore = quiet();
      const h = harness();
      h.failCommitNumber(2);
      const rows = buildPreview([await src("One", "1.md")], [], h.state.doc);
      await runImport(plan(rows, h), h.deps);
      restore.mockRestore();
      h.failCommitNumber(-1);
      const id = rows[0].noteId ?? h.state.notes[0].id;
      expect(h.state.doc.records[id].state).toBe("pending");
      return { h, id };
    };

    it("reads as already imported when the note is as written", async () => {
      const { h } = await landedButPending();
      const again = buildPreview(
        [await src("One", "1.md")],
        h.state.notes,
        h.state.doc,
      );
      expect(again[0]).toMatchObject({
        status: "Already imported",
        selectable: false,
      });
      expect(plan(again, h).notes).toEqual([]);
    });

    it("is a changed source, edited since import, when the note was edited", async () => {
      const { h, id } = await landedButPending();
      h.state.notes = h.state.notes.map((n) =>
        n.id === id ? { ...n, body: "Edited here" } : n,
      );
      const again = buildPreview(
        [await src("One", "1.md")],
        h.state.notes,
        h.state.doc,
      );
      expect(again[0]).toMatchObject({
        status: "Needs review",
        selectedByDefault: false,
        changed: { editedSinceImport: true },
        noteId: id,
      });
      const p = plan(again, h);
      expect(p.notes).toEqual([]);
      const update = plan(
        again,
        h,
        new Map([
          [
            again[0].key,
            { ...defaultChoice(again[0]), changeAction: "update" as const },
          ],
        ]),
      );
      expect(update.notes[0]).toMatchObject({ kind: "update" });
    });
  });

  it("leaves rows with no write result pending, never saved", async () => {
    const restore = quiet();
    const h = harness();
    const rows = buildPreview([await src("One", "1.md")], [], h.state.doc);
    h.deps.importNotes = async () => {
      throw new Error("tab closed");
    };
    const report = await runImport(plan(rows, h), h.deps);
    restore.mockRestore();
    expect(report.rows[0]).toMatchObject({
      outcome: "pending",
      reason: NOT_SAVED_YET,
    });
  });
});

describe("changed sources", () => {
  const setup = async () => {
    const h = harness();
    await runImport(
      plan(buildPreview([await src("First", "a.md")], [], h.state.doc), h),
      h.deps,
    );
    const changed = buildPreview(
      [await src("Second", "a.md")],
      h.state.notes,
      h.state.doc,
    );
    return { h, row: changed[0] };
  };

  it("writes nothing by default", async () => {
    const { h, row } = await setup();
    const p = plan([row], h);
    expect(p.notes).toEqual([]);
    expect(p.skipped).toHaveLength(1);
  });

  it("Update replaces the note under the same id and bumps nothing when authorship is unchanged", async () => {
    const { h, row } = await setup();
    const p = plan(
      [row],
      h,
      new Map([
        [row.key, { ...defaultChoice(row), changeAction: "update" as const }],
      ]),
    );
    expect(p.notes[0]).toMatchObject({ kind: "update" });
    expect(p.notes[0].note.id).toBe(row.noteId);
    await runImport(p, h.deps);
    expect(h.state.notes).toHaveLength(1);
    expect(h.state.notes[0].body).toBe("Second");
    expect(h.state.doc.records[row.noteId!].authorship.metaRevision).toBe(1);
  });

  /* Review fix (notes-04): an Update builds a note without the file's source,
     which the folder store would write as a new Glassbox file before deleting
     the user's original. A Markdown document offers only Keep and Skip. */
  it("never updates a note that is an ordinary Markdown file in the folder", async () => {
    const { h } = await setup();
    h.state.notes = h.state.notes.map((n) => ({
      ...n,
      source: {
        path: "river.md",
        kind: "markdown" as const,
        titleSource: "first heading" as const,
        diagnostics: [],
        metadataLocked: true,
        rawFrontMatter: null,
        revision: "r",
        idOrigin: "registry" as const,
        newline: "lf" as const,
        declaredAuthorship: null,
        text: n.body,
      },
    }));
    const [row] = buildPreview(
      [await src("Second", "a.md")],
      h.state.notes,
      h.state.doc,
    );
    expect(row.changed?.updateLocked).toBe(UPDATE_LOCKED);
    expect(row.reviewReasons).toContain(UPDATE_LOCKED);

    const p = plan(
      [row],
      h,
      new Map([
        [row.key, { ...defaultChoice(row), changeAction: "update" as const }],
      ]),
    );
    expect(p.notes).toEqual([]);
    await runImport(p, h.deps);
    expect(h.state.writes).toHaveLength(1); // the first import only
    expect(h.state.notes[0].body).toBe("First");

    const keep = plan(
      [row],
      h,
      new Map([
        [row.key, { ...defaultChoice(row), changeAction: "keep" as const }],
      ]),
    );
    expect(keep.keepCurrent).toHaveLength(1);
  });

  it("Update keeps the note's verse format and Keep out of Ask", async () => {
    const { h } = await setup();
    h.state.notes = h.state.notes.map((n) => ({
      ...n,
      tags: [...n.tags, "no-ask"],
      format: "verse" as const,
    }));
    const [row] = buildPreview(
      [await src("Second", "a.md")],
      h.state.notes,
      h.state.doc,
    );
    expect(row.changed).toMatchObject({
      keptOutOfAsk: true,
      tagsOrFormatDiffer: true,
    });
    expect(row.reviewReasons).toContain(TAGS_OR_FORMAT);
    const choice = defaultChoice(row);
    expect(choice.keepOutOfAsk).toBe(true);
    const p = plan(
      [row],
      h,
      new Map([[row.key, { ...choice, changeAction: "update" as const }]]),
    );
    expect(p.notes[0].note).toMatchObject({
      body: "Second",
      format: "verse",
      tags: ["no-ask"],
    });
  });

  it("a failed Update restores the note's previous provenance", async () => {
    const { h, row } = await setup();
    const before = h.state.doc.records[row.noteId!];
    const p = plan(
      [row],
      h,
      new Map([
        [row.key, { ...defaultChoice(row), changeAction: "update" as const }],
      ]),
    );
    h.failWrite.set(row.noteId!, {
      ok: false,
      failure: "quota",
      message: "full",
    });
    await runImport(p, h.deps);
    expect(h.state.doc.records[row.noteId!]).toEqual(before);
  });

  it("Keep current remembers the source revision and writes no note", async () => {
    const { h, row } = await setup();
    const writes = h.state.writes.length;
    const p = plan(
      [row],
      h,
      new Map([
        [row.key, { ...defaultChoice(row), changeAction: "keep" as const }],
      ]),
    );
    const report = await runImport(p, h.deps);
    expect(h.state.writes).toHaveLength(writes);
    expect(report.rows[0]).toMatchObject({
      outcome: "skipped",
      reason: "Kept the current version",
    });
    const again = buildPreview([row.source], h.state.notes, h.state.doc);
    expect(again[0].reason).toBe("You kept the current version of this note");
  });
});
