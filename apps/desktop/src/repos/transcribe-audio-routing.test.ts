import type { OpenRouterProviderRouting } from "@voquill/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_APP_STATE } from "../state/app.state";
import { setAppState } from "../store";
import { normalizeOpenRouterProviderRouting } from "../utils/openrouter-routing.utils";
import type { ApiTranscriptionPrefs } from "../utils/user.utils";
import { getTranscribeAudioRepo } from ".";
import {
  BaseTranscribeAudioRepo,
  GroqTranscribeAudioRepo,
  OpenRouterTranscribeAudioRepo,
  UnsupportedTranscribeAudioRepo,
} from "./transcribe-audio.repo";

const tauriFetch = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/plugin-http", () => ({ fetch: tauriFetch }));

const apiPrefs = (
  provider: ApiTranscriptionPrefs["provider"],
): ApiTranscriptionPrefs => ({
  mode: "api",
  provider,
  apiKeyId: "key",
  apiKeyValue: "",
  transcriptionModel: null,
  warnings: [],
});

const openRouterPrefs = (
  apiKeyId = "openrouter-key",
): ApiTranscriptionPrefs => ({
  ...apiPrefs("openrouter"),
  apiKeyId,
  apiKeyValue: "or-key",
});

const mockTranscriptionResponse = (text = "hello") => {
  tauriFetch.mockResolvedValue(
    new Response(JSON.stringify({ text }), { status: 200 }),
  );
};

const transcribeOnce = (repo: BaseTranscribeAudioRepo) =>
  repo.transcribeAudio({
    samples: new Float32Array(16_000),
    sampleRate: 16_000,
  });

const getRequestBody = (callIndex = 0): Record<string, unknown> => {
  const [, init] = tauriFetch.mock.calls[callIndex] ?? [];
  return JSON.parse(String((init as RequestInit | undefined)?.body));
};

beforeEach(() => {
  setAppState(structuredClone(INITIAL_APP_STATE), true);
  tauriFetch.mockReset();
});

describe("normalizeOpenRouterProviderRouting", () => {
  it("defaults to denying data collection with zdr off", () => {
    expect(normalizeOpenRouterProviderRouting()).toEqual({
      allow_fallbacks: true,
      data_collection: "deny",
      zdr: false,
    });
    expect(normalizeOpenRouterProviderRouting(null)).toEqual({
      allow_fallbacks: true,
      data_collection: "deny",
      zdr: false,
    });
    expect(normalizeOpenRouterProviderRouting({ order: ["openai"] })).toEqual({
      order: ["openai"],
      allow_fallbacks: true,
      data_collection: "deny",
      zdr: false,
    });
  });

  it("keeps user selected order, allow and true values", () => {
    const routing: OpenRouterProviderRouting = {
      order: ["anthropic", "openai"],
      only: ["anthropic"],
      ignore: ["deepinfra"],
      allow_fallbacks: false,
      data_collection: "allow",
      zdr: true,
    };

    expect(normalizeOpenRouterProviderRouting(routing)).toEqual(routing);
  });
});

describe("getTranscribeAudioRepo", () => {
  it("refuses a provider that cannot transcribe instead of sending the audio elsewhere", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { repo, warnings } = getTranscribeAudioRepo(apiPrefs("ollama"));

    expect(repo).toBeInstanceOf(UnsupportedTranscribeAudioRepo);
    expect(warnings).toContain(
      "ollama does not support transcription; choose a transcription provider.",
    );
    await expect(
      repo.transcribeAudio({
        samples: new Float32Array(16_000).fill(0.1),
        sampleRate: 16_000,
      }),
    ).rejects.toThrow("ollama can't transcribe audio");
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it.each([
    "claude",
    "deepseek",
    "cerebras",
    "cheaperinference",
    "openllm",
    "atlascloud",
  ] as const)("refuses %s too", (provider) => {
    expect(getTranscribeAudioRepo(apiPrefs(provider)).repo).toBeInstanceOf(
      UnsupportedTranscribeAudioRepo,
    );
  });

  it("still uses Groq when Groq is chosen", () => {
    expect(getTranscribeAudioRepo(apiPrefs("groq")).repo).toBeInstanceOf(
      GroqTranscribeAudioRepo,
    );
  });

  it("uses OpenRouter when OpenRouter is chosen", () => {
    expect(getTranscribeAudioRepo(apiPrefs("openrouter")).repo).toBeInstanceOf(
      OpenRouterTranscribeAudioRepo,
    );
  });

  it("sends default private routing for OpenRouter transcription", async () => {
    mockTranscriptionResponse();
    const { repo } = getTranscribeAudioRepo(openRouterPrefs());

    const result = await transcribeOnce(repo);

    expect(result.text).toBe("hello");
    expect(getRequestBody().provider).toEqual({
      allow_fallbacks: true,
      data_collection: "deny",
      zdr: false,
    });
  });

  it("sends saved OpenRouter routing for transcription", async () => {
    mockTranscriptionResponse();
    const state = structuredClone(INITIAL_APP_STATE);
    state.apiKeyById["openrouter-key"] = {
      id: "openrouter-key",
      name: "OpenRouter",
      provider: "openrouter",
      createdAt: "2026-12-20T00:00:00.000Z",
      keyFull: "or-key",
      openRouterConfig: {
        providerRouting: {
          order: ["anthropic"],
          data_collection: "allow",
          zdr: true,
        },
      },
    };
    setAppState(state, true);

    const { repo } = getTranscribeAudioRepo(openRouterPrefs());

    await transcribeOnce(repo);

    expect(getRequestBody().provider).toEqual({
      order: ["anthropic"],
      allow_fallbacks: true,
      data_collection: "allow",
      zdr: true,
    });
  });
});

describe("OpenRouterTranscribeAudioRepo", () => {
  it("passes providerRouting through to openrouterTranscribeAudio", async () => {
    mockTranscriptionResponse("transcribed");
    const providerRouting: OpenRouterProviderRouting = {
      order: ["openai", "anthropic"],
      allow_fallbacks: false,
      data_collection: "deny",
      zdr: true,
    };
    const repo = new OpenRouterTranscribeAudioRepo(
      "or-key",
      null,
      providerRouting,
    );

    const result = await transcribeOnce(repo);

    expect(result.text).toBe("transcribed");
    expect(getRequestBody().provider).toEqual(providerRouting);
  });
});
