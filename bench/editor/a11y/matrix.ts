import type { Browser, Page } from "@playwright/test";
import type { BenchNote } from "../browser/library.ts";
import {
  BODY_SELECTOR,
  editLinkName,
  editPath,
  openAppPage,
  readPath,
  type PageOptions,
} from "../browser/subject.ts";
import { manualFor, type ManualTable } from "../manual.ts";
import type { A11yRow } from "../types.ts";
import {
  focusedControl,
  focusStyleOf,
  horizontalOverflow,
  recordedMotion,
  recordMotion,
  smoothScrollers,
  tagControls,
  textContrast,
  type FocusStyle,
} from "./page-checks.ts";

/**
 * The accessibility matrix for the editor surface (criterion 8). Automated
 * rows run in the harness against the production build in Chrome, which is
 * the real editor with its real styles; screen-reader rows are manual and
 * read from a11y/manual-passes.json.
 */

export const EDITOR_ROOT = "#editor-panel";
const MAX_TABS = 120;

const at = (day: number): string =>
  new Date(Date.UTC(2026, 0, day, 9)).toISOString();

const A11Y_NOTES: BenchNote[] = [1, 2, 3].map((n) => ({
  id: `bench-a11y-${n}`,
  title:
    ["An earlier note", "The note being written", "A later note"][n - 1] ?? "",
  body: "A short paragraph of synthetic prose for the accessibility checks.\n\nA second paragraph, so the field holds more than one block.",
  tags: [],
  createdAt: at(n),
  updatedAt: at(n),
}));
const SUBJECT = A11Y_NOTES[1] as BenchNote;

export const A11Y_ROWS = [
  { id: "a11y-names", requirement: "Accessible names on every editor control" },
  { id: "a11y-focus", requirement: "Visible focus on every editor control" },
  {
    id: "a11y-keyboard",
    requirement: "Keyboard-only operation of every editor control",
  },
  {
    id: "a11y-contrast-light",
    requirement: "4.5:1 text contrast, light theme",
  },
  { id: "a11y-contrast-dark", requirement: "4.5:1 text contrast, dark theme" },
  {
    id: "a11y-reflow",
    requirement: "Reflow without horizontal scroll at 320 px",
  },
  { id: "a11y-motion", requirement: "prefers-reduced-motion respected" },
] as const;

export const MANUAL_ROWS = [
  {
    id: "a11y-sr-save",
    requirement: "Save state announced through a live region",
  },
  {
    id: "a11y-sr-links",
    requirement: "Link counts announced through a live region",
  },
] as const;

type Outcome = Pick<A11yRow, "status" | "detail">;

const openEditor = async (
  browser: Browser,
  origin: string,
  options: PageOptions & { theme?: "light" | "dark" } = {},
) => {
  const opened = await openAppPage(
    browser,
    origin,
    editPath(SUBJECT),
    { kind: "local", notes: A11Y_NOTES },
    options,
  );
  await opened.page.waitForSelector(BODY_SELECTOR, { state: "visible" });
  return opened;
};

const pass = (detail: string): Outcome => ({ status: "Pass", detail });
const fail = (detail: string): Outcome => ({ status: "Fail", detail });

const checkNames = async (page: Page): Promise<Outcome> => {
  const controls = await page.evaluate(tagControls, EDITOR_ROOT);
  const unnamed = controls.filter((c) => c.name.length === 0);
  return unnamed.length === 0
    ? pass(
        `${controls.length} controls, each named: ${controls.map((c) => `${c.tag} "${c.name.slice(0, 24)}"`).join(", ")}`,
      )
    : fail(`Unnamed: ${unnamed.map((c) => `${c.tag} ${c.label}`).join(", ")}`);
};

const differs = (a: FocusStyle, b: FocusStyle): boolean =>
  a.outline !== b.outline ||
  a.boxShadow !== b.boxShadow ||
  a.borderColor !== b.borderColor ||
  a.background !== b.background ||
  a.textDecoration !== b.textDecoration;

/**
 * Walks the page with Tab from the top. Every editor control must be reached
 * (no trap, nothing skipped) and show a visible change when focused; a text
 * field may rely on its caret. Text fields must take typing, and Done must
 * work from the keyboard.
 */
