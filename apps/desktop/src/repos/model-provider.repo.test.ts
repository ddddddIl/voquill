import { afterEach, describe, expect, it, vi } from "vitest";

const tauriFetch = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/plugin-http", () => ({ fetch: tauriFetch }));

import { OpenRouterModelProviderRepo } from "./model-provider.repo";

const FALLBACK = [
  "microsoft/mai-transcribe-2.5",
  "openai/gpt-4o-mini-transcribe",
  "openai/gpt-4o-transcribe",
  "openai/whisper-1",
];

const okResponse = (body: unknown) => ({
  ok: true,
  status: 200,
  json: async () => body,
});

describe("OpenRouterModelProviderRepo", () => {
  afterEach(() => {
    tauriFetch.mockReset();
  });

  it("supports transcription models", () => {
    expect(
      new OpenRouterModelProviderRepo().supportsTranscriptionModels(),
    ).toBe(true);
  });

  it("filters audio and transcription models, dedupes and sorts them", async () => {
    tauriFetch.mockResolvedValue(
      okResponse({
        data: [
          { id: "openai/gpt-4o", architecture: { input_modalities: ["text"] } },
          {
            id: "google/gemini-2.5-flash",
            architecture: { input_modalities: ["text", "audio"] },
          },
          { id: "openai/whisper-large-v3" },
          { id: "microsoft/mai-transcribe-2.5" },
          { id: "openai/gpt-4o-mini-transcribe" },
          { id: "openai/gpt-4o-mini-transcribe" },
          { id: "acme/stt-v1" },
          { id: "acme/distill-text" },
        ],
      }),
    );

    const models =
      await new OpenRouterModelProviderRepo().getTranscriptionModels({
        apiKey: "sk-or-test",
      });

    expect(models).toEqual([
      "acme/stt-v1",
      "google/gemini-2.5-flash",
      "microsoft/mai-transcribe-2.5",
      "openai/gpt-4o-mini-transcribe",
      "openai/whisper-large-v3",
    ]);
    expect(tauriFetch).toHaveBeenCalledWith(
      "https://openrouter.ai/api/v1/models",
      { headers: { Authorization: "Bearer sk-or-test" } },
    );
  });

  it("works without an api key and omits the authorization header", async () => {
    tauriFetch.mockResolvedValue(
      okResponse({
        data: [{ id: "openai/gpt-4o-transcribe" }],
      }),
    );

    const models =
      await new OpenRouterModelProviderRepo().getTranscriptionModels({});

    expect(models).toEqual(["openai/gpt-4o-transcribe"]);
    expect(tauriFetch).toHaveBeenCalledWith(
      "https://openrouter.ai/api/v1/models",
      { headers: {} },
    );
  });

  it("falls back to known models when the response is not ok", async () => {
    tauriFetch.mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({}),
    });

    const models =
      await new OpenRouterModelProviderRepo().getTranscriptionModels({
        apiKey: "sk-or-test",
      });

    expect(models).toEqual(FALLBACK);
  });

  it("falls back to known models when the request fails", async () => {
    tauriFetch.mockRejectedValue(new Error("network error"));

    const models =
      await new OpenRouterModelProviderRepo().getTranscriptionModels({
        apiKey: "sk-or-test",
      });

    expect(models).toEqual(FALLBACK);
  });

  it("falls back when the api returns no transcription models", async () => {
    tauriFetch.mockResolvedValue(
      okResponse({
        data: [
          { id: "openai/gpt-4o", architecture: { input_modalities: ["text"] } },
        ],
      }),
    );

    const models =
      await new OpenRouterModelProviderRepo().getTranscriptionModels({
        apiKey: "sk-or-test",
      });

    expect(models).toEqual(FALLBACK);
  });

  it("falls back when the api returns no data", async () => {
    tauriFetch.mockResolvedValue(okResponse({}));

    const models =
      await new OpenRouterModelProviderRepo().getTranscriptionModels({
        apiKey: "sk-or-test",
      });

    expect(models).toEqual(FALLBACK);
  });

  it("does not match non-transcription models containing stt-like substrings", async () => {
    tauriFetch.mockResolvedValue(
      okResponse({
        data: [
          { id: "acme/postt-processor" },
          { id: "acme/assistant-chat" },
          { id: "acme/tts-1" },
          {
            id: "acme/postt-tts",
            architecture: { input_modalities: ["text"] },
          },
        ],
      }),
    );

    const models =
      await new OpenRouterModelProviderRepo().getTranscriptionModels({
        apiKey: "sk-or-test",
      });

    expect(models).toEqual(FALLBACK);
  });

  it("matches mixed-case ids and Audio modalities", async () => {
    tauriFetch.mockResolvedValue(
      okResponse({
        data: [
          { id: "ACME/STT-V2" },
          {
            id: "Google/Gemini-2.5-Flash",
            architecture: { input_modalities: ["Text", "Audio"] },
          },
          { id: "Acme/Whisper-Large-V3" },
        ],
      }),
    );

    const models =
      await new OpenRouterModelProviderRepo().getTranscriptionModels({
        apiKey: "sk-or-test",
      });

    expect(models).toEqual([
      "ACME/STT-V2",
      "Acme/Whisper-Large-V3",
      "Google/Gemini-2.5-Flash",
    ]);
  });

  it("falls back when data is not an array", async () => {
    tauriFetch.mockResolvedValue(okResponse({ data: "not-an-array" }));

    const models =
      await new OpenRouterModelProviderRepo().getTranscriptionModels({
        apiKey: "sk-or-test",
      });

    expect(models).toEqual(FALLBACK);
  });

  it("skips malformed entries instead of discarding the whole batch", async () => {
    tauriFetch.mockResolvedValue(
      okResponse({
        data: [
          null,
          "not-an-object",
          42,
          { id: 123 },
          {
            id: "acme/bad-modalities",
            architecture: { input_modalities: "audio" },
          },
          {
            id: "acme/invalid-modality-items",
            architecture: { input_modalities: [null, 5] },
          },
          { id: "acme/no-architecture" },
          { id: "openai/whisper-1" },
          {
            id: "google/gemini-2.5-flash",
            architecture: { input_modalities: ["text", "audio"] },
          },
        ],
      }),
    );

    const models =
      await new OpenRouterModelProviderRepo().getTranscriptionModels({
        apiKey: "sk-or-test",
      });

    expect(models).toEqual(["google/gemini-2.5-flash", "openai/whisper-1"]);
  });

  it("falls back when reading the response body fails", async () => {
    tauriFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError("Unexpected token");
      },
    });

    const models =
      await new OpenRouterModelProviderRepo().getTranscriptionModels({
        apiKey: "sk-or-test",
      });

    expect(models).toEqual(FALLBACK);
  });
});
