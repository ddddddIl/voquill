import type { User } from "@voquill/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_APP_STATE } from "../state/app.state";
import { INITIAL_LOCAL_STATE } from "../state/local.state";
import { getAppState, setAppState } from "../store";
import { LOCAL_USER_ID } from "../utils/user.utils";

const mocks = vi.hoisted(() => ({
  savedUsers: [] as User[],
}));

vi.mock("../utils/log.utils", () => ({
  getLogger: () => ({
    info: () => {},
    warning: () => {},
    error: () => {},
    verbose: () => {},
    stopwatch: async <T>(_label: string, fn: () => Promise<T>) => fn(),
  }),
}));

vi.mock("../repos", () => ({
  getUserRepo: () => ({
    getMyUser: async () => null,
    setMyUser: async (user: User) => {
      mocks.savedUsers.push(structuredClone(user));
      return user;
    },
  }),
  getUserPreferencesRepo: () => ({
    getUserPreferences: async () => null,
    setUserPreferences: async (prefs: unknown) => prefs,
  }),
}));

const { addWordsToCurrentUser, setUserName } = await import("./user.actions");

const currentUsageMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${`${now.getMonth() + 1}`.padStart(2, "0")}`;
};

const makeUser = (id: string, name: string, words: number): User =>
  ({
    id,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    name,
    bio: null,
    company: null,
    title: null,
    onboarded: true,
    onboardedAt: "2026-01-01T00:00:00.000Z",
    timezone: null,
    preferredMicrophone: null,
    preferredLanguage: null,
    wordsThisMonth: words,
    wordsThisMonthMonth: currentUsageMonth(),
    wordsTotal: words,
    playInteractionChime: true,
    hasFinishedTutorial: true,
    cohort: null,
    stylingMode: null,
    selectedToneId: null,
    activeToneIds: [],
    streak: 0,
    streakRecordedAt: null,
    referralSource: null,
  }) as User;

const setSignedInState = (pureMode: boolean) => {
  setAppState({
    ...structuredClone(INITIAL_APP_STATE),
    auth: { uid: "cloud-user", email: null, displayName: null, providers: [] },
    local: { ...INITIAL_LOCAL_STATE, pureModeEnabled: pureMode },
    userById: {
      [LOCAL_USER_ID]: makeUser(LOCAL_USER_ID, "Local User", 10),
      "cloud-user": makeUser("cloud-user", "Cloud User", 500),
    },
  });
};

beforeEach(() => {
  mocks.savedUsers = [];
});

describe("user updates in pure mode", () => {
  it("updates the local user row without overwriting it with the cloud user", async () => {
    setSignedInState(true);

    await setUserName("Renamed Local");
    await addWordsToCurrentUser(5);

    const state = getAppState();
    expect(state.userById[LOCAL_USER_ID]).toMatchObject({
      id: LOCAL_USER_ID,
      name: "Renamed Local",
      wordsTotal: 15,
      wordsThisMonth: 15,
    });
    expect(state.userById["cloud-user"]).toMatchObject({
      id: "cloud-user",
      name: "Cloud User",
      wordsTotal: 500,
      wordsThisMonth: 500,
    });
    expect(mocks.savedUsers.map((user) => user.id)).toEqual([
      LOCAL_USER_ID,
      LOCAL_USER_ID,
    ]);
  });

  it("keeps targeting the cloud user outside pure mode", async () => {
    setSignedInState(false);

    await setUserName("Renamed Cloud");

    expect(mocks.savedUsers.map((user) => user.id)).toEqual(["cloud-user"]);
    expect(getAppState().userById[LOCAL_USER_ID].name).toBe("Local User");
    expect(getAppState().userById["cloud-user"].name).toBe("Renamed Cloud");
  });
});
