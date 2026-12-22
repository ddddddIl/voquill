export const OPENAI_COMPATIBLE_DEFAULT_URL = "http://127.0.0.1:8080";

export const normalizeOpenAICompatibleBaseUrl = (
  baseUrl?: string | null,
): string => {
  const candidate = baseUrl?.trim() || OPENAI_COMPATIBLE_DEFAULT_URL;
  return candidate.replace(/\/+$/, "");
};

const parseUrl = (baseUrl?: string | null): URL | null => {
  if (!baseUrl) {
    return null;
  }

  try {
    return new URL(baseUrl.trim());
  } catch {
    return null;
  }
};

const isOpenRouterHostname = (hostname: string): boolean => {
  const normalized = hostname.toLowerCase().replace(/\.$/, "");
  return (
    normalized === "openrouter.ai" || normalized.endsWith(".openrouter.ai")
  );
};

export const isOpenRouterBaseUrl = (baseUrl?: string | null): boolean => {
  const parsed = parseUrl(baseUrl);
  return parsed?.protocol === "https:" && isOpenRouterHostname(parsed.hostname);
};

export const assertOpenRouterHttpsUrl = (baseUrl?: string | null): void => {
  const parsed = parseUrl(baseUrl);
  if (
    parsed &&
    isOpenRouterHostname(parsed.hostname) &&
    parsed.protocol !== "https:"
  ) {
    throw new Error(
      "OpenRouter base URL must use HTTPS to protect your API key and audio.",
    );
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
