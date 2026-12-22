import { describe, expect, it } from "vitest";
import { INITIAL_LOCAL_STATE } from "../state/local.state";
import {
  DEFAULT_TRANSCRIPTION_CONCURRENCY,
  DEFAULT_TRANSCRIPTION_MAX_ATTEMPTS,
  DEFAULT_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
  getEffectiveTranscriptionOptions,
  MAX_TRANSCRIPTION_CONCURRENCY,
  MAX_TRANSCRIPTION_MAX_ATTEMPTS,
  MAX_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
  MIN_TRANSCRIPTION_CONCURRENCY,
  MIN_TRANSCRIPTION_MAX_ATTEMPTS,
  MIN_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
  normalizeTranscriptionConcurrency,
  normalizeTranscriptionMaxAttempts,
  normalizeTranscriptionMaxSegmentSeconds,
} from "./transcription-options.utils";

describe("transcription option constants", () => {
  it("exposes the documented default and boundary values", () => {
    expect(DEFAULT_TRANSCRIPTION_CONCURRENCY).toBe(1);
    expect(MIN_TRANSCRIPTION_CONCURRENCY).toBe(1);
    expect(MAX_TRANSCRIPTION_CONCURRENCY).toBe(10);
    expect(DEFAULT_TRANSCRIPTION_MAX_SEGMENT_SECONDS).toBe(60);
    expect(MIN_TRANSCRIPTION_MAX_SEGMENT_SECONDS).toBe(10);
    expect(MAX_TRANSCRIPTION_MAX_SEGMENT_SECONDS).toBe(3600);
    expect(DEFAULT_TRANSCRIPTION_MAX_ATTEMPTS).toBe(3);
    expect(MIN_TRANSCRIPTION_MAX_ATTEMPTS).toBe(1);
    expect(MAX_TRANSCRIPTION_MAX_ATTEMPTS).toBe(10);
  });

  it("keeps the initial local state defaults in sync", () => {
    expect(INITIAL_LOCAL_STATE.transcriptionConcurrency).toBe(
      DEFAULT_TRANSCRIPTION_CONCURRENCY,
    );
    expect(INITIAL_LOCAL_STATE.transcriptionMaxSegmentSeconds).toBe(
      DEFAULT_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
    );
    expect(INITIAL_LOCAL_STATE.transcriptionMaxAttempts).toBe(
      DEFAULT_TRANSCRIPTION_MAX_ATTEMPTS,
    );
  });
});

describe("normalizeTranscriptionConcurrency", () => {
  const normalize = normalizeTranscriptionConcurrency;

  it("falls back to the default when the value is missing or invalid", () => {
    expect(normalize(undefined)).toBe(DEFAULT_TRANSCRIPTION_CONCURRENCY);
    expect(normalize(null)).toBe(DEFAULT_TRANSCRIPTION_CONCURRENCY);
    expect(normalize(Number.NaN)).toBe(DEFAULT_TRANSCRIPTION_CONCURRENCY);
    expect(normalize(Number.POSITIVE_INFINITY)).toBe(
      DEFAULT_TRANSCRIPTION_CONCURRENCY,
    );
    expect(normalize(Number.NEGATIVE_INFINITY)).toBe(
      DEFAULT_TRANSCRIPTION_CONCURRENCY,
    );
    expect(normalize("4" as unknown as number)).toBe(
      DEFAULT_TRANSCRIPTION_CONCURRENCY,
    );
  });

  it("clamps values outside the allowed range", () => {
    expect(normalize(0)).toBe(MIN_TRANSCRIPTION_CONCURRENCY);
    expect(normalize(-5)).toBe(MIN_TRANSCRIPTION_CONCURRENCY);
    expect(normalize(MAX_TRANSCRIPTION_CONCURRENCY + 1)).toBe(
      MAX_TRANSCRIPTION_CONCURRENCY,
    );
    expect(normalize(999)).toBe(MAX_TRANSCRIPTION_CONCURRENCY);
  });

  it("rounds decimals down within the allowed range", () => {
    expect(normalize(1.9)).toBe(1);
    expect(normalize(4.8)).toBe(4);
    expect(normalize(0.9)).toBe(MIN_TRANSCRIPTION_CONCURRENCY);
    expect(normalize(MAX_TRANSCRIPTION_CONCURRENCY + 0.5)).toBe(
      MAX_TRANSCRIPTION_CONCURRENCY,
    );
  });

  it("preserves valid values", () => {
    expect(normalize(MIN_TRANSCRIPTION_CONCURRENCY)).toBe(1);
    expect(normalize(5)).toBe(5);
    expect(normalize(MAX_TRANSCRIPTION_CONCURRENCY)).toBe(
      MAX_TRANSCRIPTION_CONCURRENCY,
    );
  });
});

