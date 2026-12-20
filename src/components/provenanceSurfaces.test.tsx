import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { CandidateCard } from "./CandidateCard";
import { NoteColophon } from "./NoteColophon";
import { NewNoteMenu } from "./NewNoteMenu";
import { ProvenanceContext, type ProvenanceView } from "../hooks/useProvenance";
import type { EvidenceStatus, ImportRecord } from "../provenance/types";
import type { CandidateDecision, Note } from "../types";

/* Contract: specs/roadmap-architecture/ai-03-safe-archive-import.md (D7, D9).
   The reading surfaces: a saved citation's standing, a note's provenance line,
   and the import entry point. */

const iso = "2026-01-01T00:00:00.000Z";

const note = (over: Partial<Note> = {}): Note => ({
  id: "n1",
  title: "Rain",
  body: "It rained all week.",
  tags: [],
  createdAt: iso,
  updatedAt: iso,
  ...over,
});

const record = (over: Partial<ImportRecord> = {}): ImportRecord => ({
  noteId: "n1",
  state: "saved",
  source: {
    path: "essays/rain.md",
    name: "rain.md",
    size: 20,
    bytesFingerprint: "b",
    fileModified: null,
  },
  importedAt: iso,
  importedRevision: "r",
  sourceDate: null,
  otherDates: [],
  titleOrigin: "front matter",
  rawFrontMatter: null,
  metadataIssues: [],
  conversions: [],
  seenSourceFingerprints: [],
  authorship: {
    classification: "unknown",
    declaredAuthors: [],
    origin: "none",
    conflicts: [],
    quotation: null,
    metaRevision: 1,
  },
  ...over,
});

const decision: CandidateDecision = {
  chunk: {
    noteId: "n1",
    noteTitle: "Rain",
    position: 0,
    text: "It rained all week.",
    score: 0.5,
    matchedTerms: ["rained"],
    coverage: 1,
  },
  rank: 1,
  scorePass: true,
  coveragePass: true,
  eligible: true,
  rejections: [],
};

const view = (status: EvidenceStatus, rec?: ImportRecord): ProvenanceView => ({
  statusOf: () => status,
  recordFor: () => rec,
});

const withView = (v: ProvenanceView, children: ReactNode) => (
  <ProvenanceContext.Provider value={v}>{children}</ProvenanceContext.Provider>
);

const renderCard = (status: EvidenceStatus) =>
  render(
    withView(
      view(status),
      <CandidateCard decision={decision} noteExists onOpen={vi.fn()} />,
    ),
  );

describe("saved citations against the note as it is now (AC 9)", () => {
  it("keeps the quote of a changed note and offers its current version", () => {
    renderCard("changed");
    expect(screen.getByText(/It rained all week\./)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Open current version/ }),
    ).toBeTruthy();
  });

  it("hides the quote of a deleted note and offers nothing to open", () => {
    renderCard("deleted");
    expect(
      screen.getByText("The note this came from was deleted."),
    ).toBeTruthy();
    expect(screen.queryByText(/It rained all week\./)).toBeNull();
    expect(screen.queryByRole("button", { name: /Open/ })).toBeNull();
  });

  it("hides the quote of a note now kept out of Ask", () => {
    renderCard("excluded");
    expect(screen.getByText("This note is now kept out of Ask.")).toBeTruthy();
    expect(screen.queryByText(/It rained all week\./)).toBeNull();
  });

  it("shows a citation as it always has outside the app shell", () => {
    render(<CandidateCard decision={decision} noteExists onOpen={vi.fn()} />);
    expect(screen.getByText(/It rained all week\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Open source/ })).toBeTruthy();
  });
});

describe("the note's provenance line (AC 5, 6)", () => {
  it("names the source path, an unknown date and unknown authorship", () => {
    render(
      withView(
        view("current", record()),
        <NoteColophon note={note({ dateUnknown: true })} />,
      ),
    );
    expect(screen.getByText("Date unknown", { exact: false })).toBeTruthy();
    expect(screen.queryByText(/^Written/)).toBeNull();
    expect(
      screen.getByText(
        "Imported from essays/rain.md · Source date: Unknown · Authorship: Unknown (none)",
      ),
    ).toBeTruthy();
  });

  it("shows nothing about import for a note written here", () => {
    render(withView(view("current"), <NoteColophon note={note()} />));
    expect(screen.queryByText(/Imported from/)).toBeNull();
    expect(screen.getByText(/Written/)).toBeTruthy();
  });
});

describe("the Import Markdown menu item (AC 1)", () => {
  it("opens the import from the New document options", async () => {
    const onImport = vi.fn();
    render(<NewNoteMenu onCreate={vi.fn()} onImport={onImport} />);
    await userEvent.click(
      screen.getByRole("button", { name: "New document options" }),
    );
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Import Markdown" }),
    );
    expect(onImport).toHaveBeenCalledTimes(1);
  });

  it("stays reachable but inert, with its reason, when the workspace can't be written", async () => {
    const onImport = vi.fn();
    render(
      <NewNoteMenu
        onCreate={vi.fn()}
        onImport={onImport}
        importDisabledReason="this workspace can't be written to."
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "New document options" }),
    );
    const item = screen.getByRole("menuitem", { name: "Import Markdown" });
    expect(item.getAttribute("aria-disabled")).toBe("true");
    expect(item.getAttribute("aria-describedby")).toBeTruthy();
    await userEvent.click(item);
    expect(onImport).not.toHaveBeenCalled();
  });
});
