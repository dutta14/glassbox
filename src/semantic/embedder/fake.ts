// Contract: specs/roadmap-architecture/ai-05-semantic-retrieval.md (D4)
import { stem, tokenize } from "../../engine/tokenize";
import type { Embedder } from "./types";

/**
 * Words the fake embedder treats as one concept, so a fixture paraphrase that
 * shares no words with its passage still lands near it. Fixtures only: this
 * is a test double, not a model, and its numbers are never decision evidence.
 */
const CONCEPT_GROUPS: Record<string, readonly string[]> = {
  delegate: ["delegate", "hand", "colleague", "teammate", "assign"],
  worry: ["worry", "anxious", "nervous", "uneasy", "dread"],
  tired: ["tired", "exhausted", "weary", "drained", "fatigue"],
  happy: ["happy", "glad", "joy", "delighted", "cheerful"],
  sad: ["sad", "unhappy", "gloomy", "miserable", "down"],
  meeting: ["meeting", "standup", "sync", "call"],
  sleep: ["sleep", "rest", "nap", "insomnia"],
  money: ["money", "budget", "spend", "cost", "expense"],
  exercise: ["exercise", "run", "workout", "gym", "walk"],
  food: ["food", "meal", "dinner", "lunch", "breakfast"],
  learn: ["learn", "study", "course", "practice"],
  family: ["family", "parent", "mother", "father", "sibling"],
  friend: ["friend", "pal", "companion"],
  travel: ["travel", "trip", "journey", "flight", "holiday"],
  work: ["job", "office", "career", "workplace"],
  idea: ["idea", "thought", "insight", "notion"],
  fear: ["fear", "afraid", "scared", "frightened"],
  anger: ["angry", "furious", "annoyed", "irritated"],
  decide: ["decide", "choose", "decision", "choice"],
  finish: ["finish", "complete", "done", "ship"],
};

export const FAKE_CONCEPTS: ReadonlyMap<string, string> = new Map(
  Object.entries(CONCEPT_GROUPS).flatMap(([concept, words]) =>
    words.map((word) => [stem(word), `C:${concept}`] as const),
  ),
);

export const FAKE_EMBEDDER_ID = "fake-hash-v1";
/** The fake embedder's own predeclared floor. Tests only. */
export const FAKE_TAU = 0.35;
const DIMENSIONS = 64;

const fnv1a = (text: string): number => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
};

/** Pure and synchronous: tokenize, fold concepts, feature-hash, normalise. */
export const embedFake = (text: string): Float32Array => {
  const vector = new Float32Array(DIMENSIONS);
  for (const token of tokenize(text)) {
    const hash = fnv1a(FAKE_CONCEPTS.get(token) ?? token);
    vector[hash % DIMENSIONS] += hash & DIMENSIONS ? -1 : 1;
  }
  let norm = 0;
  for (const value of vector) norm += value * value;
  if (norm === 0) return vector;
  const scale = 1 / Math.sqrt(norm);
  for (let i = 0; i < DIMENSIONS; i += 1) vector[i] *= scale;
  return vector;
};

export const fakeEmbedder: Embedder = {
  id: FAKE_EMBEDDER_ID,
  dimensions: DIMENSIONS,
  embed: (texts) => Promise.resolve(texts.map(embedFake)),
};
