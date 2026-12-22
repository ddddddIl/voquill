import type { AppState } from "../state/app.state";
import { getAppState } from "../store";
import {
  getEffectiveAgentMode,
  getEffectivePostProcessingMode,
  getEffectiveTranscriptionMode,
} from "./user.utils";

export const getIsPureMode = (state: Pick<AppState, "local">): boolean => {
  return Boolean(state.local?.pureModeEnabled);
};

export const getIsPureModeActive = (): boolean => {
  return getIsPureMode(getAppState());
};

export const hasCloudModeSelected = (state: AppState): boolean => {
  return (
    getEffectiveTranscriptionMode(state) === "cloud" ||
    getEffectivePostProcessingMode(state) === "cloud" ||
    getEffectiveAgentMode(state) === "cloud"
  );
};
