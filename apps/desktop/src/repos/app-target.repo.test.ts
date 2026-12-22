import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppTarget } from "@voquill/types";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
vi.mock("../i18n", () => ({
  getIntl: () => ({
    formatMessage: (descriptor: { defaultMessage?: string }) =>
      descriptor.defaultMessage ?? "",
  }),
}));

import {
  LocalAppTargetRepo,
  normalizeAppTarget,
  type AppTargetUpsertParams,
} from "./app-target.repo";

const makeTarget = (overrides: Partial<AppTarget> = {}): AppTarget => ({
  id: "app-1",
  name: "Notes",
  createdAt: "2026-01-01T00:00:00.000Z",
  toneId: null,
  iconPath: null,
  pasteKeybind: null,
  insertionMethod: "safe_paste",
  typingNewlineMode: "enter",
  clipboardExcludeHistory: true,
  typingSpeedMs: null,
  ...overrides,
});

const makeParams = (
  overrides: Partial<AppTargetUpsertParams> = {},
): AppTargetUpsertParams => ({
  id: "app-1",
  name: "Notes",
  toneId: null,
  iconPath: null,
  pasteKeybind: null,
  insertionMethod: "safe_paste",
  typingNewlineMode: "enter",
  clipboardExcludeHistory: true,
  typingSpeedMs: null,
  ...overrides,
});

const capabilities = (supportsAccessibilityInsert: boolean) => ({
  supportsAccessibilityInsert,
  supportsSafePaste: true,
  platform: supportsAccessibilityInsert ? "macos" : "windows",
});

describe("normalizeAppTarget", () => {
  it("falls back to null for invalid typing newline modes", () => {
    const normalized = normalizeAppTarget(
      makeTarget({ typingNewlineMode: "legacy" as never }),
    );

    expect(normalized.typingNewlineMode).toBeNull();
  });

  it("preserves valid typing newline modes", () => {
    const normalized = normalizeAppTarget(
      makeTarget({ typingNewlineMode: "shift_enter" }),
    );

    expect(normalized.typingNewlineMode).toBe("shift_enter");
  });

  it("normalizes legacy and invalid insertion methods", () => {
    expect(
      normalizeAppTarget(makeTarget({ insertionMethod: "paste" as never }))
        .insertionMethod,
    ).toBe("safe_paste");
    expect(
      normalizeAppTarget(makeTarget({ insertionMethod: "invalid" as never }))
        .insertionMethod,
    ).toBeNull();
  });

  it("defaults empty typing newline modes to enter for simulated typing", () => {
    expect(
      normalizeAppTarget(
        makeTarget({ insertionMethod: "type", typingNewlineMode: null }),
      ).typingNewlineMode,
    ).toBe("enter");
    expect(
      normalizeAppTarget(
        makeTarget({ insertionMethod: "type", typingNewlineMode: "" as never }),
      ).typingNewlineMode,
    ).toBe("enter");
    expect(
      normalizeAppTarget(
        makeTarget({
          insertionMethod: "type",
          typingNewlineMode: "shift_enter",
        }),
      ).typingNewlineMode,
    ).toBe("shift_enter");
  });

  it("keeps inheritance for app targets without an insertion method", () => {
    const normalized = normalizeAppTarget(
      makeTarget({ insertionMethod: null, typingNewlineMode: null }),
    );

    expect(normalized.insertionMethod).toBeNull();
    expect(normalized.typingNewlineMode).toBeNull();
  });
});

describe("LocalAppTargetRepo", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("normalizes wire values when listing targets", async () => {
    invokeMock.mockResolvedValue([
      makeTarget({
        insertionMethod: "paste" as never,
        typingNewlineMode: "legacy" as never,
      }),
    ]);

    const targets = await new LocalAppTargetRepo().listAppTargets();

    expect(targets[0].insertionMethod).toBe("safe_paste");
    expect(targets[0].typingNewlineMode).toBeNull();
  });

  it("rejects accessibility insertion on unsupported platforms", async () => {
    invokeMock.mockImplementation((command) =>
      command === "get_input_capabilities"
        ? Promise.resolve(capabilities(false))
        : Promise.resolve(makeTarget()),
    );

    await expect(
      new LocalAppTargetRepo().upsertAppTarget(
        makeParams({ insertionMethod: "accessibility" }),
      ),
    ).rejects.toThrow(/macOS/);

    expect(invokeMock).toHaveBeenCalledWith("get_input_capabilities");
    expect(invokeMock).not.toHaveBeenCalledWith(
      "app_target_upsert",
      expect.anything(),
    );
  });

  it("allows accessibility insertion on macOS", async () => {
    invokeMock.mockImplementation((command) =>
      command === "get_input_capabilities"
        ? Promise.resolve(capabilities(true))
        : Promise.resolve(makeTarget({ insertionMethod: "accessibility" })),
    );

    const saved = await new LocalAppTargetRepo().upsertAppTarget(
      makeParams({ insertionMethod: "accessibility" }),
    );

    expect(saved.insertionMethod).toBe("accessibility");
    expect(invokeMock).toHaveBeenCalledWith("app_target_upsert", {
      args: expect.objectContaining({ insertionMethod: "accessibility" }),
    });
  });

  it("normalizes typing newline modes before writing", async () => {
    invokeMock.mockResolvedValue(makeTarget({ typingNewlineMode: null }));

    await new LocalAppTargetRepo().upsertAppTarget(
      makeParams({ typingNewlineMode: "legacy" as never }),
    );

    expect(invokeMock).toHaveBeenCalledWith("app_target_upsert", {
      args: expect.objectContaining({ typingNewlineMode: null }),
    });
  });
});
