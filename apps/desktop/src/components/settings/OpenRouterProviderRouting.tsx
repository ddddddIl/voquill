import AddIcon from "@mui/icons-material/Add";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import CloseIcon from "@mui/icons-material/Close";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import {
  Box,
  Button,
  Checkbox,
  Collapse,
  FormControl,
  FormControlLabel,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Typography,
} from "@mui/material";
import type { OpenRouterProviderRouting as ProviderRoutingType } from "@voquill/types";
import { getRec } from "@voquill/utilities";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FormattedMessage, useIntl } from "react-intl";
import { showErrorSnackbar } from "../../actions/app.actions";
import {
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
  const intl = useIntl();
  const [expanded, setExpanded] = useState(false);

  const providers = useAppStore((state) => state.settings.openRouterProviders);
  const providersStatus = useAppStore(
    (state) => state.settings.openRouterProvidersStatus,
  );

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

  const availableToAdd = useMemo(() => {
    return providers.filter((p) => !providerOrder.includes(p.slug));
  }, [providers, providerOrder]);

  const getProviderName = useCallback(
    (slug: string) => {
      const provider = providers.find((p) => p.slug === slug);
      return provider?.name ?? slug;
    },
    [providers],
  );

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
    if (!disabled) {
      setExpanded((prev) => !prev);
    }
  }, [disabled]);

  const saveRouting = useCallback(
    async (
      getNextRouting: (current: ProviderRoutingType) => ProviderRoutingType,
    ) => {
      if (disabled) {
        return;
      }
      try {
        await updateOpenRouterProviderRouting(apiKeyId, getNextRouting);
      } catch (error) {
        console.error("Failed to update OpenRouter provider routing", error);
        showErrorSnackbar(
          intl.formatMessage({
            defaultMessage: "Couldn't save routing settings. Please try again.",
          }),
        );
      }
    },
    [apiKeyId, disabled, intl],
  );

  const handleAddProvider = useCallback(
    (provider: string) => {
      if (disabled) return;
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
    [disabled, saveRouting],
  );

  const handleRemoveProvider = useCallback(
    (index: number) => {
      if (disabled) return;
      void saveRouting((current) => {
        const order = (current.order ?? []).filter((_, i) => i !== index);
        return {
          ...current,
          order: order.length > 0 ? order : undefined,
        };
      });
    },
    [disabled, saveRouting],
  );

  const handleMoveProvider = useCallback(
    (index: number, direction: "up" | "down") => {
      if (disabled) return;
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
    [disabled, saveRouting],
  );

  const handleFallbacksChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      if (disabled) return;
      void saveRouting((current) => ({
        ...current,
        allow_fallbacks: event.target.checked,
      }));
    },
    [disabled, saveRouting],
  );

  const handleDataCollectionChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      if (disabled) return;
      void saveRouting((current) => ({
        ...current,
        data_collection: event.target.checked ? "allow" : "deny",
      }));
    },
    [disabled, saveRouting],
  );

  const handleZdrChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      if (disabled) return;
      void saveRouting((current) => ({
        ...current,
        zdr: event.target.checked,
      }));
    },
    [disabled, saveRouting],
  );

  const handleRetryProviders = useCallback(() => {
    if (disabled) {
      return;
    }
    void loadOpenRouterProviders();
  }, [disabled]);

  return (
    <Box sx={{ mt: 1.5 }}>
      <Box
        onClick={handleToggleExpand}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1,
          cursor: disabled ? "default" : "pointer",
          opacity: disabled ? 0.5 : 1,
          py: 0.5,
          "&:hover": {
            "& .expand-icon": {
              color: disabled ? "action.disabled" : "text.primary",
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

      <Collapse in={expanded}>
        <Paper
          variant="outlined"
          sx={{
            mt: 1,
            p: 2,
          }}
        >
          <Stack spacing={2.5}>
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

              {providersStatus === "error" && (
                <Stack
                  direction="row"
                  spacing={1}
                  alignItems="center"
                  sx={{ mb: 1.5, flexWrap: "wrap" }}
                >
                  <Typography variant="body2" color="error">
                    <FormattedMessage defaultMessage="Couldn't load available providers." />
                  </Typography>
                  <Button
                    size="small"
                    variant="outlined"
                    disabled={disabled}
                    onClick={handleRetryProviders}
                  >
                    <FormattedMessage defaultMessage="Retry" />
                  </Button>
                </Stack>
              )}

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
                          disabled={disabled || index === 0}
                          onClick={() => handleMoveProvider(index, "up")}
                          sx={{ p: 0.25 }}
                        >
                          <ArrowUpwardIcon fontSize="small" />
                        </IconButton>
                        <IconButton
                          size="small"
                          disabled={
                            disabled || index === providerOrder.length - 1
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
                        disabled={disabled}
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
                    disabled={disabled}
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

            <Box>
              <FormControlLabel
                disabled={disabled}
                control={
                  <Checkbox
                    checked={allowFallbacks}
                    onChange={handleFallbacksChange}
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

            <Box>
              <FormControlLabel
                disabled={disabled}
                control={
                  <Checkbox
                    checked={zdr}
                    onChange={handleZdrChange}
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

            <Box>
              <FormControlLabel
                disabled={disabled}
                control={
                  <Checkbox
                    checked={dataCollection === "allow"}
                    onChange={handleDataCollectionChange}
                    size="small"
                  />
                }
                label={
                  <Box>
                    <Typography variant="body2">
                      <FormattedMessage defaultMessage="Allow data collection" />
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      <FormattedMessage defaultMessage="Help improve OpenRouter" />
                    </Typography>
                  </Box>
                }
                sx={{ alignItems: "flex-start", ml: 0 }}
              />
            </Box>
          </Stack>
        </Paper>
      </Collapse>
    </Box>
  );
};
