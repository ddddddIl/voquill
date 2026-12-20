import type { ApiKey, OpenRouterConfig } from "@voquill/types";
import { getRec } from "@voquill/utilities";
import {
  OPENROUTER_DEFAULT_TRANSCRIPTION_MODEL,
  OPENROUTER_FAVORITE_MODELS,
} from "@voquill/voice-ai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UpdateApiKeyPayload } from "../repos/api-key.repo";
import { INITIAL_APP_STATE } from "../state/app.state";
import {
  getAppState,
  produceAppState,
  setAppState,
  useAppStore,
} from "../store";
import {
  toggleOpenRouterFavoriteModel,
  updateOpenRouterProviderRouting,
} from "./openrouter.actions";

const fakes = vi.hoisted(() => ({
  apiKeys: new Map<string, ApiKey>(),
  updates: [] as UpdateApiKeyPayload[],
  updateGate: null as Promise<void> | null,
  failNextUpdate: false,
}));

vi.mock("../repos", () => ({
  getApiKeyRepo: () => ({
    updateApiKey: async (payload: UpdateApiKeyPayload) => {
      fakes.updates.push(payload);
      if (fakes.updateGate) {
        await fakes.updateGate;
      }
      if (fakes.failNextUpdate) {
        fakes.failNextUpdate = false;
        throw new Error("update failed");
      }
      const current = fakes.apiKeys.get(payload.id);
      if (!current) {
        throw new Error("API key not found");
      }
      const updated: ApiKey = structuredClone({
        ...current,
        openRouterConfig:
          payload.openRouterConfig !== undefined
            ? payload.openRouterConfig
            : current.openRouterConfig,
      });
      fakes.apiKeys.set(updated.id, updated);
      return updated;
    },
  }),
}));

vi.mock("../repos/openrouter.repo", () => ({
  getOpenRouterRepo: vi.fn(),
}));

vi.mock("./user.actions", () => ({
  updateUserPreferences: vi.fn(),
}));

const apiKeyId = "openrouter-key";

const seedKey = (openRouterConfig?: OpenRouterConfig | null) => {
  const apiKey: ApiKey = {
    id: apiKeyId,
    name: "OpenRouter",
    provider: "openrouter",
    createdAt: "2026-01-01T00:00:00.000Z",
    keySuffix: "1234",
    keyFull: null,
    openRouterConfig,
  };
  fakes.apiKeys.set(apiKeyId, structuredClone(apiKey));
  produceAppState((draft) => {
    draft.apiKeyById[apiKeyId] = apiKey;
  });
};

const currentConfig = (): OpenRouterConfig | null | undefined =>
  getRec(getAppState().apiKeyById, apiKeyId)?.openRouterConfig;

const defaultFavorites = [...OPENROUTER_FAVORITE_MODELS];
const defaultTranscriptionFavorites = [OPENROUTER_DEFAULT_TRANSCRIPTION_MODEL];

beforeEach(() => {
  setAppState(INITIAL_APP_STATE, true);
  fakes.apiKeys.clear();
  fakes.updates = [];
  fakes.updateGate = null;
  fakes.failNextUpdate = false;
});

