import { beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_APP_STATE } from "../state/app.state";
import { setAppState } from "../store";
import { getGenerateTextRepo } from ".";
import {
  OpenAICompatibleGenerateTextRepo,
  OpenRouterGenerateTextRepo,
} from "./generate-text.repo";

const tauriFetch = vi.hoisted(() => vi.fn());
const openaiGenerateTextResponse = vi.hoisted(() => vi.fn());
const openaiStreamChat = vi.hoisted(() => vi.fn());
const openrouterGenerateTextResponse = vi.hoisted(() => vi.fn());
const openrouterStreamChat = vi.hoisted(() => vi.fn());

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
vi.mock("@voquill/voice-ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@voquill/voice-ai")>();
  return {
    ...actual,
    openaiGenerateTextResponse,
    openaiStreamChat,
    openrouterGenerateTextResponse,
    openrouterStreamChat,
  };
});

describe("OpenRouterGenerateTextRepo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setAppState(structuredClone(INITIAL_APP_STATE), true);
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

describe("OpenAICompatibleGenerateTextRepo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setAppState(structuredClone(INITIAL_APP_STATE), true);
  });

  it("routes OpenRouter targets through OpenRouter with private defaults", async () => {
    openrouterGenerateTextResponse.mockResolvedValue({
      text: "cleaned",
      tokensUsed: 5,
    });
    const repo = new OpenAICompatibleGenerateTextRepo(
      "https://openrouter.ai",
      "openai/gpt-4o",
      "or-key",
    );

    const result = await repo.generateText({
      prompt: "hello",
      system: "system prompt",
    });

    expect(result).toEqual({
      text: "cleaned",
      metadata: {
        postProcessingMode: "api",
        inferenceDevice: "API • OpenAI Compatible",
      },
    });
    expect(openrouterGenerateTextResponse).toHaveBeenCalledWith({
      apiKey: "or-key",
      baseUrl: "https://openrouter.ai/api/v1",
      model: "openai/gpt-4o",
      prompt: "hello",
      system: "system prompt",
      jsonResponse: undefined,
      providerRouting: {
        allow_fallbacks: true,
        data_collection: "deny",
        zdr: false,
      },
      customFetch: tauriFetch,
    });
    expect(openaiGenerateTextResponse).not.toHaveBeenCalled();
  });

  it("forwards saved provider routing for OpenRouter targets", async () => {
    openrouterGenerateTextResponse.mockResolvedValue({
      text: "cleaned",
      tokensUsed: 5,
    });
    const repo = new OpenAICompatibleGenerateTextRepo(
      "https://openrouter.ai/api/v1",
      "openai/gpt-4o",
      "or-key",
      { order: ["anthropic"], data_collection: "allow", zdr: true },
    );

    await repo.generateText({ prompt: "hello" });

    expect(openrouterGenerateTextResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        providerRouting: {
          order: ["anthropic"],
          allow_fallbacks: true,
          data_collection: "allow",
          zdr: true,
        },
      }),
    );
  });

  it("streams OpenRouter targets through OpenRouter with private defaults", async () => {
    openrouterStreamChat.mockImplementation(async function* () {
      yield { type: "text-delta", text: "hi" };
    });
    const input = {
      messages: [{ role: "user" as const, content: "hello" }],
    };
    const repo = new OpenAICompatibleGenerateTextRepo(
      "https://openrouter.ai/api/v1",
      "openai/gpt-4o",
      "or-key",
    );

    const events = [];
    for await (const event of repo.streamChat(input)) {
      events.push(event);
    }

    expect(events).toEqual([{ type: "text-delta", text: "hi" }]);
    expect(openrouterStreamChat).toHaveBeenCalledWith({
      apiKey: "or-key",
      baseUrl: "https://openrouter.ai/api/v1",
      model: "openai/gpt-4o",
      input,
      providerRouting: {
        allow_fallbacks: true,
        data_collection: "deny",
        zdr: false,
      },
      customFetch: tauriFetch,
    });
    expect(openaiStreamChat).not.toHaveBeenCalled();
  });

  it("rejects plaintext http OpenRouter urls before sending requests", async () => {
    const repo = new OpenAICompatibleGenerateTextRepo(
      "http://openrouter.ai/v1",
      "openai/gpt-4o",
      "or-key",
    );

    await expect(repo.generateText({ prompt: "hello" })).rejects.toThrow(
      /HTTPS/,
    );
    const stream = async () => {
      for await (const _event of repo.streamChat({
        messages: [{ role: "user", content: "hello" }],
      })) {
        void _event;
      }
    };
    await expect(stream()).rejects.toThrow(/HTTPS/);
    expect(openrouterGenerateTextResponse).not.toHaveBeenCalled();
    expect(openrouterStreamChat).not.toHaveBeenCalled();
    expect(openaiGenerateTextResponse).not.toHaveBeenCalled();
    expect(openaiStreamChat).not.toHaveBeenCalled();
  });

  it("keeps non-OpenRouter targets on the generic OpenAI path", async () => {
    openaiGenerateTextResponse.mockResolvedValue({
      text: "cleaned",
      tokensUsed: 5,
    });
    openaiStreamChat.mockImplementation(async function* () {
      yield { type: "text-delta", text: "hi" };
    });
    const input = {
      messages: [{ role: "user" as const, content: "hello" }],
    };
    const repo = new OpenAICompatibleGenerateTextRepo(
      "http://127.0.0.1:8080/v1",
      "gpt-4o-mini",
    );

    await repo.generateText({ prompt: "hello" });
    const events = [];
    for await (const event of repo.streamChat(input)) {
      events.push(event);
    }

    expect(openaiGenerateTextResponse).toHaveBeenCalledWith({
      baseUrl: "http://127.0.0.1:8080/v1",
      apiKey: "",
      model: "gpt-4o-mini",
      prompt: "hello",
      system: undefined,
      jsonResponse: undefined,
      customFetch: tauriFetch,
    });
    expect(openaiStreamChat).toHaveBeenCalledWith({
      apiKey: "",
      baseUrl: "http://127.0.0.1:8080/v1",
      model: "gpt-4o-mini",
      input,
      customFetch: tauriFetch,
    });
    expect(events).toEqual([{ type: "text-delta", text: "hi" }]);
  });
});

