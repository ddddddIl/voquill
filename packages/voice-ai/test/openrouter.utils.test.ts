import { describe, expect, it, vi } from "vitest";

import {
  OPENROUTER_APP_NAME,
  OPENROUTER_APP_URL,
  OPENROUTER_BASE_URL,
  OPENROUTER_DEFAULT_TRANSCRIPTION_MODEL,
  openrouterStreamChat,
  openrouterTranscribeAudio,
} from "../src/openrouter.utils";

const audioBuffer = (bytes: number[]) => new Uint8Array(bytes).buffer;

const jsonResponse = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });

describe("openrouterTranscribeAudio", () => {
  it("transcribes audio with prompt and language", async () => {
    const customFetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ text: "hello world" }));

    const result = await openrouterTranscribeAudio({
      apiKey: " test-key ",
      blob: audioBuffer([1, 2, 3, 4]),
      ext: ".WEBM",
      prompt: "greeting",
      language: "en",
      customFetch,
    });

    expect(result).toEqual({ text: "hello world" });
    expect(customFetch).toHaveBeenCalledTimes(1);

    const [url, init] = customFetch.mock.calls[0];
    expect(url).toBe(`${OPENROUTER_BASE_URL}/audio/transcriptions`);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      Authorization: "Bearer test-key",
      "Content-Type": "application/json",
      "HTTP-Referer": OPENROUTER_APP_URL,
      "X-Title": OPENROUTER_APP_NAME,
    });

    const body = JSON.parse(init.body);
    expect(body).toEqual({
      model: OPENROUTER_DEFAULT_TRANSCRIPTION_MODEL,
      input_audio: {
        data: Buffer.from([1, 2, 3, 4]).toString("base64"),
        format: "webm",
      },
      prompt: "greeting",
      language: "en",
    });
  });

  it("ignores language auto", async () => {
    const customFetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ text: "transcribed" }));

    await openrouterTranscribeAudio({
      apiKey: "key",
      blob: audioBuffer([5, 6]),
      ext: "mp3",
      language: "auto",
      customFetch,
    });

    const body = JSON.parse(customFetch.mock.calls[0][1].body);
    expect(body).not.toHaveProperty("language");
    expect(body).not.toHaveProperty("prompt");
  });

  it("uses the provided model when specified", async () => {
    const customFetch = vi.fn().mockResolvedValue(jsonResponse({ text: "ok" }));

    await openrouterTranscribeAudio({
      apiKey: "key",
      model: "custom/model",
      blob: audioBuffer([9]),
      ext: "wav",
      customFetch,
    });

    const body = JSON.parse(customFetch.mock.calls[0][1].body);
    expect(body.model).toBe("custom/model");
  });

  it("includes provider routing in the request body when provided", async () => {
    const customFetch = vi.fn().mockResolvedValue(jsonResponse({ text: "ok" }));
    const providerRouting = {
      data_collection: "deny" as const,
      zdr: false,
      order: ["deepgram"],
    };

    await openrouterTranscribeAudio({
      apiKey: "key",
      blob: audioBuffer([1]),
      ext: "wav",
      providerRouting,
      customFetch,
    });

    const body = JSON.parse(customFetch.mock.calls[0][1].body);
    expect(body.provider).toEqual({
      data_collection: "deny",
      zdr: false,
      order: ["deepgram"],
    });
  });

  it("omits provider from the request body when provider routing is not provided", async () => {
    const customFetch = vi.fn().mockResolvedValue(jsonResponse({ text: "ok" }));

    await openrouterTranscribeAudio({
      apiKey: "key",
      blob: audioBuffer([1]),
      ext: "wav",
      customFetch,
    });

    const body = JSON.parse(customFetch.mock.calls[0][1].body);
    expect(body).not.toHaveProperty("provider");
  });

  it("omits provider from the request body when provider routing has only undefined fields", async () => {
    const customFetch = vi.fn().mockResolvedValue(jsonResponse({ text: "ok" }));

    await openrouterTranscribeAudio({
      apiKey: "key",
      blob: audioBuffer([1]),
      ext: "wav",
      providerRouting: {
        order: undefined,
        only: undefined,
        ignore: undefined,
        allow_fallbacks: undefined,
        data_collection: undefined,
        zdr: undefined,
      },
      customFetch,
    });

    const body = JSON.parse(customFetch.mock.calls[0][1].body);
    expect(body).not.toHaveProperty("provider");
  });

  it("throws with status code and response text on HTTP error", async () => {
    const customFetch = vi.fn().mockResolvedValue(
      new Response("rate limited", {
        status: 429,
        statusText: "Too Many Requests",
      }),
    );

    await expect(
      openrouterTranscribeAudio({
        apiKey: "key",
        blob: audioBuffer([1]),
        ext: "wav",
        customFetch,
      }),
    ).rejects.toThrow(/429.*rate limited/);
  });

  it("throws when the response is missing text", async () => {
    const customFetch = vi.fn().mockResolvedValue(jsonResponse({}));

    await expect(
      openrouterTranscribeAudio({
        apiKey: "key",
        blob: audioBuffer([1]),
        ext: "wav",
        customFetch,
      }),
    ).rejects.toThrow(/missing text/);
  });

  it("throws when the response text is empty", async () => {
    const customFetch = vi.fn().mockResolvedValue(jsonResponse({ text: "" }));

    await expect(
      openrouterTranscribeAudio({
        apiKey: "key",
        blob: audioBuffer([1]),
        ext: "wav",
        customFetch,
      }),
    ).rejects.toThrow(/missing text/);
  });

  it("throws when the response text is whitespace only", async () => {
    const customFetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ text: "   \n\t" }));

    await expect(
      openrouterTranscribeAudio({
        apiKey: "key",
        blob: audioBuffer([1]),
        ext: "wav",
        customFetch,
      }),
    ).rejects.toThrow(/missing text/);
  });

  it("throws when the response body is null", async () => {
    const customFetch = vi.fn().mockResolvedValue(jsonResponse(null));

    await expect(
      openrouterTranscribeAudio({
        apiKey: "key",
        blob: audioBuffer([1]),
        ext: "wav",
        customFetch,
      }),
    ).rejects.toThrow(/missing text/);
  });

  it("throws when the response body is not valid JSON", async () => {
    const customFetch = vi.fn().mockResolvedValue(
      new Response("not json", {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(
      openrouterTranscribeAudio({
        apiKey: "key",
        blob: audioBuffer([1]),
        ext: "wav",
        customFetch,
      }),
    ).rejects.toThrow(/invalid JSON/);
  });

  it("ignores language AUTO regardless of case", async () => {
    const customFetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ text: "transcribed" }));

    await openrouterTranscribeAudio({
      apiKey: "key",
      blob: audioBuffer([5, 6]),
      ext: "mp3",
      language: "AUTO",
      customFetch,
    });

    const body = JSON.parse(customFetch.mock.calls[0][1].body);
    expect(body).not.toHaveProperty("language");
  });

  it("throws when ext is empty after normalization", async () => {
    const customFetch = vi.fn().mockResolvedValue(jsonResponse({ text: "ok" }));

    await expect(
      openrouterTranscribeAudio({
        apiKey: "key",
        blob: audioBuffer([1]),
        ext: ".",
        customFetch,
      }),
    ).rejects.toThrow(/audio format/);
    expect(customFetch).not.toHaveBeenCalled();
  });

  it("falls back to a generic message when reading the error body fails", async () => {
    const customFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
      text: vi.fn().mockRejectedValue(new Error("stream broken")),
    });

    await expect(
      openrouterTranscribeAudio({
        apiKey: "key",
        blob: audioBuffer([1]),
        ext: "wav",
        customFetch,
      }),
    ).rejects.toThrow(/500.*Unknown error/);
  });

  it("uses a custom base url and strips trailing slashes", async () => {
    const customFetch = vi.fn().mockResolvedValue(jsonResponse({ text: "ok" }));

    await openrouterTranscribeAudio({
      apiKey: "key",
      baseUrl: " https://proxy.example.com/v1/ ",
      blob: audioBuffer([1]),
      ext: "wav",
      customFetch,
    });

    expect(customFetch.mock.calls[0][0]).toBe(
      "https://proxy.example.com/v1/audio/transcriptions",
    );
  });

  it("trims model and prompt before sending", async () => {
    const customFetch = vi.fn().mockResolvedValue(jsonResponse({ text: "ok" }));

    await openrouterTranscribeAudio({
      apiKey: "key",
      model: "  custom/model  ",
      blob: audioBuffer([1]),
      ext: "wav",
      prompt: "  vocab  ",
      customFetch,
    });

    const body = JSON.parse(customFetch.mock.calls[0][1].body);
    expect(body.model).toBe("custom/model");
    expect(body.prompt).toBe("vocab");
  });

  it("ignores whitespace-only prompt", async () => {
    const customFetch = vi.fn().mockResolvedValue(jsonResponse({ text: "ok" }));

    await openrouterTranscribeAudio({
      apiKey: "key",
      blob: audioBuffer([1]),
      ext: "wav",
      prompt: "   ",
      customFetch,
    });

    const body = JSON.parse(customFetch.mock.calls[0][1].body);
    expect(body).not.toHaveProperty("prompt");
  });

  it("omits Authorization header when api key is blank", async () => {
    const customFetch = vi.fn().mockResolvedValue(jsonResponse({ text: "ok" }));

    await openrouterTranscribeAudio({
      apiKey: "   ",
      blob: audioBuffer([1]),
      ext: "wav",
      customFetch,
    });

    const headers = customFetch.mock.calls[0][1].headers;
    expect(headers).not.toHaveProperty("Authorization");
    expect(headers).toEqual({
      "Content-Type": "application/json",
      "HTTP-Referer": OPENROUTER_APP_URL,
      "X-Title": OPENROUTER_APP_NAME,
    });
  });

  it("encodes large audio buffers without overflowing the stack", async () => {
    const bytes = new Uint8Array(1_000_000);
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = i % 256;
    }

    const customFetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ text: "large audio" }));

    const result = await openrouterTranscribeAudio({
      apiKey: "key",
      blob: bytes.buffer,
      ext: "wav",
      customFetch,
    });

    expect(result).toEqual({ text: "large audio" });
    const body = JSON.parse(customFetch.mock.calls[0][1].body);
    const decoded = Buffer.from(body.input_audio.data, "base64");
    expect(decoded.length).toBe(bytes.length);
    expect(decoded[0]).toBe(bytes[0]);
    expect(decoded[bytes.length - 1]).toBe(bytes[bytes.length - 1]);
  });
});

