<p align="center">
  <img src="assets/banner.svg" alt="Themmey: 200 cute palettes for Claude Code" width="100%">
</p>

<p align="center">
  <b>Pick a pretty palette once and every app wears it.</b><br>
  made by <a href="https://github.com/shelmecha">shelmecha</a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-e594bf?style=for-the-badge&labelColor=2b252b"></a>
  <a href="https://shelmecha.github.io/themmey/"><img alt="200 themes" src="https://img.shields.io/badge/themes-200-9b6bdf?style=for-the-badge&labelColor=2b252b"></a>
  <a href="#install"><img alt="Claude Code plugin" src="https://img.shields.io/badge/Claude%20Code-plugin-efa554?style=for-the-badge&labelColor=2b252b"></a>
  <img alt="Windows · macOS · Linux" src="https://img.shields.io/badge/platform-Windows%20%C2%B7%20macOS%20%C2%B7%20Linux-cbb1c5?style=for-the-badge&labelColor=2b252b">
</p>

<p align="center">
  <sub><b>WORKS WITH</b></sub><br>
  <a href="#what-a-pick-changes"><img alt="Claude Code" src="https://img.shields.io/badge/Claude%20Code-4a3547?style=flat-square"></a>
  <a href="#what-a-pick-changes"><img alt="Antigravity CLI" src="https://img.shields.io/badge/Antigravity%20CLI-4a3547?style=flat-square"></a>
  <a href="#what-a-pick-changes"><img alt="Pi" src="https://img.shields.io/badge/Pi-4a3547?style=flat-square"></a>
  <a href="#what-a-pick-changes"><img alt="Codex CLI" src="https://img.shields.io/badge/Codex%20CLI-4a3547?style=flat-square"></a>
  <a href="#what-a-pick-changes"><img alt="MCode CLI" src="https://img.shields.io/badge/MCode%20CLI-4a3547?style=flat-square"></a>
  <a href="#what-a-pick-changes"><img alt="DeepSeek Harness" src="https://img.shields.io/badge/DeepSeek%20Harness-4a3547?style=flat-square"></a>
  <a href="#what-a-pick-changes"><img alt="VS Code" src="https://img.shields.io/badge/VS%20Code-4a3547?style=flat-square"></a>
  <a href="#what-a-pick-changes"><img alt="VSCodium" src="https://img.shields.io/badge/VSCodium-4a3547?style=flat-square"></a>
  <a href="#what-a-pick-changes"><img alt="Cursor" src="https://img.shields.io/badge/Cursor-4a3547?style=flat-square"></a>
  <a href="#what-a-pick-changes"><img alt="Windsurf" src="https://img.shields.io/badge/Windsurf-4a3547?style=flat-square"></a>
  <a href="#what-a-pick-changes"><img alt="Antigravity" src="https://img.shields.io/badge/Antigravity-4a3547?style=flat-square"></a><br>
  <a href="#what-a-pick-changes"><img alt="Windows Terminal" src="https://img.shields.io/badge/Windows%20Terminal-4a3547?style=flat-square"></a>
  <a href="#what-a-pick-changes"><img alt="Ghostty" src="https://img.shields.io/badge/Ghostty-4a3547?style=flat-square"></a>
  <a href="#what-a-pick-changes"><img alt="Kitty" src="https://img.shields.io/badge/Kitty-4a3547?style=flat-square"></a>
  <a href="#what-a-pick-changes"><img alt="Alacritty" src="https://img.shields.io/badge/Alacritty-4a3547?style=flat-square"></a>
  <a href="#what-a-pick-changes"><img alt="iTerm2" src="https://img.shields.io/badge/iTerm2-4a3547?style=flat-square"></a>
  <a href="#what-a-pick-changes"><img alt="Warp" src="https://img.shields.io/badge/Warp-4a3547?style=flat-square"></a>
  <a href="#what-a-pick-changes"><img alt="Herdr" src="https://img.shields.io/badge/Herdr-4a3547?style=flat-square"></a>
  <a href="#what-a-pick-changes"><img alt="Orca" src="https://img.shields.io/badge/Orca-4a3547?style=flat-square"></a>
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#use">Use</a> ·
  <a href="#what-a-pick-changes">What a pick changes</a> ·
  <a href="#setup-notes">Setup notes</a> ·
  <a href="https://shelmecha.github.io/themmey/">Browse the themes ♥</a>
