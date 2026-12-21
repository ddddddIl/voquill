import { Box, Switch, TextField, Typography } from "@mui/material";
import { FormattedMessage, type IntlShape, useIntl } from "react-intl";
import type {
  ProviderFieldDescriptor,
  ProviderFormConfig,
} from "./api-key-provider-config";

type ProviderFormFieldsProps = {
  config: ProviderFormConfig;
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
  disabled: boolean;
  includeV1Path?: boolean;
  onIncludeV1PathChange?: (value: boolean) => void;
  isEditing?: boolean;
};

const resolvePlaceholder = (
  field: ProviderFieldDescriptor,
  isEditing: boolean | undefined,
  intl: IntlShape,
): string | undefined => {
  if (isEditing && field.type === "password") {
    return intl.formatMessage({
      defaultMessage: "Leave blank to keep current key",
    });
  }
  if (typeof field.placeholder === "string") {
    return field.placeholder;
  }
  return field.placeholder ? intl.formatMessage(field.placeholder) : undefined;
};

export const ProviderFormFields = ({
  config,
  values,
  onChange,
  disabled,
  includeV1Path,
  onIncludeV1PathChange,
  isEditing,
}: ProviderFormFieldsProps) => {
  const intl = useIntl();
  return (
    <>
      {config.fields.map((field) => (
        <TextField
          key={field.key}
          label={field.label}
          value={values[field.key] ?? ""}
          onChange={(e) => onChange(field.key, e.target.value)}
          placeholder={resolvePlaceholder(field, isEditing, intl)}
          size="small"
          fullWidth
          type={field.type ?? "text"}
          disabled={disabled}
          helperText={
            isEditing && field.type === "password" ? (
              <FormattedMessage defaultMessage="Leave blank to keep current key" />
            ) : (
              field.helperText
            )
          }
        />
      ))}
      {config.showIncludeV1Path && (
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Typography variant="body2">
            <FormattedMessage defaultMessage="Include /v1 path" />
          </Typography>
          <Switch
            checked={includeV1Path ?? true}
            onChange={(e) => onIncludeV1PathChange?.(e.target.checked)}
            disabled={disabled}
            size="small"
          />
        </Box>
      )}
    </>
  );
};
