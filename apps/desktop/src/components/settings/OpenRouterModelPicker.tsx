import CloseIcon from "@mui/icons-material/Close";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import SearchIcon from "@mui/icons-material/Search";
import StarIcon from "@mui/icons-material/Star";
import StarBorderIcon from "@mui/icons-material/StarBorder";
import {
  Box,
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
import { FormattedMessage } from "react-intl";
import { Virtuoso } from "react-virtuoso";
import {
  loadOpenRouterModels,
  OpenRouterFavoriteContext,
  setOpenRouterSearchQuery,
  toggleOpenRouterFavoriteModel,
} from "../../actions/openrouter.actions";
import { getModelProviderRepo } from "../../repos";
import { useAppStore } from "../../store";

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
  onSelect: () => void;
  onToggleFavorite: () => void;
};

// Types for unified list items
type ListItem =
  | { type: "header"; label: string; count: number }
  | { type: "model"; model: PickerModel; isFavorite: boolean }
  | { type: "divider" };

type TranscriptionModelsStatus = "idle" | "loading" | "success" | "error";

const ModelRow = ({
  model,
  selected,
  isFavorite,
  onSelect,
  onToggleFavorite,
}: ModelRowProps) => {
  const [hovered, setHovered] = useState(false);

  return (
    <Box
      onClick={onSelect}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      sx={{
        px: 1.5,
        py: 1,
        cursor: "pointer",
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
      {(hovered || isFavorite) && (
        <IconButton
          size="small"
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite();
          }}
          sx={{
            p: 0.5,
            color: isFavorite ? "warning.main" : "action.active",
          }}
        >
          {isFavorite ? (
            <StarIcon fontSize="small" />
          ) : (
            <StarBorderIcon fontSize="small" />
          )}
        </IconButton>
      )}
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
  const isTranscription = context === "transcription";
  const [expanded, setExpanded] = useState(false);
  const [transcriptionModels, setTranscriptionModels] = useState<PickerModel[]>(
    [],
  );
  const [transcriptionModelsStatus, setTranscriptionModelsStatus] =
    useState<TranscriptionModelsStatus>("idle");
  const [localSearchQuery, setLocalSearchQuery] = useState("");
  const requestIdRef = useRef(0);
  const keySignatureRef = useRef<string | null>(null);
  const loadedKeySignatureRef = useRef<string | null>(null);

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

  const models: PickerModel[] = isTranscription
    ? transcriptionModels
    : storeModels;
  const modelsStatus = isTranscription
    ? transcriptionModelsStatus
    : storeModelsStatus;
  const searchQuery = isTranscription ? localSearchQuery : storeSearchQuery;

  // Get user favorites from the API key config
  const config = useAppStore(
    (state) => getRec(state.apiKeyById, apiKeyId)?.openRouterConfig ?? null,
  );
  const userFavorites = isTranscription
    ? config?.favoriteTranscriptionModels
    : config?.favoriteModels;

  // Use user's favorites if they've customized them, otherwise use defaults
  // This allows users to remove default favorites by toggling them off
  const allFavoriteIds = useMemo(() => {
    if (userFavorites !== undefined) {
      // User has customized favorites - use only their list
      return new Set(userFavorites);
    }
    // No customization yet - use defaults
    return isTranscription
      ? new Set<string>([OPENROUTER_DEFAULT_TRANSCRIPTION_MODEL])
      : new Set<string>(OPENROUTER_FAVORITE_MODELS);
  }, [userFavorites, isTranscription]);

  // Filter models based on search query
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

  // Split into favorites and non-favorites
  const favoriteModels = useMemo(() => {
    return filteredModels.filter((m) => allFavoriteIds.has(m.id));
  }, [filteredModels, allFavoriteIds]);

  const otherModels = useMemo(() => {
    return filteredModels.filter((m) => !allFavoriteIds.has(m.id));
  }, [filteredModels, allFavoriteIds]);

  // Build unified list items for single scrollable list
  const listItems = useMemo((): ListItem[] => {
    const items: ListItem[] = [];

    if (favoriteModels.length > 0) {
      items.push({
        type: "header",
        label: "Favorites",
        count: favoriteModels.length,
      });
      favoriteModels.forEach((model) => {
        items.push({ type: "model", model, isFavorite: true });
      });
      items.push({ type: "divider" });
    }

    items.push({
      type: "header",
      label: "All Models",
      count: otherModels.length,
    });
    otherModels.forEach((model) => {
      items.push({ type: "model", model, isFavorite: false });
    });

    return items;
  }, [favoriteModels, otherModels]);

  // Get selected model name for collapsed display
  const selectedModelData = useMemo(() => {
    return models.find((m) => m.id === selectedModel);
  }, [models, selectedModel]);

  // Load models when expanded for the first time
  useEffect(() => {
    if (!isTranscription && expanded && storeModelsStatus === "idle") {
      void loadOpenRouterModels();
    }
  }, [isTranscription, expanded, storeModelsStatus]);

  useEffect(() => {
    if (!isTranscription) {
      return;
    }

    const keySignature = `${apiKeyId}::${apiKeyFull ?? ""}`;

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
  }, [isTranscription, expanded, apiKeyId, apiKeyFull]);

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
      onModelSelect(modelId);
      handleCollapse();
    },
    [onModelSelect, handleCollapse],
  );

  const handleToggleFavorite = useCallback(
    (modelId: string) => {
      void toggleOpenRouterFavoriteModel(apiKeyId, modelId, context).catch(
        (error) =>
          console.error("Failed to toggle OpenRouter favorite:", error),
      );
    },
    [apiKeyId, context],
  );

  const handleSearchChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      if (isTranscription) {
        setLocalSearchQuery(event.target.value);
      } else {
        setOpenRouterSearchQuery(event.target.value);
      }
    },
    [isTranscription],
  );

  // Collapsed state - looks like a Select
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

  // Expanded state - search + list
  return (
    <Paper
      variant="outlined"
      sx={{
        overflow: "hidden",
      }}
    >
      {/* Header with search */}
      <Box sx={{ p: 1.5, borderBottom: 1, borderColor: "divider" }}>
        <TextField
          fullWidth
          size="small"
          placeholder="Search models..."
          value={searchQuery}
          onChange={handleSearchChange}
          autoFocus
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon fontSize="small" color="action" />
              </InputAdornment>
            ),
            endAdornment: (
              <InputAdornment position="end">
                <IconButton size="small" onClick={handleCollapse} edge="end">
                  <CloseIcon fontSize="small" />
                </IconButton>
              </InputAdornment>
            ),
          }}
        />
      </Box>

      {/* Loading state */}
      {modelsStatus === "loading" && (
        <Stack spacing={1} alignItems="center" sx={{ py: 4 }}>
          <CircularProgress size={24} />
          <Typography variant="body2" color="text.secondary">
            <FormattedMessage defaultMessage="Loading models..." />
          </Typography>
        </Stack>
      )}

      {/* Error state */}
      {modelsStatus === "error" && (
        <Stack spacing={1} alignItems="center" sx={{ py: 4 }}>
          <Typography variant="body2" color="error">
            <FormattedMessage defaultMessage="Failed to load models" />
          </Typography>
        </Stack>
      )}

      {/* Models list - single scrollable container */}
      {modelsStatus === "success" && (
        <Box sx={{ height: 320 }}>
          {listItems.length > 1 ? (
            <Virtuoso
              style={{ height: "100%" }}
              data={listItems}
              itemContent={(_index, item) => {
                if (item.type === "header") {
                  return (
                    <Box sx={{ px: 1.5, pt: 1.5, pb: 0.5 }}>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        fontWeight={600}
                      >
                        {item.label}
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
