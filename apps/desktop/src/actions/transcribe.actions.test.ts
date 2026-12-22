import type { Transcription, UserPreferences } from "@voquill/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_APP_STATE } from "../state/app.state";
import { getAppState, setAppState } from "../store";
import {
  FAILED_TRANSCRIPT_PLACEHOLDER,
  storeFailedTranscription,
  storeTranscription,
} from "./transcribe.actions";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  createTranscription: vi.fn(),
  pruneTranscriptions: vi.fn(),
  addWordsToCurrentUser: vi.fn(),
}));

vi.mock(import("@tauri-apps/api/core"), async (importOriginal) => ({
  ...(await importOriginal()),
  invoke: mocks.invoke,
}));
vi.mock(import("../repos"), async (importOriginal) => ({
  ...(await importOriginal()),
  getTranscriptionRepo: () =>
    ({
      createTranscription: mocks.createTranscription,
      pruneTranscriptions: mocks.pruneTranscriptions,
    }) as never,
}));
vi.mock("./user.actions", () => ({
  addWordsToCurrentUser: mocks.addWordsToCurrentUser,
}));
vi.mock("./app.actions", () => ({ showErrorSnackbar: vi.fn() }));
vi.mock("../i18n/intl", () => ({
  getIntl: () => ({
    formatMessage: (descriptor: { defaultMessage: string }) =>
      descriptor.defaultMessage,
  }),
}));
vi.mock(
  "../utils/log.utils",
  async () =>
    (await import("../sessions/streaming-session.fakes")).logUtilsMock,
);

const AUDIO = { samples: [0.1, 0.2, 0.3], sampleRate: 16_000 };
const FAILED_RESULT = {
  rawTranscript: null,
  metadata: { transcriptionMode: "cloud" as const },
  warnings: [
    "Transcript incomplete (dropped); re-transcribed the recorded audio",
  ],
  failureReason: "Network unreachable",
};

const transcription = (id: string, transcript = "Hello."): Transcription => ({
  id,
  createdAt: "2026-01-01T00:00:00.000Z",
  createdByUserId: "u",
  transcript,
  isDeleted: false,
});

const loadedPrefs = (
  overrides: Partial<UserPreferences> = {},
): UserPreferences =>
  ({
    historyRetentionLimit: 20,
    incognitoModeEnabled: false,
    incognitoModeIncludeInStats: false,
    ...overrides,
  }) as UserPreferences;

describe("storeFailedTranscription", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.invoke.mockResolvedValue({ filePath: "/audio/x.wav", durationMs: 1 });
    mocks.createTranscription.mockImplementation(
      async (transcription: Transcription) => transcription,
    );
    mocks.pruneTranscriptions.mockResolvedValue([]);
    setAppState({ ...INITIAL_APP_STATE, userPrefs: loadedPrefs() });
  });

  it("saves the audio and a failed History entry once, without counting words", async () => {
    await expect(storeFailedTranscription(AUDIO, FAILED_RESULT)).resolves.toBe(
      "saved",
    );

    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.invoke).toHaveBeenCalledWith(
      "store_transcription_audio",
      expect.objectContaining({ samples: AUDIO.samples, sampleRate: 16_000 }),
    );
    expect(mocks.createTranscription).toHaveBeenCalledTimes(1);
    const stored: Transcription = mocks.createTranscription.mock.calls[0][0];
    expect(stored.transcript).toBe(FAILED_TRANSCRIPT_PLACEHOLDER);
    expect(stored.audio).toEqual({ filePath: "/audio/x.wav", durationMs: 1 });
    expect(stored.warnings).toEqual([
      ...FAILED_RESULT.warnings,
      "Network unreachable",
    ]);
    expect(getAppState().transcriptions.transcriptionIds).toEqual([stored.id]);
    expect(mocks.addWordsToCurrentUser).not.toHaveBeenCalled();
    expect(mocks.pruneTranscriptions).toHaveBeenCalledTimes(1);
    expect(mocks.pruneTranscriptions).toHaveBeenCalledWith(20);
  });

  it("does not persist anything in incognito mode", async () => {
    setAppState({
      ...INITIAL_APP_STATE,
      userPrefs: { incognitoModeEnabled: true } as UserPreferences,
    });

    await expect(storeFailedTranscription(AUDIO, FAILED_RESULT)).resolves.toBe(
      "incognito",
    );
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(mocks.createTranscription).not.toHaveBeenCalled();
    expect(mocks.pruneTranscriptions).not.toHaveBeenCalled();
  });

  it("reports unsaved when the audio could not be written", async () => {
    mocks.invoke.mockRejectedValue(new Error("disk full"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(storeFailedTranscription(AUDIO, FAILED_RESULT)).resolves.toBe(
      "unsaved",
    );
  });

  it("prunes old transcriptions after saving a failed dictation and drops them from state", async () => {
    setAppState({
      ...INITIAL_APP_STATE,
      userPrefs: loadedPrefs(),
      transcriptionById: {
        old: transcription("old", FAILED_TRANSCRIPT_PLACEHOLDER),
      },
      transcriptions: {
        ...INITIAL_APP_STATE.transcriptions,
        transcriptionIds: ["old"],
      },
    });
    mocks.pruneTranscriptions.mockResolvedValue(["old"]);

    const result = await storeFailedTranscription(AUDIO, FAILED_RESULT);

    expect(result).toBe("saved");
    expect(mocks.pruneTranscriptions).toHaveBeenCalledWith(20);
    expect(getAppState().transcriptionById.old).toBeUndefined();
    expect(getAppState().transcriptions.transcriptionIds).toHaveLength(1);
    expect(getAppState().transcriptions.transcriptionIds[0]).not.toBe("old");
  });

  it("skips pruning a failed dictation while preferences are unknown", async () => {
    setAppState({
      ...INITIAL_APP_STATE,
      userPrefs: null,
      transcriptionById: {
        old: transcription("old", FAILED_TRANSCRIPT_PLACEHOLDER),
      },
      transcriptions: {
        ...INITIAL_APP_STATE.transcriptions,
        transcriptionIds: ["old"],
      },
    });

    const result = await storeFailedTranscription(AUDIO, FAILED_RESULT);

    expect(result).toBe("saved");
    expect(mocks.pruneTranscriptions).not.toHaveBeenCalled();
    expect(getAppState().transcriptionById.old).toBeDefined();
  });
});

