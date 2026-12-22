import type { ApiKey } from "@voquill/types";
import { API_KEY_PROVIDERS } from "@voquill/types";
import { createIntl, type MessageDescriptor } from "react-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMessageId } from "../../../scripts/formatjs-id.mjs";
import enMessages from "../../i18n/locales/en.json";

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

  it("defines every placeholder as a translatable message with an id", () => {
    const configs = API_KEY_PROVIDERS.flatMap((provider) =>
      (["transcription", "post-processing"] as const).map((context) =>
        getProviderFormConfig(provider, context),
      ),
    );
    const placeholders = configs
      .flatMap((config) => config.fields)
      .map((field) => field.placeholder)
      .filter(
        (placeholder): placeholder is MessageDescriptor =>
          typeof placeholder === "object",
      );
    const expectedMessages = [
      "Paste your API key",
      "Leave empty if not required",
      "Paste your Azure OpenAI API key",
      "e.g., eastus, westus, northeurope",
      "Paste your Azure subscription key",
    ];
    const expectedIds = new Set(expectedMessages.map(createMessageId));
    const ids = new Set(placeholders.map((placeholder) => placeholder.id));

    expect(ids).toEqual(expectedIds);

    const intl = createIntl({ locale: "en", messages: enMessages });
    for (const placeholder of placeholders) {
      const id = placeholder.id;
      if (!id) {
        throw new Error("placeholder message is missing an id");
      }
      expect((enMessages as Record<string, string>)[id]).toBe(
        placeholder.defaultMessage,
      );
      expect(intl.formatMessage(placeholder)).toBe(placeholder.defaultMessage);
    }
  });
});
