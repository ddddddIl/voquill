import {
  DEFAULT_TRANSCRIPTION_CONCURRENCY,
  DEFAULT_TRANSCRIPTION_MAX_ATTEMPTS,
  DEFAULT_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
} from "../utils/transcription-options.utils";

export type LocalState = {
  assistantModeEnabled: boolean;
  pureModeEnabled?: boolean;
  powerModeEnabled: boolean;
  lastDictationReminderShownAt: number | null;
  lastDictatedAt: number | null;
  lastSeenTrialExtensionClaimedAt: string | null;
  featureSeenAt: string | null;
  disablePillRewards: boolean;
  accurateDictationEnabled?: boolean;
  hasHiddenTrialExtensionCard: boolean;
  disableAutoStyleLoading?: boolean;
  /** Dismissed event reminders by event key, with when each stops mattering. */
  dismissedEventReminders?: Record<string, number>;
  transcriptionConcurrency?: number;
  transcriptionMaxSegmentSeconds?: number;
  transcriptionMaxAttempts?: number;
};

export const INITIAL_LOCAL_STATE: LocalState = {
  assistantModeEnabled: false,
  pureModeEnabled: false,
  powerModeEnabled: false,
  lastDictationReminderShownAt: null,
  lastDictatedAt: null,
  lastSeenTrialExtensionClaimedAt: null,
  featureSeenAt: null,
  disablePillRewards: false,
  accurateDictationEnabled: false,
  hasHiddenTrialExtensionCard: false,
  disableAutoStyleLoading: false,
  transcriptionConcurrency: DEFAULT_TRANSCRIPTION_CONCURRENCY,
  transcriptionMaxSegmentSeconds: DEFAULT_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
  transcriptionMaxAttempts: DEFAULT_TRANSCRIPTION_MAX_ATTEMPTS,
};
