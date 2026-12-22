import { describe, expect, it } from "vitest";
import {
  DEFAULT_HISTORY_RETENTION_LIMIT,
  getEffectiveHistoryRetentionLimit,
  MAX_HISTORY_RETENTION_LIMIT,
  MIN_HISTORY_RETENTION_LIMIT,
  normalizeHistoryRetentionLimit,
  resolveHistoryRetentionLimit,
} from "./history-retention.utils";

describe("normalizeHistoryRetentionLimit", () => {
  it("falls back to the default when the value is missing or invalid", () => {
    expect(normalizeHistoryRetentionLimit(undefined)).toBe(
      DEFAULT_HISTORY_RETENTION_LIMIT,
    );
    expect(normalizeHistoryRetentionLimit(null)).toBe(
      DEFAULT_HISTORY_RETENTION_LIMIT,
    );
    expect(normalizeHistoryRetentionLimit(Number.NaN)).toBe(
      DEFAULT_HISTORY_RETENTION_LIMIT,
    );
    expect(normalizeHistoryRetentionLimit(Number.POSITIVE_INFINITY)).toBe(
      DEFAULT_HISTORY_RETENTION_LIMIT,
    );
    expect(normalizeHistoryRetentionLimit(Number.NEGATIVE_INFINITY)).toBe(
      DEFAULT_HISTORY_RETENTION_LIMIT,
    );
    expect(normalizeHistoryRetentionLimit("50" as unknown as number)).toBe(
      DEFAULT_HISTORY_RETENTION_LIMIT,
    );
  });

  it("clamps values outside the allowed range", () => {
    expect(normalizeHistoryRetentionLimit(0)).toBe(MIN_HISTORY_RETENTION_LIMIT);
    expect(normalizeHistoryRetentionLimit(-10)).toBe(
      MIN_HISTORY_RETENTION_LIMIT,
    );
    expect(normalizeHistoryRetentionLimit(0.9)).toBe(
      MIN_HISTORY_RETENTION_LIMIT,
    );
    expect(
      normalizeHistoryRetentionLimit(MAX_HISTORY_RETENTION_LIMIT + 1),
    ).toBe(MAX_HISTORY_RETENTION_LIMIT);
    expect(normalizeHistoryRetentionLimit(99999)).toBe(
      MAX_HISTORY_RETENTION_LIMIT,
    );
  });

  it("rounds decimals down within the allowed range", () => {
    expect(normalizeHistoryRetentionLimit(12.9)).toBe(12);
    expect(normalizeHistoryRetentionLimit(1.5)).toBe(1);
    expect(
      normalizeHistoryRetentionLimit(MAX_HISTORY_RETENTION_LIMIT + 0.5),
    ).toBe(MAX_HISTORY_RETENTION_LIMIT);
  });

  it("preserves valid values", () => {
    expect(normalizeHistoryRetentionLimit(MIN_HISTORY_RETENTION_LIMIT)).toBe(1);
    expect(normalizeHistoryRetentionLimit(75)).toBe(75);
    expect(normalizeHistoryRetentionLimit(MAX_HISTORY_RETENTION_LIMIT)).toBe(
      MAX_HISTORY_RETENTION_LIMIT,
    );
  });
});

describe("getEffectiveHistoryRetentionLimit", () => {
  it("returns the stored preference when present", () => {
    expect(
      getEffectiveHistoryRetentionLimit({ historyRetentionLimit: 35 }),
    ).toBe(35);
  });

  it("normalizes an invalid stored preference", () => {
    expect(
      getEffectiveHistoryRetentionLimit({ historyRetentionLimit: 0 }),
    ).toBe(MIN_HISTORY_RETENTION_LIMIT);
    expect(
      getEffectiveHistoryRetentionLimit({
        historyRetentionLimit: Number.NaN,
      }),
    ).toBe(DEFAULT_HISTORY_RETENTION_LIMIT);
  });

  it("returns the default when preferences are missing", () => {
    expect(getEffectiveHistoryRetentionLimit(null)).toBe(
      DEFAULT_HISTORY_RETENTION_LIMIT,
    );
    expect(getEffectiveHistoryRetentionLimit(undefined)).toBe(
      DEFAULT_HISTORY_RETENTION_LIMIT,
    );
  });
});

describe("resolveHistoryRetentionLimit", () => {
  it("returns null while preferences are unknown", () => {
    expect(resolveHistoryRetentionLimit(null)).toBeNull();
    expect(resolveHistoryRetentionLimit(undefined)).toBeNull();
  });

  it("uses the default for loaded preferences without a stored limit", () => {
    expect(resolveHistoryRetentionLimit({} as never)).toBe(
      DEFAULT_HISTORY_RETENTION_LIMIT,
    );
  });

  it("normalizes the stored limit once preferences are loaded", () => {
    expect(resolveHistoryRetentionLimit({ historyRetentionLimit: 35 })).toBe(
      35,
    );
    expect(resolveHistoryRetentionLimit({ historyRetentionLimit: 0 })).toBe(
      MIN_HISTORY_RETENTION_LIMIT,
    );
  });
});