</p>

Themmey is a theme picker for Claude Code on Windows, macOS, and Linux. Browse 200 palettes as color cards in four tabs, **DARK**, **LIGHT**, **OS** (with **Windows**, **Mac**, and **Linux** sections), and **♥ favorites**, and preview each one before applying it. One pick can recolor Claude Code, your IDE, and your terminal together.

<p align="center">
  <a href="https://shelmecha.github.io/themmey/">
    <img src="assets/gallery.png" alt="The Themmey theme gallery: every palette as a card with its /themmey command" width="100%">
  </a>
</p>

## Install

### Pi coding agent

From a checkout of this repository with Node.js 22.18+ or 24+, run:

```bash
node scripts/install-pi-themes.mjs --extension
```

This adds all 200 palettes (`themmey-<slug>.json`) to `$PI_CODING_AGENT_DIR/themes` (default `~/.pi/agent/themes`) for Pi's `/settings` → **Theme** picker, plus the `/themmey` command extension in `extensions/themmey.ts`. Run `node scripts/install-pi-themes.mjs --check --extension` to verify. Omit `--extension` to install only the 200 themes. Existing custom themes and settings are preserved.

When Pi is installed (`~/.pi/agent/settings.json`), every `/themmey` pick from Claude Code, Antigravity (`agy`), Herdr, or Pi also updates `themes/themmey.json` and hot-reloads open Pi sessions live.

### Codex CLI

When Codex CLI is installed (`$CODEX_HOME/config.toml`, default `~/.codex/config.toml`), every `/themmey` pick from Claude Code, Antigravity (`agy`), Herdr, or Pi also updates `$CODEX_HOME/themes/themmey.tmTheme` (with WCAG AA ≥ 4.5:1 Markdown, diff, code, comment, and colored status-line scopes across all 200 palettes) and points `[tui].theme` at `"themmey"` when on an unset or built-in Codex theme (pinned static `themmey-<slug>` themes, custom `.tmTheme` selections, and non-Themmey `themmey.tmTheme` files stay untouched). Already-open Codex sessions cache terminal background colors (`OSC 10`/`11`) at startup, so restart or run `codex resume --last` after switching between dark and light mode.

To also install or upgrade all 200 static palettes (`themmey-<slug>.tmTheme`) for Codex's `/theme` picker, run `node scripts/install-codex-themes.mjs` from a checkout with Node.js 22.18+ or 24+. Run `node scripts/install-codex-themes.mjs --check` to verify the files. The static installer leaves `config.toml` and fonts alone, upgrades unmodified earlier Themmey-generated files cleanly in place, and stops before writing if any file has a personal edit.

### MCode CLI

MCode 0.8.9 hot-reloads the **Themmey** theme after a committed pick or when Themmey follows Claude Code's `/theme`. Both appearance slots (`themmey-dark.json` and `themmey-light.json`, carrying the active terminal palette so standalone or non-DEC-2031 terminals never fall back to built-in white/gray) provide a theme-tinted user-message box and WCAG AA text, status, Markdown, and syntax colors across canvas, chat, and diff surfaces. Themmey selects its live theme when MCode is using a built-in or unset theme; custom selections and explicit Themmey appearance pins are preserved.

