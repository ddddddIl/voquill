import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getAuth: vi.fn(),
  initializeAuth: vi.fn(),
  connectAuthEmulator: vi.fn(),
  isLinux: vi.fn(() => false),
  getIsEmulators: vi.fn(() => false),
}));

const fakeAuth = { kind: "auth" };

vi.mock("firebase/auth", () => ({
  getAuth: mocks.getAuth,
  initializeAuth: mocks.initializeAuth,
  connectAuthEmulator: mocks.connectAuthEmulator,
  browserLocalPersistence: "local",
}));

vi.mock("./env.utils", () => ({
  isLinux: mocks.isLinux,
  getIsEmulators: mocks.getIsEmulators,
}));

const loadAuthUtils = async () => {
  vi.resetModules();
  return import("./auth.utils");
};

const app = { name: "app" } as never;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getAuth.mockReturnValue(fakeAuth);
  mocks.initializeAuth.mockReturnValue(fakeAuth);
  mocks.isLinux.mockReturnValue(false);
  mocks.getIsEmulators.mockReturnValue(false);
});

describe("effective auth initialization", () => {
  it("waits until getEffectiveAuth is called before initializing Firebase Auth", async () => {
    const { configureEffectiveAuth, getEffectiveAuth } = await loadAuthUtils();

    configureEffectiveAuth(app);

    expect(mocks.getAuth).not.toHaveBeenCalled();
    expect(mocks.initializeAuth).not.toHaveBeenCalled();
    expect(mocks.connectAuthEmulator).not.toHaveBeenCalled();

    expect(getEffectiveAuth()).toBe(fakeAuth);
    expect(mocks.getAuth).toHaveBeenCalledWith(app);
    expect(getEffectiveAuth()).toBe(fakeAuth);
    expect(mocks.getAuth).toHaveBeenCalledTimes(1);
  });

  it("connects the auth emulator when the auth instance is created", async () => {
    mocks.getIsEmulators.mockReturnValue(true);
    const { configureEffectiveAuth, getEffectiveAuth } = await loadAuthUtils();

    configureEffectiveAuth(app);
    expect(mocks.connectAuthEmulator).not.toHaveBeenCalled();

    expect(getEffectiveAuth()).toBe(fakeAuth);
    expect(mocks.connectAuthEmulator).toHaveBeenCalledWith(
      fakeAuth,
      "http://localhost:9099",
    );
  });

  it("uses persistence initialization on Linux", async () => {
    mocks.isLinux.mockReturnValue(true);
    const { configureEffectiveAuth, getEffectiveAuth } = await loadAuthUtils();

    configureEffectiveAuth(app);

    expect(getEffectiveAuth()).toBe(fakeAuth);
    expect(mocks.initializeAuth).toHaveBeenCalledWith(app, {
      persistence: "local",
    });
    expect(mocks.getAuth).not.toHaveBeenCalled();
  });

  it("throws when called before an app is configured", async () => {
    const { getEffectiveAuth } = await loadAuthUtils();

    expect(() => getEffectiveAuth()).toThrow(
      "Auth has not been initialized. Call configureEffectiveAuth first.",
    );
  });
});
