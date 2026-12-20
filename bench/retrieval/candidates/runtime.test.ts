import { describe, expect, it } from "vitest";
import { planRuntimeInstall, RUNTIME_PINS } from "./runtime.ts";

const pinned = { ...RUNTIME_PINS };

describe("planRuntimeInstall", () => {
  it("installs nothing when every pin is present", () => {
    expect(planRuntimeInstall(pinned)).toBeNull();
  });

  it("declares every pin as a dependency when only one is missing, so npm keeps the other", () => {
    const plan = planRuntimeInstall({ ...pinned, "onnxruntime-web": null });
    expect(plan).not.toBeNull();
    expect(JSON.parse(plan?.packageJson ?? "{}").dependencies).toEqual(
      RUNTIME_PINS,
    );
    expect(plan?.args).toEqual([
      "install",
      "--no-package-lock",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
    ]);
  });

  it("reinstalls when an installed version differs from its pin", () => {
    expect(
      planRuntimeInstall({ ...pinned, "@huggingface/tokenizers": "0.1.0" }),
    ).not.toBeNull();
  });
});
