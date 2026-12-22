import type { Transcription, UserPreferences } from "@voquill/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_APP_STATE } from "../state/app.state";
import { INITIAL_LOCAL_STATE } from "../state/local.state";
import { getAppState, setAppState } from "../store";
import { FAILED_TRANSCRIPT_PLACEHOLDER } from "./transcribe.actions";
import {
  findLatestSuccessfulTranscript,
  getCurrentHistoryRetentionLimit,
  openFlagTranscriptionDialog,
  pruneTranscriptions,
  retranscribeTranscription,
} from "./transcriptions.actions";

const mocks = vi.hoisted(() => ({
  transcribeAudio: vi.fn(),
  postProcessTranscript: vi.fn(),
  addWordsToCurrentUser: vi.fn(),
  updateTranscription: vi.fn(),
  pruneTranscriptions: vi.fn(),
  history: [] as Transcription[],
}));

vi.mock("./transcribe.actions", () => ({
  FAILED_TRANSCRIPT_PLACEHOLDER: "[Transcription Failed]",
  transcribeAudio: mocks.transcribeAudio,
  postProcessTranscript: mocks.postProcessTranscript,
}));
vi.mock("./user.actions", () => ({
  addWordsToCurrentUser: mocks.addWordsToCurrentUser,
}));
vi.mock(import("../repos"), async (importOriginal) => ({
  ...(await importOriginal()),
  getTranscriptionRepo: () =>
    ({
      loadTranscriptionAudio: async () => ({
        samples: [0.1, 0.2],
        sampleRate: 16_000,
      }),
      updateTranscription: mocks.updateTranscription,
      pruneTranscriptions: mocks.pruneTranscriptions,
      listTranscriptions: async ({
        limit,
        offset,
      }: {
        limit: number;
        offset: number;
      }) => mocks.history.slice(offset, offset + limit),
    }) as never,
}));

const transcription = (transcript: string): Transcription => ({
  id: "t1",
  createdAt: "2026-01-01T00:00:00.000Z",
  createdByUserId: "u",
  transcript,
  isDeleted: false,
});

describe("retranscribeTranscription", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.addWordsToCurrentUser.mockResolvedValue(undefined);
    mocks.transcribeAudio.mockResolvedValue({
      rawTranscript: "three little words",
      warnings: [],
      metadata: {},
    });
    mocks.postProcessTranscript.mockResolvedValue({
      transcript: "Three little words.",
      warnings: [],
      metadata: {},
    });
    mocks.updateTranscription.mockImplementation(
      async (updated: Transcription) => updated,
    );
  });

  it("counts the words of a failed dictation when its retry succeeds", async () => {
    setAppState({
      ...INITIAL_APP_STATE,
      transcriptionById: { t1: transcription(FAILED_TRANSCRIPT_PLACEHOLDER) },
    });

    await retranscribeTranscription({ transcriptionId: "t1" });

    expect(getAppState().transcriptionById.t1.transcript).toBe(
      "Three little words.",
    );
    expect(mocks.addWordsToCurrentUser).toHaveBeenCalledTimes(1);
    expect(mocks.addWordsToCurrentUser).toHaveBeenCalledWith(3);
  });

  it("does not count words again when retranscribing a successful dictation", async () => {
    setAppState({
      ...INITIAL_APP_STATE,
      transcriptionById: { t1: transcription("Already counted.") },
    });

    await retranscribeTranscription({ transcriptionId: "t1" });

    expect(mocks.addWordsToCurrentUser).not.toHaveBeenCalled();
  });

  it("counts a failed dictation's words once when retried twice at the same time", async () => {
    setAppState({
      ...INITIAL_APP_STATE,
      transcriptionById: { t1: transcription(FAILED_TRANSCRIPT_PLACEHOLDER) },
    });

    await Promise.all([
      retranscribeTranscription({ transcriptionId: "t1" }),
      retranscribeTranscription({ transcriptionId: "t1" }),
    ]);

    expect(mocks.transcribeAudio).toHaveBeenCalledTimes(1);
    expect(mocks.addWordsToCurrentUser).toHaveBeenCalledTimes(1);
  });
});

describe("findLatestSuccessfulTranscript", () => {
  it("skips failed dictations, across pages", async () => {
    mocks.history = [
      ...Array.from({ length: 25 }, () =>
        transcription(FAILED_TRANSCRIPT_PLACEHOLDER),
      ),
      transcription("the good one"),
      transcription("older"),
    ];
    expect(await findLatestSuccessfulTranscript()).toBe("the good one");
  });

  it("returns nothing when every entry failed", async () => {
    mocks.history = [transcription(FAILED_TRANSCRIPT_PLACEHOLDER)];
    expect(await findLatestSuccessfulTranscript()).toBeNull();
  });
});

