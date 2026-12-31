# Changelog

## 0.18.0

- Themmey tells you when a new version is out (`hooks/updates.ts`): it looks at GitHub once a day when Claude Code opens, and `/themmey update` installs the new version.
  - Your Antigravity and Herdr copy updates along with it, also when Claude Code updated Themmey by itself.
  - `/themmey update off` stops the messages. There is no check when `DISABLE_AUTOUPDATER`, `DISABLE_UPDATES` or `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` is set.
- To get updates without typing anything, turn it on once in Claude Code: `/plugin`, **Marketplaces**, **themmey**, **Turn on auto-update**.

## 0.17.2

- Antigravity CLI text follows the arrow keys (`agy-plugin/themmey-cli.mjs`, `hooks/register.tsx`): moving through themes in the Herdr picker now recolors Antigravity too, not only Herdr and Claude Code. `Esc` puts the old colors back.
- Arrow keys no longer stop in the Claude Code picker (`hooks/register.tsx`): a key pressed while a theme was still being applied could get lost, move the focus to another button, or make the next `Enter` pick the wrong card.

## 0.17.1

- Fast paste in Antigravity CLI (`agy-vt/`, Windows):
  - Pasted text now shows almost at once. Before, `agy-vt` dropped the paste markers, so Antigravity handled a paste as single key presses and redrew the screen for each one.
  - To update, run `node agy-vt/install.mjs` and open a new Antigravity tab.
- The working icon in the Herdr pane header no longer spins (`herdr-mod/pane-header/main.js`).

## 0.17.0

- New dark theme (`hooks/themes.ts`), 201 themes in total: `Anti-Gravity Pink`, from the VS Code extension by hap4114, with its own 16 terminal colors, panels, borders, selection and cursor.
- Theme search ignores spaces and dashes, so `antigravity pink` finds `Anti-Gravity Pink` (Herdr, Claude Code, Antigravity).
- Removed Pi coding agent support (`hooks/theme.ts`, `hooks/register.tsx`, `pi-extension/`, `scripts/install-pi-themes.mjs`):
  - A `/themmey` pick no longer writes Pi's theme file or settings. The Pi theme installer and the Pi `/themmey` command are gone.
  - Files that earlier versions put in `~/.pi/agent` stay there. To remove them, first pick another theme in Pi (`/settings`), then delete `themes/themmey*.json` and `extensions/themmey.ts`.

## 0.16.2

- Antigravity CLI prompt bar on every row (`agy-vt/`, Windows):
  - A sent message that takes two or more rows now has the full-width bar on every row, including wrapped rows, typed line breaks, blank rows and pasted text. Before, rows after the first got a partial bar or none.
  - The bar stays while you scroll, select text with the mouse, or see only the lower part of a message. Tool calls, token lines, menus and the start banner stay without a bar.
  - To update, run `node agy-vt/install.mjs` and open a new Antigravity tab.

## 0.16.1

- Terminal colors (`hooks/themes.ts`, `hooks/theme.ts`):
  - Every theme now has its own 16 terminal colors instead of colors filled in from its syntax roles, which could show blue as orange. Theme files written by earlier versions are still recognized and updated.
  - Everforest Light and Everforest Dark use Everforest's green as their accent instead of pink.
- Faster theme try-on (`hooks/register.tsx`, `hooks/theme.ts`):
  - The picker waits less before a try-on and updates Herdr first. When the highlight moves on, the other apps wait for the theme it rests on.
  - The check for Themmey's own Codex theme files no longer slows down each switch.

## 0.16.0

