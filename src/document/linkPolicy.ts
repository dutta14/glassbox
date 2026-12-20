// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D5, link policy)

/**
 * What a link or image address in a document may do. Pure and small, so it
 * sits on the boot path. Every address in a file is untrusted: the file may
 * have been written by anything.
 */

export const LINK_UNSUPPORTED = "Link not opened: unsupported address";
export const LINK_UNAVAILABLE = "Linked file isn't available here yet";

export type LinkTarget =
  | { kind: "external"; href: string }
  /** A relative `.md` path, normalised, for the caller to match to a document. */
  | { kind: "document"; path: string }
  | { kind: "unavailable" }
  | { kind: "refused" };

export type ImageTarget =
  | { kind: "remote"; href: string; host: string }
  | { kind: "asset"; path: string }
  | { kind: "refused" };

const SCHEME = /^([a-z][a-z0-9+.-]*):/i;
const ALLOWED = new Set(["http", "https", "mailto"]);

const decodeRepeatedly = (value: string): string => {
  let current = value;
  for (let i = 0; i < 3; i += 1) {
    let next: string;
    try {
      next = decodeURIComponent(current);
    } catch {
      break;
    }
    if (next === current) break;
    current = next;
  }
  return current;
};

/** A relative path that stays inside the notes folder, or null. */
const safeRelative = (raw: string): string | null => {
  const decoded = decodeRepeatedly(raw);
  if (
    decoded.includes("..") ||
    decoded.startsWith("/") ||
    decoded.includes("\\") ||
    decoded.includes("\0") ||
    /^[a-z]:/i.test(decoded) ||
    SCHEME.test(decoded) ||
    /%(?:2e|2f|5c|00)/i.test(decoded)
  )
    return null;
  return decoded;
};

const pathOf = (relative: string): string =>
  relative
    .split(/[?#]/)[0]
    .split("/")
    .filter((part) => part !== "" && part !== ".")
    .join("/");

export const classifyLink = (url: string): LinkTarget => {
  const raw = url.trim();
  const scheme = SCHEME.exec(raw);
  if (scheme && scheme[1].length > 1) {
    return ALLOWED.has(scheme[1].toLowerCase())
      ? { kind: "external", href: raw }
      : { kind: "refused" };
  }
  const relative = scheme ? null : safeRelative(raw);
  if (relative === null) return { kind: "refused" };
  const path = pathOf(relative);
  return /\.md$/i.test(path)
    ? { kind: "document", path }
    : { kind: "unavailable" };
};

export const classifyImage = (url: string): ImageTarget => {
  const raw = url.trim();
  const scheme = SCHEME.exec(raw);
  if (scheme && scheme[1].length > 1) {
    const name = scheme[1].toLowerCase();
    if (name !== "http" && name !== "https") return { kind: "refused" };
    try {
      return { kind: "remote", href: raw, host: new URL(raw).host };
    } catch {
      return { kind: "refused" };
    }
  }
  const relative = scheme ? null : safeRelative(raw);
  if (relative === null) return { kind: "refused" };
  const path = pathOf(relative);
  return path === "" ? { kind: "refused" } : { kind: "asset", path };
};