Themmey uses MCode's data-directory priority (`MINIMAX_DATA_DIR`, `MAVIS_DATA_DIR`, `MINIMAX_PROFILE`, then `~/.minimax`). After first setup, restart any MCode session that opened before the theme directory existed, or select **Themmey** from `/theme` if the session already sees it. Herdr fast scroll previews bypass MCode so canceling with `Esc` (`--restore`) leaves MCode untouched; a manual named `--try-on` refreshes the managed MCode theme files without editing `tui-settings.json` (and a subsequent `--restore` leaves those previewed theme files in place until the next committed pick). Font-only toggles and font maintenance leave MCode files alone. Per-file version checks and best-effort rollback guard individual writes against concurrent edits.

### Claude Code

In Claude Code, run these commands and restart Claude Code.

```text
/plugin marketplace add shelmecha/themmey
/plugin install themmey@themmey
```

Themmey needs a Claude Code version that supports plugin modules ("mods"). If `/themmey` is not there after the restart, update Claude Code.

## Use

Type `/themmey` to open the picker.

| Key | What it does |
|---|---|
| `Tab` / `Shift+Tab` | Switch between DARK, LIGHT, OS, and ♥ favorites |
| `↑` / `↓` | Choose a theme. Every app tries it on as you go |
| `Enter` or a mouse click | Keep the theme |
| `Esc` | Put back the theme you had |
| `r` | Pick a random theme |
| `f` | Add or remove a favorite |
| `t` | Toggle era-matched retro console fonts in OS (default on) |
| `/` | Search by name (`Esc` clears the search) |

Type `/themmey <name>` to apply a theme directly (era-matched retro console fonts and cell spacing default to **on** for OS themes; pass `--no-font` to disable them or `--font` to re-enable/refresh them across Windows (`Windows 3.1`/`95`/`98`/`XP`/`Vista`/`7`, `Command Prompt`, `Command Silver`, `PowerShell`, `Campbell`, `MS-DOS`, `QBasic`, `Phosphor Amber`, `Phosphor Green`, `IBM 3270`), Mac (`Apple II`, `Classic Mac OS`, `System 7`, `Mac OS X Aqua`, `Mac OS X Pro`, `Mac OS X Homebrew`, `Amiga Workbench`, `Commodore 64`, `BBC Micro`, `Atari ST`), and Linux (`Linux TTY`, `XTerm`, `CDE`, `Ubuntu Human`, `GNOME Tango`, `DEC VT220`, `KDE Breeze`, `Haiku`), syncing font family, weights, line height, cell width, antialiasing, and cursor shape/blinking across supported terminals and VS Code-family IDEs). While browsing with `↑` / `↓`, previews stay instant using the best installed fallback alongside a `Missing font: <Name>` badge; when the target font is not yet installed, committing (`Enter`, click, or `/themmey <name>`) offers a 4-choice user-level font install prompt (no admin/UAC required). In the standalone CLI or Antigravity extension, you can also run `list [os|windows|mac|linux|dark|light|fav]` or `random [os|windows|mac|linux|dark|light|fav]` to filter by section.

In Herdr, OS themes sync both `font` and `ui_font`, so the terminal, Linear views, and Markdown prose use the same retro face. Switching to a non-OS theme or using `--no-font` restores the original settings, removes keys Themmey added, and preserves manual edits.

Manage the bundled offline retro font pack at the user level (tracked in `~/.claude/themmey/font-manifest.json` so pre-existing user fonts are never touched) with `/themmey fonts`:

- `/themmey fonts` or `/themmey fonts status` — show native, bundled, Nerd Font twin, or missing status across the 33 OS themes and 19 bundled fonts
- `/themmey fonts install [slug|all]` — install a single OS theme's font (by theme slug or font id) or `all` 19 bundled fonts to your user fonts folder
- `/themmey fonts sync` — install bundled fonts added since your last update and refresh outdated Themmey font files. This runs on its own at session start and after `node agy-plugin/install.mjs` once you have installed any Themmey font
- `/themmey fonts uninstall` — remove only Themmey-installed font files and user registry entries, restoring fallback fonts on the active OS theme
- `/themmey fonts reset` — reset `"Don't ask again"` and restore retro fonts to default **on**

