import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Select,
  SelectChangeEvent,
  Slider,
  Stack,
  Switch,
  Typography,
} from "@mui/material";
import {
  AppTarget,
  DEFAULT_CLIPBOARD_EXCLUDE_HISTORY,
  DEFAULT_INSERTION_METHOD,
  DEFAULT_TYPING_NEWLINE_MODE,
  INSERTION_METHODS,
  TYPING_NEWLINE_MODES,
  isInsertionMethod,
  isTypingNewlineMode,
  type InsertionMethod,
  type TypingNewlineMode,
} from "@voquill/types";
import type { ChangeEvent, SyntheticEvent } from "react";
import { useEffect, useMemo, useState } from "react";
import {
  defineMessages,
  useIntl,
  type IntlShape,
  type MessageDescriptor,
} from "react-intl";
import {
  setAppTargetClipboardExcludeHistory,
  setAppTargetInsertionMethod,
  setAppTargetPasteKeybind,
  setAppTargetTypingNewlineMode,
  setAppTargetTypingSpeed,
} from "../../actions/app-target.actions";
import { updateUserPreferences } from "../../actions/user.actions";
import { produceAppState, useAppStore } from "../../store";
import { getMyUserPreferences } from "../../utils/user.utils";
import { StorageImage } from "../common/StorageImage";

const messages = defineMessages({
  title: { defaultMessage: "Text Insertion Options" },
  description: {
    defaultMessage:
      "Choose how Voquill inserts text, how line breaks are handled, and what happens to your clipboard.",
  },
  defaultInsertionMethod: { defaultMessage: "Default insertion method" },
  defaultInsertionMethodHint: {
    defaultMessage: "How text is inserted into applications",
  },
  defaultLineBreakMethod: { defaultMessage: "Default line break method" },
  defaultLineBreakMethodHint: {
    defaultMessage: "How line breaks are entered when simulated typing is used",
  },
  defaultTypingSpeed: { defaultMessage: "Default simulated typing speed" },
  defaultPasteShortcut: { defaultMessage: "Default paste shortcut" },
  defaultPasteShortcutHint: {
    defaultMessage:
      "Used for unregistered apps and as the default for new apps",
  },
  clipboardHistoryProtection: {
    defaultMessage: "Clipboard history protection",
  },
  clipboardHistoryProtectionHint: {
    defaultMessage: "Keep inserted text out of your clipboard history",
  },
  app: { defaultMessage: "App" },
  insertionMethod: { defaultMessage: "Insertion method" },
  pasteShortcut: { defaultMessage: "Paste shortcut" },
  lineBreakMethod: { defaultMessage: "Line break method" },
  typingSpeed: { defaultMessage: "Simulated typing speed" },
  typingSpeedValueText: { defaultMessage: "{value} milliseconds" },
  speed: { defaultMessage: "Speed" },
  noAppsRegistered: {
    defaultMessage:
      "No apps registered yet. Start dictating in an app and it will appear here.",
  },
  appIcon: { defaultMessage: "App icon" },
  close: { defaultMessage: "Close" },
  defaultPasteKeybind: { defaultMessage: "Default (Ctrl+V)" },
  terminalPasteKeybind: { defaultMessage: "Terminal (Ctrl+Shift+V)" },
  shiftInsertPasteKeybind: { defaultMessage: "Shift+Insert" },
  useDefaultMethod: { defaultMessage: "Use default ({method})" },
  useDefaultPasteKeybind: { defaultMessage: "Use default ({keybind})" },
  useDefaultLineBreak: { defaultMessage: "Use default ({mode})" },
  useDefaultTypingSpeed: { defaultMessage: "Use default ({speed}ms)" },
  useDefaultClipboardProtection: {
    defaultMessage: "Use default ({state})",
  },
  protectionOn: { defaultMessage: "On" },
  protectionOff: { defaultMessage: "Off" },
  safePasteLabel: { defaultMessage: "Safe paste (recommended)" },
  safePasteDescription: {
    defaultMessage:
      "Doesn't replace your clipboard or add to clipboard history. Line breaks in chat apps won't send messages early.",
  },
  pasteKeepLabel: { defaultMessage: "Paste and keep on clipboard" },
  pasteKeepDescription: {
    defaultMessage:
      "Puts the text on your clipboard before pasting, so you can paste it again manually if it doesn't land.",
  },
  accessibilityLabel: { defaultMessage: "Write directly into field" },
  accessibilityDescription: {
    defaultMessage:
      "Writes text straight into the field without the clipboard or keyboard. Works in some apps only, and you'll see a message if it isn't supported.",
  },
  accessibilityMacOnlyNote: {
    defaultMessage: "Only available on macOS.",
  },
  typeLabel: { defaultMessage: "Simulated typing" },
  typeDescription: {
    defaultMessage:
      "Types the text character by character, without touching your clipboard at all.",
  },
  hybridLabel: { defaultMessage: "Smart mix" },
  hybridDescription: {
    defaultMessage:
      "Short text is typed without touching the clipboard; longer text or text with line breaks uses safe paste automatically.",
  },
  copyOnlyLabel: { defaultMessage: "Copy to clipboard only" },
  copyOnlyDescription: {
    defaultMessage:
      "Copies the text without pasting it. Useful for protected windows where automatic input is not allowed.",
  },
  newlineEnterLabel: { defaultMessage: "Enter" },
  newlineEnterDescription: {
    defaultMessage:
      "Starts a new line with Enter. Best for editors, notepad, and terminals.",
  },
  newlineShiftEnterLabel: { defaultMessage: "Shift + Enter" },
  newlineShiftEnterDescription: {
    defaultMessage:
      "Starts a new line with Shift + Enter. Best for WeChat, QQ, and web chat boxes.",
  },
  newlineCtrlEnterLabel: { defaultMessage: "Ctrl + Enter" },
  newlineCtrlEnterDescription: {
    defaultMessage: "Starts a new line with Ctrl + Enter.",
  },
  newlineAltEnterLabel: { defaultMessage: "Alt + Enter" },
  newlineAltEnterDescription: {
    defaultMessage:
      "Starts a new line with Alt + Enter. Best for line breaks inside spreadsheet cells.",
  },
  newlineSpaceLabel: { defaultMessage: "Use a space" },
  newlineSpaceDescription: {
    defaultMessage:
      "Turns line breaks into spaces. Best for search boxes and single-line fields.",
  },
});

