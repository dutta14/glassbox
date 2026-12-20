// Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md (D11)
import { useNavigate } from "react-router-dom";
import { EXPLORE_COPY as C } from "../../engine/exploreCopy";
import "./explore.css";

export interface ExploreReturnState {
  /** The Explore URL the passage was opened from. */
  exploreReturn: string;
  /** The card to refocus there. */
  focus?: string;
  /** Where Explore itself was entered from, for its Back to reading. */
  exploreFrom?: string;
  /** The passage changed between render and click. */
  stale?: boolean;
}

/** The way back to the results a passage was opened from. Mounted only when
    the note was reached from Explore. */
const ExploreReturn = ({ state }: { state: ExploreReturnState }) => {
  const navigate = useNavigate();
  return (
    <div className="explore-return" role="region" aria-label={C.returnRegion}>
      {state.stale && <p className="explore-return__stale">{C.stale}</p>}
      <button
        type="button"
        className="btn btn--ghost explore-btn"
        onClick={() =>
          navigate(state.exploreReturn, {
            state: { focus: state.focus, from: state.exploreFrom },
          })
        }
      >
        {C.backToResults}
      </button>
    </div>
  );
};

export default ExploreReturn;
