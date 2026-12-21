import { afterEach, describe, expect, it, vi } from "vitest";
import { INITIAL_APP_STATE } from "../state/app.state";
import { INITIAL_LOCAL_STATE } from "../state/local.state";
import { getAppState, setAppState } from "../store";
import { getMixpanel } from "./analytics.utils";

describe("getMixpanel", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    setAppState(structuredClone(INITIAL_APP_STATE));
  });

  it("returns null when pure mode is active", () => {
    vi.stubEnv("VITE_MIXPANEL_TOKEN", "test-token");
    setAppState({
      ...getAppState(),
      local: { ...INITIAL_LOCAL_STATE, pureModeEnabled: true },
    });

    expect(getMixpanel()).toBeNull();
  });

  it("returns the mixpanel client when pure mode is inactive", () => {
    vi.stubEnv("VITE_MIXPANEL_TOKEN", "test-token");

    expect(getMixpanel()).not.toBeNull();
  });
});