type OptionMeta = {
  label: MessageDescriptor;
  description: MessageDescriptor;
};

const INSERTION_METHOD_OPTIONS: Record<InsertionMethod, OptionMeta> = {
  safe_paste: {
    label: messages.safePasteLabel,
    description: messages.safePasteDescription,
  },
  paste_keep: {
    label: messages.pasteKeepLabel,
    description: messages.pasteKeepDescription,
  },
  accessibility: {
    label: messages.accessibilityLabel,
    description: messages.accessibilityDescription,
  },
  type: {
    label: messages.typeLabel,
    description: messages.typeDescription,
  },
  hybrid: {
    label: messages.hybridLabel,
    description: messages.hybridDescription,
  },
  copy_only: {
    label: messages.copyOnlyLabel,
    description: messages.copyOnlyDescription,
  },
};

const TYPING_NEWLINE_MODE_OPTIONS: Record<TypingNewlineMode, OptionMeta> = {
  enter: {
    label: messages.newlineEnterLabel,
    description: messages.newlineEnterDescription,
  },
  shift_enter: {
    label: messages.newlineShiftEnterLabel,
    description: messages.newlineShiftEnterDescription,
  },
  ctrl_enter: {
    label: messages.newlineCtrlEnterLabel,
    description: messages.newlineCtrlEnterDescription,
  },
  alt_enter: {
    label: messages.newlineAltEnterLabel,
    description: messages.newlineAltEnterDescription,
  },
  space: {
    label: messages.newlineSpaceLabel,
    description: messages.newlineSpaceDescription,
  },
};

const SELECT_SX = { minWidth: 240, flexShrink: 0 };

