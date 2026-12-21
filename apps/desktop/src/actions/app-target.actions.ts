import { invoke } from "@tauri-apps/api/core";
import {
  AppTarget,
  InsertionMethod,
  Nullable,
  TypingNewlineMode,
} from "@voquill/types";
import { getRec } from "@voquill/utilities";
import { getIntl } from "../i18n/intl";
import { getAppTargetRepo, getStorageRepo } from "../repos";
import { AppTargetUpsertParams } from "../repos/app-target.repo";
import { getAppState, produceAppState } from "../store";
import { registerAppTargets } from "../utils/app.utils";
import { normalizeAppTargetId } from "../utils/apptarget.utils";
import { getEffectiveStylingMode } from "../utils/feature.utils";
import {
  getInputCapabilities,
  resolveInsertionMethod,
} from "../utils/input-capabilities.utils";
import { getLogger } from "../utils/log.utils";
import { buildAppIconPath, decodeBase64Icon } from "../utils/storage.utils";
import {
  getActiveManualToneIds,
  getManuallySelectedToneId,
} from "../utils/tone.utils";
import { getMyUserPreferences } from "../utils/user.utils";
import {
  showAccessibilityFallbackSnackbar,
  showErrorSnackbar,
} from "./app.actions";
import { setSelectedToneId } from "./user.actions";

export const loadAppTargets = async (): Promise<void> => {
  const [targets, capabilities] = await Promise.all([
    getAppTargetRepo().listAppTargets(),
    getInputCapabilities().catch((error) => {
      getLogger().warning(`Failed to load input capabilities: ${error}`);
      return null;
    }),
  ]);

  const fallbackTargets: AppTarget[] = [];
  const resolvedTargets = capabilities
    ? targets.map((target) => {
        const resolved = resolveInsertionMethod(
          target.insertionMethod,
          capabilities,
        );
        if (!resolved.fellBack) {
          return target;
        }
        const nextTarget = { ...target, insertionMethod: resolved.method };
        fallbackTargets.push(nextTarget);
        return nextTarget;
      })
    : targets;

  produceAppState((draft) => {
    registerAppTargets(draft, resolvedTargets);
  });

  if (fallbackTargets.length > 0) {
    showAccessibilityFallbackSnackbar();
  }
};

export const upsertAppTarget = async (
  params: AppTargetUpsertParams,
): Promise<AppTarget> => {
  const target = await getAppTargetRepo().upsertAppTarget(params);

  produceAppState((draft) => {
    registerAppTargets(draft, [target]);
  });

  return target;
};

let appTargetMutationQueue: Promise<void> = Promise.resolve();

const buildAppTargetParams = (
  existing: AppTarget,
  overrides: Partial<AppTargetUpsertParams>,
): AppTargetUpsertParams => ({
  id: existing.id,
  name: existing.name,
  toneId: existing.toneId ?? null,
  iconPath: existing.iconPath ?? null,
  pasteKeybind: existing.pasteKeybind ?? null,
  insertionMethod: existing.insertionMethod ?? null,
  typingNewlineMode: existing.typingNewlineMode ?? null,
  clipboardExcludeHistory: existing.clipboardExcludeHistory ?? null,
  typingSpeedMs: existing.typingSpeedMs ?? null,
  ...overrides,
});

const updateAppTarget = (
  id: string,
  errorMessage: string,
  overrides: Partial<AppTargetUpsertParams>,
): Promise<void> => {
  const run = async (): Promise<void> => {
    const existing = getAppState().appTargetById[id];
    if (!existing) {
      showErrorSnackbar(
        getIntl().formatMessage({
          defaultMessage: "This app hasn't been added yet.",
        }),
      );
      return;
    }

    try {
      await upsertAppTarget(buildAppTargetParams(existing, overrides));
    } catch (error) {
      console.error(errorMessage, error);
      showErrorSnackbar(error instanceof Error ? error.message : errorMessage);
    }
  };

  const result = appTargetMutationQueue.then(run);
  appTargetMutationQueue = result.catch(() => {});
  return result;
};

export const setAppTargetTone = (
  id: string,
  toneId: string | null,
): Promise<void> =>
  updateAppTarget(
    id,
    getIntl().formatMessage({
      defaultMessage: "Failed to update app target tone.",
    }),
    { toneId },
  );

export const setAppTargetPasteKeybind = (
  id: string,
  pasteKeybind: string | null,
): Promise<void> =>
  updateAppTarget(
    id,
    getIntl().formatMessage({
      defaultMessage: "Failed to update app target paste keybind.",
    }),
    {
      pasteKeybind,
    },
  );

