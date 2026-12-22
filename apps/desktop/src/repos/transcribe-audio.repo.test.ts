import { OpenRouterHttpError } from "@voquill/voice-ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FakeWebSocket,
  flushMicrotasks,
} from "../sessions/streaming-session.fakes";

const tauriFetch = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/plugin-http", () => ({ fetch: tauriFetch }));
vi.mock(
  "../utils/log.utils",
  async () =>
    (await import("../sessions/streaming-session.fakes")).logUtilsMock,
);
vi.mock(import("../utils/new-server.utils"), async (importOriginal) => ({
  ...(await importOriginal()),
  getNewServerIdToken: async () => "id-token",
}));
import { INITIAL_APP_STATE } from "../state/app.state";
import { setAppState } from "../store";
import { getTranscribeAudioRepo } from ".";
import {
  AssemblyAITranscribeAudioRepo,
  BaseTranscribeAudioRepo,
  DeepgramTranscribeAudioRepo,
  NewServerTranscribeAudioRepo,
  SpeachesTranscribeAudioRepo,
  TranscriptionUnsupportedError,
  TranscribeAudioOutput,
  TranscribeSegmentInput,
  UnsupportedTranscribeAudioRepo,
} from "./transcribe-audio.repo";

/**
 * Mock implementation that tracks calls and returns predictable text
 * based on the segment's position in the audio.
 */
class MockTranscribeAudioRepo extends BaseTranscribeAudioRepo {
  public segmentCalls: TranscribeSegmentInput[] = [];
  public concurrentCalls = 0;
  public maxConcurrentCalls = 0;

  constructor(
    private transcriptGenerator?: (
      input: TranscribeSegmentInput,
      index: number,
    ) => string,
  ) {
    super();
  }

  protected async transcribeSegment(
    input: TranscribeSegmentInput,
  ): Promise<TranscribeAudioOutput> {
    const index = this.segmentCalls.length;
    this.segmentCalls.push(input);

    // Track concurrent calls
    this.concurrentCalls++;
    this.maxConcurrentCalls = Math.max(
      this.maxConcurrentCalls,
      this.concurrentCalls,
    );

    // Simulate async delay
    await new Promise((resolve) => setTimeout(resolve, 10));

    this.concurrentCalls--;

    const text = this.transcriptGenerator
      ? this.transcriptGenerator(input, index)
      : `segment ${index}`;

    return {
      text,
      metadata: {
        inferenceDevice: "Mock Device",
        modelSize: "mock",
        transcriptionMode: "local",
      },
    };
  }
}

type SegmentHandler = (
  input: TranscribeSegmentInput,
) => Promise<TranscribeAudioOutput> | TranscribeAudioOutput;

class HandlerTranscribeAudioRepo extends BaseTranscribeAudioRepo {
  public calls: TranscribeSegmentInput[] = [];

  constructor(private handler: SegmentHandler) {
    super();
  }

  protected async transcribeSegment(
    input: TranscribeSegmentInput,
  ): Promise<TranscribeAudioOutput> {
    this.calls.push(input);
    return this.handler(input);
  }
}

const mockMetadata = {
  inferenceDevice: "Mock Device",
  modelSize: "mock",
  transcriptionMode: "local" as const,
};

// Helper to create samples of a specific duration
const createSamples = (durationSec: number, sampleRate: number): Float32Array =>
  new Float32Array(Math.floor(durationSec * sampleRate));

const createTrackedSamples = (
  durationSec: number,
  sampleRate: number,
): Float32Array => {
  const samples = createSamples(durationSec, sampleRate);
  for (let i = 0; i < samples.length; i += 1) {
    samples[i] = i / samples.length;
  }
  return samples;
};

const getSegmentStartSec = (
  input: TranscribeSegmentInput,
  totalDurationSec: number,
): number => Math.round((input.samples[0] ?? 0) * totalDurationSec);