const usesPasteKeybind = (method: InsertionMethod) =>
  method === "safe_paste" || method === "paste_keep" || method === "hybrid";

const usesSimulatedTyping = (method: InsertionMethod) =>
  method === "type" || method === "hybrid";

const getInsertionMethodLabel = (intl: IntlShape, method: InsertionMethod) =>
  intl.formatMessage(INSERTION_METHOD_OPTIONS[method].label);

const getTypingNewlineModeLabel = (intl: IntlShape, mode: TypingNewlineMode) =>
  intl.formatMessage(TYPING_NEWLINE_MODE_OPTIONS[mode].label);

const pasteKeybindLabel = (keybind: string) => {
  switch (keybind) {
    case "ctrl+shift+v":
      return "Ctrl+Shift+V";
    case "shift+insert":
      return "Shift+Insert";
    default:
      return "Ctrl+V";
  }
};

type MenuOptionContentProps = {
  label: string;
  description: string;
};

const MenuOptionContent = ({ label, description }: MenuOptionContentProps) => (
  <Stack spacing={0.25} sx={{ py: 0.25, maxWidth: 300 }}>
    <Typography variant="body2">{label}</Typography>
    <Typography
      variant="caption"
      color="text.secondary"
      sx={{ whiteSpace: "normal", lineHeight: 1.35 }}
    >
      {description}
    </Typography>
  </Stack>
);

type InsertionMethodSelectProps = {
  value: string;
  onChange: (event: SelectChangeEvent<string>) => void;
  defaultMethod?: InsertionMethod;
  ariaLabel: string;
  supportsAccessibilityInsert: boolean;
};

const InsertionMethodSelect = ({
  value,
  onChange,
  defaultMethod,
  ariaLabel,
  supportsAccessibilityInsert,
}: InsertionMethodSelectProps) => {
  const intl = useIntl();
  const defaultLabel = () =>
    intl.formatMessage(messages.useDefaultMethod, {
      method: getInsertionMethodLabel(
        intl,
        defaultMethod ?? DEFAULT_INSERTION_METHOD,
      ),
    });

  return (
    <Select
      value={value}
      onChange={onChange}
      size="small"
      variant="outlined"
      sx={SELECT_SX}
      inputProps={{ "aria-label": ariaLabel }}
      renderValue={(selected) => {
        if (selected === "default") {
          return defaultLabel();
        }
        return isInsertionMethod(selected)
          ? getInsertionMethodLabel(intl, selected)
          : String(selected);
      }}
    >
      {defaultMethod && <MenuItem value="default">{defaultLabel()}</MenuItem>}
      {INSERTION_METHODS.map((method) => {
        const option = INSERTION_METHOD_OPTIONS[method];
        const disabled =
          method === "accessibility" && !supportsAccessibilityInsert;
        const description = disabled
          ? `${intl.formatMessage(option.description)} ${intl.formatMessage(messages.accessibilityMacOnlyNote)}`
          : intl.formatMessage(option.description);
        return (
          <MenuItem
            key={method}
            value={method}
            disabled={disabled}
            sx={{ py: 0.75 }}
          >
            <MenuOptionContent
              label={intl.formatMessage(option.label)}
              description={description}
            />
          </MenuItem>
        );
      })}
    </Select>
  );
};

type TypingNewlineModeSelectProps = {
  value: string;
  onChange: (event: SelectChangeEvent<string>) => void;
  defaultMode?: TypingNewlineMode;
  ariaLabel: string;
};