describe("normalizeTranscriptionMaxSegmentSeconds", () => {
  const normalize = normalizeTranscriptionMaxSegmentSeconds;

  it("falls back to the default when the value is missing or invalid", () => {
    expect(normalize(undefined)).toBe(
      DEFAULT_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
    );
    expect(normalize(null)).toBe(DEFAULT_TRANSCRIPTION_MAX_SEGMENT_SECONDS);
    expect(normalize(Number.NaN)).toBe(
      DEFAULT_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
    );
    expect(normalize(Number.POSITIVE_INFINITY)).toBe(
      DEFAULT_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
    );
    expect(normalize(Number.NEGATIVE_INFINITY)).toBe(
      DEFAULT_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
    );
    expect(normalize("60" as unknown as number)).toBe(
      DEFAULT_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
    );
  });

  it("clamps values outside the allowed range", () => {
    expect(normalize(9)).toBe(MIN_TRANSCRIPTION_MAX_SEGMENT_SECONDS);
    expect(normalize(0)).toBe(MIN_TRANSCRIPTION_MAX_SEGMENT_SECONDS);
    expect(normalize(-30)).toBe(MIN_TRANSCRIPTION_MAX_SEGMENT_SECONDS);
    expect(normalize(MAX_TRANSCRIPTION_MAX_SEGMENT_SECONDS + 1)).toBe(
      MAX_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
    );
    expect(normalize(99999)).toBe(MAX_TRANSCRIPTION_MAX_SEGMENT_SECONDS);
  });

  it("rounds decimals down within the allowed range", () => {
    expect(normalize(10.9)).toBe(10);
    expect(normalize(75.6)).toBe(75);
    expect(normalize(9.9)).toBe(MIN_TRANSCRIPTION_MAX_SEGMENT_SECONDS);
    expect(normalize(MAX_TRANSCRIPTION_MAX_SEGMENT_SECONDS + 0.5)).toBe(
      MAX_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
    );
  });

  it("preserves valid values", () => {
    expect(normalize(MIN_TRANSCRIPTION_MAX_SEGMENT_SECONDS)).toBe(10);
    expect(normalize(300)).toBe(300);
    expect(normalize(MAX_TRANSCRIPTION_MAX_SEGMENT_SECONDS)).toBe(
      MAX_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
    );
  });
});

