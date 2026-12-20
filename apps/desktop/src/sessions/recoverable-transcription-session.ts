import type { TranscribeAudioResult } from "../actions/transcribe.actions";
import type { AudioSamples } from "../types/audio.types";
import {
  InterimResultCallback,
  StopRecordingResponse,
  TranscriptionSession,
  TranscriptionSessionFinalizeOptions,
  TranscriptionSessionResult,
} from "../types/transcription-session.types";
import { TranscriptionUnsupportedError } from "../repos/transcribe-audio.repo";
import { abortableDelay, runWithAttemptTimeout } from "../utils/abort.utils";
import { getLogger } from "../utils/log.utils";
import { toErrorMessage } from "./streaming-session.utils";

export type RecordedAudioTranscriber = (input: {
  samples: AudioSamples;
  sampleRate: number;
  signal: AbortSignal;
}) => Promise<TranscribeAudioResult>;

export type TranscriptionRecoveryOptions = {
  /** Non-streaming transcription of the whole recording, bound to the dictation's preferences. */
  transcribe: RecordedAudioTranscriber;
  maxAttempts: number;
  retryDelayMs: number;
  /** Null when no total-time cap is safe (local/self-hosted inference, or a transport that watches its own progress). */
  getAttemptTimeoutMs: ((audioDurationMs: number) => number) | null;
};

const DEFAULT_RECOVERY_OPTIONS: Omit<
  TranscriptionRecoveryOptions,
  "transcribe"
> = {
  maxAttempts: 3,
  retryDelayMs: 1_500,
  getAttemptTimeoutMs: null,
};

const CANCELLED_REASON = "Cancelled";
const MAX_RETRY_DELAY_MS = 10_000;
const RETRYABLE_STATUS_CODES = new Set([408, 409, 425, 429]);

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

