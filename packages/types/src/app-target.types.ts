import type { Nullable } from "./common.types";
import type { InsertionMethod, TypingNewlineMode } from "./output-policy.types";

export type AppTarget = {
  id: string;
  name: string;
  createdAt: string;
  toneId: Nullable<string>;
  iconPath: Nullable<string>;
  pasteKeybind: Nullable<string>;
  insertionMethod: Nullable<InsertionMethod>;
  typingNewlineMode: Nullable<TypingNewlineMode>;
  clipboardExcludeHistory: Nullable<boolean>;
  typingSpeedMs: Nullable<number>;
};
