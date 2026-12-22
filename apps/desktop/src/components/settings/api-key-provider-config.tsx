import type { ReactNode } from "react";
import type { ApiKeyProvider } from "@voquill/types";
import {
  type CustomFetch,
  aldeaTestIntegration,
  assemblyaiTestIntegration,
  atlascloudTestIntegration,
  azureOpenAITestIntegration,
  azureTestIntegration,
  cerebrasTestIntegration,
  cheaperinferenceTestIntegration,
  claudeTestIntegration,
  deepgramTestIntegration,
  deepseekTestIntegration,
  elevenlabsTestIntegration,
  geminiTestIntegration,
  groqTestIntegration,
  openaiCompatibleTestIntegration,
  openllmTestIntegration,
  openaiTestIntegration,
  openrouterTestIntegration,
  xaiTestIntegration,
} from "@voquill/voice-ai";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import {
  defineMessages,
  FormattedMessage,
  type MessageDescriptor,
} from "react-intl";
import { getIntl } from "../../i18n/intl";
import type { SettingsApiKey } from "../../state/settings.state";
import {
  OLLAMA_DEFAULT_URL,
  ollamaTestIntegration,
} from "../../utils/ollama.utils";
import {
  assertOpenRouterHttpsUrl,
  OPENAI_COMPATIBLE_DEFAULT_URL,
} from "../../utils/openai-compatible.utils";
import { speachesTestIntegration } from "../../utils/speaches.utils";
import type { ApiKeyListContext } from "./ApiKeyList";

export type ProviderFieldDescriptor = {
  key: string;
  label: ReactNode;
  placeholder: string | MessageDescriptor;
  helperText?: ReactNode;
  type?: "password" | "text";
  required: boolean;
};

export type ProviderFormConfig = {
  displayName: string;
  fields: ProviderFieldDescriptor[];
  showIncludeV1Path?: boolean;
  defaultBaseUrl?: string;
  testIntegration: (
    apiKey: SettingsApiKey,
    context: ApiKeyListContext,
  ) => Promise<boolean>;
};

const messages = defineMessages({
  apiKeyPlaceholder: { defaultMessage: "Paste your API key" },
  optionalApiKeyPlaceholder: {
    defaultMessage: "Leave empty if not required",
  },
  azureOpenAiApiKeyPlaceholder: {
    defaultMessage: "Paste your Azure OpenAI API key",
  },
  azureRegionPlaceholder: {
    defaultMessage: "e.g., eastus, westus, northeurope",
  },
  azureSubscriptionKeyPlaceholder: {
    defaultMessage: "Paste your Azure subscription key",
  },
});

const API_KEY_FIELD: ProviderFieldDescriptor = {
  key: "apiKey",
  label: <FormattedMessage defaultMessage="API key" />,
  placeholder: messages.apiKeyPlaceholder,
  type: "password",
  required: true,
};

const OPTIONAL_API_KEY_FIELD: ProviderFieldDescriptor = {
  ...API_KEY_FIELD,
  label: <FormattedMessage defaultMessage="API key (optional)" />,
  placeholder: messages.optionalApiKeyPlaceholder,
  helperText: (
    <FormattedMessage defaultMessage="Only needed if your instance requires authentication" />
  ),
  required: false,
};

function requireApiKey(apiKey: SettingsApiKey): string {
  if (!apiKey.keyFull) {
    throw new Error(
      getIntl().formatMessage({
        defaultMessage: "The stored API key value is unavailable.",
      }),
    );
  }
  return apiKey.keyFull;
}

type StandardTestFn = (args: {
  apiKey: string;
  customFetch?: CustomFetch;
}) => Promise<boolean>;

function standardTestConfig(
  testFn: StandardTestFn,
): ProviderFormConfig["testIntegration"] {
  return (apiKey) =>
    testFn({ apiKey: requireApiKey(apiKey), customFetch: tauriFetch });
}

const STANDARD_PROVIDERS: Record<
  string,
  {
    displayName: string;
    testFn: StandardTestFn;
  }
> = {
  groq: { displayName: "Groq", testFn: groqTestIntegration },
  openai: { displayName: "OpenAI", testFn: openaiTestIntegration },
  openrouter: { displayName: "OpenRouter", testFn: openrouterTestIntegration },
  aldea: { displayName: "Aldea", testFn: aldeaTestIntegration },
  assemblyai: { displayName: "AssemblyAI", testFn: assemblyaiTestIntegration },
  deepgram: { displayName: "Deepgram", testFn: deepgramTestIntegration },
  elevenlabs: { displayName: "ElevenLabs", testFn: elevenlabsTestIntegration },
  deepseek: { displayName: "DeepSeek", testFn: deepseekTestIntegration },
  gemini: { displayName: "Gemini", testFn: geminiTestIntegration },
  claude: { displayName: "Claude", testFn: claudeTestIntegration },
  cerebras: { displayName: "Cerebras", testFn: cerebrasTestIntegration },
  xai: { displayName: "xAI Grok", testFn: xaiTestIntegration },
  cheaperinference: {
    displayName: "Cheaper Inference",
    testFn: (args) =>
      cheaperinferenceTestIntegration({ ...args, customFetch: tauriFetch }),
  },
  openllm: {
    displayName: "OpenLLM",
    testFn: (args) =>
      openllmTestIntegration({ ...args, customFetch: tauriFetch }),
  },
  atlascloud: {
    displayName: "Atlas Cloud",
    testFn: (args) =>
      atlascloudTestIntegration({ ...args, customFetch: tauriFetch }),
  },
};

function buildStandardConfig(provider: string): ProviderFormConfig {
  const entry = STANDARD_PROVIDERS[provider]!;
  return {
    displayName: entry.displayName,
    fields: [API_KEY_FIELD],
    testIntegration: standardTestConfig(entry.testFn),
  };
}