const checkKeyboardAndFocus = async (
  page: Page,
): Promise<{ keyboard: Outcome; focus: Outcome }> => {
  const controls = await page.evaluate(tagControls, EDITOR_ROOT);
  const resting = new Map<number, FocusStyle>();
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  for (const c of controls) {
    const s = await page.evaluate(focusStyleOf, c.index);
    if (s) resting.set(c.index, s);
  }
  const reached = new Set<number>();
  const noFocusRing: string[] = [];
  const typed: string[] = [];
  let trappedAt: string | null = null;
  let previous = -2;
  let repeats = 0;
  for (let i = 0; i < MAX_TABS && reached.size < controls.length; i += 1) {
    await page.keyboard.press("Tab");
    const now = await page.evaluate(focusedControl);
    if (now === previous && now >= 0) {
      repeats += 1;
      if (repeats >= 2) {
        trappedAt = controls[now]?.name ?? String(now);
        break;
      }
    } else repeats = 0;
    previous = now;
    if (now < 0 || reached.has(now)) continue;
    reached.add(now);
    const control = controls[now];
    const focused = await page.evaluate(focusStyleOf, now);
    const rest = resting.get(now);
    if (control && focused && rest) {
      const visible =
        differs(focused, rest) ||
        focused.outline !== "none" ||
        (control.isText && focused.caretColor !== "transparent");
      if (!visible) noFocusRing.push(`${control.tag} "${control.name}"`);
      if (control.isText) {
        const before = await page.evaluate(
          (i) =>
            document.querySelector<HTMLTextAreaElement>(
              `[data-bench-ctl="${i}"]`,
            )?.value ?? "",
          now,
        );
        await page.keyboard.press("End");
        await page.keyboard.type("k");
        const after = await page.evaluate(
          (i) =>
            document.querySelector<HTMLTextAreaElement>(
              `[data-bench-ctl="${i}"]`,
            )?.value ?? "",
          now,
        );
        typed.push(
          `${control.name}: ${after.length === before.length + 1 ? "took typing" : "did not take typing"}`,
        );
      }
    }
  }
  const missed = controls
    .filter((c) => !reached.has(c.index))
    .map((c) => `${c.tag} "${c.name}"`);

  // Done, from the keyboard, must leave the editor.
  let doneWorks = false;
  const done = page.getByRole("button", { name: "Done" });
  const hasDone = (await done.count()) > 0;
  if (hasDone) {
    await done.focus();
    await page.keyboard.press("Enter");
    await page
      .waitForSelector(EDITOR_ROOT, { state: "detached", timeout: 3000 })
      .then(() => {
        doneWorks = true;
      })
      .catch(() => {
        doneWorks = false;
      });
  }

  const keyboardProblems = [
    trappedAt ? `Tab is trapped in ${trappedAt}` : null,
    missed.length > 0 ? `Not reached by Tab: ${missed.join(", ")}` : null,
    typed.some((t) => t.endsWith("did not take typing"))
      ? typed.join("; ")
      : null,
    !hasDone
      ? "No Done button found"
      : !doneWorks
        ? "Done did not close the editor from the keyboard"
        : null,
  ].filter((p): p is string => p !== null);
  const keyboard =
    keyboardProblems.length === 0
      ? pass(
          `Tab reached all ${controls.length} controls; ${typed.join("; ")}; Enter on Done closed the editor`,
        )
      : fail(keyboardProblems.join("; "));
  const focus =
    noFocusRing.length === 0
      ? pass(
          `${reached.size} controls showed a focus change (text fields may rely on the caret)`,
        )
      : fail(`No visible focus change on: ${noFocusRing.join(", ")}`);
  return { keyboard, focus };
};

const checkContrast = async (
  browser: Browser,
  origin: string,
  theme: "light" | "dark",
): Promise<Outcome> => {
  const { context, page } = await openEditor(browser, origin, {
    theme,
    colorScheme: theme,
  });
  try {
    const reading = await page.evaluate(textContrast, EDITOR_ROOT);
    await page.locator(BODY_SELECTOR).focus();
    await page.waitForTimeout(100);
    const writing = await page.evaluate(textContrast, EDITOR_ROOT);
    const failures = [...reading.failures, ...writing.failures];
    const unique = [
      ...new Map(failures.map((f) => [`${f.text}|${f.ratio}`, f])).values(),
    ];
    const counted = `${reading.checked + writing.checked} text runs checked across the read and write states${reading.skipped + writing.skipped > 0 ? `, ${reading.skipped + writing.skipped} over a background image skipped` : ""}; placeholder text is not checked`;
    return unique.length === 0
      ? pass(counted)
      : fail(
          `${unique.length} below the minimum (${counted}): ${unique
            .slice(0, 5)
            .map(
              (f) =>
                `"${f.text}" ${f.ratio}:1 < ${f.required}:1 (${f.color} on ${f.background})`,
            )
            .join("; ")}`,
        );
  } finally {
    await context.close();
  }
};

const checkReflow = async (
  browser: Browser,
  origin: string,
): Promise<Outcome> => {
  const { context, page } = await openEditor(browser, origin, {
    viewport: { width: 320, height: 640 },
  });
  try {
    const visible = await page.locator(BODY_SELECTOR).isVisible();
    const reading = await page.evaluate(horizontalOverflow);
    await page.locator(BODY_SELECTOR).focus();
    await page.waitForTimeout(100);
    const writing = await page.evaluate(horizontalOverflow);
    const worst = writing.scrollWidth > reading.scrollWidth ? writing : reading;
    if (!visible) return fail("The body field is not visible at 320 px");
    return worst.scrollWidth <= worst.viewport + 1
      ? pass(
          `Page ${worst.scrollWidth} px wide in a ${worst.viewport} px viewport`,
        )
      : fail(
          `Page ${worst.scrollWidth} px wide in a ${worst.viewport} px viewport; widest: ${worst.offenders.join(", ")}`,
        );
  } finally {
    await context.close();
  }
};

