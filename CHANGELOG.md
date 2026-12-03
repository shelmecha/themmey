# Changelog

## Unreleased

- Antigravity CLI (agy): a Themmey status line (mode, model, context and the `/rename` title in the theme's accent), recolored on every pick. It is set up only when agy's `settings.json` exists, and a status line you set yourself is left alone.

## 0.2.0

- VS Code, VS Code Insiders, VSCodium, Cursor, Windsurf, Antigravity IDE, and Antigravity get live workbench, syntax, and terminal colors scoped to their Modern themes. Settings edits preserve the surrounding JSONC.
- Added Ghostty, Kitty, Alacritty, and iTerm2 sync. Warp, Herdr, and Orca now discover macOS and Linux installs.
- The glyph regression test covers the Windows Cascadia Mono, Linux DejaVu Sans Mono, and macOS Menlo / Meslo LG allowlist.

- Picker: one list with DARK, LIGHT and ♥ favorites tabs (Tab); ↑↓ try each theme on in every app, Enter keeps it and Esc undoes, quick keys `r` random, `f` favorite and `/` search; favorites are kept across sessions. Icons now need no Nerd Font.
- Terminals: they change only once Claude Code shows the picked theme, and a pick that turns them between dark and light asks first, since other open Claude Code windows keep their old colors until they restart. A try-on never turns them.
- Showcase site in `docs/`: browse, search and preview the themes, and copy the command for one.
- Showcase site: a cute retro look in pink that follows the system light or dark setting (the switch overrides it), and a palette icon for the plugin and the page.
- First pick: when Claude Code keeps its theme setting closed to plugins, Themmey opens `/theme` and names the entry to select one time, in place of a restart message that changed nothing.

## 0.1.0

- Initial release with 167 dark and light themes for Claude Code, Windows Terminal, Warp, Herdr, and Orca.
