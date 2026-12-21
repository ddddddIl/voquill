import { Transcription } from "@voquill/types";
import { countWords, getRec } from "@voquill/utilities";
import { getIntl } from "../i18n/intl";
import { getTranscriptionRepo } from "../repos";
import type { AppState } from "../state/app.state";
import { getAppState, produceAppState } from "../store";
import {
  applyReplacements,
  applySymbolConversions,
} from "../utils/string.utils";
import { getMyUserPreferences } from "../utils/user.utils";
import {
  FAILED_TRANSCRIPT_PLACEHOLDER,
  postProcessTranscript,
  transcribeAudio,
} from "./transcribe.actions";
import { addWordsToCurrentUser } from "./user.actions";

const DEFAULT_HISTORY_RETENTION_LIMIT = 20;
const MIN_HISTORY_RETENTION_LIMIT = 1;
const MAX_HISTORY_RETENTION_LIMIT = 1000;

const normalizeHistoryRetentionLimit = (value: unknown): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_HISTORY_RETENTION_LIMIT;
  }
  const truncated = Math.trunc(value);
  return Math.min(
    MAX_HISTORY_RETENTION_LIMIT,
    Math.max(MIN_HISTORY_RETENTION_LIMIT, truncated),
  );
};

export const getCurrentHistoryRetentionLimit = (
  state: AppState = getAppState(),
): number => {
  const prefs = getMyUserPreferences(state) as
    | { historyRetentionLimit?: unknown }
    | null
    | undefined;
  return normalizeHistoryRetentionLimit(prefs?.historyRetentionLimit);
};

export const pruneTranscriptions = async (
  maxCount?: number,
): Promise<string[]> => {
  try {
    const limit =
      maxCount === undefined
        ? getCurrentHistoryRetentionLimit()
        : normalizeHistoryRetentionLimit(maxCount);
    const deletedIds = await getTranscriptionRepo().pruneTranscriptions(limit);
    if (deletedIds.length === 0) {
      return [];
    }

    const deletedIdSet = new Set(deletedIds);
    produceAppState((draft) => {
      for (const deletedId of deletedIds) {
        delete draft.transcriptionById[deletedId];
      }
      draft.transcriptions.transcriptionIds =
        draft.transcriptions.transcriptionIds.filter(
          (id) => !deletedIdSet.has(id),
        );
    });

    return deletedIds;
  } catch (error) {
    console.error("Failed to prune transcriptions", error);
    return [];
  }
};

export const openTranscriptionDetailsDialog = (transcriptionId: string) => {
  produceAppState((draft) => {
    draft.transcriptions.detailsDialogTranscriptionId = transcriptionId;
    draft.transcriptions.detailsDialogOpen = true;
  });
};

export const closeTranscriptionDetailsDialog = () => {
  produceAppState((draft) => {
    draft.transcriptions.detailsDialogOpen = false;
  });
};

export const openRetranscribeDialog = (transcriptionId: string) => {
  produceAppState((draft) => {
    draft.transcriptions.retranscribeDialogTranscriptionId = transcriptionId;
    draft.transcriptions.retranscribeDialogOpen = true;
  });
};

export const closeRetranscribeDialog = () => {
  produceAppState((draft) => {
    draft.transcriptions.retranscribeDialogOpen = false;
  });
};

export const openFlagTranscriptionDialog = (transcriptionId: string) => {
  produceAppState((draft) => {
    draft.transcriptions.flagDialogTranscriptionId = transcriptionId;
    draft.transcriptions.flagDialogOpen = true;
  });
};

export const closeFlagTranscriptionDialog = () => {
  produceAppState((draft) => {
    draft.transcriptions.flagDialogOpen = false;
  });
};

type RetranscribeTranscriptionParams = {
  transcriptionId: string;
  toneId?: string | null;
  languageCode?: string | null;
};

const retranscribingIds = new Set<string>();

/** Concurrent retranscribes of the same entry (e.g. a double click) run once. */
export const retranscribeTranscription = async (
  params: RetranscribeTranscriptionParams,
): Promise<void> => {
  if (retranscribingIds.has(params.transcriptionId)) {
    return;
  }
  retranscribingIds.add(params.transcriptionId);
  try {
    await runRetranscribe(params);
  } finally {
    retranscribingIds.delete(params.transcriptionId);
  }
};

