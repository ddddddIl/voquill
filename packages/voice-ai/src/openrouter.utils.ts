import OpenAI from "openai";
import { retry, countWords } from "@voquill/utilities";
import type {
  JsonResponse,
  LlmChatInput,
  LlmStreamEvent,
  OpenRouterModel,
  OpenRouterProvider,
  OpenRouterProviderRouting,
} from "@voquill/types";
import { openaiCompatibleStreamChat } from "./openai.utils";
import type { CustomFetch } from "./types";

export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
export const OPENROUTER_APP_NAME = "Voquill";
export const OPENROUTER_APP_URL = "https://voquill.com";

/**
 * Pre-set favorite models for quick access.
 * These are shown at the top of the model picker.
 */
export const OPENROUTER_FAVORITE_MODELS = [
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
] as const;

/**
 * Default model for testing and fallback
 */
export const OPENROUTER_DEFAULT_MODEL = "openai/gpt-4o-mini";

export const OPENROUTER_DEFAULT_TRANSCRIPTION_MODEL =
  "microsoft/mai-transcribe-2.5";

/**
 * Create OpenAI client configured for OpenRouter
 */
const createClient = (apiKey: string, customFetch?: CustomFetch) => {
  return new OpenAI({
    apiKey: apiKey.trim(),
    baseURL: OPENROUTER_BASE_URL,
    dangerouslyAllowBrowser: true,
    fetch: customFetch,
    defaultHeaders: {
      "HTTP-Referer": OPENROUTER_APP_URL,
      "X-Title": OPENROUTER_APP_NAME,
    },
  });
};

// ============================================================================
// Fetch Models
// ============================================================================

export type OpenRouterFetchModelsArgs = {
  apiKey: string;
  customFetch?: CustomFetch;
};

export type OpenRouterFetchModelsOutput = {
  models: OpenRouterModel[];
};

/**
 * Fetch all available models from OpenRouter.
 */
export const openrouterFetchModels = async ({
  apiKey,
  customFetch,
}: OpenRouterFetchModelsArgs): Promise<OpenRouterFetchModelsOutput> => {
  const fetchFn = customFetch ?? globalThis.fetch;

  const response = await fetchFn(`${OPENROUTER_BASE_URL}/models`, {
    headers: {
      Authorization: `Bearer ${apiKey.trim()}`,
      "HTTP-Referer": OPENROUTER_APP_URL,
      "X-Title": OPENROUTER_APP_NAME,
    },
  });

  if (!response.ok) {
    throw new Error(
      `Failed to fetch OpenRouter models: ${response.status} ${response.statusText}`,
    );
  }

  const data = (await response.json()) as { data: OpenRouterModel[] };
  return { models: data.data ?? [] };
};

// ============================================================================
// Fetch Providers
// ============================================================================

export type OpenRouterFetchProvidersArgs = {
  customFetch?: CustomFetch;
};

export type OpenRouterFetchProvidersOutput = {
  providers: OpenRouterProvider[];
};

/**
 * Fetch all available providers from OpenRouter.
 * No API key required for this endpoint.
 */
export const openrouterFetchProviders = async ({
  customFetch,
}: OpenRouterFetchProvidersArgs = {}): Promise<OpenRouterFetchProvidersOutput> => {
  const fetchFn = customFetch ?? globalThis.fetch;

  const response = await fetchFn(`${OPENROUTER_BASE_URL}/providers`, {
    headers: {
      "HTTP-Referer": OPENROUTER_APP_URL,
      "X-Title": OPENROUTER_APP_NAME,
    },
  });

  if (!response.ok) {
    throw new Error(
      `Failed to fetch OpenRouter providers: ${response.status} ${response.statusText}`,
    );
  }

  const data = (await response.json()) as { data: OpenRouterProvider[] };
  return { providers: data.data ?? [] };
};

// ============================================================================
// Generate Text
// ============================================================================

export type OpenRouterGenerateTextArgs = {
  apiKey: string;
  model?: string;
  system?: string;
  prompt: string;
  jsonResponse?: JsonResponse;
  providerRouting?: OpenRouterProviderRouting;
  customFetch?: CustomFetch;
};

export type OpenRouterGenerateTextOutput = {
  text: string;
  tokensUsed: number;
};

/**
 * Generate text using OpenRouter's chat completions API.
 * Uses the OpenAI SDK with custom baseURL since OpenRouter is OpenAI-compatible.
 */
export const openrouterGenerateTextResponse = async ({
  apiKey,
  model = OPENROUTER_DEFAULT_MODEL,
  system,
  prompt,
  jsonResponse,
  providerRouting,
  customFetch,
}: OpenRouterGenerateTextArgs): Promise<OpenRouterGenerateTextOutput> => {
  return retry({
    retries: 3,
    fn: async () => {
      const client = createClient(apiKey, customFetch);

      const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [];
      if (system) {
        messages.push({ role: "system", content: system });
      }
      messages.push({ role: "user", content: prompt });

      // Build the request with optional provider routing
      const requestParams: OpenAI.Chat.ChatCompletionCreateParamsNonStreaming & {
        provider?: OpenRouterProviderRouting;
      } = {
        messages,
        model,
        temperature: 1,
        max_tokens: 1024,
        top_p: 1,
        response_format: jsonResponse
          ? {
              type: "json_schema",
              json_schema: {
                name: jsonResponse.name,
                description: jsonResponse.description,
                schema: jsonResponse.schema,
                strict: true,
              },
            }
          : undefined,
      };

      // Add provider routing if specified
      if (providerRouting) {
        requestParams.provider = providerRouting;
      }

      const response = await client.chat.completions.create(requestParams);

      console.log("openrouter llm usage:", response.usage);
      if (!response.choices || response.choices.length === 0) {
        throw new Error("No response from OpenRouter");
      }

      const result = response.choices[0].message.content;
      if (!result) {
        throw new Error("Content is empty");
      }

      return {
        text: result,
        tokensUsed: response.usage?.total_tokens ?? countWords(result),
      };
    },
  });
};

