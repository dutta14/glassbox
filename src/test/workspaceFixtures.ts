/**
 * Synthetic data for the workspace tests. Everything here is invented.
 */
import { noteFilename, serialiseNote } from "../storage/markdown";
import { BOOKS_KEY } from "../storage/bookStore";
import { CONVERSATIONS_KEY } from "../storage/conversationStore";
import { NOTES_KEY } from "../storage/notes";
import type { Book, ChatMessage, Conversation, Note } from "../types";
import type { MemoryFs } from "./memoryFs";

export const note = (
  id: string,
  title: string,
  body = `${title} body.`,
  extra: Partial<Note> & Record<string, unknown> = {},
): Note & Record<string, unknown> => ({
  id,
  title,
  body,
  tags: [],
  createdAt: "2026-02-01T09:00:00.000Z",
  updatedAt: "2026-02-02T09:00:00.000Z",
  ...extra,
});

export const book = (
  id: string,
  title: string,
  chapterIds: string[],
  extra: Partial<Book> & Record<string, unknown> = {},
): Book & Record<string, unknown> => ({
  id,
  title,
  chapterIds,
  createdAt: "2026-02-01T09:00:00.000Z",
  updatedAt: "2026-02-03T09:00:00.000Z",
  ...extra,
});

const message = (noteIds: string[]): ChatMessage => ({
  id: `m-${noteIds.join("-") || "none"}`,
  role: "assistant",
  text: "Here is what the notes say.",
  createdAt: "2026-02-04T09:00:00.000Z",
  answer: {
    text: "Here is what the notes say.",
    sources: noteIds.map((noteId, position) => ({
      noteId,
      noteTitle: `Title of ${noteId}`,
      position,
      text: "A passage.",
      score: 0.5,
      matchedTerms: ["passage"],
      coverage: 1,
    })),
    trace: {
      intent: "search",
      confidence: 0.5,
      queryTerms: ["passage"],
      candidatesConsidered: noteIds.length,
      results: [],
      reason: "matched",
    },
  },
});

export const conversation = (
  id: string,
  title: string,
  noteIds: string[] = [],
  extra: Partial<Conversation> = {},
): Conversation => ({
  id,
  title,
  messages: [
    {
      id: `u-${id}`,
      role: "user",
      text: title,
      createdAt: "2026-02-04T08:59:00.000Z",
    },
    message(noteIds),
  ],
  createdAt: "2026-02-04T08:59:00.000Z",
  updatedAt: "2026-02-04T09:00:00.000Z",
  ...extra,
});

/** Puts a note in the folder under the name the app would give it. */
export const seedFolderNote = (fs: MemoryFs, n: Note): string => {
  const path = `notes/${noteFilename(n)}`;
  fs.seed(path, serialiseNote(n));
  return path;
};

export const seedFolderBook = (fs: MemoryFs, b: Book): string => {
  const path = `books/${b.id}.json`;
  fs.seed(path, JSON.stringify(b, null, 2));
  return path;
};

export const seedFolderChat = (fs: MemoryFs, c: Conversation): string => {
  const path = `chats/${c.id}.json`;
  fs.seed(path, JSON.stringify(c, null, 2));
  return path;
};

export const setBrowserNotes = (records: unknown[]): void => {
  localStorage.setItem(NOTES_KEY, JSON.stringify(records));
};
export const setBrowserBooks = (records: unknown[]): void => {
  localStorage.setItem(BOOKS_KEY, JSON.stringify(records));
};
export const setBrowserConversations = (records: unknown[]): void => {
  localStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(records));
};

/** A Storage whose every write throws, to prove a read-only path never writes. */
export const writeForbiddenStorage = (
  seed: Record<string, string> = {},
): { storage: Storage; calls: string[] } => {
  const data = new Map(Object.entries(seed));
  const calls: string[] = [];
  const forbid = (name: string) => () => {
    calls.push(name);
    throw new Error(`${name} must not be called`);
  };
  const storage = {
    get length() {
      return data.size;
    },
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    setItem: forbid("setItem"),
    removeItem: forbid("removeItem"),
    clear: forbid("clear"),
  } satisfies Storage;
  return { storage, calls };
};
