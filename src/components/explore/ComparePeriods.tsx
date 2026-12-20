// Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md (D8, D12)
import type { ComponentProps } from "react";
import {
  intervalText,
  type ExploreGroup,
  type ExploreResult,
} from "../../engine/explore";
import { EXPLORE_COPY as C } from "../../engine/exploreCopy";
import { EvidenceGroup } from "./EvidenceGroup";

type SharedGroupProps = Pick<
  ComponentProps<typeof EvidenceGroup>,
  "basis" | "timeZone" | "authorship" | "focusKey" | "onOpen" | "empty"
>;

interface ComparePeriodsProps {
  result: ExploreResult;
  groupProps: SharedGroupProps;
  headingIdPrefix: string;
  headingFor: (group: ExploreGroup) => string;
  label: (group: ExploreGroup) => string;
}

/* Two groups side by side, each only what its own dates admit. Nothing here
   compares them: the overlap is stated, and that is all. */
export const ComparePeriods = ({
  result,
  groupProps,
  headingIdPrefix,
  headingFor,
  label,
}: ComparePeriodsProps) => {
  const { overlap } = result;
  const bHeadingId = `${headingIdPrefix}-b`;
  const shared =
    overlap?.overlaps && overlap.count > 0
      ? ` · ${C.inBoth(overlap.count)}`
      : "";
  return (
    <>
      {overlap && (
        <p className="explore-overlap">
          {overlap.overlaps && overlap.bounds
            ? C.overlap(intervalText(overlap.bounds))
            : C.noOverlap}
        </p>
      )}
      <div className="explore-compare">
        {result.groups.map((group) => (
          <EvidenceGroup
            {...groupProps}
            key={group.id}
            group={group}
            label={label(group)}
            heading={headingFor(group)}
            headingId={`${headingIdPrefix}-${group.id}`}
            countLine={
              group.interval
                ? `${C.count(group.total, intervalText(group.bounds))}${shared}`
                : null
            }
            notice={
              group.problem === "needs-date"
                ? C.periodNeedsDate
                : group.problem === "invalid-date"
                  ? C.invalidRange
                  : null
            }
            lead={
              group.id === "a" ? (
                <a
                  className="explore-skip"
                  href={`#${bHeadingId}`}
                  onClick={(event) => {
                    event.preventDefault();
                    document.getElementById(bHeadingId)?.focus();
                  }}
                >
                  {C.skipToB}
                </a>
              ) : null
            }
          />
        ))}
      </div>
    </>
  );
};
