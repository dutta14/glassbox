/**
 * The pinned local runtime for the real-model run (AI 05, D5), installed by
 * scripts/eval-semantic-local.mjs into .cache/semantic-runtime/, outside the
 * repository's package.json and lockfile.
 */
export const RUNTIME_PINS: Readonly<Record<string, string>> = {
  "onnxruntime-web": "1.31.1",
  "@huggingface/tokenizers": "0.2.0",
};

export interface RuntimeInstall {
  /** Written as the cache directory's package.json before installing. */
  packageJson: string;
  /** Arguments to `npm`, run in the cache directory. */
  args: string[];
}

/**
 * What to install, given the version found for each pin (null when absent),
 * or null when every pin is already installed. Every pin is declared as a
 * dependency and installed together: installing only the missing ones lets
 * npm prune the others as extraneous, so the runs would alternate forever.
 */
export const planRuntimeInstall = (
  installed: Readonly<Record<string, string | null>>,
  pins: Readonly<Record<string, string>> = RUNTIME_PINS,
): RuntimeInstall | null => {
  const current = Object.entries(pins).every(
    ([name, version]) => installed[name] === version,
  );
  if (current) return null;
  const packageJson = {
    name: "glassbox-semantic-runtime",
    private: true,
    dependencies: { ...pins },
  };
  return {
    packageJson: `${JSON.stringify(packageJson, null, 2)}\n`,
    args: [
      "install",
      "--no-package-lock",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
    ],
  };
};