describe("openrouterStreamChat", () => {
  const sseResponse = () =>
    new Response(
      [
        `data: ${JSON.stringify({
          id: "chunk-1",
          object: "chat.completion.chunk",
          created: 0,
          model: "openai/gpt-4o-mini",
          choices: [
            {
              index: 0,
              delta: { content: "hi" },
              finish_reason: null,
            },
          ],
        })}`,
        "",
        `data: ${JSON.stringify({
          id: "chunk-2",
          object: "chat.completion.chunk",
          created: 0,
          model: "openai/gpt-4o-mini",
          choices: [
            {
              index: 0,
              delta: {},
              finish_reason: "stop",
            },
          ],
          usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 },
        })}`,
        "",
        "data: [DONE]",
        "",
      ].join("\n"),
      {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      },
    );

  it("forwards provider routing in the request body", async () => {
    const customFetch = vi.fn().mockResolvedValue(sseResponse());
    const events = [];

    for await (const event of openrouterStreamChat({
      apiKey: "key",
      model: "openai/gpt-4o-mini",
      input: { messages: [{ role: "user", content: "hello" }] },
      providerRouting: { data_collection: "deny", zdr: true },
      customFetch,
    })) {
      events.push(event);
    }

    const body = JSON.parse(customFetch.mock.calls[0][1].body);
    expect(body.stream).toBe(true);
    expect(body.provider).toEqual({ data_collection: "deny", zdr: true });
    expect(events).toContainEqual({ type: "text-delta", text: "hi" });
  });

  it("omits provider when provider routing is not provided", async () => {
    const customFetch = vi.fn().mockResolvedValue(sseResponse());

    for await (const _event of openrouterStreamChat({
      apiKey: "key",
      model: "openai/gpt-4o-mini",
      input: { messages: [{ role: "user", content: "hello" }] },
      customFetch,
    })) {
      void _event;
    }

    const body = JSON.parse(customFetch.mock.calls[0][1].body);
    expect(body).not.toHaveProperty("provider");
  });

  it("omits provider when provider routing has only undefined fields", async () => {
    const customFetch = vi.fn().mockResolvedValue(sseResponse());

    for await (const _event of openrouterStreamChat({
      apiKey: "key",
      model: "openai/gpt-4o-mini",
      input: { messages: [{ role: "user", content: "hello" }] },
      providerRouting: {
        order: undefined,
        only: undefined,
        ignore: undefined,
        allow_fallbacks: undefined,
        data_collection: undefined,
        zdr: undefined,
      },
      customFetch,
    })) {
      void _event;
    }

    const body = JSON.parse(customFetch.mock.calls[0][1].body);
    expect(body).not.toHaveProperty("provider");
  });
});
