import type { Browser, BrowserContext, Page } from "@playwright/test";
import type { BenchNote } from "./library.ts";
import { NOTES_KEY } from "./library.ts";
import { initScript, type InitArgs } from "./page-scripts.ts";

export const VIEWPORT = { width: 1280, height: 800 } as const;
export const BODY_SELECTOR = 'textarea[aria-label="Note body"]';
export const THEME_KEY = "glassbox.theme.v1";

export interface OpenedEditor {
  page: Page;
  context: BrowserContext;
  /** Selector for the editable body field. */
  bodySelector: string;
  close: () => Promise<void>;
}

/**
 * Where the harness opens an editor. The real app is the subject for every
 * reported number; stub pages stand in for it only to prove the harness can
 * tell a slow editor from a fast one.
 */
export interface EditorSubject {
  name: string;
  /** Opens `note` in the editor, ready for typing, in a fresh browser context. */
  openEditor: (browser: Browser, note: BenchNote) => Promise<OpenedEditor>;
}

export interface PageOptions {
  viewport?: { width: number; height: number };
  reducedMotion?: "reduce" | "no-preference";
  colorScheme?: "light" | "dark";
}

/** A fresh, isolated browser context: its own localStorage, nothing shared. */
export const newPage = async (
  browser: Browser,
  options: PageOptions = {},
): Promise<{ context: BrowserContext; page: Page }> => {
  const context = await browser.newContext({
    viewport: options.viewport ?? VIEWPORT,
    deviceScaleFactor: 1,
    reducedMotion: options.reducedMotion ?? "no-preference",
    colorScheme: options.colorScheme ?? "light",
  });
  const page = await context.newPage();
  return { context, page };
};

export const installInit = async (
  page: Page,
  args: InitArgs,
): Promise<void> => {
  await page.addInitScript(initScript, args);
};

/**
 * Which library the page starts with. `local` seeds the context's own
 * localStorage, as the e2e specs do. `memory` serves a library from one of
 * the harness's in-memory routes, because the large corpus is far past the
 * storage quota.
 */
export type LibrarySource =
  { kind: "local"; notes: BenchNote[] } | { kind: "memory"; url: string };

export const libraryArgs = (
  source: LibrarySource,
  extra: Record<string, string> = {},
): InitArgs =>
  source.kind === "local"
    ? { key: NOTES_KEY, notes: source.notes, libraryUrl: null, extra }
    : { key: NOTES_KEY, notes: null, libraryUrl: source.url, extra };

/** The app uses a HashRouter (src/main.tsx), so routes live after the '#'. */
export const editPath = (note: BenchNote): string =>
  `/#/note/${encodeURIComponent(note.id)}?edit=1`;

export const readPath = (note: BenchNote): string =>
  `/#/note/${encodeURIComponent(note.id)}`;

/**
 * A fresh context with no stored folder handle opens the Browser-only
 * workspace by itself (src/hooks/useStorageBackend.ts), so no workspace gate
 * stands between the harness and the notes, exactly as in e2e/.
 */
export const openAppPage = async (
  browser: Browser,
  origin: string,
  path: string,
  source: LibrarySource,
  options: PageOptions & { theme?: "light" | "dark" } = {},
): Promise<{ context: BrowserContext; page: Page }> => {
  const opened = await newPage(browser, options);
  await installInit(
    opened.page,
    libraryArgs(source, { [THEME_KEY]: options.theme ?? "light" }),
  );
  await opened.page.goto(`${origin}${path}`);
  return opened;
};

/** The Glassbox app served from the production build. */
export const appSubject = (
  origin: string,
  source: LibrarySource,
): EditorSubject => ({
  name: "textarea (Glassbox production build)",
  openEditor: async (browser, note) => {
    const { context, page } = await openAppPage(
      browser,
      origin,
      editPath(note),
      source,
    );
    try {
      await page.waitForSelector(BODY_SELECTOR, { state: "visible" });
    } catch (error) {
      await context.close();
      throw error;
    }
    return {
      page,
      context,
      bodySelector: BODY_SELECTOR,
      close: () => context.close(),
    };
  },
});

/** The note's Edit link in the reading feed. */
export const editLinkName = (note: BenchNote): string => `Edit ${note.title}`;
