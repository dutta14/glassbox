// Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md (D3, D4, D8, D12)
import {
  useId,
  useMemo,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import type { Book, DateBasis, ExplorePeriod, ExploreScope } from "../../types";
import { systemClock } from "../../engine/clock";
import { COPY } from "../../engine/copy";
import { defaultSplit } from "../../engine/explore";
import { EXPLORE_COPY as C } from "../../engine/exploreCopy";
import { resolveInterval, type IntervalResult } from "../../engine/interval";

export type BasisAvailability = Record<DateBasis, boolean>;

/** Which date field a message belongs to: the range, or a period's. */
type DateField = "range" | "a" | "b";

interface ExploreFiltersProps {
  /** The applied scope. The form edits a copy; nothing runs until Apply. */
  scope: ExploreScope;
  tagOptions: readonly string[];
  books: readonly Book[];
  bases: BasisAvailability;
  /** The applied scope's own date problem, for a URL that arrived invalid. */
  appliedInvalid: boolean;
  onApply: (next: ExploreScope) => void;
  /** Says why Apply did nothing, for the page's live region. */
  onInvalid: (message: string) => void;
}

const BASES: readonly DateBasis[] = ["created", "published", "updated"];

const zones = (current: string): string[] => {
  const all =
    typeof Intl.supportedValuesOf === "function"
      ? Intl.supportedValuesOf("timeZone")
      : [];
  return all.includes(current) ? all : [current, ...all];
};

const messageFor = (result: IntervalResult): string | null => {
  if (result.kind !== "invalid") return null;
  return result.problem === "future"
    ? COPY.clarifyDateFuture(result.label)
    : C.invalidRange;
};

const sorted = (values: Iterable<string>): string[] =>
  [...new Set(values)].sort();

interface DateFieldsProps {
  idPrefix: string;
  value: ExplorePeriod;
  error: string | null;
  /** Marks both inputs, so Apply can read each one's own validity. */
  field: DateField;
  onChange: (next: ExplorePeriod) => void;
}

/* From and To. A typed date the browser cannot read leaves the value empty
   and sets badInput. Apply reads that from each input itself, because a
   partly typed date may never fire a change event. */
const DateFields = ({
  idPrefix,
  value,
  error,
  field,
  onChange,
}: DateFieldsProps) => {
  const errorId = `${idPrefix}-error`;
  const change =
    (side: "from" | "to") => (event: ChangeEvent<HTMLInputElement>) =>
      onChange({ ...value, [side]: event.currentTarget.value || null });
  return (
    <>
      <label className="explore-field" htmlFor={`${idPrefix}-from`}>
        <span className="explore-field__label">{C.from}</span>
        <input
          id={`${idPrefix}-from`}
          type="date"
          data-date-field={field}
          value={value.from ?? ""}
          onChange={change("from")}
        />
      </label>
      <label className="explore-field" htmlFor={`${idPrefix}-to`}>
        <span className="explore-field__label">{C.to}</span>
        <input
          id={`${idPrefix}-to`}
          type="date"
          data-date-field={field}
          value={value.to ?? ""}
          onChange={change("to")}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
      </label>
      {error && (
        <p className="explore-field__error" id={errorId}>
          {error}
        </p>
      )}
    </>
  );
};

interface ChipListProps {
  values: readonly { id: string; label: string }[];
  removeLabel: (label: string) => string;
  onRemove: (id: string) => void;
}

const ChipList = ({ values, removeLabel, onRemove }: ChipListProps) =>
  values.length === 0 ? null : (
    <ul className="explore-chips">
      {values.map(({ id, label }) => (
        <li key={id} className="explore-chip">
          <span className="explore-chip__text">{label}</span>
          <button
            type="button"
            className="explore-chip__remove"
            aria-label={removeLabel(label)}
            onClick={() => onRemove(id)}
          >
            <span aria-hidden="true">×</span>
          </button>
        </li>
      ))}
    </ul>
  );

export const ExploreFilters = ({
  scope,
  tagOptions,
  books,
  bases,
  appliedInvalid,
  onApply,
  onInvalid,
}: ExploreFiltersProps) => {
  const id = useId();
  const [draft, setDraft] = useState<ExploreScope>(scope);
  const [errors, setErrors] = useState<Partial<Record<DateField, string>>>(
    appliedInvalid ? { range: C.invalidRange } : {},
  );
  const timeZones = useMemo(() => zones(draft.timeZone), [draft.timeZone]);
  const bookById = useMemo(() => new Map(books.map((b) => [b.id, b])), [books]);

  const update = (patch: Partial<ExploreScope>) =>
    setDraft((d) => ({ ...d, ...patch }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    /* Checked against now, as the scope will be captured at now. */
    const clock = { ...systemClock(), timeZone: draft.timeZone };
    const form = event.currentTarget as HTMLFormElement;
    const unreadable = (field: DateField) =>
      [
        ...form.querySelectorAll<HTMLInputElement>(
          `input[data-date-field="${field}"]`,
        ),
      ].some((input) => input.validity.badInput);
    const check = (field: DateField, bounds: ExplorePeriod): string | null =>
      unreadable(field)
        ? C.invalidRange
        : messageFor(resolveInterval(bounds, draft.basis, clock, "filter"));
    const found: Partial<Record<DateField, string>> = {};
    if (draft.compare) {
      const a = check("a", draft.compare.a);
      const b = check("b", draft.compare.b);
      if (a) found.a = a;
      if (b) found.b = b;
    } else {
      const range = check("range", draft);
      if (range) found.range = range;
    }
    setErrors(found);
    const first = Object.values(found)[0];
    if (first) {
      onInvalid(first);
      return;
    }
    onApply({
      ...draft,
      topic: draft.topic.trim(),
      capturedNow: clock.now.toISOString(),
    });
  };

  const clear = () => {
    setDraft((d) => ({
      ...d,
      from: null,
      to: null,
      basis: "created",
      tags: [],
      collections: [],
      compare: null,
    }));
    setErrors({});
  };

  const toggleCompare = (on: boolean) =>
    update({ compare: on ? defaultSplit(draft) : null });

  const setPeriod = (side: "a" | "b") => (next: ExplorePeriod) =>
    draft.compare && update({ compare: { ...draft.compare, [side]: next } });

  const basisHelp = `${id}-basis-help`;
  const disabledReasons = BASES.filter((b) => b !== "created" && !bases[b]);
  const remainingTags = tagOptions.filter((t) => !draft.tags.includes(t));
  const remainingBooks = books.filter((b) => !draft.collections.includes(b.id));

  return (
    <form className="explore-filters" onSubmit={submit} noValidate>
      <h2 className="sr-only">{C.scopeHeading}</h2>
      <div className="explore-filters__grid">
        <label
          className="explore-field explore-field--wide"
          htmlFor={`${id}-topic`}
        >
          <span className="explore-field__label">{C.topic}</span>
          <input
            id={`${id}-topic`}
            type="text"
            value={draft.topic}
            onChange={(e) => update({ topic: e.currentTarget.value })}
            autoComplete="off"
          />
        </label>
        {!draft.compare && (
          <DateFields
            idPrefix={`${id}-range`}
            value={draft}
            error={errors.range ?? null}
            field="range"
            onChange={(next) => update(next)}
          />
        )}
        {/* The help sits outside the label so it describes the select
            rather than becoming part of its name. */}
        <div className="explore-field">
          <label className="explore-field__label" htmlFor={`${id}-basis`}>
            {C.basis}
          </label>
          <select
            id={`${id}-basis`}
            value={draft.basis}
            onChange={(e) =>
              update({ basis: e.currentTarget.value as DateBasis })
            }
            aria-describedby={
              disabledReasons.length > 0 ? basisHelp : undefined
            }
          >
            {BASES.map((b) => (
              <option
                key={b}
                value={b}
                disabled={b !== "created" && !bases[b] && draft.basis !== b}
              >
                {C.bases[b]}
              </option>
            ))}
          </select>
          {disabledReasons.length > 0 && (
            <span className="explore-field__help" id={basisHelp}>
              {disabledReasons
                .map((b) => C.basisDisabled[b as "published" | "updated"])
                .join(" ")}
            </span>
          )}
        </div>
        <label className="explore-field" htmlFor={`${id}-tz`}>
          <span className="explore-field__label">{C.timeZone}</span>
          <select
            id={`${id}-tz`}
            value={draft.timeZone}
            onChange={(e) => update({ timeZone: e.currentTarget.value })}
          >
            {timeZones.map((z) => (
              <option key={z} value={z}>
                {z}
              </option>
            ))}
          </select>
        </label>
        <div className="explore-field">
          <label className="explore-field__label" htmlFor={`${id}-tags`}>
            {C.tags}
          </label>
          <select
            id={`${id}-tags`}
            value=""
            onChange={(e) => {
              const tag = e.currentTarget.value;
              if (tag) update({ tags: sorted([...draft.tags, tag]) });
            }}
            disabled={remainingTags.length === 0}
          >
            <option value="">
              {draft.tags.length === 0 ? C.allTags : C.addTag}
            </option>
            {remainingTags.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <ChipList
            values={draft.tags.map((t) => ({ id: t, label: t }))}
            removeLabel={C.removeTag}
            onRemove={(tag) =>
              update({ tags: draft.tags.filter((t) => t !== tag) })
            }
          />
          {draft.tags.length >= 2 && (
            <span className="explore-field__help">{C.matchAnyTag}</span>
          )}
        </div>
        <div className="explore-field">
          <label className="explore-field__label" htmlFor={`${id}-cols`}>
            {C.collections}
          </label>
          <select
            id={`${id}-cols`}
            value=""
            onChange={(e) => {
              const col = e.currentTarget.value;
              if (col)
                update({ collections: sorted([...draft.collections, col]) });
            }}
            disabled={remainingBooks.length === 0}
          >
            <option value="">
              {draft.collections.length === 0
                ? C.allCollections
                : C.addCollection}
            </option>
            {remainingBooks.map((b) => (
              <option key={b.id} value={b.id}>
                {b.title}
              </option>
            ))}
          </select>
          <ChipList
            values={draft.collections
              .filter((c) => bookById.has(c))
              .map((c) => ({ id: c, label: bookById.get(c)?.title ?? c }))}
            removeLabel={C.removeCollection}
            onRemove={(col) =>
              update({
                collections: draft.collections.filter((c) => c !== col),
              })
            }
          />
          {draft.collections.length >= 2 && (
            <span className="explore-field__help">{C.matchAnyCollection}</span>
          )}
        </div>
      </div>
      <div className="explore-filters__actions">
        <button type="submit" className="btn explore-btn explore-btn--primary">
          {C.apply}
        </button>
        <button
          type="button"
          className="btn btn--ghost explore-btn"
          onClick={clear}
        >
          {C.clear}
        </button>
        <label className="explore-toggle" htmlFor={`${id}-compare`}>
          <input
            id={`${id}-compare`}
            type="checkbox"
            checked={draft.compare !== null}
            onChange={(e) => toggleCompare(e.currentTarget.checked)}
          />
          <span>{C.compare}</span>
        </label>
      </div>
      {draft.compare && (
        <div className="explore-periods">
          {(["a", "b"] as const).map((side) => (
            <fieldset key={side} className="explore-period">
              <legend>{C.periodLabel[side]}</legend>
              <DateFields
                idPrefix={`${id}-${side}`}
                value={draft.compare?.[side] ?? { from: null, to: null }}
                error={errors[side] ?? null}
                field={side}
                onChange={setPeriod(side)}
              />
            </fieldset>
          ))}
        </div>
      )}
    </form>
  );
};
