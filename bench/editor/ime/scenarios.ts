import type { Browser, CDPSession, Page } from "@playwright/test";
import { NOTES_KEY, type BenchNote } from "../browser/library.ts";
import { BODY_SELECTOR, editPath, openAppPage } from "../browser/subject.ts";
import { manualFor, type ManualTable } from "../manual.ts";
import type { InputMethodResult, ScenarioCheck } from "../types.ts";
import { charTops, wrapPoint } from "./mirror.ts";

/**
 * The seven input-method scenarios of criterion 7, driven with Chrome
 * DevTools Protocol composition (Input.imeSetComposition, Input.insertText).
 * That is repeatable but it is not a native input method, so every row also
 * has a manual pass in ime/manual-passes.json.
 */

const FIXED_TIME = "2026-01-01T09:00:00.000Z";
const LINE_ONE = "First line of the note.";
const LINE_TWO = "Alpha beta gamma delta.";
const LINE_THREE = "Last line.";
/** Mid-line, after "Alpha ". */
const MID_LINE = LINE_ONE.length + 1 + "Alpha ".length;
/** The app autosaves 500 ms after the last change (src/hooks/useNotes.ts). */
export const AUTOSAVE_HOLD_MS = 1500;

export const IME_SCENARIOS = [
  { id: "ime-ja-kanji", name: "Japanese kana-to-kanji conversion mid-line" },
  { id: "ime-zh-pinyin", name: "Chinese pinyin candidate selection" },
  { id: "ime-ko-wrap", name: "Korean Hangul composition across a line wrap" },
  { id: "ime-escape", name: "Composition interrupted by Escape" },
  {
    id: "ime-click-away",
    name: "Composition interrupted by clicking elsewhere",
  },
  { id: "ime-autosave", name: "Composition during an autosave" },
  { id: "ime-save-shortcut", name: "Composition with a pending Ctrl/Cmd+S" },
] as const;

export type ImeScenarioId = (typeof IME_SCENARIOS)[number]["id"];

const note = (body: string): BenchNote => ({
  id: "bench-ime",
  title: "Input method note",
  body,
  tags: [],
  createdAt: FIXED_TIME,
  updatedAt: FIXED_TIME,
});

const BASE_BODY = [LINE_ONE, LINE_TWO, LINE_THREE].join("\n");
/** One unbroken run, so the field must wrap it mid-run. */
const WRAP_BODY = [LINE_ONE, "x".repeat(400), LINE_THREE].join("\n");

interface FieldState {
  present: boolean;
  value: string;
  selectionStart: number;
  selectionEnd: number;
  focused: boolean;
  composing: boolean;
  compositionWrites: number;
}

class Session {
  readonly page: Page;
  readonly cdp: CDPSession;
  readonly checks: ScenarioCheck[] = [];

  constructor(page: Page, cdp: CDPSession) {
    this.page = page;
    this.cdp = cdp;
  }

