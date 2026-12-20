import type { ApiKey } from "@voquill/types";
import { beforeEach, describe, expect, it, vi } from "vitest";

const tauriFetch = vi.hoisted(() => vi.fn());
const openrouterTestIntegration = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/plugin-http", () => ({ fetch: tauriFetch }));
vi.mock("@voquill/voice-ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@voquill/voice-ai")>();
  return {
    ...actual,
    openrouterTestIntegration,
  };
});

import { getProviderFormConfig } from "./api-key-provider-config";

const apiKey = {
  id: "key-id",
  name: "OpenRouter",
  provider: "openrouter",
  createdAt: "2026-01-01T00:00:00.000Z",
  keyFull: "or-key",
} satisfies ApiKey;

describe("getProviderFormConfig", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("tests OpenRouter keys through tauri fetch", async () => {
    openrouterTestIntegration.mockResolvedValue(true);
    const config = getProviderFormConfig("openrouter", "post-processing");

    await expect(
      config.testIntegration(apiKey, "post-processing"),
    ).resolves.toBe(true);

    expect(openrouterTestIntegration).toHaveBeenCalledWith({
      apiKey: "or-key",
      customFetch: tauriFetch,
    });
  });
});
