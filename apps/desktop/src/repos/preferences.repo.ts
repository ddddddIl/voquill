import {
  AgentMode,
  DEFAULT_CLIPBOARD_EXCLUDE_HISTORY,
  DEFAULT_INSERTION_METHOD,
  DEFAULT_TYPING_NEWLINE_MODE,
  DictationPillVisibility,
  Nullable,
  normalizeInsertionMethod,
  PostProcessingMode,
  TranscriptionMode,
  UserPreferences,
} from "@voquill/types";
import { invoke } from "@tauri-apps/api/core";
import {
  DEFAULT_DICTATION_LIMIT_MINUTES,
  normalizeDictationLimitMinutes,
} from "../utils/dictation-limit.utils";
import {
  DEFAULT_HISTORY_RETENTION_LIMIT,
  normalizeHistoryRetentionLimit,
} from "../utils/history-retention.utils";
import { assertInsertionMethodSupported } from "../utils/input-capabilities.utils";
import { PRIMARY_LANGUAGE_SENTINEL } from "../utils/language.utils";
import { normalizeTypingNewlineMode } from "../utils/output-policy.utils";
import { getEffectivePillVisibility, LOCAL_USER_ID } from "../utils/user.utils";
import { BaseRepo } from "./base.repo";

type LocalUserPreferences = {
  userId: string;
  transcriptionMode: Nullable<TranscriptionMode>;
  transcriptionApiKeyId: Nullable<string>;
  transcriptionDevice: Nullable<string>;
  transcriptionModelSize: Nullable<string>;
  postProcessingMode: Nullable<string>;
  postProcessingApiKeyId: Nullable<string>;
  postProcessingOllamaUrl: Nullable<string>;
  postProcessingOllamaModel: Nullable<string>;
  activeToneId: Nullable<string>;
  gotStartedAt: Nullable<number>;
  gpuEnumerationEnabled: boolean;
  agentMode: Nullable<AgentMode>;
  agentModeApiKeyId: Nullable<string>;
  openclawGatewayUrl: Nullable<string>;
  openclawToken: Nullable<string>;
  lastSeenFeature: Nullable<string>;
  isEnterprise: boolean;
  languageSwitchEnabled: boolean;
  secondaryDictationLanguage: Nullable<string>;
  activeDictationLanguage: Nullable<string>;
  preferredMicrophone: Nullable<string>;
  ignoreUpdateDialog: boolean;
  incognitoModeEnabled: boolean;
  incognitoModeIncludeInStats: boolean;
  dictationLimitMinutes?: Nullable<number>;
  historyRetentionLimit?: Nullable<number>;
  dictationPillVisibility: DictationPillVisibility;
  realtimeOutputEnabled: boolean;
  remoteOutputEnabled: boolean;
  remoteTargetDeviceId: Nullable<string>;
  remoteReceiverPort: Nullable<number>;
  remoteReceiverAutoStart: boolean;
  dictationAudioDim: number;
  pasteKeybind: Nullable<string>;
  useNewBackend: boolean;
  menuBarIconHidden: boolean;
  insertionMethod: Nullable<string>;
  typingNewlineMode: Nullable<string>;
  clipboardExcludeHistory: Nullable<boolean>;
  typingSpeedMs: Nullable<number>;
};

// Normalize post-processing mode for backwards compatibility
// "ollama" mode is no longer supported - treat it as "none" (user needs to re-add Ollama via API keys)
const normalizePostProcessingMode = (
  mode: Nullable<string>,
): Nullable<PostProcessingMode> => {
  if (!mode) return null;
  if (mode === "api" || mode === "cloud" || mode === "none") {
    return mode;
  }
  // "ollama" or any other unknown mode falls back to "none"
  return "none";
};

