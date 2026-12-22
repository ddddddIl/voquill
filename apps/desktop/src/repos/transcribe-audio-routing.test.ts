import type { OpenRouterProviderRouting } from "@voquill/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_APP_STATE } from "../state/app.state";
import { getAppState, setAppState } from "../store";
import { normalizeOpenRouterProviderRouting } from "../utils/openrouter-routing.utils";
import type { ApiTranscriptionPrefs } from "../utils/user.utils";
import { getTranscribeAudioRepo } from ".";
import {
  BaseTranscribeAudioRepo,
  GroqTranscribeAudioRepo,
  OpenAICompatibleTranscribeAudioRepo,
  OpenRouterTranscribeAudioRepo,
  UnsupportedTranscribeAudioRepo,
} from "./transcribe-audio.repo";

const tauriFetch = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/plugin-http", () => ({ fetch: tauriFetch }));
vi.mock("../utils/log.utils", () => ({
  getLogger: () => ({
    info: () => {},
    warning: () => {},
    error: () => {},
    verbose: () => {},
    stopwatch: async <T>(_label: string, fn: () => Promise<T>) => fn(),
  }),
}));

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

const createLongSamples = (durationSec: number, sampleRate = 16_000) =>
  new Float32Array(durationSec * sampleRate);

const configureLocalTranscription = (settings: {
  concurrency?: number;
  maxSegmentSeconds?: number;
  maxAttempts?: number;
}) => {
  const state = structuredClone(getAppState());
  if (settings.concurrency !== undefined) {
    state.local.transcriptionConcurrency = settings.concurrency;
  }
  if (settings.maxSegmentSeconds !== undefined) {
    state.local.transcriptionMaxSegmentSeconds = settings.maxSegmentSeconds;
  }
  if (settings.maxAttempts !== undefined) {
    state.local.transcriptionMaxAttempts = settings.maxAttempts;
  }
  setAppState(state, true);
};

const mockTrackingTranscriptionFetch = () => {
  let requestCount = 0;
  let inFlight = 0;
  let peakConcurrency = 0;

  tauriFetch.mockImplementation(async () => {
    requestCount += 1;
    inFlight += 1;
    peakConcurrency = Math.max(peakConcurrency, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 5));
    inFlight -= 1;
    return new Response(JSON.stringify({ text: "hello" }), { status: 200 });
  });

  return {
    getRequestCount: () => requestCount,
    getPeakConcurrency: () => peakConcurrency,
  };
};

const getOpenRouterRepo = () => getTranscribeAudioRepo(openRouterPrefs()).repo;

