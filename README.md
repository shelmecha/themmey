<p align="center">
  <img src="assets/banner.svg" alt="Themmey: 175 cute palettes for Claude Code" width="100%">
</p>

<p align="center">
  <b>Pick a pretty palette once and every app wears it.</b><br>
  made by <a href="https://github.com/shelmecha">shelmecha</a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-e594bf?style=for-the-badge&labelColor=2b252b"></a>
  <a href="https://shelmecha.github.io/themmey/"><img alt="175 themes" src="https://img.shields.io/badge/themes-175-9b6bdf?style=for-the-badge&labelColor=2b252b"></a>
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

Themmey is a theme picker for Claude Code on Windows, macOS, and Linux. Browse 175 palettes as color cards in four tabs, **DARK**, **LIGHT**, **WINDOWS**, and **♥ favorites**, and preview each one before applying it. One pick can recolor Claude Code, your IDE, and your terminal together.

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
| `Tab` / `Shift+Tab` | Switch between DARK, LIGHT, WINDOWS and ♥ favorites |
| `↑` / `↓` | Choose a theme. Every app tries it on as you go |
| `Enter` or a mouse click | Keep the theme |
| `Esc` | Put back the theme you had |
| `r` | Pick a random theme |
| `f` | Add or remove a favorite |
| `t` | Toggle optional classic console fonts in WINDOWS (default off) |
| `/` | Search by name (`Esc` clears the search) |

Type `/themmey <name>` to apply a theme directly (pass `--font` or `--no-font` to toggle optional era-matched console fonts and cell spacing on Windows themes: `Fixedsys Excelsior` (or `Courier New`) on Windows 3.1, `Lucida Console` on Command Prompt and Command Silver, `Consolas` on PowerShell, `Cascadia Mono` on Campbell, and installed IBM VGA or CRT pixel fonts or `Lucida Console` on MS-DOS, QBasic, and Phosphor Amber, with macOS and Linux counterparts, syncing line height, cell width, font size, and weights in Windows Terminal, Herdr, and Orca; if you already had `--font` on, run `/themmey <name> --font` once to refresh).

The terminals are shared by every Claude Code window, and each window keeps its colors until it restarts. So a pick that turns the terminals from dark to light (or back) asks first, and a try-on leaves them as they are.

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

Themmey finds `orca.exe` or `orca` on your `PATH` and also checks the standard macOS app bundle. Set `ORCA_CLI` to specify the executable and `THEMMEY_ORCA_SYNC_DIR` to use your own copy of the worker. When Orca is closed, `/themmey` also updates Orca's offline profile database (`orca-settings/sync-orca.mjs`, Node 22+ `node:sqlite`) with the active palette, `--font` era fonts/weights/line height/cursor style/smoothing (with full non-clobbering rollback in `retro-state.json`); if Orca is open, colors still update live while font/spacing changes wait until the next apply with Orca closed.

</details>

<details>
<summary><b>Herdr &amp; Orca DirectWrite proxy (Windows)</b></summary>

<br>

Herdr and Orca both draw terminals via DirectWrite on Windows. To match Windows Terminal's crisp `aliased` / `grayscale` rendering for classic Windows themes (`--font`), install the optional app-local DirectWrite proxy (`dwrite.dll`, requires Rust/Cargo):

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

First switch to a non-Windows theme (accepting any prompt to update the terminals) so retro window chrome, cursors, and fonts are restored cleanly from `retro-state.json` before deleting plugin files. Then choose your preferred theme in each app and run `/plugin uninstall themmey@themmey` in Claude Code. If you loaded the Orca worker, remove it from **Settings → Plugins → Development folders** and finally delete `~/.claude/themmey`.

- In IDE settings, remove the Themmey-managed Modern theme scopes from `workbench.colorCustomizations` and `editor.tokenColorCustomizations`.
- Remove the Ghostty theme directive, Kitty include, and Alacritty import for Themmey before deleting the corresponding theme files. Remove `DynamicProfiles/themmey.json` from iTerm2 after choosing a new default profile.
- Remove `themmey*.json` from `~/.claude/themes`, the **Themmey** schemes from Windows Terminal, the two Themmey YAML files from Warp, and `themmey.json` (plus `render.json`, if present) from the Herdr app's folder. If you installed the Windows DirectWrite proxy, run `node herdr-render/install.mjs --uninstall` (or delete `dwrite.dll` beside `herdr-app.exe`). Use the Herdr settings backups to restore earlier color overrides and terminal theme tables.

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
