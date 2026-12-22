import { describe, expect, it } from "vitest";
import {
  assertOpenRouterHttpsUrl,
  buildOpenAICompatibleUrl,
  isOpenRouterBaseUrl,
  normalizeOpenAICompatibleBaseUrl,
} from "./openai-compatible.utils";

describe("isOpenRouterBaseUrl", () => {
  it("recognizes openrouter.ai and its subdomains", () => {
    expect(isOpenRouterBaseUrl("https://openrouter.ai")).toBe(true);
    expect(isOpenRouterBaseUrl("https://openrouter.ai/")).toBe(true);
    expect(isOpenRouterBaseUrl("https://openrouter.ai/api/v1")).toBe(true);
    expect(isOpenRouterBaseUrl("https://api.openrouter.ai/v1")).toBe(true);
    expect(isOpenRouterBaseUrl("  https://OPENROUTER.AI/  ")).toBe(true);
    expect(isOpenRouterBaseUrl("https://openrouter.ai:8443")).toBe(true);
    expect(isOpenRouterBaseUrl("https://openrouter.ai.")).toBe(true);
  });

  it("rejects plaintext http and non-https protocols", () => {
    expect(isOpenRouterBaseUrl("http://openrouter.ai")).toBe(false);
    expect(isOpenRouterBaseUrl("http://api.openrouter.ai./v1")).toBe(false);
    expect(isOpenRouterBaseUrl("http://openrouter.ai/api/v1")).toBe(false);
    expect(isOpenRouterBaseUrl("ftp://openrouter.ai")).toBe(false);
    expect(isOpenRouterBaseUrl("file://openrouter.ai")).toBe(false);
    expect(isOpenRouterBaseUrl("ws://openrouter.ai")).toBe(false);
    expect(isOpenRouterBaseUrl("wss://openrouter.ai")).toBe(false);
  });

  it("rejects lookalike hosts, path matches, and empty values", () => {
    expect(isOpenRouterBaseUrl("https://evil-openrouter.ai")).toBe(false);
    expect(isOpenRouterBaseUrl("https://notopenrouter.ai")).toBe(false);
    expect(isOpenRouterBaseUrl("https://example.com/openrouter.ai")).toBe(
      false,
    );
    expect(isOpenRouterBaseUrl("http://127.0.0.1:8080")).toBe(false);
    expect(isOpenRouterBaseUrl("not a url")).toBe(false);
    expect(isOpenRouterBaseUrl("")).toBe(false);
    expect(isOpenRouterBaseUrl(null)).toBe(false);
    expect(isOpenRouterBaseUrl(undefined)).toBe(false);
  });
});

describe("assertOpenRouterHttpsUrl", () => {
  it("accepts https OpenRouter and non-OpenRouter urls", () => {
    expect(() =>
      assertOpenRouterHttpsUrl("https://openrouter.ai"),
    ).not.toThrow();
    expect(() =>
      assertOpenRouterHttpsUrl("https://api.openrouter.ai/api/v1"),
    ).not.toThrow();
    expect(() =>
      assertOpenRouterHttpsUrl("http://127.0.0.1:8080"),
    ).not.toThrow();
    expect(() =>
      assertOpenRouterHttpsUrl("https://evil-openrouter.ai"),
    ).not.toThrow();
  });

  it("rejects non-https OpenRouter urls", () => {
    for (const url of [
      "http://openrouter.ai",
      "http://api.openrouter.ai/v1",
      "http://openrouter.ai/api/v1",
      "HTTP://OPENROUTER.AI",
      "ftp://openrouter.ai",
      "ws://openrouter.ai",
    ]) {
      expect(() => assertOpenRouterHttpsUrl(url)).toThrow(/HTTPS/);
    }
  });

  it("ignores empty and invalid urls", () => {
    expect(() => assertOpenRouterHttpsUrl("")).not.toThrow();
    expect(() => assertOpenRouterHttpsUrl("not a url")).not.toThrow();
    expect(() => assertOpenRouterHttpsUrl(null)).not.toThrow();
  });
});

describe("normalizeOpenAICompatibleBaseUrl", () => {
  it("trims and drops trailing slashes", () => {
    expect(
      normalizeOpenAICompatibleBaseUrl("  http://localhost:8000///  "),
    ).toBe("http://localhost:8000");
  });

  it("falls back to the default url", () => {
    expect(normalizeOpenAICompatibleBaseUrl("")).toBe("http://127.0.0.1:8080");
    expect(normalizeOpenAICompatibleBaseUrl(null)).toBe(
      "http://127.0.0.1:8080",
    );
  });
});

describe("buildOpenAICompatibleUrl", () => {
  it("completes the OpenRouter base path", () => {
    expect(buildOpenAICompatibleUrl("https://openrouter.ai/")).toBe(
      "https://openrouter.ai/api/v1",
    );
    expect(buildOpenAICompatibleUrl("https://openrouter.ai")).toBe(
      "https://openrouter.ai/api/v1",
    );
    expect(buildOpenAICompatibleUrl("https://openrouter.ai/", true)).toBe(
      "https://openrouter.ai/api/v1",
    );
  });

  it("does not duplicate the OpenRouter /api or /v1 path", () => {
    expect(buildOpenAICompatibleUrl("https://openrouter.ai/api")).toBe(
      "https://openrouter.ai/api/v1",
    );
    expect(buildOpenAICompatibleUrl("https://openrouter.ai/api/")).toBe(
      "https://openrouter.ai/api/v1",
    );
    expect(buildOpenAICompatibleUrl("https://openrouter.ai/v1")).toBe(
      "https://openrouter.ai/api/v1",
    );
    expect(buildOpenAICompatibleUrl("https://openrouter.ai/api/v1")).toBe(
      "https://openrouter.ai/api/v1",
    );
    expect(buildOpenAICompatibleUrl("https://openrouter.ai/api/v1/")).toBe(
      "https://openrouter.ai/api/v1",
    );
  });

  it("respects includeV1Path for OpenRouter base paths", () => {
    expect(buildOpenAICompatibleUrl("https://openrouter.ai/api", false)).toBe(
      "https://openrouter.ai/api",
    );
    expect(buildOpenAICompatibleUrl("https://openrouter.ai/", false)).toBe(
      "https://openrouter.ai/api",
    );
    expect(buildOpenAICompatibleUrl("https://openrouter.ai/v1", false)).toBe(
      "https://openrouter.ai/api/v1",
    );
    expect(
      buildOpenAICompatibleUrl("https://openrouter.ai/api/v1", false),
    ).toBe("https://openrouter.ai/api/v1");
  });

  it("keeps explicit ports for OpenRouter urls", () => {
    expect(buildOpenAICompatibleUrl("https://openrouter.ai:8443/")).toBe(
      "https://openrouter.ai:8443/api/v1",
    );
  });

  it("keeps existing behavior for non-OpenRouter urls", () => {
    expect(buildOpenAICompatibleUrl("http://127.0.0.1:8080")).toBe(
      "http://127.0.0.1:8080/v1",
    );
    expect(buildOpenAICompatibleUrl("http://127.0.0.1:8080/v1")).toBe(
      "http://127.0.0.1:8080/v1",
    );
    expect(buildOpenAICompatibleUrl("http://127.0.0.1:8080", false)).toBe(
      "http://127.0.0.1:8080",
    );
    expect(buildOpenAICompatibleUrl("https://evil-openrouter.ai/")).toBe(
      "https://evil-openrouter.ai/v1",
    );
  });
});
