import { toErrorMessage } from "../sessions/streaming-session.utils";

export const MAX_RETRY_DELAY_MS = 10_000;
export const TRANSCRIPTION_RETRY_DELAY_MS = 1_500;

const clampRetryAfterMs = (ms: number): number | null => {
  if (!Number.isFinite(ms)) return null;
  return Math.min(Math.max(ms, 0), MAX_RETRY_DELAY_MS);
};

const parseRetryAfterToken = (raw: string): number | null => {
  const token = raw.trim().replace(/^["']|["']$/g, "");
  if (!token) return null;
  const seconds = Number(token);
  if (Number.isFinite(seconds)) return seconds * 1000;
  const dateMs = Date.parse(token);
  if (Number.isFinite(dateMs)) return dateMs - Date.now();
  return null;
};

export const toFiniteNumber = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
};

const readRetryAfterFromHeaders = (headers: unknown): number | null => {
  if (typeof headers !== "object" || headers === null) return null;
  if ("get" in headers && typeof headers.get === "function") {
    try {
      const raw = headers.get("retry-after");
      if (typeof raw === "string") return parseRetryAfterToken(raw);
    } catch {
      return null;
    }
  }
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === "retry-after") {
      return typeof value === "string" ? parseRetryAfterToken(value) : null;
    }
  }
  return null;
};

const readRetryAfterFromError = (error: unknown): number | null => {
  if (typeof error !== "object" || error === null) return null;
  const record = error as Record<string, unknown>;
  for (const key of ["retryAfterMs", "retry_after_ms"]) {
    const ms = toFiniteNumber(record[key]);
    if (ms !== null) return clampRetryAfterMs(ms);
  }
  for (const key of ["retryAfterSeconds", "retry_after_seconds"]) {
    const seconds = toFiniteNumber(record[key]);
    if (seconds !== null) return clampRetryAfterMs(seconds * 1000);
  }
  if (record.retryAfter !== undefined) {
    const ms =
      typeof record.retryAfter === "string"
        ? parseRetryAfterToken(record.retryAfter)
        : toFiniteNumber(record.retryAfter);
    if (ms !== null) {
      const normalized =
        typeof record.retryAfter === "string" ? ms : (ms as number) * 1000;
      return clampRetryAfterMs(normalized);
    }
  }
  const headerMs = readRetryAfterFromHeaders(record.headers);
  if (headerMs !== null) return clampRetryAfterMs(headerMs);
  const response = record.response;
  if (typeof response === "object" && response !== null) {
    const responseHeaders = readRetryAfterFromHeaders(
      (response as Record<string, unknown>).headers,
    );
    if (responseHeaders !== null) return clampRetryAfterMs(responseHeaders);
  }
  return null;
};

const parseRetryAfterFromText = (message: string): number | null => {
  const msMatch = message.match(
    /["']?retry_after_ms["']?\s*[:=]\s*["']?(\d+(?:\.\d+)?)/i,
  );
  if (msMatch) return clampRetryAfterMs(Number(msMatch[1]));
  const secondsMatch = message.match(
    /["']?(?:retry_after_seconds|retryAfterSeconds)["']?\s*[:=]\s*["']?(\d+(?:\.\d+)?)/i,
  );
  if (secondsMatch) return clampRetryAfterMs(Number(secondsMatch[1]) * 1000);
  const headerMatch =
    message.match(/["']?retry[-_ ]?after["']?\s*[:=]\s*["']([^"']+)["']/i) ??
    message.match(/["']?retry[-_ ]?after["']?\s*[:=]\s*([^\s,;}\]]+)/i);
  if (headerMatch) {
    const ms = parseRetryAfterToken(headerMatch[1]);
    if (ms !== null) return clampRetryAfterMs(ms);
  }
  const phraseMatch = message.match(
    /\bretry\s+(?:in|after)\s+(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|secs?|seconds?)\b/i,
  );
  if (phraseMatch) {
    const amount = Number(phraseMatch[1]);
    const unit = phraseMatch[2].toLowerCase();
    const ms = unit.startsWith("m") ? amount : amount * 1000;
    return clampRetryAfterMs(ms);
  }
  return null;
};

export const getRetryAfterMs = (error: unknown): number | null => {
  const fromObject = readRetryAfterFromError(error);
  if (fromObject !== null) return fromObject;
  return parseRetryAfterFromText(toErrorMessage(error));
};

export const getTranscriptionRetryDelayMs = (
  error: unknown,
  attempt: number,
  baseDelayMs: number = TRANSCRIPTION_RETRY_DELAY_MS,
): number =>
  Math.min(getRetryAfterMs(error) ?? baseDelayMs * attempt, MAX_RETRY_DELAY_MS);
