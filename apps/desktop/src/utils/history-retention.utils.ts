import type { UserPreferences } from "@voquill/types";

export const DEFAULT_HISTORY_RETENTION_LIMIT = 20;
export const MIN_HISTORY_RETENTION_LIMIT = 1;
export const MAX_HISTORY_RETENTION_LIMIT = 1000;

export const normalizeHistoryRetentionLimit = (
  value: number | null | undefined,
): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_HISTORY_RETENTION_LIMIT;
  }

  return Math.min(
    MAX_HISTORY_RETENTION_LIMIT,
    Math.max(MIN_HISTORY_RETENTION_LIMIT, Math.floor(value)),
  );
};

export const getEffectiveHistoryRetentionLimit = (
  preferences:
    | Pick<UserPreferences, "historyRetentionLimit">
    | null
    | undefined,
): number => {
  return normalizeHistoryRetentionLimit(preferences?.historyRetentionLimit);
};

export const resolveHistoryRetentionLimit = (
  preferences:
    | Pick<UserPreferences, "historyRetentionLimit">
    | null
    | undefined,
): number | null => {
  if (!preferences) {
    return null;
  }

  return normalizeHistoryRetentionLimit(preferences.historyRetentionLimit);
};
