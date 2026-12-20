import { useContext, useId, type ReactNode } from "react";
import type { CandidateDecision } from "../types";
import { COPY } from "../engine/copy";
import { excerptOf } from "../engine/select";
import { ProvenanceContext } from "../hooks/useProvenance";
import "../styles/CandidateCard.css";

interface CandidateCardProps {
  decision: CandidateDecision;
  /** The note's date on the declared basis, or undefined when unknown. */
  dateIso?: string;
  noteExists: boolean;
  /** Show the whole passage rather than an excerpt. Used for the leading
      passage, which is quoted verbatim. */
  full?: boolean;
  onOpen: () => void;
  /** Present only where a reader may narrow by this passage's meaning. */
  onSearchMeaning?: (terms: string[]) => void;
  /** Replaces the formatted date after the title, as Explore states it. */
  dateText?: string;
  /** Lines shown under the quote, before the actions. */
  children?: ReactNode;
  /** Marks the Open button so a returning page can find it again. */
  openKey?: string;
}

const formatDate = (iso?: string): string => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

/**
 * One passage, shown as the reader wrote it. The title is the only label: a
 * card never names what a passage is "about", because nothing here can know.
 */
export const CandidateCard = ({
  decision,
  dateIso,
  noteExists,
  full = false,
  onOpen,
  onSearchMeaning,
  dateText,
  children,
  openKey,
}: CandidateCardProps) => {
  const titleId = useId();
  const { chunk } = decision;
  const title = chunk.noteTitle.trim() || COPY.untitled;
  const date = dateText ?? formatDate(dateIso);
  const excerpt = full
    ? { text: chunk.text, before: false, after: false }
    : excerptOf(chunk.text, chunk.matchedTerms);
  const meaning = decision.meaningTerms ?? [];
  /* Contract: specs/roadmap-architecture/ai-03-safe-archive-import.md (D7).
     A saved answer is checked against the note as it is now. A changed note
     keeps the quote it was answered from; a deleted or excluded one hides it,
     and nothing is re-targeted to a similar passage. */
  const evidence = useContext(ProvenanceContext)?.statusOf(chunk) ?? "legacy";
  const hidden = evidence === "deleted" || evidence === "excluded";
  const notice =
    evidence === "changed"
      ? COPY.evidenceChanged
      : evidence === "deleted"
        ? COPY.evidenceDeleted
        : evidence === "excluded"
          ? COPY.evidenceExcluded
          : null;

  return (
    <li className="cand-card">
      <p className="cand-card__source" id={titleId}>
        <span className="cand-card__title">{title}</span>
        {date && (
          <>
            <span className="cand-card__sep" aria-hidden="true">
              {" "}
              ·{" "}
            </span>
            <span className="cand-card__date">{date}</span>
          </>
        )}
      </p>
      {/* The ellipses sit outside the quotation marks: they mark where the
          excerpt was cut, and are not part of what was written. */}
      {!hidden && (
        <blockquote className="cand-card__excerpt">
          <p>
            {excerpt.before && <span aria-hidden="true">… </span>}
            <q className="cand-card__quote">{excerpt.text}</q>
            {excerpt.after && <span aria-hidden="true"> …</span>}
          </p>
        </blockquote>
      )}
      {notice && <p className="cand-card__evidence">{notice}</p>}
      {children}
      <div className="cand-card__actions">
        {evidence !== "deleted" && (
          <button
            type="button"
            className="btn btn--ghost"
            onClick={onOpen}
            disabled={!noteExists}
            aria-describedby={titleId}
            data-open-key={openKey}
          >
            {evidence === "changed" ? COPY.openCurrentVersion : COPY.openSource}
          </button>
        )}
        {onSearchMeaning && meaning.length > 0 && (
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => onSearchMeaning(meaning)}
            aria-describedby={titleId}
          >
            {COPY.searchThisMeaning}
          </button>
        )}
      </div>
    </li>
  );
};
