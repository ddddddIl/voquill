import { OPENROUTER_APP_NAME, OPENROUTER_APP_URL } from "@voquill/voice-ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const tauriFetch = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/plugin-http", () => ({ fetch: tauriFetch }));

import { OpenRouterModelProviderRepo } from "./model-provider.repo";

const apiKey = "sk-or-test";

const PRIMARY_URL =
  "https://openrouter.ai/api/v1/models?output_modalities=transcription";
const SECONDARY_URL =
  "https://openrouter.ai/api/v1/audio/transcriptions/models";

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

const errorResponse = (status = 500) => ({
  ok: false,
  status,
  json: async () => ({}),
});

const baseHeaders = {
  "HTTP-Referer": OPENROUTER_APP_URL,
  "X-Title": OPENROUTER_APP_NAME,
};

const authHeaders = {
  headers: { ...baseHeaders, Authorization: `Bearer ${apiKey}` },
};

const noAuthHeaders = { headers: baseHeaders };

describe("OpenRouterModelProviderRepo", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    tauriFetch.mockReset();
    vi.restoreAllMocks();
  });

  it("supports transcription models", () => {
    expect(
      new OpenRouterModelProviderRepo().supportsTranscriptionModels(),
    ).toBe(true);
  });

  it("requests the transcription endpoint and returns all valid models, deduped and sorted", async () => {
    tauriFetch.mockResolvedValue(
      okResponse({
        data: [
          { id: "microsoft/mai-transcribe-2.5" },
          { id: "fish-audio/transcribe-2-pro:free" },
          { id: "deepgram/nova-3" },
          { id: "deepgram/nova-3" },
          { id: "  openai/whisper-1  " },
          { id: "google/chirp-3" },
          null,
          "not-an-object",
          42,
          { id: 123 },
          { id: "" },
          { id: "   " },
          {},
        ],
      }),
    );

    const models =
      await new OpenRouterModelProviderRepo().getTranscriptionModels({
        apiKey,
      });

    expect(models).toEqual([
      "deepgram/nova-3",
      "fish-audio/transcribe-2-pro:free",
      "google/chirp-3",
      "microsoft/mai-transcribe-2.5",
      "openai/whisper-1",
    ]);
    expect(tauriFetch).toHaveBeenCalledTimes(1);
    expect(tauriFetch).toHaveBeenCalledWith(PRIMARY_URL, authHeaders);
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
    expect(tauriFetch).toHaveBeenCalledWith(PRIMARY_URL, noAuthHeaders);
  });

  it("falls back to the audio transcription endpoint when the primary endpoint returns non-2xx", async () => {
    tauriFetch.mockResolvedValueOnce(errorResponse(503)).mockResolvedValueOnce(
      okResponse({
        data: [
          { id: "deepgram/nova-3" },
          { id: "microsoft/mai-transcribe-2.5" },
        ],
      }),
    );

    const models =
      await new OpenRouterModelProviderRepo().getTranscriptionModels({
        apiKey,
      });

    expect(models).toEqual(["deepgram/nova-3", "microsoft/mai-transcribe-2.5"]);
    expect(tauriFetch).toHaveBeenCalledTimes(2);
    expect(tauriFetch).toHaveBeenNthCalledWith(1, PRIMARY_URL, authHeaders);
    expect(tauriFetch).toHaveBeenNthCalledWith(2, SECONDARY_URL, authHeaders);
  });

  it("falls back to the audio transcription endpoint when the primary request fails", async () => {
    tauriFetch
      .mockRejectedValueOnce(new Error("network error"))
      .mockResolvedValueOnce(
        okResponse({
          data: [{ id: "fish-audio/transcribe-2-pro:free" }],
        }),
      );

    const models =
      await new OpenRouterModelProviderRepo().getTranscriptionModels({
        apiKey,
      });

    expect(models).toEqual(["fish-audio/transcribe-2-pro:free"]);
    expect(tauriFetch).toHaveBeenCalledTimes(2);
    expect(tauriFetch).toHaveBeenNthCalledWith(1, PRIMARY_URL, authHeaders);
    expect(tauriFetch).toHaveBeenNthCalledWith(2, SECONDARY_URL, authHeaders);
  });

  it("falls back to the audio transcription endpoint when the primary endpoint returns an empty list", async () => {
    tauriFetch
      .mockResolvedValueOnce(okResponse({ data: [] }))
      .mockResolvedValueOnce(
        okResponse({
          data: [{ id: "deepgram/nova-3" }],
        }),
      );

    const models =
      await new OpenRouterModelProviderRepo().getTranscriptionModels({
        apiKey,
      });

    expect(models).toEqual(["deepgram/nova-3"]);
    expect(tauriFetch).toHaveBeenCalledTimes(2);
    expect(tauriFetch).toHaveBeenNthCalledWith(1, PRIMARY_URL, authHeaders);
    expect(tauriFetch).toHaveBeenNthCalledWith(2, SECONDARY_URL, authHeaders);
  });

  it("falls back to the audio transcription endpoint when the primary response is invalid JSON", async () => {
    tauriFetch
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError("Unexpected token");
        },
      })
      .mockResolvedValueOnce(
        okResponse({
          data: [{ id: "deepgram/nova-3" }],
        }),
      );

    const models =
      await new OpenRouterModelProviderRepo().getTranscriptionModels({
        apiKey,
      });

    expect(models).toEqual(["deepgram/nova-3"]);
    expect(tauriFetch).toHaveBeenCalledTimes(2);
    expect(tauriFetch).toHaveBeenNthCalledWith(1, PRIMARY_URL, authHeaders);
    expect(tauriFetch).toHaveBeenNthCalledWith(2, SECONDARY_URL, authHeaders);
  });

  it("falls back to the audio transcription endpoint when the primary data is malformed", async () => {
    tauriFetch
      .mockResolvedValueOnce(okResponse({ data: "not-an-array" }))
      .mockResolvedValueOnce(
        okResponse({
          data: [{ id: "microsoft/mai-transcribe-2.5" }],
        }),
      );

    const models =
      await new OpenRouterModelProviderRepo().getTranscriptionModels({
        apiKey,
      });

    expect(models).toEqual(["microsoft/mai-transcribe-2.5"]);
    expect(tauriFetch).toHaveBeenCalledTimes(2);
    expect(tauriFetch).toHaveBeenNthCalledWith(1, PRIMARY_URL, authHeaders);
    expect(tauriFetch).toHaveBeenNthCalledWith(2, SECONDARY_URL, authHeaders);
  });

  it("falls back to the audio transcription endpoint when the primary endpoint returns no valid models", async () => {
    tauriFetch
      .mockResolvedValueOnce(
        okResponse({
          data: [null, "not-an-object", { id: 123 }, { id: "" }],
        }),
      )
      .mockResolvedValueOnce(
        okResponse({
          data: [{ id: "deepgram/nova-3" }],
        }),
      );

    const models =
      await new OpenRouterModelProviderRepo().getTranscriptionModels({
        apiKey,
      });

    expect(models).toEqual(["deepgram/nova-3"]);
    expect(tauriFetch).toHaveBeenCalledTimes(2);
    expect(tauriFetch).toHaveBeenNthCalledWith(1, PRIMARY_URL, authHeaders);
    expect(tauriFetch).toHaveBeenNthCalledWith(2, SECONDARY_URL, authHeaders);
  });

  it("falls back to the audio transcription endpoint without an api key and omits the authorization header", async () => {
    tauriFetch.mockResolvedValueOnce(errorResponse(500)).mockResolvedValueOnce(
      okResponse({
        data: [{ id: "deepgram/nova-3" }],
      }),
    );

    const models =
      await new OpenRouterModelProviderRepo().getTranscriptionModels({});

    expect(models).toEqual(["deepgram/nova-3"]);
    expect(tauriFetch).toHaveBeenCalledTimes(2);
    expect(tauriFetch).toHaveBeenNthCalledWith(1, PRIMARY_URL, noAuthHeaders);
    expect(tauriFetch).toHaveBeenNthCalledWith(2, SECONDARY_URL, noAuthHeaders);
  });

  it("throws when both endpoints fail instead of masking the outage", async () => {
    tauriFetch.mockResolvedValue(errorResponse(500));

    await expect(
      new OpenRouterModelProviderRepo().getTranscriptionModels({ apiKey }),
    ).rejects.toThrow(
      `Failed to fetch OpenRouter transcription models: ${PRIMARY_URL}: HTTP 500; ${SECONDARY_URL}: HTTP 500`,
    );

    expect(tauriFetch).toHaveBeenCalledTimes(2);
    expect(tauriFetch).toHaveBeenNthCalledWith(1, PRIMARY_URL, authHeaders);
    expect(tauriFetch).toHaveBeenNthCalledWith(2, SECONDARY_URL, authHeaders);
    expect(console.warn).toHaveBeenCalledTimes(2);
    expect(console.error).toHaveBeenCalledTimes(1);
  });

  it("throws when both requests fail with network errors", async () => {
    tauriFetch.mockRejectedValue(new Error("network error"));

    await expect(
      new OpenRouterModelProviderRepo().getTranscriptionModels({ apiKey }),
    ).rejects.toThrow(
      `Failed to fetch OpenRouter transcription models: ${PRIMARY_URL}: network error; ${SECONDARY_URL}: network error`,
    );

    expect(tauriFetch).toHaveBeenCalledTimes(2);
    expect(tauriFetch).toHaveBeenNthCalledWith(1, PRIMARY_URL, authHeaders);
    expect(tauriFetch).toHaveBeenNthCalledWith(2, SECONDARY_URL, authHeaders);
  });

  it("falls back to default models when both endpoints return no valid models", async () => {
    tauriFetch.mockResolvedValue(
      okResponse({
        data: [null, "not-an-object", 42, { id: 123 }, { id: "" }, { id: " " }],
      }),
    );

    const models =
      await new OpenRouterModelProviderRepo().getTranscriptionModels({
        apiKey,
      });

    expect(models).toEqual(FALLBACK);
    expect(tauriFetch).toHaveBeenCalledTimes(2);
  });

  it("throws when the primary fails and the secondary response is invalid JSON", async () => {
    tauriFetch
      .mockResolvedValueOnce(errorResponse(500))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError("Unexpected token");
        },
      });

    await expect(
      new OpenRouterModelProviderRepo().getTranscriptionModels({ apiKey }),
    ).rejects.toThrow(
      `Failed to fetch OpenRouter transcription models: ${PRIMARY_URL}: HTTP 500; ${SECONDARY_URL}: invalid JSON response`,
    );

    expect(tauriFetch).toHaveBeenCalledTimes(2);
  });

  it("throws when both endpoints return an unexpected response shape", async () => {
    tauriFetch
      .mockResolvedValueOnce(okResponse({ data: "not-an-array" }))
      .mockResolvedValueOnce(okResponse({ data: { id: "deepgram/nova-3" } }));

    await expect(
      new OpenRouterModelProviderRepo().getTranscriptionModels({ apiKey }),
    ).rejects.toThrow(
      `Failed to fetch OpenRouter transcription models: ${PRIMARY_URL}: unexpected response format; ${SECONDARY_URL}: unexpected response format`,
    );

    expect(tauriFetch).toHaveBeenCalledTimes(2);
  });

  it("falls back to default models when the secondary data is not an array", async () => {
    tauriFetch
      .mockResolvedValueOnce(okResponse({ data: [] }))
      .mockResolvedValueOnce(okResponse({ data: { id: "deepgram/nova-3" } }));

    const models =
      await new OpenRouterModelProviderRepo().getTranscriptionModels({
        apiKey,
      });

    expect(models).toEqual(FALLBACK);
    expect(tauriFetch).toHaveBeenCalledTimes(2);
  });

  it("trims surrounding whitespace from the api key before building the authorization header", async () => {
    tauriFetch.mockResolvedValue(
      okResponse({ data: [{ id: "deepgram/nova-3" }] }),
    );

    const models =
      await new OpenRouterModelProviderRepo().getTranscriptionModels({
        apiKey: `  ${apiKey}  `,
      });

    expect(models).toEqual(["deepgram/nova-3"]);
    expect(tauriFetch).toHaveBeenCalledTimes(1);
    expect(tauriFetch).toHaveBeenCalledWith(PRIMARY_URL, authHeaders);
  });

  it("omits the authorization header when the api key is whitespace only", async () => {
    tauriFetch.mockResolvedValue(
      okResponse({ data: [{ id: "deepgram/nova-3" }] }),
    );

    const models =
      await new OpenRouterModelProviderRepo().getTranscriptionModels({
        apiKey: "   ",
      });

    expect(models).toEqual(["deepgram/nova-3"]);
    expect(tauriFetch).toHaveBeenCalledTimes(1);
    expect(tauriFetch).toHaveBeenCalledWith(PRIMARY_URL, noAuthHeaders);
  });
});