The terminals are shared by every Claude Code window, and each window keeps its colors until it restarts. Picker previews, keeps, and `Esc` undo auto-switch terminals between dark and light directly; direct `/themmey <name>` commands ask first before flipping brightness.

On the first run, while Claude Code is still on one of its own themes, a highlight shows in the picker only. `Enter` applies the theme everywhere, and from then on each highlight is tried on live.

The picker glyphs use a Windows, macOS, and Linux terminal font allowlist.

## What a pick changes

A pick updates the configured apps on your machine.

| App | What happens |
|---|---|
| **Claude Code** | On your first pick, select **Themmey &lt;theme&gt; (picker)** in `/theme` once. If Themmey asks for a restart, restart Claude Code once. |
| **IDEs** | VS Code, VS Code Insiders, VSCodium, Cursor, Windsurf, Antigravity IDE, and Antigravity. Colors apply to **Default Dark Modern / Dark Modern** or **Default Light Modern / Light Modern**. Switch to a different IDE theme to use that theme's own colors. Themmey preserves `//` comments in `settings.json` outside its three managed values. |
| **Antigravity CLI (agy)** | Writes a native live-reloading JSON color theme (`~/.gemini/antigravity-cli/themes/themmey.json`) with WCAG AA readability across UI, diff, hover, search, and syntax roles on `agy v1.6.0+` and selects `"colorScheme": "themmey"` when on a built-in default (preserving `"adaptive"`, colorblind presets, and custom themes). Also manages the optional status line colors without replacing a custom `statusLine` or re-enabling `"enabled": false`. On Windows, the optional `agy-vt` filter adds a full-width theme-matched prompt bar, hides the prompt divider line, and removes Glamour's gray inline-code pill. |
| **Pi coding agent** | If Pi is installed (`~/.pi/agent/settings.json`), Themmey writes `themes/themmey.json` and sets `"theme": "themmey"` (leaving any custom non-Themmey theme alone), hot-reloading open Pi sessions live on every pick. |
| **Codex CLI** | If Codex CLI is installed (`~/.codex/config.toml`), writes `themes/themmey.tmTheme` with WCAG AA Markdown/diff/syntax scopes and points `[tui].theme` at `"themmey"` when on an unset or built-in default. |
| **MCode CLI** | Writes `themmey-dark.json` and `themmey-light.json` under MCode's data directory and selects `"themmey"` in `tui-settings.json` when on an unset or built-in theme, giving chat boxes a theme-matched tint instead of light-mode white. |
| **DeepSeek Harness (dsh-tui)** | If `~/.dsh-tui` exists, writes `themes/themmey.json` and selects `"themmey"` in `theme.json` when on an unset or built-in default (`auto`, `dark`, `light`). |
| **Terminals** | Windows Terminal (the active profile or the default profile), Ghostty, Kitty, Alacritty, iTerm2, Warp, Herdr, and Orca. Windows Terminal settings containing `//` comments are skipped. |

Themmey also styles short reply labels and headings such as `FYI:` and `Done`.

## Setup notes

<details>
<summary><b>iTerm2 (macOS)</b></summary>

<br>

Pick a theme once, then select **Themmey** in **Settings → Profiles → Other Actions → Set as Default**. Subsequent picks update the dynamic profile live.

</details>

<details>
<summary><b>Orca</b></summary>

<br>

Use Orca 1.4.251 or later.

1. Make sure that Themmey can find the Orca CLI. Put `orca` (`orca.exe` on Windows) on your `PATH`, or set `ORCA_CLI` to the executable. On macOS, Themmey also checks the standard app bundle.
2. Pick a theme with `/themmey`. On your first pick, also select **Themmey &lt;theme&gt; (picker)** in `/theme` when Themmey asks for it. If Themmey asks whether to change the terminals too, choose **Change the terminals**. Then Themmey copies a small Orca worker to `.claude/themmey/orca-sync` in your user folder.
3. In Orca, open **Settings → Plugins** and click **Turn on plugins**.
4. Click **Development folders…** and add `%USERPROFILE%\.claude\themmey\orca-sync` on Windows or `~/.claude/themmey/orca-sync` on macOS and Linux.
5. Review the worker (it asks only to change the appearance) and enable it.