const getOpenRouterCompatibleRepo = () => {
  const state = structuredClone(getAppState());
  state.apiKeyById["compat-key"] = {
    id: "compat-key",
    name: "OpenRouter Compatible",
    provider: "openai-compatible",
    createdAt: "2026-12-20T00:00:00.000Z",
    keyFull: "or-key",
    baseUrl: "https://openrouter.ai",
  };
  setAppState(state, true);

  return getTranscribeAudioRepo({
    mode: "api",
    provider: "openai-compatible",
    apiKeyId: "compat-key",
    apiKeyValue: "or-key",
    transcriptionModel: null,
    warnings: [],
  }).repo;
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

  it("uses private OpenRouter routing when OpenAI Compatible targets OpenRouter", async () => {
    mockTranscriptionResponse("compat");
    const state = structuredClone(INITIAL_APP_STATE);
    state.apiKeyById["compat-key"] = {
      id: "compat-key",
      name: "OpenRouter Compatible",
      provider: "openai-compatible",
      createdAt: "2026-12-20T00:00:00.000Z",
      keyFull: "or-key",
      baseUrl: "https://openrouter.ai",
    };
    setAppState(state, true);

    const { repo } = getTranscribeAudioRepo({
      mode: "api",
      provider: "openai-compatible",
      apiKeyId: "compat-key",
      apiKeyValue: "or-key",
      transcriptionModel: null,
      warnings: [],
    });

    expect(repo).toBeInstanceOf(OpenAICompatibleTranscribeAudioRepo);
    const result = await transcribeOnce(repo);

    expect(result.text).toBe("compat");
    expect(getRequestBody().provider).toEqual({
      allow_fallbacks: true,
      data_collection: "deny",
      zdr: false,
    });
  });

  it("forwards saved provider routing for OpenAI Compatible targeting OpenRouter", async () => {
    mockTranscriptionResponse("compat");
    const state = structuredClone(INITIAL_APP_STATE);
    state.apiKeyById["compat-key"] = {
      id: "compat-key",
      name: "OpenRouter Compatible",
      provider: "openai-compatible",
      createdAt: "2026-12-20T00:00:00.000Z",
      keyFull: "or-key",
      baseUrl: "https://openrouter.ai",
      openRouterConfig: {
        providerRouting: {
          order: ["anthropic"],
          data_collection: "allow",
          zdr: true,
        },
      },
    };
    setAppState(state, true);

    const { repo } = getTranscribeAudioRepo({
      mode: "api",
      provider: "openai-compatible",
      apiKeyId: "compat-key",
      apiKeyValue: "or-key",
      transcriptionModel: null,
      warnings: [],
    });

    await transcribeOnce(repo);

    expect(getRequestBody().provider).toEqual({
      order: ["anthropic"],
      allow_fallbacks: true,
      data_collection: "allow",
      zdr: true,
    });
  });

  it("rejects plaintext http OpenRouter urls for OpenAI Compatible", async () => {
    const state = structuredClone(INITIAL_APP_STATE);
    state.local.transcriptionMaxAttempts = 1;
    state.apiKeyById["compat-key"] = {
      id: "compat-key",
      name: "OpenRouter Compatible",
      provider: "openai-compatible",
      createdAt: "2026-12-20T00:00:00.000Z",
      keyFull: "or-key",
      baseUrl: "http://openrouter.ai",
    };
    setAppState(state, true);

    const { repo } = getTranscribeAudioRepo({
      mode: "api",
      provider: "openai-compatible",
      apiKeyId: "compat-key",
      apiKeyValue: "or-key",
      transcriptionModel: null,
      warnings: [],
    });

    await expect(transcribeOnce(repo)).rejects.toThrow(/HTTPS/);
    expect(tauriFetch).not.toHaveBeenCalled();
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

  it("forwards the abort signal to fetch", async () => {
    mockTranscriptionResponse("transcribed");
    const controller = new AbortController();
    const repo = new OpenRouterTranscribeAudioRepo("or-key", null);

    await repo.transcribeAudio({
      samples: new Float32Array(16_000),
      sampleRate: 16_000,
      signal: controller.signal,
    });

    expect(tauriFetch.mock.calls[0][1].signal).toBe(controller.signal);
  });
});

describe("long audio segmentation concurrency", () => {
  const longSamples = createLongSamples(180);

  const repoFactories = [
    ["OpenRouterTranscribeAudioRepo", getOpenRouterRepo],
    ["OpenAICompatibleTranscribeAudioRepo", getOpenRouterCompatibleRepo],
  ] as const;

  it.each(repoFactories)(
    "splits 180s audio into 4 sequential requests with default settings for %s",
    async (_name, getRepo) => {
      const tracker = mockTrackingTranscriptionFetch();
      const repo = getRepo();

      const result = await repo.transcribeAudio({
        samples: longSamples,
        sampleRate: 16_000,
      });

      expect(result.text).toBe("hello");
      expect(tracker.getRequestCount()).toBe(4);
      expect(tracker.getPeakConcurrency()).toBe(1);
    },
  );

  it.each(repoFactories)(
    "sends a single request when the segment limit covers the audio for %s",
    async (_name, getRepo) => {
      configureLocalTranscription({ maxSegmentSeconds: 300 });
      const tracker = mockTrackingTranscriptionFetch();
      const repo = getRepo();

      const result = await repo.transcribeAudio({
        samples: longSamples,
        sampleRate: 16_000,
      });

      expect(result.text).toBe("hello");
      expect(tracker.getRequestCount()).toBe(1);
      expect(tracker.getPeakConcurrency()).toBe(1);
    },
  );

  it.each(repoFactories)(
    "caps concurrency at 2 while still sending 4 requests for %s",
    async (_name, getRepo) => {
      configureLocalTranscription({ concurrency: 2 });
      const tracker = mockTrackingTranscriptionFetch();
      const repo = getRepo();

      const result = await repo.transcribeAudio({
        samples: longSamples,
        sampleRate: 16_000,
      });

      expect(result.text).toBe("hello");
      expect(tracker.getRequestCount()).toBe(4);
      expect(tracker.getPeakConcurrency()).toBe(2);
    },
  );
});