export const fromLocalPreferences = (
  preferences: LocalUserPreferences,
): UserPreferences => {
  const insertionMethod =
    normalizeInsertionMethod(preferences.insertionMethod) ??
    DEFAULT_INSERTION_METHOD;
  const typingNewlineMode = normalizeTypingNewlineMode(
    preferences.typingNewlineMode,
  );
  return {
    userId: preferences.userId,
    transcriptionMode: preferences.transcriptionMode,
    transcriptionApiKeyId: preferences.transcriptionApiKeyId,
    transcriptionDevice: preferences.transcriptionDevice,
    transcriptionModelSize: preferences.transcriptionModelSize,
    postProcessingMode: normalizePostProcessingMode(
      preferences.postProcessingMode,
    ),
    postProcessingApiKeyId: preferences.postProcessingApiKeyId,
    postProcessingOllamaUrl: preferences.postProcessingOllamaUrl,
    postProcessingOllamaModel: preferences.postProcessingOllamaModel,
    activeToneId: preferences.activeToneId,
    gotStartedAt: preferences.gotStartedAt,
    gpuEnumerationEnabled: preferences.gpuEnumerationEnabled,
    agentMode: preferences.agentMode,
    agentModeApiKeyId: preferences.agentModeApiKeyId,
    openclawGatewayUrl: preferences.openclawGatewayUrl ?? null,
    openclawToken: preferences.openclawToken ?? null,
    lastSeenFeature: preferences.lastSeenFeature,
    isEnterprise: preferences.isEnterprise,
    activeDictationLanguage: preferences.activeDictationLanguage ?? null,
    preferredMicrophone: preferences.preferredMicrophone ?? null,
    ignoreUpdateDialog: preferences.ignoreUpdateDialog ?? false,
    incognitoModeEnabled: preferences.incognitoModeEnabled ?? false,
    incognitoModeIncludeInStats:
      preferences.incognitoModeIncludeInStats ?? false,
    dictationLimitMinutes: normalizeDictationLimitMinutes(
      preferences.dictationLimitMinutes,
    ),
    historyRetentionLimit: normalizeHistoryRetentionLimit(
      preferences.historyRetentionLimit,
    ),
    dictationPillVisibility: getEffectivePillVisibility(
      preferences.dictationPillVisibility,
    ),
    realtimeOutputEnabled: preferences.realtimeOutputEnabled ?? false,
    remoteOutputEnabled: preferences.remoteOutputEnabled ?? false,
    remoteTargetDeviceId: preferences.remoteTargetDeviceId ?? null,
    remoteReceiverPort: preferences.remoteReceiverPort ?? null,
    remoteReceiverAutoStart: preferences.remoteReceiverAutoStart ?? false,
    dictationAudioDim: preferences.dictationAudioDim ?? 1.0,
    pasteKeybind: preferences.pasteKeybind ?? null,
    menuBarIconHidden: preferences.menuBarIconHidden ?? false,
    insertionMethod,
    typingNewlineMode:
      insertionMethod === "type" && typingNewlineMode == null
        ? DEFAULT_TYPING_NEWLINE_MODE
        : typingNewlineMode,
    clipboardExcludeHistory:
      preferences.clipboardExcludeHistory ?? DEFAULT_CLIPBOARD_EXCLUDE_HISTORY,
    typingSpeedMs: preferences.typingSpeedMs ?? null,
  };
};

