import type { Browser, Page } from "@playwright/test";
import { budgetById, MIN_KEYSTROKES, notMeasured } from "../budgets.ts";
import type { BenchNote } from "../browser/library.ts";
import { installKeystrokeProbe } from "../browser/page-scripts.ts";
import { appSubject, type EditorSubject } from "../browser/subject.ts";
import { percentile, summarise } from "../metrics.ts";
import type { BudgetResult, Tier } from "../types.ts";
import { measuredResult } from "./result.ts";
import type { ScenarioContext } from "./context.ts";
import { EDITING_MODES, type EditingMode } from "./modes.ts";

export const POSITIONS = ["start", "middle", "end"] as const;
export type Position = (typeof POSITIONS)[number];

export interface P1Options {
  runsPerPosition: number;
  /** Keystrokes recorded per run, after the warm-up. */
  keystrokes: number;
  /** Keystrokes typed first and discarded, so JIT and layout warm up. */
  warmup: number;
  /** Fixed gap between keystrokes, the "fixed rate" of criterion 4. */
  keyDelayMs: number;
}

export interface P1Run {
  mode: string;
  position: Position;
  run: number;
  /** Keystroke-to-paint per recorded keystroke, in ms. */
  samples: number[];
}

const WORDS = "the slow river carried every quiet word downstream ";

/** Deterministic lowercase prose; every character produces one input event. */
export const typedText = (length: number): string =>
  WORDS.repeat(Math.ceil(length / WORDS.length)).slice(0, length);

const placeCaret = (
  page: Page,
  selector: string,
  position: Position,
): Promise<number> =>
  page.evaluate(
    async ({ selector, position }) => {
      const field = document.querySelector<HTMLTextAreaElement>(selector);
      if (!field) throw new Error(`No field matches ${selector}`);
      field.focus();
      // Focusing swaps the reading view for the field; let that settle first.
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const length = field.value.length;
      let at =
        position === "start"
          ? 0
          : position === "end"
            ? length
            : Math.floor(length / 2);
      const code = field.value.charCodeAt(at);
      if (code >= 0xdc00 && code <= 0xdfff) at -= 1;
      field.setSelectionRange(at, at);
      if (field.selectionStart !== at || document.activeElement !== field) {
        throw new Error(`Could not place the caret at ${position}`);
      }
      return length;
    },
    { selector, position },
  );

/** One run: open the note, put the caret in place, type, read the samples. */
export const measureRun = async (
  browser: Browser,
  subject: EditorSubject,
  note: BenchNote,
  mode: EditingMode,
  position: Position,
  options: P1Options,
): Promise<number[]> => {
  const opened = await subject.openEditor(browser, note);
  try {
    const { page, bodySelector } = opened;
    await page.bringToFront();
    await mode.enter(page);
    const before = await placeCaret(page, bodySelector, position);
    await page.evaluate(installKeystrokeProbe, bodySelector);
    const total = options.warmup + options.keystrokes;
    await page.keyboard.type(typedText(total), { delay: options.keyDelayMs });
    await page.waitForFunction((n) => window.__bench.keys.length >= n, total, {
      timeout: 30_000,
    });
    const after = await page.evaluate(
      (selector) =>
        document.querySelector<HTMLTextAreaElement>(selector)?.value.length ??
        -1,
      bodySelector,
    );
    if (after !== before + total) {
      throw new Error(
        `Typed ${total} characters at ${position} but the field grew by ${after - before}`,
      );
    }
    const keys = await page.evaluate(() => window.__bench.keys);
    return keys.slice(options.warmup).map((k) => k.end - k.start);
  } finally {
    await opened.close();
  }
};

/**
 * Runs every mode at every position. Runs are interleaved (run 1 at start,
 * middle, end, then run 2 ...) so slow drift on the machine spreads across
 * positions instead of landing on one.
 */
export const collectP1 = async (
  browser: Browser,
  subject: EditorSubject,
  note: BenchNote,
  options: P1Options,
  log: (line: string) => void,
  modes: readonly EditingMode[] = EDITING_MODES,
): Promise<P1Run[]> => {
  const runs: P1Run[] = [];
  for (const mode of modes) {
    for (let run = 1; run <= options.runsPerPosition; run += 1) {
      for (const position of POSITIONS) {
        const samples = await measureRun(
          browser,
          subject,
          note,
          mode,
          position,
          options,
        );
        runs.push({ mode: mode.name, position, run, samples });
      }
      log(`P1 ${mode.id}: run ${run} of ${options.runsPerPosition} done`);
    }
  }
  return runs;
};

/** Pools every keystroke, keeps a per-position breakdown and per-run spread. */
export const p1Result = (
  runs: readonly P1Run[],
  tier: Tier,
  options: P1Options,
  id: "P1" | "P1-small" = "P1",
): BudgetResult => {
  const def = budgetById(id);
  if (runs.length === 0) {
    return notMeasured(def, "failure", `No ${id} run completed`);
  }
  const groups = new Map<string, P1Run[]>();
  for (const r of runs) {
    const label = `${r.mode} · ${r.position}`;
    groups.set(label, [...(groups.get(label) ?? []), r]);
  }
  const breakdown = [...groups].map(([label, group]) => ({
    label,
    runs: group.length,
    stats: summarise(group.flatMap((g) => g.samples)),
  }));
  const minRuns = Math.min(...breakdown.map((b) => b.runs));
  const samplesPerRun = Math.min(...runs.map((r) => r.samples.length));
  const stats = summarise(runs.flatMap((r) => r.samples));
  return measuredResult(def, tier, {
    stats,
    runs: minRuns,
    samplesPerRun,
    runP95: summarise(runs.map((r) => percentile(r.samples, 95))),
    breakdown,
    notes: [
      `${minRuns} run(s) at each of ${POSITIONS.length} positions in ${groups.size / POSITIONS.length} editing mode(s): ${runs.length} runs, ${stats.count} recorded keystrokes, typed ${options.keyDelayMs} ms apart after ${options.warmup} discarded warm-up keystrokes per run.`,
      `An absolute verdict needs ${def.minRuns} runs of ${MIN_KEYSTROKES} keystrokes at each position.`,
    ],
  });
};

