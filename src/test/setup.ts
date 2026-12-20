import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

/* AI 05: unit tests use the fake embedder only and never download a model. */
const MODEL_ASSET = /\/semantic\/|huggingface\.co/;
const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = (input, init) => {
  const url =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  return MODEL_ASSET.test(url)
    ? Promise.reject(new Error("Tests must not download model assets"))
    : realFetch(input, init);
};

afterEach(() => {
  cleanup();
  localStorage.clear();
});
