import { AppTarget, InsertionMethod, TypingNewlineMode } from "@voquill/types";
import { invoke } from "@tauri-apps/api/core";
import { BaseRepo } from "./base.repo";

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
    return invoke<AppTarget[]>("app_target_list");
  }

  async upsertAppTarget(params: AppTargetUpsertParams): Promise<AppTarget> {
    return invoke<AppTarget>("app_target_upsert", {
      args: {
        id: params.id,
        name: params.name,
        toneId: params.toneId,
        iconPath: params.iconPath,
        pasteKeybind: params.pasteKeybind,
        insertionMethod: params.insertionMethod,
        typingNewlineMode: params.typingNewlineMode,
        clipboardExcludeHistory: params.clipboardExcludeHistory,
        typingSpeedMs: params.typingSpeedMs,
      },
    });
  }
}
