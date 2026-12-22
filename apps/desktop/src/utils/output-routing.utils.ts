import { invoke } from "@tauri-apps/api/core";
import {
  DEFAULT_CLIPBOARD_EXCLUDE_HISTORY,
  DEFAULT_INSERTION_METHOD,
  DEFAULT_TYPING_NEWLINE_MODE,
  HYBRID_PASTE_LENGTH_THRESHOLD,
  normalizeInsertionMethod,
  type AppTarget,
  type InsertionMethod,
  type RouteTranscriptOutputArgs,
  type RouteTranscriptOutputResult,
  type TypingNewlineMode,
} from "@voquill/types";
import { showAccessibilityFallbackSnackbar } from "../actions/app.actions";
import { getAppState } from "../store";
import {
  getInputCapabilities,
  resolveInsertionMethod,
} from "./input-capabilities.utils";
import { getLogger } from "./log.utils";
import { normalizeTypingNewlineMode } from "./output-policy.utils";
import { getIsPureMode } from "./pure-mode.utils";
import { sanitizeIndentation } from "./string.utils";
import { getMyUserPreferences } from "./user.utils";

export const normalizeNewlines = (text: string): string =>
  text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

export const resolveClipboardExcludeHistory = (
  state: ReturnType<typeof getAppState>,
  currentApp: AppTarget | null = null,
): boolean => {
  const prefs = getMyUserPreferences(state);
  return (
    currentApp?.clipboardExcludeHistory ??
    prefs?.clipboardExcludeHistory ??
    DEFAULT_CLIPBOARD_EXCLUDE_HISTORY
  );
};

const runOutputCommand = async (
  command: string,
  args: Record<string, unknown>,
): Promise<void> => {
  try {
    await invoke(command, args);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`${command} failed: ${detail}`, { cause: error });
  }
};

const safePasteText = (
  text: string,
  keybind: string | null,
  excludeFromHistory: boolean,
): Promise<void> =>
  runOutputCommand("safe_paste_text", { text, keybind, excludeFromHistory });

const pasteAndKeepText = (
  text: string,
  keybind: string | null,
  excludeFromHistory: boolean,
): Promise<void> =>
  runOutputCommand("paste_and_keep_text", {
    text,
    keybind,
    excludeFromHistory,
  });

const insertViaAccessibility = (text: string): Promise<void> =>
  runOutputCommand("insert_via_accessibility", { text });

const simulateType = (
  text: string,
  delayMs: number,
  newlineMode: TypingNewlineMode,
): Promise<void> =>
  runOutputCommand("simulate_type", { text, delayMs, newlineMode });

const simulateTypeWithCancel = async (
  text: string,
  delayMs: number,
  newlineMode: TypingNewlineMode,
): Promise<void> => {
  const handleCancel = () => {
    void invoke("cancel_typing");
  };

  window.addEventListener("blur", handleCancel, { once: true });
  const keydownHandler = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      handleCancel();
    }
  };
  window.addEventListener("keydown", keydownHandler);

  try {
    await simulateType(text, delayMs, newlineMode);
  } finally {
    window.removeEventListener("blur", handleCancel);
    window.removeEventListener("keydown", keydownHandler);
  }
};

const copyToClipboard = (
  text: string,
  excludeFromHistory: boolean,
): Promise<void> =>
  runOutputCommand("copy_to_clipboard", { text, excludeFromHistory });

type LocalInsertionOptions = {
  insertionMethod: InsertionMethod;
  keybind: string | null;
  excludeFromHistory: boolean;
  typingSpeedMs: number;
  typingNewlineMode: TypingNewlineMode;
};

const insertLocalTranscriptOutput = async (
  text: string,
  options: LocalInsertionOptions,
): Promise<void> => {
  const sanitized = sanitizeIndentation(normalizeNewlines(text));

  switch (options.insertionMethod) {
    case "safe_paste":
      await safePasteText(
        sanitized,
        options.keybind,
        options.excludeFromHistory,
      );
      return;
    case "paste_keep":
      await pasteAndKeepText(
        sanitized,
        options.keybind,
        options.excludeFromHistory,
      );
      return;
    case "accessibility":
      await insertViaAccessibility(sanitized);
      return;
    case "type":
      await simulateTypeWithCancel(
        sanitized,
        options.typingSpeedMs,
        options.typingNewlineMode,
      );
      return;
    case "hybrid": {
      const shouldPaste =
        sanitized.includes("\n") ||
        sanitized.length > HYBRID_PASTE_LENGTH_THRESHOLD;
      if (shouldPaste) {
        await safePasteText(
          sanitized,
          options.keybind,
          options.excludeFromHistory,
        );
      } else {
        await simulateTypeWithCancel(
          sanitized,
          options.typingSpeedMs,
          options.typingNewlineMode,
        );
      }
      return;
    }
    case "copy_only":
      if (!sanitized.trim()) {
        return;
      }
      await copyToClipboard(sanitized, options.excludeFromHistory);
      return;
    default: {
      const unsupported: never = options.insertionMethod;
      throw new Error(`Unsupported insertion method: ${String(unsupported)}`);
    }
  }
};

