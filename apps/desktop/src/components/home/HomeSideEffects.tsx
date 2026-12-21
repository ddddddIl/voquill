import { useCallback, useEffect, useRef } from "react";
import { getCurrentHistoryRetentionLimit } from "../../actions/transcriptions.actions";
import { refreshCurrentUser } from "../../actions/user.actions";
import { useAsyncEffect } from "../../hooks/async.hooks";
import { getTranscriptionRepo } from "../../repos";
import { produceAppState, useAppStore } from "../../store";
import { registerTranscriptions } from "../../utils/app.utils";
import { getIsPureMode } from "../../utils/pure-mode.utils";

const useRefreshCurrentUser = () => {
  const pendingRef = useRef(false);

  return useCallback(async () => {
    if (pendingRef.current) {
      return;
    }

    pendingRef.current = true;
    try {
      await refreshCurrentUser();
    } finally {
      pendingRef.current = false;
    }
  }, []);
};

export const HomeSideEffects = () => {
  const refresh = useRefreshCurrentUser();
  const isPureMode = useAppStore((state) => getIsPureMode(state));

  useAsyncEffect(async () => {
    const [, transcriptions] = await Promise.all([
      refresh(),
      getTranscriptionRepo().listTranscriptions({
        limit: getCurrentHistoryRetentionLimit(),
      }),
    ]);
    produceAppState((draft) => {
      registerTranscriptions(draft, transcriptions);
      draft.transcriptions.transcriptionIds = transcriptions.map((t) => t.id);
    });
  }, [refresh, isPureMode]);

  useEffect(() => {
    const handleFocus = () => {
      void refresh();
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [refresh, isPureMode]);

  return null;
};
