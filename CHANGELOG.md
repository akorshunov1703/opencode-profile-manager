# Changelog

All notable changes to this project will be documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [2.1.0] - 2026-12-24

### Added

- Per-agent provider selection with models from that provider and effort variants; the global provider dropdown is replaced by bulk provider/model/copy actions, and the root/default model is written without a variant.
- Pre-apply validation warnings, agent grouping (primary/subagent/system), JSON import via the registered `profiles.import` RPC, and best-effort live-session apply with an honest fallback status.
- Regression tests for single-file GUI loading.

### Changed

- Menu grouping is now Profiles → Agent models → Profile management → Indicator; warning and import messages localized in en, ru, zh.

### Fixed

- GUI loading by making `gui/init.js` a single self-contained file (removed `gui/model-utils.cjs` and its relative require).
- Profiles UI overflow and layout: wider selects, wrapped settings controls, stacked agent rows with one full-width controls line, aligned compaction row, readable import placeholder and group headings.

## [2.0.0] - 2026-12-17

### Changed

- Psychoscript GUI for OpenCode 2.6 (Rust), server/TUI/RPC compatible: `gui/plugin.toml`, `gui/init.js`, `gui/locales/{en,ru,zh}.json` replaced the Solid/CJS GUI (`src/gui.tsx`, `src/gui.css`, `dist/gui-experimental.cjs`).
- Package exports `./gui-experimental` now point to `./gui/plugin.toml`; the build step and Solid/Vite dev dependencies were removed.
- OpenCode 2.5 and earlier remain on 1.0.0 (`opencode plugin add opencode-profile-manager@1.0.0`).

## [1.0.0] - 2026-12-16

### Added

- Model profiles for OpenCode agents: default model plus per-agent model and reasoning effort.
- Auto-discovery of agents from `agents/*.md` and `compaction` from `opencode.jsonc`.
- Provider → model → effort picker with search, favorites and validation against the live model catalog.
- Read-only preview/diff with confirmation before applying changes.
- Save current combination as a profile; duplicate, rename, export, import; metadata (`label`, `description`, `order`).
- Backup history (depth 5) with reversible revert/undo (each revert snapshots the current state first).
- RPC `changed` events for syncing open windows.
- GUI localization: English, Russian and Chinese following the host locale with English fallback.
- GUI Settings → Profiles, `/profile` and `/profile <name>` slash commands, selectable profile indicators (panel, composer pill, window bottom strip, tab bar strip, TUI `sidebar.footer`).
- TUI plugin entry with `profile` slash command and sidebar footer.
- Config directory resolved from `XDG_CONFIG_HOME` / home directory so the plugin works when installed from npm/GitHub.
