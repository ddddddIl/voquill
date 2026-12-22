import { beforeEach, describe, expect, it } from "vitest";
import { INITIAL_APP_STATE } from "../state/app.state";
import { INITIAL_LOCAL_STATE } from "../state/local.state";
import { setAppState } from "../store";
import {
  getAgentRepo,
  getAuthRepo,
  getConfigRepo,
  getEnterpriseRepo,
  getGenerateTextRepo,
  getMemberRepo,
  getStripeRepo,
  getTenantRepo,
  getTermRepo,
  getToneRepo,
  getTranscribeAudioRepo,
  getUserRepo,
} from ".";
import { CloudAuthRepo, DisabledAuthRepo } from "./auth.repo";
import { CloudConfigRepo, DisabledConfigRepo } from "./config.repo";
import { CloudMemberRepo, DisabledMemberRepo } from "./member.repo";
import { LocalTermRepo } from "./term.repo";
import { LocalToneRepo } from "./tone.repo";
import { LocalTranscribeAudioRepo } from "./transcribe-audio.repo";
import { CloudUserRepo, LocalUserRepo } from "./user.repo";

const setPureMode = (enabled: boolean) => {
  setAppState({
    ...structuredClone(INITIAL_APP_STATE),
    local: { ...INITIAL_LOCAL_STATE, pureModeEnabled: enabled },
  });
};

beforeEach(() => {
  setPureMode(false);
});

describe("repos in pure mode", () => {
  it("returns disabled or local repos instead of cloud repositories", async () => {
    setPureMode(true);

    const memberRepo = getMemberRepo();
    const configRepo = getConfigRepo();
    const authRepo = getAuthRepo();

    expect(memberRepo).toBeInstanceOf(DisabledMemberRepo);
    expect(await memberRepo.tryInitialize()).toBeUndefined();
    expect(await memberRepo.getMyMember()).toBeNull();

    expect(configRepo).toBeInstanceOf(DisabledConfigRepo);
    expect(await configRepo.getFullConfig()).toBeNull();

    expect(getEnterpriseRepo()).toBeNull();
    expect(getStripeRepo()).toBeNull();
    expect(getTenantRepo()).toBeNull();

    expect(authRepo).toBeInstanceOf(DisabledAuthRepo);
    expect(authRepo.getCurrentUser()).toBeNull();
    await expect(authRepo.signInWithEmail("a@b.c", "pw")).rejects.toThrow(
      "Voquill Cloud accounts are unavailable in pure mode.",
    );
    await expect(authRepo.signUpWithEmail("a@b.c", "pw")).rejects.toThrow(
      "Voquill Cloud accounts are unavailable in pure mode.",
    );
    await expect(authRepo.signOut()).resolves.toBeUndefined();

    const seen: unknown[] = [];
    const unsubscribe = authRepo.onAuthStateChanged(
      (user) => seen.push(user),
      () => {},
    );
    expect(seen).toEqual([null]);
    unsubscribe();

    expect(getUserRepo()).toBeInstanceOf(LocalUserRepo);
    expect(getTermRepo()).toBeInstanceOf(LocalTermRepo);
    expect(getToneRepo()).toBeInstanceOf(LocalToneRepo);
  });

  it("uses the local transcription repo even with cloud prefs captured", () => {
    setPureMode(true);

    const { repo, apiKeyId, warnings } = getTranscribeAudioRepo({
      mode: "cloud",
      warnings: [],
    });

    expect(repo).toBeInstanceOf(LocalTranscribeAudioRepo);
    expect(apiKeyId).toBeNull();
    expect(warnings).toContain(
      "Voquill Cloud transcription is unavailable in pure mode.",
    );
  });

  it("does not select cloud generate-text repos", () => {
    const state = structuredClone(INITIAL_APP_STATE);
    state.local = { ...INITIAL_LOCAL_STATE, pureModeEnabled: true };
    state.settings.aiPostProcessing.mode = "cloud";
    state.settings.agentMode.mode = "cloud";
    setAppState(state);

    expect(getGenerateTextRepo().repo).toBeNull();
    expect(getAgentRepo().repo).toBeNull();
  });

  it("keeps cloud repos available outside pure mode", () => {
    setPureMode(false);
    setAppState({
      ...structuredClone(INITIAL_APP_STATE),
      auth: {
        uid: "cloud-user",
        email: null,
        displayName: null,
        providers: [],
      },
    });

    expect(getAuthRepo()).toBeInstanceOf(CloudAuthRepo);
    expect(getMemberRepo()).toBeInstanceOf(CloudMemberRepo);
    expect(getConfigRepo()).toBeInstanceOf(CloudConfigRepo);
    expect(getUserRepo()).toBeInstanceOf(CloudUserRepo);
  });
});
