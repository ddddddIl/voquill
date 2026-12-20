import type { ApiKey, OpenRouterConfig } from "@voquill/types";
import { getRec } from "@voquill/utilities";
import {
  OPENROUTER_DEFAULT_TRANSCRIPTION_MODEL,
  OPENROUTER_FAVORITE_MODELS,
} from "@voquill/voice-ai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UpdateApiKeyPayload } from "../repos/api-key.repo";
import { getOpenRouterRepo } from "../repos/openrouter.repo";
import { INITIAL_APP_STATE } from "../state/app.state";
import {
  getAppState,
  produceAppState,
  setAppState,
  useAppStore,
} from "../store";
import {
  moveOpenRouterProvider,
  removeOpenRouterProvider,
} from "../utils/openrouter-routing.utils";
import {
  clearOpenRouterModels,
  loadOpenRouterModels,
  loadOpenRouterProviders,
  toggleOpenRouterFavoriteModel,
  updateOpenRouterProviderRouting,
} from "./openrouter.actions";

const fakes = vi.hoisted(() => ({
  apiKeys: new Map<string, ApiKey>(),
  updates: [] as UpdateApiKeyPayload[],
  updateGate: null as Promise<void> | null,
  failNextUpdate: false,
  tauriFetch: vi.fn(),
}));

