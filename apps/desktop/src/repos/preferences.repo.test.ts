import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tauri-apps/api/core")>();
  return { ...actual, invoke: invokeMock };
});
vi.mock("../i18n", () => ({
  getIntl: () => ({
    formatMessage: (descriptor: { defaultMessage?: string }) =>
      descriptor.defaultMessage ?? "",
  }),
}));

import { createDefaultPreferences } from "../actions/user.actions";
import {
  LocalUserPreferencesRepo,
  fromLocalPreferences,
  toLocalPreferences,
} from "./preferences.repo";

const localPrefsWithActiveLanguage = (
  activeDictationLanguage: string | null,
) => ({
  ...toLocalPreferences(createDefaultPreferences()),
  activeDictationLanguage,
});

describe("preferences round-trip", () => {
  it("preserves a non-primary active dictation language across load then save", () => {
    const loaded = fromLocalPreferences(localPrefsWithActiveLanguage("es"));
    expect(loaded.activeDictationLanguage).toBe("es");

    const saved = toLocalPreferences(loaded);
    expect(saved.activeDictationLanguage).toBe("es");
  });

  it("does not reset the active dictation language on an unrelated preference change", () => {
    const loaded = fromLocalPreferences(localPrefsWithActiveLanguage("es"));
    loaded.preferredMicrophone = "USB Microphone";

    const saved = toLocalPreferences(loaded);
    expect(saved.activeDictationLanguage).toBe("es");
    expect(saved.preferredMicrophone).toBe("USB Microphone");
  });

  it("writes the primary sentinel when no active dictation language is set", () => {
    const loaded = fromLocalPreferences(localPrefsWithActiveLanguage(null));
    expect(loaded.activeDictationLanguage).toBeNull();

    const saved = toLocalPreferences(loaded);
    expect(saved.activeDictationLanguage).toBe("primary");
  });
});

describe("fromLocalPreferences legacy mapping", () => {
  const baseLocalPrefs = () => toLocalPreferences(createDefaultPreferences());

  it("maps null and legacy paste insertion methods to safe_paste", () => {
    expect(
      fromLocalPreferences({ ...baseLocalPrefs(), insertionMethod: null })
        .insertionMethod,
    ).toBe("safe_paste");
    expect(
      fromLocalPreferences({ ...baseLocalPrefs(), insertionMethod: "paste" })
        .insertionMethod,
    ).toBe("safe_paste");
  });

  it("maps empty newline modes to enter for simulated typing", () => {
    const loaded = fromLocalPreferences({
      ...baseLocalPrefs(),
      insertionMethod: "type",
      typingNewlineMode: null,
    });
    expect(loaded.insertionMethod).toBe("type");
    expect(loaded.typingNewlineMode).toBe("enter");

    const preserved = fromLocalPreferences({
      ...baseLocalPrefs(),
      insertionMethod: "type",
      typingNewlineMode: "shift_enter",
    });
    expect(preserved.typingNewlineMode).toBe("shift_enter");
  });

  it("maps null clipboard history exclusion to true", () => {
    expect(
      fromLocalPreferences({
        ...baseLocalPrefs(),
        clipboardExcludeHistory: null,
      }).clipboardExcludeHistory,
    ).toBe(true);
  });
});

describe("LocalUserPreferencesRepo input capabilities", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("rejects accessibility insertion on unsupported platforms", async () => {
    invokeMock.mockImplementation((command) =>
      command === "get_input_capabilities"
        ? Promise.resolve({
            supportsAccessibilityInsert: false,
            supportsSafePaste: true,
            platform: "windows",
          })
        : Promise.reject(new Error("unexpected invoke")),
    );
    const preferences = {
      ...createDefaultPreferences(),
      insertionMethod: "accessibility" as const,
    };

    await expect(
      new LocalUserPreferencesRepo().setUserPreferences(preferences),
    ).rejects.toThrow(/macOS/);

    expect(invokeMock).toHaveBeenCalledWith("get_input_capabilities");
    expect(invokeMock).not.toHaveBeenCalledWith(
      "user_preferences_set",
      expect.anything(),
    );
  });

  it("allows accessibility insertion on macOS", async () => {
    const preferences = {
      ...createDefaultPreferences(),
      insertionMethod: "accessibility" as const,
    };
    invokeMock.mockImplementation((command) => {
      if (command === "get_input_capabilities") {
        return Promise.resolve({
          supportsAccessibilityInsert: true,
          supportsSafePaste: true,
          platform: "macos",
        });
      }
      if (command === "user_preferences_set") {
        return Promise.resolve(toLocalPreferences(preferences));
      }
      return Promise.resolve(null);
    });

    const saved = await new LocalUserPreferencesRepo().setUserPreferences(
      preferences,
    );

    expect(saved.insertionMethod).toBe("accessibility");
  });
});
