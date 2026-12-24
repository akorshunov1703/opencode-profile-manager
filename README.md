<div align="center">

# opencode-profile-manager

### Model profiles for OpenCode agents

Switch providers, models and reasoning effort for the default model and every agent with saved profiles — from the GUI, TUI or slash command.

[Quick start](#quick-start) · [Usage](#usage) · [What is it](#what-is-opencode-profile-manager) · [Why](#why-opencode-profile-manager) · [Screenshots](#screenshots) · [How it works](#how-it-works) · [Security](#security-and-privacy) · [License](LICENSE)

![version](https://img.shields.io/badge/version-2.1.0-369eff?labelColor=black&style=flat-square)
![license](https://img.shields.io/badge/license-MIT-white?labelColor=black&style=flat-square)
![OpenCode](https://img.shields.io/badge/OpenCode-V2-black?labelColor=black&style=flat-square)
![OpenCode Desktop + TUI](https://img.shields.io/badge/OpenCode-Desktop%20%2B%20TUI-black?labelColor=black&style=flat-square)
![localization](https://img.shields.io/badge/localization-EN%20%7C%20RU%20%7C%20ZH-ff80eb?labelColor=black&style=flat-square)

</div>

---

## Quick start

```powershell
opencode plugin add opencode-profile-manager
```

OpenCode downloads the package itself and adds the plugin entry to the global `opencode.jsonc` — no manual cloning is required. If the GUI part does not appear immediately, restart OpenCode Desktop.

OpenCode 2.6+ uses the Psychoscript GUI in this release. On OpenCode 2.5 and earlier, install the previous Solid GUI release: `opencode plugin add opencode-profile-manager@1.0.0`.

Requirements: OpenCode 2.6+ Desktop for the Psychoscript GUI (contract 1.21, experimental); the TUI part is experimental and untested.

## Usage

- **Settings → Profiles**: pick a profile (applies immediately after preview confirmation), edit provider/model/effort drafts and press **Apply**.
- **Slash**: `/profile` opens the profile picker; `/profile <name>` selects by name or label.
- **Profile indicator**: choose one placement — side panel, pill above composer, bottom window strip, tab bar indicator, TUI `sidebar.footer` — or hide it (`none`). Only one placement is active at a time.
- **Model picker**: choose a provider, search by id or name, filter favorites with ★, see `[image]`/`[pdf]` markers, and choose reasoning effort per agent where variants exist.
- **Bulk actions**: apply the default model to all agents, copy a model and effort from one agent to the rest, or enable **Default model only** to change just the top-level `model`.
- **Undo**: the undo button (or `revert` RPC) restores the latest backup or a specific backup `id`; it is reversible.
- **Profile management**: save the current combination as a profile, duplicate, rename, export JSON (shown in a dialog), delete and import via RPC.
- **TUI**: the `profile` slash command selects a profile; the active profile is shown in `sidebar.footer` when the `tuiSidebar` indicator is selected.

## What is opencode-profile-manager

opencode-profile-manager is an OpenCode plugin that switches providers, models and reasoning effort for the default model and all agents through saved profiles. In 2.0.0 the GUI was rewritten on Psychoscript (OpenCode 2.6); the server, RPC and TUI layers are unchanged from 1.0.0. It edits the real config files — `opencode.jsonc` and `agents/*.md` — and keeps a short backup history, with a Psychoscript GUI for OpenCode 2.6+ (Settings → Profiles), a `/profile` slash command and a TUI entry. Profiles live globally in `~/.config/opencode/profiles/`, and the config files remain the source of truth for OpenCode.

## Why opencode-profile-manager

- **Config as the source of truth.** Profiles are written directly to `opencode.jsonc` (`model`, `agents.compaction.model`) and `agents/*.md` frontmatter (`model:`). There is no runtime transform, so subagents stay on the right model after a reload.
- **Auto-discovery of agents.** Agents are discovered dynamically from `agents/*.md`; `compaction` is read from `opencode.jsonc`. No agent list is hardcoded in a profile.
- **Validation against the live model catalog.** Profiles and UI drafts are checked against `ctx.model.list()` before anything is applied — unknown models or agents fail without touching files.
- **Preview before apply.** Every `select` / `apply` can be previewed as a read-only plan with a file diff and confirmation.
- **Atomic writes and reversible undo.** Changes are written through temp files and renames with rollback on failure; every change snapshots the previous files into `.profile-backup/history/` (depth 5). Revert snapshots the current state first, so repeated revert toggles between states A ↔ B.
- **GUI built for the flow.** Settings → Profiles has profile switching, saving the current combination, duplicate/rename/export/delete, per-agent model and effort selectors, bulk actions, default-model-only mode, and a profile indicator shown in one of five places (side panel, composer pill, bottom window strip, tab bar indicator, TUI `sidebar.footer`) or hidden.
- **TUI companion.** A TUI entry provides the `profile` slash command, a profile picker and a `sidebar.footer` indicator.
- **Localized UI.** GUI copy is available in English, Russian and Chinese, follows the host locale and falls back to English.
- **Provider-focused model picker.** Pick a provider, search models, mark favorites, see `[image]` / `[pdf]` capability markers and set reasoning effort per agent.
- **Sync across windows.** RPC `changed` events notify open windows after profile, agent, UI or backup mutations.

## Screenshots

> Screenshots show the v1 Solid GUI; they will be updated after visual verification of the Psychoscript GUI in OpenCode 2.6.

<div align="center">

<img src="docs/screenshots/profiles-settings.png" alt="Profiles settings — current profile, save, undo, duplicate/rename/export/delete" width="41%">
&nbsp;&nbsp;
<img src="docs/screenshots/models-settings.png" alt="Provider and agent models — provider, search, favorites, per-agent model & effort, bulk actions" width="41%">

<sub><b>Profiles settings</b> — current profile, save, undo, profiles management</sub>
&nbsp;&nbsp;·&nbsp;&nbsp;
<sub><b>Provider and agent models</b> — provider, search, favorites, per-agent model & effort, bulk actions</sub>

<br><br>

<img src="docs/screenshots/indicator-picker.png" alt="Profile indicator picker — one of: side panel, pill above composer, bottom window strip, tab bar indicator, TUI sidebar, don't show" width="560">

<br>

<sub><b>Indicator picker</b> — one of: side panel, pill above composer, bottom window strip, tab bar indicator, TUI sidebar</sub>

</div>

## How it works

- **Writes**: `select` and `apply` edit `model` and `agents.compaction.model` in `opencode.jsonc` (preserving comments and formatting via targeted string-span replacement) and the `model:` frontmatter line in each affected `agents/*.md`. Reasoning effort is written as `provider/model#effort`. Files outside the plan are untouched.
- **Validation**: models are checked against the live catalog from `ctx.model.list()`; agent names are checked against discovered agents; conflicts (duplicate or missing model lines, invalid JSON) fail before any write.
- **Atomic apply**: files are staged as temp files and renamed, with rollback from the pre-change snapshot on write failure.
- **Backups**: before each change the affected files are copied to `.profile-backup/history/<id>/` (depth 5, with `meta.json`); `revert` snapshots the current files first, then restores the target backup, so repeated revert toggles A ↔ B.
- **Preview**: `preview` runs the same planner read-only and returns `{ ok, noop, files, currentAfter }`; no files are written and no events are emitted.
- **Reload**: after writes the plugin waits for OpenCode's config watcher to report the expected agent models, with `ctx.agent.reload()` / `ctx.model.reload()` as fallback.
- **Events**: successful mutations emit the RPC `changed` event with a reason (`profile`, `agents.name`, `ui`, `backup`); the GUI refreshes with a 250 ms debounce.
- **UI state**: `indicator` and `favorites` are stored in OpenCode storage keys `ui.indicator` / `ui.favorites` with a `profile-ui.json` fallback file.

## Security and privacy

- The plugin runs locally inside OpenCode and writes only config-related files under the global OpenCode config directory: `opencode.jsonc`, `agents/*.md`, `profiles/*.json`, `profile-ui.json` and `.profile-backup/`.
- It does not collect telemetry, does not send data anywhere and contains no network calls, tokens or credentials. Network access happens only through OpenCode's own install/update commands.
- Profiles are local JSON files; nothing is uploaded or synchronized between machines.

## License

[MIT](LICENSE) © 2026 opencode-profile-manager contributors. See [LICENSE](LICENSE) and [CHANGELOG.md](CHANGELOG.md).
