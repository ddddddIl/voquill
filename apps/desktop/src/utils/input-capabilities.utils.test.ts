import { describe, expect, it } from "vitest";
import { resolveInsertionMethod } from "./input-capabilities.utils";

const macCapabilities = {
  supportsAccessibilityInsert: true,
  supportsSafePaste: true,
  platform: "macos",
};

const windowsCapabilities = {
  supportsAccessibilityInsert: false,
  supportsSafePaste: true,
  platform: "windows",
};

describe("resolveInsertionMethod", () => {
  it("keeps accessibility insertion on macOS", () => {
    expect(resolveInsertionMethod("accessibility", macCapabilities)).toEqual({
      method: "accessibility",
      fellBack: false,
    });
  });

  it("falls back to safe paste when accessibility insertion is unsupported", () => {
    expect(
      resolveInsertionMethod("accessibility", windowsCapabilities),
    ).toEqual({ method: "safe_paste", fellBack: true });
  });

  it("leaves other insertion methods and defaults unchanged", () => {
    expect(resolveInsertionMethod("type", windowsCapabilities)).toEqual({
      method: "type",
      fellBack: false,
    });
    expect(resolveInsertionMethod(null, windowsCapabilities)).toEqual({
      method: null,
      fellBack: false,
    });
  });
});
