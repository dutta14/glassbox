// Contract: specs/roadmap-architecture/editor-03-document-index.md (D14)
import { describe, expect, it } from "vitest";
import { createScheduler, type SchedulerHost } from "./scheduler";

/** A host whose clock only moves when work or a test moves it. */
const fakeHost = () => {
  let now = 0;
  let hidden = false;
  let inputPending = false;
  let activity: () => void = () => {};
  let visible: () => void = () => {};
  const yields: (() => void)[] = [];
  const timers: { at: number; run: () => void }[] = [];
  const host: SchedulerHost = {
    now: () => now,
    yieldToMain: () => new Promise<void>((resolve) => yields.push(resolve)),
    inputPending: () => inputPending,
    hidden: () => hidden,
    setTimer: (run, ms) => {
      const timer = { at: now + ms, run };
      timers.push(timer);
      return () => {
        timers.splice(timers.indexOf(timer), 1);
      };
    },
    listen: (onActivity, onVisible) => {
      activity = onActivity;
      visible = onVisible;
      return () => {};
    },
  };
  return {
    host,
    advance: (ms: number) => {
      now += ms;
      for (const timer of timers.filter((t) => t.at <= now)) {
        timers.splice(timers.indexOf(timer), 1);
        timer.run();
      }
    },
    /** Lets the slice loop continue after a yield. */
    resume: async () => {
      yields.shift()?.();
      await Promise.resolve();
      await Promise.resolve();
    },
    get yields() {
      return yields.length;
    },
    setHidden: (value: boolean) => {
      hidden = value;
      if (!value) visible();
    },
    setInputPending: (value: boolean) => {
      inputPending = value;
    },
    type: () => activity(),
  };
};

/** Work units that each take `cost` ms on the fake clock. */
const units = (fake: ReturnType<typeof fakeHost>, count: number, cost = 3) => {
  let left = count;
  const done: number[] = [];
  return {
    work: () => {
      if (left === 0) return false;
      fake.advance(cost);
      done.push(count - left);
      left -= 1;
      return left > 0;
    },
    done,
  };
};

describe("createScheduler", () => {
  it("stops a slice once 8 ms have passed, then yields", async () => {
    const fake = fakeHost();
    const job = units(fake, 10);
    const scheduler = createScheduler({
      ...job,
      writesInFlight: () => 0,
      host: fake.host,
    });
    scheduler.wake();
    expect(job.done).toHaveLength(0);
    await fake.resume();
    // 3 ms per unit: the third unit crosses 8 ms.
    expect(job.done).toHaveLength(3);
    expect(fake.yields).toBe(1);
    await fake.resume();
    expect(job.done).toHaveLength(6);
  });

  it("yields early when input is pending", async () => {
    const fake = fakeHost();
    const job = units(fake, 10, 1);
    const scheduler = createScheduler({
      ...job,
      writesInFlight: () => 0,
      host: fake.host,
    });
    fake.setInputPending(true);
    scheduler.wake();
    await fake.resume();
    expect(job.done).toHaveLength(1);
    fake.setInputPending(false);
    await fake.resume();
    expect(job.done).toHaveLength(9);
  });

  it("pauses while a write is in flight and resumes on wake", async () => {
    const fake = fakeHost();
    const job = units(fake, 2);
    let writes = 1;
    const scheduler = createScheduler({
      ...job,
      writesInFlight: () => writes,
      host: fake.host,
    });
    scheduler.wake();
    await fake.resume();
    expect(job.done).toHaveLength(0);
    writes = 0;
    scheduler.wake();
    await fake.resume();
    expect(job.done).toHaveLength(2);
  });

  it("pauses while hidden and resumes when visible", async () => {
    const fake = fakeHost();
    const job = units(fake, 2);
    const scheduler = createScheduler({
      ...job,
      writesInFlight: () => 0,
      host: fake.host,
    });
    fake.setHidden(true);
    scheduler.wake();
    await fake.resume();
    expect(job.done).toHaveLength(0);
    fake.setHidden(false);
    await fake.resume();
    expect(job.done).toHaveLength(2);
  });

  it("waits for a quiet period after typing", async () => {
    const fake = fakeHost();
    const job = units(fake, 2);
    const scheduler = createScheduler({
      ...job,
      writesInFlight: () => 0,
      host: fake.host,
      quietMs: 300,
    });
    fake.type();
    scheduler.wake();
    await fake.resume();
    expect(job.done).toHaveLength(0);
    fake.advance(299);
    await fake.resume();
    expect(job.done).toHaveLength(0);
    fake.advance(1);
    await fake.resume();
    expect(job.done).toHaveLength(2);
  });

  it("lets a committed save skip the quiet period", async () => {
    const fake = fakeHost();
    const job = units(fake, 2);
    const scheduler = createScheduler({
      ...job,
      writesInFlight: () => 0,
      urgent: () => job.done.length === 0,
      host: fake.host,
      quietMs: 300,
    });
    fake.type();
    scheduler.wake();
    await fake.resume();
    expect(job.done).toHaveLength(1);
    fake.advance(300);
    await fake.resume();
    expect(job.done).toHaveLength(2);
  });

  it("runs a committed save's work once the caller's stack unwinds, not inside it", async () => {
    const fake = fakeHost();
    const job = units(fake, 1);
    const urgentPosts: (() => void)[] = [];
    const scheduler = createScheduler({
      ...job,
      writesInFlight: () => 0,
      urgent: () => job.done.length === 0,
      host: {
        ...fake.host,
        yieldUrgent: () =>
          new Promise<void>((resolve) => urgentPosts.push(resolve)),
      },
    });
    scheduler.wake();
    expect(urgentPosts).toHaveLength(1);
    expect(job.done).toHaveLength(0);
    urgentPosts.shift()?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(job.done).toHaveLength(1);
  });

  it("stops at a slice boundary once disposed", async () => {
    const fake = fakeHost();
    const job = units(fake, 10);
    const scheduler = createScheduler({
      ...job,
      writesInFlight: () => 0,
      host: fake.host,
    });
    scheduler.wake();
    await fake.resume();
    expect(job.done).toHaveLength(3);
    scheduler.dispose();
    await fake.resume();
    expect(job.done).toHaveLength(3);
  });
});
