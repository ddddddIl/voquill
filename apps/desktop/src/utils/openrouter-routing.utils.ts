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

export const moveOpenRouterProvider = (
  routing: OpenRouterProviderRouting,
  slug: string,
  direction: "up" | "down",
): OpenRouterProviderRouting => {
  const order = [...(routing.order ?? [])];
  const index = order.indexOf(slug);
  if (index === -1) {
    return routing;
  }
  const newIndex = direction === "up" ? index - 1 : index + 1;
  if (newIndex < 0 || newIndex >= order.length) {
    return routing;
  }
  [order[index], order[newIndex]] = [order[newIndex], order[index]];
  return {
    ...routing,
    order,
  };
};

export const removeOpenRouterProvider = (
  routing: OpenRouterProviderRouting,
  slug: string,
): OpenRouterProviderRouting => {
  const order = routing.order ?? [];
  if (!order.includes(slug)) {
    return routing;
  }
  const nextOrder = order.filter((provider) => provider !== slug);
  return {
    ...routing,
    order: nextOrder.length > 0 ? nextOrder : undefined,
  };
};
