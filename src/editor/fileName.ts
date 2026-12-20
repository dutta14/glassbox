// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D7)
import { EDITOR_COPY } from "../engine/editorCopy";

export type FileNameCheck =
  { ok: true; name: string } | { ok: false; error: string };

const ERR = EDITOR_COPY.fileNameErrors;
const MAX_LENGTH = 200;
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[:*?"<>|\u0000-\u001f\u007f]/;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
/* Something that reads as an extension: a short run of letters and digits
   after the last dot. "v1.2 plan" has none, so it becomes "v1.2 plan.md". */
const EXTENSION = /\.([A-Za-z][A-Za-z0-9]{0,7})$/;

/**
 * The one set of file name rules, used by the save and rename dialogs and
 * re-checked by the folder store. A name without an extension gains `.md`.
 */
export const validateFileName = (input: string): FileNameCheck => {
  const trimmed = input.trim();
  if (trimmed === "") return { ok: false, error: ERR.empty };
  if (/[/\\]/.test(trimmed)) return { ok: false, error: ERR.slash };
  if (FORBIDDEN.test(trimmed)) return { ok: false, error: ERR.characters };
  if (trimmed.startsWith(".")) return { ok: false, error: ERR.dot };
  const ext = EXTENSION.exec(trimmed);
  if (ext && ext[1].toLowerCase() !== "md")
    return { ok: false, error: ERR.extension };
  const stem = ext ? trimmed.slice(0, -ext[0].length) : trimmed;
  if (stem === "" || /[ .]$/.test(stem))
    return { ok: false, error: stem === "" ? ERR.dot : ERR.trailing };
  const name = `${stem}.md`;
  if (name.length > MAX_LENGTH) return { ok: false, error: ERR.long };
  if (RESERVED.test(stem)) return { ok: false, error: ERR.reserved };
  return { ok: true, name };
};

/** Whether `name` collides with any of `taken`, as a case-insensitive disk would see it. */
export const nameTaken = (name: string, taken: Iterable<string>): boolean => {
  const lower = name.toLowerCase();
  for (const t of taken) if (t.toLowerCase() === lower) return true;
  return false;
};

/** The first free `stem-N.md` (N from 2), case-insensitively. */
export const suggestAlternative = (
  name: string,
  taken: Iterable<string>,
): string => {
  const all = [...taken];
  const stem = name.replace(/\.md$/i, "").replace(/-\d+$/, "");
  for (let n = 2; ; n += 1) {
    const candidate = `${stem}-${n}.md`;
    if (!nameTaken(candidate, all)) return candidate;
  }
};