const configureTranscription = ({
  segmentSeconds = 10,
  concurrency = 1,
  maxAttempts = 1,
}: {
  segmentSeconds?: number;
  concurrency?: number;
  maxAttempts?: number;
} = {}) => {
  const state = structuredClone(INITIAL_APP_STATE);
  state.local.transcriptionMaxSegmentSeconds = segmentSeconds;
  state.local.transcriptionConcurrency = concurrency;
  state.local.transcriptionMaxAttempts = maxAttempts;
  setAppState(state, true);
};

const resetStore = () => {
  setAppState(structuredClone(INITIAL_APP_STATE), true);
};

beforeEach(() => {
  resetStore();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetStore();
});

describe("BaseTranscribeAudioRepo", () => {
  describe("short audio (no splitting)", () => {
    it("should transcribe directly when audio fits in one segment", async () => {
      configureTranscription({ segmentSeconds: 10, concurrency: 2 });
      const repo = new MockTranscribeAudioRepo();
      const sampleRate = 16000;
      const samples = createSamples(5, sampleRate);

      const result = await repo.transcribeAudio({ samples, sampleRate });

      expect(repo.segmentCalls).toHaveLength(1);
      expect(repo.segmentCalls[0]?.samples.length).toBe(samples.length);
      expect(result.text).toBe("segment 0");
    });

    it("should transcribe directly when audio equals segment duration", async () => {
      configureTranscription({ segmentSeconds: 10, concurrency: 2 });
      const repo = new MockTranscribeAudioRepo();
      const sampleRate = 16000;
      const samples = createSamples(10, sampleRate);

      const result = await repo.transcribeAudio({ samples, sampleRate });

      expect(repo.segmentCalls).toHaveLength(1);
      expect(result.text).toBe("segment 0");
    });
  });

  describe("long audio (with splitting)", () => {
    it("should split audio into overlapping segments", async () => {
      configureTranscription({ segmentSeconds: 10, concurrency: 3 });
      const repo = new MockTranscribeAudioRepo();
      const sampleRate = 16000;
      // 23 seconds with 10s segments and fixed 5s overlap (step = 5s)
      // Segments: 0-10s, 5-15s, 10-20s, 15-23s
      const samples = createSamples(23, sampleRate);

      await repo.transcribeAudio({ samples, sampleRate });

      expect(repo.segmentCalls).toHaveLength(4);

      expect(repo.segmentCalls[0]?.samples.length).toBe(sampleRate * 10);
      expect(repo.segmentCalls[1]?.samples.length).toBe(sampleRate * 10);
      expect(repo.segmentCalls[2]?.samples.length).toBe(sampleRate * 10);
      expect(repo.segmentCalls[3]?.samples.length).toBe(sampleRate * 8);
    });

    it("should merge transcriptions with overlap detection", async () => {
      configureTranscription({ segmentSeconds: 10, concurrency: 1 });
      const repo = new MockTranscribeAudioRepo((_input, index) => {
        const transcripts = [
          "The quick brown fox",
          "brown fox jumps over",
          "jumps over the lazy dog",
        ];
        return transcripts[index] ?? "";
      });
      const sampleRate = 16000;
      // 16 seconds with 10s segments and 5s overlap (step = 5s):
      // 0-10s, 5-15s, 10-16s → 3 segments
      const samples = createSamples(16, sampleRate);

      const result = await repo.transcribeAudio({ samples, sampleRate });

      expect(result.text).toBe("The quick brown fox jumps over the lazy dog");
    });

    it("should concatenate when no overlap is detected", async () => {
      configureTranscription({ segmentSeconds: 10, concurrency: 1 });
      const repo = new MockTranscribeAudioRepo((_input, index) => {
        const transcripts = ["Hello world", "Goodbye moon", "See you later"];
        return transcripts[index] ?? "";
      });
      const sampleRate = 16000;
      const samples = createSamples(16, sampleRate);

      const result = await repo.transcribeAudio({ samples, sampleRate });

      expect(result.text).toBe("Hello world Goodbye moon See you later");
    });
  });

  describe("batching behavior", () => {
    it("should respect concurrency for concurrent calls", async () => {
      configureTranscription({ segmentSeconds: 10, concurrency: 2 });
      const repo = new MockTranscribeAudioRepo();
      const sampleRate = 16000;
      // 35 seconds with 10s segments and 5s overlap (step = 5s):
      // 0-10s, 5-15s, 10-20s, 15-25s, 20-30s, 25-35s → 6 segments
      const samples = createSamples(35, sampleRate);

      await repo.transcribeAudio({ samples, sampleRate });

      expect(repo.segmentCalls).toHaveLength(6);
      expect(repo.maxConcurrentCalls).toBe(2);
    });

    it("should process single-threaded with concurrency 1", async () => {
      configureTranscription({ segmentSeconds: 10, concurrency: 1 });
      const repo = new MockTranscribeAudioRepo();
      const sampleRate = 16000;
      const samples = createSamples(35, sampleRate);

      await repo.transcribeAudio({ samples, sampleRate });

      expect(repo.segmentCalls).toHaveLength(6);
      expect(repo.maxConcurrentCalls).toBe(1);
    });

    it("should allow higher parallelism with larger concurrency", async () => {
      configureTranscription({ segmentSeconds: 10, concurrency: 4 });
      const repo = new MockTranscribeAudioRepo();
      const sampleRate = 16000;
      // 16 seconds with 10s segments and 5s overlap (step = 5s):
      // 0-10s, 5-15s, 10-16s → 3 segments (all fit in one batch)
      const samples = createSamples(16, sampleRate);

      await repo.transcribeAudio({ samples, sampleRate });

      expect(repo.segmentCalls).toHaveLength(3);
      expect(repo.maxConcurrentCalls).toBe(3);
    });
  });

  describe("edge cases", () => {
    it("should handle empty samples", async () => {
      configureTranscription({ segmentSeconds: 10, concurrency: 2 });
      const repo = new MockTranscribeAudioRepo();

      const result = await repo.transcribeAudio({
        samples: new Float32Array(0),
        sampleRate: 16000,
      });

      expect(result.text).toBe("");
      expect(repo.segmentCalls).toHaveLength(0);
    });

    it("should handle null/undefined samples", async () => {
      configureTranscription({ segmentSeconds: 10, concurrency: 2 });
      const repo = new MockTranscribeAudioRepo();

      const result = await repo.transcribeAudio({
        samples: null,
        sampleRate: 16000,
      });

      expect(result.text).toBe("");
      expect(repo.segmentCalls).toHaveLength(0);
    });

    it("should pass prompt and language to each segment", async () => {
      configureTranscription({ segmentSeconds: 10, concurrency: 2 });
      const repo = new MockTranscribeAudioRepo();
      const sampleRate = 16000;
      const samples = createSamples(25, sampleRate); // 4 segments

      await repo.transcribeAudio({
        samples,
        sampleRate,
        prompt: "technical terms",
        language: "en",
      });

      expect(repo.segmentCalls).toHaveLength(4);
      for (const call of repo.segmentCalls) {
        expect(call.prompt).toBe("technical terms");
        expect(call.language).toBe("en");
      }
    });

    it("should return metadata from first segment", async () => {
      configureTranscription({ segmentSeconds: 10, concurrency: 2 });
      const repo = new MockTranscribeAudioRepo();
      const sampleRate = 16000;
      const samples = createSamples(25, sampleRate);

      const result = await repo.transcribeAudio({ samples, sampleRate });

      expect(result.metadata).toEqual(mockMetadata);
    });
  });

  describe("realistic scenario", () => {
    it("should handle 2-minute audio with realistic settings", async () => {
      configureTranscription({ segmentSeconds: 60, concurrency: 3 });
      const repo = new MockTranscribeAudioRepo((_input, index) => {
        const transcripts = [
          "In the beginning there was silence and then came the sound",
          "came the sound of voices speaking softly in the distance",
          "speaking softly in the distance growing louder with each passing moment",
        ];
        return transcripts[index] ?? `segment ${index}`;
      });
      const sampleRate = 16000;
      const samples = createSamples(120, sampleRate);

      const result = await repo.transcribeAudio({ samples, sampleRate });

      // With 60s segments and 55s step (60-5), we get:
      // 0-60s, 55-115s, 110-120s
      expect(repo.segmentCalls).toHaveLength(3);

      expect(result.text).toBe(
        "In the beginning there was silence and then came the sound of voices speaking softly in the distance growing louder with each passing moment",
      );
    });
  });

  describe("segment retries", () => {
    const createInFlightBudgetError = () =>
      new OpenRouterHttpError(
        `OpenRouter transcription failed (402): ${JSON.stringify({
          error: {
            message:
              "This request would exceed your available credits given your current in-flight requests.",
            code: 402,
            metadata: {
              reason: "in_flight_budget_exhausted",
              headers: { "Retry-After": "120" },
            },
          },
        })}`,
        402,
      );

    it("retries only the failed segment and merges all segments in order", async () => {
      vi.useFakeTimers();
      configureTranscription({
        segmentSeconds: 10,
        concurrency: 1,
        maxAttempts: 3,
      });

      const attemptsByStart = new Map<number, number>();
      const repo = new HandlerTranscribeAudioRepo((input) => {
        const startSec = getSegmentStartSec(input, 16);
        const attempt = (attemptsByStart.get(startSec) ?? 0) + 1;
        attemptsByStart.set(startSec, attempt);
        if (startSec === 10 && attempt < 3) {
          throw createInFlightBudgetError();
        }
        const textByStart: Record<number, string> = {
          0: "alpha",
          5: "bravo",
          10: "charlie",
        };
        return {
          text: textByStart[startSec] ?? "unknown",
          metadata: mockMetadata,
        };
      });

      const pending = repo.transcribeAudio({
        samples: createTrackedSamples(16, 16000),
        sampleRate: 16000,
      });
      const assertion = expect(pending).resolves.toMatchObject({
        text: "alpha bravo charlie",
      });

      await vi.runAllTimersAsync();
      await assertion;

      expect(attemptsByStart.get(0)).toBe(1);
      expect(attemptsByStart.get(5)).toBe(1);
      expect(attemptsByStart.get(10)).toBe(3);
    });

    it.each([
      [
        "400",
        new OpenRouterHttpError(
          "OpenRouter transcription failed (400): bad request",
          400,
        ),
      ],
      [
        "401",
        new OpenRouterHttpError(
          "OpenRouter transcription failed (401): unauthorized",
          401,
        ),
      ],
      [
        "500",
        new OpenRouterHttpError(
          "OpenRouter transcription failed (500): server error",
          500,
        ),
      ],
      ["network", new TypeError("Failed to fetch")],
    ])(
      "retries %s errors until maxAttempts is reached",
      async (_label, error) => {
        vi.useFakeTimers();
        configureTranscription({ segmentSeconds: 10, maxAttempts: 3 });
        let attempts = 0;
        const repo = new HandlerTranscribeAudioRepo(() => {
          attempts += 1;
          throw error;
        });

        const pending = repo.transcribeAudio({
          samples: createSamples(5, 16000),
          sampleRate: 16000,
        });
        const assertion = expect(pending).rejects.toThrow(error.message);

        await vi.runAllTimersAsync();
        await assertion;

        expect(attempts).toBe(3);
      },
    );

    it("uses retryAfterMs for the retry delay", async () => {
      vi.useFakeTimers();
      configureTranscription({ segmentSeconds: 10, maxAttempts: 2 });
      let attempts = 0;
      const repo = new HandlerTranscribeAudioRepo(() => {
        attempts += 1;
        if (attempts === 1) {
          throw new OpenRouterHttpError("rate limited", 429, 4_000);
        }
        return { text: "ok", metadata: mockMetadata };
      });

      const pending = repo.transcribeAudio({
        samples: createSamples(5, 16000),
        sampleRate: 16000,
      });
      const assertion = expect(pending).resolves.toMatchObject({ text: "ok" });

      await vi.advanceTimersByTimeAsync(0);
      expect(attempts).toBe(1);
      await vi.advanceTimersByTimeAsync(3_999);
      expect(attempts).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      await assertion;
      expect(attempts).toBe(2);
    });

    it("clamps the retry delay to 10 seconds", async () => {
      vi.useFakeTimers();
      configureTranscription({ segmentSeconds: 10, maxAttempts: 2 });
      let attempts = 0;
      const repo = new HandlerTranscribeAudioRepo(() => {
        attempts += 1;
        if (attempts === 1) {
          throw new OpenRouterHttpError("rate limited", 429, 120_000);
        }
        return { text: "ok", metadata: mockMetadata };
      });

      const pending = repo.transcribeAudio({
        samples: createSamples(5, 16000),
        sampleRate: 16000,
      });
      const assertion = expect(pending).resolves.toMatchObject({ text: "ok" });

      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(9_999);
      expect(attempts).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      await assertion;
      expect(attempts).toBe(2);
    });

    it("backs off by 1500ms per attempt when no retry-after is provided", async () => {
      vi.useFakeTimers();
      configureTranscription({ segmentSeconds: 10, maxAttempts: 3 });
      let attempts = 0;
      const repo = new HandlerTranscribeAudioRepo(() => {
        attempts += 1;
        if (attempts < 3) {
          throw new Error("boom");
        }
        return { text: "ok", metadata: mockMetadata };
      });

      const pending = repo.transcribeAudio({
        samples: createSamples(5, 16000),
        sampleRate: 16000,
      });
      const assertion = expect(pending).resolves.toMatchObject({ text: "ok" });

      await vi.advanceTimersByTimeAsync(0);
      expect(attempts).toBe(1);
      await vi.advanceTimersByTimeAsync(1_499);
      expect(attempts).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(attempts).toBe(2);
      await vi.advanceTimersByTimeAsync(2_999);
      expect(attempts).toBe(2);
      await vi.advanceTimersByTimeAsync(1);
      await assertion;
      expect(attempts).toBe(3);
    });

    it("stops retrying when the caller aborts during an attempt", async () => {
      vi.useFakeTimers();
      configureTranscription({ segmentSeconds: 10, maxAttempts: 3 });
      const controller = new AbortController();
      let attempts = 0;
      const repo = new HandlerTranscribeAudioRepo(() => {
        attempts += 1;
        return new Promise<TranscribeAudioOutput>(() => {});
      });

      const pending = repo.transcribeAudio({
        samples: createSamples(5, 16000),
        sampleRate: 16000,
        signal: controller.signal,
      });
      const assertion = expect(pending).rejects.toThrow("Cancelled");

      await vi.advanceTimersByTimeAsync(0);
      expect(attempts).toBe(1);

      controller.abort();
      await assertion;

      await vi.advanceTimersByTimeAsync(10_000);
      expect(attempts).toBe(1);
    });

    it("stops retrying when the caller aborts during the retry delay", async () => {
      vi.useFakeTimers();
      configureTranscription({ segmentSeconds: 10, maxAttempts: 3 });
      const controller = new AbortController();
      let attempts = 0;
      const repo = new HandlerTranscribeAudioRepo(() => {
        attempts += 1;
        throw new Error("boom");
      });

      const pending = repo.transcribeAudio({
        samples: createSamples(5, 16000),
        sampleRate: 16000,
        signal: controller.signal,
      });
      const assertion = expect(pending).rejects.toThrow("Cancelled");

      await vi.advanceTimersByTimeAsync(0);
      expect(attempts).toBe(1);

      controller.abort();
      await assertion;

      await vi.advanceTimersByTimeAsync(10_000);
      expect(attempts).toBe(1);
    });

    it("does not retry TranscriptionUnsupportedError", async () => {
      vi.useFakeTimers();
      configureTranscription({ maxAttempts: 3 });
      const repo = new UnsupportedTranscribeAudioRepo("ollama");

      await expect(
        repo.transcribeAudio({
          samples: createSamples(5, 16000),
          sampleRate: 16000,
        }),
      ).rejects.toThrow(TranscriptionUnsupportedError);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("does not retry when maxAttempts is 1", async () => {
      vi.useFakeTimers();
      configureTranscription({ segmentSeconds: 10, maxAttempts: 1 });
      let attempts = 0;
      const repo = new HandlerTranscribeAudioRepo(() => {
        attempts += 1;
        throw new Error("boom");
      });

      await expect(
        repo.transcribeAudio({
          samples: createSamples(5, 16000),
          sampleRate: 16000,
        }),
      ).rejects.toThrow("boom");
      expect(attempts).toBe(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("stops after maxAttempts total attempts", async () => {
      vi.useFakeTimers();
      configureTranscription({ segmentSeconds: 10, maxAttempts: 2 });
      let attempts = 0;
      const repo = new HandlerTranscribeAudioRepo(() => {
        attempts += 1;
        throw new Error("boom");
      });

      const pending = repo.transcribeAudio({
        samples: createSamples(5, 16000),
        sampleRate: 16000,
      });
      const assertion = expect(pending).rejects.toThrow("boom");

      await vi.runAllTimersAsync();
      await assertion;

      expect(attempts).toBe(2);
    });

    it("does not call the provider when the signal is already aborted", async () => {
      configureTranscription({ maxAttempts: 3 });
      const controller = new AbortController();
      controller.abort();
      const repo = new HandlerTranscribeAudioRepo(() => ({
        text: "unused",
        metadata: mockMetadata,
      }));

      await expect(
        repo.transcribeAudio({
          samples: createSamples(5, 16000),
          sampleRate: 16000,
          signal: controller.signal,
        }),
      ).rejects.toThrow("Cancelled");
      expect(repo.calls).toHaveLength(0);
    });
  });
});

describe("provider requests use the segment retry budget", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("sends exactly maxAttempts Deepgram requests and forwards the signal", async () => {
    vi.useFakeTimers();
    configureTranscription({
      segmentSeconds: 60,
      concurrency: 1,
      maxAttempts: 2,
    });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("boom", { status: 500 }));
    const controller = new AbortController();
    const repo = new DeepgramTranscribeAudioRepo("dg-key", null);

    const pending = repo.transcribeAudio({
      samples: createSamples(1, 16000),
      sampleRate: 16000,
      signal: controller.signal,
    });
    const assertion = expect(pending).rejects.toThrow(
      "Deepgram transcription request failed with status 500",
    );

    await vi.runAllTimersAsync();
    await assertion;

    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const call of fetchMock.mock.calls) {
      expect(call[1]?.signal).toBe(controller.signal);
    }
  });

  it("sends exactly maxAttempts Speaches requests and forwards the signal", async () => {
    vi.useFakeTimers();
    configureTranscription({
      segmentSeconds: 60,
      concurrency: 1,
      maxAttempts: 2,
    });
    tauriFetch.mockReset();
    tauriFetch.mockResolvedValue(new Response("boom", { status: 500 }));
    const controller = new AbortController();
    const repo = new SpeachesTranscribeAudioRepo(
      "http://localhost:8000",
      "whisper",
    );

    const pending = repo.transcribeAudio({
      samples: createSamples(1, 16000),
      sampleRate: 16000,
      signal: controller.signal,
    });
    const assertion = expect(pending).rejects.toThrow(
      "Speaches transcription failed: 500",
    );

    await vi.runAllTimersAsync();
    await assertion;

    expect(tauriFetch).toHaveBeenCalledTimes(2);
    for (const call of tauriFetch.mock.calls) {
      expect(call[1]?.signal).toBe(controller.signal);
    }
  });
});

describe("DeepgramTranscribeAudioRepo", () => {
  it("requests Deepgram language detection for automatic language", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          results: {
            channels: [
              {
                alternatives: [{ transcript: "bonjour tout le monde" }],
              },
            ],
          },
        }),
        { status: 200 },
      ),
    );
    const repo = new DeepgramTranscribeAudioRepo("dg-key", null);

    const result = await repo.transcribeAudio({
      samples: createSamples(1, 16000),
      sampleRate: 16000,
      language: "auto",
    });

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    const requestUrl = new URL(String(url));

    expect(result.text).toBe("bonjour tout le monde");
    expect(requestUrl.searchParams.get("detect_language")).toBe("true");
    expect(requestUrl.searchParams.has("language")).toBe(false);
    expect(init?.headers).toMatchObject({
      Authorization: "Token dg-key",
      "Content-Type": "audio/wav",
    });
  });

  it("is selected for Deepgram API transcription preferences", () => {
    const state = structuredClone(INITIAL_APP_STATE);
    state.settings.aiTranscription.mode = "api";
    state.settings.aiTranscription.selectedApiKeyId = "deepgram-key";
    state.apiKeyById["deepgram-key"] = {
      id: "deepgram-key",
      name: "Deepgram",
      provider: "deepgram",
      createdAt: "2026-06-03T00:00:00.000Z",
      keyFull: "dg-key",
      transcriptionModel: "nova-3",
    };
    setAppState(state, true);

    const { repo, apiKeyId } = getTranscribeAudioRepo();

    expect(repo).toBeInstanceOf(DeepgramTranscribeAudioRepo);
    expect(apiKeyId).toBe("deepgram-key");
  });
});

