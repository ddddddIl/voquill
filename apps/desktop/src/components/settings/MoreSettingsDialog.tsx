import type { SelectChangeEvent } from "@mui/material";
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Select,
  Stack,
  Switch,
  TextField,
} from "@mui/material";
import type { DictationPillVisibility, StylingMode } from "@voquill/types";
import { ChangeEvent, useEffect, useRef, useState } from "react";
import { FormattedMessage, useIntl } from "react-intl";
import { showSnackbar } from "../../actions/app.actions";
import {
  setDictationLimitMinutes,
  setDictationPillVisibility,
  setHistoryRetentionLimit,
  setIgnoreUpdateDialog,
  setIncognitoModeEnabled,
  setIncognitoModeIncludeInStats,
  setMenuBarIconHidden,
  setPureModeEnabled,
  setRealtimeOutputEnabled,
  setStylingMode,
} from "../../actions/user.actions";
import { getAppState, produceAppState, useAppStore } from "../../store";
import {
  getEffectiveDictationLimitMinutes,
  MAX_DICTATION_LIMIT_MINUTES,
  normalizeDictationLimitMinutes,
  shouldEnableDictationLimit,
} from "../../utils/dictation-limit.utils";
import {
  getAllowChangeStylingMode,
  getAllowsMultiDeviceMode,
} from "../../utils/enterprise.utils";
import { getEffectiveStylingMode } from "../../utils/feature.utils";
import {
  getEffectiveHistoryRetentionLimit,
  MAX_HISTORY_RETENTION_LIMIT,
  MIN_HISTORY_RETENTION_LIMIT,
  normalizeHistoryRetentionLimit,
} from "../../utils/history-retention.utils";
import { getIsVoquillCloudUser } from "../../utils/member.utils";
import {
  getIsPureMode,
  hasCloudModeSelected,
} from "../../utils/pure-mode.utils";
import {
  getEffectiveTranscriptionOptions,
  MAX_TRANSCRIPTION_CONCURRENCY,
  MAX_TRANSCRIPTION_MAX_ATTEMPTS,
  MAX_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
  MIN_TRANSCRIPTION_CONCURRENCY,
  MIN_TRANSCRIPTION_MAX_ATTEMPTS,
  MIN_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
  normalizeTranscriptionConcurrency,
  normalizeTranscriptionMaxAttempts,
  normalizeTranscriptionMaxSegmentSeconds,
} from "../../utils/transcription-options.utils";
import {
  getEffectivePillVisibility,
  getMyUserPreferences,
  getTranscriptionPrefs,
} from "../../utils/user.utils";
import { SettingSection } from "../common/SettingSection";

type NumericSettingInputOptions = {
  value: number;
  open: boolean;
  normalize: (value: number) => number;
  commitValue: (value: number) => void;
  enabled?: boolean;
  isInvalid?: (value: number) => boolean;
};

const useNumericSettingInput = ({
  value,
  open,
  normalize,
  commitValue,
  enabled = true,
  isInvalid,
}: NumericSettingInputOptions) => {
  const [input, setInput] = useState(String(value));
  const lastCommittedValueRef = useRef(value);

  useEffect(() => {
    lastCommittedValueRef.current = value;
    if (open) {
      setInput(String(value));
    }
  }, [value, open]);

  const commit = () => {
    if (!enabled) {
      return;
    }

    if (input === "") {
      setInput(String(value));
      return;
    }

    const parsed = Number(input);
    if (!Number.isFinite(parsed) || isInvalid?.(parsed)) {
      setInput(String(value));
      return;
    }

    const normalized = normalize(parsed);
    setInput(String(normalized));
    if (normalized === lastCommittedValueRef.current) {
      return;
    }

    lastCommittedValueRef.current = normalized;
    commitValue(normalized);
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    setInput(event.target.value);
  };

  return {
    input,
    onChange: handleChange,
    onBlur: commit,
    commit,
  };
};

