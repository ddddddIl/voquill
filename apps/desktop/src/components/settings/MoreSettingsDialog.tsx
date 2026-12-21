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
  getEffectivePillVisibility,
  getMyUserPreferences,
  getTranscriptionPrefs,
} from "../../utils/user.utils";
import { SettingSection } from "../common/SettingSection";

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
  ] = useAppStore((state) => {
    const prefs = getMyUserPreferences(state);
    const transcriptionPrefs = getTranscriptionPrefs(state);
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
    ] as const;
  });
  const [dictationLimitInput, setDictationLimitInput] = useState(
    String(dictationLimitMinutes),
  );
  const lastCommittedDictationLimitMinutesRef = useRef(dictationLimitMinutes);
  const [historyRetentionInput, setHistoryRetentionInput] = useState(
    String(historyRetentionLimit),
  );
  const lastCommittedHistoryRetentionLimitRef = useRef(historyRetentionLimit);

  useEffect(() => {
    lastCommittedDictationLimitMinutesRef.current = dictationLimitMinutes;
    if (open) {
      setDictationLimitInput(String(dictationLimitMinutes));
    }
  }, [dictationLimitMinutes, open]);

  useEffect(() => {
    lastCommittedHistoryRetentionLimitRef.current = historyRetentionLimit;
    if (open) {
      setHistoryRetentionInput(String(historyRetentionLimit));
    }
  }, [historyRetentionLimit, open]);

  const commitDictationLimitInput = () => {
    if (!showDictationLimitSetting) {
      return;
    }

    if (dictationLimitInput === "") {
      setDictationLimitInput(String(dictationLimitMinutes));
      return;
    }

    const parsed = Number(dictationLimitInput);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setDictationLimitInput(String(dictationLimitMinutes));
      return;
    }

    const normalized = normalizeDictationLimitMinutes(parsed);
    setDictationLimitInput(String(normalized));
    if (normalized === lastCommittedDictationLimitMinutesRef.current) {
      return;
    }

    lastCommittedDictationLimitMinutesRef.current = normalized;
    void setDictationLimitMinutes(normalized);
  };

  const commitHistoryRetentionInput = () => {
    if (historyRetentionInput === "") {
      setHistoryRetentionInput(String(historyRetentionLimit));
      return;
    }

    const parsed = Number(historyRetentionInput);
    if (!Number.isFinite(parsed) || parsed < MIN_HISTORY_RETENTION_LIMIT) {
      setHistoryRetentionInput(String(historyRetentionLimit));
      return;
    }

    const normalized = normalizeHistoryRetentionLimit(parsed);
    setHistoryRetentionInput(String(normalized));
    if (normalized === lastCommittedHistoryRetentionLimitRef.current) {
      return;
    }

    lastCommittedHistoryRetentionLimitRef.current = normalized;
    void setHistoryRetentionLimit(normalized);
  };

  const handleClose = () => {
    commitDictationLimitInput();
    commitHistoryRetentionInput();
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
    produceAppState((draft) => {
      draft.local.pureModeEnabled = enabled;
    });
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

  const handleDictationLimitChange = (event: ChangeEvent<HTMLInputElement>) => {
    const value = event.target.value;
    setDictationLimitInput(value);
  };

  const handleDictationLimitBlur = () => {
    commitDictationLimitInput();
  };

  const handleHistoryRetentionChange = (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    setHistoryRetentionInput(event.target.value);
  };

  const handleHistoryRetentionBlur = () => {
    commitHistoryRetentionInput();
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
                value={historyRetentionInput}
                onChange={handleHistoryRetentionChange}
                onBlur={handleHistoryRetentionBlur}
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
                  value={dictationLimitInput}
                  onChange={handleDictationLimitChange}
                  onBlur={handleDictationLimitBlur}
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
