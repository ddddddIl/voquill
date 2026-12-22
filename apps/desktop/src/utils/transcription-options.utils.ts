import type { LocalState } from "../state/local.state";

export const DEFAULT_TRANSCRIPTION_CONCURRENCY = 1;
export const MIN_TRANSCRIPTION_CONCURRENCY = 1;
export const MAX_TRANSCRIPTION_CONCURRENCY = 10;

export const DEFAULT_TRANSCRIPTION_MAX_SEGMENT_SECONDS = 60;
export const MIN_TRANSCRIPTION_MAX_SEGMENT_SECONDS = 10;
export const MAX_TRANSCRIPTION_MAX_SEGMENT_SECONDS = 3600;

export const DEFAULT_TRANSCRIPTION_MAX_ATTEMPTS = 3;
export const MIN_TRANSCRIPTION_MAX_ATTEMPTS = 1;
export const MAX_TRANSCRIPTION_MAX_ATTEMPTS = 10;

type NormalizationBounds = {
  fallback: number;
  min: number;
  max: number;
};

const normalizeInRange = (
  value: number | null | undefined,
  { fallback, min, max }: NormalizationBounds,
): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }

  return Math.min(max, Math.max(min, Math.floor(value)));
};

export const normalizeTranscriptionConcurrency = (
  value: number | null | undefined,
): number =>
  normalizeInRange(value, {
    fallback: DEFAULT_TRANSCRIPTION_CONCURRENCY,
    min: MIN_TRANSCRIPTION_CONCURRENCY,
    max: MAX_TRANSCRIPTION_CONCURRENCY,
  });

export const normalizeTranscriptionMaxSegmentSeconds = (
  value: number | null | undefined,
): number =>
  normalizeInRange(value, {
    fallback: DEFAULT_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
    min: MIN_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
    max: MAX_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
  });

export const normalizeTranscriptionMaxAttempts = (
  value: number | null | undefined,
): number =>
  normalizeInRange(value, {
    fallback: DEFAULT_TRANSCRIPTION_MAX_ATTEMPTS,
    min: MIN_TRANSCRIPTION_MAX_ATTEMPTS,
    max: MAX_TRANSCRIPTION_MAX_ATTEMPTS,
  });

export type EffectiveTranscriptionOptions = {
  concurrency: number;
  maxSegmentSeconds: number;
  maxAttempts: number;
};

export const getEffectiveTranscriptionOptions = (state: {
  local: LocalState;
}): EffectiveTranscriptionOptions => ({
  concurrency: normalizeTranscriptionConcurrency(
    state.local.transcriptionConcurrency,
  ),
  maxSegmentSeconds: normalizeTranscriptionMaxSegmentSeconds(
    state.local.transcriptionMaxSegmentSeconds,
  ),
  maxAttempts: normalizeTranscriptionMaxAttempts(
    state.local.transcriptionMaxAttempts,
  ),
});
