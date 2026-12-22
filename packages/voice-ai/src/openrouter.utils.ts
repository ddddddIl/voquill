import OpenAI from "openai";
import { countWords } from "@voquill/utilities";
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

export const OPENROUTER_MAX_RETRY_AFTER_MS = 60_000;

export class OpenRouterHttpError extends Error {
  readonly status: number;
  readonly retryAfterMs?: number;

  constructor(message: string, status: number, retryAfterMs?: number) {
    super(message);
    this.name = "OpenRouterHttpError";
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

const normalizeBaseUrl = (baseUrl?: string): string =>
  (baseUrl?.trim() || OPENROUTER_BASE_URL).replace(/\/+$/, "");

const buildHeaders = (
  apiKey: string,
  extraHeaders?: Record<string, string>,
): Record<string, string> => {
  const headers: Record<string, string> = {
    "HTTP-Referer": OPENROUTER_APP_URL,
    "X-Title": OPENROUTER_APP_NAME,
    ...extraHeaders,
  };
  const trimmedKey = apiKey.trim();
  if (trimmedKey) {
    headers.Authorization = `Bearer ${trimmedKey}`;
  }
  return headers;
};

const hasProviderRouting = (
  providerRouting?: OpenRouterProviderRouting,
): providerRouting is OpenRouterProviderRouting =>
  Boolean(
    providerRouting &&
    Object.values(providerRouting).some((value) => value !== undefined),
  );

export const parseRetryAfterMs = (
  headerValue: string | null | undefined,
  now = Date.now(),
): number | undefined => {
  const trimmed = headerValue?.trim();
  if (!trimmed) {
    return undefined;
  }

  let retryAfterMs: number;
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    retryAfterMs = Number(trimmed) * 1000;
  } else {
    const timestamp = Date.parse(trimmed);
    if (Number.isNaN(timestamp)) {
      return undefined;
    }
    retryAfterMs = timestamp - now;
  }

  return Math.min(Math.max(0, retryAfterMs), OPENROUTER_MAX_RETRY_AFTER_MS);
};

const readRetryAfterHeader = (response: Response): string | null => {
  const headers = response.headers;
  if (!headers) {
    return null;
  }
  if (typeof headers.get === "function") {
    return headers.get("Retry-After") ?? headers.get("retry-after");
  }
  const record = headers as unknown as Record<string, string | undefined>;
  return record["Retry-After"] ?? record["retry-after"] ?? null;
};

/**
 * Create OpenAI client configured for OpenRouter
 */
const createClient = (
  apiKey: string,
  customFetch?: CustomFetch,
  baseUrl?: string,
) => {
  return new OpenAI({
    apiKey: apiKey.trim(),
    baseURL: normalizeBaseUrl(baseUrl),
    dangerouslyAllowBrowser: true,
    fetch: customFetch,
    maxRetries: 0,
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

  const response = await fetchFn(`${normalizeBaseUrl()}/models`, {
    headers: buildHeaders(apiKey),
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

  const response = await fetchFn(`${normalizeBaseUrl()}/providers`, {
    headers: buildHeaders(""),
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
  baseUrl?: string;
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
  baseUrl,
  model = OPENROUTER_DEFAULT_MODEL,
  system,
  prompt,
  jsonResponse,
  providerRouting,
  customFetch,
}: OpenRouterGenerateTextArgs): Promise<OpenRouterGenerateTextOutput> => {
  const client = createClient(apiKey, customFetch, baseUrl);

  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [];
  if (system) {
    messages.push({ role: "system", content: system });
  }
  messages.push({ role: "user", content: prompt });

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

  if (hasProviderRouting(providerRouting)) {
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
};

// ============================================================================
// Test Integration
// ============================================================================

export type OpenRouterTestIntegrationArgs = {
  apiKey: string;
  baseUrl?: string;
  customFetch?: CustomFetch;
};

/**
 * Test if an OpenRouter API key is valid by requesting the key endpoint.
 */
export const openrouterTestIntegration = async ({
  apiKey,
  baseUrl,
  customFetch,
}: OpenRouterTestIntegrationArgs): Promise<boolean> => {
  const fetchFn = customFetch ?? globalThis.fetch;

  const response = await fetchFn(`${normalizeBaseUrl(baseUrl)}/key`, {
    method: "GET",
    headers: buildHeaders(apiKey),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    const detail = errorText.trim() || response.statusText || "Unknown error";
    throw new Error(
      `OpenRouter API key test failed (${response.status}): ${detail}`,
    );
  }

  return true;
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
  signal?: AbortSignal;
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

const isInFlightBudgetExhausted = (errorText: string): boolean => {
  try {
    const parsed = JSON.parse(errorText) as {
      error?: { metadata?: { reason?: unknown } };
      metadata?: { reason?: unknown };
    } | null;
    const reason = parsed?.error?.metadata?.reason ?? parsed?.metadata?.reason;
    return reason === "in_flight_budget_exhausted";
  } catch {
    return false;
  }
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
  signal,
  customFetch,
}: OpenRouterTranscribeAudioArgs): Promise<OpenRouterTranscribeAudioOutput> => {
  const fetchFn = customFetch ?? globalThis.fetch;
  const normalizedBaseUrl = normalizeBaseUrl(baseUrl);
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
  if (hasProviderRouting(providerRouting)) {
    requestBody.provider = providerRouting;
  }

  const headers = buildHeaders(apiKey, {
    "Content-Type": "application/json",
  });

  const response = await fetchFn(`${normalizedBaseUrl}/audio/transcriptions`, {
    method: "POST",
    headers,
    body: JSON.stringify(requestBody),
    signal,
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => "Unknown error");
    const baseMessage = `OpenRouter transcription failed (${response.status}): ${errorText}`;
    const message =
      response.status === 402 && isInFlightBudgetExhausted(errorText)
        ? `${baseMessage}\nYour available credits are currently held by requests that haven't finished yet. Wait for them to finish and try again, or add credits to raise your limit.`
        : baseMessage;
    throw new OpenRouterHttpError(
      message,
      response.status,
      parseRetryAfterMs(readRetryAfterHeader(response)),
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
  baseUrl?: string;
  model: string;
  input: LlmChatInput;
  providerRouting?: OpenRouterProviderRouting;
  customFetch?: CustomFetch;
};

export async function* openrouterStreamChat({
  apiKey,
  baseUrl,
  model,
  input,
  providerRouting,
  customFetch,
}: OpenRouterStreamChatArgs): AsyncGenerator<LlmStreamEvent> {
  const client = createClient(apiKey, customFetch, baseUrl);
  const extraBody = hasProviderRouting(providerRouting)
    ? { provider: providerRouting }
    : undefined;
  yield* openaiCompatibleStreamChat(client, model, input, extraBody);
}
