import type { ApiKey } from "@voquill/types";
import {
  OPENROUTER_DEFAULT_TRANSCRIPTION_MODEL,
  OPENROUTER_FAVORITE_MODELS,
} from "@voquill/voice-ai";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_APP_STATE } from "../../state/app.state";
import { produceAppState, setAppState } from "../../store";

vi.mock("../../actions/openrouter.actions", () => ({
  loadOpenRouterModels: vi.fn(),
  setOpenRouterSearchQuery: vi.fn(),
  toggleOpenRouterFavoriteModel: vi.fn(),
}));

vi.mock("../../repos", () => ({
  getModelProviderRepo: vi.fn(),
}));

vi.mock("../../store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../store")>();
  return {
    ...actual,
    useAppStore: <T>(
      selector: (state: ReturnType<typeof actual.getAppState>) => T,
    ) => selector(actual.getAppState()),
  };
});

vi.mock("react-intl", () => ({
  FormattedMessage: ({ defaultMessage }: { defaultMessage: string }) =>
    defaultMessage,
  useIntl: () => ({
    formatMessage: ({ defaultMessage }: { defaultMessage: string }) =>
      defaultMessage,
  }),
}));

import {
  getOpenRouterPickerItemKey,
  ModelRow,
  OpenRouterModelPicker,
  resolveOpenRouterFavoriteIds,
  resolveOpenRouterModelsLoad,
} from "./OpenRouterModelPicker";
import { getOpenRouterKeySignature } from "../../utils/openrouter.utils";

const renderWithIntl = (element: React.ReactElement) =>
  renderToStaticMarkup(element);

const seedKey = (apiKey: ApiKey) => {
  produceAppState((draft) => {
    draft.apiKeyById[apiKey.id] = apiKey;
  });
};

beforeEach(() => {
  setAppState(INITIAL_APP_STATE, true);
});

describe("resolveOpenRouterFavoriteIds", () => {
  it("falls back to default favorites when custom favorites are missing", () => {
    expect(resolveOpenRouterFavoriteIds(undefined, false)).toEqual(
      new Set(OPENROUTER_FAVORITE_MODELS),
    );
    expect(resolveOpenRouterFavoriteIds(null, false)).toEqual(
      new Set(OPENROUTER_FAVORITE_MODELS),
    );
    expect(resolveOpenRouterFavoriteIds(null, true)).toEqual(
      new Set([OPENROUTER_DEFAULT_TRANSCRIPTION_MODEL]),
    );
  });

  it("keeps an explicitly empty custom favorites list", () => {
    expect(resolveOpenRouterFavoriteIds([], false)).toEqual(new Set());
    expect(resolveOpenRouterFavoriteIds([], true)).toEqual(new Set());
  });

  it("uses the user's favorites when present", () => {
    expect(resolveOpenRouterFavoriteIds(["openai/gpt-5"], false)).toEqual(
      new Set(["openai/gpt-5"]),
    );
  });
});

describe("getOpenRouterPickerItemKey", () => {
  it("keys models by id so favorites reordering keeps row identity", () => {
    const model = { id: "openai/gpt-5", name: "GPT-5" };
    const key = getOpenRouterPickerItemKey({
      type: "model",
      model,
      isFavorite: true,
    });

    expect(key).toBe("model:openai/gpt-5");
    expect(
      getOpenRouterPickerItemKey({
        type: "model",
        model,
        isFavorite: false,
      }),
    ).toBe(key);
    expect(
      getOpenRouterPickerItemKey({
        type: "model",
        model: { id: "anthropic/claude", name: "Claude" },
        isFavorite: true,
      }),
    ).not.toBe(key);
  });

  it("keys headers and dividers separately", () => {
    expect(
      getOpenRouterPickerItemKey({
        type: "header",
        section: "favorites",
        count: 2,
      }),
    ).toBe("header:favorites");
    expect(
      getOpenRouterPickerItemKey({
        type: "header",
        section: "all",
        count: 10,
      }),
    ).toBe("header:all");
    expect(getOpenRouterPickerItemKey({ type: "divider" })).toBe("divider");
  });
});