describe("toggleOpenRouterFavoriteModel", () => {
  it("initializes favorites from defaults and preserves provider routing", async () => {
    const providerRouting = {
      order: ["anthropic"],
      allow_fallbacks: false,
      data_collection: "deny" as const,
      zdr: true,
    };
    seedKey({ providerRouting });

    const seen: (OpenRouterConfig | null)[] = [];
    const unsubscribe = useAppStore.subscribe((state) => {
      seen.push(getRec(state.apiKeyById, apiKeyId)?.openRouterConfig ?? null);
    });

    await toggleOpenRouterFavoriteModel(apiKeyId, "openai/gpt-5");
    unsubscribe();

    const config = currentConfig();
    expect(config?.favoriteModels).toEqual([
      ...defaultFavorites,
      "openai/gpt-5",
    ]);
    expect(config?.providerRouting).toEqual(providerRouting);
    expect(seen.at(-1)?.favoriteModels).toEqual([
      ...defaultFavorites,
      "openai/gpt-5",
    ]);
  });

  it("removes an existing favorite while preserving provider routing", async () => {
    const providerRouting = {
      order: ["openai", "anthropic"],
      data_collection: "deny" as const,
    };
    seedKey({
      providerRouting,
      favoriteModels: ["openai/gpt-5", "anthropic/claude"],
    });

    await toggleOpenRouterFavoriteModel(apiKeyId, "openai/gpt-5");

    const config = currentConfig();
    expect(config?.favoriteModels).toEqual(["anthropic/claude"]);
    expect(config?.providerRouting).toEqual(providerRouting);
  });

  it("serializes rapid toggles for the same key without losing updates", async () => {
    seedKey();
    let release!: () => void;
    fakes.updateGate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const first = toggleOpenRouterFavoriteModel(apiKeyId, "openai/gpt-5");
    const second = toggleOpenRouterFavoriteModel(apiKeyId, "anthropic/claude");
    await Promise.resolve();
    release();
    await Promise.all([first, second]);

    expect(currentConfig()?.favoriteModels).toEqual([
      ...defaultFavorites,
      "openai/gpt-5",
      "anthropic/claude",
    ]);
  });

  it("does nothing when the API key does not exist", async () => {
    await toggleOpenRouterFavoriteModel("missing-key", "openai/gpt-5");

    expect(fakes.updates).toEqual([]);
    expect(currentConfig()).toBeUndefined();
  });

  it("preserves routing and favorite changes made concurrently", async () => {
    seedKey();
    let release!: () => void;
    fakes.updateGate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const routing = {
      order: ["anthropic"],
      allow_fallbacks: false,
      data_collection: "deny" as const,
      zdr: true,
    };
    const routingUpdate = updateOpenRouterProviderRouting(apiKeyId, routing);
    const favoriteUpdate = toggleOpenRouterFavoriteModel(
      apiKeyId,
      "openai/gpt-5",
    );
    await Promise.resolve();
    release();
    await Promise.all([routingUpdate, favoriteUpdate]);

    const config = currentConfig();
    expect(config?.providerRouting).toEqual(routing);
    expect(config?.favoriteModels).toEqual([
      ...defaultFavorites,
      "openai/gpt-5",
    ]);
  });

  it("runs the next queued update after a previous update fails", async () => {
    seedKey();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    fakes.failNextUpdate = true;

    const first = toggleOpenRouterFavoriteModel(apiKeyId, "openai/gpt-5");
    const second = toggleOpenRouterFavoriteModel(apiKeyId, "anthropic/claude");

    await expect(first).rejects.toThrow("update failed");
    await second;
    errorSpy.mockRestore();

    expect(currentConfig()?.favoriteModels).toEqual([
      ...defaultFavorites,
      "anthropic/claude",
    ]);
  });

  it("initializes transcription favorites from default and preserves routing", async () => {
    const providerRouting = {
      order: ["openai"],
      data_collection: "deny" as const,
      zdr: true,
    };
    seedKey({ providerRouting });

    await toggleOpenRouterFavoriteModel(
      apiKeyId,
      "openai/whisper-large-v3",
      "transcription",
    );

    const config = currentConfig();
    expect(config?.favoriteTranscriptionModels).toEqual([
      ...defaultTranscriptionFavorites,
      "openai/whisper-large-v3",
    ]);
    expect(config?.favoriteModels).toBeUndefined();
    expect(config?.providerRouting).toEqual(providerRouting);
  });

  it("keeps transcription and post-processing favorites independent", async () => {
    seedKey({
      favoriteModels: ["openai/gpt-5"],
      favoriteTranscriptionModels: ["deepgram/nova-3"],
    });

    await toggleOpenRouterFavoriteModel(
      apiKeyId,
      "openai/gpt-5",
      "post-processing",
    );
    await toggleOpenRouterFavoriteModel(
      apiKeyId,
      "microsoft/mai-transcribe-2.5",
      "transcription",
    );

    const config = currentConfig();
    expect(config?.favoriteModels).toEqual([]);
    expect(config?.favoriteTranscriptionModels).toEqual([
      "deepgram/nova-3",
      "microsoft/mai-transcribe-2.5",
    ]);
  });

  it("adds and removes transcription favorites without touching post-processing", async () => {
    const providerRouting = {
      allow_fallbacks: false,
      data_collection: "deny" as const,
    };
    seedKey({ providerRouting, favoriteModels: ["openai/gpt-5"] });

    await toggleOpenRouterFavoriteModel(
      apiKeyId,
      "openai/whisper-large-v3",
      "transcription",
    );
    await toggleOpenRouterFavoriteModel(
      apiKeyId,
      OPENROUTER_DEFAULT_TRANSCRIPTION_MODEL,
      "transcription",
    );

    const config = currentConfig();
    expect(config?.favoriteTranscriptionModels).toEqual([
      "openai/whisper-large-v3",
    ]);
    expect(config?.favoriteModels).toEqual(["openai/gpt-5"]);
    expect(config?.providerRouting).toEqual(providerRouting);
  });
});
