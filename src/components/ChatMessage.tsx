import type {
  Answer,
  CandidateDecision,
  ChatMessage as ChatMessageType,
  ExploreScope,
  Note,
} from "../types";
import { COPY } from "../engine/copy";
import { explorePath } from "../engine/exploreUrl";
import { CandidateCard } from "./CandidateCard";
import { ReasoningDisclosure } from "./ReasoningDisclosure";
import { decisionsOf, kindOf, shownOf } from "../utils/answerView";
import "../styles/ChatMessage.css";

interface ChatMessageProps {
  message: ChatMessageType;
  userQuery: string | null;
  notes: Note[];
  onJumpToNote: (noteId: string) => void;
  /** Puts a question back in the input, focused, without running it. */
  onSearchAgain?: (raw: string) => void;
  /** Reruns a question with words from one passage added to its scope. */
  onSearchMeaning?: (raw: string, terms: string[]) => void;
  onHelp?: () => void;
  /** Opens Explore on a scope. Without it the link still works as a link. */
  onExplore?: (scope: ExploreScope) => void;
  defaultReasoningExpanded?: boolean;
}

/* Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md (D5).
   An offer, never a redirect: the answer above is Ask's own either way. */
export const ExploreLink = ({
  scope,
  onExplore,
  className,
  label,
}: {
  scope: ExploreScope;
  onExplore?: (scope: ExploreScope) => void;
  className: string;
  label: string;
}) => (
  <a
    className={className}
    href={`#${explorePath(scope)}`}
    onClick={(event) => {
      if (!onExplore) return;
      event.preventDefault();
      onExplore(scope);
    }}
  >
    {label}
  </a>
);

/* The card for a shown passage carries its recorded decision when there is
   one, so its meaning terms come with it. */
const cardsFor = (answer: Answer): CandidateDecision[] => {
  const decisions = decisionsOf(answer);
  return shownOf(answer).map(
    (chunk, i) =>
      decisions.find(
        (d) =>
          d.chunk.noteId === chunk.noteId &&
          d.chunk.position === chunk.position,
      ) ?? {
        chunk,
        rank: i + 1,
        scorePass: true,
        coveragePass: true,
        eligible: true,
        rejections: [],
      },
  );
};

export const ChatMessage = ({
  message,
  userQuery,
  notes,
  onJumpToNote,
  onSearchAgain,
  onSearchMeaning,
  onHelp,
  onExplore,
  defaultReasoningExpanded = false,
}: ChatMessageProps) => {
  if (message.role === "user") {
    return (
      <li className="msg msg--user">
        <div className="msg__bubble">{message.text}</div>
      </li>
    );
  }

  const answer = message.answer;
  const kind = answer ? kindOf(answer) : "legacy-text";
  const cards = answer ? cardsFor(answer) : [];
  const raw = answer?.request?.raw ?? userQuery;
  const clarifying = kind === "clarify-meaning";

  return (
    <li className="msg msg--assistant" data-msg-id={message.id}>
      {(kind === "passages" || clarifying) && (
        <p className="msg__kicker">
          {COPY.matchingPassages}
          {clarifying && ` · ${COPY.clarificationNeeded}`}
        </p>
      )}
      {clarifying && (
        <>
          <h3 className="msg__heading">{COPY.clarifyHeading}</h3>
          <p className="msg__lede">{COPY.clarifyBody}</p>
        </>
      )}

      {cards.length > 0 ? (
        <ul className="cand-list">
          {cards.map((decision, i) => {
            const note = notes.find((n) => n.id === decision.chunk.noteId);
            return (
              <CandidateCard
                key={`${decision.chunk.noteId}-${decision.chunk.position}`}
                decision={decision}
                dateIso={note?.dateUnknown ? undefined : note?.createdAt}
                noteExists={note !== undefined}
                full={!clarifying && i === 0}
                onOpen={() => onJumpToNote(decision.chunk.noteId)}
                onSearchMeaning={
                  clarifying && onSearchMeaning && raw
                    ? (terms) => onSearchMeaning(raw, terms)
                    : undefined
                }
              />
            );
          })}
        </ul>
      ) : (
        !clarifying && <p className="msg__text">{message.text}</p>
      )}

      {answer?.explore && (
        <ExploreLink
          scope={answer.explore}
          onExplore={onExplore}
          className="msg__explore"
          label={COPY.explore.offer}
        />
      )}

      {answer && kind !== "command" && (
        <ReasoningDisclosure
          answer={answer}
          userQuery={userQuery}
          notes={notes}
          onOpenCandidate={onJumpToNote}
          defaultExpanded={defaultReasoningExpanded}
        />
      )}

      {((onSearchAgain && raw) || onHelp) && (
        <div className="msg__actions msg__actions--text">
          {onSearchAgain && raw && (
            <button
              type="button"
              className="btn btn--text"
              onClick={() => onSearchAgain(raw)}
            >
              {COPY.searchAgain}
            </button>
          )}
          {onHelp && (
            <button type="button" className="btn btn--text" onClick={onHelp}>
              {COPY.helpAction}
            </button>
          )}
        </div>
      )}
    </li>
  );
};