describe("getGenerateTextRepo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setAppState(structuredClone(INITIAL_APP_STATE), true);
  });

  it("passes private routing from state for OpenAI Compatible targeting OpenRouter", async () => {
    openrouterGenerateTextResponse.mockResolvedValue({
      text: "cleaned",
      tokensUsed: 5,
    });
    const state = structuredClone(INITIAL_APP_STATE);
    state.settings.aiPostProcessing = {
      mode: "api",
      selectedApiKeyId: "compat-key",
    };
    state.apiKeyById["compat-key"] = {
      id: "compat-key",
      name: "OpenRouter Compatible",
      provider: "openai-compatible",
      createdAt: "2026-12-20T00:00:00.000Z",
      keyFull: "or-key",
      postProcessingModel: "openai/gpt-4o",
      baseUrl: "https://openrouter.ai/api/v1",
      openRouterConfig: {
        providerRouting: {
          order: ["anthropic"],
          data_collection: "allow",
          zdr: true,
        },
      },
    };
    setAppState(state, true);

    const { repo } = getGenerateTextRepo();
    expect(repo).toBeInstanceOf(OpenAICompatibleGenerateTextRepo);
    await repo!.generateText({ prompt: "hello" });

    expect(openrouterGenerateTextResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        apiKey: "or-key",
        baseUrl: "https://openrouter.ai/api/v1",
        model: "openai/gpt-4o",
        providerRouting: {
          order: ["anthropic"],
          allow_fallbacks: true,
          data_collection: "allow",
          zdr: true,
        },
      }),
    );
  });
});
