import { describe, expect, it } from "vitest";
import {
  createMessageId,
  formatjsOverrideIdFn,
} from "../../scripts/formatjs-id.mjs";

const DANGER_LOCAL_DATA =
  "Be careful with these actions. They can have significant consequences for your local data.";
const DANGER_ACCOUNT =
  "Be careful with these actions. They can have significant consequences for your account.";
const DICTATION_WORDS =
  "This meeting is kept on this device and its recording is safe. It's transcribed with your Voquill dictation words, and there aren't enough left. Switch post-processing to Voquill cloud to use your meeting allowance instead, upgrade, or retry when your words reset.";
const DICTATION_WORDS_PURE =
  "This meeting is kept on this device and its recording is safe. There aren't enough dictation words left to transcribe it. Retry when your words reset.";
const WRITING_STYLES_BOTH_HOTKEYS =
  "Choose different writing styles to change how you sound. While dictating, press {backwardHotkey} or {forwardHotkey} to cycle between them.";
const WRITING_STYLES_ONE_HOTKEY =
  "Choose different writing styles to change how you sound. While dictating, press {hotkey} to cycle between them.";

describe("createMessageId", () => {
  it("keeps untruncated message ids unchanged", () => {
    expect(createMessageId("Paste your API key")).toBe("paste_your_api_key");
    expect(createMessageId("History retention limit")).toBe(
      "history_retention_limit",
    );
  });

  it("adds a deterministic hash only when truncating", () => {
    const first = createMessageId(DANGER_LOCAL_DATA);

    expect(first).toMatch(
      /^be_careful_with_these_actions_they_can_have_significant_cons_[0-9a-f]{8}$/,
    );
    expect(createMessageId(DANGER_LOCAL_DATA)).toBe(first);
  });

  it("gives colliding truncated messages distinct ids", () => {
    expect(createMessageId(DANGER_LOCAL_DATA)).not.toBe(
      createMessageId(DANGER_ACCOUNT),
    );
    expect(createMessageId(DICTATION_WORDS)).not.toBe(
      createMessageId(DICTATION_WORDS_PURE),
    );
    expect(createMessageId(WRITING_STYLES_BOTH_HOTKEYS)).not.toBe(
      createMessageId(WRITING_STYLES_ONE_HOTKEY),
    );
  });

  it("keeps explicit ids", () => {
    expect(formatjsOverrideIdFn("existing_id", DANGER_LOCAL_DATA)).toBe(
      "existing_id",
    );
    expect(formatjsOverrideIdFn(undefined, "Paste your API key")).toBe(
      "paste_your_api_key",
    );
  });
});