// ============================================================================
// Test Integration
// ============================================================================

export type OpenRouterTestIntegrationArgs = {
  apiKey: string;
  customFetch?: CustomFetch;
};

/**
 * Test if an OpenRouter API key is valid by making a simple chat completion.
 */
export const openrouterTestIntegration = async ({
  apiKey,
  customFetch,
}: OpenRouterTestIntegrationArgs): Promise<boolean> => {
  const client = createClient(apiKey, customFetch);

  const response = await client.chat.completions.create({
    messages: [
      {
        role: "user",
        content: 'Reply with the single word "Hello."',
      },
    ],
    model: OPENROUTER_DEFAULT_MODEL,
    temperature: 0,
    max_tokens: 32,
  });

  if (!response.choices || response.choices.length === 0) {
    throw new Error("No response from OpenRouter");
  }

  const content = response.choices[0]?.message?.content ?? "";
  return content.toLowerCase().includes("hello");
};

// ============================================================================
// Transcribe Audio
// ============================================================================

export type OpenRouterTranscribeAudioArgs = {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  blob: ArrayBuffer;
  ext: string;
  prompt?: string;
  language?: string;
  providerRouting?: OpenRouterProviderRouting;
  customFetch?: CustomFetch;
};

export type OpenRouterTranscribeAudioOutput = {
  text: string;
};

const arrayBufferToBase64 = (buffer: ArrayBuffer): string => {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
};

export const openrouterTranscribeAudio = async ({
  apiKey,
  baseUrl,
  model = OPENROUTER_DEFAULT_TRANSCRIPTION_MODEL,
  blob,
  ext,
  prompt,
  language,
  providerRouting,
  customFetch,
}: OpenRouterTranscribeAudioArgs): Promise<OpenRouterTranscribeAudioOutput> => {
  const fetchFn = customFetch ?? globalThis.fetch;
  const normalizedBaseUrl = (baseUrl?.trim() || OPENROUTER_BASE_URL).replace(
    /\/+$/,
    "",
  );
  const normalizedModel = model.trim();
  const normalizedPrompt = prompt?.trim();
  const normalizedLanguage = language?.trim();
  const normalizedExt = ext.trim().replace(/^\./, "").toLowerCase();
  if (!normalizedExt) {
    throw new Error("OpenRouter transcription requires a valid audio format");
  }
  const requestBody: {
    model: string;
    input_audio: { data: string; format: string };
    language?: string;
    prompt?: string;
    provider?: OpenRouterProviderRouting;
  } = {
    model: normalizedModel,
    input_audio: {
      data: arrayBufferToBase64(blob),
      format: normalizedExt,
    },
  };

  if (normalizedLanguage && normalizedLanguage.toLowerCase() !== "auto") {
    requestBody.language = normalizedLanguage;
  }
  if (normalizedPrompt) {
    requestBody.prompt = normalizedPrompt;
  }
  if (
    providerRouting &&
    Object.values(providerRouting).some((value) => value !== undefined)
  ) {
    requestBody.provider = providerRouting;
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "HTTP-Referer": OPENROUTER_APP_URL,
    "X-Title": OPENROUTER_APP_NAME,
  };
  const trimmedKey = apiKey.trim();
  if (trimmedKey) {
    headers.Authorization = `Bearer ${trimmedKey}`;
  }

  const response = await fetchFn(`${normalizedBaseUrl}/audio/transcriptions`, {
    method: "POST",
    headers,
    body: JSON.stringify(requestBody),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => "Unknown error");
    throw new Error(
      `OpenRouter transcription failed (${response.status}): ${errorText}`,
    );
  }

  let data: { text?: unknown } | null;
  try {
    data = (await response.json()) as { text?: unknown } | null;
  } catch {
    throw new Error("OpenRouter transcription returned invalid JSON");
  }
  const text = typeof data?.text === "string" ? data.text : "";
  if (!text.trim()) {
    throw new Error("OpenRouter transcription response is missing text");
  }
  return { text };
};

// ============================================================================
// Streaming Chat
// ============================================================================

export type OpenRouterStreamChatArgs = {
  apiKey: string;
  model: string;
  input: LlmChatInput;
  providerRouting?: OpenRouterProviderRouting;
  customFetch?: CustomFetch;
};

export async function* openrouterStreamChat({
  apiKey,
  model,
  input,
  providerRouting,
  customFetch,
}: OpenRouterStreamChatArgs): AsyncGenerator<LlmStreamEvent> {
  const client = createClient(apiKey, customFetch);
  const extraBody =
    providerRouting &&
    Object.values(providerRouting).some((value) => value !== undefined)
      ? { provider: providerRouting }
      : undefined;
  yield* openaiCompatibleStreamChat(client, model, input, extraBody);
}
