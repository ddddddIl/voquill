import type { OpenRouterProviderRouting } from "@voquill/types";

export const normalizeOpenRouterProviderRouting = (
  routing?: OpenRouterProviderRouting | null,
): OpenRouterProviderRouting => ({
  ...routing,
  data_collection: routing?.data_collection ?? "deny",
  zdr: routing?.zdr ?? false,
});
