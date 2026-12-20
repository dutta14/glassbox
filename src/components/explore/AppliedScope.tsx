// Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md (D1, D7, D13)
import type { ExploreScope } from "../../types";
import { dayAfter, fullDay } from "../../engine/explore";
import { EXPLORE_COPY as C } from "../../engine/exploreCopy";

interface AppliedScopeProps {
  scope: ExploreScope;
  /** Whether a date constraint applies at all. */
  dated: boolean;
}

/** The applied line: exactly which days ran, and how. */
const appliedLine = (scope: ExploreScope, dated: boolean): string => {
  if (!dated || scope.compare) return C.appliedNone;
  return C.applied(
    scope.from ? C.appliedFrom(fullDay(scope.from)) : C.appliedOpenFrom,
    scope.to ? C.appliedTo(fullDay(dayAfter(scope.to))) : C.appliedOpenTo,
    scope.timeZone,
  );
};

export const AppliedScope = ({ scope, dated }: AppliedScopeProps) => (
  <div className="explore-applied">
    <p className="explore-applied__eyebrow">{C.scopeEyebrow}</p>
    {!scope.compare && (
      <p className="explore-applied__line">{appliedLine(scope, dated)}</p>
    )}
    <p className="explore-applied__rules">{C.rules}</p>
    <p className="explore-applied__rules">
      {dated ? C.orderDated : C.orderUndated}
    </p>
  </div>
);
