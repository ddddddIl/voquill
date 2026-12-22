import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getRetryAfterMs,
  getTranscriptionRetryDelayMs,
  MAX_RETRY_DELAY_MS,
  TRANSCRIPTION_RETRY_DELAY_MS,
} from "./transcription-retry.utils";

describe("getRetryAfterMs", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe("error object fields", () => {
    it("reads retryAfterMs", () => {
      expect(getRetryAfterMs({ retryAfterMs: 4_000 })).toBe(4_000);
    });

    it("reads retry_after_ms", () => {
      expect(getRetryAfterMs({ retry_after_ms: 2_500 })).toBe(2_500);
    });

    it("reads retryAfterSeconds", () => {
      expect(getRetryAfterMs({ retryAfterSeconds: 3 })).toBe(3_000);
    });

    it("reads retry_after_seconds", () => {
      expect(getRetryAfterMs({ retry_after_seconds: 4 })).toBe(4_000);
    });

    it("reads a numeric retryAfter as seconds", () => {
      expect(getRetryAfterMs({ retryAfter: 2 })).toBe(2_000);
    });

    it("reads a string retryAfter as a token of seconds", () => {
      expect(getRetryAfterMs({ retryAfter: "2" })).toBe(2_000);
    });

    it("reads a string retryAfter with surrounding quotes", () => {
      expect(getRetryAfterMs({ retryAfter: '"3"' })).toBe(3_000);
    });

    it("reads a string retryAfter as an HTTP date", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
      expect(
        getRetryAfterMs({ retryAfter: "Thu, 01 Jan 2026 00:00:05 GMT" }),
      ).toBe(5_000);
    });
  });

  describe("headers", () => {
    it("reads plain object headers case-insensitively", () => {
      expect(getRetryAfterMs({ headers: { "Retry-After": "5" } })).toBe(5_000);
    });

    it("reads a Headers instance", () => {
      const headers = new Headers({ "Retry-After": "3" });
      expect(getRetryAfterMs({ headers })).toBe(3_000);
    });

    it("reads response headers", () => {
      expect(
        getRetryAfterMs({ response: { headers: { "retry-after": "6" } } }),
      ).toBe(6_000);
    });

    it("reads a Headers instance on response", () => {
      const response = { headers: new Headers({ "Retry-After": "7" }) };
      expect(getRetryAfterMs({ response })).toBe(7_000);
    });
  });

  describe("error text", () => {
    it("parses retry_after_ms", () => {
      expect(getRetryAfterMs(new Error('{"retry_after_ms": 1500}'))).toBe(
        1_500,
      );
    });

    it("parses retry_after_seconds", () => {
      expect(
        getRetryAfterMs(
          new Error('OpenRouter failed: {"retry_after_seconds": 4}'),
        ),
      ).toBe(4_000);
    });

    it("parses retryAfterSeconds", () => {
      expect(getRetryAfterMs(new Error("retryAfterSeconds=2"))).toBe(2_000);
    });

    it("parses a Retry-After header in the message", () => {
      expect(
        getRetryAfterMs(
          new Error("OpenRouter failed (429): Retry-After: 60 seconds"),
        ),
      ).toBe(10_000);
    });

    it("parses a quoted Retry-After value in the message", () => {
      expect(getRetryAfterMs(new Error('{"Retry-After":"2.5"}'))).toBe(2_500);
    });

    it("parses a retry in seconds phrase", () => {
      expect(getRetryAfterMs(new Error("please retry in 3 seconds"))).toBe(
        3_000,
      );
    });

    it("parses a retry after milliseconds phrase", () => {
      expect(getRetryAfterMs(new Error("please retry after 250 ms"))).toBe(250);
    });

    it("reads errors and strings alike", () => {
      expect(getRetryAfterMs("retry in 2 seconds")).toBe(2_000);
      expect(getRetryAfterMs(new Error("retry in 2 seconds"))).toBe(2_000);
    });
  });

  describe("invalid values", () => {
    it("returns null for non-object, empty and unrelated errors", () => {
      expect(getRetryAfterMs(null)).toBeNull();
      expect(getRetryAfterMs(undefined)).toBeNull();
      expect(getRetryAfterMs(42)).toBeNull();
      expect(getRetryAfterMs(new Error("rate limited"))).toBeNull();
    });

    it("returns null for invalid field values", () => {
      expect(getRetryAfterMs({ retryAfterMs: "abc" })).toBeNull();
      expect(getRetryAfterMs({ retryAfterMs: Number.NaN })).toBeNull();
      expect(getRetryAfterMs({ retryAfterSeconds: Infinity })).toBeNull();
      expect(getRetryAfterMs({ retryAfter: "not a date" })).toBeNull();
      expect(getRetryAfterMs({ headers: { "Retry-After": "" } })).toBeNull();
      expect(getRetryAfterMs({ headers: { "Retry-After": true } })).toBeNull();
      expect(getRetryAfterMs({ retryAfter: "nan" })).toBeNull();
    });

    it("ignores unrelated headers", () => {
      expect(getRetryAfterMs({ headers: { "X-Other": "10" } })).toBeNull();
    });
  });

  describe("clamping", () => {
    it("clamps negative values to zero", () => {
      expect(getRetryAfterMs({ retryAfterMs: -5_000 })).toBe(0);
      expect(getRetryAfterMs({ retryAfterSeconds: -1 })).toBe(0);
    });

    it("clamps values above the maximum delay", () => {
      expect(getRetryAfterMs({ retryAfterMs: 60_000 })).toBe(
        MAX_RETRY_DELAY_MS,
      );
      expect(getRetryAfterMs({ retryAfterSeconds: 120 })).toBe(
        MAX_RETRY_DELAY_MS,
      );
      expect(getRetryAfterMs(new Error("Retry-After: 30"))).toBe(
        MAX_RETRY_DELAY_MS,
      );
    });

    it("clamps a past HTTP date to zero", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
      expect(
        getRetryAfterMs({ retryAfter: "Thu, 01 Jan 2025 00:00:05 GMT" }),
      ).toBe(0);
    });
  });

  describe("precedence", () => {
    it("prefers object fields over error text", () => {
      const error = Object.assign(new Error("retry after 8 seconds"), {
        retryAfterMs: 4_000,
      });
      expect(getRetryAfterMs(error)).toBe(4_000);
    });

    it("prefers retryAfterMs over retryAfterSeconds", () => {
      expect(
        getRetryAfterMs({ retryAfterMs: 2_000, retryAfterSeconds: 9 }),
      ).toBe(2_000);
    });

    it("prefers error fields over headers", () => {
      expect(
        getRetryAfterMs({
          retryAfterMs: 2_000,
          headers: { "Retry-After": "9" },
        }),
      ).toBe(2_000);
    });

    it("prefers headers over response headers", () => {
      expect(
        getRetryAfterMs({
          headers: { "Retry-After": "2" },
          response: { headers: { "Retry-After": "9" } },
        }),
      ).toBe(2_000);
    });
  });
});

