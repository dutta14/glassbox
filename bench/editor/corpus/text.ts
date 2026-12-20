import type { Prng } from "./prng.ts";

/*
 * Invented vocabulary. Nothing here is read from a file or from anyone's
 * notes: the words are built from syllable tables, plus a few short function
 * words so that word lengths look roughly like prose.
 */
const ONSETS = [
  "b",
  "d",
  "f",
  "g",
  "k",
  "l",
  "m",
  "n",
  "p",
  "r",
  "s",
  "t",
  "v",
  "z",
  "sh",
  "ch",
];
const VOWELS = ["a", "e", "i", "o", "u", "ai", "ou", "ea"];
const CODAS = ["", "n", "r", "l", "m", "s", "t", "x"];

const syllable = (k: number): string =>
  `${ONSETS[k % ONSETS.length]}${VOWELS[Math.floor(k / ONSETS.length) % VOWELS.length]}`;

const FUNCTION_WORDS = [
  "the",
  "of",
  "and",
  "to",
  "in",
  "is",
  "it",
  "for",
  "on",
  "with",
  "as",
  "at",
  "by",
  "or",
];

const buildVocabulary = (): string[] => {
  const seen = new Set<string>();
  for (let i = 0; seen.size < 384 && i < 4096; i++) {
    const round = Math.floor(i / 128);
    seen.add(
      `${syllable(i % 128)}${syllable((i * 37 + 11 + round * 53) % 128)}${CODAS[(i + round) % CODAS.length]}`,
    );
  }
  return [...seen];
};

export const VOCABULARY: readonly string[] = buildVocabulary();

export const word = (rng: Prng): string =>
  rng.chance(0.28) ? rng.pick(FUNCTION_WORDS) : rng.pick(VOCABULARY);

export const capitalise = (value: string): string =>
  value.charAt(0).toUpperCase() + value.slice(1);

/** `count` words joined by spaces, no punctuation. */
export const words = (rng: Prng, count: number): string[] =>
  Array.from({ length: count }, () => word(rng));

/** A sentence of lo..hi words, capitalised, ending in a full stop. */
export const sentence = (rng: Prng, lo = 6, hi = 16): string =>
  `${capitalise(words(rng, rng.range(lo, hi)).join(" "))}.`;

export const paragraph = (rng: Prng, sentences: number): string =>
  Array.from({ length: sentences }, () => sentence(rng)).join(" ");

/** A title of 2..4 content words, capitalised. */
export const title = (rng: Prng): string =>
  Array.from({ length: rng.range(2, 4) }, () =>
    capitalise(rng.pick(VOCABULARY)),
  ).join(" ");

/** Whitespace-separated tokens, the unit every word target here is counted in. */
export const countWords = (text: string): number => {
  const trimmed = text.trim();
  return trimmed === "" ? 0 : trimmed.split(/\s+/).length;
};
