import { describe, expect, it } from "vitest";
import { getOpenRouterKeySignature } from "./openrouter.utils";

describe("getOpenRouterKeySignature", () => {
  it("includes both the key id and the full key value", () => {
    expect(getOpenRouterKeySignature("key-a", "secret-a")).toBe(
      "key-a::secret-a",
    );
    expect(getOpenRouterKeySignature("key-a", "secret-b")).not.toBe(
      getOpenRouterKeySignature("key-a", "secret-a"),
    );
    expect(getOpenRouterKeySignature("key-b", "secret-a")).not.toBe(
      getOpenRouterKeySignature("key-a", "secret-a"),
    );
  });

  it("treats a missing key value as empty", () => {
    expect(getOpenRouterKeySignature("key-a", null)).toBe("key-a::");
    expect(getOpenRouterKeySignature("key-a", undefined)).toBe(
      getOpenRouterKeySignature("key-a", null),
    );
  });
});
