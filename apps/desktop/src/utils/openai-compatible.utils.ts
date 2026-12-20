export const OPENAI_COMPATIBLE_DEFAULT_URL = "http://127.0.0.1:8080";

export const normalizeOpenAICompatibleBaseUrl = (
  baseUrl?: string | null,
): string => {
  const candidate = baseUrl?.trim() || OPENAI_COMPATIBLE_DEFAULT_URL;
  return candidate.replace(/\/+$/, "");
};

export const isOpenRouterBaseUrl = (baseUrl?: string | null): boolean => {
  if (!baseUrl) {
    return false;
  }

  try {
    const parsed = new URL(baseUrl.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return false;
    }

    const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
    return hostname === "openrouter.ai" || hostname.endsWith(".openrouter.ai");
  } catch {
    return false;
  }
};

export const buildOpenAICompatibleUrl = (
  baseUrl?: string | null,
  includeV1Path?: boolean | null,
): string => {
  const normalized = normalizeOpenAICompatibleBaseUrl(baseUrl);
  const shouldIncludeV1 = includeV1Path ?? true;

  if (isOpenRouterBaseUrl(normalized)) {
    const parsed = new URL(normalized);
    const pathname = parsed.pathname.replace(/\/+$/, "") || "/";

    if (pathname === "/") {
      return `${parsed.origin}${shouldIncludeV1 ? "/api/v1" : "/api"}`;
    }

    if (pathname === "/api") {
      return `${parsed.origin}${shouldIncludeV1 ? "/api/v1" : "/api"}`;
    }

    if (pathname === "/v1") {
      return `${parsed.origin}/api/v1`;
    }

    if (pathname === "/api/v1") {
      return `${parsed.origin}/api/v1`;
    }
  }

  if (normalized.endsWith("/v1")) {
    return normalized;
  }

  return shouldIncludeV1 ? `${normalized}/v1` : normalized;
};
