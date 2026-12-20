// Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md (D6–D12)
import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { Book, ExploreScope, Note } from "../../types";
import type { TfIdfIndex } from "../../engine/tfidf";
import { answerable, type AuthorshipMap } from "../../engine/router";
import { systemClock } from "../../engine/clock";
import { datesOf, type RecordLookup } from "../../engine/dates";
import {
  intervalText,
  periodLabel,
  runExplore,
  type ExploreGroup,
  type ExplorePassage,
  type ExploreResult,
} from "../../engine/explore";
import { EXPLORE_COPY as C } from "../../engine/exploreCopy";
import { explorePath } from "../../engine/exploreUrl";
import { parseExploreUrl } from "../../engine/exploreParse";
import { tokenize } from "../../engine/tokenize";
import { AppliedScope } from "./AppliedScope";
import { ComparePeriods } from "./ComparePeriods";
import { EvidenceGroup } from "./EvidenceGroup";
import { ExploreFilters, type BasisAvailability } from "./ExploreFilters";
import { MissingDatesNotice } from "./MissingDatesNotice";
import type { ExploreReturnState } from "./ExploreReturn";
import { ProvenanceContext } from "../../hooks/useProvenance";
import "../../styles/ChatMessage.css";
import "./explore.css";

export interface ExploreLocationState {
  /** Where the reader came from, for Back to reading. */
  from?: string;
  /** The card to return focus to: "<noteId>#<group>". */
  focus?: string;
}

export interface ExplorePageProps {
  notes: Note[];
  books: Book[];
  /** The one retrieval index. Called only once a topic is applied. */
  getIndex: () => TfIdfIndex;
  records: RecordLookup;
  authorship: AuthorshipMap;
  /** False while import records load: without them an imported note would
      be dated by the wrong field. */
  ready: boolean;
  /** Opens a note scrolled to `offset`, carrying the way back. */
  onOpenNote: (
    noteId: string,
    offset: number,
    state: ExploreReturnState,
  ) => void;
}

const capitalise = (s: string): string =>
  s.charAt(0).toUpperCase() + s.slice(1);

const basesOf = (
  notes: readonly Note[],
  records: RecordLookup,
): BasisAvailability => {
  let published = false;
  let updated = false;
  for (const note of answerable([...notes])) {
    const dates = datesOf(note, records(note.id));
    published ||= dates.published !== null;
    updated ||= dates.modified !== null;
    if (published && updated) break;
  }
  return { created: true, published, updated };
};

const tagsOf = (notes: readonly Note[]): string[] =>
  [...new Set(answerable([...notes]).flatMap((n) => n.tags))].sort();

const headingFor = (group: ExploreGroup, basisName: string): string => {
  if (group.id === "missing") return C.missingHeading(basisName);
  if (group.id === "all" && !group.interval) return C.groupHeading(C.allDates);
  const label = periodLabel(group.bounds);
  if (label === "" && group.id !== "all") return C.periodLabel[group.id];
  return C.groupHeading(label);
};

const announcement = (
  result: ExploreResult,
  scope: ExploreScope,
  basisName: string,
): string => {
  if (result.problem === "invalid-date") return C.invalidRange;
  const parts = result.groups.map((group) => {
    if (group.problem === "needs-date")
      return `${C.periodLabel[group.id as "a" | "b"]}: ${C.periodNeedsDate}`;
    if (group.problem === "invalid-date")
      return `${C.periodLabel[group.id as "a" | "b"]}: ${C.invalidRange}`;
    if (group.total === 0 && !scope.compare) return C.empty;
    const label =
      group.id === "missing"
        ? C.missingHeading(basisName)
        : group.interval
          ? periodLabel(group.bounds)
          : C.allDates;
    const text = C.announce(group.total, label);
    return group.id === "a" || group.id === "b"
      ? `${C.periodLabel[group.id]}: ${text}`
      : text;
  });
  if (result.overlap && result.groups.every((g) => g.id !== "missing"))
    parts.push(
      result.overlap.overlaps && result.overlap.bounds
        ? C.overlap(intervalText(result.overlap.bounds))
        : C.noOverlap,
    );
  return parts.join(". ");
};

