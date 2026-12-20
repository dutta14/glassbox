// Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md (D9)
import { EXPLORE_COPY as C } from "../../engine/exploreCopy";

interface MissingDatesNoticeProps {
  count: number;
  basisName: string;
  href: string;
  onView: () => void;
}

export const MissingDatesNotice = ({
  count,
  basisName,
  href,
  onView,
}: MissingDatesNoticeProps) =>
  count === 0 ? null : (
    <aside className="explore-missing" aria-label={C.missingHeading(basisName)}>
      <p className="explore-missing__count">
        {C.missingNotice(count, basisName)}{" "}
        <a
          href={href}
          onClick={(event) => {
            event.preventDefault();
            onView();
          }}
        >
          {C.missingLink(basisName)}
        </a>
      </p>
      <p className="explore-missing__keeps">{C.missingKeeps}</p>
    </aside>
  );