describe("ModelRow", () => {
  const renderRow = (props: Partial<React.ComponentProps<typeof ModelRow>>) =>
    renderWithIntl(
      createElement(ModelRow, {
        model: { id: "openai/gpt-5", name: "GPT-5" },
        selected: false,
        isFavorite: false,
        disabled: false,
        onSelect: vi.fn(),
        onToggleFavorite: vi.fn(),
        ...props,
      }),
    );

  it("always renders an accessible favorite toggle, including without hover", () => {
    const html = renderRow({});
    expect(html).toContain('aria-label="Add to favorites"');
    expect(html).toContain('aria-pressed="false"');
  });

  it("marks favorites as pressed and switches the label", () => {
    const html = renderRow({ isFavorite: true });
    expect(html).toContain('aria-label="Remove from favorites"');
    expect(html).toContain('aria-pressed="true"');
  });

  it("disables row selection and the favorite toggle when disabled", () => {
    const html = renderRow({ disabled: true });
    expect(html).toContain('aria-disabled="true"');
    expect(html).toMatch(/<button[^>]*disabled/);
  });
});

describe("resolveOpenRouterModelsLoad", () => {
  it("loads when expanded and the key signature changes", () => {
    expect(resolveOpenRouterModelsLoad(null, "key-a::secret-a", false)).toEqual(
      {
        shouldLoad: false,
        attemptedKeySignature: null,
      },
    );
    expect(resolveOpenRouterModelsLoad(null, "key-a::secret-a", true)).toEqual({
      shouldLoad: true,
      attemptedKeySignature: "key-a::secret-a",
    });
    expect(
      resolveOpenRouterModelsLoad("key-a::secret-a", "key-a::secret-a", true),
    ).toEqual({
      shouldLoad: false,
      attemptedKeySignature: "key-a::secret-a",
    });
  });

  it("reloads when switching keys or rotating the same key secret", () => {
    const keyA = getOpenRouterKeySignature("key-a", "secret-a");
    const keyB = getOpenRouterKeySignature("key-b", "secret-b");
    const rotatedKeyB = getOpenRouterKeySignature("key-b", "secret-b-2");

    const attemptA = resolveOpenRouterModelsLoad(null, keyA, true);
    expect(attemptA.shouldLoad).toBe(true);

    const switchedToB = resolveOpenRouterModelsLoad(
      attemptA.attemptedKeySignature,
      keyB,
      true,
    );
    expect(switchedToB).toEqual({
      shouldLoad: true,
      attemptedKeySignature: keyB,
    });

    expect(
      resolveOpenRouterModelsLoad(
        switchedToB.attemptedKeySignature,
        keyB,
        false,
      ).shouldLoad,
    ).toBe(false);
    expect(
      resolveOpenRouterModelsLoad(switchedToB.attemptedKeySignature, keyB, true)
        .shouldLoad,
    ).toBe(false);

    expect(
      resolveOpenRouterModelsLoad(
        switchedToB.attemptedKeySignature,
        rotatedKeyB,
        true,
      ),
    ).toEqual({
      shouldLoad: true,
      attemptedKeySignature: rotatedKeyB,
    });
  });
});

describe("OpenRouterModelPicker", () => {
  it("shows the selected model in the collapsed state", () => {
    const apiKey: ApiKey = {
      id: "key-a",
      name: "OpenRouter",
      provider: "openrouter",
      createdAt: "2026-01-01T00:00:00.000Z",
      keyFull: "fake-key",
    };
    seedKey(apiKey);
    produceAppState((draft) => {
      draft.settings.openRouterModels = [
        {
          id: "openai/gpt-5",
          name: "GPT-5",
          context_length: 4096,
          pricing: { prompt: "0", completion: "0" },
        },
      ];
      draft.settings.openRouterModelsStatus = "success";
    });

    const html = renderWithIntl(
      createElement(OpenRouterModelPicker, {
        apiKeyId: apiKey.id,
        selectedModel: "openai/gpt-5",
        onModelSelect: vi.fn(),
      }),
    );

    expect(html).toContain("GPT-5");
  });

  it("renders the fallback model id when the model list is not loaded", () => {
    const html = renderWithIntl(
      createElement(OpenRouterModelPicker, {
        apiKeyId: "key-a",
        selectedModel: "openai/gpt-5",
        onModelSelect: vi.fn(),
        disabled: true,
      }),
    );

    expect(html).toContain("openai/gpt-5");
  });
});