export const MoreSettingsDialog = () => {
  const intl = useIntl();
  const [
    open,
    ignoreUpdateDialog,
    incognitoModeEnabled,
    incognitoIncludeInStats,
    dictationPillVisibility,
    realtimeOutputEnabled,
    stylingMode,
    canChangeStylingMode,
    showDictationLimitSetting,
    dictationLimitMinutes,
    disablePillRewards,
    accurateDictationEnabled,
    disableAutoStyleLoading,
    isCloudUser,
    menuBarIconHidden,
    historyRetentionLimit,
    pureModeEnabled,
    transcriptionConcurrency,
    transcriptionMaxSegmentSeconds,
    transcriptionMaxAttempts,
  ] = useAppStore((state) => {
    const prefs = getMyUserPreferences(state);
    const transcriptionPrefs = getTranscriptionPrefs(state);
    const transcriptionOptions = getEffectiveTranscriptionOptions(state);
    return [
      state.settings.moreSettingsDialogOpen,
      prefs?.ignoreUpdateDialog ?? false,
      prefs?.incognitoModeEnabled ?? false,
      prefs?.incognitoModeIncludeInStats ?? false,
      getEffectivePillVisibility(prefs?.dictationPillVisibility),
      prefs?.realtimeOutputEnabled ?? false,
      getEffectiveStylingMode(state),
      getAllowChangeStylingMode(state),
      shouldEnableDictationLimit(transcriptionPrefs.mode),
      getEffectiveDictationLimitMinutes(prefs),
      state.local.disablePillRewards,
      state.local.accurateDictationEnabled,
      state.local.disableAutoStyleLoading ?? false,
      getIsVoquillCloudUser(state),
      prefs?.menuBarIconHidden ?? false,
      getEffectiveHistoryRetentionLimit(prefs),
      getIsPureMode(state),
      transcriptionOptions.concurrency,
      transcriptionOptions.maxSegmentSeconds,
      transcriptionOptions.maxAttempts,
    ] as const;
  });
  const dictationLimitInput = useNumericSettingInput({
    value: dictationLimitMinutes,
    open,
    enabled: showDictationLimitSetting,
    normalize: normalizeDictationLimitMinutes,
    isInvalid: (value) => value < 0,
    commitValue: (value) => {
      void setDictationLimitMinutes(value);
    },
  });
  const historyRetentionInput = useNumericSettingInput({
    value: historyRetentionLimit,
    open,
    normalize: normalizeHistoryRetentionLimit,
    isInvalid: (value) => value < MIN_HISTORY_RETENTION_LIMIT,
    commitValue: (value) => {
      void setHistoryRetentionLimit(value);
    },
  });
  const transcriptionConcurrencyInput = useNumericSettingInput({
    value: transcriptionConcurrency,
    open,
    normalize: normalizeTranscriptionConcurrency,
    commitValue: (value) => {
      produceAppState((draft) => {
        draft.local.transcriptionConcurrency = value;
      });
    },
  });
  const transcriptionMaxSegmentSecondsInput = useNumericSettingInput({
    value: transcriptionMaxSegmentSeconds,
    open,
    normalize: normalizeTranscriptionMaxSegmentSeconds,
    commitValue: (value) => {
      produceAppState((draft) => {
        draft.local.transcriptionMaxSegmentSeconds = value;
      });
    },
  });
  const transcriptionMaxAttemptsInput = useNumericSettingInput({
    value: transcriptionMaxAttempts,
    open,
    normalize: normalizeTranscriptionMaxAttempts,
    commitValue: (value) => {
      produceAppState((draft) => {
        draft.local.transcriptionMaxAttempts = value;
      });
    },
  });

  const handleClose = () => {
    dictationLimitInput.commit();
    historyRetentionInput.commit();
    transcriptionConcurrencyInput.commit();
    transcriptionMaxSegmentSecondsInput.commit();
    transcriptionMaxAttemptsInput.commit();
    produceAppState((draft) => {
      draft.settings.moreSettingsDialogOpen = false;
    });
  };

  const handleToggleShowUpdates = (event: ChangeEvent<HTMLInputElement>) => {
    const showUpdates = event.target.checked;
    void setIgnoreUpdateDialog(!showUpdates);
  };

  const handleToggleIncognitoMode = (event: ChangeEvent<HTMLInputElement>) => {
    const enabled = event.target.checked;
    void setIncognitoModeEnabled(enabled);
  };

  const handleTogglePureMode = (event: ChangeEvent<HTMLInputElement>) => {
    const enabled = event.target.checked;
    if (enabled && hasCloudModeSelected(getAppState())) {
      showSnackbar(
        intl.formatMessage({
          defaultMessage:
            "You're still using Voquill Cloud. Switch transcription, post-processing, and assistant mode to local or a custom API first.",
        }),
      );
      return;
    }
    void setPureModeEnabled(enabled);
  };

  const handleToggleIncognitoIncludeInStats = (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const enabled = event.target.checked;
    void setIncognitoModeIncludeInStats(enabled);
  };

  const handleDictationPillVisibilityChange = (
    event: SelectChangeEvent<DictationPillVisibility>,
  ) => {
    const visibility = event.target.value as DictationPillVisibility;
    void setDictationPillVisibility(visibility);
  };

  const handleToggleRealtimeOutput = (event: ChangeEvent<HTMLInputElement>) => {
    void setRealtimeOutputEnabled(event.target.checked);
  };

  const handleToggleDisablePillRewards = (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    produceAppState((draft) => {
      draft.local.disablePillRewards = !event.target.checked;
    });
  };

  const handleToggleAccurateDictation = (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    produceAppState((draft) => {
      draft.local.accurateDictationEnabled = event.target.checked;
    });
  };

  const handleToggleMenuBarIcon = (event: ChangeEvent<HTMLInputElement>) => {
    void setMenuBarIconHidden(!event.target.checked);
  };

  const handleToggleAutoStyleLoading = (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    produceAppState((draft) => {
      draft.local.disableAutoStyleLoading = !event.target.checked;
    });
  };

  const allowMultiDevice = useAppStore(getAllowsMultiDeviceMode);

  const handleStylingModeChange = (event: SelectChangeEvent<string>) => {
    const value = event.target.value;
    void setStylingMode(value === "" ? null : (value as StylingMode));
  };

  const openMultiDeviceDialog = () => {
    handleClose();
    produceAppState((draft) => {
      draft.settings.multiDeviceDialogOpen = true;
    });
  };

  return (
    <Dialog open={open} onClose={handleClose}>
      <DialogTitle>
        <FormattedMessage defaultMessage="More settings" />
      </DialogTitle>
      <DialogContent dividers sx={{ minWidth: 360 }}>
        <Stack spacing={3}>
          <SettingSection
            title={<FormattedMessage defaultMessage="Incognito mode" />}
            description={
              <FormattedMessage defaultMessage="When enabled, Voquill will not save transcription history or audio snapshots." />
            }
            action={
              <Switch
                edge="end"
                checked={incognitoModeEnabled}
                onChange={handleToggleIncognitoMode}
              />
            }
          />

          {incognitoModeEnabled && (
            <SettingSection
              title={
                <FormattedMessage defaultMessage="Include incognito in stats" />
              }
              description={
                <FormattedMessage defaultMessage="If enabled, words dictated in incognito mode will still count toward your usage statistics." />
              }
              action={
                <Switch
                  edge="end"
                  checked={incognitoIncludeInStats}
                  onChange={handleToggleIncognitoIncludeInStats}
                />
              }
            />
          )}

          <SettingSection
            title={<FormattedMessage defaultMessage="Pure mode" />}
            description={
              <FormattedMessage defaultMessage="Hide Voquill Cloud models, account, sync, subscription, and community links, and stop usage reporting." />
            }
            action={
              <Switch
                edge="end"
                checked={pureModeEnabled}
                onChange={handleTogglePureMode}
              />
            }
          />

          <SettingSection
            title={
              <FormattedMessage defaultMessage="Automatically show updates" />
            }
            description={
              <FormattedMessage defaultMessage="Automatically open the update window when a new version is available." />
            }
            action={
              <Switch
                edge="end"
                checked={!ignoreUpdateDialog}
                onChange={handleToggleShowUpdates}
              />
            }
          />

          <SettingSection
            title={<FormattedMessage defaultMessage="Show menu bar icon" />}
            description={
              <FormattedMessage defaultMessage="Show the Voquill icon in the menu bar." />
            }
            action={
              <Switch
                edge="end"
                checked={!menuBarIconHidden}
                onChange={handleToggleMenuBarIcon}
              />
            }
          />

          <SettingSection
            title={
              <FormattedMessage defaultMessage="Dictation pill visibility" />
            }
            description={
              <FormattedMessage defaultMessage="Control when the dictation pill is shown on screen." />
            }
            action={
              <Select<DictationPillVisibility>
                size="small"
                value={dictationPillVisibility}
                onChange={handleDictationPillVisibilityChange}
                sx={{ minWidth: 152 }}
              >
                <MenuItem value="persistent">
                  {intl.formatMessage({ defaultMessage: "Persistent" })}
                </MenuItem>
                <MenuItem value="while_active">
                  {intl.formatMessage({ defaultMessage: "While active" })}
                </MenuItem>
                <MenuItem value="hidden">
                  {intl.formatMessage({ defaultMessage: "Hidden" })}
                </MenuItem>
              </Select>
            }
          />

          <SettingSection
            title={<FormattedMessage defaultMessage="Real-time output" />}
            description={
              <FormattedMessage defaultMessage="Stream dictation text as you speak instead of pasting all at once when you stop. Only applies to Verbatim mode with supported providers." />
            }
            action={
              <Switch
                edge="end"
                checked={realtimeOutputEnabled}
                onChange={handleToggleRealtimeOutput}
              />
            }
          />

          <SettingSection
            title={<FormattedMessage defaultMessage="Streak celebrations" />}
            description={
              <FormattedMessage defaultMessage="Show flame and firework animations on the dictation pill for streak milestones." />
            }
            action={
              <Switch
                edge="end"
                checked={!disablePillRewards}
                onChange={handleToggleDisablePillRewards}
              />
            }
          />

          {isCloudUser && !pureModeEnabled && (
            <SettingSection
              title={<FormattedMessage defaultMessage="Accurate dictation" />}
              description={
                <FormattedMessage defaultMessage="Use a more accurate transcription engine for higher quality results." />
              }
              action={
                <Switch
                  edge="end"
                  checked={accurateDictationEnabled}
                  onChange={handleToggleAccurateDictation}
                />
              }
            />
          )}

          <SettingSection
            title={
              <FormattedMessage defaultMessage="History retention limit" />
            }
            description={
              <FormattedMessage defaultMessage="Maximum number of recent recordings and transcripts to keep. Older entries and their audio are deleted automatically." />
            }
            action={
              <TextField
                size="small"
                type="number"
                value={historyRetentionInput.input}
                onChange={historyRetentionInput.onChange}
                onBlur={historyRetentionInput.onBlur}
                sx={{ width: 104 }}
                inputProps={{
                  min: MIN_HISTORY_RETENTION_LIMIT,
                  max: MAX_HISTORY_RETENTION_LIMIT,
                  step: 1,
                  inputMode: "numeric",
                }}
              />
            }
          />

          {showDictationLimitSetting && (
            <SettingSection
              title={
                <FormattedMessage defaultMessage="Dictation limit (minutes)" />
              }
              description={
                <FormattedMessage defaultMessage="Set the maximum dictation length in minutes. Enter 0 for no limit." />
              }
              action={
                <TextField
                  size="small"
                  type="number"
                  value={dictationLimitInput.input}
                  onChange={dictationLimitInput.onChange}
                  onBlur={dictationLimitInput.onBlur}
                  sx={{ width: 104 }}
                  inputProps={{
                    min: 0,
                    max: MAX_DICTATION_LIMIT_MINUTES,
                    step: 1,
                    inputMode: "numeric",
                  }}
                />
              }
            />
          )}

          <SettingSection
            title={<FormattedMessage defaultMessage="Concurrent requests" />}
            description={
              <FormattedMessage defaultMessage="How many parts of a long recording are sent at once. Lower this if transcription fails while your account is busy." />
            }
            action={
              <TextField
                size="small"
                type="number"
                value={transcriptionConcurrencyInput.input}
                onChange={transcriptionConcurrencyInput.onChange}
                onBlur={transcriptionConcurrencyInput.onBlur}
                sx={{ width: 104 }}
                inputProps={{
                  min: MIN_TRANSCRIPTION_CONCURRENCY,
                  max: MAX_TRANSCRIPTION_CONCURRENCY,
                  step: 1,
                  inputMode: "numeric",
                }}
              />
            }
          />

          <SettingSection
            title={
              <FormattedMessage defaultMessage="Max segment length (seconds)" />
            }
            description={
              <FormattedMessage defaultMessage="Recordings longer than this are split into shorter parts before transcription." />
            }
            action={
              <TextField
                size="small"
                type="number"
                value={transcriptionMaxSegmentSecondsInput.input}
                onChange={transcriptionMaxSegmentSecondsInput.onChange}
                onBlur={transcriptionMaxSegmentSecondsInput.onBlur}
                sx={{ width: 104 }}
                inputProps={{
                  min: MIN_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
                  max: MAX_TRANSCRIPTION_MAX_SEGMENT_SECONDS,
                  step: 1,
                  inputMode: "numeric",
                }}
              />
            }
          />

          <SettingSection
            title={<FormattedMessage defaultMessage="Retry attempts" />}
            description={
              <FormattedMessage defaultMessage="How many times each part of a recording is tried before giving up." />
            }
            action={
              <TextField
                size="small"
                type="number"
                value={transcriptionMaxAttemptsInput.input}
                onChange={transcriptionMaxAttemptsInput.onChange}
                onBlur={transcriptionMaxAttemptsInput.onBlur}
                sx={{ width: 104 }}
                inputProps={{
                  min: MIN_TRANSCRIPTION_MAX_ATTEMPTS,
                  max: MAX_TRANSCRIPTION_MAX_ATTEMPTS,
                  step: 1,
                  inputMode: "numeric",
                }}
              />
            }
          />

          {stylingMode === "manual" && (
            <SettingSection
              title={
                <FormattedMessage defaultMessage="Automatic style loading" />
              }
              description={
                <FormattedMessage defaultMessage="Automatically load the manual style configured for the current app when starting dictation." />
              }
              action={
                <Switch
                  edge="end"
                  checked={!disableAutoStyleLoading}
                  onChange={handleToggleAutoStyleLoading}
                />
              }
            />
          )}

          {canChangeStylingMode && (
            <SettingSection
              title={<FormattedMessage defaultMessage="Styling mode" />}
              description={
                <FormattedMessage defaultMessage="Choose how to switch between writing styles." />
              }
              action={
                <Select<string>
                  size="small"
                  value={stylingMode}
                  onChange={handleStylingModeChange}
                  sx={{ minWidth: 152 }}
                >
                  <MenuItem value="app">
                    {intl.formatMessage({ defaultMessage: "Based on app" })}
                  </MenuItem>
                  <MenuItem value="manual">
                    {intl.formatMessage({ defaultMessage: "Manual" })}
                  </MenuItem>
                </Select>
              }
            />
          )}

          {allowMultiDevice && !pureModeEnabled && (
            <SettingSection
              title={<FormattedMessage defaultMessage="Multi-device" />}
              description={
                <FormattedMessage defaultMessage="Pair and manage remote devices for dictation." />
              }
              action={
                <Button size="small" onClick={openMultiDeviceDialog}>
                  <FormattedMessage defaultMessage="Configure" />
                </Button>
              }
            />
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose}>
          <FormattedMessage defaultMessage="Close" />
        </Button>
      </DialogActions>
    </Dialog>
  );
};
