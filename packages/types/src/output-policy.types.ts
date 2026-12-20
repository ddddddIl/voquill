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

export const DEFAULT_INSERTION_METHOD: InsertionMethod = "safe_paste";

export const DEFAULT_TYPING_NEWLINE_MODE: TypingNewlineMode = "enter";

export const DEFAULT_CLIPBOARD_EXCLUDE_HISTORY = true;

export const HYBRID_PASTE_LENGTH_THRESHOLD = 100;

export function isInsertionMethod(value: unknown): value is InsertionMethod {
  return (
    typeof value === "string" &&
    (INSERTION_METHODS as readonly string[]).includes(value)
  );
}

export function isTypingNewlineMode(
  value: unknown,
): value is TypingNewlineMode {
  return (
    typeof value === "string" &&
    (TYPING_NEWLINE_MODES as readonly string[]).includes(value)
  );
}
