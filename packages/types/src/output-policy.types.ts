export const INSERTION_METHODS = [
  "safe_paste",
  "paste_keep",
  "accessibility",
  "type",
  "hybrid",
  "copy_only",
] as const;

export type InsertionMethod = (typeof INSERTION_METHODS)[number];

export const TYPING_NEWLINE_MODES = [
  "enter",
  "shift_enter",
  "ctrl_enter",
  "alt_enter",
  "space",
] as const;

export type TypingNewlineMode = (typeof TYPING_NEWLINE_MODES)[number];

export const DEFAULT_INSERTION_METHOD = "safe_paste" satisfies InsertionMethod;

export const DEFAULT_TYPING_NEWLINE_MODE =
  "enter" satisfies TypingNewlineMode;

export const DEFAULT_CLIPBOARD_EXCLUDE_HISTORY = true;

export const HYBRID_PASTE_LENGTH_THRESHOLD = 100;

function isOneOf<T extends string>(
  values: readonly T[],
  value: unknown,
): value is T {
  return typeof value === "string" && values.includes(value as T);
}

export function isInsertionMethod(value: unknown): value is InsertionMethod {
  return isOneOf(INSERTION_METHODS, value);
}

export function normalizeInsertionMethod(
  value: string | null | undefined,
): InsertionMethod | null {
  if (value === "paste") {
    return DEFAULT_INSERTION_METHOD;
  }
  return isInsertionMethod(value) ? value : null;
}

export function isTypingNewlineMode(
  value: unknown,
): value is TypingNewlineMode {
  return isOneOf(TYPING_NEWLINE_MODES, value);
}