- Native Antigravity CLI (`v1.6.0+`) theme sync & Windows prompt-bar filter (`hooks/theme.ts`, `hooks/register.tsx`, `agy-plugin/themmey-cli.mjs`, `agy-vt/`):
  - **Native `agy` CLI themes:** Every committed `/themmey` pick (and Claude Code `/theme` follow) now writes `~/.gemini/antigravity-cli/themes/themmey.json` with all 23 UI color roles and 13 syntax tokens meeting multi-surface WCAG AA (≥ 4.5:1) across plain, hover, search, and diff surfaces for all 200 palettes (`paintScreen: false` so your terminal canvas stays intact), and sets `"colorScheme": "themmey"` when `agy` is verified at `v1.6.0+` and on an unset or built-in default (preserving `"adaptive"`, colorblind presets, custom themes, custom status lines, and BOM/CRLF formatting with atomic CAS writes and seamless v1 upgrades).
  - **Antigravity CLI VT filter (`agy-vt/`, Windows):** Added a zero-dependency Rust ConPTY filter (`node agy-vt/install.mjs` -> `~/.local/bin/agy-vt.exe`, auto-loading Herdr's bundled OpenConsole `conpty.dll` for lossless VT/mouse/OSC 7577/UTF-8 passthrough) that paints a full-width prompt bar matching Claude Code's exact `userMessageBackground` across all 200 Themmey themes, removes the thin `border`-colored horizontal line above sent prompts, strips Glamour's hardcoded gray pill behind inline code while keeping syntax colors, and hot-reloads active theme changes without file locks (`AGY_NO_VT=1` disables wrapping; `AGY_VT_KEEP_LINE=1` keeps the divider line; `AGY_VT_PROMPT_BG=#rrggbb` overrides the bar tint).
- DeepSeek Harness (`dsh-tui`) live theme sync & interactive Pi `/themmey` picker (`hooks/theme.ts`, `hooks/register.tsx`, `pi-extension/themmey.ts`):
  - Every `/themmey` pick now writes `~/.dsh-tui/themes/themmey.json` and updates `~/.dsh-tui/theme.json` when `dsh-tui` is installed (preserving explicit custom selections), keeping tool cards and prompt chrome on the theme's own surface across all 200 palettes.
  - Updated Pi's `userMessageBg` to use the theme's calm widget/canvas surface instead of washing panels with saturated selection hues, and upgraded `pi-extension/themmey.ts` to an interactive tabbed `/themmey` TUI picker with live swatches and instant try-on.
- Light-mode selection highlights (`hooks/themes.ts`, `hooks/theme.ts`, `scripts/install-codex-themes.mjs`, `docs/data.js`):
  - Replaced syntax-colored `selection` values on 7 light palettes (`Ayu Light`, `Everforest Light`, `Flexoki Light`, `GitHub Light`, `Gruvbox Light`, `Rosé Pine Dawn`, `Solarized Light`) with authentic calm selection surfaces, updated Herdr `selected` row tinting to blend toward the background instead of neon HSL shifts, and preserved clean upgrades for existing Codex and MCode installs.
- Themmey showcase app (`docs/`, `scripts/build-site-data.mjs`):
  - Added a live version announcement pill linked to the latest GitHub Release and refreshed the supported-app tagline.

## 0.15.0

- Live Codex CLI & MCode CLI theme sync & light-mode readability (`hooks/theme.ts`, `hooks/register.tsx`, `agy-plugin/themmey-cli.mjs`, `herdr-mod/main.js`, `scripts/install-codex-themes.mjs`):
  - **Codex CLI:** Every committed `/themmey` pick (and Claude Code `/theme` follow) now writes `$CODEX_HOME/themes/themmey.tmTheme` (default `~/.codex/themes/themmey.tmTheme`) and updates `[tui].theme = "themmey"` in `$CODEX_HOME/config.toml` when Codex is on an unset or built-in theme (using host-level `ifVersion` checks with backups, skipping `config.toml` edits when file versioning is unavailable or during `--try-on` previews and Herdr `Esc` cancel restores, and preserving comments, multiline strings, CRLF/LF, pinned static `themmey-<slug>` themes, and custom `.tmTheme` picks).
  - Upgraded `toCodexTheme` (shared with `scripts/install-codex-themes.mjs`) to cover Codex CLI 0.179's Markdown (`markup.heading*`, `markup.bold*`, `markup.italic*`, `markup.underline.link*`, `markup.inline.raw*`, `markup.quote*`, `markup.list*`), diff (`markup.inserted.diff`, `markup.deleted.diff`, `markup.changed.diff`, `diff.*`), comment, and colored status-line scopes with WCAG AA (≥ 4.5:1) contrast on every emitted foreground across all 200 palettes, and fixed collapsed token colors on `everforest-light` and `rose-pine-dawn`.
  - `node scripts/install-codex-themes.mjs` cleanly upgrades unmodified v0.11.0 static `themmey-*.tmTheme` files in place while continuing to refuse overwriting any personal edit.
  - **MCode CLI:** Every committed `/themmey` pick (and Claude Code `/theme` follow) now writes both `$MINIMAX_DATA_DIR/tui/themes/themmey-dark.json` and `themmey-light.json` (honoring `MINIMAX_DATA_DIR`, `MAVIS_DATA_DIR`, `MINIMAX_PROFILE`, then `~/.minimax`) and points `tui/tui-settings.json` at `"themmey"` when on an unset or built-in MCode theme. MCode hot-reloads the live files with a per-theme tinted chat box (`userMessageBg`, replacing built-in `#F5F5F5` light-mode white), themed diff/composer/syntax surfaces, WCAG AA contrast across canvas, chat, and diff surfaces for all 200 palettes, host-level `ifVersion` checks, exact ownership protection, and `--try-on` / `--restore` / font-only isolation.

## 0.14.0

- Configurable Herdr text rendering (`herdr-render/src/lib.rs`, `hooks/theme.ts`, `hooks/register.tsx`, `agy-plugin/themmey-cli.mjs`, `agy-plugin/install.mjs`, `herdr-mod/main.js`, `herdr-mod/pane-header/main.js`):
  - Added **Text render** (`Auto` · `Modern` · `Retro`) to both **Herdr Settings → Look → Layout options** (`options.text_render`) and Themmey's Herdr picker (visible across all tabs, `Ctrl+G`), plus a **Spacing →** shortcut straight to Herdr's native line-height, cell-width, font, and weight controls.
  - Works uniformly across both OS and non-OS themes: **Modern** (`grayscale`) and **Retro** (`aliased`) apply to any theme while preserving user-owned font filters; **Auto** restores each theme's default (era rendering on OS themes, smooth grayscale on regular themes). CLI (`/themmey render`, `themmey-cli.mjs render`) also supports `crisp` (grid-fitted grayscale via `DWRITE_RENDERING_MODE1_NATURAL` in `dwrite.dll`) and `cleartype`.
  - Two-way sync between Herdr Settings, Themmey's picker, `render.json`, and `settings.json` prevents feedback loops, preserves CRLF/LF style, and refreshes existing wired layouts cleanly on `node agy-plugin/install.mjs`.

## 0.13.0

- Pi coding agent support (`hooks/theme.ts`, `hooks/register.tsx`, `scripts/install-pi-themes.mjs`, `pi-extension/themmey.ts`):
  - Every Themmey pick now writes `<PI_CODING_AGENT_DIR>/themes/themmey.json` (default `~/.pi/agent/themes/themmey.json`) in Pi's strict theme JSON schema with WCAG AA readability across primary text, selection, message, and tool surfaces for all 200 dark, light, and vintage OS palettes, and updates `settings.json` to `"theme": "themmey"` when Pi is installed (leaving any custom non-Themmey Pi theme untouched). Because Pi hot-reloads `<agent-dir>/themes/<name>.json`, open Pi sessions recolor live on every pick.
  - Install all 200 individual palettes into Pi's native `/settings → Theme` picker with `node scripts/install-pi-themes.mjs` (plus `--extension` to install the `/themmey` Pi command extension into `~/.pi/agent/extensions/themmey.ts`, and `--check` to verify). Existing custom themes and settings are never overwritten.

## 0.12.0

- Herdr pane header (`herdr-mod/pane-header`, `herdr-mod/pane-colors`, `agy-plugin/install.mjs`): click a pane name to copy its folder and see "Path copied" for a moment, right-click it to rename the pane. The tooltips, the `pane_header` option text and the layout text say so.
- Pane colors: a palette button in the header's hover buttons opens a popup with color chips for that pane only. The pick is stored as a slot key in Herdr's shared state (`themmey.pane-colors`), so Herdr updates and Themmey reinstalls leave it alone (it lives outside the mod folders), and a theme switch gives the pane the new theme's version of its slot. Stale pane ids are dropped at the next pick.
- Chips follow the Themmey theme in use: dark themes get dark chips and light themes light chips. Every theme gets "Theme colors" (built from its own palette) and "Muted" rows, with header text at WCAG AA (4.5:1) or better. The 33 OS themes get an "OS colors" row of authentic era title bars (gradients, bold text) instead of "Theme colors". "None" returns to the Settings > Look mode. "Active" gives the focused pane the theme's active title bar and the other panes its inactive one. An unfocused pane with its own color shows the same hue muted.
- A colored header keeps the theme's own border line below it, so it still reads apart from its terminal. The popup's "Outline" switch turns that line off for every pane (`themmey.pane-outline` in shared state, on by default).
- OS colors on the other kind of theme move into its lightness range (no bright bars on a dark theme), keep the era's caption color where it reads at 4.5:1 over the start of the bar, and otherwise take a readable ink; a far gradient end is pulled toward the start only when no ink could read across it. Per-pane OS chips dim to the same hue when unfocused; only the Active chip shows the era's inactive bar. Fitting scales lightness instead of clipping it, so white and grey stay apart, and a scheme color that still ends up looking like another is left out. Campbell offers Mica dark plus distinct Windows accent colors instead of five near-identical grays. Hovering a colored header's name shades away from its caption, so the name keeps its contrast.
- A saved slot the new theme lacks keeps its place in the first row (theme-2 on an OS theme is its second OS color) instead of showing as Active, and theme detection rebuilds the chips when any ANSI color changes. A plain install refreshes the Pane header option text in every wired layout, even with its keys in another order.
- Path text, the spinner, the "Needs you" badge and the buttons stay readable on every fill, gradients included.
- `node agy-plugin/install.mjs` installs and removes the new `themmey-pane-colors` mod next to `themmey-pane` (both under names Herdr does not ship), with the shared color files generated into each, and `--status` reports both.

## 0.11.2

- The agy picker and font prompt now signal that the command finished. Repeating the picker command leaves it open. If Herdr cannot read the settings, the picker retries once and offers Enter to retry again.
- Regular themes in Herdr use smooth grayscale antialiasing when the DirectWrite extension is installed. OS themes keep their own rendering. The picker saves font and rendering settings before previewing so a later switch can recover from an interruption. Pane names and header colors stay in place.

## 0.11.1

- Herdr pane header title width (`herdr-mod/pane-header`): removed the 260 px title cap so long pane titles expand across all available header width in `Name only` and `Colored name` modes, share up to 65% width in `Name and path` mode, show the full title in the hover tooltip, and keep hover buttons and `Path copied` confirmation non-shrinking.

## 0.11.0

- Install all 200 Themmey syntax palettes for the Codex CLI with `node scripts/install-codex-themes.mjs`. Choose one in `/theme`. The installer preserves the active selection, terminal settings, fonts and existing custom files.

## 0.10.0

- Semantic status-lead and bold lead-in coloring (`hooks/labels.ts`, `hooks/register.tsx`): bold STE status leads (`Done`, `In progress`, `Blocked` / `Blocked on you`) now paint in semantic theme tones (`success`, `warning`, `error`) with a 60-char prefix fallback, and short bold inline paragraph lead-ins (such as `**Verification:**`) paint in the active theme accent without affecting code fences, streaming fragments, or existing ALL-CAPS labels.

## 0.9.9

- Herdr pane header (`herdr-mod/pane-header`, `agy-plugin/install.mjs`): `node agy-plugin/install.mjs` installs `mods/themmey-pane`, Herdr's sheet header with three looks under Settings → Look → Pane header (name and path, name only, colored name that fills the focused pane's header with the theme accent), a right-click on the name that copies the pane's path, a hover highlight, and a line below unfilled headers. `--herdr-pane-header <layout>` puts it on a duplicated layout. The mod and the layout are outside what a Herdr update replaces, each install writes the mod again, `--status` reports the layouts that use it and whether Herdr's own header has changed, and `--uninstall` puts Herdr's header back.

