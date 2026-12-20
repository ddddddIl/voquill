import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { OpenRouterConfig, OpenRouterProviderRouting } from "@voquill/types";
import {
  OPENROUTER_DEFAULT_TRANSCRIPTION_MODEL,
  OPENROUTER_FAVORITE_MODELS,
  openrouterFetchProviders,
} from "@voquill/voice-ai";
import { getRec } from "@voquill/utilities";
import { getAppState, produceAppState } from "../store";
import { getOpenRouterRepo } from "../repos/openrouter.repo";
import { normalizeOpenRouterProviderRouting } from "../utils/openrouter-routing.utils";
import { getOpenRouterKeySignature } from "../utils/openrouter.utils";
import { updateApiKey } from "./api-key.actions";

const configUpdateQueues = new Map<string, Promise<void>>();
let modelsRequestId = 0;
let modelsKeySignature: string | null = null;

const enqueueOpenRouterConfigUpdate = async (
  apiKeyId: string,
  updater: (config: OpenRouterConfig) => OpenRouterConfig,
): Promise<void> => {
  const previous = configUpdateQueues.get(apiKeyId) ?? Promise.resolve();
  const task = previous.then(async () => {
    const state = getAppState();
    const apiKey = getRec(state.apiKeyById, apiKeyId);
    if (!apiKey) return;

    await updateApiKey({
      id: apiKeyId,
      openRouterConfig: updater(apiKey.openRouterConfig ?? {}),
    });
  });

  const queueEntry = task.catch(() => {});
  configUpdateQueues.set(apiKeyId, queueEntry);

  try {
    await task;
  } finally {
    if (configUpdateQueues.get(apiKeyId) === queueEntry) {
      configUpdateQueues.delete(apiKeyId);
    }
  }
};

/**
 * Load models from OpenRouter API.
 * Uses the provided API key or falls back to the selected post-processing key.
 */
export const loadOpenRouterModels = async (
  apiKeyId?: string,
  force = false,
): Promise<void> => {
  const state = getAppState();
  const targetApiKeyId =
    apiKeyId ?? state.settings.aiPostProcessing.selectedApiKeyId;
  const apiKey = targetApiKeyId
    ? getRec(state.apiKeyById, targetApiKeyId)
    : null;

  if (
    !targetApiKeyId ||
    !apiKey ||
    apiKey.provider !== "openrouter" ||
    !apiKey.keyFull
  ) {
    modelsRequestId += 1;
    modelsKeySignature = null;
    produceAppState((draft) => {
      draft.settings.openRouterModels = [];
      draft.settings.openRouterModelsStatus = "error";
    });
    return;
  }

  const targetKeySignature = getOpenRouterKeySignature(
    targetApiKeyId,
    apiKey.keyFull,
  );

  if (
    !force &&
    state.settings.openRouterModelsStatus === "success" &&
    modelsKeySignature === targetKeySignature
  ) {
    return;
  }

  const keyChanged = modelsKeySignature !== targetKeySignature;
  modelsKeySignature = targetKeySignature;
  const requestId = ++modelsRequestId;
  produceAppState((draft) => {
    if (keyChanged) {
      draft.settings.openRouterModels = [];
    }
    draft.settings.openRouterModelsStatus = "loading";
  });

  try {
    const repo = getOpenRouterRepo(apiKey.keyFull);
    const models = await repo.fetchModels();

    if (requestId !== modelsRequestId) {
      return;
    }

    produceAppState((draft) => {
      draft.settings.openRouterModels = models;
      draft.settings.openRouterModelsStatus = "success";
    });
  } catch (error) {
    if (requestId !== modelsRequestId) {
      return;
    }
    modelsKeySignature = null;
    console.error("Failed to load OpenRouter models:", error);
    produceAppState((draft) => {
      draft.settings.openRouterModels = [];
      draft.settings.openRouterModelsStatus = "error";
    });
  }
};

/**
 * Load available providers from OpenRouter API.
 * No API key required for this endpoint.
 */