describe("AssemblyAITranscribeAudioRepo", () => {
  const jsonResponse = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200 });

  beforeEach(() => {
    vi.useFakeTimers();
    tauriFetch.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("uploads the audio, then polls until the transcript is complete", async () => {
    tauriFetch
      .mockResolvedValueOnce(jsonResponse({ upload_url: "https://cdn/a.wav" }))
      .mockResolvedValueOnce(jsonResponse({ id: "t1", status: "queued" }))
      .mockResolvedValueOnce(jsonResponse({ id: "t1", status: "processing" }))
      .mockResolvedValueOnce(
        jsonResponse({ id: "t1", status: "completed", text: "Hello there." }),
      );
    const repo = new AssemblyAITranscribeAudioRepo("aai-key");

    const pending = repo.transcribeAudio({
      samples: createSamples(1, 16000),
      sampleRate: 16000,
      language: "en",
    });
    await vi.advanceTimersByTimeAsync(2_000);
    const result = await pending;

    expect(result.text).toBe("Hello there.");
    const [uploadUrl, uploadInit] = tauriFetch.mock.calls[0];
    expect(uploadUrl).toBe("https://api.assemblyai.com/v2/upload");
    expect(uploadInit.headers).toMatchObject({ authorization: "aai-key" });
    expect(JSON.parse(tauriFetch.mock.calls[1][1].body)).toEqual({
      audio_url: "https://cdn/a.wav",
      language_code: "en",
    });
    expect(tauriFetch.mock.calls[3][0]).toBe(
      "https://api.assemblyai.com/v2/transcript/t1",
    );
  });

  it("requests language detection for automatic language", async () => {
    tauriFetch
      .mockResolvedValueOnce(jsonResponse({ upload_url: "https://cdn/a.wav" }))
      .mockResolvedValueOnce(
        jsonResponse({ id: "t1", status: "completed", text: "Hola." }),
      );
    const repo = new AssemblyAITranscribeAudioRepo("aai-key");

    await repo.transcribeAudio({
      samples: createSamples(1, 16000),
      sampleRate: 16000,
      language: "auto",
    });

    expect(JSON.parse(tauriFetch.mock.calls[1][1].body)).toEqual({
      audio_url: "https://cdn/a.wav",
      language_detection: true,
    });
  });

  it("throws when AssemblyAI reports a transcription error", async () => {
    configureTranscription({
      segmentSeconds: 60,
      concurrency: 1,
      maxAttempts: 1,
    });
    tauriFetch
      .mockResolvedValueOnce(jsonResponse({ upload_url: "https://cdn/a.wav" }))
      .mockResolvedValueOnce(
        jsonResponse({ id: "t1", status: "error", error: "Audio too short" }),
      );
    const repo = new AssemblyAITranscribeAudioRepo("aai-key");

    await expect(
      repo.transcribeAudio({
        samples: createSamples(1, 16000),
        sampleRate: 16000,
      }),
    ).rejects.toThrow("AssemblyAI transcription failed: Audio too short");
  });

  it("is selected for AssemblyAI API transcription preferences", () => {
    const state = structuredClone(INITIAL_APP_STATE);
    state.settings.aiTranscription.mode = "api";
    state.settings.aiTranscription.selectedApiKeyId = "aai-key";
    state.apiKeyById["aai-key"] = {
      id: "aai-key",
      name: "AssemblyAI",
      provider: "assemblyai",
      createdAt: "2026-06-03T00:00:00.000Z",
      keyFull: "aai-secret",
      transcriptionModel: null,
    };
    setAppState(state, true);

    const { repo } = getTranscribeAudioRepo();

    expect(repo).toBeInstanceOf(AssemblyAITranscribeAudioRepo);
  });
});