## 0.9.8

- Font status reports the face the theme applies (`hooks/fonts.ts`): with both Pet Me 64 and C64 Pro Mono installed, the Herdr picker previews Pet Me 64 and `/themmey fonts status` lists it as bundled, as the theme uses it. `docs/fonts/PetMe64.LICENSE.txt` is stored byte-for-byte as shipped in `petme.zip` (`.gitattributes`).

## 0.9.7

- Era fonts bundled (`docs/fonts`, `hooks/fonts.ts`, `hooks/theme.ts`, `herdr-render/src/lib.rs`, `docs/styles.css`, `CREDITS.md`): Commodore 64 installs Kreative's Pet Me 64, BBC Micro installs Ben Harris's Bedstead (SAA5050 teletext, 20 px so each teletext pixel is two screen pixels), and Atari ST installs Atari ST 8x16, built from ntwk's BSD-licensed `atarist-font` BDF by `scripts/fonts/atarist-bdf-to-ttf.py` and drawn on its native 16 px grid. Each ships with its licence text; existing font users get them on the next update.
- Herdr's fixed-grid test now requires each size to sit on its DirectWrite grid (`scripts/build-site-data.test.mjs`).

## 0.9.6

- IBM 3270 bright black uses the x3270 `grey` (#BEBEBE) (`hooks/themes.ts`).
- The palette notes in `CREDITS.md` and the 0.9.4 entry state the bright-black 3:1 threshold and that ANSI black always takes the upstream value.
- The gallery's Phosphor Amber and Phosphor Green previews try the Ac437 and Mx437 MDA fonts before Glass TTY VT220, as the themes do (`docs/styles.css`).

## 0.9.5

- IBM 3270 scales (`hooks/theme.ts`): its outline font sits on no pixel grid, so Herdr no longer snaps it to the zoom grid and uses it as the UI font; it keeps 16 px (12 pt in Windows Terminal).
- IBM 3270 bright green and bright cyan use the x3270 values `PaleGreen` (#98FB98) and `PaleTurquoise2` (#AEEEEE) (`hooks/themes.ts`).

## 0.9.4

- Era cursors from primary sources (`hooks/theme.ts`, `docs/app.js`): MS-DOS and QBasic use the BIOS blinking underline; Windows Vista and 7 use the console window's default blinking underline; CDE (dtterm) and GNOME Tango (gnome-terminal) use a blinking block; Campbell uses the Windows Terminal bar.
- Upstream palettes where readable (`hooks/themes.ts`, `CREDITS.md`): Campbell, Command Prompt, MS-DOS, QBasic, Linux TTY, GNOME Tango, Mac OS X Pro and IBM 3270 take their upstream ANSI, foreground and background values, keeping the earlier lighter value only where the original falls below 3.5:1 (3:1 for bright black) on the theme background; ANSI black always takes the upstream value.
- IBM MDA renders on its real grid (`hooks/theme.ts`, `herdr-render/src/lib.rs`): the 9x14 MDA recreations are drawn at 16 px (12 pt in Windows Terminal), not 14 px, so Phosphor Amber and Phosphor Green no longer drop pixel rows; an installed MDA recreation now wins over Glass TTY VT220.
- Font fixes (`hooks/theme.ts`): Anonymous Pro (Mac OS X Aqua) stays at 13 px or more on screen and out of Herdr's UI font, because DirectWrite closes its `c` into `o` at 12 px; `ProFontIIx.ttf` resolves as `ProFontIIx`; Ubuntu Human falls back to Liberation Mono before Consolas; iTerm2 gets the PostScript names for Glass TTY VT220, IBM 3270 and VT323.

## 0.9.3

- Pixel fonts render on their grid at any Herdr zoom (`hooks/theme.ts`): Herdr multiplies `font_size` by its app `zoom`, so at zoom 0.9 a 16 px bitmap face landed on 14.4 screen pixels and dropped rows (`:` read as `!`, `.` as `,`). Fixed-grid faces now get the size that lands on a whole multiple of their native strike (16 px at zoom 0.9 is written as 17.7778).
- Herdr sidebar stays readable on bitmap themes (`hooks/theme.ts`): fixed-grid faces no longer go into `ui_font`, because mods size their own text off the pixel grid (`command` read as `connand`); your own UI font is kept.

## 0.9.2

- Herdr renders new bundled fonts without a restart (`agy-plugin/install.mjs`, `hooks/fonts.ts`): Herdr reads system fonts only at launch, so Topaz Unicode KS13, Glass TTY VT220 and IBM 3270 installed afterwards fell back to JetBrains Mono in terminals while the sidebar used the real face. Bundled fonts are now copied into Herdr's live-loaded `mods/themmey/fonts/` (and `herdr-app/fonts/` on font install, tracked in the manifest and removed on uninstall, never overwriting a user's own file).
- Amiga Workbench Herdr chrome (`hooks/themes.ts`): darker navy surfaces keep the orange pen vivid instead of being lightened to pale peach.

## 0.9.1

- Herdr picker favorites (`herdr-mod/main.js`): unfavoriting a theme in the Favorites tab now previews the theme the cursor lands on, so Enter never applies a theme you have not seen; a favorite that fails to save rolls back and shows `Favorite not saved`.
- Safer Herdr writes (`agy-plugin/themmey-cli.mjs`): Herdr `settings.json`, `render.json`, the Herdr theme file and the live Claude theme are written atomically, and Windows rename locks from antivirus or the indexer are retried before falling back.

## 0.9.0

- Fonts follow theme updates (`hooks/fonts.ts`, `hooks/register.tsx`, `agy-plugin/themmey-cli.mjs`, `agy-plugin/install.mjs`): once you have installed any Themmey font, each session start and each `node agy-plugin/install.mjs` installs bundled fonts added since your last update and rewrites outdated Themmey-owned font files. New `/themmey fonts sync` runs it on demand; users who never installed a Themmey font keep the per-theme install prompt.
- Ten new vintage OS themes (`hooks/themes.ts`), 200 themes and 33 OS themes in total: Windows gains `Phosphor Green` (IBM 5151 P39 phosphor, hue-mapped to `#00FF7C`) and `IBM 3270` (x3270 3279 colours); Mac gains `Mac OS X Homebrew`, `Amiga Workbench` (Workbench 1.x pens), `Commodore 64` (Pepto VIC-II), `BBC Micro` (MODE 7 teletext) and `Atari ST` (TOS / SM124 mono desktop); Linux gains `DEC VT220`, `KDE Breeze` (Konsole `Breeze.colorscheme`) and `Haiku` (Terminal `kTermDefaults`).
- Three new bundled open-licence fonts (`docs/fonts/`, `hooks/fonts.ts`, `CREDITS.md`): `Glass TTY VT220` (Unlicense), `IBM 3270` (BSD 3-Clause) and `Topaz Unicode KS13` (ISC), unmodified upstream files (16 bundled fonts, 4.3 MiB). Commodore 64 and BBC Micro probe a locally installed `Pet Me 64` / `C64 Pro Mono` / `Bedstead` first and fall back to the bundled `PxPlus IBM VGA8`; Homebrew, KDE Breeze and Haiku probe `Andale Mono` / `Hack` / `Noto Sans Mono` and fall back to the bundled Meslo LG S or DejaVu Sans Mono.
- Era metrics for the new themes (`hooks/theme.ts`, `herdr-render/src/lib.rs`, `docs/styles.css`, `docs/app.js`): aliased bitmap rendering and 1.0 cell height for CRT and home-computer eras, grayscale for IBM 3270, Homebrew, KDE and Haiku; native 8 px (Pet Me 64, C64 Pro Mono) and 16 px (Topaz Unicode KS13) Herdr grids; cursors matched to each machine (steady underline for 3270, blinking block for C64, Atari, VT220 and Haiku); no-bright intense text for Atari ST and BBC Micro; gallery chrome and prompts (`1>`, `READY.`, `>`, `READY`).

## 0.8.4

- Instant OS font preview & row font labels in Herdr picker (`herdr-mod/main.js`, `agy-plugin/install.mjs`, `agy-plugin/themmey-cli.mjs`): embedded every OS theme's era font directly in Herdr's generated `catalog.js` so `#thm-preview` renders in the theme's exact font immediately (0ms, fixed height to prevent vertical shift), added right-aligned font names on the far right of OS theme rows (and inline on OS rows in mixed tabs), and added a fast `--herdr-preview` try-on path plus pre-compiled `.mjs` runtime modules and async `spawn` (~7x faster live Herdr previews).
- Herdr `f32` float ownership fix (`hooks/theme.ts`): `sameSlotValue` now compares finite numbers via `Math.fround` equality so Herdr's Rust `f32` serialization (`13.3333` -> `13.33329963684082`, `1.02` -> `1.0199999809265137`) no longer marks `font_size` or `terminal_line_height` as `userOwned` and freeze bitmap OS font sizing.
- Faster DirectWrite proxy, batched Windows font installs, and local gallery fonts (`herdr-render/src/lib.rs`, `hooks/fonts.ts`, `docs/styles.css`): replaced per-glyph `Mutex` + config cloning with `RwLock` + `Arc<RenderConfig>` + 50ms atomic poll, added a thread-local `IDWriteFontFace` match/bitmap cache and reusable texture scratch buffer, batched multi-font Windows installs into one PowerShell `Add-Type` + `WM_FONTCHANGE` broadcast, and added `local(...)` ahead of `./fonts/*.ttf` in all 13 `@font-face` rules.

## 0.8.3

- Historically accurate OS theme fonts (`docs/fonts/`, `hooks/fonts.ts`, `hooks/theme.ts`, `herdr-render/src/lib.rs`, `docs/styles.css`, `CREDITS.md`): updated the bundled retro font pack to 13 unmodified upstream TrueType fonts (`PxPlus IBM VGA 9x16` for `MS-DOS` and `QBasic`, `PxPlus IBM VGA8` for `Linux TTY`, X11 `misc-fixed` `Fixed 6x13` with 13px DirectWrite grid support for `XTerm`, `Inconsolata` for `Windows Vista`/`7`/`PowerShell` non-Windows fallback, `Anonymous Pro` for `Mac OS X Aqua` non-macOS fallback, and `DejaVu Sans Mono` for `Ubuntu Human` and `Command Prompt`/`Command Silver`/`Windows XP` non-Windows fallback), retiring `TerminusTTF.ttf`, `gohufont-14.ttf`, and `UbuntuMono-R.ttf`.
- Era-accurate antialiasing, bold weights, and Windows Terminal intensity (`hooks/theme.ts`, `docs/styles.css`): switched `Windows XP` to `aliased` (XP default), `Campbell` to Windows Terminal's default `grayscale` and `400` weight, single-weight/conhost eras (`System 7`, `Linux TTY`, `Windows Vista`, `Windows 7`) to `400`, bold-capable Unix/macOS eras to `700`, and `wtIntenseTextStyle` to `'bright'` for 16-color VGA/VT/conhost eras versus `'none'` for 1-bit monochrome `Apple II`/`Classic Mac OS`/`System 7`.

## 0.8.2

- Herdr whole-app retro font sync (`hooks/theme.ts`): OS themes now sync Herdr's `ui_font` alongside `font` so Linear views, Markdown prose, and Herdr chrome match the terminal's retro font, while still snapshotting the original `ui_font` (or its absence), respecting manual edits, and restoring cleanly on non-OS themes or `--no-font`.
- Windows bundled retro font installer (`hooks/fonts.ts`): wrapped the PowerShell registration script in `& { ... }` so `powershell -Command` passes the base64 payload to `$args[0]` instead of failing with `CommandNotFoundException` during `/themmey fonts install` and `uninstall`, backed by a real Windows PowerShell regression test in `agy-plugin/themmey.test.mjs`.

## 0.8.1

- Antigravity CLI (`agy`) status line ownership (`hooks/theme.ts`): Themmey now treats an `agy` status line as its own only when the command runs `node` on `.claude/themmey/agy-statusline.mjs`, so a custom wrapper that merely names Themmey's script as an argument is never overwritten.
- Linux and macOS test runs (`hooks/picker.test.ts`): the in-memory file map normalizes paths when deleting, so the font uninstall and `/themmey fonts` tests pass on Ubuntu CI as well as Windows.
- Changelog correction: the 0.8.0 Orca entry now says Orca gets the same cursor shape (blink is not synced).

## 0.8.0

- Orca terminal sync and Herdr DirectWrite proxy updates (`orca-settings/sync-orca.mjs`, `herdr-render/install.mjs`, `hooks/theme.ts`, `hooks/register.tsx`): Themmey now writes the OS theme palette, era-matched font, smoothing, and cursor shape (the same shape as the other terminals) to Orca's own settings, with a non-clobbering rollback, and the Herdr DirectWrite installer can also detect and shim Orca.
- Antigravity CLI (`agy`) status line ownership: only the script at `.claude/themmey/agy-statusline.mjs` is managed by Themmey (a same-named script in another folder, or a longer file name in that folder, is yours and is left alone), and a Themmey status line you turned off (`"enabled": false`) stays off.
- `THIRD-PARTY-NOTICES.md` with the upstream copyright lines and license texts for the adapted palettes, linked from `CREDITS.md`, and clearer Orca setup and uninstall steps in `README.md`.

## 0.7.0

- 15 new vintage OS themes (`hooks/themes.ts`, 190 themes total): added 5 classic Windows eras (`Windows 95`, `Windows 98`, `Windows XP`, `Windows Vista`, `Windows 7` alongside the 8 existing Windows/DOS palettes for 13 Windows themes total), 5 vintage Mac themes (`Apple II`, `Classic Mac OS`, `System 7`, `Mac OS X Aqua`, `Mac OS X Pro`), and 5 vintage Linux themes (`Linux TTY`, `XTerm`, `CDE`, `Ubuntu Human`, `GNOME Tango`).
- `OS` tab with platform sections: replaced the `WINDOWS` tab with an `OS` tab grouped into distinct **Windows**, **Mac**, and **Linux** sections across the Claude Code TUI picker, native Herdr GPUI mod (with variable-height virtualization and OS sub-filters), Antigravity CLI (`/themmey list|random [os|windows|mac|linux]`), and web showcase (`docs/`).
- Full era-matched retro styling & clean restore: expanded `--font` / `t` retro styling (`retroFontOf`, `retroMetricsOf`, `retroCursorSpecOf`) to cover colors, era-matched font families, font weights, bold-weight suppression (`wtIntenseTextStyle` / `bold_font` / `[font.bold]`), line height / cell spacing, antialiasing mode, and cursor shape + blinking (`block`/`bar`/`underline` + blink state) across Windows Terminal, VS Code-family IDEs, Ghostty, Kitty, Alacritty, iTerm2, Herdr, Warp, Orca, and the web showcase, restoring user settings cleanly via `syncSlot` + `mergeRestoring` when switching away or disabling `--font`.
- Bundled retro font pack, guided user-level installer, and web `@font-face` (`docs/fonts/`, `hooks/fonts.ts`, `CREDITS.md`, `herdr-mod/main.js`, `agy-plugin/`): defaulted `OS` retro fonts ON (toggleable via `t` / `--no-font`), bundled 12 open-license historical `.ttf` fonts in `docs/fonts/` powering offline installation and live web showcase `@font-face`, added exact Nerd Font twin detection vs loose-lookalike distinction, commit-only 4-choice user-level install prompts across Claude Code (`$.ui.ask`), Herdr GPUI overlay, and `agy`, plus `/themmey fonts [status|install|uninstall|reset]` with manifest-tracked safe uninstall.

## 0.6.0

- Antigravity CLI (`agy`) `/themmey` plugin & standalone CLI (`agy-plugin/`, `node agy-plugin/install.mjs`): handles `/themmey` (`<name>`, `random`, `list`, `fav`, `font`, `--font`, `--no-font`, `--inline`) inside a `PreInvocation` hook at 0 model tokens without panicking `agy` `1.5.25` step scrubbing or intercepting multiline queued prompts, deduplicates replay/catchup wakeups across lagging transcripts, and persists favorites and `windowsFont` in a versioned atomic CAS store (`~/.claude/themmey/cli-store.json`) seeded read-only from Claude's plugin store.
- Native Herdr GPUI overlay mod (`herdr-mod/`): opens a native keyboard- and scroll-wheel-driven theme picker (`DARK`, `LIGHT`, `WINDOWS`, `♥`, search, `r` random, `f` favorite, `t` retro font, `Enter` keep, `Esc` undo) from `/themmey` in `agy` or `herdr-app do mod.open '{"name":"themmey"}'`, deduplicating per-session backups and keeping unmanaged baseline themes pane-only until `Enter`.
- Claude Code picker dark/light auto-switch (`hooks/register.tsx`): previewing, keeping (`Enter` or click), deferring via `/theme` live selection, and pressing `Esc` inside `/themmey` now switch terminals and synced apps between dark and light automatically without prompting, while direct non-picker `/themmey <name>` commands continue to ask before flipping terminal polarity.

## 0.5.0

- Era-matched Windows console fonts & cell spacing: `--font`, `--no-font`, and pressing `t` in the `WINDOWS` tab now select period-accurate fonts (`Fixedsys Excelsior` / `Courier New` on `Windows 3.1`, `Lucida Console` on `Command Prompt` and `Command Silver`, `Consolas` on `PowerShell`, `Cascadia Mono` on `Campbell`, and installed IBM VGA, `BigBlueTerm*`, `VT323`, CRT pixel fonts, or `Lucida Console` on `MS-DOS`, `QBasic`, and `Phosphor Amber`) with macOS and Linux counterparts (`fc-list` discovery), Windows Terminal active-profile font size matching, and synced line height, cell width, font weights, and intense text style across Windows Terminal, Herdr, Warp, and VS Code-family IDEs.
- Cross-session `retroLock` lease & non-clobbering rollback: serializes read-modify-write access to `~/.claude/themmey/retro-state.json` via versioned CAS leases (`acquireRetroLock`) so concurrent sessions or rapid applies never clobber user-owned font, weight, or sizing edits when restoring or switching themes.
- Herdr DirectWrite proxy (Windows): added optional app-local DirectWrite proxy (`herdr-render/` and `node herdr-render/install.mjs`) plus hot-reloaded `~/.config/herdr-app/render.json` so Herdr matches Windows Terminal's `aliased` / `grayscale` / `cleartype` rendering; fixed-grid pixel fonts keep 1-bit `aliased` strokes at native integer multiples (`1x`, `2x`, ...) and automatically smooth fractional `Ctrl++`/`Ctrl+-` zoom with `ClearType` (configurable via `"zoomAntialiasingMode"`).

## 0.4.1

- Single-source release manifest & CI hygiene: removed duplicate `plugins[].version` from `.claude-plugin/marketplace.json` so `.claude-plugin/plugin.json` is the single SemVer source, pinned GitHub Actions to 40-char commit SHAs with explicit top-level `permissions: contents: read`, and added `scripts/release-hygiene.test.mjs`.
- Cross-OS test matrix: expanded GitHub Actions CI to run `windows-latest` and `ubuntu-latest`, and normalized POSIX test-runner path resolution for mocked Windows drive/UNC paths in `hooks/picker.test.ts` so all 156 plugin tests pass on Linux as well as Windows.

## 0.4.0

- Windows section: a fourth `WINDOWS` tab in `/themmey` and on the showcase page with 8 classic Windows and DOS terminal themes (`Campbell`, `Command Prompt`, `MS-DOS`, `Phosphor Amber`, `PowerShell`, `QBasic`, `Command Silver`, and `Windows 3.1`), bringing the catalog to 175 themes. Windows Terminal gets matching classic titlebar chrome and cursor shapes (`vintage` or `filledBox`) without adding desktop wallpaper or OS chrome.
- Optional retro terminal font: retro fonts (`Lucida Console` or `Consolas` on Windows, `Monaco` on macOS, `DejaVu Sans Mono` on Linux) are off by default so your own font stays untouched. Press `t` in the `WINDOWS` tab, pass `--font` or `--no-font` to `/themmey`, or toggle `Retro font` on the web showcase to opt in; switching away or editing the font yourself restores or keeps your setting without overwriting manual changes across Windows Terminal, Herdr, Warp, and VS Code-family IDEs.
- Herdr `ui_font` protection: turning retro fonts on changes only Herdr's terminal `font` and `font_ligatures`, leaving `ui_font` untouched so panel and Linear UI glyphs stay sharp (and restoring any earlier `ui_font` snapshot automatically).
- Dark and colored-background contrast: `toWtScheme`, `toClaudeTheme`, `toHerdrColors`, `toVscodeColors`, `toOrcaRequest`, and `toAccent` now check contrast on dark themes as well as light ones while keeping `Sakura Fog` (`DEFAULT_THEME`) unchanged. Links, inline code, warnings, dim borders, and selected rows stay readable on colored backgrounds such as `QBasic` (`#0000AA`) and `PowerShell` (`#012456`) and across all 175 themes.
- Status line and icons without Nerd Fonts: `agy-statusline` replaces `⏵⏵` (`U+23F5`, missing from built-in Windows monospace fonts) with `»` (`U+00BB`) and adjusts custom session dot colors that would wash out against the active theme. `scripts/icons.test.mjs` now checks `hooks/`, `agy-statusline/`, `orca-sync/`, and `docs/` against Private Use Area glyphs.

## 0.3.0

- Windows Terminal: no more "invalid colorScheme" error dialog on launch. When a profile (or the profile defaults) names a color scheme that was deleted, applying a theme now points it at the Themmey scheme. Built-in schemes such as IBM 5153 are kept.
- Light themes: every terminal color now reads on its own background. A light theme keeps its palette's hues, darkened until each of the 16 ANSI colors, the cursor and the plain text show; before, 24 light themes sent the same dark-tuned colors to the terminals, where cyan sat at 1.05 to 1.66 to 1 against the background. A light palette whose own black is a background tint prints black as its text color.
- Light themes: the palettes adapted from other projects now carry that project's own colors. Catppuccin Latte, Gruvbox Light, Ayu Light, Flexoki Light, Rosé Pine Dawn and Cute Pink Light bring the 16 terminal colors their source ships, and the slots that held another color of the palette (Catppuccin's cyan and magenta, Gruvbox's blue, Ayu's cyan, Flexoki's blue, Everforest's yellow and blue, Solarized's blue) now hold the right one.
- Terminals: the text drawn on the cursor and on a selection now reads there. In 61 themes the cursor text or the selected text was the background's or the text's own color on a surface of the same tone (High Contrast's white selection with white text was 1 to 1); Ghostty, Kitty, Alacritty and iTerm2 now get an ink that shows.
- Light themes: the prompt border, the rate-limit fill, the Herdr accent and the VS Code accent borders show on the background, a selection keeps the theme's text readable on it, and the terminal's plain text meets the contrast body text needs.
- Antigravity CLI (agy): a Themmey status line (mode, model, context and the `/rename` title in the theme's accent), recolored on every pick. It is set up only when agy's `settings.json` exists, and a status line you set yourself is left alone.
- Herdr: the tab bar and sidebar always stand apart from the background, so the active tab shows as a tab in every theme. 88 of the 167 themes gave Herdr one flat color; those now get a slightly deeper bar, and the dim text stays readable on it. A palette that already sets its own bar color keeps it.
- Picker: a try-on shows about three times sooner. The wait before it starts is 150 ms (it was 500 ms), the apps are written together and not one after the other, and a try-on no longer waits for Orca's CLI.
- Herdr: the selected row and the small buttons always show on the bar. In 76 of the 167 themes one of them was nearly the bar's or the background's color; it now sits a few shades away, and its text stays readable. A palette's own button color and the terminal's text selection color stay as they are.
- Picker: a highlight that goes back to the theme in use is applied, also while an earlier try-on still writes.
- Picker: when it is opened again before a kept theme is fully written, it opens on that theme and Esc goes back to it.
- `/themmey <name>` waits for a pick that still writes, so every app ends on the named theme.
- Orca: a kept theme is sent again when the try-on call for it failed.
- Windows Terminal: every installed build (Stable, Preview, unpackaged) gets the scheme, not only the first one found.
- Warp and Herdr: a config table header with a comment after it is found, so the theme lines go into that table and no second table is added.
- With no home folder set, a pick stops with a clear message and writes nothing.
- Backups: a prompt that follows `/theme` while a try-on still writes makes its own backup of each file it changes.
- Picker: when it opens on a theme that is not Themmey's (the first run), a highlight shows in the pane only and Enter makes the first write. Esc then leaves every app as it was; before, the tried theme stayed in the terminals and editors.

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
