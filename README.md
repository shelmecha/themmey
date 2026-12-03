<p align="center">
  <img src="assets/banner.svg" alt="Themmey: 167 cute palettes for Claude Code" width="100%">
</p>

<p align="center">
  <b>Pick a pretty palette once and every app wears it.</b><br>
  made by <a href="https://github.com/shelmecha">shelmecha</a><br>
  <a href="https://shelmecha.github.io/themmey/">Browse all 167 themes on the site ♥</a>
</p>

<p align="center">
  <img alt="MIT license" src="https://img.shields.io/badge/license-MIT-e594bf?style=for-the-badge&labelColor=2b252b">
  <img alt="167 themes" src="https://img.shields.io/badge/themes-167-9b6bdf?style=for-the-badge&labelColor=2b252b">
  <img alt="Windows" src="https://img.shields.io/badge/platform-Windows-cbb1c5?style=for-the-badge&labelColor=2b252b">
</p>

Themmey is a Windows-only theme picker for Claude Code. Browse 167 palettes as color cards in three tabs, **DARK**, **LIGHT** and **♥ favorites**, and preview each one before applying it. One pick colors Claude Code, Windows Terminal, Warp, Herdr and Orca together.

## Install

In Claude Code, run these commands and restart Claude Code.

```text
/plugin marketplace add shelmecha/themmey
/plugin install themmey@themmey
```

## Use

Type `/themmey` to open the picker. Tab (and Shift+Tab) switches between DARK, LIGHT and ♥ favorites, ↑ and ↓ choose a theme and every app tries it on as you go, Enter or a mouse click keeps it, and Esc puts back the theme you had. Press `r` for a random theme, `f` to add or remove a favorite, and `/` to search by name (Esc clears the search). Icons use only characters that the default Windows and Mac terminal fonts have. Type `/themmey <name>` to apply a theme directly.

The terminals are shared by every Claude Code window, and each window keeps its colors until it restarts. So a pick that turns the terminals from dark to light (or back) asks first, and a try-on leaves them as they are.

A pick changes Claude Code, the active Windows Terminal profile (or the default profile if needed), Warp, the Herdr app, the Herdr terminal, and Orca when those apps are configured. Claude Code keeps its own theme setting for you to choose: your first pick opens Claude Code's `/theme`. Select the entry named **Themmey &lt;theme&gt; (picker)** one time. Picks then update Claude Code as you go. If Themmey asks for a restart instead, restart Claude Code once. A Windows Terminal `settings.json` that contains `//` comments is left as it is.

Themmey also styles short reply labels and headings such as `FYI:` and `Done`.

## Orca setup

Use Orca 1.4.251 or later.

1. Pick a theme one time with `/themmey`. This copies a small Orca worker to `.claude/themmey/orca-sync` in your user folder.
2. In Orca, open **Settings → Plugins** and click **Turn on plugins**.
3. Click **Development folders…** and add that folder (`%USERPROFILE%\.claude\themmey\orca-sync`).
4. Review the worker (it asks only to change the appearance) and enable it.

Each pick after that also changes Orca. Themmey keeps the worker in that folder up to date.

If you prefer a terminal, `orca plugin dev load "$env:USERPROFILE/.claude/themmey/orca-sync"` does the same as steps 2 to 4: it shows what the worker asks for and the command to run again to approve it.

Themmey finds `orca.exe` on your `PATH`; set `ORCA_CLI` to its full path if it is not there. Set `THEMMEY_ORCA_SYNC_DIR` to another folder if you keep your own copy of the worker; Themmey does not write to that one.

## Uninstall

Choose your preferred theme in each app, then run `/plugin uninstall themmey@themmey` in Claude Code. If you loaded the Orca worker, remove it from **Settings → Plugins → Development folders** and delete `~/.claude/themmey`. To clean up generated themes, remove `themmey*.json` from `~/.claude/themes`, the **Themmey** schemes from Windows Terminal, `themmey-a.yaml` and `themmey-b.yaml` from Warp's themes folder, and `themmey.json` from the Herdr app's themes folder. Backups of settings changed by the picker are under `~/.claude/backups`.

## Development

```powershell
claude plugin test .
claude plugin validate --strict .
node --test orca-sync/src/worker.test.mjs
node --test scripts/build-site-data.test.mjs
```

The showcase site is the static page in `docs/`. Its theme data, `docs/data.js`, comes from `hooks/themes.ts`. After a theme changes, write it again:

```powershell
node scripts/build-site-data.mjs
```

Palette credits: [CREDITS.md](CREDITS.md)

MIT license. See [LICENSE](LICENSE).
