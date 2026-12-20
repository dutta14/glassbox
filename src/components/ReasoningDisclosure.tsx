import { useCallback, useId, useRef, useState } from "react";
import type { Answer, Note } from "../types";
import { displayTerms, stem } from "../engine/tokenize";
import { COPY } from "../engine/copy";
import { decisionsOf, shownOf } from "../utils/answerView";
import { CandidateRow } from "./CandidateRow";
import "../styles/ReasoningDisclosure.css";

interface ReasoningDisclosureProps {
  answer: Answer;
  userQuery: string | null;
  notes: Note[];
  onOpenCandidate: (noteId: string) => void;
  defaultExpanded?: boolean;
}

/* Saved answers from before limitations were recorded still get them: they
   were true of every answer this engine has ever given. */
const LEGACY_LIMITATIONS = [
  COPY.keywordDisclaimer,
  COPY.poolLimit,
  COPY.authorshipLimit,
];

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

export const ReasoningDisclosure = ({
  answer,
  userQuery,
  notes,
  onOpenCandidate,
  defaultExpanded = false,
}: ReasoningDisclosureProps) => {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const summaryRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  const toggle = useCallback(() => setExpanded((v) => !v), []);

  const handlePanelKey = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setExpanded(false);
        summaryRef.current?.focus();
      }
    },
    [],
  );

  return (
    <div className="reason">
      <button
        ref={summaryRef}
        type="button"
        className="reason__summary"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={toggle}
      >
        <span className="reason__chevron" aria-hidden="true" />
        <span className="reason__label">{COPY.whyTheseAppeared}</span>
      </button>

      <div className="reason__panel-wrap" data-expanded={expanded}>
        <div
          id={panelId}
          role="group"
          aria-label={COPY.whyTheseAppeared}
          aria-live="off"
          aria-hidden={!expanded}
          inert={!expanded}
          className="reason__panel"
          onKeyDown={handlePanelKey}
        >
          <ReasoningPanelContent
            answer={answer}
            userQuery={userQuery}
            notes={notes}
            onOpenCandidate={onOpenCandidate}
          />
        </div>
      </div>
    </div>
  );
};

interface ReasoningPanelContentProps {
  answer: Answer;
  userQuery: string | null;
  notes: Note[];
  onOpenCandidate: (noteId: string) => void;
}

/* Three questions, kept apart because they have different answers: why did
   these appear, where are they from, and what can this search not know. */
const ReasoningPanelContent = ({
  answer,
  userQuery,
  notes,
  onOpenCandidate,
}: ReasoningPanelContentProps) => {
  const terms = answer.trace.queryTerms;
  const decisions = decisionsOf(answer);
  const shown = shownOf(answer);
  const limitations = Array.isArray(answer.limitations)
    ? answer.limitations
    : LEGACY_LIMITATIONS;

  const words = [
    ...(userQuery ? displayTerms(userQuery) : []),
    ...(answer.request?.contextTerms ?? []),
  ];
  const wordFor = new Map<string, string>();
  for (const w of words) if (!wordFor.has(stem(w))) wordFor.set(stem(w), w);
  const shared = [...new Set(shown.flatMap((c) => c.matchedTerms))].map(
    (s) => wordFor.get(s) ?? s,
  );

  return (
    <div className="reason__card">
      <section className="reason__section">
        <h3 className="reason__section-title">Matched terms</h3>
        <dl className="reason__meta">
          <div className="reason__row">
            <dt>Your words</dt>
            <dd className="reason__terms">{termChips(words, terms)}</dd>
          </div>
          <div className="reason__row">
            <dt>Shared terms</dt>
            <dd>
              {shared.length > 0 ? (
                shared.join(", ")
              ) : (
                <span className="reason__value-muted">
                  None in the passages shown.
                </span>
              )}
            </dd>
          </div>
        </dl>
      </section>

      <section className="reason__section">
        <h3 className="reason__section-title">Source provenance</h3>
        {shown.length > 0 ? (
          <ul className="reason__list">
            {shown.map((c) => {
              const note = notes.find((n) => n.id === c.noteId);
              const date = formatDate(
                note?.dateUnknown ? undefined : note?.createdAt,
              );
              return (
                <li key={`${c.noteId}-${c.position}`}>
                  {c.noteTitle.trim() || COPY.untitled}
                  {" · "}
                  {date ? `created ${date}` : "creation date unknown"}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="reason__value-muted">No passage was shown.</p>
        )}
      </section>

      <section className="reason__section">
        <h3 className="reason__section-title">Known limitations</h3>
        <ul className="reason__list">
          {limitations.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>

      {decisions.length > 0 && (
        <section className="reason__section">
          <h3 className="reason__section-title">Candidates checked</h3>
          <ol className="reason__ranked-list">
            {decisions.map((d) => (
              <CandidateRow
                key={`${d.chunk.noteId}-${d.chunk.position}-${d.rank}`}
                decision={d}
                totalTerms={terms.length}
                onOpen={() => onOpenCandidate(d.chunk.noteId)}
              />
            ))}
          </ol>
        </section>
      )}
    </div>
  );
};

const termChips = (displayed: string[], stemmed: string[]) => {
  if (stemmed.length === 0) {
    return (
      <span className="reason__value-muted">
        None after removing common words.
      </span>
    );
  }
  const stemSet = new Set(stemmed);
  const pairs: { raw: string; stem: string }[] = [];
  const seen = new Set<string>();
  for (const raw of displayed) {
    const s = stem(raw);
    if (!stemSet.has(s) || seen.has(s)) continue;
    seen.add(s);
    pairs.push({ raw, stem: s });
  }
  const finalPairs =
    pairs.length > 0 ? pairs : stemmed.map((s) => ({ raw: s, stem: s }));

  return finalPairs.map((p) => (
    <span key={p.stem} className="reason__term">
      {p.raw}
      {p.raw !== p.stem && <em> → {p.stem}</em>}
    </span>
  ));
};