describe("normalizeTranscriptionMaxAttempts", () => {
  const normalize = normalizeTranscriptionMaxAttempts;

  it("falls back to the default when the value is missing or invalid", () => {
    expect(normalize(undefined)).toBe(DEFAULT_TRANSCRIPTION_MAX_ATTEMPTS);
    expect(normalize(null)).toBe(DEFAULT_TRANSCRIPTION_MAX_ATTEMPTS);
    expect(normalize(Number.NaN)).toBe(DEFAULT_TRANSCRIPTION_MAX_ATTEMPTS);
    expect(normalize(Number.POSITIVE_INFINITY)).toBe(
      DEFAULT_TRANSCRIPTION_MAX_ATTEMPTS,
    );
    expect(normalize(Number.NEGATIVE_INFINITY)).toBe(
      DEFAULT_TRANSCRIPTION_MAX_ATTEMPTS,
    );
    expect(normalize("3" as unknown as number)).toBe(
      DEFAULT_TRANSCRIPTION_MAX_ATTEMPTS,
    );
  });

  it("clamps values outside the allowed range", () => {
    expect(normalize(0)).toBe(MIN_TRANSCRIPTION_MAX_ATTEMPTS);
    expect(normalize(-2)).toBe(MIN_TRANSCRIPTION_MAX_ATTEMPTS);
    expect(normalize(MAX_TRANSCRIPTION_MAX_ATTEMPTS + 1)).toBe(
      MAX_TRANSCRIPTION_MAX_ATTEMPTS,
    );
    expect(normalize(100)).toBe(MAX_TRANSCRIPTION_MAX_ATTEMPTS);
  });

  it("rounds decimals down within the allowed range", () => {
    expect(normalize(1.9)).toBe(1);
    expect(normalize(3.7)).toBe(3);
    expect(normalize(0.9)).toBe(MIN_TRANSCRIPTION_MAX_ATTEMPTS);
    expect(normalize(MAX_TRANSCRIPTION_MAX_ATTEMPTS + 0.5)).toBe(
      MAX_TRANSCRIPTION_MAX_ATTEMPTS,
    );
  });

  it("preserves valid values", () => {
    expect(normalize(MIN_TRANSCRIPTION_MAX_ATTEMPTS)).toBe(1);
    expect(normalize(5)).toBe(5);
    expect(normalize(MAX_TRANSCRIPTION_MAX_ATTEMPTS)).toBe(
      MAX_TRANSCRIPTION_MAX_ATTEMPTS,
    );
  });
});

describe("getEffectiveTranscriptionOptions", () => {
  it("returns the defaults from the initial local state", () => {
    expect(
      getEffectiveTranscriptionOptions({ local: INITIAL_LOCAL_STATE }),
    ).toEqual({
      concurrency: DEFAULT_TRANSCRIPTION_CONCURRENCY,
      maxSegmentSeconds: DEFAULT_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
      maxAttempts: DEFAULT_TRANSCRIPTION_MAX_ATTEMPTS,
    });
  });

  it("uses custom local state values", () => {
    expect(
      getEffectiveTranscriptionOptions({
        local: {
          ...INITIAL_LOCAL_STATE,
          transcriptionConcurrency: 4,
          transcriptionMaxSegmentSeconds: 300,
          transcriptionMaxAttempts: 6,
        },
      }),
    ).toEqual({
      concurrency: 4,
      maxSegmentSeconds: 300,
      maxAttempts: 6,
    });
  });

  it("normalizes invalid or missing local state values", () => {
    expect(
      getEffectiveTranscriptionOptions({
        local: {
          ...INITIAL_LOCAL_STATE,
          transcriptionConcurrency: undefined,
          transcriptionMaxSegmentSeconds: null as unknown as number,
          transcriptionMaxAttempts: Number.NaN,
        },
      }),
    ).toEqual({
      concurrency: DEFAULT_TRANSCRIPTION_CONCURRENCY,
      maxSegmentSeconds: DEFAULT_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
      maxAttempts: DEFAULT_TRANSCRIPTION_MAX_ATTEMPTS,
    });

    expect(
      getEffectiveTranscriptionOptions({
        local: {
          ...INITIAL_LOCAL_STATE,
          transcriptionConcurrency: 0,
          transcriptionMaxSegmentSeconds: 5000,
          transcriptionMaxAttempts: 2.9,
        },
      }),
    ).toEqual({
      concurrency: MIN_TRANSCRIPTION_CONCURRENCY,
      maxSegmentSeconds: MAX_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
      maxAttempts: 2,
    });
  });
});