describe("NewServerTranscribeAudioRepo", () => {
  const SAMPLE_RATE = 16_000;
  // 60s of audio
  const samples = new Float32Array(SAMPLE_RATE * 60);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", FakeWebSocket);
    FakeWebSocket.reset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const startUpload = async (signal?: AbortSignal) => {
    const repo = new NewServerTranscribeAudioRepo();
    const result = repo.transcribeAudio({
      samples,
      sampleRate: SAMPLE_RATE,
      signal,
    });
    result.catch(() => {});
    await flushMicrotasks();
    const socket = FakeWebSocket.latest;
    socket.open();
    await flushMicrotasks();
    socket.receive({ type: "authenticated" });
    socket.bufferedAmount = samples.byteLength;
    socket.receive({ type: "ready" });
    return { result, socket };
  };

  it("waits as long as a slow upload keeps draining, then for the transcript", async () => {
    const { result, socket } = await startUpload();
    expect(socket.sentAudio).toHaveLength(1);
    expect(socket.sentMessages.at(-1)).toEqual({ type: "finalize" });

    // ~3.8 MB at ~130 KB/s takes ~30s, well past a fixed 20s + 0.25x budget.
    for (let t = 0; t < 30; t += 3) {
      await vi.advanceTimersByTimeAsync(3_000);
      socket.bufferedAmount = Math.max(0, socket.bufferedAmount - 400_000);
    }
    socket.bufferedAmount = 0;
    await vi.advanceTimersByTimeAsync(20_000);
    socket.receive({ type: "transcript", text: "slow but fine" });

    await expect(result).resolves.toMatchObject({ text: "slow but fine" });
  });

  it("fails once the upload stops draining", async () => {
    configureTranscription({
      segmentSeconds: 60,
      concurrency: 1,
      maxAttempts: 1,
    });
    const { result, socket } = await startUpload();
    await vi.advanceTimersByTimeAsync(1_000);
    socket.bufferedAmount -= 100_000;
    await vi.advanceTimersByTimeAsync(10_500);

    await expect(result).rejects.toThrow(/Upload stalled/);
    expect(socket.closedByClient).toBe(true);
  });

  it("fails when the server does not answer after receiving everything", async () => {
    configureTranscription({
      segmentSeconds: 60,
      concurrency: 1,
      maxAttempts: 1,
    });
    const { result, socket } = await startUpload();
    socket.bufferedAmount = 0;
    await vi.advanceTimersByTimeAsync(250);
    await vi.advanceTimersByTimeAsync(36_000);

    await expect(result).rejects.toThrow(
      "Server did not return a transcript within 36s of receiving the audio",
    );
  });

  it("closes the socket when the caller aborts", async () => {
    const controller = new AbortController();
    const { result, socket } = await startUpload(controller.signal);

    controller.abort();

    await expect(result).rejects.toThrow("Cancelled");
    expect(socket.closedByClient).toBe(true);
  });
});
