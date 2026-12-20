import AddIcon from "@mui/icons-material/Add";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import CloseIcon from "@mui/icons-material/Close";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import {
  Box,
  Checkbox,
  Collapse,
  FormControl,
  FormControlLabel,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Radio,
  RadioGroup,
  Select,
  Stack,
  Typography,
} from "@mui/material";
import type { OpenRouterProviderRouting as ProviderRoutingType } from "@voquill/types";
import { getRec } from "@voquill/utilities";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FormattedMessage } from "react-intl";
import {
  getOpenRouterConfigForKey,
  loadOpenRouterProviders,
  updateOpenRouterProviderRouting,
} from "../../actions/openrouter.actions";
import { useAppStore } from "../../store";

type OpenRouterProviderRoutingProps = {
  apiKeyId: string;
  disabled?: boolean;
};

export const OpenRouterProviderRouting = ({
  apiKeyId,
  disabled = false,
}: OpenRouterProviderRoutingProps) => {
  const [expanded, setExpanded] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const controlsDisabled = disabled || saving;

  // Get providers from state
  const providers = useAppStore((state) => state.settings.openRouterProviders);
  const providersStatus = useAppStore(
    (state) => state.settings.openRouterProvidersStatus,
  );

  // Load providers when expanded
  useEffect(() => {
    if (expanded && providersStatus === "idle") {
      void loadOpenRouterProviders();
    }
  }, [expanded, providersStatus]);

  const routing: ProviderRoutingType =
    useAppStore(
      (state) =>
        getRec(state.apiKeyById, apiKeyId)?.openRouterConfig?.providerRouting ??
        null,
    ) ?? {};

  const providerOrder = routing.order ?? [];
  const allowFallbacks = routing.allow_fallbacks ?? true;
  const dataCollection = routing.data_collection ?? "deny";
  const zdr = routing.zdr ?? false;

  // Available providers not yet in the order list
  const availableToAdd = useMemo(() => {
    return providers.filter((p) => !providerOrder.includes(p.slug));
  }, [providers, providerOrder]);

  // Helper to get provider name by slug
  const getProviderName = useCallback(
    (slug: string) => {
      const provider = providers.find((p) => p.slug === slug);
      return provider?.name ?? slug;
    },
    [providers],
  );

  // Summary for collapsed state
  const summary = useMemo(() => {
    if (providerOrder.length === 0) {
      return null;
    }
    const names = providerOrder.map(getProviderName);
    if (names.length <= 2) {
      return names.join(", ");
    }
    return `${names.slice(0, 2).join(", ")} +${names.length - 2}`;
  }, [providerOrder, getProviderName]);

  const handleToggleExpand = useCallback(() => {
    if (!controlsDisabled) {
      setExpanded((prev) => !prev);
    }
  }, [controlsDisabled]);

  const saveRouting = useCallback(
    async (
      getNextRouting: (current: ProviderRoutingType) => ProviderRoutingType,
    ) => {
      if (disabled || savingRef.current) {
        return;
      }
      savingRef.current = true;
      setSaving(true);
      try {
        const current =
          getOpenRouterConfigForKey(apiKeyId)?.providerRouting ?? {};
        await updateOpenRouterProviderRouting(
          apiKeyId,
          getNextRouting(current),
        );
      } finally {
        savingRef.current = false;
        setSaving(false);
      }
    },
    [apiKeyId, disabled],
  );

  const handleAddProvider = useCallback(
    (provider: string) => {
      if (controlsDisabled) return;
      void saveRouting((current) => {
        const order = current.order ?? [];
        if (order.includes(provider)) {
          return current;
        }
        return {
          ...current,
          order: [...order, provider],
        };
      });
    },
    [controlsDisabled, saveRouting],
  );

  const handleRemoveProvider = useCallback(
    (index: number) => {
      if (controlsDisabled) return;
      void saveRouting((current) => {
        const order = (current.order ?? []).filter((_, i) => i !== index);
        return {
          ...current,
          order: order.length > 0 ? order : undefined,
        };
      });
    },
    [controlsDisabled, saveRouting],
  );

  const handleMoveProvider = useCallback(
    (index: number, direction: "up" | "down") => {
      if (controlsDisabled) return;
      void saveRouting((current) => {
        const order = [...(current.order ?? [])];
        const newIndex = direction === "up" ? index - 1 : index + 1;
        if (newIndex < 0 || newIndex >= order.length) {
          return current;
        }
        [order[index], order[newIndex]] = [order[newIndex], order[index]];
        return {
          ...current,
          order,
        };
      });
    },
    [controlsDisabled, saveRouting],
  );

  const handleFallbacksChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      if (controlsDisabled) return;
      void saveRouting((current) => ({
        ...current,
        allow_fallbacks: event.target.checked,
      }));
    },
    [controlsDisabled, saveRouting],
  );

  const handleDataCollectionChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      if (controlsDisabled) return;
      void saveRouting((current) => ({
        ...current,
        data_collection: event.target.value as "allow" | "deny",
      }));
    },
    [controlsDisabled, saveRouting],
  );

  const handleZdrChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      if (controlsDisabled) return;
      void saveRouting((current) => ({
        ...current,
        zdr: event.target.checked,
      }));
    },
    [controlsDisabled, saveRouting],
  );

  return (
    <Box sx={{ mt: 1.5 }}>
      {/* Collapsed header */}
      <Box
        onClick={handleToggleExpand}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1,
          cursor: controlsDisabled ? "default" : "pointer",
          opacity: controlsDisabled ? 0.5 : 1,
          py: 0.5,
          "&:hover": {
            "& .expand-icon": {
              color: controlsDisabled ? "action.disabled" : "text.primary",
            },
          },
        }}
      >
        <ExpandMoreIcon
          className="expand-icon"
          fontSize="small"
          color="action"
          sx={{
            transition: "transform 0.2s ease",
            transform: expanded ? "rotate(180deg)" : "rotate(0deg)",
          }}
        />
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{ fontWeight: 500 }}
        >
          <FormattedMessage defaultMessage="Advanced Routing" />
        </Typography>
        {summary && !expanded && (
          <Typography variant="caption" color="text.secondary" sx={{ ml: 1 }}>
            ({summary})
          </Typography>
        )}
      </Box>

      {/* Expanded content */}
      <Collapse in={expanded}>
        <Paper
          variant="outlined"
          sx={{
            mt: 1,
            p: 2,
            opacity: saving ? 0.7 : 1,
          }}
        >
          <Stack spacing={2.5}>
            {/* Provider Priority */}
            <Box>
              <Typography variant="body2" fontWeight={600} sx={{ mb: 1 }}>
                <FormattedMessage defaultMessage="Provider Priority" />
              </Typography>
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ mb: 1.5, display: "block" }}
              >
                <FormattedMessage defaultMessage="Set preferred providers in order of priority" />
              </Typography>

              {providerOrder.length > 0 && (
                <Stack spacing={0.5} sx={{ mb: 1.5 }}>
                  {providerOrder.map((provider, index) => (
                    <Paper
                      key={provider}
                      variant="outlined"
                      sx={{
                        px: 1.5,
                        py: 0.75,
                        display: "flex",
                        alignItems: "center",
                        gap: 1,
                      }}
                    >
                      <Stack direction="row" spacing={0.25}>
                        <IconButton
                          size="small"
                          disabled={controlsDisabled || index === 0}
                          onClick={() => handleMoveProvider(index, "up")}
                          sx={{ p: 0.25 }}
                        >
                          <ArrowUpwardIcon fontSize="small" />
                        </IconButton>
                        <IconButton
                          size="small"
                          disabled={
                            controlsDisabled ||
                            index === providerOrder.length - 1
                          }
                          onClick={() => handleMoveProvider(index, "down")}
                          sx={{ p: 0.25 }}
                        >
                          <ArrowDownwardIcon fontSize="small" />
                        </IconButton>
                      </Stack>
                      <Typography variant="body2" sx={{ flex: 1 }}>
                        {getProviderName(provider)}
                      </Typography>
                      <IconButton
                        size="small"
                        disabled={controlsDisabled}
                        onClick={() => handleRemoveProvider(index)}
                        sx={{ p: 0.25 }}
                      >
                        <CloseIcon fontSize="small" />
                      </IconButton>
                    </Paper>
                  ))}
                </Stack>
              )}

              {availableToAdd.length > 0 && (
                <FormControl size="small" sx={{ minWidth: 200 }}>
                  <InputLabel id="add-provider-label">
                    <FormattedMessage defaultMessage="Add provider" />
                  </InputLabel>
                  <Select
                    labelId="add-provider-label"
                    value=""
                    label={<FormattedMessage defaultMessage="Add provider" />}
                    disabled={controlsDisabled}
                    onChange={(e) => handleAddProvider(e.target.value)}
                    startAdornment={
                      <AddIcon fontSize="small" sx={{ mr: 0.5 }} />
                    }
                  >
                    {availableToAdd.map((provider) => (
                      <MenuItem key={provider.slug} value={provider.slug}>
                        {provider.name}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              )}
            </Box>

            {/* Allow Fallbacks */}
            <Box>
              <FormControlLabel
                disabled={controlsDisabled}
                control={
                  <Checkbox
                    checked={allowFallbacks}
                    onChange={handleFallbacksChange}
                    disabled={controlsDisabled}
                    size="small"
                  />
                }
                label={
                  <Box>
                    <Typography variant="body2">
                      <FormattedMessage defaultMessage="Allow fallbacks" />
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      <FormattedMessage defaultMessage="Use other providers if preferred ones are unavailable" />
                    </Typography>
                  </Box>
                }
                sx={{ alignItems: "flex-start", ml: 0 }}
              />
            </Box>

            {/* Zero Data Retention */}
            <Box>
              <FormControlLabel
                disabled={controlsDisabled}
                control={
                  <Checkbox
                    checked={zdr}
                    onChange={handleZdrChange}
                    disabled={controlsDisabled}
                    size="small"
                  />
                }
                label={
                  <Box>
                    <Typography variant="body2">
                      <FormattedMessage defaultMessage="Zero Data Retention (ZDR)" />
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      <FormattedMessage defaultMessage="Only use providers that do not retain data" />
                    </Typography>
                  </Box>
                }
                sx={{ alignItems: "flex-start", ml: 0 }}
              />
            </Box>

            {/* Data Collection */}
            <Box>
              <Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
                <FormattedMessage defaultMessage="Data Collection" />
              </Typography>
              <RadioGroup
                value={dataCollection}
                onChange={handleDataCollectionChange}
              >
                <FormControlLabel
                  value="allow"
                  disabled={controlsDisabled}
                  control={<Radio size="small" disabled={controlsDisabled} />}
                  label={
                    <Box>
                      <Typography variant="body2">
                        <FormattedMessage defaultMessage="Allow" />
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        <FormattedMessage defaultMessage="Help improve OpenRouter" />
                      </Typography>
                    </Box>
                  }
                  sx={{ alignItems: "flex-start", ml: 0 }}
                />
                <FormControlLabel
                  value="deny"
                  disabled={controlsDisabled}
                  control={<Radio size="small" disabled={controlsDisabled} />}
                  label={
                    <Box>
                      <Typography variant="body2">
                        <FormattedMessage defaultMessage="Deny" />
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        <FormattedMessage defaultMessage="More private, no data collection" />
                      </Typography>
                    </Box>
                  }
                  sx={{ alignItems: "flex-start", ml: 0 }}
                />
              </RadioGroup>
            </Box>
          </Stack>
        </Paper>
      </Collapse>
    </Box>
  );
};
