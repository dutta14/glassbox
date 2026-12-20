import type { ChecklistRow } from "./types.ts";

/**
 * Capability status for the editor lane. Each later milestone flips its own
 * row to "Built, not verified" when it ships and to "Verified" once its
 * scripted and manual checks pass. Today the editor is a textarea.
 */
export const CHECKLIST: readonly ChecklistRow[] = [
  { capability: "Live Preview", status: "Not built", milestone: "Editor 06" },
  { capability: "Wikilinks", status: "Not built", milestone: "Editor 04" },
  { capability: "Backlinks", status: "Not built", milestone: "Editor 05" },
  { capability: "Outline", status: "Not built", milestone: "Editor 07" },
  {
    capability: "Command palette and keyboard",
    status: "Not built",
    milestone: "Editor 08",
  },
  {
    capability: "Templates and daily notes",
    status: "Not built",
    milestone: "Editor 09",
  },
];