vi.mock("@tauri-apps/plugin-http", () => ({
  fetch: fakes.tauriFetch,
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

const seedApiKey = (apiKey: ApiKey) => {
  fakes.apiKeys.set(apiKey.id, structuredClone(apiKey));
  produceAppState((draft) => {
    draft.apiKeyById[apiKey.id] = apiKey;
  });
};

const seedKey = (openRouterConfig?: OpenRouterConfig | null) => {
  seedApiKey({
    id: apiKeyId,
    name: "OpenRouter",
    provider: "openrouter",
    createdAt: "2026-01-01T00:00:00.000Z",
    keySuffix: "1234",
    keyFull: null,
    openRouterConfig,
  });
};

const currentConfig = (): OpenRouterConfig | null | undefined =>
  getRec(getAppState().apiKeyById, apiKeyId)?.openRouterConfig;

const defaultFavorites = [...OPENROUTER_FAVORITE_MODELS];
const defaultTranscriptionFavorites = [OPENROUTER_DEFAULT_TRANSCRIPTION_MODEL];

const fakeModel = (id: string) => ({
  id,
  name: id,
  context_length: 4096,
  pricing: { prompt: "0", completion: "0" },
});

const providersResponse = (providers: { name: string; slug: string }[]) =>
  new Response(JSON.stringify({ data: providers }), { status: 200 });

beforeEach(() => {
  clearOpenRouterModels();
  setAppState(INITIAL_APP_STATE, true);
  fakes.apiKeys.clear();
  fakes.updates = [];
  fakes.updateGate = null;
  fakes.failNextUpdate = false;
  fakes.tauriFetch.mockReset();
  vi.mocked(getOpenRouterRepo).mockReset();
});

describe("updateOpenRouterProviderRouting", () => {
  it("merges concurrent updater updates without losing fields", async () => {
    seedKey({
      providerRouting: {
        order: ["openai"],
        allow_fallbacks: true,
        data_collection: "deny",
        zdr: true,
      },
    });
    let release!: () => void;
    fakes.updateGate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const first = updateOpenRouterProviderRouting(apiKeyId, (current) => ({
      ...current,
      allow_fallbacks: false,
    }));
    const second = updateOpenRouterProviderRouting(apiKeyId, (current) => ({
      ...current,
      order: [...(current.order ?? []), "anthropic"],
      data_collection: "allow",
    }));
    await Promise.resolve();
    release();
    await Promise.all([first, second]);

    expect(currentConfig()?.providerRouting).toEqual({
      order: ["openai", "anthropic"],
      allow_fallbacks: false,
      data_collection: "allow",
      zdr: true,
    });
  });

  it("preserves concurrent routing updater and favorite changes", async () => {
    seedKey();
    let release!: () => void;
    fakes.updateGate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const routingUpdate = updateOpenRouterProviderRouting(
      apiKeyId,
      (current) => ({
        ...current,
        order: ["anthropic"],
        zdr: true,
      }),
    );
    const favoriteUpdate = toggleOpenRouterFavoriteModel(
      apiKeyId,
      "openai/gpt-5",
    );
    await Promise.resolve();
    release();
    await Promise.all([routingUpdate, favoriteUpdate]);

    const config = currentConfig();
    expect(config?.providerRouting).toEqual({
      order: ["anthropic"],
      allow_fallbacks: true,
      data_collection: "deny",
      zdr: true,
    });
    expect(config?.favoriteModels).toEqual([
      ...defaultFavorites,
      "openai/gpt-5",
    ]);
  });

  it("merges partial object updates without resetting existing fields", async () => {
    seedKey({
      providerRouting: {
        order: ["openai"],
        only: ["openai"],
        allow_fallbacks: false,
        data_collection: "allow",
        zdr: true,
      },
    });

    await updateOpenRouterProviderRouting(apiKeyId, {
      data_collection: "deny",
    });

    expect(currentConfig()?.providerRouting).toEqual({
      order: ["openai"],
      only: ["openai"],
      allow_fallbacks: false,
      data_collection: "deny",
      zdr: true,
    });
  });

  it("ignores explicit undefined values in object updates", async () => {
    seedKey({
      providerRouting: {
        order: ["openai"],
        allow_fallbacks: false,
        data_collection: "allow",
        zdr: true,
      },
    });

    await updateOpenRouterProviderRouting(apiKeyId, {
      allow_fallbacks: undefined,
      data_collection: undefined,
      zdr: undefined,
    });

    expect(currentConfig()?.providerRouting).toEqual({
      order: ["openai"],
      allow_fallbacks: false,
      data_collection: "allow",
      zdr: true,
    });
  });

  it("continues queued routing updates after a failure", async () => {
    seedKey();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    fakes.failNextUpdate = true;

    const first = updateOpenRouterProviderRouting(apiKeyId, (current) => ({
      ...current,
      zdr: true,
    }));
    const second = updateOpenRouterProviderRouting(apiKeyId, (current) => ({
      ...current,
      order: ["openai"],
    }));

    await expect(first).rejects.toThrow("update failed");
    await second;
    errorSpy.mockRestore();

    expect(currentConfig()?.providerRouting).toEqual({
      order: ["openai"],
      allow_fallbacks: true,
      data_collection: "deny",
      zdr: false,
    });
  });

  it("applies rapid slug-based provider moves against the latest order", async () => {
    seedKey({
      providerRouting: {
        order: ["openai", "anthropic", "google"],
      },
    });
    let release!: () => void;
    fakes.updateGate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const first = updateOpenRouterProviderRouting(apiKeyId, (current) =>
      moveOpenRouterProvider(current, "google", "up"),
    );
    const second = updateOpenRouterProviderRouting(apiKeyId, (current) =>
      moveOpenRouterProvider(current, "google", "up"),
    );
    await Promise.resolve();
    release();
    await Promise.all([first, second]);

    expect(currentConfig()?.providerRouting?.order).toEqual([
      "google",
      "openai",
      "anthropic",
    ]);
  });

  it("applies rapid slug-based provider removals against the latest order", async () => {
    seedKey({
      providerRouting: {
        order: ["openai", "anthropic", "google"],
      },
    });
    let release!: () => void;
    fakes.updateGate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const first = updateOpenRouterProviderRouting(apiKeyId, (current) =>
      removeOpenRouterProvider(current, "anthropic"),
    );
    const second = updateOpenRouterProviderRouting(apiKeyId, (current) =>
      removeOpenRouterProvider(current, "google"),
    );
    await Promise.resolve();
    release();
    await Promise.all([first, second]);

    expect(currentConfig()?.providerRouting?.order).toEqual(["openai"]);
  });
});

describe("loadOpenRouterModels", () => {
  it("uses explicit apiKeyId and ignores stale responses from earlier requests", async () => {
    seedApiKey({
      id: "key-a",
      name: "Key A",
      provider: "openrouter",
      createdAt: "2026-01-01T00:00:00.000Z",
      keySuffix: "aaaa",
      keyFull: "fake-key-a",
    });
    seedApiKey({
      id: "key-b",
      name: "Key B",
      provider: "openrouter",
      createdAt: "2026-01-01T00:00:00.000Z",
      keySuffix: "bbbb",
      keyFull: "fake-key-b",
    });
    produceAppState((draft) => {
      draft.settings.aiPostProcessing.selectedApiKeyId = "key-a";
    });

    let resolveA!: (models: ReturnType<typeof fakeModel>[]) => void;
    let resolveB!: (models: ReturnType<typeof fakeModel>[]) => void;
    const promiseA = new Promise<ReturnType<typeof fakeModel>[]>((resolve) => {
      resolveA = resolve;
    });
    const promiseB = new Promise<ReturnType<typeof fakeModel>[]>((resolve) => {
      resolveB = resolve;
    });
    vi.mocked(getOpenRouterRepo).mockImplementation((key) => ({
      fetchModels: () => (key === "fake-key-b" ? promiseB : promiseA),
      testConnection: async () => true,
    }));

    const loadA = loadOpenRouterModels();
    const loadB = loadOpenRouterModels("key-b");

    expect(getOpenRouterRepo).toHaveBeenCalledWith("fake-key-a");
    expect(getOpenRouterRepo).toHaveBeenCalledWith("fake-key-b");

    resolveB([fakeModel("model-b")]);
    await loadB;
    expect(getAppState().settings.openRouterModels).toEqual([
      fakeModel("model-b"),
    ]);
    expect(getAppState().settings.openRouterModelsStatus).toBe("success");

    resolveA([fakeModel("model-a")]);
    await loadA;
    expect(getAppState().settings.openRouterModels).toEqual([
      fakeModel("model-b"),
    ]);
    expect(getAppState().settings.openRouterModelsStatus).toBe("success");
  });

  it("does not leave a non-OpenRouter key stuck in idle", async () => {
    seedApiKey({
      id: "groq-key",
      name: "Groq",
      provider: "groq",
      createdAt: "2026-01-01T00:00:00.000Z",
      keySuffix: "cccc",
      keyFull: "fake-groq-key",
    });
    produceAppState((draft) => {
      draft.settings.aiPostProcessing.selectedApiKeyId = "groq-key";
    });

    await loadOpenRouterModels();

    expect(getOpenRouterRepo).not.toHaveBeenCalled();
    expect(getAppState().settings.openRouterModelsStatus).toBe("error");
    expect(getAppState().settings.openRouterModels).toEqual([]);
  });

  it("skips reloading the same key after success unless forced", async () => {
    seedApiKey({
      id: "key-a",
      name: "Key A",
      provider: "openrouter",
      createdAt: "2026-01-01T00:00:00.000Z",
      keySuffix: "aaaa",
      keyFull: "fake-key-a",
    });
    const fetchModels = vi.fn(async () => [fakeModel("model-a")]);
    vi.mocked(getOpenRouterRepo).mockReturnValue({
      fetchModels,
      testConnection: async () => true,
    });

    await loadOpenRouterModels("key-a");
    await loadOpenRouterModels("key-a");
    expect(fetchModels).toHaveBeenCalledTimes(1);

    await loadOpenRouterModels("key-a", true);
    expect(fetchModels).toHaveBeenCalledTimes(2);
  });

  it("clears the previous key's models while switching to another key", async () => {
    seedApiKey({
      id: "key-a",
      name: "Key A",
      provider: "openrouter",
      createdAt: "2026-01-01T00:00:00.000Z",
      keySuffix: "aaaa",
      keyFull: "fake-key-a",
    });
    seedApiKey({
      id: "key-b",
      name: "Key B",
      provider: "openrouter",
      createdAt: "2026-01-01T00:00:00.000Z",
      keySuffix: "bbbb",
      keyFull: "fake-key-b",
    });

    let resolveB!: (models: ReturnType<typeof fakeModel>[]) => void;
    const promiseB = new Promise<ReturnType<typeof fakeModel>[]>((resolve) => {
      resolveB = resolve;
    });
    vi.mocked(getOpenRouterRepo).mockImplementation((key) => ({
      fetchModels: () =>
        key === "fake-key-b"
          ? promiseB
          : Promise.resolve([fakeModel("model-a")]),
      testConnection: async () => true,
    }));

    await loadOpenRouterModels("key-a");
    expect(getAppState().settings.openRouterModels).toEqual([
      fakeModel("model-a"),
    ]);

    const loadB = loadOpenRouterModels("key-b");
    expect(getAppState().settings.openRouterModels).toEqual([]);
    expect(getAppState().settings.openRouterModelsStatus).toBe("loading");

    resolveB([fakeModel("model-b")]);
    await loadB;
    expect(getAppState().settings.openRouterModels).toEqual([
      fakeModel("model-b"),
    ]);
    expect(getAppState().settings.openRouterModelsStatus).toBe("success");
  });

  it("reloads after success when the same key's secret changes", async () => {
    seedApiKey({
      id: "key-a",
      name: "Key A",
      provider: "openrouter",
      createdAt: "2026-01-01T00:00:00.000Z",
      keySuffix: "aaaa",
      keyFull: "fake-key-a-1",
    });
    const fetchModels = vi
      .fn<() => Promise<ReturnType<typeof fakeModel>[]>>()
      .mockResolvedValueOnce([fakeModel("model-old")])
      .mockResolvedValueOnce([fakeModel("model-new")]);
    vi.mocked(getOpenRouterRepo).mockReturnValue({
      fetchModels,
      testConnection: async () => true,
    });

    await loadOpenRouterModels("key-a");
    expect(getAppState().settings.openRouterModels).toEqual([
      fakeModel("model-old"),
    ]);

    produceAppState((draft) => {
      draft.apiKeyById["key-a"].keyFull = "fake-key-a-2";
    });

    await loadOpenRouterModels("key-a");
    expect(fetchModels).toHaveBeenCalledTimes(2);
    expect(getOpenRouterRepo).toHaveBeenCalledWith("fake-key-a-2");
    expect(getAppState().settings.openRouterModels).toEqual([
      fakeModel("model-new"),
    ]);
    expect(getAppState().settings.openRouterModelsStatus).toBe("success");
  });

  it("ignores stale results when the same key's secret changes mid-request", async () => {
    seedApiKey({
      id: "key-a",
      name: "Key A",
      provider: "openrouter",
      createdAt: "2026-01-01T00:00:00.000Z",
      keySuffix: "aaaa",
      keyFull: "fake-key-a-1",
    });

    let resolveOld!: (models: ReturnType<typeof fakeModel>[]) => void;
    let resolveNew!: (models: ReturnType<typeof fakeModel>[]) => void;
    const oldPromise = new Promise<ReturnType<typeof fakeModel>[]>(
      (resolve) => {
        resolveOld = resolve;
      },
    );
    const newPromise = new Promise<ReturnType<typeof fakeModel>[]>(
      (resolve) => {
        resolveNew = resolve;
      },
    );
    vi.mocked(getOpenRouterRepo).mockImplementation((key) => ({
      fetchModels: () => (key === "fake-key-a-2" ? newPromise : oldPromise),
      testConnection: async () => true,
    }));

    const oldLoad = loadOpenRouterModels("key-a");
    expect(getOpenRouterRepo).toHaveBeenCalledWith("fake-key-a-1");

    produceAppState((draft) => {
      draft.apiKeyById["key-a"].keyFull = "fake-key-a-2";
    });

    const newLoad = loadOpenRouterModels("key-a");
    expect(getOpenRouterRepo).toHaveBeenCalledWith("fake-key-a-2");
    expect(getAppState().settings.openRouterModelsStatus).toBe("loading");

    resolveNew([fakeModel("model-new")]);
    await newLoad;
    expect(getAppState().settings.openRouterModels).toEqual([
      fakeModel("model-new"),
    ]);

    resolveOld([fakeModel("model-old")]);
    await oldLoad;
    expect(getAppState().settings.openRouterModels).toEqual([
      fakeModel("model-new"),
    ]);
    expect(getAppState().settings.openRouterModelsStatus).toBe("success");
  });
});

describe("loadOpenRouterProviders", () => {
  it("deduplicates concurrent loads and uses the Tauri HTTP fetch", async () => {
    let resolveFetch!: (response: Response) => void;
    fakes.tauriFetch.mockReturnValue(
      new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      }),
    );

    const first = loadOpenRouterProviders();
    const second = loadOpenRouterProviders();
    expect(getAppState().settings.openRouterProvidersStatus).toBe("loading");
    expect(fakes.tauriFetch).toHaveBeenCalledTimes(1);
    expect(fakes.tauriFetch).toHaveBeenCalledWith(
      "https://openrouter.ai/api/v1/providers",
      expect.any(Object),
    );

    resolveFetch(providersResponse([{ name: "OpenAI", slug: "openai" }]));
    await Promise.all([first, second]);

    expect(getAppState().settings.openRouterProvidersStatus).toBe("success");
    expect(getAppState().settings.openRouterProviders).toEqual([
      { name: "OpenAI", slug: "openai" },
    ]);
  });

  it("allows retrying after a failed load", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    fakes.tauriFetch
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValueOnce(
        providersResponse([{ name: "Anthropic", slug: "anthropic" }]),
      );

    await loadOpenRouterProviders();
    expect(getAppState().settings.openRouterProvidersStatus).toBe("error");

    await loadOpenRouterProviders();
    expect(getAppState().settings.openRouterProvidersStatus).toBe("success");
    expect(getAppState().settings.openRouterProviders).toEqual([
      { name: "Anthropic", slug: "anthropic" },
    ]);
    expect(fakes.tauriFetch).toHaveBeenCalledTimes(2);
    errorSpy.mockRestore();
  });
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
