import { fetch } from "@tauri-apps/plugin-http";
import type { OpenRouterProviderRouting } from "@voquill/types";
import { openrouterTranscribeAudio } from "@voquill/voice-ai";
import {
  assertOpenRouterHttpsUrl,
  buildOpenAICompatibleUrl,
  isOpenRouterBaseUrl,
} from "./openai-compatible.utils";
import { normalizeOpenRouterProviderRouting } from "./openrouter-routing.utils";

export type OpenAICompatibleTranscriptionArgs = {
  baseUrl: string;
  model: string;
  apiKey?: string;
  blob: ArrayBuffer;
  ext: string;
  prompt?: string;
  language?: string;
  providerRouting?: OpenRouterProviderRouting;
  signal?: AbortSignal;
};

export type OpenAICompatibleTranscribeAudioOutput = {
  text: string;
};

export const openaiCompatibleTranscribeAudio = async ({
  baseUrl,
  model,
  apiKey,
  blob,
  ext,
  prompt,
  language,
  providerRouting,
  signal,
}: OpenAICompatibleTranscriptionArgs): Promise<OpenAICompatibleTranscribeAudioOutput> => {
  const url = baseUrl.replace(/\/$/, "");
  assertOpenRouterHttpsUrl(url);

  if (isOpenRouterBaseUrl(url)) {
    return openrouterTranscribeAudio({
      apiKey: apiKey ?? "",
      baseUrl: buildOpenAICompatibleUrl(url, true),
      model,
      blob,
      ext,
      prompt,
      language,
      providerRouting: normalizeOpenRouterProviderRouting(providerRouting),
      signal,
      customFetch: fetch,
    });
  }

  const headers: Record<string, string> = {};
  if (apiKey) {
    headers["Authorization"] = `Bearer ${apiKey}`;
  }

  const formData = new FormData();
  const file = new Blob([blob], { type: `audio/${ext}` });
  formData.append("file", file, `audio.${ext}`);
  formData.append("model", model);
  if (prompt) {
    formData.append("prompt", prompt);
  }
  if (language && language !== "auto") {
    formData.append("language", language);
  }

  const response = await fetch(`${url}/audio/transcriptions`, {
    method: "POST",
    body: formData,
    headers,
    signal,
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => "Unknown error");
    throw new Error(
      `OpenAI Compatible transcription failed: ${response.status} - ${errorText}`,
    );
  }

  const data = (await response.json()) as { text?: string };

  if (!data.text) {
    throw new Error("Transcription failed: no text in response");
  }

  return { text: data.text };
};
