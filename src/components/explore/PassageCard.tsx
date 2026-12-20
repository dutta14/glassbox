// Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md (D10)
import type { DateBasis } from "../../types";
import type { AuthorshipInfo } from "../../provenance/types";
import type { ExplorePassage } from "../../engine/explore";
import type { NoteDates, ResolvedDate } from "../../engine/dates";
import { formatLocalDay, localDateOf } from "../../engine/clock";
import { EXPLORE_COPY as C } from "../../engine/exploreCopy";
import { CandidateCard } from "../CandidateCard";

interface PassageCardProps {
  passage: ExplorePassage;
  basis: DateBasis;
  timeZone: string;
  authorship: AuthorshipInfo | undefined;
  openKey: string;
  onOpen: () => void;
}

/* A day-precision date names a calendar day: it is formatted from that day,
   so no zone can move it. An exact time is shown on its day in the zone the
   scope was applied in. */
const dateLabel = (date: ResolvedDate, timeZone: string): string => {
  if (date.precision === "instant")
    return formatLocalDay(new Date(date.instant), timeZone, true);
  const { year, month, day } = localDateOf(new Date(date.instant), timeZone);
  return formatLocalDay(new Date(Date.UTC(year, month - 1, day)), "UTC", true);
};

const KINDS = ["created", "published", "modified"] as const;

const DateDetails = ({
  dates,
  timeZone,
}: {
  dates: NoteDates;
  timeZone: string;
}) => (
  <details className="explore-card__details">
    <summary>{C.aboutDates}</summary>
    <dl>
      {KINDS.map((kind) => {
        const date = dates[kind];
        return (
          <div key={kind}>
            <dt>{C.dateKinds[kind]}</dt>
            <dd>
              {date
                ? `${dateLabel(date, timeZone)} · ${date.origin} · ${C.precision[date.precision]}`
                : C.none}
            </dd>
          </div>
        );
      })}
    </dl>
  </details>
);

export const PassageCard = ({
  passage,
  basis,
  timeZone,
  authorship,
  openKey,
  onOpen,
}: PassageCardProps) => {
  const basisName = C.bases[basis];
  const { date } = passage;
  return (
    <CandidateCard
      decision={{
        chunk: passage.chunk,
        rank: 0,
        scorePass: true,
        coveragePass: true,
        eligible: true,
        rejections: [],
      }}
      noteExists
      dateText={
        date
          ? `${basisName} ${dateLabel(date, timeZone)}`
          : C.basisUnknown(basisName)
      }
      openKey={openKey}
      onOpen={onOpen}
    >
      <p className="explore-card__origin">
        {C.authorship[authorship?.classification ?? "unknown"]}
        {date && ` · ${date.origin}`}
      </p>
      {(passage.alsoIn || passage.moreInNote > 0) && (
        <p className="explore-card__notes">
          {passage.alsoIn && (
            <span className="explore-card__also">
              {C.alsoIn(passage.alsoIn === "a" ? "A" : "B")}
            </span>
          )}
          {passage.moreInNote > 0 && (
            <span>{C.moreInNote(passage.moreInNote)}</span>
          )}
        </p>
      )}
      <DateDetails dates={passage.dates} timeZone={timeZone} />
    </CandidateCard>
  );
};
