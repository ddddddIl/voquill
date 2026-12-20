export const getOpenRouterKeySignature = (
  apiKeyId: string,
  apiKeyFull: string | null | undefined,
): string => `${apiKeyId}::${apiKeyFull ?? ""}`;
