// Contract: specs/roadmap-architecture/editor-03-document-index.md (D12, D13, D16, D17)
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  DocumentIndexPanelView,
  type DocumentIndexPanelViewProps,
} from "./DocumentIndexPanel";
import { INDEX_COPY } from "./documentIndexCopy";
import type { IndexStatus } from "../docindex/types";

const status = (patch: Partial<IndexStatus> = {}): IndexStatus => ({
  state: "ready",
  done: 3,
  total: 3,
  notIndexed: 0,
  rebuilding: false,
  durable: true,
  ...patch,
});

const props = (
  patch: Partial<DocumentIndexPanelViewProps> = {},
): DocumentIndexPanelViewProps => ({
  status: status(),
  notIndexed: [],
  excluded: [],
  onRebuild: vi.fn(),
  onCancelRebuild: vi.fn(),
  onSaveExcluded: vi.fn(),
  ...patch,
});

describe("DocumentIndexPanel", () => {
  it("shows building progress as a named progress bar with its value", () => {
    render(
      <DocumentIndexPanelView
        {...props({
          status: status({ state: "building", done: 1200, total: 4000 }),
        })}
      />,
    );
    const bar = screen.getByRole("progressbar", {
      name: "Indexing 1,200 of 4,000 documents",
    });
    expect(bar).toHaveAttribute("value", "1200");
    expect(bar).toHaveAttribute("max", "4000");
  });

  it("shows the ready count with not-indexed documents and no progress bar", () => {
    render(
      <DocumentIndexPanelView
        {...props({ status: status({ total: 12, done: 12, notIndexed: 2 }) })}
      />,
    );
    expect(screen.getByText(INDEX_COPY.ready)).toBeInTheDocument();
    expect(screen.getByText("12 documents, 2 not indexed")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("shows the memory-only message when the index cannot be saved", () => {
    render(
      <DocumentIndexPanelView
        {...props({ status: status({ state: "memory-only", durable: false }) })}
      />,
    );
    expect(screen.getByText(INDEX_COPY.memoryOnly)).toBeInTheDocument();
  });

  it("announces ready once when building finishes, and nothing for progress ticks", () => {
    const { rerender } = render(
      <DocumentIndexPanelView
        {...props({ status: status({ state: "building", done: 0, total: 3 }) })}
      />,
    );
    const region = screen.getByRole("status");
    expect(region).toHaveTextContent("");
    rerender(
      <DocumentIndexPanelView
        {...props({ status: status({ state: "building", done: 2, total: 3 }) })}
      />,
    );
    expect(region).toHaveTextContent("");
    rerender(<DocumentIndexPanelView {...props()} />);
    expect(region).toHaveTextContent(INDEX_COPY.ready);
  });

  it("announces ready again after a rebuild, clearing the region while it builds", () => {
    const building = status({ state: "building", done: 0, total: 3 });
    const { rerender } = render(
      <DocumentIndexPanelView {...props({ status: building })} />,
    );
    const region = screen.getByRole("status");
    const heard: string[] = [];
    const step = (s: IndexStatus) => {
      rerender(<DocumentIndexPanelView {...props({ status: s })} />);
      heard.push(region.textContent ?? "");
    };
    step(status());
    step(building);
    step(status());
    expect(heard).toEqual([INDEX_COPY.ready, "", INDEX_COPY.ready]);
  });

  it("asks for confirmation, focusing the confirm button, before rebuilding", async () => {
    const user = userEvent.setup();
    const onRebuild = vi.fn();
    render(<DocumentIndexPanelView {...props({ onRebuild })} />);
    await user.click(screen.getByRole("button", { name: INDEX_COPY.rebuild }));
    expect(
      screen.getByRole("group", { name: INDEX_COPY.confirm }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: INDEX_COPY.rebuild }),
    ).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(onRebuild).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("button", { name: INDEX_COPY.rebuild }),
    ).toHaveFocus();
  });

  it("returns focus to the trigger when the confirmation is cancelled", async () => {
    const user = userEvent.setup();
    const onRebuild = vi.fn();
    render(<DocumentIndexPanelView {...props({ onRebuild })} />);
    await user.click(screen.getByRole("button", { name: INDEX_COPY.rebuild }));
    await user.click(screen.getByRole("button", { name: INDEX_COPY.cancel }));
    expect(
      screen.queryByRole("group", { name: INDEX_COPY.confirm }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: INDEX_COPY.rebuild }),
    ).toHaveFocus();
    expect(onRebuild).not.toHaveBeenCalled();
  });

  it("closes the confirmation on Escape without letting the key reach the dialog", async () => {
    const user = userEvent.setup();
    const outer = vi.fn();
    window.addEventListener("keydown", outer);
    try {
      render(<DocumentIndexPanelView {...props()} />);
      await user.click(
        screen.getByRole("button", { name: INDEX_COPY.rebuild }),
      );
      fireEvent.keyDown(
        screen.getByRole("button", { name: INDEX_COPY.rebuild }),
        {
          key: "Escape",
        },
      );
      expect(
        screen.queryByRole("group", { name: INDEX_COPY.confirm }),
      ).toBeNull();
      expect(
        screen.getByRole("button", { name: INDEX_COPY.rebuild }),
      ).toHaveFocus();
      expect(outer).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", outer);
    }
  });

  it("offers to cancel a running rebuild", async () => {
    const user = userEvent.setup();
    const onCancelRebuild = vi.fn();
    render(
      <DocumentIndexPanelView
        {...props({
          status: status({
            state: "building",
            done: 1,
            total: 3,
            rebuilding: true,
          }),
          onCancelRebuild,
        })}
      />,
    );
    await user.click(
      screen.getByRole("button", { name: INDEX_COPY.cancelRebuild }),
    );
    expect(onCancelRebuild).toHaveBeenCalledTimes(1);
  });

  it("lists not-indexed documents with their reasons, and hides the list when empty", () => {
    const { rerender } = render(<DocumentIndexPanelView {...props()} />);
    expect(
      screen.queryByRole("heading", { name: INDEX_COPY.notIndexed }),
    ).toBeNull();
    rerender(
      <DocumentIndexPanelView
        {...props({
          notIndexed: [
            { key: "big.md", path: "big.md", reason: "too-large" },
            { key: "fm.md", path: "notes/fm.md", reason: "front-matter" },
          ],
        })}
      />,
    );
    expect(
      screen.getByRole("heading", { name: INDEX_COPY.notIndexed }),
    ).toBeInTheDocument();
    expect(screen.getByText("notes/fm.md")).toBeInTheDocument();
    expect(
      screen.getByText(INDEX_COPY.reasons["too-large"]),
    ).toBeInTheDocument();
    expect(
      screen.getByText(INDEX_COPY.reasons["front-matter"]),
    ).toBeInTheDocument();
  });

  it("shows 'none' for no excluded prefixes and saves trimmed, non-empty lines", async () => {
    const user = userEvent.setup();
    const onSaveExcluded = vi.fn();
    render(<DocumentIndexPanelView {...props({ onSaveExcluded })} />);
    expect(screen.getByText(INDEX_COPY.none)).toBeInTheDocument();
    await user.click(screen.getByText(INDEX_COPY.editExcluded));
    await user.type(
      screen.getByLabelText(INDEX_COPY.excludedLabel),
      " drafts/ {Enter}{Enter}archive/",
    );
    await user.click(screen.getByRole("button", { name: INDEX_COPY.save }));
    expect(onSaveExcluded).toHaveBeenCalledWith(["drafts/", "archive/"]);
  });
});
