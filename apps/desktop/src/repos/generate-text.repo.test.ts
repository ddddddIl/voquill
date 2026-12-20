import { beforeEach, describe, expect, it, vi } from "vitest";

const tauriFetch = vi.hoisted(() => vi.fn());
const openrouterGenerateTextResponse = vi.hoisted(() => vi.fn());
const openrouterStreamChat = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/plugin-http", () => ({ fetch: tauriFetch }));
vi.mock("@voquill/voice-ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@voquill/voice-ai")>();
  return {
    ...actual,
    openrouterGenerateTextResponse,
    openrouterStreamChat,
  };
});

import { OpenRouterGenerateTextRepo } from "./generate-text.repo";

describe("OpenRouterGenerateTextRepo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([null, "", "   "])(
    "requires a model instead of falling back (%j)",
    (model) => {
      expect(() => new OpenRouterGenerateTextRepo("or-key", model)).toThrow(
        "OpenRouter model is not configured. Select a model in Settings.",
      );
    },
  );

  it("trims the model and sends generation through tauri fetch", async () => {
    openrouterGenerateTextResponse.mockResolvedValue({
      text: "cleaned",
      tokensUsed: 12,
    });
    const providerRouting = { data_collection: "deny" as const };
    const jsonResponse = {
      name: "result",
      description: "desc",
      schema: { type: "object" },
    };
    const repo = new OpenRouterGenerateTextRepo(
      "or-key",
      "  openai/gpt-4o  ",
      providerRouting,
    );

    const result = await repo.generateText({
      prompt: "hello",
      system: "system prompt",
      jsonResponse,
    });

    expect(result).toEqual({
      text: "cleaned",
      metadata: {
        postProcessingMode: "api",
        inferenceDevice: "API • OpenRouter",
      },
    });
    expect(openrouterGenerateTextResponse).toHaveBeenCalledWith({
      apiKey: "or-key",
      model: "openai/gpt-4o",
      prompt: "hello",
      system: "system prompt",
      jsonResponse,
      providerRouting,
      customFetch: tauriFetch,
    });
  });

  it("streams chat through tauri fetch", async () => {
    openrouterStreamChat.mockImplementation(async function* () {
      yield { type: "text-delta", text: "hi" };
    });
    const providerRouting = { data_collection: "deny" as const };
    const input = {
      messages: [{ role: "user" as const, content: "hello" }],
    };
    const repo = new OpenRouterGenerateTextRepo(
      "or-key",
      "openai/gpt-4o",
      providerRouting,
    );

    const events = [];
    for await (const event of repo.streamChat(input)) {
      events.push(event);
    }

    expect(events).toEqual([{ type: "text-delta", text: "hi" }]);
    expect(openrouterStreamChat).toHaveBeenCalledWith({
      apiKey: "or-key",
      model: "openai/gpt-4o",
      input,
      providerRouting,
      customFetch: tauriFetch,
    });
  });
});
