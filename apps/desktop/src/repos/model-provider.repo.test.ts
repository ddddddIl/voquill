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
});
