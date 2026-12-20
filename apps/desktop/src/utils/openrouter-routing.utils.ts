import type { OpenRouterProviderRouting } from "@voquill/types";

const normalizeDataCollection = (
  value: OpenRouterProviderRouting["data_collection"],
): "allow" | "deny" => (value === "allow" ? "allow" : "deny");

export const normalizeOpenRouterProviderRouting = (
  routing?: OpenRouterProviderRouting | null,
): OpenRouterProviderRouting => ({
  ...routing,
  allow_fallbacks: routing?.allow_fallbacks ?? true,
  data_collection: normalizeDataCollection(routing?.data_collection),
  zdr: routing?.zdr ?? false,
});
