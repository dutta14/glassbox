import type { NoteFixture } from "./corpus.ts";
import type { Attribution, Manifest } from "./schema.ts";

/**
 * Criteria 9 and 10. Every fixture declares "Synthetic" or its specific
 * licence, with an author and a date. A missing declaration is an actionable
 * failure naming the file; a licence is never assumed.
 */
export interface LicenceProblem {
  path: string;
  message: string;
}

const HOW_TO_FIX =
  'declare "licence: Synthetic" (or the specific licence) with "author" and "date"; licences are never assumed';

export const attributionProblems = (
  path: string,
  attribution: Attribution,
): LicenceProblem[] => {
  const missing = (["licence", "author", "date"] as const).filter(
    (key) => attribution[key].trim() === "",
  );
  return missing.length === 0
    ? []
    : [
        {
          path,
          message: `${path}: missing ${missing.join(", ")}. To fix, ${HOW_TO_FIX}.`,
        },
      ];
};

export interface LicenceInputs {
  manifest: Manifest;
  notes: readonly NoteFixture[];
  /** Other loaded fixture files (queries, judgments) with their attribution. */
  documents: readonly { path: string; attribution: Attribution }[];
}

/**
 * Checks each note's front matter, each loaded document, and each manifest
 * entry. Also fails a note that the manifest does not declare, so a fixture
 * cannot slip in without its provenance and permitted uses.
 */
export const checkLicences = (input: LicenceInputs): LicenceProblem[] => {
  const problems: LicenceProblem[] = [];
  const declared = new Map(input.manifest.fixtures.map((f) => [f.path, f]));

  for (const note of input.notes) {
    problems.push(...attributionProblems(note.path, note.attribution));
    const entry = declared.get(note.path);
    if (!entry) {
      problems.push({
        path: note.path,
        message: `${note.path}: not declared in manifest.json fixtures. To fix, add an entry with its provenance, permitted uses and licence.`,
      });
    }
  }
  for (const doc of input.documents) {
    problems.push(...attributionProblems(doc.path, doc.attribution));
  }
  for (const entry of input.manifest.fixtures) {
    const where = `manifest.json fixture "${entry.id}" (${entry.path})`;
    problems.push(...attributionProblems(where, entry));
    if (entry.provenance.trim() === "") {
      problems.push({
        path: entry.path,
        message: `${where}: missing provenance. To fix, state who wrote it and where it came from.`,
      });
    }
    if (entry.permittedUses.length === 0) {
      problems.push({
        path: entry.path,
        message: `${where}: missing permittedUses. To fix, list the uses the licence allows, for example "evaluation".`,
      });
    }
  }
  return problems;
};

/** The publication status printed under Known limitations. */
export const distributionLine = (manifest: Manifest): string => {
  const { status, reason } = manifest.distribution.publicRelease;
  return status === "Blocked"
    ? `Public dataset release: Blocked. ${reason}. This blocks only a packaged dataset release; CI and local runs use the fixtures under their declared licences.`
    : `Public dataset release: Approved. ${reason}.`;
};
