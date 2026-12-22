import { describe, expect, it, vi } from "vitest";
import { retry } from "./async";

describe("retry", () => {
  it("stops immediately when shouldRetry returns false", async () => {
    const fn = vi.fn().mockRejectedValue(new Error("bad"));

    await expect(
      retry({
        retries: 3,
        delay: 1,
        fn,
        shouldRetry: () => false,
      }),
    ).rejects.toThrow("bad");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("retries retryable errors up to the attempt limit", async () => {
    const fn = vi.fn().mockRejectedValue(new Error("temporary"));

    await expect(
      retry({
        retries: 3,
        delay: 1,
        fn,
        shouldRetry: () => true,
      }),
    ).rejects.toThrow("temporary");
    expect(fn).toHaveBeenCalledTimes(3);
  });
});
