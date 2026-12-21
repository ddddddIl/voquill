import mixpanel from "mixpanel-browser";
import { useAppStore } from "../store";
import { getIsPureModeActive } from "./pure-mode.utils";

export const CURRENT_COHORT = "2025-02-a";

type BatchControllableMixpanel = typeof mixpanel & {
  stop_batch_senders?: () => void;
};

let initialized = false;
let suspended = false;

const syncMixpanel = () => {
  if (!initialized) {
    return;
  }

  if (getIsPureModeActive()) {
    if (!suspended) {
      suspended = true;
      (mixpanel as BatchControllableMixpanel).stop_batch_senders?.();
      mixpanel.opt_out_tracking({ delete_user: false });
    }
    return;
  }

  if (suspended) {
    suspended = false;
    mixpanel.opt_in_tracking();
  }
};

const initMixpanel = (): boolean => {
  if (initialized) {
    return true;
  }

  const mixpanelToken = import.meta.env.VITE_MIXPANEL_TOKEN;
  if (!mixpanelToken) {
    return false;
  }

  mixpanel.init(mixpanelToken, {
    debug: import.meta.env.DEV,
    track_pageview: false,
    persistence: "localStorage",
  });
  initialized = true;
  useAppStore.subscribe(syncMixpanel);

  if (mixpanel.has_opted_out_tracking()) {
    mixpanel.opt_in_tracking();
  }

  return true;
};

export function getMixpanel() {
  if (getIsPureModeActive()) {
    syncMixpanel();
    return null;
  }

  if (!initMixpanel()) {
    return null;
  }

  syncMixpanel();
  return mixpanel;
}

export function trackPageView(pageName: string) {
  getMixpanel()?.track("Page View", { page: pageName });
}

export function trackOnboardingStep(step: string) {
  getMixpanel()?.track("Onboarding Step", { step });
}

export function trackDictationStart() {
  getMixpanel()?.track("Activate Dictation Mode");
}

export function trackAgentStart() {
  getMixpanel()?.track("Activate Agent Mode");
}

export function trackPaymentComplete() {
  getMixpanel()?.track("Payment Complete");
}

export function trackButtonClick(
  name: string,
  props?: Record<string, unknown>,
) {
  getMixpanel()?.track("Button Click", { name, ...props });
}

export function trackAppUsed(appName: string) {
  getMixpanel()?.track("App Used", { appName });
}