export const routeTranscriptOutput = async (
  args: RouteTranscriptOutputArgs,
): Promise<RouteTranscriptOutputResult> => {
  const state = getAppState();
  const prefs = getMyUserPreferences(state);
  const currentApp = args.currentAppId
    ? (state.appTargetById[args.currentAppId] ?? null)
    : null;

  if (
    !getIsPureMode(state) &&
    prefs?.remoteOutputEnabled &&
    prefs.remoteTargetDeviceId
  ) {
    if (!args.text.trim()) {
      return {
        delivered: false,
        remote: true,
      };
    }

    await invoke<void>("remote_sender_deliver_final_text", {
      args: {
        targetDeviceId: prefs.remoteTargetDeviceId,
        text: args.text,
        mode: args.mode,
      },
    });

    return {
      delivered: true,
      remote: true,
    };
  }

  const currentAppInsertionMethod = normalizeInsertionMethod(
    currentApp?.insertionMethod,
  );
  const prefsInsertionMethod = normalizeInsertionMethod(prefs?.insertionMethod);
  let insertionMethod: InsertionMethod =
    currentAppInsertionMethod ??
    prefsInsertionMethod ??
    DEFAULT_INSERTION_METHOD;

  if (insertionMethod === "accessibility") {
    const capabilities = await getInputCapabilities().catch((error) => {
      getLogger().warning(`Failed to load input capabilities: ${error}`);
      return null;
    });
    if (capabilities) {
      const resolved = resolveInsertionMethod(insertionMethod, capabilities);
      if (resolved.fellBack) {
        insertionMethod = resolved.method ?? DEFAULT_INSERTION_METHOD;
        showAccessibilityFallbackSnackbar();
      }
    }
  }

  const resolveTypingNewlineMode = (
    method: InsertionMethod | null,
    mode: TypingNewlineMode | null | undefined,
  ): TypingNewlineMode | null => {
    const normalized = normalizeTypingNewlineMode(mode);
    if (normalized) {
      return normalized;
    }
    return method === "type" ? DEFAULT_TYPING_NEWLINE_MODE : null;
  };
  const typingNewlineMode: TypingNewlineMode =
    resolveTypingNewlineMode(
      currentAppInsertionMethod,
      currentApp?.typingNewlineMode,
    ) ??
    resolveTypingNewlineMode(
      prefsInsertionMethod,
      prefs?.typingNewlineMode,
    ) ??
    DEFAULT_TYPING_NEWLINE_MODE;

  const excludeFromHistory = resolveClipboardExcludeHistory(
    state,
    currentApp,
  );

  const typingSpeedMs = currentApp?.typingSpeedMs ?? prefs?.typingSpeedMs ?? 5;

  const pasteKeybind =
    state.supportsPasteKeybinds === "global"
      ? (prefs?.pasteKeybind ?? null)
      : (currentApp?.pasteKeybind ?? prefs?.pasteKeybind ?? null);

  await insertLocalTranscriptOutput(args.text, {
    insertionMethod,
    keybind: pasteKeybind,
    excludeFromHistory,
    typingSpeedMs,
    typingNewlineMode,
  });

  return {
    delivered: true,
    remote: false,
  };
};

export const insertLocalTranscriptOutputViaPaste = async (
  text: string,
  keybind: string | null,
  excludeFromHistory: boolean = DEFAULT_CLIPBOARD_EXCLUDE_HISTORY,
): Promise<void> => {
  const sanitized = sanitizeIndentation(normalizeNewlines(text));
  await safePasteText(sanitized, keybind, excludeFromHistory);
};

export const insertLocalTranscriptOutputViaTyping = async (
  text: string,
  delayMs: number,
  newlineMode: TypingNewlineMode = DEFAULT_TYPING_NEWLINE_MODE,
): Promise<void> => {
  const sanitized = sanitizeIndentation(normalizeNewlines(text));
  await simulateTypeWithCancel(sanitized, delayMs, newlineMode);
};