const checkMotion = async (
  browser: Browser,
  origin: string,
): Promise<Outcome> => {
  const { context, page } = await openAppPage(
    browser,
    origin,
    readPath(SUBJECT),
    { kind: "local", notes: A11Y_NOTES },
    { reducedMotion: "reduce" },
  );
  try {
    const link = page
      .getByRole("link", { name: editLinkName(SUBJECT) })
      .first();
    await link.waitFor({ state: "visible" });
    await page.evaluate(recordMotion);
    await link.click();
    await page.waitForSelector(BODY_SELECTOR, { state: "visible" });
    await page.locator(BODY_SELECTOR).focus();
    await page.keyboard.type("motion");
    await page.waitForTimeout(800);
    await page.getByRole("button", { name: "Done" }).click();
    await page.waitForTimeout(800);
    const moved = await page.evaluate(recordedMotion);
    const smooth = await page.evaluate(smoothScrollers);
    const problems = [
      moved.length > 0
        ? `Movement under reduce: ${moved.slice(0, 5).join(", ")}`
        : null,
      smooth.length > 0
        ? `Smooth scrolling under reduce: ${smooth.join(", ")}`
        : null,
    ].filter((p): p is string => p !== null);
    return problems.length === 0
      ? pass(
          "Open, type and close with reduce: no moving animation or transition, no smooth scrolling",
        )
      : fail(problems.join("; "));
  } finally {
    await context.close();
  }
};

const guarded = async (
  run: () => Promise<Outcome>,
): Promise<Pick<A11yRow, "status" | "detail" | "cause">> => {
  try {
    return { ...(await run()), cause: null };
  } catch (error) {
    return {
      status: "Not measured",
      cause: "failure",
      detail: `The check could not run: ${(error instanceof Error ? error.message : String(error)).split("\n")[0]}`,
    };
  }
};

const manualRows = (manual: ManualTable | null): A11yRow[] => [
  {
    id: "a11y-sr-save",
    requirement: MANUAL_ROWS[0].requirement,
    method: "Manual",
    status: manualFor(manual, "a11y-sr-save").status,
    cause: null,
    detail:
      "Needs a screen-reader pass. The save line is a role=status element in the editor.",
    manual: manualFor(manual, "a11y-sr-save"),
  },
  {
    id: "a11y-sr-links",
    requirement: MANUAL_ROWS[1].requirement,
    method: "Manual",
    status: "Not measured",
    cause: "absent-subject",
    detail: "No link counts exist yet (Editor 05)",
    manual: manualFor(manual, "a11y-sr-links"),
  },
];

export const runA11yMatrix = async (
  browser: Browser,
  origin: string,
  manual: ManualTable | null,
  log: (line: string) => void,
): Promise<A11yRow[]> => {
  const results = new Map<
    string,
    Pick<A11yRow, "status" | "detail" | "cause">
  >();

  try {
    const { context, page } = await openEditor(browser, origin);
    try {
      await page.bringToFront();
      results.set("a11y-names", { ...(await checkNames(page)), cause: null });
      const walk = await checkKeyboardAndFocus(page);
      results.set("a11y-focus", { ...walk.focus, cause: null });
      results.set("a11y-keyboard", { ...walk.keyboard, cause: null });
    } finally {
      await context.close();
    }
  } catch (error) {
    const failed = await guarded(() => Promise.reject(error));
    for (const id of ["a11y-names", "a11y-focus", "a11y-keyboard"]) {
      if (!results.has(id)) results.set(id, failed);
    }
  }
  results.set(
    "a11y-contrast-light",
    await guarded(() => checkContrast(browser, origin, "light")),
  );
  results.set(
    "a11y-contrast-dark",
    await guarded(() => checkContrast(browser, origin, "dark")),
  );
  results.set("a11y-reflow", await guarded(() => checkReflow(browser, origin)));
  results.set("a11y-motion", await guarded(() => checkMotion(browser, origin)));

  const automated: A11yRow[] = A11Y_ROWS.map((row) => {
    const r = results.get(row.id);
    log(`A11y: ${row.requirement}: ${r?.status ?? "missing"}`);
    return {
      id: row.id,
      requirement: row.requirement,
      method: "Playwright",
      status: r?.status ?? "Not measured",
      cause: r?.cause ?? "failure",
      detail: r?.detail ?? "Not run",
      manual: null,
    };
  });
  return [...automated, ...manualRows(manual)];
};

/** Every automated row as Not measured, when no browser was available. */
export const a11yNotMeasured = (
  reason: string,
  manual: ManualTable | null,
): A11yRow[] => [
  ...A11Y_ROWS.map((row): A11yRow => ({
    id: row.id,
    requirement: row.requirement,
    method: "Playwright",
    status: "Not measured",
    cause: "failure",
    detail: reason,
    manual: null,
  })),
  ...manualRows(manual),
];
