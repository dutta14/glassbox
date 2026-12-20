import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Note } from "../../../src/types.ts";
import { createTfidfRouterAdapter, type RetrievalAdapter } from "../adapter.ts";
import { defaultLoadHeldout, type CliDeps, type GitInfo } from "../cli.ts";
import type { FixtureReader } from "../corpus.ts";
import type { QueryCase } from "../schema.ts";

/**
 * Test support only. An in-memory harness around the real CLI: fixture reads
 * come from the committed files unless overridden, and every write lands in a
 * Map, so tests never touch the repository.
 */

const harnessDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export interface HarnessState {
  /** Fixture paths the reader was asked for, in order. */
  reads: string[];
  /** Repository-relative files written (reports, baselines). */
  written: Map<string, string>;
  /** bench/retrieval-relative fixture writes (the exposure log). */
  fixtureWrites: Map<string, string>;
  stdout: string[];
  stderr: string[];
  /** Calls to the held-out loader. */
  heldoutLoads: number;
  /** Side effects in order, to assert the exposure entry precedes the read. */
  events: string[];
}

export interface MemoryHarness extends HarnessState {
  deps: CliDeps;
}

export interface HarnessOptions {
  overrides?: Record<string, string>;
  adapter?: (revision: string) => RetrievalAdapter;
  githubEvent?: string;
  /** Files already present in the repository map, such as a baseline. */
  existing?: Record<string, string>;
  at?: string;
}

export const FIXED_GIT: GitInfo = {
  commit: "abc1234",
  engineTree: "0000000000000000000000000000000000000000",
  engineClean: true,
  user: "Test Runner",
};

export const readCommitted = (path: string): string =>
  readFileSync(resolve(harnessDir, path), "utf8");

export const memoryHarness = (options: HarnessOptions = {}): MemoryHarness => {
  const overrides = options.overrides ?? {};
  const state: HarnessState = {
    reads: [],
    written: new Map(Object.entries(options.existing ?? {})),
    fixtureWrites: new Map(),
    stdout: [],
    stderr: [],
    heldoutLoads: 0,
    events: [],
  };
  const reader: FixtureReader = {
    read: async (path) => {
      state.reads.push(path);
      return (
        state.fixtureWrites.get(path) ?? overrides[path] ?? readCommitted(path)
      );
    },
    list: async (dir) => {
      const extra = Object.keys(overrides)
        .filter((p) => p.startsWith(`${dir}/`))
        .map((p) => p.slice(dir.length + 1));
      return [...new Set([...readdirSync(resolve(harnessDir, dir)), ...extra])];
    },
  };
  const deps: CliDeps = {
    reader,
    writeFixture: async (path, data) => {
      state.events.push(`write ${path}`);
      state.fixtureWrites.set(path, data);
    },
    loadHeldout: async (r, manifest) => {
      state.heldoutLoads += 1;
      state.events.push("load heldout");
      return defaultLoadHeldout(r, manifest);
    },
    makeAdapter: options.adapter ?? createTfidfRouterAdapter,
    git: () => FIXED_GIT,
    files: {
      exists: (path) => state.written.has(path),
      createNew: async (path, data) => {
        if (state.written.has(path)) throw new Error(`EEXIST ${path}`);
        state.written.set(path, data);
      },
      readText: async (path) => state.written.get(path) ?? null,
      writeText: async (path, data) => {
        state.written.set(path, data);
      },
      list: async (dir) =>
        [...state.written.keys()]
          .filter((p) => p.startsWith(`${dir}/`))
          .map((p) => p.slice(dir.length + 1))
          .sort(),
    },
    clock: () => new Date(options.at ?? "2026-12-19T10:00:00.000Z"),
    env: {
      githubEvent: options.githubEvent,
      osUser: "tester",
      node: "v22.0.0",
      platform: "test",
      arch: "test",
      timezone: "UTC",
    },
    log: (line) => state.stdout.push(line),
    error: (line) => state.stderr.push(line),
  };
  return Object.assign(state, { deps });
};

export const reportsIn = (h: HarnessState, dir: string): string[] =>
  [...h.written.keys()].filter(
    (p) => p.startsWith(`${dir}/`) && p.endsWith(".json"),
  );

export const note = (id: string, title: string, body: string): Note => ({
  id,
  title,
  body,
  tags: [],
  createdAt: "2026-01-01T12:00:00.000Z",
  updatedAt: "2026-01-01T12:00:00.000Z",
});

/**
 * A tiny hand-checkable corpus. "Amber" is a shipping company in one note and
 * a cat in another: the authentic-irrelevant-quote pattern.
 */
export const TINY_NOTES: readonly Note[] = [
  note(
    "n-orchard",
    "Orchard",
    "The apple tree in the orchard gave forty apples this autumn.",
  ),
  note(
    "n-mill",
    "Mill road",
    "The bike chain snapped on the hill road near the mill.\n\nWalked the bike home in the rain.",
  ),
  note(
    "n-amber",
    "Amber Shipping",
    "Amber Shipping lost the contract with the port. Nobody at the office was surprised.",
  ),
  note(
    "n-amber-cat",
    "The cat",
    "Amber the cat caught a mouse in the shed and left it on the doormat.",
  ),
];

export const tinyCase = (
  id: string,
  fields: Partial<QueryCase> & Pick<QueryCase, "text">,
): QueryCase => ({
  id,
  category: "answerable",
  family: `f-${id}`,
  answerability: "answerable",
  relevance: {},
  dateSemantics: null,
  ...fields,
});
