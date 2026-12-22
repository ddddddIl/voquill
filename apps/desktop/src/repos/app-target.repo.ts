import {
  AppTarget,
  DEFAULT_TYPING_NEWLINE_MODE,
  InsertionMethod,
  normalizeInsertionMethod,
  TypingNewlineMode,
} from "@voquill/types";
import { invoke } from "@tauri-apps/api/core";
import { assertInsertionMethodSupported } from "../utils/input-capabilities.utils";
import { normalizeTypingNewlineMode } from "../utils/output-policy.utils";
import { BaseRepo } from "./base.repo";

export const normalizeAppTarget = (target: AppTarget): AppTarget => {
  const insertionMethod = normalizeInsertionMethod(target.insertionMethod);
  const typingNewlineMode = normalizeTypingNewlineMode(
    target.typingNewlineMode,
  );
  return {
    ...target,
    insertionMethod,
    typingNewlineMode:
      insertionMethod === "type" && typingNewlineMode == null
        ? DEFAULT_TYPING_NEWLINE_MODE
        : typingNewlineMode,
  };
};

export type AppTargetUpsertParams = {
  id: string;
  name: string;
  toneId: string | null;
  iconPath: string | null;
  pasteKeybind: string | null;
  insertionMethod: InsertionMethod | null;
  typingNewlineMode: TypingNewlineMode | null;
  clipboardExcludeHistory: boolean | null;
  typingSpeedMs: number | null;
};

export abstract class BaseAppTargetRepo extends BaseRepo {
  abstract listAppTargets(): Promise<AppTarget[]>;
  abstract upsertAppTarget(params: AppTargetUpsertParams): Promise<AppTarget>;
}

export class LocalAppTargetRepo extends BaseAppTargetRepo {
  async listAppTargets(): Promise<AppTarget[]> {
    const targets = await invoke<AppTarget[]>("app_target_list");
    return targets.map(normalizeAppTarget);
  }

  async upsertAppTarget(params: AppTargetUpsertParams): Promise<AppTarget> {
    const insertionMethod = normalizeInsertionMethod(params.insertionMethod);
    await assertInsertionMethodSupported(insertionMethod);
    const target = await invoke<AppTarget>("app_target_upsert", {
      args: {
        id: params.id,
        name: params.name,
        toneId: params.toneId,
        iconPath: params.iconPath,
        pasteKeybind: params.pasteKeybind,
        insertionMethod,
        typingNewlineMode: normalizeTypingNewlineMode(params.typingNewlineMode),
        clipboardExcludeHistory: params.clipboardExcludeHistory,
        typingSpeedMs: params.typingSpeedMs,
      },
    });
    return normalizeAppTarget(target);
  }
}
