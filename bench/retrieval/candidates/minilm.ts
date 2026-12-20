import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Embedder } from "../../../src/semantic/embedder/types.ts";

/**
 * The real embedder for the local-only run (AI 05 D3): all-MiniLM-L6-v2 int8
 * on onnxruntime-web's WASM backend, one thread, no proxy, with the WASM
 * bytes passed in so ORT never fetches. Lower-case WordPiece truncated to
 * 256 pieces, attention-masked mean pooling, L2 normalised.
 *
 * It lives in the bench, not src/semantic, because neither runtime is a
 * dependency: `scripts/eval-semantic-local.mjs` installs both into .cache/
 * outside the lockfile, and this module loads them from there at run time.
 * Everything it reads from them is shape-checked, never assumed.
 */
export const MINILM_EMBEDDER_ID = "minilm-l6-v2-int8@751bff3/wp256-mean-l2/v1";
export const MINILM_DIMENSIONS = 384;
const MAX_PIECES = 256;
const SEP = 102;

export interface MinilmPaths {
  /** .cache/semantic/models/all-MiniLM-L6-v2/751bff3 */
  modelDir: string;
  /** .cache/semantic-runtime */
  runtimeDir: string;
}

interface OrtTensor {
  data: unknown;
  dims: readonly number[];
}
interface OrtSession {
  run: (feeds: Record<string, OrtTensor>) => Promise<Record<string, unknown>>;
}
interface OrtModule {
  env: { wasm: Record<string, unknown> };
  Tensor: new (type: "int64", data: BigInt64Array, dims: number[]) => OrtTensor;
  InferenceSession: {
    create: (
      model: Uint8Array,
      options: { executionProviders: string[] },
    ) => Promise<OrtSession>;
  };
}
interface Encoding {
  ids: number[];
}
interface TokenizerInstance {
  encode: (text: string) => Encoding;
}
type TokenizerClass = new (json: unknown, config: unknown) => TokenizerInstance;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null;

const isOrtModule = (m: unknown): m is OrtModule =>
  isRecord(m) &&
  isRecord(m.env) &&
  isRecord(m.env.wasm) &&
  typeof m.Tensor === "function" &&
  (typeof m.InferenceSession === "function" || isRecord(m.InferenceSession)) &&
  "create" in m.InferenceSession &&
  typeof m.InferenceSession.create === "function";

const isTokenizerClass = (c: unknown): c is TokenizerClass =>
  typeof c === "function";

const isEncoding = (e: unknown): e is Encoding =>
  isRecord(e) &&
  Array.isArray(e.ids) &&
  e.ids.every((id) => typeof id === "number");

const isTensor = (t: unknown): t is { data: Float32Array; dims: number[] } =>
  isRecord(t) && t.data instanceof Float32Array && Array.isArray(t.dims);

const load = async (paths: MinilmPaths) => {
  const modules = join(paths.runtimeDir, "node_modules");
  const ort: unknown = await import(
    pathToFileURL(join(modules, "onnxruntime-web/dist/ort.node.min.mjs")).href
  );
  const tokenizers: unknown = await import(
    pathToFileURL(join(modules, "@huggingface/tokenizers/dist/tokenizers.mjs"))
      .href
  );
  if (!isOrtModule(ort))
    throw new Error("onnxruntime-web did not load as expected");
  if (!isRecord(tokenizers) || !isTokenizerClass(tokenizers.Tokenizer))
    throw new Error("@huggingface/tokenizers did not load as expected");

  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmBinary = await readFile(
    join(modules, "onnxruntime-web/dist/ort-wasm-simd-threaded.wasm"),
  );
  const session = await ort.InferenceSession.create(
    await readFile(join(paths.modelDir, "onnx/model_quantized.onnx")),
    { executionProviders: ["wasm"] },
  );
  const tokenizer = new tokenizers.Tokenizer(
    JSON.parse(await readFile(join(paths.modelDir, "tokenizer.json"), "utf8")),
    JSON.parse(
      await readFile(join(paths.modelDir, "tokenizer_config.json"), "utf8"),
    ),
  );
  return { ort, session, tokenizer };
};

/** First 255 pieces and [SEP], so a long passage keeps its opening. */
export const truncatePieces = (ids: readonly number[]): number[] =>
  ids.length <= MAX_PIECES ? [...ids] : [...ids.slice(0, MAX_PIECES - 1), SEP];

/** Attention-masked mean over the token axis, then L2 normalised. */
export const meanPoolNormalise = (
  hidden: Float32Array,
  tokens: number,
  dimensions: number,
): Float32Array => {
  const out = new Float32Array(dimensions);
  if (tokens === 0) return out;
  for (let t = 0; t < tokens; t += 1)
    for (let d = 0; d < dimensions; d += 1)
      out[d] += hidden[t * dimensions + d];
  let norm = 0;
  for (let d = 0; d < dimensions; d += 1) {
    out[d] /= tokens;
    norm += out[d] * out[d];
  }
  if (norm === 0) return out;
  const scale = 1 / Math.sqrt(norm);
  for (let d = 0; d < dimensions; d += 1) out[d] *= scale;
  return out;
};

/**
 * One text at a time, so no padding enters the mean and every vector is
 * independent of what else was embedded with it.
 */
export const createMinilmEmbedder = async (
  paths: MinilmPaths,
): Promise<Embedder> => {
  const { ort, session, tokenizer } = await load(paths);
  const embedOne = async (text: string): Promise<Float32Array> => {
    const encoding: unknown = tokenizer.encode(text);
    if (!isEncoding(encoding))
      throw new Error("Tokenizer returned an unexpected encoding");
    const ids = truncatePieces(encoding.ids);
    const dims = [1, ids.length];
    const output = await session.run({
      input_ids: new ort.Tensor(
        "int64",
        BigInt64Array.from(ids, (id) => BigInt(id)),
        dims,
      ),
      attention_mask: new ort.Tensor(
        "int64",
        new BigInt64Array(ids.length).fill(1n),
        dims,
      ),
      token_type_ids: new ort.Tensor(
        "int64",
        new BigInt64Array(ids.length),
        dims,
      ),
    });
    const hidden = output.last_hidden_state;
    if (!isTensor(hidden) || hidden.dims[2] !== MINILM_DIMENSIONS)
      throw new Error("Model returned an unexpected last_hidden_state");
    return meanPoolNormalise(hidden.data, ids.length, MINILM_DIMENSIONS);
  };
  return {
    id: MINILM_EMBEDDER_ID,
    dimensions: MINILM_DIMENSIONS,
    embed: async (texts) => {
      const vectors: Float32Array[] = [];
      for (const text of texts) vectors.push(await embedOne(text));
      return vectors;
    },
  };
};