const TypingNewlineModeSelect = ({
  value,
  onChange,
  defaultMode,
  ariaLabel,
}: TypingNewlineModeSelectProps) => {
  const intl = useIntl();
  const defaultLabel = () =>
    intl.formatMessage(messages.useDefaultLineBreak, {
      mode: getTypingNewlineModeLabel(
        intl,
        defaultMode ?? DEFAULT_TYPING_NEWLINE_MODE,
      ),
    });

  return (
    <Select
      value={value}
      onChange={onChange}
      size="small"
      variant="outlined"
      sx={SELECT_SX}
      inputProps={{ "aria-label": ariaLabel }}
      renderValue={(selected) => {
        if (selected === "default") {
          return defaultLabel();
        }
        return isTypingNewlineMode(selected)
          ? getTypingNewlineModeLabel(intl, selected)
          : String(selected);
      }}
    >
      {defaultMode && <MenuItem value="default">{defaultLabel()}</MenuItem>}
      {TYPING_NEWLINE_MODES.map((mode) => {
        const option = TYPING_NEWLINE_MODE_OPTIONS[mode];
        return (
          <MenuItem key={mode} value={mode} sx={{ py: 0.75 }}>
            <MenuOptionContent
              label={intl.formatMessage(option.label)}
              description={intl.formatMessage(option.description)}
            />
          </MenuItem>
        );
      })}
    </Select>
  );
};

