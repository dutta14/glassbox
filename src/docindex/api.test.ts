// Contract: specs/roadmap-architecture/editor-03-document-index.md (D8, D15; AC 10)
import { afterEach, describe, expect, it } from "vitest";
import { folderNote } from "../test/indexFixtures";
import * as api from "./api";
import { createIndexFeed } from "./feed";
import type { CommitEvent } from "./types";

const unavailable = async () => ({ kind: "unavailable" }) as const;

const snapshot = (scope: string, seq: number, path: string): CommitEvent => ({
  type: "snapshot",
  scope,
  seq,
  at: 0,
  notes: [folderNote(path, `# ${path}`, `id-${path}`)],
  diagnostics: [],
});

const settled = () =>
  new Promise<void>((resolve) => {
    const started = Date.now();
    const tick = () => {
      if (Array.isArray(api.headingsOf("b.md")) || Date.now() - started > 2000)
        resolve();
      else setTimeout(tick, 5);
    };
    tick();
  });

let stop: (() => void) | null = null;
afterEach(() => {
  stop?.();
  stop = null;
});

describe("document index read API across workspaces", () => {
  it("never answers with the previous workspace's rows", async () => {
    const feed = createIndexFeed();
    feed.activate("scope-a");
    stop = api.startDocumentIndex("scope-a", "ws-a", feed, {
      open: unavailable,
    });
    feed.emit(snapshot("scope-a", 1, "a.md"));
    await new Promise<void>((resolve) => {
      const tick = () =>
        Array.isArray(api.headingsOf("a.md")) ? resolve() : setTimeout(tick, 5);
      tick();
    });

    stop();
    expect(api.headingsOf("a.md")).toEqual({ state: "pending" });
    expect(api.status().state).toBe("idle");

    feed.activate("scope-b");
    stop = api.startDocumentIndex("scope-b", "ws-b", feed, {
      open: unavailable,
    });
    // A late event from the previous workspace arrives after the switch.
    feed.emit(snapshot("scope-a", 2, "a.md"));
    feed.emit(snapshot("scope-b", 3, "b.md"));
    await settled();
    expect(api.headingsOf("b.md")).toEqual([
      expect.objectContaining({ text: "b.md" }),
    ]);
    expect(api.headingsOf("a.md")).toEqual({ state: "pending" });
    expect(api.findByTitleOrAlias("a.md")).toEqual([]);
    expect(api.status().total).toBe(1);
  });
});
