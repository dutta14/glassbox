// Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md (D7, D8, D12)
import { useId, useState, type ReactNode } from "react";
import type { DateBasis } from "../../types";
import type { AuthorshipMap } from "../../engine/router";
import {
  PAGE_SIZE,
  type ExploreGroup,
  type ExplorePassage,
} from "../../engine/explore";
import { EXPLORE_COPY as C } from "../../engine/exploreCopy";
import { PassageCard } from "./PassageCard";

interface EvidenceGroupProps {
  group: ExploreGroup;
  heading: string;
  /** "Period A · All tags · All collections", in compare mode. */
  label?: string;
  /** The count line, or null when the group has nothing to count. */
  countLine: string | null;
  basis: DateBasis;
  timeZone: string;
  authorship: AuthorshipMap;
  headingId: string;
  /** The card to keep on the page when returning to these results. */
  focusKey: string | null;
  onOpen: (passage: ExplorePassage, key: string) => void;
  /** Shown above the cards: the skip link, in Period A. */
  lead?: ReactNode;
  /** Shown in place of cards when the group did not run. */
  notice?: string | null;
  /** Shown when the group ran and found nothing. */
  empty: string;
}

const cardKey = (group: ExploreGroup, passage: ExplorePassage): string =>
  `${passage.note.id}#${group.id}`;

/* Enough pages to include the card being returned to, so focus can land on
   it instead of on a card that is not on the page. */
const initialPages = (group: ExploreGroup, focusKey: string | null): number => {
  if (!focusKey) return 1;
  const at = group.passages.findIndex((p) => cardKey(group, p) === focusKey);
  return at < 0 ? 1 : Math.floor(at / PAGE_SIZE) + 1;
};

export const EvidenceGroup = ({
  group,
  heading,
  label,
  countLine,
  basis,
  timeZone,
  authorship,
  headingId,
  focusKey,
  onOpen,
  lead,
  notice,
  empty,
}: EvidenceGroupProps) => {
  const [pages, setPages] = useState(() => initialPages(group, focusKey));
  const listId = useId();
  const shown = group.passages.slice(0, pages * PAGE_SIZE);
  return (
    <section
      className="explore-group"
      aria-labelledby={headingId}
      data-group={group.id}
    >
      {label && <p className="explore-group__label">{label}</p>}
      <h3 className="explore-group__heading" id={headingId} tabIndex={-1}>
        {heading}
      </h3>
      {countLine && <p className="explore-group__count">{countLine}</p>}
      {lead}
      {notice ? (
        <p className="explore-group__notice">{notice}</p>
      ) : shown.length === 0 ? (
        <p className="explore-group__notice">{empty}</p>
      ) : (
        <ol className="cand-list" id={listId}>
          {shown.map((passage) => {
            const key = cardKey(group, passage);
            return (
              <PassageCard
                key={key}
                passage={passage}
                basis={basis}
                timeZone={timeZone}
                authorship={authorship.get(passage.note.id)}
                openKey={key}
                onOpen={() => onOpen(passage, key)}
              />
            );
          })}
        </ol>
      )}
      {shown.length < group.total && (
        <button
          type="button"
          className="btn btn--ghost explore-group__more"
          aria-controls={listId}
          onClick={() => setPages((p) => p + 1)}
        >
          {C.showMore}
        </button>
      )}
    </section>
  );
};