export const AppKeybindingsDialog = () => {
  const intl = useIntl();
  const open = useAppStore((state) => state.settings.appKeybindingsDialogOpen);
  const appTargets = useAppStore((state) => state.appTargetById);
  const defaultPasteKeybind = useAppStore(
    (state) => getMyUserPreferences(state)?.pasteKeybind ?? "ctrl+v",
  );
  const defaultInsertionMethod = useAppStore(
    (state) =>
      getMyUserPreferences(state)?.insertionMethod ?? DEFAULT_INSERTION_METHOD,
  );
  const defaultTypingNewlineMode = useAppStore(
    (state) =>
      getMyUserPreferences(state)?.typingNewlineMode ??
      DEFAULT_TYPING_NEWLINE_MODE,
  );
  const defaultClipboardExcludeHistory = useAppStore(
    (state) =>
      getMyUserPreferences(state)?.clipboardExcludeHistory ??
      DEFAULT_CLIPBOARD_EXCLUDE_HISTORY,
  );
  const defaultTypingSpeedMs = useAppStore(
    (state) => getMyUserPreferences(state)?.typingSpeedMs ?? 5,
  );
  const supportsAccessibilityInsert = useAppStore(
    (state) => state.inputCapabilities?.supportsAccessibilityInsert ?? false,
  );
  const [typingSpeedPreview, setTypingSpeedPreview] = useState<number | null>(
    null,
  );

  useEffect(() => {
    setTypingSpeedPreview(null);
  }, [defaultTypingSpeedMs]);

  const sortedTargets = useMemo(
    () =>
      Object.values(appTargets).sort((a, b) =>
        (a.name ?? "").localeCompare(b.name ?? ""),
      ),
    [appTargets],
  );

  const handleClose = () => {
    produceAppState((draft) => {
      draft.settings.appKeybindingsDialogOpen = false;
    });
  };

  const handleDefaultChange = (event: SelectChangeEvent<string>) => {
    const value = event.target.value;
    updateUserPreferences((prefs) => {
      prefs.pasteKeybind = value === "ctrl+v" ? null : value;
    }).catch(() => {});
  };

  const handleDefaultInsertionMethodChange = (
    event: SelectChangeEvent<string>,
  ) => {
    const value = event.target.value;
    if (!isInsertionMethod(value)) {
      return;
    }
    if (value === "accessibility" && !supportsAccessibilityInsert) {
      return;
    }
    updateUserPreferences((prefs) => {
      prefs.insertionMethod = value === DEFAULT_INSERTION_METHOD ? null : value;
    }).catch(() => {});
  };

  const handleDefaultTypingNewlineModeChange = (
    event: SelectChangeEvent<string>,
  ) => {
    const value = event.target.value;
    if (!isTypingNewlineMode(value)) {
      return;
    }
    updateUserPreferences((prefs) => {
      prefs.typingNewlineMode =
        value === DEFAULT_TYPING_NEWLINE_MODE ? null : value;
    }).catch(() => {});
  };

  const handleDefaultClipboardExcludeHistoryChange = (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const checked = event.target.checked;
    updateUserPreferences((prefs) => {
      prefs.clipboardExcludeHistory = checked;
    }).catch(() => {});
  };

  const handleDefaultTypingSpeedPreviewChange = (
    _: Event | SyntheticEvent,
    value: number | number[],
  ) => {
    setTypingSpeedPreview(Array.isArray(value) ? value[0] : value);
  };

  const handleDefaultTypingSpeedCommit = (
    _: Event | SyntheticEvent,
    value: number | number[],
  ) => {
    const num = Array.isArray(value) ? value[0] : value;
    setTypingSpeedPreview(num);
    updateUserPreferences((prefs) => {
      prefs.typingSpeedMs = num;
    }).catch(() => {
      setTypingSpeedPreview(null);
    });
  };

  return (
    <Dialog open={open} onClose={handleClose} maxWidth="sm" fullWidth>
      <DialogTitle>{intl.formatMessage(messages.title)}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {intl.formatMessage(messages.description)}
        </Typography>
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          sx={{
            backgroundColor: "level1",
            mb: 2,
            borderRadius: 1,
            px: 1.5,
            py: 1,
          }}
        >
          <Stack sx={{ minWidth: 0, pr: 2 }}>
            <Typography variant="body2">
              {intl.formatMessage(messages.defaultInsertionMethod)}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {intl.formatMessage(messages.defaultInsertionMethodHint)}
            </Typography>
          </Stack>
          <InsertionMethodSelect
            value={defaultInsertionMethod}
            onChange={handleDefaultInsertionMethodChange}
            ariaLabel={intl.formatMessage(messages.defaultInsertionMethod)}
            supportsAccessibilityInsert={supportsAccessibilityInsert}
          />
        </Stack>
        {usesSimulatedTyping(defaultInsertionMethod) && (
          <>
            <Stack
              direction="row"
              alignItems="center"
              justifyContent="space-between"
              sx={{
                backgroundColor: "level1",
                mb: 2,
                borderRadius: 1,
                px: 1.5,
                py: 1,
              }}
            >
              <Stack sx={{ minWidth: 0, pr: 2 }}>
                <Typography variant="body2">
                  {intl.formatMessage(messages.defaultLineBreakMethod)}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {intl.formatMessage(messages.defaultLineBreakMethodHint)}
                </Typography>
              </Stack>
              <TypingNewlineModeSelect
                value={defaultTypingNewlineMode}
                onChange={handleDefaultTypingNewlineModeChange}
                ariaLabel={intl.formatMessage(messages.defaultLineBreakMethod)}
              />
            </Stack>
            <Stack
              sx={{
                backgroundColor: "level1",
                mb: 2,
                borderRadius: 1,
                px: 1.5,
                py: 1,
              }}
            >
              <Typography variant="body2" sx={{ mb: 1 }}>
                {intl.formatMessage(messages.defaultTypingSpeed)}
              </Typography>
              <Stack direction="row" spacing={2} alignItems="center">
                <Slider
                  value={typingSpeedPreview ?? defaultTypingSpeedMs}
                  onChange={handleDefaultTypingSpeedPreviewChange}
                  onChangeCommitted={handleDefaultTypingSpeedCommit}
                  min={1}
                  max={40}
                  step={1}
                  valueLabelDisplay="auto"
                  valueLabelFormat={(value) => `${value}ms`}
                  aria-label={intl.formatMessage(messages.defaultTypingSpeed)}
                  getAriaValueText={(value) =>
                    intl.formatMessage(messages.typingSpeedValueText, { value })
                  }
                  sx={{ flex: 1 }}
                />
              </Stack>
            </Stack>
          </>
        )}
        {usesPasteKeybind(defaultInsertionMethod) && (
          <Stack
            direction="row"
            alignItems="center"
            justifyContent="space-between"
            sx={{
              backgroundColor: "level1",
              mb: 2,
              borderRadius: 1,
              px: 1.5,
              py: 1,
            }}
          >
            <Stack sx={{ minWidth: 0, pr: 2 }}>
              <Typography variant="body2">
                {intl.formatMessage(messages.defaultPasteShortcut)}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {intl.formatMessage(messages.defaultPasteShortcutHint)}
              </Typography>
            </Stack>
            <Select
              value={defaultPasteKeybind}
              onChange={handleDefaultChange}
              size="small"
              variant="outlined"
              inputProps={{
                "aria-label": intl.formatMessage(messages.defaultPasteShortcut),
              }}
              sx={{ minWidth: 190, flexShrink: 0 }}
            >
              <MenuItem value="ctrl+v">
                {intl.formatMessage(messages.defaultPasteKeybind)}
              </MenuItem>
              <MenuItem value="ctrl+shift+v">
                {intl.formatMessage(messages.terminalPasteKeybind)}
              </MenuItem>
              <MenuItem value="shift+insert">
                {intl.formatMessage(messages.shiftInsertPasteKeybind)}
              </MenuItem>
            </Select>
          </Stack>
        )}
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          sx={{
            backgroundColor: "level1",
            mb: 2,
            borderRadius: 1,
            px: 1.5,
            py: 1,
          }}
        >
          <Stack sx={{ minWidth: 0, pr: 2 }}>
            <Typography variant="body2">
              {intl.formatMessage(messages.clipboardHistoryProtection)}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {intl.formatMessage(messages.clipboardHistoryProtectionHint)}
            </Typography>
          </Stack>
          <Switch
            checked={defaultClipboardExcludeHistory}
            onChange={handleDefaultClipboardExcludeHistoryChange}
            slotProps={{
              input: {
                role: "switch",
                "aria-label": intl.formatMessage(
                  messages.clipboardHistoryProtection,
                ),
              },
            }}
          />
        </Stack>
        {sortedTargets.length === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>
            {intl.formatMessage(messages.noAppsRegistered)}
          </Typography>
        ) : (
          <>
            <Stack
              direction="row"
              justifyContent="space-between"
              sx={{ px: 1, mb: 1 }}
            >
              <Typography variant="caption" color="text.secondary">
                {intl.formatMessage(messages.app)}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {intl.formatMessage(messages.insertionMethod)}
              </Typography>
            </Stack>
            {sortedTargets.map((target) => (
              <AppKeybindingRow
                key={target.id}
                target={target}
                defaultInsertionMethod={defaultInsertionMethod}
                defaultTypingNewlineMode={defaultTypingNewlineMode}
                defaultClipboardExcludeHistory={defaultClipboardExcludeHistory}
                defaultPasteKeybind={defaultPasteKeybind}
                defaultTypingSpeedMs={defaultTypingSpeedMs}
                supportsAccessibilityInsert={supportsAccessibilityInsert}
              />
            ))}
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose}>
          {intl.formatMessage(messages.close)}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

type AppKeybindingRowProps = {
  target: AppTarget;
  defaultInsertionMethod: InsertionMethod;
  defaultTypingNewlineMode: TypingNewlineMode;
  defaultClipboardExcludeHistory: boolean;
  defaultPasteKeybind: string;
  defaultTypingSpeedMs: number;
  supportsAccessibilityInsert: boolean;
};

const AppKeybindingRow = ({
  target,
  defaultInsertionMethod,
  defaultTypingNewlineMode,
  defaultClipboardExcludeHistory,
  defaultPasteKeybind,
  defaultTypingSpeedMs,
  supportsAccessibilityInsert,
}: AppKeybindingRowProps) => {
  const intl = useIntl();
  const [typingSpeedPreview, setTypingSpeedPreview] = useState<number | null>(
    null,
  );

  useEffect(() => {
    setTypingSpeedPreview(null);
  }, [target.typingSpeedMs, defaultTypingSpeedMs]);
  const defaultTypingSpeedLabel = intl.formatMessage(
    messages.useDefaultTypingSpeed,
    { speed: defaultTypingSpeedMs },
  );
  const pasteKeybindValue = target.pasteKeybind ?? "default";
  const insertionMethodValue = target.insertionMethod ?? "default";
  const typingNewlineModeValue = target.typingNewlineMode ?? "default";
  const clipboardExcludeHistoryValue =
    target.clipboardExcludeHistory == null
      ? "default"
      : target.clipboardExcludeHistory
        ? "on"
        : "off";
  const effectiveInsertionMethod =
    target.insertionMethod ?? defaultInsertionMethod;
  const typingSpeedValue = target.typingSpeedMs ?? defaultTypingSpeedMs;
  const useDefaultTypingSpeed = target.typingSpeedMs == null;

  const handlePasteKeybindChange = (event: SelectChangeEvent<string>) => {
    const value = event.target.value;
    void setAppTargetPasteKeybind(
      target.id,
      value === "default" ? null : value,
    );
  };

  const handleInsertionMethodChange = (event: SelectChangeEvent<string>) => {
    const value = event.target.value;
    if (value === "accessibility" && !supportsAccessibilityInsert) {
      return;
    }
    void setAppTargetInsertionMethod(
      target.id,
      isInsertionMethod(value) ? value : null,
    );
  };

  const handleTypingNewlineModeChange = (event: SelectChangeEvent<string>) => {
    const value = event.target.value;
    void setAppTargetTypingNewlineMode(
      target.id,
      isTypingNewlineMode(value) ? value : null,
    );
  };

  const handleClipboardExcludeHistoryChange = (
    event: SelectChangeEvent<string>,
  ) => {
    const value = event.target.value;
    void setAppTargetClipboardExcludeHistory(
      target.id,
      value === "default" ? null : value === "on",
    );
  };

  const handleTypingSpeedPreviewChange = (
    _: Event | SyntheticEvent,
    value: number | number[],
  ) => {
    setTypingSpeedPreview(Array.isArray(value) ? value[0] : value);
  };

  const handleTypingSpeedCommit = (
    _: Event | SyntheticEvent,
    value: number | number[],
  ) => {
    const num = Array.isArray(value) ? value[0] : value;
    setTypingSpeedPreview(num);
    void setAppTargetTypingSpeed(target.id, num).then(
      () => setTypingSpeedPreview(null),
      () => setTypingSpeedPreview(null),
    );
  };

  const handleUseDefaultTypingSpeedChange = (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    void setAppTargetTypingSpeed(
      target.id,
      event.target.checked ? null : defaultTypingSpeedMs,
    );
  };

  const showPasteKeybind = usesPasteKeybind(effectiveInsertionMethod);
  const showTypingOptions = usesSimulatedTyping(effectiveInsertionMethod);

  return (
    <Stack
      sx={{ backgroundColor: "level1", mb: 1, borderRadius: 1, px: 1.5, py: 1 }}
    >
      <Stack direction="row" alignItems="center" justifyContent="space-between">
        <Stack
          direction="row"
          alignItems="center"
          spacing={1.5}
          sx={{ minWidth: 0 }}
        >
          <Box
            sx={{
              overflow: "hidden",
              borderRadius: 0.75,
              minWidth: 32,
              minHeight: 32,
              maxWidth: 32,
              maxHeight: 32,
              bgcolor: "level2",
              flexShrink: 0,
            }}
          >
            {target.iconPath && (
              <StorageImage
                path={target.iconPath}
                alt={target.name ?? intl.formatMessage(messages.appIcon)}
                size={32}
              />
            )}
          </Box>
          <Typography variant="body2" noWrap>
            {target.name}
          </Typography>
        </Stack>
        <Stack alignItems="flex-end" spacing={0.5} sx={{ flexShrink: 0 }}>
          <Typography variant="caption" color="text.secondary">
            {intl.formatMessage(messages.insertionMethod)}
          </Typography>
          <InsertionMethodSelect
            value={insertionMethodValue}
            onChange={handleInsertionMethodChange}
            defaultMethod={defaultInsertionMethod}
            ariaLabel={intl.formatMessage(messages.insertionMethod)}
            supportsAccessibilityInsert={supportsAccessibilityInsert}
          />
        </Stack>
      </Stack>
      {showPasteKeybind && (
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          sx={{ mt: 1 }}
        >
          <Typography variant="caption" color="text.secondary">
            {intl.formatMessage(messages.pasteShortcut)}
          </Typography>
          <Select
            value={pasteKeybindValue}
            onChange={handlePasteKeybindChange}
            size="small"
            variant="outlined"
            inputProps={{
              "aria-label": intl.formatMessage(messages.pasteShortcut),
            }}
            sx={SELECT_SX}
          >
            <MenuItem value="default">
              {intl.formatMessage(messages.useDefaultPasteKeybind, {
                keybind: pasteKeybindLabel(defaultPasteKeybind),
              })}
            </MenuItem>
            <MenuItem value="ctrl+v">
              {intl.formatMessage(messages.defaultPasteKeybind)}
            </MenuItem>
            <MenuItem value="ctrl+shift+v">
              {intl.formatMessage(messages.terminalPasteKeybind)}
            </MenuItem>
            <MenuItem value="shift+insert">
              {intl.formatMessage(messages.shiftInsertPasteKeybind)}
            </MenuItem>
          </Select>
        </Stack>
      )}
      {showTypingOptions && (
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          sx={{ mt: 1 }}
        >
          <Typography variant="caption" color="text.secondary">
            {intl.formatMessage(messages.lineBreakMethod)}
          </Typography>
          <TypingNewlineModeSelect
            value={typingNewlineModeValue}
            onChange={handleTypingNewlineModeChange}
            defaultMode={defaultTypingNewlineMode}
            ariaLabel={intl.formatMessage(messages.lineBreakMethod)}
          />
        </Stack>
      )}
      {showTypingOptions && (
        <Stack sx={{ mt: 1 }}>
          <Stack
            direction="row"
            alignItems="center"
            justifyContent="space-between"
            sx={{ mb: 0.5 }}
          >
            <Typography variant="caption" color="text.secondary">
              {intl.formatMessage(messages.typingSpeed)}
            </Typography>
            <Stack direction="row" alignItems="center" spacing={0.5}>
              <Typography variant="caption" color="text.secondary">
                {defaultTypingSpeedLabel}
              </Typography>
              <Switch
                size="small"
                checked={useDefaultTypingSpeed}
                onChange={handleUseDefaultTypingSpeedChange}
                slotProps={{
                  input: {
                    role: "switch",
                    "aria-label": defaultTypingSpeedLabel,
                  },
                }}
              />
            </Stack>
          </Stack>
          {!useDefaultTypingSpeed && (
            <Stack direction="row" spacing={2} alignItems="center">
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ minWidth: 80 }}
              >
                {intl.formatMessage(messages.speed)}
              </Typography>
              <Slider
                value={typingSpeedPreview ?? typingSpeedValue}
                onChange={handleTypingSpeedPreviewChange}
                onChangeCommitted={handleTypingSpeedCommit}
                min={1}
                max={40}
                step={1}
                valueLabelDisplay="auto"
                valueLabelFormat={(value) => `${value}ms`}
                aria-label={intl.formatMessage(messages.typingSpeed)}
                getAriaValueText={(value) =>
                  intl.formatMessage(messages.typingSpeedValueText, { value })
                }
                sx={{ flex: 1 }}
              />
            </Stack>
          )}
        </Stack>
      )}
      <Stack
        direction="row"
        alignItems="center"
        justifyContent="space-between"
        sx={{ mt: 1 }}
      >
        <Typography variant="caption" color="text.secondary">
          {intl.formatMessage(messages.clipboardHistoryProtection)}
        </Typography>
        <Select
          value={clipboardExcludeHistoryValue}
          onChange={handleClipboardExcludeHistoryChange}
          size="small"
          variant="outlined"
          inputProps={{
            "aria-label": intl.formatMessage(
              messages.clipboardHistoryProtection,
            ),
          }}
          sx={SELECT_SX}
        >
          <MenuItem value="default">
            {intl.formatMessage(messages.useDefaultClipboardProtection, {
              state: intl.formatMessage(
                defaultClipboardExcludeHistory
                  ? messages.protectionOn
                  : messages.protectionOff,
              ),
            })}
          </MenuItem>
          <MenuItem value="on">
            {intl.formatMessage(messages.protectionOn)}
          </MenuItem>
          <MenuItem value="off">
            {intl.formatMessage(messages.protectionOff)}
          </MenuItem>
        </Select>
      </Stack>
    </Stack>
  );
};
