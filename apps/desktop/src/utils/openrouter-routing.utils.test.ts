import type { OpenRouterProviderRouting } from "@voquill/types";
import { describe, expect, it } from "vitest";
import {
  moveOpenRouterProvider,
  normalizeOpenRouterProviderRouting,
  removeOpenRouterProvider,
} from "./openrouter-routing.utils";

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

describe("moveOpenRouterProvider", () => {
  const routing: OpenRouterProviderRouting = {
    order: ["openai", "anthropic", "google"],
  };

  it("moves providers by slug in either direction", () => {
    expect(moveOpenRouterProvider(routing, "google", "up").order).toEqual([
      "openai",
      "google",
      "anthropic",
    ]);
    expect(moveOpenRouterProvider(routing, "openai", "down").order).toEqual([
      "anthropic",
      "openai",
      "google",
    ]);
  });

  it("keeps the routing unchanged for missing providers or out-of-range moves", () => {
    expect(moveOpenRouterProvider(routing, "missing", "up")).toBe(routing);
    expect(moveOpenRouterProvider(routing, "openai", "up")).toBe(routing);
    expect(moveOpenRouterProvider(routing, "google", "down")).toBe(routing);
  });
});

describe("removeOpenRouterProvider", () => {
  it("removes providers by slug", () => {
    expect(
      removeOpenRouterProvider(
        { order: ["openai", "anthropic", "google"] },
        "anthropic",
      ).order,
    ).toEqual(["openai", "google"]);
  });

  it("clears the order when the last provider is removed", () => {
    expect(removeOpenRouterProvider({ order: ["openai"] }, "openai")).toEqual({
      order: undefined,
    });
  });

  it("keeps the routing unchanged for missing providers", () => {
    const routing: OpenRouterProviderRouting = {
      order: ["openai"],
    };
    expect(removeOpenRouterProvider(routing, "missing")).toBe(routing);
  });
});
