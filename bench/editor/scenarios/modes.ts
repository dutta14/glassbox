import type { Page } from "@playwright/test";

/**
 * Every editing mode P1 types in. Today there is one: the plain textarea.
 * Editor 06 adds Live Preview and a reading mode by appending entries here;
 * the P1 driver runs every entry, so a new mode cannot go unmeasured.
 */
export interface EditingMode {
  id: string;
  name: string;
  /** Puts the open editor into this mode. The textarea has only one. */
  enter: (page: Page) => Promise<void>;
}

export const EDITING_MODES: readonly EditingMode[] = [
  {
    id: "source",
    name: "Source (plain textarea)",
    enter: async () => {},
  },
];
