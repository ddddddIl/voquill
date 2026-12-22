import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aldeaTranscribeAudio } from "../src/aldea.utils";
import { deepgramTranscribeAudio } from "../src/deepgram.utils";
import { elevenlabsTranscribeAudio } from "../src/elevenlabs.utils";
import { speachesTranscribeAudio } from "../src/speaches.utils";
import { xaiTranscribeAudio } from "../src/xai.utils";

const audio = new ArrayBuffer(16);

describe("fetch-based transcription providers", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const providers = [
    {
      name: "deepgram",
      transcribe: (signal: AbortSignal) =>
        deepgramTranscribeAudio({
          apiKey: "key",
          blob: audio,
          ext: "wav",
          signal,
        }),
      successBody: {
        results: {
          channels: [{ alternatives: [{ transcript: "hello" }] }],
        },
      },
    },
    {
      name: "aldea",
      transcribe: (signal: AbortSignal) =>
        aldeaTranscribeAudio({ apiKey: "key", blob: audio, signal }),
      successBody: {
        results: {
          channels: [{ alternatives: [{ transcript: "hello" }] }],
        },
      },
    },
    {
      name: "elevenlabs",
      transcribe: (signal: AbortSignal) =>
        elevenlabsTranscribeAudio({
          apiKey: "key",
          blob: audio,
          ext: "wav",
          signal,
        }),
      successBody: { text: "hello" },
    },
    {
      name: "xai",
      transcribe: (signal: AbortSignal) =>
        xaiTranscribeAudio({
          apiKey: "key",
          blob: audio,
          ext: "wav",
          signal,
        }),
      successBody: { text: "hello" },
    },
    {
      name: "speaches",
      transcribe: (signal: AbortSignal) =>
        speachesTranscribeAudio({
          baseUrl: "http://localhost:8000",
          model: "whisper",
          blob: audio,
          ext: "wav",
          signal,
        }),
      successBody: { text: "hello" },
    },
  ];

  it.each(providers)(
    "$name forwards the abort signal and sends a single request",
    async ({ transcribe, successBody }) => {
      fetchMock.mockResolvedValue(
        new Response(JSON.stringify(successBody), { status: 200 }),
      );
      const controller = new AbortController();

      const result = await transcribe(controller.signal);

      expect(result.text).toBe("hello");
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0]?.[1]?.signal).toBe(controller.signal);
    },
  );

  it.each(providers)(
    "$name does not retry server errors internally",
    async ({ transcribe }) => {
      fetchMock.mockResolvedValue(new Response("boom", { status: 500 }));
      const controller = new AbortController();

      await expect(transcribe(controller.signal)).rejects.toThrow();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0]?.[1]?.signal).toBe(controller.signal);
    },
  );
});

const loadOpenAITranscribe = async (create: ReturnType<typeof vi.fn>) => {
  vi.resetModules();
  const constructorOptions: unknown[] = [];
  const toFile = vi.fn(async (blob: ArrayBuffer | Buffer, name: string) => ({
    blob,
    name,
  }));
  vi.doMock("openai", () => {
    class MockOpenAI {
      audio = { transcriptions: { create } };
      constructor(options: unknown) {
        constructorOptions.push(options);
      }
    }
    return { default: MockOpenAI, toFile };
  });
  const module = await import("../src/openai.utils");
  return { transcribe: module.openaiTranscribeAudio, constructorOptions };
};

const loadGroqTranscribe = async (create: ReturnType<typeof vi.fn>) => {
  vi.resetModules();
  const constructorOptions: unknown[] = [];
  const toFile = vi.fn(async (blob: ArrayBuffer | Buffer, name: string) => ({
    blob,
    name,
  }));
  vi.doMock("groq-sdk/index", () => {
    class MockGroq {
      audio = { transcriptions: { create } };
      constructor(options: unknown) {
        constructorOptions.push(options);
      }
    }
    return { default: MockGroq, toFile };
  });
  const module = await import("../src/groq.utils");
  return { transcribe: module.groqTranscribeAudio, constructorOptions };
};

const loadGeminiTranscribe = async (
  generateContent: ReturnType<typeof vi.fn>,
) => {
  vi.resetModules();
  vi.doMock("@google/genai", () => ({
    GoogleGenAI: class {
      models = { generateContent };
      constructor(readonly options: unknown) {}
    },
    Type: {
      STRING: "STRING",
      NUMBER: "NUMBER",
      INTEGER: "INTEGER",
      BOOLEAN: "BOOLEAN",
      ARRAY: "ARRAY",
      OBJECT: "OBJECT",
    },
  }));
  const module = await import("../src/gemini.utils");
  return module.geminiTranscribeAudio;
};

describe("SDK-based transcription providers", () => {
  afterEach(() => {
    vi.doUnmock("openai");
    vi.doUnmock("groq-sdk/index");
    vi.doUnmock("@google/genai");
    vi.resetModules();
    vi.restoreAllMocks();
  });

  it("openai disables SDK retries, forwards the signal, and sends a single request", async () => {
    const create = vi.fn().mockResolvedValue({ text: "hello" });
    const { transcribe, constructorOptions } =
      await loadOpenAITranscribe(create);
    const controller = new AbortController();

    const result = await transcribe({
      apiKey: "key",
      blob: audio,
      ext: "wav",
      signal: controller.signal,
    });

    expect(result.text).toBe("hello");
    expect(constructorOptions[0]).toMatchObject({ maxRetries: 0 });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[1]).toEqual({ signal: controller.signal });
  });

  it("openai does not retry server errors internally", async () => {
    const create = vi.fn().mockRejectedValue(new Error("server error"));
    const { transcribe } = await loadOpenAITranscribe(create);

    await expect(
      transcribe({
        apiKey: "key",
        blob: audio,
        ext: "wav",
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow("server error");
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("groq disables SDK retries, forwards the signal, and sends a single request", async () => {
    const create = vi.fn().mockResolvedValue({ text: "hello" });
    const { transcribe, constructorOptions } = await loadGroqTranscribe(create);
    const controller = new AbortController();

    const result = await transcribe({
      apiKey: "key",
      blob: audio,
      ext: "wav",
      signal: controller.signal,
    });

    expect(result.text).toBe("hello");
    expect(constructorOptions[0]).toMatchObject({ maxRetries: 0 });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[1]).toEqual({ signal: controller.signal });
  });

  it("groq does not retry server errors internally", async () => {
    const create = vi.fn().mockRejectedValue(new Error("server error"));
    const { transcribe } = await loadGroqTranscribe(create);

    await expect(
      transcribe({
        apiKey: "key",
        blob: audio,
        ext: "wav",
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow("server error");
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("gemini forwards the abort signal and sends a single request", async () => {
    const generateContent = vi.fn().mockResolvedValue({ text: "hello" });
    const transcribe = await loadGeminiTranscribe(generateContent);
    const controller = new AbortController();

    const result = await transcribe({
      apiKey: "key",
      blob: audio,
      signal: controller.signal,
    });

    expect(result.text).toBe("hello");
    expect(generateContent).toHaveBeenCalledTimes(1);
    expect(generateContent.mock.calls[0]?.[0]?.config?.abortSignal).toBe(
      controller.signal,
    );
  });

  it("gemini does not retry server errors internally", async () => {
    const generateContent = vi
      .fn()
      .mockRejectedValue(new Error("server error"));
    const transcribe = await loadGeminiTranscribe(generateContent);

    await expect(
      transcribe({
        apiKey: "key",
        blob: audio,
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow("server error");
    expect(generateContent).toHaveBeenCalledTimes(1);
  });
});