const ExplorePage = ({
  notes,
  books,
  getIndex,
  records,
  authorship,
  ready,
  onOpenNote,
}: ExplorePageProps) => {
  const location = useLocation();
  const navigate = useNavigate();
  const state = useMemo(
    () => (location.state ?? {}) as ExploreLocationState,
    [location.state],
  );
  const titleId = useId();
  const resultsId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const resultsRef = useRef<HTMLElement>(null);
  const focusResults = useRef(false);
  const handledFocus = useRef<string | null>(null);
  /* A message belongs to the URL it was said on, so any navigation clears
     it without an effect. */
  const [said, setSaid] = useState<{ search: string; text: string } | null>(
    null,
  );
  const message = said?.search === location.search ? said.text : null;
  const setMessage = useCallback(
    (text: string | null) =>
      setSaid(text ? { search: location.search, text } : null),
    [location.search],
  );

  const parsed = useMemo(
    () => parseExploreUrl(location.search, systemClock()),
    [location.search],
  );
  const { scope, view } = parsed;
  const here = explorePath(scope, view);
  const basisName = C.bases[scope.basis];
  const hasTopic = tokenize(scope.topic).length > 0;

  /* A link without `at` ran at now; record it, so this result can be
     recomputed exactly on return. */
  useEffect(() => {
    if (parsed.missingAt)
      navigate(here, { replace: true, state: location.state });
  }, [parsed.missingAt, here, navigate, location.state]);

  const result = useMemo(
    () =>
      ready && hasTopic
        ? runExplore({ scope, notes, books, index: getIndex(), records, view })
        : null,
    [ready, hasTopic, scope, notes, books, getIndex, records, view],
  );
  const bases = useMemo(() => basesOf(notes, records), [notes, records]);
  const tagOptions = useMemo(() => tagsOf(notes), [notes]);

  /* Same commit as the results: focus lands on what Apply produced. */
  useLayoutEffect(() => {
    if (focusResults.current) {
      focusResults.current = false;
      headingRef.current?.focus();
      return;
    }
    const key = state.focus;
    if (!key || !result || handledFocus.current === location.key) return;
    handledFocus.current = location.key;
    const card = resultsRef.current?.querySelector<HTMLElement>(
      `[data-open-key="${CSS.escape(key)}"]`,
    );
    if (card) card.focus();
    else {
      headingRef.current?.focus();
      setMessage(C.gone);
    }
  }, [location.key, state.focus, result, setMessage]);

  const apply = useCallback(
    (next: ExploreScope) => {
      focusResults.current = true;
      navigate(explorePath(next), { state: { from: state.from } });
    },
    [navigate, state.from],
  );

  const statusOf = useContext(ProvenanceContext)?.statusOf;

  /* D11. A passage is checked against the note as it is now before anything
     moves: a deleted or excluded one goes nowhere, a changed one opens the
     note at the top and says so, and only a current one is revealed where it
     was quoted. */
  const open = useCallback(
    (passage: ExplorePassage, key: string) => {
      const status = statusOf?.(passage.chunk) ?? "legacy";
      if (status === "deleted" || status === "excluded") return;
      const stale = status === "changed";
      /* The entry being left remembers the card, so browser Back lands on it
         as well as Back to results. */
      navigate(here, { replace: true, state: { ...state, focus: key } });
      onOpenNote(
        passage.note.id,
        stale ? 0 : (passage.chunk.locator?.start ?? 0),
        {
          exploreReturn: here,
          focus: key,
          ...(state.from ? { exploreFrom: state.from } : {}),
          ...(stale ? { stale: true } : {}),
        },
      );
    },
    [statusOf, navigate, here, state, onOpenNote],
  );

  const showView = (next: "dated" | "missing") => {
    focusResults.current = true;
    navigate(explorePath(scope, next), { state: { from: state.from } });
  };

  const live =
    message ??
    (!hasTopic
      ? C.noTopic
      : result
        ? announcement(result, scope, basisName)
        : C.loading);

  const titleText = hasTopic ? C.title(capitalise(scope.topic)) : C.titleEmpty;
  const bookTitle = (id: string) => books.find((b) => b.id === id)?.title;

  const groupProps = {
    basis: scope.basis,
    timeZone: scope.timeZone,
    authorship,
    focusKey: state.focus ?? null,
    onOpen: open,
    empty: C.empty,
  };

  const renderResults = (r: ExploreResult) => {
    if (r.problem === "invalid-date")
      return <p className="explore__problem">{C.invalidRange}</p>;
    const missingView = r.groups[0]?.id === "missing";
    const single = r.groups.length === 1 ? r.groups[0] : null;
    return (
      <>
        {missingView && (
          <button
            type="button"
            className="btn btn--text explore__back-dated"
            onClick={() => showView("dated")}
          >
            {C.backToDated}
          </button>
        )}
        {single ? (
          <EvidenceGroup
            {...groupProps}
            key={`${location.key}-${single.id}`}
            group={single}
            heading={headingFor(single, basisName)}
            headingId={`${resultsId}-${single.id}`}
            countLine={
              single.interval
                ? C.count(single.total, intervalText(single.bounds))
                : C.countUndated(single.total)
            }
          />
        ) : (
          <ComparePeriods
            key={location.key}
            result={r}
            groupProps={groupProps}
            headingIdPrefix={resultsId}
            headingFor={(g) => headingFor(g, basisName)}
            label={(g) =>
              C.groupLabel(
                C.periodLabel[g.id as "a" | "b"],
                scope.tags.length > 0 ? scope.tags.join(", ") : C.allTags,
                scope.collections.length > 0
                  ? scope.collections
                      .map((c) => bookTitle(c))
                      .filter(Boolean)
                      .join(", ") || C.allCollections
                  : C.allCollections,
              )
            }
          />
        )}
        {!missingView && r.dated && (
          <MissingDatesNotice
            count={r.missing.count}
            basisName={basisName}
            href={`#${explorePath(scope, "missing")}`}
            onView={() => showView("missing")}
          />
        )}
      </>
    );
  };

  return (
    <section className="explore" aria-labelledby={titleId}>
      <header className="explore__header">
        <div className="explore__titles">
          <p className="explore__eyebrow">{C.eyebrow}</p>
          <h1 className="explore__title" id={titleId}>
            {titleText}
          </h1>
          <p className="explore__subtitle">{C.subtitle}</p>
        </div>
        <button
          type="button"
          className="btn btn--ghost explore-btn explore__back"
          onClick={() => navigate(state.from ?? "/")}
        >
          {C.backToReading}
        </button>
      </header>

      <div className="explore__scope">
        {/* A fresh draft for each applied scope, but not when only the
            captured time is recorded: that would discard what is being typed. */}
        <ExploreFilters
          key={explorePath({ ...scope, capturedNow: "" })}
          scope={scope}
          tagOptions={tagOptions}
          books={books}
          bases={bases}
          appliedInvalid={result?.problem === "invalid-date"}
          onApply={apply}
          onInvalid={setMessage}
        />
        <AppliedScope scope={scope} dated={result?.dated ?? false} />
        {result && result.unknownCollections.length > 0 && (
          <p className="explore__notice">{C.unknownCollection}</p>
        )}
      </div>

      <section
        className="explore__results"
        aria-labelledby={`${resultsId}-heading`}
        ref={resultsRef}
      >
        <h2
          className="explore__results-heading"
          id={`${resultsId}-heading`}
          ref={headingRef}
          tabIndex={-1}
        >
          {C.resultsHeading}
        </h2>
        {!hasTopic ? (
          <p className="explore__problem">{C.noTopic}</p>
        ) : !result ? (
          <p role="status">{C.loading}</p>
        ) : (
          <>
            {result.groups.length > 0 && (
              <p className="explore__context">{C.context}</p>
            )}
            {renderResults(result)}
          </>
        )}
      </section>

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {live}
      </div>
    </section>
  );
};

export default ExplorePage;