const OLLAMA_CONFIG: ProviderFormConfig = {
  displayName: "Ollama",
  defaultBaseUrl: OLLAMA_DEFAULT_URL,
  fields: [
    {
      key: "baseUrl",
      label: <FormattedMessage defaultMessage="Base URL" />,
      placeholder: OLLAMA_DEFAULT_URL,
      helperText: (
        <FormattedMessage defaultMessage="Leave empty to use the default URL" />
      ),
      required: false,
    },
    OPTIONAL_API_KEY_FIELD,
  ],
  testIntegration: (apiKey) =>
    ollamaTestIntegration({
      baseUrl: apiKey.baseUrl || OLLAMA_DEFAULT_URL,
      apiKey: apiKey.keyFull || undefined,
    }),
};

function getOpenAICompatibleConfig(
  context: ApiKeyListContext,
): ProviderFormConfig {
  const fields: ProviderFieldDescriptor[] = [
    {
      key: "baseUrl",
      label: <FormattedMessage defaultMessage="Base URL" />,
      placeholder: OPENAI_COMPATIBLE_DEFAULT_URL,
      helperText: (
        <FormattedMessage defaultMessage="Leave empty to use the default URL" />
      ),
      required: false,
    },
    OPTIONAL_API_KEY_FIELD,
  ];
  if (context === "transcription") {
    fields.push({
      key: "transcriptionModel",
      label: <FormattedMessage defaultMessage="Model" />,
      placeholder: "whisper-1",
      helperText: (
        <FormattedMessage defaultMessage="Transcription model name (e.g. whisper-1, gpt-4o-transcribe)" />
      ),
      required: false,
    });
  }
  return {
    displayName: getIntl().formatMessage({
      defaultMessage: "OpenAI Compatible",
    }),
    defaultBaseUrl: OPENAI_COMPATIBLE_DEFAULT_URL,
    showIncludeV1Path: true,
    fields,
    testIntegration: async (apiKey) => {
      const baseUrl = apiKey.baseUrl || OPENAI_COMPATIBLE_DEFAULT_URL;
      assertOpenRouterHttpsUrl(baseUrl);
      return openaiCompatibleTestIntegration({
        baseUrl,
        apiKey: apiKey.keyFull || undefined,
      });
    },
  };
}

const SPEACHES_CONFIG: ProviderFormConfig = {
  displayName: "Speaches",
  defaultBaseUrl: "http://localhost:8000",
  fields: [
    {
      key: "baseUrl",
      label: <FormattedMessage defaultMessage="Speaches URL" />,
      placeholder: "http://localhost:8000",
      helperText: (
        <FormattedMessage defaultMessage="URL of your local Speaches Docker instance" />
      ),
      required: false,
    },
    {
      key: "transcriptionModel",
      label: <FormattedMessage defaultMessage="Model" />,
      placeholder: "Systran/faster-whisper-large-v3",
      helperText: (
        <FormattedMessage defaultMessage="Whisper model ID available in your Speaches instance" />
      ),
      required: false,
    },
  ],
  testIntegration: (apiKey) =>
    speachesTestIntegration({
      baseUrl: apiKey.baseUrl || "http://localhost:8000",
    }),
};

const AZURE_OPENAI_CONFIG: ProviderFormConfig = {
  displayName: "Azure OpenAI",
  fields: [
    {
      key: "baseUrl",
      label: <FormattedMessage defaultMessage="Azure OpenAI Endpoint" />,
      placeholder: "https://my-resource.openai.azure.com",
      helperText: (
        <FormattedMessage defaultMessage="Your Azure OpenAI resource endpoint URL" />
      ),
      required: true,
    },
    {
      ...API_KEY_FIELD,
      placeholder: messages.azureOpenAiApiKeyPlaceholder,
    },
  ],
  testIntegration: (apiKey) => {
    const key = requireApiKey(apiKey);
    if (!apiKey.baseUrl) {
      throw new Error(
        getIntl().formatMessage({
          defaultMessage: "Azure OpenAI endpoint is required.",
        }),
      );
    }
    return azureOpenAITestIntegration({
      apiKey: key,
      endpoint: apiKey.baseUrl,
    });
  },
};

const AZURE_STT_CONFIG: ProviderFormConfig = {
  displayName: "Azure",
  fields: [
    {
      key: "azureRegion",
      label: <FormattedMessage defaultMessage="Azure Region" />,
      placeholder: messages.azureRegionPlaceholder,
      helperText: (
        <FormattedMessage defaultMessage="Azure service region for Speech-to-Text" />
      ),
      required: true,
    },
    {
      ...API_KEY_FIELD,
      label: <FormattedMessage defaultMessage="Subscription Key" />,
      placeholder: messages.azureSubscriptionKeyPlaceholder,
    },
  ],
  testIntegration: (apiKey) => {
    const key = requireApiKey(apiKey);
    if (!apiKey.azureRegion) {
      throw new Error(
        getIntl().formatMessage({
          defaultMessage: "Azure region is required.",
        }),
      );
    }
    return azureTestIntegration({
      subscriptionKey: key,
      region: apiKey.azureRegion,
    });
  },
};

export function getProviderFormConfig(
  provider: ApiKeyProvider,
  context: ApiKeyListContext,
): ProviderFormConfig {
  if (provider === "azure") {
    return context === "transcription" ? AZURE_STT_CONFIG : AZURE_OPENAI_CONFIG;
  }
  if (provider === "ollama") return OLLAMA_CONFIG;
  if (provider === "openai-compatible")
    return getOpenAICompatibleConfig(context);
  if (provider === "speaches") return SPEACHES_CONFIG;
  return buildStandardConfig(provider);
}