describe("getCurrentHistoryRetentionLimit", () => {
  it("defaults to 20 when preferences are missing or invalid", () => {
    expect(getCurrentHistoryRetentionLimit({ ...INITIAL_APP_STATE })).toBe(20);
    expect(
      getCurrentHistoryRetentionLimit({
        ...INITIAL_APP_STATE,
        userPrefs: {
          historyRetentionLimit: "10",
        } as unknown as UserPreferences,
      }),
    ).toBe(20);
    expect(
      getCurrentHistoryRetentionLimit({
        ...INITIAL_APP_STATE,
        userPrefs: {
          historyRetentionLimit: Number.NaN,
        } as unknown as UserPreferences,
      }),
    ).toBe(20);
  });

  it("reads and clamps the configured limit", () => {
    const withLimit = (limit: number) => ({
      ...INITIAL_APP_STATE,
      userPrefs: { historyRetentionLimit: limit } as unknown as UserPreferences,
    });

    expect(getCurrentHistoryRetentionLimit(withLimit(50))).toBe(50);
    expect(getCurrentHistoryRetentionLimit(withLimit(0))).toBe(1);
    expect(getCurrentHistoryRetentionLimit(withLimit(5000))).toBe(1000);
    expect(getCurrentHistoryRetentionLimit(withLimit(12.9))).toBe(12);
  });
});

describe("pruneTranscriptions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.pruneTranscriptions.mockResolvedValue([]);
    const base = transcription("base");
    setAppState({
      ...INITIAL_APP_STATE,
      userPrefs: {
        historyRetentionLimit: 20,
      } as unknown as UserPreferences,
      transcriptionById: {
        a: { ...base, id: "a" },
        b: { ...base, id: "b" },
        c: { ...base, id: "c" },
      },
      transcriptions: {
        ...INITIAL_APP_STATE.transcriptions,
        transcriptionIds: ["a", "b", "c"],
      },
    });
  });

  it("removes deleted transcriptions from state", async () => {
    mocks.pruneTranscriptions.mockResolvedValue(["a", "c"]);

    await expect(pruneTranscriptions()).resolves.toEqual(["a", "c"]);

    expect(mocks.pruneTranscriptions).toHaveBeenCalledWith(20);
    expect(Object.keys(getAppState().transcriptionById)).toEqual(["b"]);
    expect(getAppState().transcriptions.transcriptionIds).toEqual(["b"]);
  });

  it("uses the preference limit or an explicit max count", async () => {
    setAppState({
      ...getAppState(),
      userPrefs: { historyRetentionLimit: 7 } as unknown as UserPreferences,
    });

    await pruneTranscriptions();
    expect(mocks.pruneTranscriptions).toHaveBeenLastCalledWith(7);

    await pruneTranscriptions(30);
    expect(mocks.pruneTranscriptions).toHaveBeenLastCalledWith(30);

    await pruneTranscriptions(5000);
    expect(mocks.pruneTranscriptions).toHaveBeenLastCalledWith(1000);
  });

  it("skips pruning when preferences are unknown", async () => {
    setAppState({
      ...getAppState(),
      userPrefs: null,
    });

    await expect(pruneTranscriptions()).resolves.toEqual([]);

    expect(mocks.pruneTranscriptions).not.toHaveBeenCalled();
    expect(Object.keys(getAppState().transcriptionById)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("still prunes with an explicit max count while preferences are unknown", async () => {
    setAppState({
      ...getAppState(),
      userPrefs: null,
    });
    mocks.pruneTranscriptions.mockResolvedValue(["a"]);

    await expect(pruneTranscriptions(5)).resolves.toEqual(["a"]);

    expect(mocks.pruneTranscriptions).toHaveBeenCalledWith(5);
    expect(getAppState().transcriptions.transcriptionIds).toEqual(["b", "c"]);
  });

  it("logs and returns an empty list when pruning fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.pruneTranscriptions.mockRejectedValue(new Error("db error"));

    await expect(pruneTranscriptions()).resolves.toEqual([]);

    expect(errorSpy).toHaveBeenCalled();
    expect(Object.keys(getAppState().transcriptionById)).toHaveLength(3);
    expect(getAppState().transcriptions.transcriptionIds).toEqual([
      "a",
      "b",
      "c",
    ]);
  });
});

describe("openFlagTranscriptionDialog", () => {
  it("does not open the flag dialog in pure mode", () => {
    setAppState({
      ...getAppState(),
      local: { ...INITIAL_LOCAL_STATE, pureModeEnabled: true },
      transcriptions: {
        ...getAppState().transcriptions,
        flagDialogOpen: false,
        flagDialogTranscriptionId: null,
      },
    });

    openFlagTranscriptionDialog("t1");

    expect(getAppState().transcriptions.flagDialogOpen).toBe(false);
    expect(getAppState().transcriptions.flagDialogTranscriptionId).toBeNull();
  });
});
