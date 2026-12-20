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
import { updateApiKey } from "./api-key.actions";

const configUpdateQueues = new Map<string, Promise<void>>();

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
 * Uses the currently selected API key for post-processing.
 */
export const loadOpenRouterModels = async (): Promise<void> => {
  const state = getAppState();
  const apiKeyId = state.settings.aiPostProcessing.selectedApiKeyId;
  const apiKey = apiKeyId ? getRec(state.apiKeyById, apiKeyId) : null;

  if (!apiKey || apiKey.provider !== "openrouter" || !apiKey.keyFull) {
    return;
  }

  produceAppState((draft) => {
    draft.settings.openRouterModelsStatus = "loading";
  });

  try {
    const repo = getOpenRouterRepo(apiKey.keyFull);
    const models = await repo.fetchModels();

    produceAppState((draft) => {
      draft.settings.openRouterModels = models;
      draft.settings.openRouterModelsStatus = "success";
    });
  } catch (error) {
    console.error("Failed to load OpenRouter models:", error);
    produceAppState((draft) => {
      draft.settings.openRouterModelsStatus = "error";
    });
  }
};

/**
 * Load available providers from OpenRouter API.
 * No API key required for this endpoint.
 */
export const loadOpenRouterProviders = async (): Promise<void> => {
  const state = getAppState();

  // Don't refetch if already loaded
  if (state.settings.openRouterProvidersStatus === "success") {
    return;
  }

  produceAppState((draft) => {
    draft.settings.openRouterProvidersStatus = "loading";
  });

  try {
    const { providers } = await openrouterFetchProviders();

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
  produceAppState((draft) => {
    draft.settings.openRouterModels = [];
    draft.settings.openRouterModelsStatus = "idle";
    draft.settings.openRouterSearchQuery = "";
  });
};

/**
 * Update the provider routing configuration for an OpenRouter API key.
 */
export const updateOpenRouterProviderRouting = async (
  apiKeyId: string,
  routing: OpenRouterProviderRouting,
): Promise<void> => {
  await enqueueOpenRouterConfigUpdate(apiKeyId, (existingConfig) => ({
    ...existingConfig,
    providerRouting: normalizeOpenRouterProviderRouting(routing),
  }));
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
