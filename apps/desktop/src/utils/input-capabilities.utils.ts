import { invoke } from "@tauri-apps/api/core";
import { DEFAULT_INSERTION_METHOD, type InsertionMethod } from "@voquill/types";
import { getIntl } from "../i18n";

export type InputCapabilities = {
  supportsAccessibilityInsert: boolean;
  supportsSafePaste: boolean;
  platform: string;
};

export const getInputCapabilities = (): Promise<InputCapabilities> =>
  invoke<InputCapabilities>("get_input_capabilities");

export const isInsertionMethodSupported = (
  method: InsertionMethod,
  capabilities: InputCapabilities,
): boolean =>
  method !== "accessibility" || capabilities.supportsAccessibilityInsert;

export const resolveInsertionMethod = (
  method: InsertionMethod | null | undefined,
  capabilities: InputCapabilities,
): { method: InsertionMethod | null; fellBack: boolean } => {
  if (!method || isInsertionMethodSupported(method, capabilities)) {
    return { method: method ?? null, fellBack: false };
  }

  return { method: DEFAULT_INSERTION_METHOD, fellBack: true };
};

export const assertInsertionMethodSupported = async (
  method: InsertionMethod | null | undefined,
): Promise<void> => {
  if (method !== "accessibility") {
    return;
  }

  const capabilities = await getInputCapabilities();
  if (!isInsertionMethodSupported(method, capabilities)) {
    throw new Error(
      getIntl().formatMessage({
        defaultMessage:
          "Writing directly into fields is only available on macOS.",
      }),
    );
  }
};