Each pick after that also changes Orca. Themmey keeps the worker in that folder up to date.

To load from a shell, run `orca plugin dev load "$env:USERPROFILE/.claude/themmey/orca-sync"` in PowerShell or `orca plugin dev load "$HOME/.claude/themmey/orca-sync"` on macOS and Linux. Orca shows the requested permissions and the approval command.

Set `THEMMEY_ORCA_SYNC_DIR` to use your own copy of the worker. While Orca is open, the worker updates its colors live. Close Orca and apply the theme again to sync its palette, cursor, and retro font settings to the active profile. Offline sync uses Node with `node:sqlite` support and tracks the previous typography in `retro-state.json`.

</details>

<details>
<summary><b>Herdr pane header</b></summary>

<br>

`node agy-plugin/install.mjs` also installs a pane header for Herdr (`mods/themmey-pane`): Herdr's own sheet header with three looks under **Settings → Look → Pane header**. `Name and path` is Herdr's look, `Name only` drops the path, and `Colored name` also fills the focused pane's header with the applied theme's accent. A click on the pane name copies the pane's path (the header says `Path copied`), a right-click renames the pane, and every unfilled header has a thin line below it.

The palette button in a header's hover row opens **Pane color** (`mods/themmey-pane-colors`, installed and removed with the header): pick a color for that pane only. The chips follow the applied Themmey theme. `None` goes back to the Settings look, `Active` gives the focused pane the theme's active bar and the others its inactive bar. The 33 OS themes add an **OS colors** row of authentic title-bar colors, every other theme a **Theme colors** row, and each has a **Muted** row. Chip text stays WCAG AA (4.5:1) where the name sits; OS colors keep the era's caption color when it reads and switch to a readable ink when it doesn't, and scheme colors move into the theme's lightness range (no bright bars on a dark theme). An unfocused pane keeps its hue, muted; only the Active chip shows the era's inactive bar. A pick is stored as a slot key (not a hex) in Herdr's `shared.json` under `themmey.pane-colors`, so a theme switch gives the new theme's version of it. A colored header keeps the theme's border line under it; the popup's **Outline** switch turns it off for every pane.

Herdr restores the layouts it ships, so the header goes on a layout you duplicated (Herdr palette: **Duplicate layout**):

```powershell
node agy-plugin/install.mjs --herdr-pane-header <layout name>
```

A Herdr update keeps the header: Herdr replaces only its own mods and layouts, and each later `node agy-plugin/install.mjs` writes the mod again. `node agy-plugin/install.mjs --status` lists the layouts that use it (`herdrPaneLayouts`) and reports `herdrPaneBase: "changed"` when Herdr's own header differs from the one Themmey's was built from. `node agy-plugin/install.mjs --uninstall` puts Herdr's header back on those layouts.

</details>

<details>
<summary><b>Antigravity CLI prompt bar &amp; inline-code filter (<code>agy-vt</code>, Windows)</b></summary>

<br>

Antigravity CLI renders sent user prompts with a thin top rule and wraps inline code in Glamour's hardcoded gray pill. To turn sent prompts into a full-width theme-matched bar without the top divider line and keep inline code purely color-styled (with zero changes to `agy` itself), build and install the optional zero-dependency Windows ConPTY VT filter (requires Rust/Cargo):

```powershell
node agy-vt/install.mjs
```

This installs `~/.local/bin/agy-vt.exe` (safe even while another tab is running `agy-vt.exe`). Run `agy-vt -- agy` directly or wrap interactive TTY `agy` launches in your shell profile. `agy-vt` automatically loads Herdr's bundled OpenConsole `conpty.dll` when available for lossless VT, mouse, OSC 8, OSC 7577, and UTF-8 passthrough, and hot-reloads active theme colors from `~/.gemini/antigravity-cli/settings.json` and `themes/*.json` without holding file locks.