/**
 * P1-small's library: the 20,000-word document plus the first notes of the
 * same corpus. Today's app re-renders every note in the rail on each
 * keystroke, so with 5,000 notes a keystroke costs about 200 ms on an M1
 * laptop and 30 full-library runs take hours. P1-small isolates the editor
 * cheaply; it is a diagnostic and never P1's verdict.
 */
export const P1_LIBRARY_NOTES = 200;

/** The first notes in corpus order, always including the long document. */
export const p1LibraryNotes = (
  notes: readonly BenchNote[],
  longDocument: BenchNote,
): BenchNote[] => {
  const others = notes.filter((n) => n.id !== longDocument.id);
  return [longDocument, ...others.slice(0, P1_LIBRARY_NOTES - 1)];
};

const optionsFor = (ctx: ScenarioContext, runsPerPosition: number) => ({
  runsPerPosition,
  keystrokes: ctx.sizes.p1Keystrokes,
  warmup: ctx.sizes.p1WarmupKeystrokes,
  keyDelayMs: ctx.sizes.p1KeyDelayMs,
});

const minutes = (ms: number): string => `${(ms / 60_000).toFixed(1)} min`;

/** Why P1 is Not measured when fewer than the required runs were made. */
export const shortRunReason = (
  runs: number,
  minRuns: number,
  noteCount: number,
  p95: number,
): string => {
  const limit = budgetById("P1").thresholds[0]?.limit ?? 50;
  return `Only ${runs} of ${minRuns} runs completed with the ${noteCount.toLocaleString("en-US")}-note library; the completed run${runs === 1 ? "" : "s"} measured p95 ${p95.toFixed(1)} ms, about ${(p95 / limit).toFixed(1)} times the ${limit} ms budget`;
};

/** P1 as the spec defines it: the 20,000-word document with every note loaded. */
export const runP1 = async (ctx: ScenarioContext): Promise<BudgetResult> => {
  const def = budgetById("P1");
  const fullRuns = ctx.sizes.p1FullRunsPerPosition;
  const library = `${ctx.notes.length.toLocaleString("en-US")}-note library`;
  if (fullRuns === 0) {
    return ctx.tier === "smoke"
      ? notMeasured(
          def,
          "tier",
          `Smoke tier does not run P1 over the ${library}; P1-small and the regression check cover typing`,
        )
      : notMeasured(
          def,
          "failure",
          `P1 was not run over the ${library} (--p1-full-runs 0)`,
        );
  }
  const options = optionsFor(ctx, fullRuns);
  const started = Date.now();
  const runs = await collectP1(
    ctx.browser,
    appSubject(ctx.origin, ctx.library),
    ctx.longDocument,
    options,
    (line) => ctx.log(`${line} (full library)`),
  );
  const elapsed = Date.now() - started;
  const result = p1Result(runs, ctx.tier, options, "P1");
  const perRun = elapsed / Math.max(1, fullRuns);
  const notes = [
    ...result.notes,
    `Measured with all ${ctx.notes.length} notes loaded, as the budget defines. Each run (${POSITIONS.length} positions × ${options.warmup + options.keystrokes} keystrokes) took ${minutes(perRun)} here, so ${def.minRuns} runs would take about ${minutes(perRun * def.minRuns)}. Run with --p1-full-runs ${def.minRuns} (on the reference machine) for a verdict.`,
    "A CPU profile of this case on the M1 laptop attributes most of each keystroke to the rail's per-note date label (monthDayOf in src/utils/groupByYear.ts, called for every note in NotesRail on each render), not to the textarea.",
  ];
  if (result.stats && result.cause === "failure" && result.runs < def.minRuns) {
    return {
      ...result,
      reason: shortRunReason(
        result.runs,
        def.minRuns,
        ctx.notes.length,
        result.stats.p95,
      ),
      notes,
    };
  }
  return { ...result, notes };
};

/** P1-small: the same scenario over the 200-note library. Never judged. */
export const runP1Small = async (
  ctx: ScenarioContext,
): Promise<BudgetResult> => {
  const options = optionsFor(ctx, ctx.sizes.p1RunsPerPosition);
  const runs = await collectP1(
    ctx.browser,
    appSubject(ctx.origin, ctx.p1Library),
    ctx.longDocument,
    options,
    (line) => ctx.log(`${line} (200-note library)`),
  );
  const result = p1Result(runs, ctx.tier, options, "P1-small");
  return {
    ...result,
    notes: [
      ...result.notes,
      `${ctx.p1LibraryNoteCount} notes in the library (the 20,000-word document plus the first notes of the same corpus), not all ${ctx.notes.length}. This isolates the editor from the rail's per-note cost and is cheap enough for 30 runs and for the smoke tier's regression check, but it is not the corpus P1 is defined over, so it is never P1's verdict.`,
    ],
  };
};
