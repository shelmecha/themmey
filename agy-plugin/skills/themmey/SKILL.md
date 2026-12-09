---
name: themmey
description: "Preview or apply 190 dark, light, and vintage OS (Windows, Mac, Linux) color themes with era-matched retro styling across Herdr, Windows Terminal, Orca, IDEs, Claude Code, and agy (/themmey [theme|random|list|fav|fonts] [--font|--no-font])."
disable-model-invocation: true
---
Browse 190 themes across `dark`, `light`, `os` (`windows`, `mac`, `linux`), and `favorites` sections.
- `/themmey <name> [--font|--no-font]` — apply a theme; OS themes enable era-matched retro fonts, weights, cell spacing, and cursor style/blinking by default (pass `--no-font` to disable, `--font` to re-enable, and restore cleanly on switch).
- `/themmey fonts [status|install [slug|all]|uninstall|reset]` — inspect retro font availability, install user-level offline fonts (no admin/UAC), remove Themmey-installed fonts, or reset font prompt preferences.
- `/themmey list [dark|light|os|windows|mac|linux|favorites|<query>]` — list themes by section or query.
- `/themmey random [dark|light|os|windows|mac|linux|fav]` — pick a random theme from a section.
- `/themmey fav [name]` — toggle favorite on the active or named theme.
<!-- agy-themmey-skill -->
Run `node "${PLUGIN_ROOT}/themmey-cli.mjs"` if the PreInvocation hook did not already handle `/themmey`.
