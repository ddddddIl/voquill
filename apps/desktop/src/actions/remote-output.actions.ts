import { invoke } from "@tauri-apps/api/core";
import { getActiveRemoteTarget } from "../utils/device.utils";
import { getAppState } from "../store";
import { getIntl } from "../i18n/intl";
import { getIsPureModeActive } from "../utils/pure-mode.utils";
import { showErrorSnackbar, showSnackbar } from "./app.actions";

export const sendRemoteTestOutput = async (
  targetDeviceId: string,
): Promise<void> => {
  if (getIsPureModeActive()) {
    return;
  }

  await invoke<void>("remote_sender_deliver_final_text", {
    args: {
      targetDeviceId,
      text: "remote-transport-test",
      mode: "test",
    },
  });
  showSnackbar(
    getIntl().formatMessage({
      defaultMessage: "Remote test acknowledged.",
    }),
  );
};

export const sendTextToActiveRemoteTarget = async (
  text: string,
  mode: "dictation" | "test" = "dictation",
): Promise<void> => {
  if (getIsPureModeActive()) {
    return;
  }

  const state = getAppState();
  const target = getActiveRemoteTarget(state);
  const intl = getIntl();
  if (!target) {
    showErrorSnackbar(
      intl.formatMessage({ defaultMessage: "Select a paired receiver first." }),
    );
    return;
  }

  const trimmed = text.trim();
  if (!trimmed) {
    showErrorSnackbar(
      intl.formatMessage({ defaultMessage: "There is no text to send." }),
    );
    return;
  }

  await invoke<void>("remote_sender_deliver_final_text", {
    args: {
      targetDeviceId: target.id,
      text: trimmed,
      mode,
    },
  });

  showSnackbar(
    intl.formatMessage(
      { defaultMessage: "Sent to {name}." },
      { name: target.name },
    ),
    { mode: "success" },
  );
};
