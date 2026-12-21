import { afterEach, describe, expect, it } from "vitest";
import { INITIAL_APP_STATE, type AppState } from "../state/app.state";
import { INITIAL_LOCAL_STATE } from "../state/local.state";
import { getAppState, setAppState } from "../store";
import {
  getIsPureMode,
  getIsPureModeActive,
  hasCloudModeSelected,
} from "./pure-mode.utils";

const createCloudState = (): AppState => {
  const state = structuredClone(INITIAL_APP_STATE);
  state.auth = {
    uid: "user-1",
    email: null,
    displayName: null,
    providers: [],
  };
  state.memberById["user-1"] = {
    id: "user-1",
    type: "user",
    createdAt: "",
    updatedAt: "",
    plan: "free",
    wordsToday: 0,
    wordsThisMonth: 0,
    wordsTotal: 0,
    tokensToday: 0,
    tokensThisMonth: 0,
    tokensTotal: 0,
    todayResetAt: "",
    thisMonthResetAt: "",
  };
  return state;
};

describe("getIsPureMode", () => {
  it("defaults to disabled", () => {
    expect(INITIAL_LOCAL_STATE.pureModeEnabled).toBe(false);
    expect(getIsPureMode(INITIAL_APP_STATE)).toBe(false);
  });

  it("returns true when pure mode is enabled", () => {
    expect(
      getIsPureMode({
        local: { ...INITIAL_LOCAL_STATE, pureModeEnabled: true },
      }),
    ).toBe(true);
  });
});

describe("getIsPureModeActive", () => {
  afterEach(() => {
    setAppState(structuredClone(INITIAL_APP_STATE));
  });

  it("reads pure mode from the current app state", () => {
    expect(getIsPureModeActive()).toBe(false);

    setAppState({
      ...getAppState(),
      local: { ...INITIAL_LOCAL_STATE, pureModeEnabled: true },
    });

    expect(getIsPureModeActive()).toBe(true);
  });
});

describe("hasCloudModeSelected", () => {
  it("returns false when all modes are local or disabled", () => {
    const state = createCloudState();
    state.settings.aiTranscription.mode = "local";
    state.settings.aiPostProcessing.mode = "none";
    state.settings.agentMode.mode = "none";

    expect(hasCloudModeSelected(state)).toBe(false);
  });

  it("detects cloud transcription, post-processing, and assistant modes", () => {
    const transcriptionState = createCloudState();
    transcriptionState.settings.aiTranscription.mode = "cloud";
    transcriptionState.settings.aiPostProcessing.mode = "none";
    transcriptionState.settings.agentMode.mode = "none";
    expect(hasCloudModeSelected(transcriptionState)).toBe(true);

    const postProcessingState = createCloudState();
    postProcessingState.settings.aiTranscription.mode = "local";
    postProcessingState.settings.aiPostProcessing.mode = "cloud";
    postProcessingState.settings.agentMode.mode = "none";
    expect(hasCloudModeSelected(postProcessingState)).toBe(true);

    const agentState = createCloudState();
    agentState.settings.aiTranscription.mode = "local";
    agentState.settings.aiPostProcessing.mode = "none";
    agentState.settings.agentMode.mode = "cloud";
    expect(hasCloudModeSelected(agentState)).toBe(true);
  });

  it("treats an unset mode as cloud only when cloud access exists", () => {
    expect(hasCloudModeSelected(structuredClone(INITIAL_APP_STATE))).toBe(
      false,
    );

    const state = createCloudState();
    state.settings.aiTranscription.mode = null;
    state.settings.aiPostProcessing.mode = "none";
    state.settings.agentMode.mode = "none";
    expect(hasCloudModeSelected(state)).toBe(true);
  });
});