describe("getTranscriptionRetryDelayMs", () => {
  it("exposes the expected constants", () => {
    expect(MAX_RETRY_DELAY_MS).toBe(10_000);
    expect(TRANSCRIPTION_RETRY_DELAY_MS).toBe(1_500);
  });

  it("falls back to baseDelay times attempt", () => {
    const error = new Error("offline");
    expect(getTranscriptionRetryDelayMs(error, 1)).toBe(1_500);
    expect(getTranscriptionRetryDelayMs(error, 2)).toBe(3_000);
    expect(getTranscriptionRetryDelayMs(error, 3)).toBe(4_500);
  });

  it("uses a custom base delay", () => {
    expect(getTranscriptionRetryDelayMs(new Error("offline"), 2, 1_000)).toBe(
      2_000,
    );
  });

  it("prefers retryAfter over the fallback delay", () => {
    expect(
      getTranscriptionRetryDelayMs({ retryAfterMs: 4_000 }, 2, 1_000),
    ).toBe(4_000);
    expect(getTranscriptionRetryDelayMs({ retryAfterMs: 500 }, 2, 1_000)).toBe(
      500,
    );
    expect(getTranscriptionRetryDelayMs({ retryAfterMs: 0 }, 2)).toBe(0);
  });

  it("caps the delay at the maximum", () => {
    expect(getTranscriptionRetryDelayMs(new Error("offline"), 10)).toBe(
      MAX_RETRY_DELAY_MS,
    );
    expect(getTranscriptionRetryDelayMs({ retryAfterSeconds: 120 }, 1)).toBe(
      MAX_RETRY_DELAY_MS,
    );
  });

  it("parses the delay from error text", () => {
    expect(
      getTranscriptionRetryDelayMs(
        new Error("OpenRouter failed (429): Retry-After: 60 seconds"),
        1,
      ),
    ).toBe(MAX_RETRY_DELAY_MS);
    expect(
      getTranscriptionRetryDelayMs(new Error('{"retry_after_seconds": 4}'), 1),
    ).toBe(4_000);
  });
});
