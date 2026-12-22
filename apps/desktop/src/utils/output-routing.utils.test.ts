import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
const showFallbackMock = vi.hoisted(() => vi.fn());
const stateRef = vi.hoisted(() => ({
  current: {
    userPrefs: null as Record<string, unknown> | null,
    appTargetById: {} as Record<string, Record<string, unknown>>,
    supportsPasteKeybinds: "disabled",
    local: { pureModeEnabled: false },
  },
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
vi.mock("../store", () => ({
  getAppState: () => stateRef.current,
}));
vi.mock("../actions/app.actions", () => ({
  showAccessibilityFallbackSnackbar: showFallbackMock,
}));
vi.mock("./log.utils", () => ({
  getLogger: () => ({
    warning: vi.fn(),
    verbose: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
  }),
}));

import { routeTranscriptOutput } from "./output-routing.utils";

const capabilities = (supportsAccessibilityInsert: boolean) => ({
  supportsAccessibilityInsert,
  supportsSafePaste: true,
  platform: supportsAccessibilityInsert ? "macos" : "windows",
});

const prefs = (insertionMethod: string) => ({
  userId: "local-user-id",
  remoteOutputEnabled: false,
  insertionMethod,
  typingNewlineMode: "enter",
  clipboardExcludeHistory: true,
  typingSpeedMs: null,
  pasteKeybind: null,
});

const setState = (
  userPrefs: Record<string, unknown> | null,
  appTargetById: Record<string, Record<string, unknown>> = {},
  pureMode = false,
) => {
  stateRef.current = {
    userPrefs,
    appTargetById,
    supportsPasteKeybinds: "disabled",
    local: { pureModeEnabled: pureMode },
  };
};

describe("routeTranscriptOutput input capabilities", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    showFallbackMock.mockReset();
  });

  it("falls back to safe paste when accessibility is saved on an unsupported platform", async () => {
    setState(prefs("accessibility"));
    invokeMock.mockImplementation((command) =>
      command === "get_input_capabilities"
        ? Promise.resolve(capabilities(false))
        : Promise.resolve(),
    );

    const result = await routeTranscriptOutput({
      text: "hello",
      mode: "dictation",
      currentAppId: null,
    });

    expect(result).toEqual({ delivered: true, remote: false });
    expect(invokeMock).toHaveBeenCalledWith("safe_paste_text", {
      text: "hello",
      keybind: null,
      excludeFromHistory: true,
    });
    expect(invokeMock).not.toHaveBeenCalledWith(
      "insert_via_accessibility",
      expect.anything(),
    );
    expect(showFallbackMock).toHaveBeenCalledTimes(1);
  });

  it("falls back when an app target overrides the default with accessibility", async () => {
    setState(prefs("safe_paste"), {
      "app-1": { id: "app-1", insertionMethod: "accessibility" },
    });
    invokeMock.mockImplementation((command) =>
      command === "get_input_capabilities"
        ? Promise.resolve(capabilities(false))
        : Promise.resolve(),
    );

    await routeTranscriptOutput({
      text: "hello",
      mode: "dictation",
      currentAppId: "app-1",
    });

    expect(invokeMock).toHaveBeenCalledWith("safe_paste_text", {
      text: "hello",
      keybind: null,
      excludeFromHistory: true,
    });
    expect(showFallbackMock).toHaveBeenCalledTimes(1);
  });

  it("keeps accessibility insertion on macOS", async () => {
    setState(prefs("accessibility"));
    invokeMock.mockImplementation((command) =>
      command === "get_input_capabilities"
        ? Promise.resolve(capabilities(true))
        : Promise.resolve(),
    );

    await routeTranscriptOutput({
      text: "hello",
      mode: "dictation",
      currentAppId: null,
    });

    expect(invokeMock).toHaveBeenCalledWith("insert_via_accessibility", {
      text: "hello",
    });
    expect(invokeMock).not.toHaveBeenCalledWith(
      "safe_paste_text",
      expect.anything(),
    );
    expect(showFallbackMock).not.toHaveBeenCalled();
  });

  it("maps legacy paste insertion methods to safe paste", async () => {
    setState(prefs("paste"));
    invokeMock.mockResolvedValue(undefined);

    await routeTranscriptOutput({
      text: "hello",
      mode: "dictation",
      currentAppId: null,
    });

    expect(invokeMock).toHaveBeenCalledWith("safe_paste_text", {
      text: "hello",
      keybind: null,
      excludeFromHistory: true,
    });
  });

  it("uses enter when a type target has no newline mode instead of inheriting another mode", async () => {
    vi.stubGlobal("window", {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    setState({ ...prefs("safe_paste"), typingNewlineMode: "shift_enter" }, {
      "app-1": { id: "app-1", insertionMethod: "type", typingNewlineMode: null },
    });
    invokeMock.mockResolvedValue(undefined);

    await routeTranscriptOutput({
      text: "hello",
      mode: "dictation",
      currentAppId: "app-1",
    });

    expect(invokeMock).toHaveBeenCalledWith("simulate_type", {
      text: "hello",
      delayMs: 5,
      newlineMode: "enter",
    });
    vi.unstubAllGlobals();
  });

  it("does not overwrite the clipboard when copying empty text", async () => {
    setState(prefs("copy_only"));
    invokeMock.mockResolvedValue(undefined);

    const result = await routeTranscriptOutput({
      text: "   ",
      mode: "dictation",
      currentAppId: null,
    });

    expect(result).toEqual({ delivered: true, remote: false });
    expect(invokeMock).not.toHaveBeenCalledWith(
      "copy_to_clipboard",
      expect.anything(),
    );
  });

  it("resolves null clipboard history exclusion to true", async () => {
    setState({ ...prefs("copy_only"), clipboardExcludeHistory: null });
    invokeMock.mockResolvedValue(undefined);

    await routeTranscriptOutput({
      text: "hello",
      mode: "dictation",
      currentAppId: null,
    });

    expect(invokeMock).toHaveBeenCalledWith("copy_to_clipboard", {
      text: "hello",
      excludeFromHistory: true,
    });
  });

  it("ignores remote output and inserts locally in pure mode", async () => {
    setState(
      {
        ...prefs("safe_paste"),
        remoteOutputEnabled: true,
        remoteTargetDeviceId: "receiver-1",
      },
      {},
      true,
    );
    invokeMock.mockResolvedValue(undefined);

    const result = await routeTranscriptOutput({
      text: "hello",
      mode: "dictation",
      currentAppId: null,
    });

    expect(result).toEqual({ delivered: true, remote: false });
    expect(invokeMock).toHaveBeenCalledWith("safe_paste_text", {
      text: "hello",
      keybind: null,
      excludeFromHistory: true,
    });
    expect(invokeMock).not.toHaveBeenCalledWith(
      "remote_sender_deliver_final_text",
      expect.anything(),
    );
  });
});
