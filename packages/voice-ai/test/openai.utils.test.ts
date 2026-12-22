import { describe, expect, it, vi } from "vitest";
import { openaiGenerateTextResponse, openaiStreamChat } from "../src/openai.utils";

const jsonResponse = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });

const sseResponse = (chunks: unknown[]) =>
  new Response(
    chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("") +
      "data: [DONE]\n\n",
    {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    },
  );

const streamChunk = (delta: Record<string, unknown>, finish?: string) => ({
  id: "chatcmpl-stream",
  object: "chat.completion.chunk",
  created: 0,
  model: "gpt-4o-mini",
  choices: [{ index: 0, delta, finish_reason: finish ?? null }],
});

const chatCompletionResponse = () =>
  jsonResponse({
    id: "chatcmpl-1",
    object: "chat.completion",
    created: 0,
    model: "gpt-4o-mini",
    choices: [
      {
        index: 0,
        message: { role: "assistant", content: "ok" },
        finish_reason: "stop",
      },
    ],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  });

describe("openaiGenerateTextResponse retries", () => {
  it.each([400, 403])(
    "does not retry non-retryable client error %i",
    async (status) => {
      const customFetch = vi
        .fn()
        .mockResolvedValue(
          jsonResponse(
            { error: { message: "request rejected" } },
            { status, statusText: "Client Error" },
          ),
        );

      await expect(
        openaiGenerateTextResponse({
          apiKey: "key",
          prompt: "hello",
          customFetch,
        }),
      ).rejects.toThrow();
      expect(customFetch).toHaveBeenCalledTimes(1);
    },
  );

  it("uses a single retry layer for transient server errors", async () => {
    const customFetch = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: { message: "boom" } },
          { status: 500, statusText: "Internal Server Error" },
        ),
      );

    await expect(
      openaiGenerateTextResponse({
        apiKey: "key",
        prompt: "hello",
        customFetch,
      }),
    ).rejects.toThrow();
    expect(customFetch).toHaveBeenCalledTimes(3);
  });

  it("recovers when a later attempt succeeds", async () => {
    const customFetch = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { message: "boom" } },
          { status: 502, statusText: "Bad Gateway" },
        ),
      )
      .mockResolvedValueOnce(chatCompletionResponse());

    const result = await openaiGenerateTextResponse({
      apiKey: "key",
      prompt: "hello",
      customFetch,
    });

    expect(result.text).toBe("ok");
    expect(customFetch).toHaveBeenCalledTimes(2);
  });
});

describe("openaiStreamChat retries", () => {
  it("retries transient server errors once with SDK default retries", async () => {
    const customFetch = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { message: "boom" } },
          {
            status: 500,
            statusText: "Internal Server Error",
            headers: {
              "Content-Type": "application/json",
              "retry-after-ms": "1",
            },
          },
        ),
      )
      .mockResolvedValueOnce(
        sseResponse([
          streamChunk({ content: "ok" }),
          streamChunk({}, "stop"),
        ]),
      );

    const events: unknown[] = [];
    for await (const event of openaiStreamChat({
      apiKey: "key",
      model: "gpt-4o-mini",
      input: { messages: [{ role: "user", content: "hello" }] },
      customFetch,
    })) {
      events.push(event);
    }

    expect(customFetch).toHaveBeenCalledTimes(2);
    expect(events).toEqual([
      { type: "text-delta", text: "ok" },
      {
        type: "finish",
        finishReason: "stop",
        usage: undefined,
        modelId: "gpt-4o-mini",
      },
    ]);
  });

  it("does not retry non-retryable client errors", async () => {
    const customFetch = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: { message: "bad request" } },
          { status: 400, statusText: "Bad Request" },
        ),
      );

    const run = async () => {
      for await (const _event of openaiStreamChat({
        apiKey: "key",
        model: "gpt-4o-mini",
        input: { messages: [{ role: "user", content: "hello" }] },
        customFetch,
      })) {
      }
    };

    await expect(run()).rejects.toThrow();
    expect(customFetch).toHaveBeenCalledTimes(1);
  });

  it("uses SDK default retries without extra retry layers", async () => {
    const customFetch = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: { message: "boom" } },
          {
            status: 500,
            statusText: "Internal Server Error",
            headers: {
              "Content-Type": "application/json",
              "retry-after-ms": "1",
            },
          },
        ),
      );

    const run = async () => {
      for await (const _event of openaiStreamChat({
        apiKey: "key",
        model: "gpt-4o-mini",
        input: { messages: [{ role: "user", content: "hello" }] },
        customFetch,
      })) {
      }
    };

    await expect(run()).rejects.toThrow();
    expect(customFetch).toHaveBeenCalledTimes(3);
  });
});