describe("storeTranscription", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.invoke.mockResolvedValue({ filePath: "/audio/x.wav", durationMs: 1 });
    mocks.createTranscription.mockImplementation(
      async (transcription: Transcription) => transcription,
    );
    mocks.pruneTranscriptions.mockResolvedValue([]);
    setAppState({ ...INITIAL_APP_STATE, userPrefs: loadedPrefs() });
  });

  it("prunes old transcriptions after saving a successful dictation", async () => {
    setAppState({
      ...INITIAL_APP_STATE,
      userPrefs: loadedPrefs(),
      transcriptionById: { old: transcription("old") },
      transcriptions: {
        ...INITIAL_APP_STATE.transcriptions,
        transcriptionIds: ["old"],
      },
    });
    mocks.pruneTranscriptions.mockResolvedValue(["old"]);

    const result = await storeTranscription({
      audio: AUDIO,
      rawTranscript: "hello world",
      sanitizedTranscript: "hello world",
      transcript: "hello world",
      transcriptionMetadata: {},
      postProcessMetadata: {},
      warnings: [],
    });

    expect(result.transcription).not.toBeNull();
    expect(mocks.pruneTranscriptions).toHaveBeenCalledTimes(1);
    expect(mocks.pruneTranscriptions).toHaveBeenCalledWith(20);
    expect(getAppState().transcriptionById.old).toBeUndefined();
    expect(getAppState().transcriptions.transcriptionIds).toEqual([
      result.transcription!.id,
    ]);
  });

  it("prunes to the configured history retention limit", async () => {
    setAppState({
      ...INITIAL_APP_STATE,
      userPrefs: loadedPrefs({ historyRetentionLimit: 5 }),
    });

    await storeTranscription({
      audio: AUDIO,
      rawTranscript: "hello",
      sanitizedTranscript: "hello",
      transcript: "hello",
      transcriptionMetadata: {},
      postProcessMetadata: {},
      warnings: [],
    });

    expect(mocks.pruneTranscriptions).toHaveBeenCalledWith(5);
  });

  it("skips pruning while preferences are unknown", async () => {
    setAppState({
      ...INITIAL_APP_STATE,
      userPrefs: null,
      transcriptionById: { old: transcription("old") },
      transcriptions: {
        ...INITIAL_APP_STATE.transcriptions,
        transcriptionIds: ["old"],
      },
    });

    const result = await storeTranscription({
      audio: AUDIO,
      rawTranscript: "hello",
      sanitizedTranscript: "hello",
      transcript: "hello",
      transcriptionMetadata: {},
      postProcessMetadata: {},
      warnings: [],
    });

    expect(result.transcription).not.toBeNull();
    expect(mocks.pruneTranscriptions).not.toHaveBeenCalled();
    expect(getAppState().transcriptionById.old).toBeDefined();
  });
});
