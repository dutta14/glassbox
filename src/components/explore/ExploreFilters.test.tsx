// Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md (D4, D12)
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { ExploreFilters } from "./ExploreFilters";
import { EXPLORE_COPY as C } from "../../engine/exploreCopy";
import { scope } from "../../engine/explore.fixtures";
import type { ExploreScope } from "../../types";

/* jsdom never reports badInput, so a test stands in for a browser holding a
   partly typed date: the value reads empty and validity says it is bad. */
const makeUnreadable = (input: HTMLElement) =>
  Object.defineProperty(input, "validity", {
    configurable: true,
    value: { ...(input as HTMLInputElement).validity, badInput: true },
  });

const renderFilters = (applied: ExploreScope) => {
  const onApply = vi.fn();
  const onInvalid = vi.fn();
  render(
    <ExploreFilters
      scope={applied}
      tagOptions={[]}
      books={[]}
      bases={{ created: true, published: false, updated: true }}
      appliedInvalid={false}
      onApply={onApply}
      onInvalid={onInvalid}
    />,
  );
  return { onApply, onInvalid };
};

describe("ExploreFilters with a date the browser cannot read", () => {
  it("refuses Apply when From is unreadable, even after a valid edit to To", () => {
    const { onApply, onInvalid } = renderFilters(scope());
    const from = screen.getByLabelText(C.from);
    makeUnreadable(from);
    fireEvent.change(from, { target: { value: "" } });
    fireEvent.change(screen.getByLabelText(C.to), {
      target: { value: "2021-12-31" },
    });

    fireEvent.click(screen.getByRole("button", { name: C.apply }));

    expect(onApply).not.toHaveBeenCalled();
    expect(onInvalid).toHaveBeenCalledWith(C.invalidRange);
  });

  it("refuses Apply when a partly typed From never fired a change event", () => {
    const { onApply } = renderFilters(scope({ to: "2021-12-31" }));
    makeUnreadable(screen.getByLabelText(C.from));

    fireEvent.click(screen.getByRole("button", { name: C.apply }));

    expect(onApply).not.toHaveBeenCalled();
  });

  it("refuses Apply when one compare period holds an unreadable date", () => {
    const { onApply } = renderFilters(
      scope({
        compare: {
          a: { from: "2019-01-01", to: "2019-12-31" },
          b: { from: "2020-01-01", to: "2020-12-31" },
        },
      }),
    );
    const periodB = screen.getByRole("group", { name: C.periodLabel.b });
    makeUnreadable(within(periodB).getByLabelText(C.to));

    fireEvent.click(screen.getByRole("button", { name: C.apply }));

    expect(onApply).not.toHaveBeenCalled();
  });

  it("applies when both dates are readable", () => {
    const { onApply } = renderFilters(
      scope({ from: "2019-01-01", to: "2021-12-31" }),
    );

    fireEvent.click(screen.getByRole("button", { name: C.apply }));

    expect(onApply).toHaveBeenCalledWith(
      expect.objectContaining({ from: "2019-01-01", to: "2021-12-31" }),
    );
  });
});
