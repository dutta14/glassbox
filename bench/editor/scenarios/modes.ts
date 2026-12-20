import type { Page } from "@playwright/test";

/**
 * Every editing mode P1 types in: the plain textarea, and since Notes 05 the
 * same textarea with the Preview pane open beside it (D18). Editor 06 adds
 * Live Preview by appending entries here; the P1 driver runs every entry, so
 * a new mode cannot go unmeasured.
 */
export interface EditingMode {
  id: string;
  name: string;
  /** Puts the open editor into this mode. */
  enter: (page: Page) => Promise<void>;
}

export const EDITING_MODES: readonly EditingMode[] = [
  {
    id: "source",
    name: "Source (plain textarea)",
    enter: async () => {},
  },
  {
    id: "preview",
    name: "Write with Preview open",
    /* The bench viewport is wider than 992 px, so Preview opens beside the
       textarea and typing still goes to it (Notes 05, D3). */
    enter: async (page) => {
      await page.getByRole("tab", { name: "Preview" }).click();
      await page.locator('textarea[aria-label="Note body"]').focus();
    },
  },
];
