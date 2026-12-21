import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mixpanelMock = vi.hoisted(() => ({
  init: vi.fn(),
  track: vi.fn(),
  stop_batch_senders: vi.fn(),
  opt_out_tracking: vi.fn(),
  opt_in_tracking: vi.fn(),
  has_opted_out_tracking: vi.fn(() => false),
}));

vi.mock("mixpanel-browser", () => ({ default: mixpanelMock }));

const loadModules = async () => {
  vi.resetModules();
  const store = await import("../store");
  const analytics = await import("./analytics.utils");
  return { store, analytics };
};

const setPureMode = async (
  store: typeof import("../store"),
  enabled: boolean,
) => {
  const { INITIAL_LOCAL_STATE } = await import("../state/local.state");
  store.setAppState({
    ...store.getAppState(),
    local: { ...INITIAL_LOCAL_STATE, pureModeEnabled: enabled },
  });
};

describe("getMixpanel", { timeout: 20_000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    localStorage.clear();
    mixpanelMock.has_opted_out_tracking.mockReturnValue(false);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    localStorage.clear();
  });

  it("returns null without initializing in pure mode", async () => {
    vi.stubEnv("VITE_MIXPANEL_TOKEN", "test-token");
    const { store, analytics } = await loadModules();
    await setPureMode(store, true);

    expect(analytics.getMixpanel()).toBeNull();
    expect(mixpanelMock.init).not.toHaveBeenCalled();
  });

  it("initializes once on first use outside pure mode", async () => {
    vi.stubEnv("VITE_MIXPANEL_TOKEN", "test-token");
    const { analytics } = await loadModules();

    expect(analytics.getMixpanel()).toBe(mixpanelMock);
    expect(analytics.getMixpanel()).toBe(mixpanelMock);
    expect(mixpanelMock.init).toHaveBeenCalledTimes(1);
    expect(mixpanelMock.init).toHaveBeenCalledWith("test-token", {
      debug: import.meta.env.DEV,
      track_pageview: false,
      persistence: "localStorage",
    });
    expect(mixpanelMock.opt_in_tracking).not.toHaveBeenCalled();
  });

  it("returns null without initializing when the token is missing", async () => {
    vi.stubEnv("VITE_MIXPANEL_TOKEN", "");
    const { analytics } = await loadModules();

    expect(analytics.getMixpanel()).toBeNull();
    expect(mixpanelMock.init).not.toHaveBeenCalled();
  });

  it("stops reporting when switching into pure mode and resumes when leaving", async () => {
    vi.stubEnv("VITE_MIXPANEL_TOKEN", "test-token");
    const { store, analytics } = await loadModules();
    expect(analytics.getMixpanel()).toBe(mixpanelMock);

    await setPureMode(store, true);

    expect(mixpanelMock.stop_batch_senders).toHaveBeenCalledTimes(1);
    expect(mixpanelMock.opt_out_tracking).toHaveBeenCalledWith({
      delete_user: false,
    });
    expect(analytics.getMixpanel()).toBeNull();
    expect(mixpanelMock.stop_batch_senders).toHaveBeenCalledTimes(1);
    expect(mixpanelMock.opt_out_tracking).toHaveBeenCalledTimes(1);

    analytics.trackButtonClick("test_button");
    expect(mixpanelMock.track).not.toHaveBeenCalled();

    await setPureMode(store, false);

    expect(mixpanelMock.opt_in_tracking).toHaveBeenCalledTimes(1);
    expect(analytics.getMixpanel()).toBe(mixpanelMock);
  });

  it("resumes tracking when the previous run left Mixpanel opted out", async () => {
    vi.stubEnv("VITE_MIXPANEL_TOKEN", "test-token");
    mixpanelMock.has_opted_out_tracking.mockReturnValue(true);
    const { analytics } = await loadModules();

    expect(analytics.getMixpanel()).toBe(mixpanelMock);
    expect(mixpanelMock.opt_in_tracking).toHaveBeenCalledTimes(1);
  });
});
