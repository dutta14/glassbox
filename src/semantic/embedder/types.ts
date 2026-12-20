/** A function from text to a unit vector (AI 05 D3, D4). */
export interface Embedder {
  /** Model, revision and config. A change invalidates every stored vector. */
  id: string;
  dimensions: number;
  /** One unit vector per text, in order. Empty text gives the zero vector. */
  embed: (texts: readonly string[]) => Promise<Float32Array[]>;
}

/** Cosine of two unit vectors. 0 when either is the zero vector. */
export const cosine = (a: Float32Array, b: Float32Array): number => {
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += a[i] * b[i];
  return dot;
};
