<p align="center">
  <img src="assets/banner.svg" alt="Themmey: 190 cute palettes for Claude Code" width="100%">
</p>

<p align="center">
  <b>Pick a pretty palette once and every app wears it.</b><br>
  made by <a href="https://github.com/shelmecha">shelmecha</a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-e594bf?style=for-the-badge&labelColor=2b252b"></a>
  <a href="https://shelmecha.github.io/themmey/"><img alt="190 themes" src="https://img.shields.io/badge/themes-190-9b6bdf?style=for-the-badge&labelColor=2b252b"></a>
  <a href="#install"><img alt="Claude Code plugin" src="https://img.shields.io/badge/Claude%20Code-plugin-efa554?style=for-the-badge&labelColor=2b252b"></a>
  <img alt="Windows · macOS · Linux" src="https://img.shields.io/badge/platform-Windows%20%C2%B7%20macOS%20%C2%B7%20Linux-cbb1c5?style=for-the-badge&labelColor=2b252b">
</p>

<p align="center">
  <sub><b>WORKS WITH</b></sub><br>
  <a href="#what-a-pick-changes"><img alt="Claude Code" src="https://img.shields.io/badge/Claude%20Code-4a3547?style=flat-square"></a>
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

Themmey is a theme picker for Claude Code on Windows, macOS, and Linux. Browse 190 palettes as color cards in four tabs, **DARK**, **LIGHT**, **OS** (with **Windows**, **Mac**, and **Linux** sections), and **♥ favorites**, and preview each one before applying it. One pick can recolor Claude Code, your IDE, and your terminal together.

<p align="center">
  <a href="https://shelmecha.github.io/themmey/">
    <img src="assets/gallery.png" alt="The Themmey theme gallery: every palette as a card with its /themmey command" width="100%">
  </a>
</p>

## Install

In Claude Code, run these commands and restart Claude Code.

```text
/plugin marketplace add shelmecha/themmey
/plugin install themmey@themmey
```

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

Type `/themmey <name>` to apply a theme directly (era-matched retro console fonts and cell spacing default to **on** for OS themes; pass `--no-font` to disable them or `--font` to re-enable/refresh them across Windows (`Windows 3.1`/`95`/`98`/`XP`/`Vista`/`7`, `Command Prompt`, `Command Silver`, `PowerShell`, `Campbell`, `MS-DOS`, `QBasic`, `Phosphor Amber`), Mac (`Apple II`, `Classic Mac OS`, `System 7`, `Mac OS X Aqua`, `Mac OS X Pro`), and Linux (`Linux TTY`, `XTerm`, `CDE`, `Ubuntu Human`, `GNOME Tango`), syncing font family, weights, line height, cell width, antialiasing, and cursor shape/blinking across supported terminals and VS Code-family IDEs). While browsing with `↑` / `↓`, previews stay instant using the best installed fallback alongside a `Missing font: <Name>` badge; when the target font is not yet installed, committing (`Enter`, click, or `/themmey <name>`) offers a 4-choice user-level font install prompt (no admin/UAC required). In the standalone CLI or Antigravity extension, you can also run `list [os|windows|mac|linux|dark|light|fav]` or `random [os|windows|mac|linux|dark|light|fav]` to filter by section.

Manage the bundled offline retro font pack at the user level (tracked in `~/.claude/themmey/font-manifest.json` so pre-existing user fonts are never touched) with `/themmey fonts`:

- `/themmey fonts` or `/themmey fonts status` — show native, bundled, Nerd Font twin, or missing status across the 23 OS themes and 12 bundled fonts
- `/themmey fonts install [slug|all]` — install a single OS theme's font (by theme slug or font id) or `all` 12 bundled fonts to your user fonts folder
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
| **Antigravity CLI (agy)** | If agy is installed, Themmey adds a status line (mode, model, context, and the `/rename` title in your theme's accent) and recolors it on every pick. A status line you configured yourself is never replaced. It needs Node on your `PATH`. |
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

1. Pick a theme one time with `/themmey`. This copies a small Orca worker to `.claude/themmey/orca-sync` in your user folder.
2. In Orca, open **Settings → Plugins** and click **Turn on plugins**.
3. Click **Development folders…** and add `%USERPROFILE%\.claude\themmey\orca-sync` on Windows or `~/.claude/themmey/orca-sync` on macOS and Linux.
4. Review the worker (it asks only to change the appearance) and enable it.

Each pick after that also changes Orca. Themmey keeps the worker in that folder up to date.

To load from a shell, run `orca plugin dev load "$env:USERPROFILE/.claude/themmey/orca-sync"` in PowerShell or `orca plugin dev load "$HOME/.claude/themmey/orca-sync"` on macOS and Linux. Orca shows the requested permissions and the approval command.

Themmey finds `orca.exe` or `orca` on your `PATH` and also checks the standard macOS app bundle. Set `ORCA_CLI` to specify the executable and `THEMMEY_ORCA_SYNC_DIR` to use your own copy of the worker.

</details>

<details>
<summary><b>Herdr DirectWrite proxy (Windows)</b></summary>

<br>

Herdr draws its terminal via DirectWrite on Windows. To match Windows Terminal's crisp `aliased` / `grayscale` rendering for classic Windows themes (`--font`), install the optional app-local DirectWrite proxy (`dwrite.dll`, requires Rust/Cargo):

```powershell
node herdr-render/install.mjs
```

Once installed, `/themmey <theme> --font` syncs `~/.config/herdr-app/render.json` alongside sizing, weights, and cell spacing (restoring your originals when switching back). Fixed-grid bitmap fonts keep 1-bit `aliased` strokes at exact native integer multiples (`1x`, `2x`, ...) and automatically smooth with `ClearType` on fractional `Ctrl++`/`Ctrl+-` zoom (overrideable via `"zoomAntialiasingMode"` in `render.json`). To remove the proxy and revert to stock ClearType:

```powershell
node herdr-render/install.mjs --uninstall
```

</details>

<details>
<summary><b>Uninstall</b></summary>

<br>

First run `/themmey fonts uninstall` (if you installed any bundled retro fonts) and switch to a non-OS theme (accepting any prompt to update the terminals) so retro window chrome, cursors, and fonts are restored cleanly from `retro-state.json` before deleting plugin files. Then choose your preferred theme in each app and run `/plugin uninstall themmey@themmey` in Claude Code. If you loaded the Orca worker, remove it from **Settings → Plugins → Development folders** and finally delete `~/.claude/themmey`.

- In IDE settings, remove the Themmey-managed Modern theme scopes from `workbench.colorCustomizations` and `editor.tokenColorCustomizations`.
- Remove the Ghostty theme directive, Kitty include, and Alacritty import for Themmey before deleting the corresponding theme files. Remove `DynamicProfiles/themmey.json` from iTerm2 after choosing a new default profile.
- Remove `themmey*.json` from `~/.claude/themes`, the **Themmey** schemes from Windows Terminal, the two Themmey YAML files from Warp, and `themmey.json` from the Herdr app's `themes` folder. If you installed the Windows DirectWrite proxy, run `node herdr-render/install.mjs --uninstall` (or delete `dwrite.dll` beside `herdr-app.exe`). Use the Herdr settings backups to restore earlier color overrides and terminal theme tables.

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

Palette credits: [CREDITS.md](CREDITS.md)

MIT license. See [LICENSE](LICENSE).
