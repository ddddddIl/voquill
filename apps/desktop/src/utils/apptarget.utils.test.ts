import { describe, expect, it, vi } from "vitest";
import { normalizeAppTargetId } from "./apptarget.utils";

describe("normalizeAppTargetId", () => {
  it("keeps readable ids for regular ascii names", () => {
    expect(normalizeAppTargetId("Cursor")).toBe("cursor");
    expect(normalizeAppTargetId("Visual Studio Code")).toBe(
      "visual_studio_code",
    );
    expect(normalizeAppTargetId("  Google Chrome  ")).toBe("google_chrome");
  });

  it("produces stable ids for non-ascii names", () => {
    expect(normalizeAppTargetId("微信")).toBe(normalizeAppTargetId("微信"));
    expect(normalizeAppTargetId("微信")).toMatch(/^app_target_[a-z0-9]+$/);
    expect(normalizeAppTargetId("网易云音乐")).toBe(
      normalizeAppTargetId("网易云音乐"),
    );
    expect(normalizeAppTargetId("微信")).not.toBe(
      normalizeAppTargetId("网易云音乐"),
    );
  });

  it("distinguishes non-ascii names sharing an ascii prefix", () => {
    const music = normalizeAppTargetId("QQ音乐");
    const browser = normalizeAppTargetId("QQ浏览器");

    expect(music).toMatch(/^qq_[a-z0-9]+$/);
    expect(browser).toMatch(/^qq_[a-z0-9]+$/);
    expect(music).not.toBe(browser);
    expect(normalizeAppTargetId("QQ 音乐")).not.toBe(music);
  });

  it("does not use random ids", () => {
    const randomUUID = vi.fn(() => "random-id");
    vi.stubGlobal("crypto", { randomUUID });

    expect(normalizeAppTargetId("微信")).toBe(normalizeAppTargetId("微信"));
    expect(randomUUID).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("hashes names with dropped symbols so they stay distinct", () => {
    expect(normalizeAppTargetId("C++")).not.toBe(normalizeAppTargetId("C#"));
    expect(normalizeAppTargetId("C++")).toMatch(/^c_[a-z0-9]+$/);
  });
});