const toFiniteNumber = (value: unknown): number | null => {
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
        typeof record.retryAfter === "string"
          ? ms
          : (ms as number) * 1000;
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
    message.match(
      /["']?retry[-_ ]?after["']?\s*[:=]\s*["']([^"']+)["']/i,
    ) ??
    message.match(
      /["']?retry[-_ ]?after["']?\s*[:=]\s*([^\s,;}\]]+)/i,
    );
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

const getRetryAfterMs = (error: unknown): number | null => {
  const fromObject = readRetryAfterFromError(error);
  if (fromObject !== null) return fromObject;
  return parseRetryAfterFromText(toErrorMessage(error));
};

const isHttpStatus = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 100 &&
  value <= 599;

const readStatusFromError = (error: unknown): number | null => {
  if (typeof error !== "object" || error === null) return null;
  const record = error as Record<string, unknown>;
  for (const key of ["status", "statusCode"]) {
    if (isHttpStatus(record[key])) return record[key];
  }
  const response = record.response;
  if (typeof response === "object" && response !== null) {
    const status = (response as Record<string, unknown>).status;
    if (isHttpStatus(status)) return status;
  }
  const code = toFiniteNumber(record.code);
  if (isHttpStatus(code)) return code;
  return null;
};

const parseStatusFromText = (message: string): number | null => {
  const patterns = [
    /\b(?:http|status|code)\b[^0-9]{0,8}([45]\d{2})\b/i,
    /\(([45]\d{2})\)/,
    /\bfailed\b[^0-9]{0,16}([45]\d{2})\b/i,
    /^\s*(?:error[:\s]+)?([45]\d{2})\b/i,
    /\b([45]\d{2})\s+(?:bad request|unauthorized|forbidden|not found|method not allowed|conflict|payload too large|unprocessable|too many requests|internal server error|not implemented|bad gateway|service unavailable|gateway timeout|request timeout)\b/i,
  ];
  for (const pattern of patterns) {
    const match = message.match(pattern);
    if (match) return Number(match[1]);
  }
  return null;
};

const getErrorStatus = (error: unknown): number | null => {
  const fromObject = readStatusFromError(error);
  if (fromObject !== null) return fromObject;
  return parseStatusFromText(toErrorMessage(error));
};

const isRetryableError = (error: unknown): boolean => {
  const status = getErrorStatus(error);
  if (status === null) return true;
  return status >= 500 || RETRYABLE_STATUS_CODES.has(status);
};

/**
 * The single owner of how a dictation's recording becomes text. With a
 * streaming `inner` session, any failure at start, while streaming or at
 * finalize re-transcribes the full recording returned by `stop_recording`.
 * Without one (batch modes), the recording is transcribed directly. Either
 * way there is one retry policy, timed-out attempts are aborted, and
 * `cleanup()` cancels everything in flight.
 */
export class RecoverableTranscriptionSession implements TranscriptionSession {
  readonly name: string;
  private readonly options: TranscriptionRecoveryOptions;
  private readonly lifetime = new AbortController();
  private startFailureReason: string | null = null;
  private finalizePromise: Promise<TranscriptionSessionResult> | null = null;

  constructor(
    private readonly inner: TranscriptionSession | null,
    options: Partial<TranscriptionRecoveryOptions> &
      Pick<TranscriptionRecoveryOptions, "transcribe">,
  ) {
    this.options = { ...DEFAULT_RECOVERY_OPTIONS, ...options };
    this.name = inner?.name ?? "Batch";
  }

  async onRecordingStart(sampleRate: number): Promise<void> {
    try {
      await this.inner?.onRecordingStart(sampleRate);
    } catch (error) {
      this.startFailureReason = `Streaming session failed to start: ${toErrorMessage(error)}`;
      getLogger().warning(`[${this.name}] ${this.startFailureReason}`);
    }
  }

  finalize(
    audio: StopRecordingResponse,
    options?: TranscriptionSessionFinalizeOptions,
  ): Promise<TranscriptionSessionResult> {
    this.finalizePromise ??= this.runFinalize(audio, options);
    return this.finalizePromise;
  }

  private async runFinalize(
    audio: StopRecordingResponse,
    options?: TranscriptionSessionFinalizeOptions,
  ): Promise<TranscriptionSessionResult> {
    if (!this.inner) {
      return await this.transcribeRecording(audio, {
        metadata: {},
        warnings: [],
        recovered: false,
      });
    }

    const streamed = await this.finalizeInner(this.inner, audio, options);
    if (!streamed.failureReason || this.lifetime.signal.aborted) {
      return streamed;
    }
    if (streamed.failureCode) {
      getLogger().warning(
        `[${this.name}] not recovering (${streamed.failureCode}): ${streamed.failureReason}`,
      );
      this.inner.cleanup();
      return streamed;
    }

    getLogger().warning(
      `[${this.name}] transcript incomplete, recovering from recorded audio: ${streamed.failureReason}`,
    );
    this.inner.cleanup();
    return await this.transcribeRecording(audio, {
      metadata: streamed.metadata,
      warnings: [
        ...streamed.warnings,
        `Transcript incomplete (${streamed.failureReason}); re-transcribed the recorded audio`,
      ],
      recovered: true,
    });
  }

  cleanup(): void {
    this.lifetime.abort();
    this.inner?.cleanup();
  }

  supportsStreaming(): boolean {
    return this.inner?.supportsStreaming() ?? false;
  }

  setInterimResultCallback(callback: InterimResultCallback): void {
    this.inner?.setInterimResultCallback(callback);
  }

  private async finalizeInner(
    inner: TranscriptionSession,
    audio: StopRecordingResponse,
    options?: TranscriptionSessionFinalizeOptions,
  ): Promise<TranscriptionSessionResult> {
    if (this.startFailureReason) {
      return {
        rawTranscript: null,
        metadata: {},
        warnings: [],
        failureReason: this.startFailureReason,
      };
    }

    try {
      return await inner.finalize(audio, options);
    } catch (error) {
      return {
        rawTranscript: null,
        metadata: {},
        warnings: [],
        failureReason: toErrorMessage(error),
      };
    }
  }

  private async transcribeRecording(
    audio: StopRecordingResponse,
    context: Pick<TranscriptionSessionResult, "metadata" | "warnings"> & {
      recovered: boolean;
    },
  ): Promise<TranscriptionSessionResult> {
    const warnings = [...context.warnings];
    const sampleRate = audio.sampleRate ?? 0;
    const sampleCount = audio.samples?.length ?? 0;
    if (sampleRate <= 0 || sampleCount === 0) {
      getLogger().warning(`[${this.name}] no recorded audio to transcribe`);
      return { rawTranscript: null, metadata: context.metadata, warnings };
    }

    const timeoutMs = this.options.getAttemptTimeoutMs?.(
      (sampleCount / sampleRate) * 1000,
    );
    let failureReason = "Transcription failed";
    let lastError: unknown = null;

    for (let attempt = 1; attempt <= this.options.maxAttempts; attempt++) {
      try {
        const result = await this.runAttempt(audio, sampleRate, timeoutMs);
        getLogger().info(
          `[${this.name}] transcription attempt ${attempt} succeeded (${result.rawTranscript.length} chars)`,
        );
        return {
          rawTranscript: result.rawTranscript || null,
          metadata: result.metadata,
          warnings: [...warnings, ...result.warnings],
          ...(context.recovered ? { recovered: true } : {}),
        };
      } catch (error) {
        if (this.lifetime.signal.aborted) {
          return this.cancelled(context.metadata, warnings);
        }
        failureReason = toErrorMessage(error);
        lastError = error;
        if (error instanceof TranscriptionUnsupportedError) {
          return {
            rawTranscript: null,
            metadata: context.metadata,
            warnings,
            failureReason,
            failureCode: "provider_unsupported",
          };
        }
        warnings.push(
          `Transcription attempt ${attempt} failed: ${failureReason}`,
        );
        getLogger().warning(
          `[${this.name}] transcription attempt ${attempt}/${this.options.maxAttempts} failed: ${failureReason}`,
        );
        if (!isRetryableError(error)) {
          getLogger().warning(
            `[${this.name}] not retrying non-retryable error: ${failureReason}`,
          );
          break;
        }
      }

      if (attempt < this.options.maxAttempts) {
        const retryAfterMs = getRetryAfterMs(lastError);
        const delayMs = Math.min(
          retryAfterMs ?? this.options.retryDelayMs * attempt,
          MAX_RETRY_DELAY_MS,
        );
        try {
          await abortableDelay(delayMs, this.lifetime.signal);
        } catch {
          return this.cancelled(context.metadata, warnings);
        }
      }
    }

    return {
      rawTranscript: null,
      metadata: context.metadata,
      warnings,
      failureReason,
    };
  }

  private runAttempt(
    audio: StopRecordingResponse,
    sampleRate: number,
    timeoutMs: number | undefined,
  ): Promise<TranscribeAudioResult> {
    return runWithAttemptTimeout(
      (signal) =>
        this.options.transcribe({
          samples: audio.samples,
          sampleRate,
          signal,
        }),
      timeoutMs || null,
      this.lifetime.signal,
    );
  }

  private cancelled(
    metadata: TranscriptionSessionResult["metadata"],
    warnings: string[],
  ): TranscriptionSessionResult {
    return {
      rawTranscript: null,
      metadata,
      warnings,
      failureReason: CANCELLED_REASON,
    };
  }
}
