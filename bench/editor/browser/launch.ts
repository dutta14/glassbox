import type { Browser } from "@playwright/test";
import type { BrowserInfo } from "../types.ts";

export type BrowserChoice = "auto" | "chrome" | "chromium";

export class BrowserUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BrowserUnavailableError";
  }
}

/** Keeps a headless page rendering at full rate while the harness drives it. */
const FLAGS = [
  "--disable-background-timer-throttling",
  "--disable-renderer-backgrounding",
  "--disable-backgrounding-occluded-windows",
];

export interface Launched {
  browser: Browser;
  info: BrowserInfo;
}

type Launcher = (channel: "chrome" | "chromium") => Promise<Browser>;

// Loaded on first launch: importing Playwright is slow and has no use in the
// unit tests, which inject a fake launcher.
const launchChannel: Launcher = async (channel) =>
  (await import("@playwright/test")).chromium.launch({
    headless: true,
    args: FLAGS,
    ...(channel === "chrome" ? { channel: "chrome" } : {}),
  });

/**
 * `auto` prefers an installed stable Chrome (what the reference machine runs)
 * and falls back to Playwright's Chromium. The launcher is injectable so the
 * "browser unavailable" failure state is testable without a browser.
 */
export const launchBrowser = async (
  choice: BrowserChoice,
  launch: Launcher = launchChannel,
): Promise<Launched> => {
  const order: ("chrome" | "chromium")[] =
    choice === "auto" ? ["chrome", "chromium"] : [choice];
  const errors: string[] = [];
  for (const channel of order) {
    try {
      const browser = await launch(channel);
      return {
        browser,
        info: {
          name: channel === "chrome" ? "Google Chrome" : "Chromium",
          version: browser.version(),
          channel,
          headless: true,
        },
      };
    } catch (error) {
      errors.push(
        `${channel}: ${(error instanceof Error ? error.message : String(error)).split("\n")[0]}`,
      );
    }
  }
  throw new BrowserUnavailableError(
    `No browser could be launched (${errors.join("; ")})`,
  );
};