Environment toggles:

- `AGY_NO_VT=1` — bypass filtering cleanly
- `AGY_VT_KEEP_LINE=1` — keep the horizontal divider line above sent prompts
- `AGY_VT_PROMPT_BG=#rrggbb` — override the derived prompt bar background tint

To uninstall:

```powershell
node agy-vt/install.mjs --uninstall
```

</details>

<details>
<summary><b>Herdr &amp; Orca DirectWrite proxy (Windows)</b></summary>

<br>

Herdr and Orca both draw terminals via DirectWrite on Windows. To match Windows Terminal's crisp `aliased` / `grayscale` rendering for OS themes with retro fonts enabled, install the optional app-local DirectWrite proxy (`dwrite.dll`, requires Rust/Cargo):

```powershell
node herdr-render/install.mjs --target all
```

Pass `--target herdr` or `--target orca` to manage a single app (`--orca-dir <path>` overrides auto-detection). Once installed, `/themmey <theme> --font` syncs `~/.config/herdr-app/render.json` and Orca's `<appDir>/render.json` alongside sizing, weights, and cell spacing (restoring your originals when switching back). Fixed-grid bitmap fonts keep 1-bit `aliased` strokes at exact native integer multiples (`1x`, `2x`, ...) and automatically smooth with `ClearType` on fractional `Ctrl++`/`Ctrl+-` zoom (overrideable via `"zoomAntialiasingMode"` in `render.json`). To remove the proxy and revert to stock ClearType:

```powershell
node herdr-render/install.mjs --uninstall --target all
```

</details>

<details>
<summary><b>Uninstall</b></summary>

<br>

First run `/themmey fonts uninstall` (if you installed any bundled retro fonts) and close Orca before switching to a non-OS theme (accepting any prompt to update the terminals) so retro window chrome, cursors, and fonts are restored cleanly from `retro-state.json` before deleting plugin files. Then choose your preferred theme in each app and run `/plugin uninstall themmey@themmey` in Claude Code.

- If you loaded the Orca worker, remove it from **Settings → Plugins → Development folders** in Orca.
- If you use the Antigravity CLI, remove the `statusLine` entry in `~/.gemini/antigravity-cli/settings.json` only if its command runs `~/.claude/themmey/agy-statusline.mjs`.
- Delete `~/.claude/themmey` after these steps.

- In IDE settings, remove the Themmey-managed Modern theme scopes from `workbench.colorCustomizations` and `editor.tokenColorCustomizations`.
- Remove the Ghostty theme directive, Kitty include, and Alacritty import for Themmey before deleting the corresponding theme files. Remove `DynamicProfiles/themmey.json` from iTerm2 after choosing a new default profile.
- Remove `themmey*.json` from `~/.claude/themes`, the **Themmey** schemes from Windows Terminal (first choose a different scheme for each profile using one), the two Themmey YAML files from Warp, and `themmey.json` from the Herdr app's `themes` folder. If you installed the Windows DirectWrite proxy, run `node herdr-render/install.mjs --uninstall --target <herdr|orca|all>` for the apps you selected. Use the Herdr settings backups to restore earlier color overrides and terminal theme tables.

Backups of settings changed by the picker are under `~/.claude/backups`.

</details>

## Development

```powershell
claude plugin test .
claude plugin validate --strict .
node --test orca-sync/src/worker.test.mjs
node --test scripts/build-site-data.test.mjs
node --test scripts/icons.test.mjs
```

The showcase site is the static page in `docs/`. Its theme data, `docs/data.js`, comes from `hooks/themes.ts`. After a theme changes, write it again:

```powershell
node scripts/build-site-data.mjs
```

## Credits

Palette credits: [CREDITS.md](CREDITS.md). Upstream copyright lines and license texts: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

MIT license. See [LICENSE](LICENSE).
