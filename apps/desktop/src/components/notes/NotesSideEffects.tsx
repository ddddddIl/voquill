import { showSnackbar } from "../../actions/app.actions";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo } from "react";
import { useIntl } from "react-intl";
import {
  handleMeetingCaptureProgress,
  handleResumableUploadProgress,
  initializeNotes,
  saveUnsyncedNoteEdits,
  stopMeetingNote,
} from "../../actions/note.actions";
import { syncCloudNotes } from "../../actions/note-sync.actions";
import { useIntervalAsync } from "../../hooks/helper.hooks";
import { useAsyncEffect } from "../../hooks/async.hooks";
import { useStartMeetingNote } from "../../hooks/note.hooks";
import { useTauriListen } from "../../hooks/tauri.hooks";
import {
  MEETING_CAPTURE_PROGRESS_EVENT,
  RESUMABLE_UPLOAD_PROGRESS_EVENT,
  type MeetingCaptureStatus,
  type ResumableUploadProgress,
} from "../../repos/meeting-audio.repo";
import { getAppState, produceAppState, useAppStore } from "../../store";
import { getIsOnboarded } from "../../utils/user.utils";
import { getLogger } from "../../utils/log.utils";
import { getIsPureMode } from "../../utils/pure-mode.utils";
import {
  formatNoteDuration,
  getActiveNoteId,
  getCloudNotesUserId,
  getIsNoteCapturing,
  getNoteElapsedMs,
} from "../../utils/note.utils";
import { surfaceMainWindow } from "../../utils/window.utils";

/** List refresh while a cloud note processes (contract: every 10–15 s). */
const CLOUD_PROCESSING_REFRESH_MS = 15_000;

type TrayMeetingMenu = {
  startLabel: string | null;
  statusLabel: string | null;
  stopLabel: string | null;
};

export const NotesSideEffects = () => {
  const intl = useIntl();
  const startMeetingNote = useStartMeetingNote();

  const cloudNotesUserId = useAppStore(getCloudNotesUserId);
  const isPureMode = useAppStore((state) => getIsPureMode(state));
  useAsyncEffect(async () => {
    const result = await initializeNotes().catch((error) => {
      getLogger().error(`Failed to initialize notes: ${error}`);
      return null;
    });
    if (result?.stoppedMeetingOfOtherAccount) {
      showSnackbar(
        intl.formatMessage({
          defaultMessage:
            "You were signed out, so the meeting recording stopped. It's saved on this device and is processed when you sign in again.",
        }),
      );
    }
  }, [cloudNotesUserId, isPureMode]);

  useEffect(() => {
    const setOnline = (online: boolean) =>
      produceAppState((draft) => {
        draft.notes.online = online;
      });
    const onFocus = () => {
      if (!isPureMode) {
        void syncCloudNotes();
      }
    };
    const onOnline = () => {
      setOnline(true);
      if (isPureMode) {
        return;
      }
      saveUnsyncedNoteEdits();
      void syncCloudNotes({ force: true });
    };
    const onOffline = () => setOnline(false);
    setOnline(navigator.onLine);
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [isPureMode]);

  const hasProcessingCloudNote = useAppStore((state) =>
    Object.values(state.noteById).some(
      (note) => note.storage === "cloud" && note.status === "processing",
    ),
  );
  useIntervalAsync(CLOUD_PROCESSING_REFRESH_MS, async () => {
    if (hasProcessingCloudNote && !isPureMode) {
      await syncCloudNotes({ force: true });
    }
  }, [hasProcessingCloudNote, isPureMode]);

  useTauriListen<ResumableUploadProgress>(
    RESUMABLE_UPLOAD_PROGRESS_EVENT,
    handleResumableUploadProgress,
  );

  useTauriListen<MeetingCaptureStatus>(
    MEETING_CAPTURE_PROGRESS_EVENT,
    handleMeetingCaptureProgress,
  );

  useTauriListen<void>("tray-start-meeting", async () => {
    await surfaceMainWindow();
    if (getIsOnboarded(getAppState())) {
      await startMeetingNote();
    }
  });

  useTauriListen<void>("tray-stop-meeting", async () => {
    const activeNoteId = getAppState().notes.activeNoteId;
    if (activeNoteId) {
      await stopMeetingNote(activeNoteId);
    }
  });

  const activeNoteId = useAppStore(getActiveNoteId);
  const isOnboarded = useAppStore(getIsOnboarded);
  const elapsed = useAppStore((state) =>
    activeNoteId
      ? formatNoteDuration(getNoteElapsedMs(state, activeNoteId))
      : null,
  );
  const isCapturing = useAppStore((state) =>
    activeNoteId ? getIsNoteCapturing(state, activeNoteId) : false,
  );

  const trayMenu = useMemo<TrayMeetingMenu>(() => {
    if (!activeNoteId) {
      if (!isOnboarded) {
        // Nothing to start before sign-in and onboarding.
        return { startLabel: null, statusLabel: null, stopLabel: null };
      }
      return {
        startLabel: intl.formatMessage({
          defaultMessage: "Start Meeting Notes",
        }),
        statusLabel: null,
        stopLabel: null,
      };
    }
    return {
      startLabel: null,
      statusLabel: isCapturing
        ? intl.formatMessage(
            { defaultMessage: "Meeting in progress — {elapsed}" },
            { elapsed: elapsed ?? "" },
          )
        : intl.formatMessage(
            { defaultMessage: "Meeting paused — {elapsed}" },
            { elapsed: elapsed ?? "" },
          ),
      stopLabel: intl.formatMessage({ defaultMessage: "Stop Meeting" }),
    };
  }, [activeNoteId, isOnboarded, elapsed, isCapturing, intl]);

  useEffect(() => {
    invoke("set_tray_meeting_menu", { menu: trayMenu }).catch((error) => {
      getLogger().warning(`Failed to update tray meeting menu: ${error}`);
    });
  }, [trayMenu]);

  return null;
};
