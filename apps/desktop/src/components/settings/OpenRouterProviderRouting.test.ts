import type { ApiKey } from "@voquill/types";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_APP_STATE } from "../../state/app.state";
import { produceAppState, setAppState } from "../../store";

const loadOpenRouterProviders = vi.hoisted(() => vi.fn());

vi.mock("../../actions/app.actions", () => ({
  showErrorSnackbar: vi.fn(),
}));

vi.mock("../../actions/openrouter.actions", () => ({
  loadOpenRouterProviders,
  updateOpenRouterProviderRouting: vi.fn(),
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

import { OpenRouterProviderRouting } from "./OpenRouterProviderRouting";

const renderWithIntl = (element: React.ReactElement) =>
  renderToStaticMarkup(element);

const seedKey = (apiKey: ApiKey) => {
  produceAppState((draft) => {
    draft.apiKeyById[apiKey.id] = apiKey;
  });
};

const apiKey: ApiKey = {
  id: "key-a",
  name: "OpenRouter",
  provider: "openrouter",
  createdAt: "2026-01-01T00:00:00.000Z",
  keyFull: "fake-key",
};

beforeEach(() => {
  setAppState(INITIAL_APP_STATE, true);
  loadOpenRouterProviders.mockReset();
});

describe("OpenRouterProviderRouting", () => {
  it("shows a provider load error with a retry action", () => {
    seedKey(apiKey);
    produceAppState((draft) => {
      draft.settings.openRouterProvidersStatus = "error";
    });

    const html = renderWithIntl(
      createElement(OpenRouterProviderRouting, { apiKeyId: apiKey.id }),
    );

    expect(html).toContain("Couldn&#x27;t load available providers.");
    expect(html).toContain("Retry");
  });

  it("disables the provider retry action when the panel is disabled", () => {
    seedKey(apiKey);
    produceAppState((draft) => {
      draft.settings.openRouterProvidersStatus = "error";
    });

    const html = renderWithIntl(
      createElement(OpenRouterProviderRouting, {
        apiKeyId: apiKey.id,
        disabled: true,
      }),
    );

    expect(html).toMatch(/<button[^>]*disabled[^>]*>Retry<\/button>/);
  });

  it("summarizes configured provider order in the collapsed state", () => {
    seedKey({
      ...apiKey,
      openRouterConfig: {
        providerRouting: {
          order: ["anthropic", "openai", "google"],
        },
      },
    });
    produceAppState((draft) => {
      draft.settings.openRouterProviders = [
        { name: "Anthropic", slug: "anthropic" },
        { name: "OpenAI", slug: "openai" },
        { name: "Google", slug: "google" },
      ];
      draft.settings.openRouterProvidersStatus = "success";
    });

    const html = renderWithIntl(
      createElement(OpenRouterProviderRouting, { apiKeyId: apiKey.id }),
    );

    expect(html).toContain("(Anthropic, OpenAI +1)");
  });
});