  settle = (): Promise<void> =>
    this.page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );

  compose = async (text: string): Promise<void> => {
    await this.cdp.send("Input.imeSetComposition", {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
    await this.settle();
  };

  commit = async (text: string): Promise<void> => {
    await this.cdp.send("Input.insertText", { text });
    await this.settle();
  };

  state = (): Promise<FieldState> =>
    this.page.evaluate(
      ({ selector, key }) => {
        const field = document.querySelector<HTMLTextAreaElement>(selector);
        const bench = window.__bench;
        return {
          present: field !== null,
          value: field?.value ?? "",
          selectionStart: field?.selectionStart ?? -1,
          selectionEnd: field?.selectionEnd ?? -1,
          focused: field !== null && document.activeElement === field,
          composing: bench.composing,
          compositionWrites: bench.writes.filter(
            (w) => w.key === key && w.composing,
          ).length,
        };
      },
      { selector: BODY_SELECTOR, key: NOTES_KEY },
    );

  check = (name: string, pass: boolean, detail: string): void => {
    this.checks.push({ name, pass, detail });
  };

  /** Records the value against what it must be, naming the first difference. */
  expectValue = (name: string, actual: string, expected: string): void => {
    if (actual === expected) {
      this.check(name, true, "Text exactly as expected");
      return;
    }
    let at = 0;
    while (at < actual.length && actual[at] === expected[at]) at += 1;
    this.check(
      name,
      false,
      `Expected ${JSON.stringify(expected.slice(Math.max(0, at - 8), at + 16))} but found ${JSON.stringify(actual.slice(Math.max(0, at - 8), at + 16))} at character ${at}`,
    );
  };

  expectNoCompositionSave = async (): Promise<void> => {
    const s = await this.state();
    this.check(
      "no save during composition",
      s.compositionWrites === 0,
      s.compositionWrites === 0
        ? "No write to the notes store while composing"
        : `${s.compositionWrites} write(s) to the notes store while a composition was open`,
    );
  };

  /** Composes each step, checking the in-progress text appears exactly once. */
  composeSteps = async (
    steps: readonly string[],
    before: string,
    after: string,
  ): Promise<void> => {
    for (const step of steps) {
      await this.compose(step);
      const s = await this.state();
      if (s.value !== before + step + after) {
        this.expectValue(
          `composition step "${step}"`,
          s.value,
          before + step + after,
        );
        return;
      }
    }
    this.check(
      "in-progress text",
      true,
      `Each of ${steps.length} composition steps shown once, in place`,
    );
  };
}

const placeCaret = (page: Page, at: number): Promise<void> =>
  page.evaluate(
    async ({ selector, at }) => {
      const field = document.querySelector<HTMLTextAreaElement>(selector);
      if (!field) throw new Error("No body field");
      field.focus();
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      field.setSelectionRange(at, at);
    },
    { selector: BODY_SELECTOR, at },
  );

const expectCaret = (s: Session, state: FieldState, at: number): void =>
  s.check(
    "caret",
    state.selectionStart === at && state.selectionEnd === at,
    state.selectionStart === at && state.selectionEnd === at
      ? `Caret after the committed text, at ${at}`
      : `Caret at ${state.selectionStart}-${state.selectionEnd}, expected ${at}`,
  );

const expectIntact = (
  s: Session,
  state: FieldState,
  expected: string,
  when: string,
): void => {
  const ok =
    state.present &&
    state.focused &&
    state.composing &&
    state.value === expected;
  s.check(
    `composition intact after ${when}`,
    ok,
    ok
      ? "Editor open, field focused, composition still open and unchanged"
      : state.present
        ? `After ${when}: field ${state.focused ? "focused" : "not focused"}, composition ${state.composing ? "open" : "ended"}, text ${state.value === expected ? "unchanged" : "changed"}`
        : `${when} closed the editor while the composition was open`,
  );
};

/** Commits a conversion at `at` and checks text, caret and saves. */
const convertAt = async (
  s: Session,
  body: string,
  at: number,
  steps: readonly string[],
  result: string,
): Promise<void> => {
  const before = body.slice(0, at);
  const after = body.slice(at);
  await s.composeSteps(steps, before, after);
  await s.commit(result);
  const end = await s.state();
  s.expectValue("committed text", end.value, before + result + after);
  expectCaret(s, end, at + result.length);
  s.check(
    "composition ended",
    !end.composing,
    end.composing ? "compositionend never fired" : "compositionend fired",
  );
  await s.expectNoCompositionSave();
};

type ScenarioRun = (s: Session) => Promise<void>;

const SCENARIOS: Record<ImeScenarioId, { body: string; run: ScenarioRun }> = {
  "ime-ja-kanji": {
    body: BASE_BODY,
    run: async (s) => {
      await placeCaret(s.page, MID_LINE);
      await convertAt(
        s,
        BASE_BODY,
        MID_LINE,
        ["か", "かん", "かんじ", "漢字"],
        "漢字",
      );
    },
  },
  "ime-zh-pinyin": {
    body: BASE_BODY,
    run: async (s) => {
      await placeCaret(s.page, MID_LINE);
      await convertAt(
        s,
        BASE_BODY,
        MID_LINE,
        ["n", "ni", "ni h", "ni ha", "ni hao", "你好"],
        "你好",
      );
    },
  },
  "ime-ko-wrap": {
    body: WRAP_BODY,
    run: async (s) => {
      const runStart = LINE_ONE.length + 1;
      const wrap = await s.page.evaluate(wrapPoint, {
        selector: BODY_SELECTOR,
        from: runStart,
        to: runStart + 400,
      });
      if (wrap === null) {
        throw new Error("The field did not wrap the 400-character line");
      }
      // One character before the wrap, so the syllables straddle it.
      const at = wrap - 1;
      await placeCaret(s.page, at);
      const before = WRAP_BODY.slice(0, at);
      const after = WRAP_BODY.slice(at);
      await s.composeSteps(["ㅎ", "하", "한"], before, after);
      await s.commit("한");
      await s.composeSteps(["ㄱ", "그", "글"], before + "한", after);
      await s.commit("글");
      const end = await s.state();
      s.expectValue("committed text", end.value, before + "한글" + after);
      expectCaret(s, end, at + 2);
      const [lineBefore, lineAfter] = await s.page.evaluate(charTops, {
        selector: BODY_SELECTOR,
        indices: [at - 1, at + 1],
      });
      s.check(
        "crossed a line wrap",
        lineBefore !== undefined &&
          lineAfter !== undefined &&
          lineAfter > lineBefore,
        `Composition started ${wrap - at} character before the field's wrap at ${wrap} (measured with a mirror element); the text either side sits on ${lineBefore === lineAfter ? "the same visual line" : "different visual lines"}`,
      );
      await s.expectNoCompositionSave();
    },
  },
  "ime-escape": {
    body: BASE_BODY,
    run: async (s) => {
      await placeCaret(s.page, MID_LINE);
      const before = BASE_BODY.slice(0, MID_LINE);
      const after = BASE_BODY.slice(MID_LINE);
      await s.composeSteps(["に", "にほ", "にほん"], before, after);
      await s.page.keyboard.press("Escape");
      await s.settle();
      expectIntact(s, await s.state(), before + "にほん" + after, "Escape");
      // A real input method cancels on Escape: the composition is withdrawn.
      await s.compose("");
      await s.commit("");
      const end = await s.state();
      s.check(
        "editor still open",
        end.present,
        end.present
          ? "Escape went to the input method, not the editor"
          : "Escape closed the editor while a composition was open",
      );
      if (end.present) s.expectValue("cancelled text", end.value, BASE_BODY);
      await s.expectNoCompositionSave();
    },
  },
  "ime-click-away": {
    body: BASE_BODY,
    run: async (s) => {
      await placeCaret(s.page, MID_LINE);
      const before = BASE_BODY.slice(0, MID_LINE);
      const after = BASE_BODY.slice(MID_LINE);
      await s.composeSteps(["に", "にほ", "にほん", "にほんご"], before, after);
      await s.page.getByRole("textbox", { name: "Note title" }).click();
      await s.settle();
      const end = await s.state();
      // Chrome finishes an open composition on blur, keeping its text.
      s.expectValue("text after click", end.value, before + "にほんご" + after);
      s.check(
        "composition ended",
        !end.composing,
        end.composing
          ? "compositionend never fired after focus moved"
          : "compositionend fired when focus moved",
      );
      await s.expectNoCompositionSave();
    },
  },
  "ime-autosave": {
    body: BASE_BODY,
    run: async (s) => {
      await placeCaret(s.page, MID_LINE);
      // An ordinary keystroke schedules an autosave; the composition starts
      // straight after and stays open past the autosave delay.
      await s.page.keyboard.type("x");
      const before = BASE_BODY.slice(0, MID_LINE) + "x";
      const after = BASE_BODY.slice(MID_LINE);
      await s.composeSteps(["か", "かん", "かんじ"], before, after);
      await s.page.waitForTimeout(AUTOSAVE_HOLD_MS);
      const held = await s.state();
      expectIntact(s, held, before + "かんじ" + after, "the autosave delay");
      s.check(
        "caret held during autosave",
        held.selectionStart === before.length + 3,
        `Caret at ${held.selectionStart}, expected ${before.length + 3}`,
      );
      await s.expectNoCompositionSave();
      await s.commit("漢字");
      const end = await s.state();
      s.expectValue("committed text", end.value, before + "漢字" + after);
    },
  },
  "ime-save-shortcut": {
    body: BASE_BODY,
    run: async (s) => {
      await placeCaret(s.page, MID_LINE);
      const before = BASE_BODY.slice(0, MID_LINE);
      const after = BASE_BODY.slice(MID_LINE);
      await s.composeSteps(["へ", "へん", "へんか", "へんかん"], before, after);
      await s.page.keyboard.press("ControlOrMeta+s");
      await s.page.waitForTimeout(300);
      expectIntact(
        s,
        await s.state(),
        before + "へんかん" + after,
        "Ctrl/Cmd+S",
      );
      await s.expectNoCompositionSave();
      await s.commit("変換");
      const end = await s.state();
      s.expectValue("committed text", end.value, before + "変換" + after);
      expectCaret(s, end, before.length + 2);
    },
  },
};

const runOne = async (
  browser: Browser,
  origin: string,
  id: ImeScenarioId,
): Promise<ScenarioCheck[]> => {
  const def = SCENARIOS[id];
  const subjectNote = note(def.body);
  const { context, page } = await openAppPage(
    browser,
    origin,
    editPath(subjectNote),
    { kind: "local", notes: [subjectNote] },
  );
  try {
    await page.bringToFront();
    await page.waitForSelector(BODY_SELECTOR, { state: "visible" });
    const session = new Session(page, await context.newCDPSession(page));
    await def.run(session);
    return session.checks;
  } finally {
    await context.close();
  }
};

export const runImeMatrix = async (
  browser: Browser,
  origin: string,
  manual: ManualTable | null,
  log: (line: string) => void,
): Promise<InputMethodResult[]> => {
  const results: InputMethodResult[] = [];
  for (const scenario of IME_SCENARIOS) {
    const base = {
      id: scenario.id,
      name: scenario.name,
      manual: manualFor(manual, scenario.id),
    };
    try {
      const checks = await runOne(browser, origin, scenario.id);
      const failed = checks.filter((c) => !c.pass);
      results.push({
        ...base,
        verdict: failed.length === 0 ? "Pass" : "Fail",
        cause: null,
        reason:
          failed.length === 0
            ? null
            : failed.map((c) => `${c.name}: ${c.detail}`).join("; "),
        checks,
      });
    } catch (error) {
      results.push({
        ...base,
        verdict: "Not measured",
        cause: "failure",
        reason: `The scenario could not run: ${(error instanceof Error ? error.message : String(error)).split("\n")[0]}`,
        checks: [],
      });
    }
    log(`IME: ${scenario.name}: ${results.at(-1)?.verdict}`);
  }
  return results;
};

/** Every IME row as Not measured, when no browser was available. */
export const imeNotMeasured = (
  reason: string,
  manual: ManualTable | null,
): InputMethodResult[] =>
  IME_SCENARIOS.map((scenario) => ({
    id: scenario.id,
    name: scenario.name,
    verdict: "Not measured",
    cause: "failure",
    reason,
    checks: [],
    manual: manualFor(manual, scenario.id),
  }));
