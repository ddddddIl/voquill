import { describe, expect, it, vi } from "vitest";
import { openaiGenerateTextResponse } from "../src/openai.utils";

const jsonResponse = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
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
