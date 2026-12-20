// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D7.1)
/* Notes 05 replaced the prose/verse split control with one "New document"
   button; Import is the only thing behind the caret. */
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NewNoteMenu } from "./NewNoteMenu";

const renderMenu = (withImport = true) => {
  const onCreate = vi.fn();
  const onImport = vi.fn();
  render(
    <div>
      <button type="button">outside</button>
      <NewNoteMenu
        onCreate={onCreate}
        onImport={withImport ? onImport : undefined}
      />
    </div>,
  );
  return { onCreate, onImport };
};

const primary = () => screen.getByRole("button", { name: "New document" });
const disclosure = () =>
  screen.getByRole("button", { name: "New document options" });
const importItem = () =>
  screen.queryByRole("menuitem", { name: "Import Markdown" });

describe("one New document button (D7.1)", () => {
  it("creates a document from one click, without a menu", async () => {
    const { onCreate } = renderMenu();

    await userEvent.click(primary());

    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onCreate).toHaveBeenCalledWith();
    expect(importItem()).toBeNull();
  });

  it("offers no prose or verse choice", async () => {
    renderMenu();

    await userEvent.click(disclosure());

    expect(screen.queryByRole("menuitem", { name: "Note" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Verse" })).toBeNull();
    expect(screen.getAllByRole("menuitem")).toHaveLength(1);
  });

  it("has no caret at all where importing has no place", () => {
    renderMenu(false);

    expect(primary()).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "New document options" }),
    ).toBeNull();
  });

  it("reports whether the menu is showing, so the caret is not a mystery button", async () => {
    renderMenu();

    expect(disclosure()).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(disclosure());

    expect(disclosure()).toHaveAttribute("aria-expanded", "true");
  });

  it("opens the import and closes the menu when Import Markdown is chosen", async () => {
    const { onImport, onCreate } = renderMenu();

    await userEvent.click(disclosure());
    await userEvent.click(importItem()!);

    expect(onImport).toHaveBeenCalledTimes(1);
    expect(onCreate).not.toHaveBeenCalled();
    await waitFor(() => expect(importItem()).toBeNull());
  });
});

describe("the menu is reachable and escapable by keyboard", () => {
  it("opens from the keyboard and puts focus on Import Markdown", async () => {
    renderMenu();

    disclosure().focus();
    await userEvent.keyboard("{Enter}");

    await waitFor(() => expect(importItem()).toHaveFocus());
  });

  it("closes on Escape, returns focus to the caret and creates nothing", async () => {
    const { onCreate, onImport } = renderMenu();

    await userEvent.click(disclosure());
    await userEvent.keyboard("{Escape}");

    await waitFor(() => expect(importItem()).toBeNull());
    await waitFor(() => expect(disclosure()).toHaveFocus());
    expect(onCreate).not.toHaveBeenCalled();
    expect(onImport).not.toHaveBeenCalled();
  });

  it("closes without doing anything when the press lands outside", async () => {
    const { onCreate, onImport } = renderMenu();

    await userEvent.click(disclosure());
    await userEvent.click(screen.getByRole("button", { name: "outside" }));

    await waitFor(() => expect(importItem()).toBeNull());
    expect(onCreate).not.toHaveBeenCalled();
    expect(onImport).not.toHaveBeenCalled();
  });
});
