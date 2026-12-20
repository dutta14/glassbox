// Contract: specs/roadmap-architecture/ai-03-safe-archive-import.md (D7)
import type { Chunk, Note } from "../types";
import type {
  AuthorshipInfo,
  EvidenceStatus,
  ImportRecord,
  ProvenanceDoc,
} from "./types";

/**
 * Tags that take a note out of the answerable corpus. `ai-generated` marks
 * writing the owner did not write; `no-ask` is the owner's own choice to keep
 * a note readable but out of answers. Both are honoured the same way.
 */
export const EXCLUDED_TAGS: ReadonlySet<string> = new Set([
  "ai-generated",
  "no-ask",
]);

export const isExcluded = (note: Pick<Note, "tags">): boolean =>
  note.tags.some((tag) => EXCLUDED_TAGS.has(tag));

/** CRLF and lone CR become LF. The one normalisation every locator assumes. */
export const normaliseLineEndings = (text: string): string =>
  text.replace(/\r\n?/g, "\n");

const encoder = new TextEncoder();

/**
 * Identifies a revision of some text. NFC-normalised and line-ending
 * normalised first, so the same words saved by another editor or platform
 * keep the same fingerprint.
 *
 * FNV-1a, 64 bits, computed as two 32-bit lanes because JavaScript numbers
 * cannot hold a 64-bit product. It is synchronous so the index can stamp every
 * chunk without awaiting. It is NOT cryptographic: it identifies a revision,
 * it does not authenticate one, and a deliberate collision is easy to make.
 */
export const fingerprint = (text: string): string => {
  const bytes = encoder.encode(normaliseLineEndings(text.normalize("NFC")));
  // Offset basis 0xcbf29ce484222325.
  let hi = 0xcbf29ce4;
  let lo = 0x84222325;
  for (const byte of bytes) {
    lo = (lo ^ byte) >>> 0;
    // Multiply by the prime 2^40 + 0x1b3, keeping the low 64 bits:
    // (hi·2^32 + lo)(2^40 + 0x1b3) = lo·0x1b3 + (hi·0x1b3 + lo·2^8)·2^32.
    const low = lo * 0x1b3;
    const carry = Math.floor(low / 0x100000000);
    hi = (Math.imul(hi, 0x1b3) + carry + (lo << 8)) >>> 0;
    lo = low >>> 0;
  }
  return hi.toString(16).padStart(8, "0") + lo.toString(16).padStart(8, "0");
};

/** Tags are not part of it: exclusion is checked separately. */
export const contentRevision = (note: Pick<Note, "title" | "body">): string =>
  fingerprint(`${note.title}\n\n${note.body}`);

/** The text a chunk was cut from, by the convention chunkNote declares. */
const passageAt = (
  body: string,
  locator: { start: number; end: number },
): string =>
  normaliseLineEndings(body)
    .slice(locator.start, locator.end)
    .replace(/[ \t]+/g, " ")
    .trim();

/**
 * The record that describes a note as it stands. A pending update has not
 * landed yet, so the note is still described by the record it replaces. A
 * pending new note is not in the library at all.
 */
export const effectiveRecord = (
  doc: ProvenanceDoc | null,
  noteId: string,
): ImportRecord | undefined => {
  const record = doc?.records[noteId];
  if (!record) return undefined;
  return record.state === "saved" ? record : record.previous;
};

const metaRevisionOf = (doc: ProvenanceDoc | null, noteId: string): number =>
  effectiveRecord(doc, noteId)?.authorship.metaRevision ?? 0;

/** Classification and metadata revision by note id, for indexing and Ask. */
export const authorshipMapOf = (
  doc: ProvenanceDoc,
): Map<string, AuthorshipInfo> => {
  const map = new Map<string, AuthorshipInfo>();
  for (const id of Object.keys(doc.records)) {
    const record = effectiveRecord(doc, id);
    if (record)
      map.set(id, {
        classification: record.authorship.classification,
        metaRevision: record.authorship.metaRevision,
      });
  }
  return map;
};

/**
 * Whether a saved passage still says what it said when it was cited.
 *
 * Fails closed and never searches: a passage whose locator no longer lands on
 * the same words is "changed", even if those words now sit a paragraph
 * later. Retargeting to a similar passage would cite something the answer
 * never saw.
 */
export const evidenceStatus = (
  chunk: Chunk,
  notesById: ReadonlyMap<string, Note>,
  doc: ProvenanceDoc | null,
): EvidenceStatus => {
  const note = notesById.get(chunk.noteId);
  if (!note) return "deleted";
  const current = contentRevision(note);
  const tombstoned = doc?.tombstones.some(
    (t) =>
      t.noteId === chunk.noteId &&
      (t.revision === current || t.revision === chunk.revision),
  );
  if (tombstoned) return "deleted";
  if (isExcluded(note)) return "excluded";
  if (chunk.revision === undefined) return "legacy";
  if (chunk.revision !== current) return "changed";
  if ((chunk.metaRevision ?? 0) !== metaRevisionOf(doc, chunk.noteId))
    return "changed";
  if (chunk.spanHash !== undefined && chunk.locator !== undefined) {
    const passage = passageAt(note.body, chunk.locator);
    if (fingerprint(passage) !== chunk.spanHash) return "changed";
  }
  return "current";
};
