import type { User, UserPreferences } from "@voquill/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_APP_STATE } from "../state/app.state";
import { INITIAL_LOCAL_STATE } from "../state/local.state";
import { getAppState, setAppState } from "../store";
import { LOCAL_USER_ID } from "../utils/user.utils";

const mocks = vi.hoisted(() => ({
  savedUsers: [] as User[],
  savedPreferences: [] as unknown[],
  storedUser: null as User | null,
  storedPreferences: null as unknown,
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
    getMyUser: async () =>
      mocks.storedUser ? structuredClone(mocks.storedUser) : null,
    setMyUser: async (user: User) => {
      mocks.savedUsers.push(structuredClone(user));
      return user;
    },
  }),
  getUserPreferencesRepo: () => ({
    getUserPreferences: async () => mocks.storedPreferences,
    setUserPreferences: async (prefs: unknown) => {
      mocks.savedPreferences.push(structuredClone(prefs));
      return prefs;
    },
  }),
}));

vi.mock(
  import("../utils/input-capabilities.utils"),
  async (importOriginal) => ({
    ...(await importOriginal()),
    getInputCapabilities: async () => ({
      supportsAccessibilityInsert: true,
      supportsSafePaste: true,
      platform: "macos",
    }),
  }),
);

const {
  addWordsToCurrentUser,
  refreshCurrentUser,
  setAllModesToCloud,
  setPreferredAgentMode,
  setPreferredPostProcessingMode,
  setPreferredTranscriptionMode,
  setPureModeEnabled,
  setUserName,
} = await import("./user.actions");

const currentUsageMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${`${now.getMonth() + 1}`.padStart(2, "0")}`;
};

const makeUser = (
  id: string,
  name: string,
  words: number,
  overrides: Partial<User> = {},
): User =>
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
    ...overrides,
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
  mocks.savedPreferences = [];
  mocks.storedUser = null;
  mocks.storedPreferences = null;
  setAppState(structuredClone(INITIAL_APP_STATE));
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

describe("pure mode user materialization", () => {
  it("copies the signed-in cloud user into the local row when enabling pure mode", async () => {
    const preferences = {
      userId: "cloud-user",
      transcriptionMode: "api",
      postProcessingMode: "none",
      agentMode: "none",
      insertionMethod: "safe_paste",
    } as unknown as UserPreferences;
    setAppState({
      ...structuredClone(INITIAL_APP_STATE),
      auth: {
        uid: "cloud-user",
        email: null,
        displayName: null,
        providers: [],
      },
      local: { ...INITIAL_LOCAL_STATE, pureModeEnabled: false },
      userPrefs: preferences,
      userById: {
        [LOCAL_USER_ID]: makeUser(LOCAL_USER_ID, "Old Local", 4),
        "cloud-user": makeUser("cloud-user", "Cloud User", 500, {
          onboarded: true,
          preferredLanguage: "zh-CN",
          selectedToneId: "formal",
          streak: 7,
          streakRecordedAt: "2026-12-21",
        }),
      },
    });

    await setPureModeEnabled(true);

    const state = getAppState();
    expect(state.local.pureModeEnabled).toBe(true);
    expect(state.auth).toBeNull();
    expect(state.userPrefs).toEqual(preferences);
    expect(state.userById[LOCAL_USER_ID]).toMatchObject({
      id: LOCAL_USER_ID,
      name: "Cloud User",
      onboarded: true,
      preferredLanguage: "zh-CN",
      selectedToneId: "formal",
      wordsThisMonth: 500,
      wordsTotal: 500,
      streak: 7,
      streakRecordedAt: "2026-12-21",
    });
    expect(mocks.savedUsers).toHaveLength(1);
    expect(mocks.savedUsers[0]).toMatchObject({
      id: LOCAL_USER_ID,
      name: "Cloud User",
      wordsTotal: 500,
      streak: 7,
    });
    expect(state.userById["cloud-user"]).toMatchObject({
      id: "cloud-user",
      name: "Cloud User",
    });
    expect(mocks.savedPreferences).toHaveLength(0);
  });

  it("clears stale sign-in state when enabling pure mode", async () => {
    setSignedInState(false);

    await setPureModeEnabled(true);

    const state = getAppState();
    expect(state.auth).toBeNull();
    expect(state.local.pureModeEnabled).toBe(true);
    expect(state.userById[LOCAL_USER_ID]).toMatchObject({
      id: LOCAL_USER_ID,
      name: "Cloud User",
    });
  });

  it("creates an onboarded local user when no user row can be copied", async () => {
    setAppState({
      ...structuredClone(INITIAL_APP_STATE),
      auth: {
        uid: "cloud-user",
        email: null,
        displayName: null,
        providers: [],
      },
      local: { ...INITIAL_LOCAL_STATE, pureModeEnabled: false },
    });

    await setPureModeEnabled(true);

    expect(getAppState().userById[LOCAL_USER_ID]).toMatchObject({
      id: LOCAL_USER_ID,
      name: "Guest",
      onboarded: true,
      hasFinishedTutorial: true,
    });
    expect(mocks.savedUsers.map((user) => user.id)).toEqual([LOCAL_USER_ID]);
  });

  it("materializes an onboarded local user at startup when local data was cleared", async () => {
    const preferences = {
      userId: LOCAL_USER_ID,
      transcriptionMode: "local",
      postProcessingMode: "none",
      agentMode: "none",
      insertionMethod: "safe_paste",
    } as unknown as UserPreferences;
    mocks.storedPreferences = preferences;
    setAppState({
      ...structuredClone(INITIAL_APP_STATE),
      local: { ...INITIAL_LOCAL_STATE, pureModeEnabled: true },
    });

    await refreshCurrentUser();

    const state = getAppState();
    expect(state.userById[LOCAL_USER_ID]).toMatchObject({
      id: LOCAL_USER_ID,
      name: "Guest",
      onboarded: true,
    });
    expect(state.userPrefs).toEqual(preferences);
    expect(state.settings.aiTranscription.mode).toBe("local");
    expect(state.settings.aiPostProcessing.mode).toBe("none");
    expect(mocks.savedUsers).toHaveLength(1);
    expect(mocks.savedUsers[0].id).toBe(LOCAL_USER_ID);
  });

  it("keeps an existing local user row at startup without overwriting it", async () => {
    const localUser = makeUser(LOCAL_USER_ID, "Kept Local", 42, {
      streak: 3,
      streakRecordedAt: "2026-12-21",
    });
    mocks.storedUser = localUser;
    setAppState({
      ...structuredClone(INITIAL_APP_STATE),
      local: { ...INITIAL_LOCAL_STATE, pureModeEnabled: true },
    });

    await refreshCurrentUser();

    expect(getAppState().userById[LOCAL_USER_ID]).toEqual(localUser);
    expect(mocks.savedUsers).toHaveLength(0);
  });

  it("disables pure mode without changing the local user row", async () => {
    setSignedInState(true);

    await setPureModeEnabled(false);

    expect(getAppState().local.pureModeEnabled).toBe(false);
    expect(getAppState().auth?.uid).toBe("cloud-user");
    expect(getAppState().userById[LOCAL_USER_ID].name).toBe("Local User");
    expect(mocks.savedUsers).toHaveLength(0);
  });
});

describe("cloud mode guards in pure mode", () => {
  it("blocks setAllModesToCloud", async () => {
    const state = structuredClone(INITIAL_APP_STATE);
    state.local = { ...INITIAL_LOCAL_STATE, pureModeEnabled: true };
    state.settings.aiTranscription.mode = "local";
    state.settings.aiPostProcessing.mode = "none";
    state.settings.agentMode.mode = "none";
    setAppState(state);

    await setAllModesToCloud();

    const next = getAppState();
    expect(next.settings.aiTranscription.mode).toBe("local");
    expect(next.settings.aiPostProcessing.mode).toBe("none");
    expect(next.settings.agentMode.mode).toBe("none");
    expect(mocks.savedPreferences).toHaveLength(0);
  });

  it("blocks switching individual modes to cloud", async () => {
    const state = structuredClone(INITIAL_APP_STATE);
    state.local = { ...INITIAL_LOCAL_STATE, pureModeEnabled: true };
    state.settings.aiTranscription.mode = "local";
    state.settings.aiPostProcessing.mode = "none";
    state.settings.agentMode.mode = "none";
    setAppState(state);

    await setPreferredTranscriptionMode("cloud");
    await setPreferredPostProcessingMode("cloud");
    await setPreferredAgentMode("cloud");

    const next = getAppState();
    expect(next.settings.aiTranscription.mode).toBe("local");
    expect(next.settings.aiPostProcessing.mode).toBe("none");
    expect(next.settings.agentMode.mode).toBe("none");
    expect(mocks.savedPreferences).toHaveLength(0);
  });

  it("still saves cloud modes outside pure mode", async () => {
    await setAllModesToCloud();

    const next = getAppState();
    expect(next.settings.aiTranscription.mode).toBe("cloud");
    expect(next.settings.aiPostProcessing.mode).toBe("cloud");
    expect(next.settings.agentMode.mode).toBe("cloud");
    expect(mocks.savedPreferences).toHaveLength(1);
  });
});
