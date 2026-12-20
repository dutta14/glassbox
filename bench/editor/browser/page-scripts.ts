/**
 * Functions that run inside the page. Playwright serialises them, so each one
 * is self-contained: no imports, no closure variables, arguments only.
 */

export interface WriteLogEntry {
  key: string;
  at: number;
  composing: boolean;
}

export interface BenchGlobal {
  injectMs: number;
  composing: boolean;
  writes: WriteLogEntry[];
  clickAt: number | null;
  keys: { start: number; end: number }[];
  pendingKeys: number[];
}

declare global {
  interface Window {
    __bench: BenchGlobal;
  }
}

export interface InitArgs {
  key: string;
  /** Small libraries are stored in the real localStorage. */
  notes: unknown[] | null;
  /**
   * The 5,000-note corpus is about 37 MB, far past the localStorage quota, so
   * it is fetched synchronously once and served from memory for reads of the
   * notes key. The fetch time is recorded as `injectMs` and excluded from P3.
   */
  libraryUrl: string | null;
  /** Other keys to seed when absent, for example the theme. */
  extra?: Record<string, string>;
}

export const initScript = (args: InitArgs): void => {
  const bench: BenchGlobal = {
    injectMs: 0,
    composing: false,
    writes: [],
    clickAt: null,
    keys: [],
    pendingKeys: [],
  };
  window.__bench = bench;

  const originalSet = Storage.prototype.setItem;
  const originalGet = Storage.prototype.getItem;
  let library: string | null = null;

  if (args.libraryUrl !== null) {
    const started = performance.now();
    const request = new XMLHttpRequest();
    request.open("GET", args.libraryUrl, false);
    request.send();
    library = request.responseText;
    bench.injectMs = performance.now() - started;
  } else if (
    args.notes !== null &&
    originalGet.call(localStorage, args.key) === null
  ) {
    originalSet.call(localStorage, args.key, JSON.stringify(args.notes));
  }

  for (const [key, value] of Object.entries(args.extra ?? {})) {
    if (originalGet.call(localStorage, key) === null) {
      originalSet.call(localStorage, key, value);
    }
  }

  Storage.prototype.getItem = function (key: string): string | null {
    if (library !== null && key === args.key) return library;
    return originalGet.call(this, key);
  };
  Storage.prototype.setItem = function (key: string, value: string): void {
    bench.writes.push({
      key,
      at: performance.now(),
      composing: bench.composing,
    });
    if (library !== null && key === args.key) return;
    originalSet.call(this, key, value);
  };

  window.addEventListener(
    "compositionstart",
    () => {
      bench.composing = true;
    },
    true,
  );
  window.addEventListener(
    "compositionend",
    () => {
      bench.composing = false;
    },
    true,
  );
  window.addEventListener(
    "click",
    (event) => {
      if (bench.clickAt === null) bench.clickAt = event.timeStamp;
    },
    true,
  );
};

/** Starts recording keystroke-to-paint for every key typed from now on. */
export const installKeystrokeProbe = (selector: string): void => {
  const bench = window.__bench;
  bench.keys = [];
  bench.pendingKeys = [];
  const field = document.querySelector(selector);
  if (!field) throw new Error(`No field matches ${selector}`);
  document.addEventListener(
    "keydown",
    (event) => {
      const now = performance.now();
      const stamp = event.timeStamp;
      // An event stamped in the future or absurdly old falls back to receipt time.
      bench.pendingKeys.push(
        stamp > 0 && stamp <= now && now - stamp < 1000 ? stamp : now,
      );
    },
    true,
  );
  field.addEventListener(
    "input",
    () => {
      const start = bench.pendingKeys.shift();
      if (start === undefined) return;
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          bench.keys.push({ start, end: performance.now() });
        }),
      );
    },
    true,
  );
};

/** Resolves with the time of the first painted frame after the page lists `count` notes. */
export const waitForRail = (args: {
  count: number;
  timeoutMs: number;
}): Promise<number> =>
  new Promise((resolve, reject) => {
    const started = performance.now();
    const tick = () => {
      if (document.querySelectorAll("[data-note-id]").length >= args.count) {
        requestAnimationFrame(() =>
          requestAnimationFrame(() => resolve(performance.now())),
        );
      } else if (performance.now() - started > args.timeoutMs) {
        reject(
          new Error(
            `The rail listed ${document.querySelectorAll("[data-note-id]").length} of ${args.count} notes after ${args.timeoutMs} ms`,
          ),
        );
      } else {
        requestAnimationFrame(tick);
      }
    };
    tick();
  });

/** Marks a waitForEditable rejection: the editor never opened, not a harness fault. */
export const NOT_EDITABLE = "never became editable";

/**
 * Resolves with the time of the painted frame after the editor holds
 * `length` characters; rejects with NOT_EDITABLE after `timeoutMs`.
 */
export const waitForEditable = (args: {
  selector: string;
  length: number;
  timeoutMs: number;
  marker: string;
}): Promise<number> =>
  new Promise((resolve, reject) => {
    const started = performance.now();
    const tick = () => {
      const field = document.querySelector<HTMLTextAreaElement>(args.selector);
      const ready =
        field !== null &&
        field.value.length >= args.length &&
        !field.disabled &&
        !field.readOnly &&
        field.getClientRects().length > 0;
      if (ready) {
        requestAnimationFrame(() =>
          requestAnimationFrame(() => resolve(performance.now())),
        );
      } else if (performance.now() - started > args.timeoutMs) {
        reject(
          new Error(
            `The editor ${args.marker} within ${args.timeoutMs} ms (address ${location.hash})`,
          ),
        );
      } else {
        requestAnimationFrame(tick);
      }
    };
    tick();
  });

/**
 * Resolves once `element` has not moved for `quietMs`, so the feed has
 * finished scrolling to the note before the harness clicks, as a reader would.
 */
export const waitForStill = (
  element: Element,
  args: { quietMs: number; timeoutMs: number },
): Promise<void> =>
  new Promise((resolve, reject) => {
    const started = performance.now();
    let top = element.getBoundingClientRect().top;
    let stillSince = started;
    const tick = () => {
      const now = performance.now();
      const next = element.getBoundingClientRect().top;
      if (next !== top) {
        top = next;
        stillSince = now;
      }
      if (now - stillSince >= args.quietMs) resolve();
      else if (now - started > args.timeoutMs) {
        reject(new Error(`The feed kept moving for ${args.timeoutMs} ms`));
      } else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

/**
 * Resolves with the `startTime` of the `count`th entry named `name` (a mark),
 * or its duration (a measure). Editor 03's index records both.
 */
export const waitForEntry = (args: {
  name: string;
  count: number;
  timeoutMs: number;
}): Promise<number> =>
  new Promise((resolve, reject) => {
    const started = performance.now();
    const tick = () => {
      const entries = performance.getEntriesByName(args.name);
      const entry = entries[args.count - 1];
      if (entry !== undefined) {
        resolve(
          entry.entryType === "measure" ? entry.duration : entry.startTime,
        );
      } else if (performance.now() - started > args.timeoutMs) {
        reject(
          new Error(
            `${args.name}: ${entries.length} of ${args.count} entries after ${args.timeoutMs} ms`,
          ),
        );
      } else {
        setTimeout(tick, 16);
      }
    };
    tick();
  });
