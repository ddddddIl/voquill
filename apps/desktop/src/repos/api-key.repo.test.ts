import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import { LocalApiKeyRepo } from "./api-key.repo";

type WireApiKey = {
  id: string;
  name: string;
  provider: string;
  createdAt: number;
  keySuffix?: string | null;
  keyFull?: string | null;
  transcriptionModel?: string | null;
  postProcessingModel?: string | null;
  openRouterConfig?: string | null;
  baseUrl?: string | null;
  azureRegion?: string | null;
  includeV1Path?: boolean | null;
};

const createdAt = 1700000000000;
const openRouterConfig = {
  providerRouting: {
    order: ["deepinfra", "openai"],
    allow_fallbacks: false,
    data_collection: "deny" as const,
  },
  favoriteModels: ["openai/gpt-4o-mini"],
  favoriteTranscriptionModels: ["openai/whisper-1"],
};

const wireApiKey = (overrides: Partial<WireApiKey> = {}): WireApiKey => ({
  id: "key-1",
  name: "OpenRouter",
  provider: "openrouter",
  createdAt,
  keySuffix: "wxyz",
  transcriptionModel: "openai/whisper-1",
  postProcessingModel: "openai/gpt-4o-mini",
  openRouterConfig: JSON.stringify(openRouterConfig),
  baseUrl: "https://openrouter.ai/api/v1",
  azureRegion: "eastus",
  includeV1Path: true,
  ...overrides,
});

describe("LocalApiKeyRepo", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("matches the generated Tauri wire field names", () => {
    const bindings = readFileSync(
      new URL(
        "../../../../packages/desktop-native-apis/src/bindings.ts",
        import.meta.url,
      ),
      "utf8",
    );
    for (const typeName of ["ApiKeyView", "ApiKeyUpdateRequest"]) {
      const line = bindings
        .split("\n")
        .find((candidate) =>
          candidate.startsWith(`export type ${typeName} = `),
        );
      expect(line).toContain("openRouterConfig?: string | null");
      expect(line).not.toContain("openrouterConfig");
    }
  });

  it("maps the Tauri ApiKeyView wire format including openRouterConfig", async () => {
    invokeMock.mockResolvedValue([wireApiKey()]);

    const apiKeys = await new LocalApiKeyRepo().listApiKeys();

    expect(invokeMock).toHaveBeenCalledWith("api_key_list");
    expect(apiKeys).toEqual([
      {
        id: "key-1",
        name: "OpenRouter",
        provider: "openrouter",
        createdAt: new Date(createdAt).toISOString(),
        keySuffix: "wxyz",
        keyFull: null,
        transcriptionModel: "openai/whisper-1",
        postProcessingModel: "openai/gpt-4o-mini",
        openRouterConfig,
        baseUrl: "https://openrouter.ai/api/v1",
        azureRegion: "eastus",
        includeV1Path: true,
      },
    ]);
  });

  it("defaults omitted or empty optional fields to null without warning", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    invokeMock.mockResolvedValue([
      {
        id: "key-1",
        name: "OpenAI",
        provider: "openai",
        createdAt,
      },
      wireApiKey({ openRouterConfig: "" }),
    ]);

    const [omitted, emptyConfig] = await new LocalApiKeyRepo().listApiKeys();

    expect(omitted).toEqual({
      id: "key-1",
      name: "OpenAI",
      provider: "openai",
      createdAt: new Date(createdAt).toISOString(),
      keySuffix: null,
      keyFull: null,
      transcriptionModel: null,
      postProcessingModel: null,
      openRouterConfig: null,
      baseUrl: null,
      azureRegion: null,
      includeV1Path: null,
    });
    expect(emptyConfig.openRouterConfig).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it("warns and returns null when openRouterConfig contains invalid JSON", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    invokeMock.mockResolvedValue([
      wireApiKey({ openRouterConfig: "{not-valid-json" }),
    ]);

    const [apiKey] = await new LocalApiKeyRepo().listApiKeys();

    expect(apiKey.openRouterConfig).toBeNull();
    expect(apiKey.transcriptionModel).toBe("openai/whisper-1");
    expect(apiKey.keySuffix).toBe("wxyz");
    expect(warn).toHaveBeenCalledWith(
      "Failed to parse OpenRouter config",
      expect.any(Error),
    );
  });

  it("serializes openRouterConfig and maps the update response", async () => {
    invokeMock.mockResolvedValue(wireApiKey());

    const updated = await new LocalApiKeyRepo().updateApiKey({
      id: "key-1",
      transcriptionModel: "openai/whisper-1",
      postProcessingModel: "openai/gpt-4o-mini",
      openRouterConfig,
      baseUrl: "https://openrouter.ai/api/v1",
      azureRegion: "eastus",
      includeV1Path: true,
    });

    expect(invokeMock).toHaveBeenCalledWith("api_key_update", {
      request: {
        id: "key-1",
        transcriptionModel: "openai/whisper-1",
        postProcessingModel: "openai/gpt-4o-mini",
        openRouterConfig: JSON.stringify(openRouterConfig),
        baseUrl: "https://openrouter.ai/api/v1",
        azureRegion: "eastus",
        includeV1Path: true,
      },
    });
    expect(updated.id).toBe("key-1");
    expect(updated.openRouterConfig).toEqual(openRouterConfig);
    expect(updated.provider).toBe("openrouter");
  });

  it("sends null when clearing openRouterConfig", async () => {
    invokeMock.mockResolvedValue(wireApiKey({ openRouterConfig: undefined }));

    const updated = await new LocalApiKeyRepo().updateApiKey({
      id: "key-1",
      openRouterConfig: null,
    });

    expect(invokeMock).toHaveBeenCalledWith("api_key_update", {
      request: {
        id: "key-1",
        openRouterConfig: null,
      },
    });
    expect(updated.openRouterConfig).toBeNull();
  });

  it("leaves openRouterConfig undefined when not part of the update", async () => {
    invokeMock.mockResolvedValue(wireApiKey());

    await new LocalApiKeyRepo().updateApiKey({ id: "key-1", name: "Renamed" });

    const [, args] = invokeMock.mock.calls[0];
    expect(args.request).toEqual({
      id: "key-1",
      name: "Renamed",
      openRouterConfig: undefined,
    });
    expect(args.request).not.toHaveProperty("openrouterConfig");
  });
});
