import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { BenchNote } from "../browser/library.ts";
import {
  BODY_SELECTOR,
  installInit,
  libraryArgs,
  newPage,
  type EditorSubject,
} from "../browser/subject.ts";

/** The directory holding the stub pages, for `startServer`. */
export const FIXTURES_DIR = dirname(fileURLToPath(import.meta.url));

export type StubSpeed = "slow" | "fast";

/**
 * A stub editor: a bare textarea page that is either fast or deliberately
 * slow. It exists only to prove the P1 harness tells the two apart; no
 * reported number ever comes from a stub.
 */
export const stubSubject = (
  origin: string,
  speed: StubSpeed,
): EditorSubject => ({
  name: `${speed} stub editor (bench/editor/fixtures)`,
  openEditor: async (browser, note: BenchNote) => {
    const { context, page } = await newPage(browser);
    await installInit(page, libraryArgs({ kind: "local", notes: [note] }));
    await page.goto(`${origin}/${speed}-editor.html`);
    await page.waitForSelector(BODY_SELECTOR, { state: "visible" });
    return {
      page,
      context,
      bodySelector: BODY_SELECTOR,
      close: () => context.close(),
    };
  },
});