const runRetranscribe = async ({
  transcriptionId,
  toneId,
  languageCode,
}: RetranscribeTranscriptionParams): Promise<void> => {
  const state = getAppState();
  const transcription = getRec(state.transcriptionById, transcriptionId);

  if (!transcription) {
    throw new Error(
      getIntl().formatMessage({ defaultMessage: "Transcription not found." }),
    );
  }

  const repo = getTranscriptionRepo();
  const audioData = await repo.loadTranscriptionAudio(transcriptionId);

  const transcribeResult = await transcribeAudio({
    samples: audioData.samples,
    sampleRate: audioData.sampleRate,
    dictationLanguage: languageCode ?? undefined,
  });

  const rawTranscript = transcribeResult.rawTranscript;

  const replacementRules = Object.values(state.termById)
    .filter((term) => term.isReplacement)
    .map((term) => ({
      sourceValue: term.sourceValue,
      destinationValue: term.destinationValue,
    }));

  const afterReplacements = applyReplacements(rawTranscript, replacementRules);
  const sanitizedTranscript = applySymbolConversions(afterReplacements);

  const postProcessResult = await postProcessTranscript({
    rawTranscript: sanitizedTranscript,
    toneId: toneId ?? null,
    dictationLanguage: languageCode ?? undefined,
  });

  const finalTranscript = postProcessResult.transcript;

  const warnings = [
    ...transcribeResult.warnings,
    ...postProcessResult.warnings,
  ];
  const metadata = {
    ...transcribeResult.metadata,
    ...postProcessResult.metadata,
  };

  if (!finalTranscript) {
    throw new Error(
      getIntl().formatMessage({
        defaultMessage: "Retranscription produced no text.",
      }),
    );
  }

  const updatedPayload: Transcription = {
    ...transcription,
    transcript: finalTranscript,
    sanitizedTranscript,
    modelSize: metadata?.modelSize ?? null,
    inferenceDevice: metadata?.inferenceDevice ?? null,
    rawTranscript: rawTranscript ?? finalTranscript,
    transcriptionPrompt: metadata?.transcriptionPrompt ?? null,
    postProcessPrompt: metadata?.postProcessPrompt ?? null,
    transcriptionApiKeyId: metadata?.transcriptionApiKeyId ?? null,
    postProcessApiKeyId: metadata?.postProcessApiKeyId ?? null,
    transcriptionMode: metadata?.transcriptionMode ?? null,
    postProcessMode: metadata?.postProcessMode ?? null,
    postProcessDevice: metadata?.postProcessDevice ?? null,
    warnings: warnings.length > 0 ? warnings : null,
  };

  const updated = await repo.updateTranscription(updatedPayload);

  produceAppState((draft) => {
    draft.transcriptionById[transcriptionId] = updated;
  });

  // A failed dictation never counted its words, so its first successful retry does.
  if (transcription.transcript === FAILED_TRANSCRIPT_PLACEHOLDER) {
    await addWordsToCurrentUser(countWords(finalTranscript)).catch((error) =>
      console.error("Failed to update usage metrics", error),
    );
  }
};

const LATEST_TRANSCRIPT_PAGE_SIZE = 20;
const LATEST_TRANSCRIPT_MAX_SCANNED = 200;

/** The newest History transcript that is not a failed dictation. */
export const findLatestSuccessfulTranscript = async (): Promise<
  string | null
> => {
  const repo = getTranscriptionRepo();
  for (
    let offset = 0;
    offset < LATEST_TRANSCRIPT_MAX_SCANNED;
    offset += LATEST_TRANSCRIPT_PAGE_SIZE
  ) {
    const page = await repo.listTranscriptions({
      limit: LATEST_TRANSCRIPT_PAGE_SIZE,
      offset,
    });
    const found = page.find(
      (entry) =>
        entry.transcript.trim() &&
        entry.transcript !== FAILED_TRANSCRIPT_PLACEHOLDER,
    );
    if (found) {
      return found.transcript;
    }
    if (page.length < LATEST_TRANSCRIPT_PAGE_SIZE) {
      return null;
    }
  }
  return null;
};
