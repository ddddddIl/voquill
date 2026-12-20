import CloseIcon from "@mui/icons-material/Close";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import SearchIcon from "@mui/icons-material/Search";
import StarIcon from "@mui/icons-material/Star";
import StarBorderIcon from "@mui/icons-material/StarBorder";
import {
  Box,
  Button,
  CircularProgress,
  Divider,
  IconButton,
  InputAdornment,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { OpenRouterModel } from "@voquill/types";
import { getRec } from "@voquill/utilities";
import {
  OPENROUTER_DEFAULT_TRANSCRIPTION_MODEL,
  OPENROUTER_FAVORITE_MODELS,
} from "@voquill/voice-ai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FormattedMessage, useIntl } from "react-intl";
import { Virtuoso } from "react-virtuoso";
import {
  loadOpenRouterModels,
  OpenRouterFavoriteContext,
  setOpenRouterSearchQuery,
  toggleOpenRouterFavoriteModel,
} from "../../actions/openrouter.actions";
import { getModelProviderRepo } from "../../repos";
import { useAppStore } from "../../store";
import { getOpenRouterKeySignature } from "../../utils/openrouter.utils";

type OpenRouterModelPickerProps = {
  apiKeyId: string;
  selectedModel: string | null;
  onModelSelect: (modelId: string) => void;
  disabled?: boolean;
  context?: OpenRouterFavoriteContext;
};

type PickerModel = Pick<OpenRouterModel, "id" | "name">;

type ModelRowProps = {
  model: PickerModel;
  selected: boolean;
  isFavorite: boolean;
  disabled: boolean;
  onSelect: () => void;
  onToggleFavorite: () => void;
};

export type OpenRouterPickerListItem =
  | { type: "header"; section: "favorites" | "all"; count: number }
  | { type: "model"; model: PickerModel; isFavorite: boolean }
  | { type: "divider" };

export const getOpenRouterPickerItemKey = (
  item: OpenRouterPickerListItem,
): string => {
  if (item.type === "header") {
    return `header:${item.section}`;
  }
  if (item.type === "divider") {
    return "divider";
  }
  return `model:${item.model.id}`;
};

export const resolveOpenRouterFavoriteIds = (
  userFavorites: string[] | null | undefined,
  isTranscription: boolean,
): Set<string> => {
  if (Array.isArray(userFavorites)) {
    return new Set(userFavorites);
  }
  return isTranscription
    ? new Set<string>([OPENROUTER_DEFAULT_TRANSCRIPTION_MODEL])
    : new Set<string>(OPENROUTER_FAVORITE_MODELS);
};

type TranscriptionModelsStatus = "idle" | "loading" | "success" | "error";

export type OpenRouterModelsLoadAttempt = {
  shouldLoad: boolean;
  attemptedKeySignature: string | null;
};

export const resolveOpenRouterModelsLoad = (
  attemptedKeySignature: string | null,
  keySignature: string,
  expanded: boolean,
): OpenRouterModelsLoadAttempt => {
  if (!expanded || attemptedKeySignature === keySignature) {
    return { shouldLoad: false, attemptedKeySignature };
  }
  return { shouldLoad: true, attemptedKeySignature: keySignature };
};

export const ModelRow = ({
  model,
  selected,
  isFavorite,
  disabled,
  onSelect,
  onToggleFavorite,
}: ModelRowProps) => {
  const [hovered, setHovered] = useState(false);
  const intl = useIntl();

  const handleToggleFavorite = useCallback(
    (event: React.MouseEvent) => {
      event.stopPropagation();
      if (!disabled) {
        onToggleFavorite();
      }
    },
    [disabled, onToggleFavorite],
  );

  return (
    <Box
      onClick={() => {
        if (!disabled) {
          onSelect();
        }
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      aria-disabled={disabled || undefined}
      sx={{
        px: 1.5,
        py: 1,
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.5 : 1,
        display: "flex",
        alignItems: "center",
        gap: 1,
        backgroundColor: selected
          ? "action.selected"
          : hovered
            ? "action.hover"
            : "transparent",
        borderRadius: 1,
        transition: "background-color 0.15s ease",
      }}
    >
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography
          variant="body2"
          fontWeight={selected ? 600 : 400}
          noWrap
          sx={{ lineHeight: 1.3 }}
        >
          {model.name}
        </Typography>
        {model.name !== model.id && (
          <Typography
            variant="caption"
            color="text.secondary"
            noWrap
            sx={{ lineHeight: 1.3 }}
          >
            {model.id}
          </Typography>
        )}
      </Box>
      <IconButton
        size="small"
        disabled={disabled}
        aria-label={
          isFavorite
            ? intl.formatMessage({ defaultMessage: "Remove from favorites" })
            : intl.formatMessage({ defaultMessage: "Add to favorites" })
        }
        aria-pressed={isFavorite}
        onClick={handleToggleFavorite}
        sx={{
          p: 0.5,
          color: isFavorite ? "warning.main" : "action.active",
          opacity: hovered || isFavorite ? 1 : 0.65,
          transition: "opacity 0.15s ease",
          "&:hover, &:focus-visible": {
            opacity: 1,
          },
        }}
      >
        {isFavorite ? (
          <StarIcon fontSize="small" />
        ) : (
          <StarBorderIcon fontSize="small" />
        )}
      </IconButton>
      {selected && !hovered && !isFavorite && (
        <Typography variant="caption" color="primary.main" fontWeight={600}>
          <FormattedMessage defaultMessage="Selected" />
        </Typography>
      )}
    </Box>
  );
};

export const OpenRouterModelPicker = ({
  apiKeyId,
  selectedModel,
  onModelSelect,
  disabled = false,
  context = "post-processing",
}: OpenRouterModelPickerProps) => {
  const intl = useIntl();
  const isTranscription = context === "transcription";
  const [expanded, setExpanded] = useState(false);
  const [transcriptionModels, setTranscriptionModels] = useState<PickerModel[]>(
    [],
  );
  const [transcriptionModelsStatus, setTranscriptionModelsStatus] =
    useState<TranscriptionModelsStatus>("idle");
  const [transcriptionRetryToken, setTranscriptionRetryToken] = useState(0);
  const [localSearchQuery, setLocalSearchQuery] = useState("");
  const requestIdRef = useRef(0);
  const keySignatureRef = useRef<string | null>(null);
  const loadedKeySignatureRef = useRef<string | null>(null);
  const attemptedKeySignatureRef = useRef<string | null>(null);

  const storeModels = useAppStore((state) => state.settings.openRouterModels);
  const storeModelsStatus = useAppStore(
    (state) => state.settings.openRouterModelsStatus,
  );
  const storeSearchQuery = useAppStore(
    (state) => state.settings.openRouterSearchQuery,
  );
  const apiKeyFull = useAppStore(
    (state) => getRec(state.apiKeyById, apiKeyId)?.keyFull ?? null,
  );
  const keySignature = getOpenRouterKeySignature(apiKeyId, apiKeyFull);

  const models: PickerModel[] = isTranscription
    ? transcriptionModels
    : storeModels;
  const modelsStatus = isTranscription
    ? transcriptionModelsStatus
    : storeModelsStatus;
  const searchQuery = isTranscription ? localSearchQuery : storeSearchQuery;

  const config = useAppStore(
    (state) => getRec(state.apiKeyById, apiKeyId)?.openRouterConfig ?? null,
  );
  const userFavorites = isTranscription
    ? config?.favoriteTranscriptionModels
    : config?.favoriteModels;

  const allFavoriteIds = useMemo(
    () => resolveOpenRouterFavoriteIds(userFavorites, isTranscription),
    [userFavorites, isTranscription],
  );

  const filteredModels = useMemo(() => {
    if (!searchQuery.trim()) {
      return models;
    }
    const query = searchQuery.toLowerCase();
    return models.filter(
      (m) =>
        m.name.toLowerCase().includes(query) ||
        m.id.toLowerCase().includes(query),
    );
  }, [models, searchQuery]);

  const favoriteModels = useMemo(() => {
    return filteredModels.filter((m) => allFavoriteIds.has(m.id));
  }, [filteredModels, allFavoriteIds]);

  const otherModels = useMemo(() => {
    return filteredModels.filter((m) => !allFavoriteIds.has(m.id));
  }, [filteredModels, allFavoriteIds]);

  const listItems = useMemo((): OpenRouterPickerListItem[] => {
    const items: OpenRouterPickerListItem[] = [];

    if (favoriteModels.length > 0) {
      items.push({
        type: "header",
        section: "favorites",
        count: favoriteModels.length,
      });
      favoriteModels.forEach((model) => {
        items.push({ type: "model", model, isFavorite: true });
      });
      items.push({ type: "divider" });
    }

    items.push({
      type: "header",
      section: "all",
      count: otherModels.length,
    });
    otherModels.forEach((model) => {
      items.push({ type: "model", model, isFavorite: false });
    });

    return items;
  }, [favoriteModels, otherModels]);

  const selectedModelData = useMemo(() => {
    return models.find((m) => m.id === selectedModel);
  }, [models, selectedModel]);

  useEffect(() => {
    if (isTranscription) {
      return;
    }

    if (keySignature !== keySignatureRef.current) {
      keySignatureRef.current = keySignature;
      attemptedKeySignatureRef.current = null;
    }

    const attempt = resolveOpenRouterModelsLoad(
      attemptedKeySignatureRef.current,
      keySignature,
      expanded,
    );
    if (!attempt.shouldLoad) {
      return;
    }

    attemptedKeySignatureRef.current = attempt.attemptedKeySignature;
    void loadOpenRouterModels(apiKeyId, true);
  }, [isTranscription, expanded, apiKeyId, keySignature]);

  useEffect(() => {
    if (!isTranscription) {
      return;
    }

    if (keySignature !== keySignatureRef.current) {
      keySignatureRef.current = keySignature;
      loadedKeySignatureRef.current = null;
      requestIdRef.current += 1;
      setTranscriptionModels([]);
      setTranscriptionModelsStatus("idle");
    }

    if (!expanded || loadedKeySignatureRef.current === keySignature) {
      return;
    }

    const currentRequestId = ++requestIdRef.current;
    let cancelled = false;
    setTranscriptionModelsStatus("loading");

    getModelProviderRepo("openrouter")
      .getTranscriptionModels({ apiKey: apiKeyFull ?? undefined })
      .then((modelIds) => {
        if (cancelled || requestIdRef.current !== currentRequestId) return;
        loadedKeySignatureRef.current = keySignature;
        setTranscriptionModels(modelIds.map((id) => ({ id, name: id })));
        setTranscriptionModelsStatus("success");
      })
      .catch((error) => {
        if (cancelled || requestIdRef.current !== currentRequestId) return;
        console.error("Failed to load OpenRouter transcription models:", error);
        setTranscriptionModelsStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, [
    isTranscription,
    expanded,
    apiKeyFull,
    keySignature,
    transcriptionRetryToken,
  ]);

  const handleExpand = useCallback(() => {
    if (!disabled) {
      setExpanded(true);
    }
  }, [disabled]);

  const handleCollapse = useCallback(() => {
    setExpanded(false);
    if (isTranscription) {
      setLocalSearchQuery("");
    } else {
      setOpenRouterSearchQuery("");
    }
  }, [isTranscription]);

  const handleModelSelect = useCallback(
    (modelId: string) => {
      if (disabled) {
        return;
      }
      onModelSelect(modelId);
      handleCollapse();
    },
    [disabled, onModelSelect, handleCollapse],
  );

  const handleToggleFavorite = useCallback(
    (modelId: string) => {
      if (disabled) {
        return;
      }
      void toggleOpenRouterFavoriteModel(apiKeyId, modelId, context).catch(
        (error) =>
          console.error("Failed to toggle OpenRouter favorite:", error),
      );
    },
    [apiKeyId, context, disabled],
  );

  const handleSearchChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      if (disabled) {
        return;
      }
      if (isTranscription) {
        setLocalSearchQuery(event.target.value);
      } else {
        setOpenRouterSearchQuery(event.target.value);
      }
    },
    [disabled, isTranscription],
  );

  const handleRetryModels = useCallback(() => {
    if (disabled) {
      return;
    }
    if (isTranscription) {
      loadedKeySignatureRef.current = null;
      setTranscriptionRetryToken((value) => value + 1);
      return;
    }
    void loadOpenRouterModels(apiKeyId, true);
  }, [apiKeyId, disabled, isTranscription]);

  const computeItemKey = useCallback(
    (_index: number, item: OpenRouterPickerListItem) =>
      getOpenRouterPickerItemKey(item),
    [],
  );

  if (!expanded) {
    return (
      <Paper
        variant="outlined"
        onClick={handleExpand}
        sx={{
          px: 1.5,
          py: 1,
          cursor: disabled ? "default" : "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          opacity: disabled ? 0.5 : 1,
          "&:hover": {
            borderColor: disabled ? "divider" : "action.active",
          },
        }}
      >
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography variant="caption" color="text.secondary">
            <FormattedMessage defaultMessage="Model" />
          </Typography>
          <Typography variant="body2" noWrap>
            {selectedModelData?.name ?? selectedModel ?? (
              <FormattedMessage defaultMessage="Select a model" />
            )}
          </Typography>
        </Box>
        <ExpandMoreIcon color="action" />
      </Paper>
    );
  }

  return (
    <Paper
      variant="outlined"
      sx={{
        overflow: "hidden",
      }}
    >
      <Box sx={{ p: 1.5, borderBottom: 1, borderColor: "divider" }}>
        <TextField
          fullWidth
          size="small"
          placeholder={intl.formatMessage({
            defaultMessage: "Search models...",
          })}
          value={searchQuery}
          onChange={handleSearchChange}
          disabled={disabled}
          autoFocus
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon fontSize="small" color="action" />
              </InputAdornment>
            ),
            endAdornment: (
              <InputAdornment position="end">
                <IconButton
                  size="small"
                  aria-label={intl.formatMessage({ defaultMessage: "Close" })}
                  onClick={handleCollapse}
                  edge="end"
                >
                  <CloseIcon fontSize="small" />
                </IconButton>
              </InputAdornment>
            ),
          }}
        />
      </Box>

      {modelsStatus === "loading" && (
        <Stack spacing={1} alignItems="center" sx={{ py: 4 }}>
          <CircularProgress size={24} />
          <Typography variant="body2" color="text.secondary">
            <FormattedMessage defaultMessage="Loading models..." />
          </Typography>
        </Stack>
      )}

      {modelsStatus === "error" && (
        <Stack spacing={1} alignItems="center" sx={{ py: 4 }}>
          <Typography variant="body2" color="error">
            <FormattedMessage defaultMessage="Failed to load models" />
          </Typography>
          <Button
            variant="outlined"
            size="small"
            onClick={handleRetryModels}
            disabled={disabled}
          >
            <FormattedMessage defaultMessage="Retry" />
          </Button>
        </Stack>
      )}

      {modelsStatus === "success" && (
        <Box sx={{ height: 320 }}>
          {listItems.length > 1 ? (
            <Virtuoso
              style={{ height: "100%" }}
              data={listItems}
              computeItemKey={computeItemKey}
              itemContent={(_index, item) => {
                if (item.type === "header") {
                  return (
                    <Box sx={{ px: 1.5, pt: 1.5, pb: 0.5 }}>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        fontWeight={600}
                      >
                        {item.section === "favorites" ? (
                          <FormattedMessage defaultMessage="Favorites" />
                        ) : (
                          <FormattedMessage defaultMessage="All Models" />
                        )}
                        <Typography
                          component="span"
                          variant="caption"
                          color="text.secondary"
                          sx={{ ml: 0.5 }}
                        >
                          ({item.count})
                        </Typography>
                      </Typography>
                    </Box>
                  );
                }
                if (item.type === "divider") {
                  return <Divider sx={{ my: 1 }} />;
                }
                return (
                  <ModelRow
                    model={item.model}
                    selected={selectedModel === item.model.id}
                    isFavorite={item.isFavorite}
                    disabled={disabled}
                    onSelect={() => handleModelSelect(item.model.id)}
                    onToggleFavorite={() => handleToggleFavorite(item.model.id)}
                  />
                );
              }}
            />
          ) : (
            <Box sx={{ px: 1.5, py: 2 }}>
              <Typography variant="body2" color="text.secondary">
                <FormattedMessage defaultMessage="No models found" />
              </Typography>
            </Box>
          )}
        </Box>
      )}
    </Paper>
  );
};