export const loadOpenRouterProviders = async (): Promise<void> => {
  const status = getAppState().settings.openRouterProvidersStatus;

  if (status === "success" || status === "loading") {
    return;
  }

  produceAppState((draft) => {
    draft.settings.openRouterProvidersStatus = "loading";
  });

  try {
    const { providers } = await openrouterFetchProviders({
      customFetch: tauriFetch,
    });

    produceAppState((draft) => {
      draft.settings.openRouterProviders = providers;
      draft.settings.openRouterProvidersStatus = "success";
    });
  } catch (error) {
    console.error("Failed to load OpenRouter providers:", error);
    produceAppState((draft) => {
      draft.settings.openRouterProvidersStatus = "error";
    });
  }
};

/**
 * Set the search query for filtering OpenRouter models.
 */
export const setOpenRouterSearchQuery = (query: string): void => {
  produceAppState((draft) => {
    draft.settings.openRouterSearchQuery = query;
  });
};

/**
 * Clear the cached OpenRouter models.
 */
export const clearOpenRouterModels = (): void => {
  modelsRequestId += 1;
  modelsKeySignature = null;
  produceAppState((draft) => {
    draft.settings.openRouterModels = [];
    draft.settings.openRouterModelsStatus = "idle";
    draft.settings.openRouterSearchQuery = "";
  });
};

export type OpenRouterProviderRoutingUpdate =
  | OpenRouterProviderRouting
  | ((current: OpenRouterProviderRouting) => OpenRouterProviderRouting);

const stripUndefinedRouting = (
  routing: OpenRouterProviderRouting,
): OpenRouterProviderRouting =>
  Object.fromEntries(
    Object.entries(routing).filter(([, value]) => value !== undefined),
  ) as OpenRouterProviderRouting;

/**
 * Update the provider routing configuration for an OpenRouter API key.
 */
export const updateOpenRouterProviderRouting = async (
  apiKeyId: string,
  routing: OpenRouterProviderRoutingUpdate,
): Promise<void> => {
  await enqueueOpenRouterConfigUpdate(apiKeyId, (existingConfig) => {
    const current = normalizeOpenRouterProviderRouting(
      existingConfig.providerRouting,
    );
    const next =
      typeof routing === "function"
        ? routing(current)
        : { ...current, ...stripUndefinedRouting(routing) };

    return {
      ...existingConfig,
      providerRouting: normalizeOpenRouterProviderRouting(
        stripUndefinedRouting(next),
      ),
    };
  });
};

export type OpenRouterFavoriteContext = "post-processing" | "transcription";

/**
 * Toggle a model as a favorite for an OpenRouter API key.
 * If this is the first toggle, initialize from default favorites.
 */
export const toggleOpenRouterFavoriteModel = async (
  apiKeyId: string,
  modelId: string,
  context: OpenRouterFavoriteContext = "post-processing",
): Promise<void> => {
  await enqueueOpenRouterConfigUpdate(apiKeyId, (existingConfig) => {
    const defaults = [
      ...(context === "transcription"
        ? [OPENROUTER_DEFAULT_TRANSCRIPTION_MODEL]
        : OPENROUTER_FAVORITE_MODELS),
    ];
    const favorites =
      (context === "transcription"
        ? existingConfig.favoriteTranscriptionModels
        : existingConfig.favoriteModels) ?? defaults;

    const newFavorites = favorites.includes(modelId)
      ? favorites.filter((id) => id !== modelId)
      : [...favorites, modelId];

    if (context === "transcription") {
      return {
        ...existingConfig,
        favoriteTranscriptionModels: newFavorites,
      };
    }

    return {
      ...existingConfig,
      favoriteModels: newFavorites,
    };
  });
};

/**
 * Get the OpenRouter config for an API key.
 */
export const getOpenRouterConfigForKey = (
  apiKeyId: string,
): OpenRouterConfig | null => {
  const state = getAppState();
  const apiKey = getRec(state.apiKeyById, apiKeyId);
  if (!apiKey || !apiKey.openRouterConfig) return null;
  return apiKey.openRouterConfig;
};
