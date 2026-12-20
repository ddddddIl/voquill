import { fetch } from "@tauri-apps/plugin-http";
import {
  buildOpenAICompatibleUrl,
  isOpenRouterBaseUrl,
} from "./openai-compatible.utils";

export type OpenAICompatibleTranscriptionArgs = {
  baseUrl: string;
  model: string;
  apiKey?: string;
  blob: ArrayBuffer;
  ext: string;
  prompt?: string;
  language?: string;
};

export type OpenAICompatibleTranscribeAudioOutput = {
  text: string;
};

const arrayBufferToBase64 = (buffer: ArrayBuffer): string => {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";

  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(offset, offset + chunkSize),
    );
  }

  return btoa(binary);
};

export const openaiCompatibleTranscribeAudio = async ({
  baseUrl,
  model,
  apiKey,
  blob,
  ext,
  prompt,
  language,
}: OpenAICompatibleTranscriptionArgs): Promise<OpenAICompatibleTranscribeAudioOutput> => {
  const url = baseUrl.replace(/\/$/, "");

  const headers: Record<string, string> = {};
  if (apiKey) {
    headers["Authorization"] = `Bearer ${apiKey}`;
  }

  let response: Response;

  if (isOpenRouterBaseUrl(url)) {
    const openRouterUrl = buildOpenAICompatibleUrl(url, true);
    headers["Content-Type"] = "application/json";

    const payload: Record<string, unknown> = {
      model,
      input_audio: {
        data: arrayBufferToBase64(blob),
        format: ext,
      },
    };

    if (language && language !== "auto") {
      payload.language = language;
    }
    if (prompt) {
      payload.prompt = prompt;
    }

    response = await fetch(`${openRouterUrl}/audio/transcriptions`, {
      method: "POST",
      body: JSON.stringify(payload),
      headers,
    });
  } else {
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

    response = await fetch(`${url}/audio/transcriptions`, {
      method: "POST",
      body: formData,
      headers,
    });
  }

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
