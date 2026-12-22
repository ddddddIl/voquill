import type { User } from "@voquill/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_APP_STATE } from "../state/app.state";
import { INITIAL_LOCAL_STATE } from "../state/local.state";
import {
  INITIAL_ONBOARDING_STATE,
  type OnboardingState,
} from "../state/onboarding.state";
import { getAppState, setAppState } from "../store";
import { LOCAL_USER_ID } from "../utils/user.utils";

const mocks = vi.hoisted(() => ({
  setMyUser: vi.fn(),
  setUserPreferences: vi.fn(),
}));

vi.mock("../i18n/intl", () => ({
  detectLocale: () => "en",
  getIntl: () => ({
    formatMessage: (descriptor: { defaultMessage: string }) =>
      descriptor.defaultMessage,
  }),
}));

vi.mock("../repos", () => ({
  getUserRepo: () => ({ setMyUser: mocks.setMyUser }),
  getUserPreferencesRepo: () => ({
    setUserPreferences: mocks.setUserPreferences,
  }),
}));

vi.mock("../utils/analytics.utils", () => ({
  CURRENT_COHORT: "test-cohort",
}));

vi.mock("./member.actions", () => ({ refreshMember: vi.fn() }));

vi.mock("./settings.actions", () => ({ setAutoLaunchEnabled: vi.fn() }));

const {
  finishOnboarding,
  goBackOnboardingPage,
  goToOnboardingPage,
  resetOnboarding,
  submitOnboarding,
} = await import("./onboarding.actions");

const makeUser = (): User =>
  ({
    id: LOCAL_USER_ID,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    name: "Guest",
    bio: null,
    company: null,
    title: null,
    onboarded: true,
    onboardedAt: "2026-01-01T00:00:00.000Z",
    timezone: null,
    preferredMicrophone: null,
    preferredLanguage: "en",
    wordsThisMonth: 0,
    wordsThisMonthMonth: null,
    wordsTotal: 0,
    playInteractionChime: true,
    hasFinishedTutorial: true,
    cohort: null,
    stylingMode: "manual",
    selectedToneId: "default",
    activeToneIds: [],
    streak: 0,
    streakRecordedAt: null,
    referralSource: null,
  }) as User;

const setState = (pureMode: boolean) => {
  const onboarding: OnboardingState = {
    ...INITIAL_ONBOARDING_STATE,
    name: "Keep Me",
    currentPage: "micCheck",
    history: ["signIn"],
  };
  setAppState({
    ...structuredClone(INITIAL_APP_STATE),
    local: { ...INITIAL_LOCAL_STATE, pureModeEnabled: pureMode },
    onboarding,
    userById: { [LOCAL_USER_ID]: makeUser() },
  });
  return onboarding;
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("onboarding guards in pure mode", () => {
  it("blocks onboarding navigation and reset", () => {
    const onboarding = setState(true);

    goToOnboardingPage("userDetails");
    goBackOnboardingPage();
    resetOnboarding();

    expect(getAppState().onboarding).toEqual(onboarding);
  });

  it("blocks submitting and finishing onboarding without writing user data", async () => {
    setState(true);

    await expect(submitOnboarding()).resolves.toMatchObject({
      id: LOCAL_USER_ID,
    });
    await expect(finishOnboarding()).resolves.toMatchObject({
      id: LOCAL_USER_ID,
    });

    expect(mocks.setMyUser).not.toHaveBeenCalled();
    expect(mocks.setUserPreferences).not.toHaveBeenCalled();
    expect(getAppState().onboarding.submitting).toBe(false);
  });

  it("advances onboarding normally outside pure mode", () => {
    setState(false);

    goToOnboardingPage("userDetails");

    expect(getAppState().onboarding.currentPage).toBe("userDetails");
    expect(getAppState().onboarding.history).toEqual(["signIn", "micCheck"]);
  });
});
