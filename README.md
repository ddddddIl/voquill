<div align="center">

<img src="docs/graphic.png" alt="Voquill Logo" width="400" />

[![Discord](https://img.shields.io/discord/1454230702106345514?logo=discord&label=Discord&color=5865F2)](https://discord.gg/5jXkDvdVdt)

# Your keyboard is holding you back.

### Make voice your new keyboard. Type four times faster by using your voice.

<br/>

**[Visit our website →](https://voquill.com)**

<br/>
<br/>

**Dictation**

<img src="docs/demo.gif" alt="Voquill Demo" width="600" style="border-radius: 12px;" />

<br/>
<br/>

**Assistant**

<img src="docs/assistant.gif" alt="Voquill Assistant" width="600" style="border-radius: 12px;" />

</div>
</br>

Voquill is an open-source, cross-platform AI voice typing app that lets you dictate into any desktop application, clean the transcript with AI, and keep your personal glossary in sync. The repository contains the desktop and mobile apps, documentation site, enterprise services, CLI, and shared packages.

## Highlights

- Voice input everywhere: overlay, hotkeys, and system integrations work across macOS, Windows, and Linux.
- Choose your engine: run Whisper locally (with optional GPU acceleration) or point to a cloud provider of your choice, including OpenRouter with provider routing and zero data retention options.
- Configurable segmented transcription: adjust concurrency, max segment duration, and per-segment retries with backoff while keeping completed segments and forwarding abort signals.
- Multi-mode text insertion: safe clipboard transactions with snapshot restore and privacy exclusion markers, simulated typing with five newline modes, and platform-aware input routing.
- AI text cleanup: remove filler words and false starts automatically.
- Personal dictionary: create glossary terms and replacement rules so recurring names and phrases stay accurate.
- Full localization & history controls: 10 desktop UI languages (including a TypeScript-driven system tray menu) and configurable history retention limits with automatic cleanup.
- Pure mode: local-only operation that materializes a local user, hides cloud/account/paywall UI, and blocks cloud sync, telemetry, remote I/O, and background network side effects.
- Batteries included: Tauri auto-updates, enterprise services, and shared utilities and types.
- Privacy first: You have full control over your data. Run Voquill against any backend you wish, even offline.

## Fork Changes (vs. Upstream)

This repository (`ddddddIl/voquill`) is maintained as a fork of [`voquill/voquill`](https://github.com/voquill/voquill). Compared with `upstream/main`, the main additions and fixes are:

### Pure Mode (Local-Only Operation)

- Added a pure mode setting and state that hide cloud model options, account/community entries, paywalls, and remote sender/receiver controls.
- Enforced local-only boundaries across repos, pipelines, agents, and side effects: disables cloud modes, note cloud sync, remote output/receiver, telemetry, and transcription flagging/audio uploads, and defers Firebase Auth initialization on startup.
- Materializes a local user row when missing while preserving onboarding state, name, word count, and streak; clears residual `draft.auth` state and guards enterprise/onboarding routes.

### OpenRouter Audio Transcription & Privacy Routing

- Unified OpenRouter transcription handling across `packages/voice-ai` and `apps/desktop`, forwarding `provider` routing and zero data retention (`zdr`) settings, including for OpenAI-compatible endpoints pointing at OpenRouter.
- Rejected plaintext `http` URLs for OpenRouter endpoints and propagated `AbortSignal` through transcription requests so cancellations abort in-flight calls.
- Restored OpenAI SDK default retry behavior for streaming/direct clients while passing `maxRetries: 0` on outer-retried paths to avoid double retries, and filtered whitespace-only values in `api_key_update`.
- Added clear guidance to OpenRouter `402` `in_flight_budget_exhausted` responses while preserving the original error payload, advising users to wait for in-flight requests to finish or add credits.
- Added and refined `OpenRouterModelPicker` and `OpenRouterProviderRouting` components (including reactive favorite toggling, ZDR toggle, and checkbox-based data collection setting).
- Added `packages/voice-ai/vitest.config.ts`, expanded OpenRouter/OpenAI and repo unit tests, and updated `.github/workflows/test-desktop-unit.yml`.

### Segmented Transcription & Per-Segment Retries

- Added global local transcription options in `MoreSettingsDialog` backed by `local.state.ts` and `transcription-options.utils.ts`: concurrency (`1–10`, default `1`), max segment duration (`10–3600` seconds, default `60`, with a fixed `5`-second segment overlap), and max attempts (`1–10`, default `3`).
- Replaced provider-specific hardcoded segment settings in `BaseTranscribeAudioRepo` with unified concurrent segmentation and bounded per-segment retries using backoff (`transcription-retry.utils.ts`), preserving already-completed segments.
- Consolidated retry control into per-segment retries by removing whole-recording retries from `recoverable-transcription-session.ts` (keeping streaming fallback, timeout, and cancellation handling) and removing hidden retries inside `packages/voice-ai` transcription providers and `enterprise/gateway` STT calls, while forwarding `AbortSignal` to providers.
- Updated desktop transcription integration tests and `docs/local-model-integration.md`, and added `packages/voice-ai/test/transcription-single-request.test.ts` to verify single-request provider behavior.

### Multi-Mode Text Insertion & Safe Clipboard Transactions

- Added shared output policy types (`packages/types/src/output-policy.types.ts`) and database migration `074_output_insertion_modes.sql` (schema-only column additions, with legacy `paste`/newline/clipboard values mapped in the read layer) for global and per-app insertion and newline modes.
- Added and hardened a cross-platform safe clipboard transaction module (`apps/desktop/src-tauri/src/platform/clipboard/{mod,windows,macos,linux}.rs`) with snapshot restoration, privacy/history exclusion markers (preserving raw marker bytes on Windows), empty-vs-unsupported format distinction on Linux, unsupported-format refusal on Windows, and transaction locking across keystroke wait and restore on macOS/Linux.
- Added five newline modes for simulated typing, cancellation listener support, platform-capability checks for direct input (`input-capabilities.utils.ts`), deterministic hash-based app target IDs, and toast feedback for insertion failures without interrupting the live dictation paste queue.
- Updated `AppKeybindingsDialog` and output routing/policy handling to expose and validate insertion settings cleanly.

### Internationalization & System Tray

- Moved system tray menu labels to TypeScript-driven `react-intl` localization (`system/tray.rs` and updated bindings), switched meeting timer updates to 1Hz formatted-duration subscriptions, and fixed tray language binding and update interruption issues.
- Completed `react-intl` wiring across settings dialogs, global components, and remaining action toasts, converted provider placeholder messages to `defineMessages`, and standardized app-registration source wording.
- Updated `formatjs-id` to append an 8-character SHA-256 short hash when truncating long keys to avoid collisions, synced all 10 desktop locale files (`de`, `en`, `es`, `fr`, `it`, `ko`, `pt`, `pt-BR`, `zh-CN`, `zh-TW`) at `1,148` keys each, and added `apps/desktop/src/i18n/locales.test.ts` to verify source extraction parity, key sync, non-empty values, and matching placeholders.

### History Retention Limit & Unified Cleanup

- Added the history retention limit preference and database migration `075_history_retention_limit.sql`, exposed in `MoreSettingsDialog`.
- Replaced legacy dual-track audio pruning with unified transcription cleanup (`history-retention.utils.ts` and Rust backend commands), skipping automatic cleanup when preferences are not yet loaded or fail to read, enforcing a minimum limit of `1`, and aligning ordering (`timestamp DESC, rowid DESC`) with list queries.
- Hardened audio path validation against `..` traversal (with canonicalization when files exist) and updated deletions to read audio paths within the same transaction, delete the database row first, and then best-effort remove the audio file.
- Regenerated `@voquill/desktop-native-apis` bindings and updated localization entries across all 10 languages.

See [apps/desktop/README.md](apps/desktop/README.md) for updated desktop development commands, structure, and localization notes.

## Screenshots

|                                                                                                                           |                                            |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| **Home** — Track your streaks, words per minute, and recent transcriptions at a glance.                                   | ![Home](docs/home-page.png)                |
| **History** — Browse and replay past transcriptions with full audio playback.                                             | ![History](docs/history.png)               |
| **Writing Styles** — Switch between tones like Polished, Verbatim, and Chat to control how your voice sounds on the page. | ![Writing Styles](docs/writing-styles.png) |
| **Dictionary** — Add custom terms and replacement rules so Voquill always spells your words correctly.                    | ![Dictionary](docs/dictionary.png)         |
| **Providers** — Bring your own API key and choose your preferred transcription and post-processing provider.              | ![Providers](docs/providers.png)           |

## License

Unless otherwise noted, Voquill is released under the AGPLv3. See `LICENCE` for the complete terms and third-party attributions.

## Contributing

See [docs/getting-started.md](docs/getting-started.md) for setup instructions and architecture details.

We love our community! Thank you to everyone who has contributed to upstream Voquill and this fork!

<a href="https://github.com/voquill/voquill/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=voquill/voquill" />
</a>
