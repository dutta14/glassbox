import { registerHooks } from "node:module";

/**
 * The app's engine uses extensionless relative imports (`./tfidf`), which
 * Vite resolves and Node's ESM loader does not. This hook retries such a
 * specifier with `.ts`, so the harness runs the engine's own files, unchanged,
 * under Node type stripping. It touches nothing but relative specifiers that
 * fail to resolve as written.
 */
registerHooks({
  resolve: (specifier, context, nextResolve) => {
    const relative = specifier.startsWith("./") || specifier.startsWith("../");
    if (!relative || /\.[cm]?[jt]sx?$/.test(specifier)) {
      return nextResolve(specifier, context);
    }
    try {
      return nextResolve(specifier, context);
    } catch {
      return nextResolve(`${specifier}.ts`, context);
    }
  },
});