export const setAppTargetInsertionMethod = (
  id: string,
  insertionMethod: InsertionMethod | null,
): Promise<void> =>
  updateAppTarget(
    id,
    getIntl().formatMessage({
      defaultMessage: "Failed to update app target insertion method.",
    }),
    {
      insertionMethod,
    },
  );

export const setAppTargetTypingNewlineMode = (
  id: string,
  typingNewlineMode: TypingNewlineMode | null,
): Promise<void> =>
  updateAppTarget(
    id,
    getIntl().formatMessage({
      defaultMessage: "Failed to update app target typing newline mode.",
    }),
    {
      typingNewlineMode,
    },
  );

export const setAppTargetClipboardExcludeHistory = (
  id: string,
  clipboardExcludeHistory: boolean | null,
): Promise<void> =>
  updateAppTarget(
    id,
    getIntl().formatMessage({
      defaultMessage: "Failed to update app target clipboard history setting.",
    }),
    {
      clipboardExcludeHistory,
    },
  );

export const setAppTargetTypingSpeed = (
  id: string,
  typingSpeedMs: number | null,
): Promise<void> =>
  updateAppTarget(
    id,
    getIntl().formatMessage({
      defaultMessage: "Failed to update app target typing speed.",
    }),
    {
      typingSpeedMs,
    },
  );

type CurrentAppInfoResponse = {
  appName: string;
  iconBase64: string;
};

export const tryRegisterCurrentAppTarget = async (): Promise<
  Nullable<AppTarget>
> => {
  const appInfo = await getLogger().stopwatch("get_current_app_info", () =>
    invoke<CurrentAppInfoResponse>("get_current_app_info"),
  );

  const appName = appInfo.appName?.trim() ?? "";
  const appTargetId = normalizeAppTargetId(appName);
  const existingApp = getRec(getAppState().appTargetById, appTargetId);

  const shouldRegisterAppTarget = !existingApp || !existingApp.iconPath;
  if (shouldRegisterAppTarget) {
    let iconPath: string | undefined;
    if (appInfo.iconBase64) {
      const targetPath = buildAppIconPath(getAppState(), appTargetId);
      try {
        await getLogger().stopwatch("upload_app_icon", async () => {
          await getStorageRepo().uploadData({
            path: targetPath,
            data: decodeBase64Icon(appInfo.iconBase64),
          });
        });
        iconPath = targetPath;
      } catch (uploadError) {
        console.error("Failed to upload app icon", uploadError);
      }
    }

    try {
      const defaultPasteKeybind =
        getMyUserPreferences(getAppState())?.pasteKeybind ?? null;
      await getLogger().stopwatch("upsert_app_target", async () => {
        await upsertAppTarget({
          id: appTargetId,
          name: appName,
          toneId: existingApp?.toneId ?? null,
          iconPath: iconPath ?? existingApp?.iconPath ?? null,
          pasteKeybind: existingApp?.pasteKeybind ?? defaultPasteKeybind,
          insertionMethod: existingApp?.insertionMethod ?? null,
          typingNewlineMode: existingApp?.typingNewlineMode ?? null,
          clipboardExcludeHistory: existingApp?.clipboardExcludeHistory ?? null,
          typingSpeedMs: existingApp?.typingSpeedMs ?? null,
        });
      });
    } catch (error) {
      console.error("Failed to upsert app target", error);
    }
  }

  return getRec(getAppState().appTargetById, appTargetId) ?? null;
};

export const loadManualStyleForCurrentApp = async (): Promise<void> => {
  if (getEffectiveStylingMode(getAppState()) !== "manual") return;

  try {
    const appInfo = await invoke<{ appName: string }>("get_current_app_info");
    const appTargetId = normalizeAppTargetId(appInfo.appName?.trim() ?? "");
    const appTarget = getAppState().appTargetById[appTargetId];
    if (appTarget?.toneId) {
      const activeIds = getActiveManualToneIds(getAppState());
      if (activeIds.includes(appTarget.toneId)) {
        await setSelectedToneId(appTarget.toneId);
      }
    }
  } catch (error) {
    getLogger().verbose(`Failed to load app style: ${error}`);
  }
};

export const saveManualStyleForApp = (appTarget: AppTarget): void => {
  if (getEffectiveStylingMode(getAppState()) !== "manual") return;

  const manualToneId = getManuallySelectedToneId(getAppState());
  if (manualToneId !== (appTarget.toneId ?? null)) {
    setAppTargetTone(appTarget.id, manualToneId).catch((error) =>
      getLogger().verbose(`Failed to save app style: ${error}`),
    );
  }
};
