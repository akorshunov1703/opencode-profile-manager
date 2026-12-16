# Changelog

All notable changes to this project will be documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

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
