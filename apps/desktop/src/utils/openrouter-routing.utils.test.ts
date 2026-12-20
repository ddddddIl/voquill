import type { OpenRouterProviderRouting } from "@voquill/types";
import { describe, expect, it } from "vitest";
import { normalizeOpenRouterProviderRouting } from "./openrouter-routing.utils";

describe("normalizeOpenRouterProviderRouting", () => {
  it("applies defaults for empty input", () => {
    expect(normalizeOpenRouterProviderRouting()).toEqual({
      allow_fallbacks: true,
      data_collection: "deny",
      zdr: false,
    });
    expect(normalizeOpenRouterProviderRouting(null)).toEqual({
      allow_fallbacks: true,
      data_collection: "deny",
      zdr: false,
    });
    expect(normalizeOpenRouterProviderRouting({ order: ["openai"] })).toEqual({
      order: ["openai"],
      allow_fallbacks: true,
      data_collection: "deny",
      zdr: false,
    });
  });

  it("preserves explicit values", () => {
    const routing: OpenRouterProviderRouting = {
      order: ["anthropic", "openai"],
      only: ["anthropic"],
      ignore: ["deepinfra"],
      allow_fallbacks: false,
      data_collection: "allow",
      zdr: true,
    };

    expect(normalizeOpenRouterProviderRouting(routing)).toEqual(routing);
  });

  it("falls back to deny for invalid data_collection values", () => {
    expect(
      normalizeOpenRouterProviderRouting({
        data_collection:
          "invalid" as OpenRouterProviderRouting["data_collection"],
      }),
    ).toEqual({
      allow_fallbacks: true,
      data_collection: "deny",
      zdr: false,
    });
  });
});
