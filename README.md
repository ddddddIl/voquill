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
- Multi-mode text insertion: safe clipboard transactions with snapshot restore and privacy exclusion markers, simulated typing with five newline modes, and platform-aware input routing.
- AI text cleanup: remove filler words and false starts automatically.
- Personal dictionary: create glossary terms and replacement rules so recurring names and phrases stay accurate.
- Full localization & history controls: 10 desktop UI languages (including a TypeScript-driven system tray menu) and configurable history retention limits with automatic cleanup.
- Batteries included: Tauri auto-updates, enterprise services, and shared utilities and types.
- Privacy first: You have full control over your data. Run Voquill against any backend you wish, even offline.

## Fork Changes (vs. Upstream)

This repository (`ddddddIl/voquill`) is maintained as a fork of [`voquill/voquill`](https://github.com/voquill/voquill). Compared with `upstream/main` (`99` commits ahead, `0` behind, `142` files changed), the main additions and fixes are:

### OpenRouter Audio Transcription & Privacy Routing

- Unified OpenRouter transcription handling across `packages/voice-ai` and `apps/desktop`, forwarding `provider` routing and zero data retention (`zdr`) settings.
- Added and refined `OpenRouterModelPicker` and `OpenRouterProviderRouting` components (including reactive favorite toggling, ZDR toggle, and checkbox-based data collection setting).
- Fixed API key updates so nullable fields can be cleared, hardened retry/error handling, and eliminated configuration queue, key-switching, and settings-save races.
- Added `packages/voice-ai/vitest.config.ts`, expanded OpenRouter and repo unit tests, and updated `.github/workflows/test-desktop-unit.yml`.

### Multi-Mode Text Insertion & Safe Clipboard Transactions

- Added shared output policy types (`packages/types/src/output-policy.types.ts`) and database migration `074_output_insertion_modes.sql` for global and per-app insertion and newline modes.
- Added a cross-platform safe clipboard transaction module (`apps/desktop/src-tauri/src/platform/clipboard/{mod,windows,macos,linux}.rs`) with snapshot restoration, privacy/history exclusion markers, and safer paste execution without implicit paste fallback.
- Added five newline modes for simulated typing, cancellation listener support, platform-capability checks for direct input (`input-capabilities.utils.ts`), and normalization for legacy insertion modes.
- Updated `AppKeybindingsDialog` and output routing/policy handling to expose and validate insertion settings cleanly.

### Internationalization & System Tray

- Moved system tray menu labels to TypeScript-driven `react-intl` localization (`system/tray.rs` and updated bindings), switched meeting timer updates to 1Hz formatted-duration subscriptions, and fixed tray language binding and update interruption issues.
- Completed `react-intl` wiring across settings dialogs, global components, and remaining action toasts, and standardized app-registration source wording (from `register`/`unregistered`/`app target` to clearer `add`/`added`/`this app` phrasing).
- Extracted and synced all 10 desktop locale files (`de`, `en`, `es`, `fr`, `it`, `ko`, `pt`, `pt-BR`, `zh-CN`, `zh-TW`) at `1,124` keys each.

### History Retention Limit & Unified Cleanup

- Added the history retention limit preference and database migration `075_history_retention_limit.sql`, exposed in `MoreSettingsDialog`.
- Replaced legacy dual-track audio pruning with unified transcription cleanup (`history-retention.utils.ts` and Rust backend commands), triggered immediately when the retention limit is saved.
- Regenerated `@voquill/desktop-native-apis` bindings and updated Chinese (`zh-CN`, `zh-TW`) localization entries.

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
