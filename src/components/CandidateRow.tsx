import { useContext } from "react";
import type { CandidateDecision } from "../types";
import { ProvenanceContext } from "../hooks/useProvenance";
import { COPY } from "../engine/copy";
import { tierFor } from "../engine/router";
import { verdictOf } from "../utils/answerView";
import "../styles/CandidateRow.css";

interface CandidateRowProps {
  decision: CandidateDecision;
  /** How many distinct content words the question had. */
  totalTerms: number;
  onOpen: () => void;
}

const SNIPPET_MAX = 140;

const truncate = (text: string, max: number): string => {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1)}…`;
};

export const CandidateRow = ({
  decision,
  totalTerms,
  onOpen,
}: CandidateRowProps) => {
  const { chunk, rank, eligible } = decision;
  // The same evidence rules as CandidateCard (AI 03, D7).
  const evidence = useContext(ProvenanceContext)?.statusOf(chunk) ?? "legacy";
  const rawTitle = chunk.noteTitle.trim();
  const title = rawTitle || "Untitled note";
  const verdict = verdictOf(decision);
  const shares = COPY.sharesWords(
    chunk.matchedTerms.length,
    Math.max(totalTerms, chunk.matchedTerms.length),
  );
  return (
    <li
      className="candidate"
      data-eligible={eligible}
      data-tier={tierFor(chunk)}
    >
      <button type="button" className="candidate__button" onClick={onOpen}>
        <div className="candidate__head">
          <span className="candidate__rank">#{rank}</span>
          <span className="candidate__source">{title}</span>
        </div>
        {/* The visible text is the accessible name, so what a voice-control
            user reads aloud is what the button answers to. */}
        <div className="candidate__verdict">
          <span className="candidate__label">
            {eligible ? verdict : `${COPY.setAside}: ${verdict}`}
          </span>
          <span className="candidate__sep" aria-hidden="true">
            ·
          </span>
          <span className="candidate__coverage">{shares}</span>
        </div>
        {evidence === "deleted" ? (
          <p className="candidate__snippet">{COPY.evidenceDeleted}</p>
        ) : evidence === "excluded" ? (
          <p className="candidate__snippet">{COPY.evidenceExcluded}</p>
        ) : (
          <p className="candidate__snippet">
            {truncate(chunk.text, SNIPPET_MAX)}
            {evidence === "changed" && ` ${COPY.evidenceChanged}`}
          </p>
        )}
      </button>
    </li>
  );
};
