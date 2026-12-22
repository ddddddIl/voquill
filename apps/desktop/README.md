# Voquill Desktop

Cross-platform voice-to-text desktop application built with Tauri 2 (Rust + TypeScript/React).

## Development

### Prerequisites

- Node.js 18+
- pnpm 10+
- Rust 1.77+
- Platform-specific dependencies (see [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/))

### Running Locally

Use platform-specific commands (required for native features):

```bash
pnpm run dev:mac          # macOS
pnpm run dev:windows      # Windows
pnpm run dev:linux        # Linux
pnpm run dev:linux:gpu    # Linux with GPU sidecar required
```

> **Note:** Do not use `pnpm run dev` directly—use the platform-specific commands above.

### Build & Quality

```bash
pnpm run build            # Build frontend
pnpm run lint             # Prettier check + oxlint
pnpm run lint:fix         # Format with Prettier + oxlint --fix
pnpm run test             # Run Vitest suite
pnpm run test:unit        # Run unit tests under src/
pnpm run test:integration # Run integration tests
pnpm run test:evals       # Run eval tests
pnpm run test:webdriver   # E2E smoke tests
```

## Project Structure

```
src/
├── actions/         # Business logic orchestration
├── components/      # React components
├── hooks/           # Reusable React hooks
├── i18n/            # Locale files (10 languages) and react-intl setup
├── repos/           # Data access (local SQLite / cloud Firebase)
├── state/           # Zustand state slices
├── strategies/      # Dictation and input strategies
├── tools/           # Assistant and paste tools
├── types/           # TypeScript types
└── utils/           # Pure utility functions

src-tauri/
└── src/
    ├── commands.rs  # Tauri commands (TypeScript ↔ Rust bridge)
    ├── app.rs       # Application setup
    ├── db/          # SQLite migrations (through 075_history_retention_limit.sql) and queries
    ├── domain/      # Rust domain models
    ├── platform/    # Platform-specific code (audio, clipboard transactions, keyboard, whisper)
    └── system/      # System utilities (models, GPU, tray)
```

## Architecture

**"Rust is the API, TypeScript is the Brain"**

- All business logic lives in TypeScript
- Rust provides capabilities (audio recording, transcription, system APIs)
- Zustand is the single source of truth for state

## Environment Variables

| Variable | Description |
|----------|-------------|
| `VITE_FLAVOR` | Environment: `dev`, `prod`, `emulators` (default), `enterprise`, or `enterprise-dev` |
| `VITE_USE_EMULATORS` | Connect to Firebase emulators |
| `VOQUILL_ENABLE_DEVTOOLS` | Open dev tools on startup |
| `VOQUILL_DESKTOP_PLATFORM` | Override platform detection |

## Key Fork Additions

Compared with `upstream/main`, this desktop app includes:

- **Pure mode**: local-only mode that materializes a local user, hides cloud/account/paywall UI, blocks cloud sync/remote I/O/telemetry/reporting, guards enterprise/onboarding routes, and defers Firebase Auth initialization.
- **OpenRouter audio transcription**: model picker, provider routing, zero data retention (`zdr`) privacy setting, OpenAI-compatible routing/cancellation support, HTTPS enforcement for OpenRouter endpoints, single-layer retry handling, whitespace-safe API key updates, and clearer `402` `in_flight_budget_exhausted` hints while preserving the original response payload.
- **Segmented transcription & per-segment retries**: global local settings in More Settings (`transcription-options.utils.ts`) for concurrency (`1–10`, default `1`), max segment duration (`10–3600` seconds, default `60`, fixed `5`-second overlap), and max attempts (`1–10`, default `3`). Uses shared retry-delay parsing (`transcription-retry.utils.ts`) with backoff while preserving completed segments, removes whole-recording retries in `recoverable-transcription-session.ts` and hidden retries in `packages/voice-ai` providers and `enterprise/gateway` STT calls, and forwards `AbortSignal`.
- **Multi-mode text insertion & safe clipboard**: per-app and global output policies (`074_output_insertion_modes.sql` with read-layer legacy compatibility), cross-platform clipboard transactions with snapshot restoration, raw exclusion marker preservation, and transaction locking, five newline modes for simulated typing, deterministic app target IDs, and non-blocking insertion-failure toasts.
- **History retention limit**: configurable limit in More Settings (`075_history_retention_limit.sql`) backed by unified transcription history cleanup, safe skipping when preferences are unknown, path-traversal validation, and transactional delete ordering.
- **Full desktop localization**: TypeScript-driven system tray labels, collision-free short-hash truncation in `formatjs-id`, complete `react-intl` coverage across all 10 locales (`1,148` keys each), and automated consistency checks in `src/i18n/locales.test.ts`.

## Internationalization

Uses [react-intl](https://formatjs.io/docs/react-intl/) with auto-generated message IDs across 10 locales (`de`, `en`, `es`, `fr`, `it`, `ko`, `pt`, `pt-BR`, `zh-CN`, `zh-TW`), including system tray menu labels driven from TypeScript.

```bash
pnpm run i18n:extract     # Extract messages to en.json (with pruning)
pnpm run i18n:sync        # Sync keys to other locales
pnpm run i18n             # Extract and sync in one step
```

### Adding Translations

1. Use `<FormattedMessage defaultMessage="..." />` or `useIntl()` in components
2. Run `pnpm run i18n` to update `src/i18n/locales/en.json` and propagate keys to other locales
3. Add translations to each locale file
4. Run `pnpm run test:unit` (includes `src/i18n/locales.test.ts`, which checks source extraction parity, key sync, non-empty values, and matching placeholders)

## Testing

```bash
# Run unit tests
pnpm run test:unit

# Install tauri-driver (one-time)
cargo install tauri-driver

# Run E2E tests
pnpm run test:webdriver
```

## IDE Setup

- [VS Code](https://code.visualstudio.com/)
- [Tauri extension](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode)
- [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer)
