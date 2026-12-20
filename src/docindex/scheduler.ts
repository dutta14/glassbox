// Contract: specs/roadmap-architecture/editor-03-document-index.md (D14)

/**
 * Main-thread work in short slices (owner decision O2). A slice runs units
 * of work until 8 ms have passed or input is waiting, then yields. Work
 * pauses while a save is in flight, while the page is hidden, and for a
 * short quiet period after the writer types, clicks or opens a note. A
 * committed save skips the quiet period; only the backlog waits.
 */

export interface SchedulerHost {
  now(): number;
  yieldToMain(): Promise<void>;
  /** Waits only until the current call stack has unwound, for a saved row. */
  yieldUrgent?(): Promise<void>;
  inputPending(): boolean;
  hidden(): boolean;
  setTimer(run: () => void, ms: number): () => void;
  /** Calls back on keyboard, pointer or input activity and on becoming visible. */
  listen(onActivity: () => void, onVisible: () => void): () => void;
}

export interface SchedulerOptions {
  /** Runs one unit of work; returns false once nothing is left. */
  work: () => boolean;
  /** Store writes in flight; non-zero pauses work until `wake`. */
  writesInFlight: () => number;
  /** A save is waiting to be indexed; it skips the quiet period (P4). */
  urgent?: () => boolean;
  host?: SchedulerHost;
  sliceMs?: number;
  quietMs?: number;
}

export interface Scheduler {
  /** New work or a lifted pause: start slicing if not already. */
  wake(): void;
  dispose(): void;
}

export const SLICE_MS = 8;
export const QUIET_MS = 300;

interface NavigatorScheduling {
  scheduling?: { isInputPending?: () => boolean };
}

interface YieldingScheduler {
  yield?: () => Promise<void>;
}

const channelYield = (): (() => Promise<void>) => {
  if (typeof MessageChannel === "undefined")
    return () => new Promise((resolve) => setTimeout(resolve, 0));
  const waiting: (() => void)[] = [];
  let channel: MessageChannel | null = null;
  return () =>
    new Promise<void>((resolve) => {
      if (!channel) {
        channel = new MessageChannel();
        channel.port1.onmessage = () => {
          waiting.shift()?.();
          // Unreferenced between yields so an idle page holds nothing open.
          if (waiting.length === 0) {
            channel?.port1.close();
            channel = null;
          }
        };
      }
      waiting.push(resolve);
      channel.port2.postMessage(null);
    });
};

export const browserHost = (): SchedulerHost => {
  const fallback = channelYield();
  return {
    now: () => performance.now(),
    yieldToMain: () => {
      const native = (globalThis as { scheduler?: YieldingScheduler })
        .scheduler;
      return typeof native?.yield === "function" ? native.yield() : fallback();
    },
    yieldUrgent: () => Promise.resolve(),
    inputPending: () => {
      try {
        return (
          (navigator as NavigatorScheduling).scheduling?.isInputPending?.() ===
          true
        );
      } catch {
        return false;
      }
    },
    hidden: () =>
      typeof document !== "undefined" && document.visibilityState === "hidden",
    setTimer: (run, ms) => {
      const handle = setTimeout(run, ms);
      return () => clearTimeout(handle);
    },
    listen: (onActivity, onVisible) => {
      if (typeof window === "undefined") return () => undefined;
      const activity = ["keydown", "pointerdown", "input"] as const;
      const options = { capture: true, passive: true };
      activity.forEach((type) =>
        window.addEventListener(type, onActivity, options),
      );
      const visible = () => {
        if (document.visibilityState !== "hidden") onVisible();
      };
      document.addEventListener("visibilitychange", visible);
      return () => {
        activity.forEach((type) =>
          window.removeEventListener(type, onActivity, options),
        );
        document.removeEventListener("visibilitychange", visible);
      };
    },
  };
};

export const createScheduler = ({
  work,
  writesInFlight,
  urgent = () => false,
  host = browserHost(),
  sliceMs = SLICE_MS,
  quietMs = QUIET_MS,
}: SchedulerOptions): Scheduler => {
  let running = false;
  let disposed = false;
  let quietUntil = 0;
  let clearTimer: (() => void) | null = null;

  /** Milliseconds to wait, Infinity to wait for `wake`, or null to run. */
  const blockedFor = (): number | null => {
    if (host.hidden() || writesInFlight() > 0) return Infinity;
    const quiet = quietUntil - host.now();
    return quiet > 0 && !urgent() ? quiet : null;
  };

  const run = async () => {
    if (running || disposed) return;
    running = true;
    try {
      for (;;) {
        const wait = blockedFor();
        if (wait !== null) {
          if (wait !== Infinity) {
            clearTimer?.();
            clearTimer = host.setTimer(() => {
              clearTimer = null;
              wake();
            }, wait);
          }
          return;
        }
        const start = host.now();
        let more: boolean;
        do {
          more = work();
        } while (
          more &&
          host.now() - start < sliceMs &&
          !host.inputPending() &&
          blockedFor() === null
        );
        if (!more) return;
        await host.yieldToMain();
        if (disposed) return;
      }
    } finally {
      running = false;
    }
  };

  /* A committed save's row is one short derive. It runs once the store call
     has returned but before the app's own continuation re-renders, which at
     5,000 notes takes longer than P4's whole budget. Later slices yield. */
  const post = () =>
    urgent() && host.yieldUrgent ? host.yieldUrgent() : host.yieldToMain();

  let posted = false;
  /* Never runs work inside the caller's stack (a store callback, a key
     handler): the first slice starts after the next yield, or for a
     committed save once that stack has unwound. */
  const wake = () => {
    if (posted || running || disposed) return;
    posted = true;
    void post().then(() => {
      posted = false;
      void run();
    });
  };

  const stopListening = host.listen(() => {
    quietUntil = host.now() + quietMs;
  }, wake);

  return {
    wake,
    dispose() {
      disposed = true;
      clearTimer?.();
      stopListening();
    },
  };
};