export const toLocalPreferences = (
  preferences: UserPreferences,
): LocalUserPreferences => ({
  userId: LOCAL_USER_ID,
  transcriptionMode: preferences.transcriptionMode ?? null,
  transcriptionApiKeyId: preferences.transcriptionApiKeyId ?? null,
  transcriptionDevice: preferences.transcriptionDevice ?? null,
  transcriptionModelSize: preferences.transcriptionModelSize ?? null,
  postProcessingMode: preferences.postProcessingMode ?? null,
  postProcessingApiKeyId: preferences.postProcessingApiKeyId ?? null,
  postProcessingOllamaUrl: preferences.postProcessingOllamaUrl ?? null,
  postProcessingOllamaModel: preferences.postProcessingOllamaModel ?? null,
  activeToneId: preferences.activeToneId ?? null,
  gotStartedAt: preferences.gotStartedAt ?? null,
  gpuEnumerationEnabled: preferences.gpuEnumerationEnabled,
  agentMode: preferences.agentMode ?? null,
  agentModeApiKeyId: preferences.agentModeApiKeyId ?? null,
  openclawGatewayUrl: preferences.openclawGatewayUrl ?? null,
  openclawToken: preferences.openclawToken ?? null,
  lastSeenFeature: preferences.lastSeenFeature ?? null,
  isEnterprise: preferences.isEnterprise,
  languageSwitchEnabled: false,
  secondaryDictationLanguage: null,
  activeDictationLanguage:
    preferences.activeDictationLanguage ?? PRIMARY_LANGUAGE_SENTINEL,
  preferredMicrophone: preferences.preferredMicrophone ?? null,
  ignoreUpdateDialog: preferences.ignoreUpdateDialog ?? false,
  incognitoModeEnabled: preferences.incognitoModeEnabled ?? false,
  incognitoModeIncludeInStats: preferences.incognitoModeIncludeInStats ?? false,
  dictationLimitMinutes: normalizeDictationLimitMinutes(
    preferences.dictationLimitMinutes ?? DEFAULT_DICTATION_LIMIT_MINUTES,
  ),
  historyRetentionLimit: normalizeHistoryRetentionLimit(
    preferences.historyRetentionLimit ?? DEFAULT_HISTORY_RETENTION_LIMIT,
  ),
  dictationPillVisibility: getEffectivePillVisibility(
    preferences.dictationPillVisibility,
  ),
  realtimeOutputEnabled: preferences.realtimeOutputEnabled ?? false,
  remoteOutputEnabled: preferences.remoteOutputEnabled ?? false,
  remoteTargetDeviceId: preferences.remoteTargetDeviceId ?? null,
  remoteReceiverPort: preferences.remoteReceiverPort ?? null,
  remoteReceiverAutoStart: preferences.remoteReceiverAutoStart ?? false,
  dictationAudioDim: preferences.dictationAudioDim ?? 1.0,
  pasteKeybind: preferences.pasteKeybind ?? null,
  useNewBackend: true,
  menuBarIconHidden: preferences.menuBarIconHidden ?? false,
  insertionMethod: normalizeInsertionMethod(preferences.insertionMethod),
  typingNewlineMode: normalizeTypingNewlineMode(preferences.typingNewlineMode),
  clipboardExcludeHistory:
    preferences.clipboardExcludeHistory ?? DEFAULT_CLIPBOARD_EXCLUDE_HISTORY,
  typingSpeedMs: preferences.typingSpeedMs ?? null,
});

export abstract class BaseUserPreferencesRepo extends BaseRepo {
  abstract setUserPreferences(
    preferences: UserPreferences,
  ): Promise<UserPreferences>;
  abstract getUserPreferences(): Promise<Nullable<UserPreferences>>;
}

export class LocalUserPreferencesRepo extends BaseUserPreferencesRepo {
  async setUserPreferences(
    preferences: UserPreferences,
  ): Promise<UserPreferences> {
    await assertInsertionMethodSupported(
      normalizeInsertionMethod(preferences.insertionMethod),
    );
    const saved = await invoke<LocalUserPreferences>("user_preferences_set", {
      preferences: toLocalPreferences(preferences),
    });

    return fromLocalPreferences(saved);
  }

  async getUserPreferences(): Promise<Nullable<UserPreferences>> {
    const result = await invoke<Nullable<LocalUserPreferences>>(
      "user_preferences_get",
      {
        args: { userId: LOCAL_USER_ID },
      },
    );

    return result ? fromLocalPreferences(result) : null;
  }
}
