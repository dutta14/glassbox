// Contract: specs/roadmap-architecture/notes-03-workspace-identity.md (D2)
import type { WorkspaceManifest } from "./types";

export const UNTITLED_WORKSPACE = "Untitled workspace";

/** The stored name, or the fallback when it is blank. Never trims or rewrites what it shows. */
export const displayName = (stored: string | null | undefined): string =>
  typeof stored === "string" && stored.trim() !== ""
    ? stored
    : UNTITLED_WORKSPACE;

/** A tagline to render, or null for no line at all. A non-string is ignored, not shown. */
export const displayTagline = (stored: unknown): string | null =>
  typeof stored === "string" && stored.trim() !== "" ? stored : null;

export interface StoredIdentity {
  name: string;
  tagline: unknown;
}

export const identityOf = (m: WorkspaceManifest): StoredIdentity => ({
  name: m.name,
  tagline: m.tagline,
});
