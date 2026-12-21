import { isTypingNewlineMode, type TypingNewlineMode } from "@voquill/types";

export const normalizeTypingNewlineMode = (
  value: string | null | undefined,
): TypingNewlineMode | null => (isTypingNewlineMode(value) ? value : null);
