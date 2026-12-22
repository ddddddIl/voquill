import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const tauriFetch = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/plugin-http", () => ({ fetch: tauriFetch }));

import { OPENROUTER_APP_NAME, OPENROUTER_APP_URL } from "@voquill/voice-ai";
import { openaiCompatibleTranscribeAudio } from "./openai-compatible-transcribe.utils";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

const createAudio = (length: number): ArrayBuffer => {
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    bytes[i] = i % 256;
  }
  return bytes.buffer;
};

describe("openaiCompatibleTranscribeAudio", () => {
  beforeEach(() => {
    tauriFetch.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("OpenRouter", () => {
    it("sends JSON with base64 audio and auth header", async () => {
      tauriFetch.mockResolvedValueOnce(jsonResponse({ text: "hello" }));
      const blob = createAudio(1024);

      const result = await openaiCompatibleTranscribeAudio({
        baseUrl: "https://openrouter.ai/api/v1",
        model: "openai/whisper-large-v3",
        apiKey: "or-key",
        blob,
        ext: "wav",
        prompt: "vocab",
        language: "en",
      });

      expect(result).toEqual({ text: "hello" });
      const [url, init] = tauriFetch.mock.calls[0];
      expect(url).toBe("https://openrouter.ai/api/v1/audio/transcriptions");
      expect(init.method).toBe("POST");
      expect(init.headers).toEqual({
        Authorization: "Bearer or-key",
        "Content-Type": "application/json",
        "HTTP-Referer": OPENROUTER_APP_URL,
        "X-Title": OPENROUTER_APP_NAME,
      });
      expect(JSON.parse(init.body)).toEqual({
        model: "openai/whisper-large-v3",
        input_audio: {
          data: Buffer.from(blob).toString("base64"),
          format: "wav",
        },
        language: "en",
        prompt: "vocab",
        provider: {
          allow_fallbacks: true,
          data_collection: "deny",
          zdr: false,
        },
      });
    });

    it("forwards provider routing preferences", async () => {
      tauriFetch.mockResolvedValueOnce(jsonResponse({ text: "hello" }));
      const providerRouting = {
        order: ["anthropic"],
        data_collection: "allow" as const,
        zdr: true,
      };

      await openaiCompatibleTranscribeAudio({
        baseUrl: "https://openrouter.ai/api/v1",
        model: "openai/whisper-large-v3",
        blob: createAudio(8),
        ext: "wav",
        providerRouting,
      });

      const payload = JSON.parse(tauriFetch.mock.calls[0][1].body);
      expect(payload.provider).toEqual({
        order: ["anthropic"],
        allow_fallbacks: true,
        data_collection: "allow",
        zdr: true,
      });
    });

    it("forwards the abort signal to fetch", async () => {
      tauriFetch.mockResolvedValueOnce(jsonResponse({ text: "hello" }));
      const controller = new AbortController();

      await openaiCompatibleTranscribeAudio({
        baseUrl: "https://openrouter.ai/api/v1",
        model: "openai/whisper-large-v3",
        blob: createAudio(8),
        ext: "wav",
        signal: controller.signal,
      });

      expect(tauriFetch.mock.calls[0][1].signal).toBe(controller.signal);
    });

    it("aborts the underlying fetch when the signal cancels", async () => {
      const controller = new AbortController();
      tauriFetch.mockImplementation(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init.signal?.addEventListener("abort", () =>
              reject(new Error("aborted")),
            );
          }),
      );

      const pending = openaiCompatibleTranscribeAudio({
        baseUrl: "https://openrouter.ai/api/v1",
        model: "openai/whisper-large-v3",
        blob: createAudio(8),
        ext: "wav",
        signal: controller.signal,
      });
      controller.abort();

      await expect(pending).rejects.toThrow("aborted");
    });

    it("rejects plaintext http OpenRouter urls without sending data", async () => {
      for (const baseUrl of [
        "http://openrouter.ai",
        "http://api.openrouter.ai/api/v1",
      ]) {
        await expect(
          openaiCompatibleTranscribeAudio({
            baseUrl,
            model: "openai/whisper-large-v3",
            apiKey: "or-key",
            blob: createAudio(8),
            ext: "wav",
          }),
        ).rejects.toThrow(/HTTPS/);
      }
      expect(tauriFetch).not.toHaveBeenCalled();
    });

    it("omits empty prompt and auto/empty language", async () => {
      tauriFetch.mockResolvedValueOnce(jsonResponse({ text: "bonjour" }));
      const blob = createAudio(8);

      await openaiCompatibleTranscribeAudio({
        baseUrl: "https://openrouter.ai/",
        model: "openai/whisper-large-v3",
        blob,
        ext: "wav",
        language: "auto",
      });

      const [url, init] = tauriFetch.mock.calls[0];
      expect(url).toBe("https://openrouter.ai/api/v1/audio/transcriptions");
      expect(init.headers).toEqual({
        "Content-Type": "application/json",
        "HTTP-Referer": OPENROUTER_APP_URL,
        "X-Title": OPENROUTER_APP_NAME,
      });
      expect(JSON.parse(init.body)).toEqual({
        model: "openai/whisper-large-v3",
        input_audio: {
          data: Buffer.from(blob).toString("base64"),
          format: "wav",
        },
        provider: {
          allow_fallbacks: true,
          data_collection: "deny",
          zdr: false,
        },
      });
    });

    it("omits empty prompt and language strings", async () => {
      tauriFetch.mockResolvedValueOnce(jsonResponse({ text: "hola" }));
      const blob = createAudio(8);

      await openaiCompatibleTranscribeAudio({
        baseUrl: "https://openrouter.ai/",
        model: "openai/whisper-large-v3",
        blob,
        ext: "wav",
        prompt: "",
        language: "",
      });

      const [url, init] = tauriFetch.mock.calls[0];
      expect(url).toBe("https://openrouter.ai/api/v1/audio/transcriptions");
      const payload = JSON.parse(init.body);
      expect(payload).toEqual({
        model: "openai/whisper-large-v3",
        input_audio: {
          data: Buffer.from(blob).toString("base64"),
          format: "wav",
        },
        provider: {
          allow_fallbacks: true,
          data_collection: "deny",
          zdr: false,
        },
      });
      expect(payload).not.toHaveProperty("prompt");
      expect(payload).not.toHaveProperty("language");
    });

    it("normalizes ext, trims model and prompt, and ignores case-insensitive AUTO", async () => {
      tauriFetch.mockResolvedValueOnce(jsonResponse({ text: "ok" }));
      const blob = createAudio(8);

      await openaiCompatibleTranscribeAudio({
        baseUrl: "https://openrouter.ai/",
        model: "  openai/whisper-large-v3  ",
        blob,
        ext: ".WAV",
        prompt: "  vocab  ",
        language: "AUTO",
      });

      const payload = JSON.parse(tauriFetch.mock.calls[0][1].body);
      expect(payload).toEqual({
        model: "openai/whisper-large-v3",
        input_audio: {
          data: Buffer.from(blob).toString("base64"),
          format: "wav",
        },
        prompt: "vocab",
        provider: {
          allow_fallbacks: true,
          data_collection: "deny",
          zdr: false,
        },
      });
    });

    it("ignores whitespace-only prompt", async () => {
      tauriFetch.mockResolvedValueOnce(jsonResponse({ text: "ok" }));

      await openaiCompatibleTranscribeAudio({
        baseUrl: "https://openrouter.ai/api/v1",
        model: "openai/whisper-large-v3",
        blob: createAudio(8),
        ext: "wav",
        prompt: "   ",
      });

      const payload = JSON.parse(tauriFetch.mock.calls[0][1].body);
      expect(payload).not.toHaveProperty("prompt");
    });

    it("rejects null response body safely", async () => {
      tauriFetch.mockResolvedValueOnce(
        new Response("null", {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

      await expect(
        openaiCompatibleTranscribeAudio({
          baseUrl: "https://openrouter.ai/api/v1",
          model: "openai/whisper-large-v3",
          blob: createAudio(8),
          ext: "wav",
        }),
      ).rejects.toThrow("OpenRouter transcription response is missing text");
    });

    it("rejects invalid JSON response body", async () => {
      tauriFetch.mockResolvedValueOnce(
        new Response("not json", {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

      await expect(
        openaiCompatibleTranscribeAudio({
          baseUrl: "https://openrouter.ai/api/v1",
          model: "openai/whisper-large-v3",
          blob: createAudio(8),
          ext: "wav",
        }),
      ).rejects.toThrow("OpenRouter transcription returned invalid JSON");
    });

    it("encodes large buffers without overflowing the call stack", async () => {
      tauriFetch.mockResolvedValueOnce(jsonResponse({ text: "big" }));
      const blob = createAudio(512 * 1024);

      await openaiCompatibleTranscribeAudio({
        baseUrl: "https://openrouter.ai/api/v1",
        model: "openai/whisper-large-v3",
        blob,
        ext: "wav",
      });

      const [, init] = tauriFetch.mock.calls[0];
      const payload = JSON.parse(init.body);
      expect(payload.input_audio.data).toBe(
        Buffer.from(blob).toString("base64"),
      );
    });
  });

  describe("generic OpenAI compatible servers", () => {
    it("sends multipart form data", async () => {
      tauriFetch.mockResolvedValueOnce(jsonResponse({ text: "world" }));
      const blob = createAudio(16);

      const result = await openaiCompatibleTranscribeAudio({
        baseUrl: "http://127.0.0.1:8080/v1",
        model: "whisper-1",
        apiKey: "sk-key",
        blob,
        ext: "wav",
        prompt: "vocab",
        language: "en",
      });

      expect(result).toEqual({ text: "world" });
      const [url, init] = tauriFetch.mock.calls[0];
      expect(url).toBe("http://127.0.0.1:8080/v1/audio/transcriptions");
      expect(init.headers).toEqual({ Authorization: "Bearer sk-key" });
      expect(init.body).toBeInstanceOf(FormData);

      const formData = init.body as FormData;
      expect(formData.get("model")).toBe("whisper-1");
      expect(formData.get("prompt")).toBe("vocab");
      expect(formData.get("language")).toBe("en");
      const file = formData.get("file");
      expect(file).toBeInstanceOf(File);
      expect((file as File).name).toBe("audio.wav");
      expect((file as File).size).toBe(blob.byteLength);
    });

    it("omits empty prompt and auto language from form data", async () => {
      tauriFetch.mockResolvedValueOnce(jsonResponse({ text: "ok" }));

      await openaiCompatibleTranscribeAudio({
        baseUrl: "https://evil-openrouter.ai/api",
        model: "whisper-1",
        blob: createAudio(4),
        ext: "wav",
        language: "auto",
      });

      const formData = tauriFetch.mock.calls[0][1].body as FormData;
      expect(formData.has("prompt")).toBe(false);
      expect(formData.has("language")).toBe(false);
    });

    it("forwards the abort signal to fetch", async () => {
      tauriFetch.mockResolvedValueOnce(jsonResponse({ text: "ok" }));
      const controller = new AbortController();

      await openaiCompatibleTranscribeAudio({
        baseUrl: "http://127.0.0.1:8080/v1",
        model: "whisper-1",
        blob: createAudio(4),
        ext: "wav",
        signal: controller.signal,
      });

      expect(tauriFetch.mock.calls[0][1].signal).toBe(controller.signal);
    });
  });

  describe("error handling", () => {
    it("throws with status and response body for non-2xx responses", async () => {
      tauriFetch.mockResolvedValueOnce(
        new Response("invalid api key", { status: 401 }),
      );

      await expect(
        openaiCompatibleTranscribeAudio({
          baseUrl: "https://openrouter.ai/api/v1",
          model: "openai/whisper-large-v3",
          blob: createAudio(4),
          ext: "wav",
        }),
      ).rejects.toThrow(
        "OpenRouter transcription failed (401): invalid api key",
      );
    });

    it("throws when the response has no text", async () => {
      tauriFetch.mockResolvedValueOnce(jsonResponse({}));

      await expect(
        openaiCompatibleTranscribeAudio({
          baseUrl: "http://127.0.0.1:8080/v1",
          model: "whisper-1",
          blob: createAudio(4),
          ext: "wav",
        }),
      ).rejects.toThrow("Transcription failed: no text in response");
    });
  });
});
