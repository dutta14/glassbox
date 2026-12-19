import { parseNote, serialiseNote } from "../storage/markdown";
import { note } from "../test/workspaceFixtures";
import { noteToMarkdown, recordToJson } from "./records";

describe("noteToMarkdown", () => {
  it("writes exactly what the app writes for a note with no extra fields", () => {
    const record = note("n1", "The footbridge", "Planks.", {
      tags: ["walks"],
      format: "verse",
    });
    expect(noteToMarkdown(record)).toEqual({
      ok: true,
      text: serialiseNote(record),
    });
  });

  it("keeps unknown fields in the file without disturbing the note", () => {
    const built = noteToMarkdown(
      note("n1", "The footbridge", "Planks.", { mood: "calm" }),
    );
    expect(built.ok && built.text).toContain('mood: "calm"');
    const parsed = built.ok && parseNote(built.text);
    expect(parsed && parsed.ok && parsed.note.body).toBe("Planks.");
  });

  it("writes under another id when asked, leaving the rest alone", () => {
    const built = noteToMarkdown(note("n1", "The footbridge"), "n9");
    const parsed = built.ok && parseNote(built.text);
    expect(parsed && parsed.ok && parsed.note).toMatchObject({
      id: "n9",
      title: "The footbridge",
    });
  });

  it.each([
    ["an id with a slash", note("a/b", "T")],
    [
      "an unknown field with an unsafe name",
      note("n1", "T", "x", { "a b": 1 }),
    ],
    [
      "a date that does not parse",
      note("n1", "T", "x", { createdAt: "yesterday" }),
    ],
  ])("refuses %s rather than writing a lossy file", (_label, record) => {
    expect(noteToMarkdown(record).ok).toBe(false);
  });
});

describe("recordToJson", () => {
  it("writes the record verbatim, with another id when asked", () => {
    const record = { id: "b1", title: "Walks", theme: "moss" };
    expect(JSON.parse(recordToJson(record))).toEqual(record);
    expect(JSON.parse(recordToJson(record, "b2"))).toEqual({
      ...record,
      id: "b2",
    });
  });
});
