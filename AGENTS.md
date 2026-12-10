# Themmey — Repo Rules & OS Theme Spec

Read this before adding or editing any theme, font, terminal adapter, or DirectWrite rule in `themmey`.

## Adding or Editing an OS Theme (`windows` / `mac` / `linux`)

Every OS theme must be **historically accurate to its hardware/OS era** — never guess, never substitute modern lookalikes when an authentic face or upstream open-license recreation exists, and never skip cross-OS fallbacks or metrics.

### 1. Historical Accuracy Rules (Research Primary Facts First)

Before writing code, verify the real OS/hardware defaults for the era:

- **Palette & contrast (`hooks/themes.ts`):**
  - Match the era's real hardware/OS palette (16-color CGA/EGA/VGA, conhost, Classic Mac, Aqua, CDE, GNOME Tango, Ubuntu, etc.) and keep every WCAG/ANSI contrast test in `hooks/theme.test.ts` green.
  - Set `os: 'windows' | 'mac' | 'linux'` (and `windows: true` ONLY when `os === 'windows'`).
- **Font face (`hooks/theme.ts` + `hooks/fonts.ts`):**
  - **Native OS face first** when preinstalled on that platform (e.g. `Consolas` on Windows Vista/7/PowerShell, `Lucida Console` on Windows XP/Command Prompt, `Monaco`/`Menlo` on macOS).
  - **Unmodified upstream open-license `.ttf`** in `docs/fonts/` for hardware/bitmap/cross-OS eras (e.g. VileR Oldschool PC Font Pack `PxPlus IBM VGA 9x16`/`VGA8`/`MDA`, `Fixedsys Excelsior`, X11 `misc-fixed` `Fixed 6x13`, `Print Char 21`, `ProFont`, `Inconsolata`, `Anonymous Pro`, `Meslo LG S`, `Liberation Mono`, `DejaVu Sans Mono`, `Cascadia Mono`).
  - **Never** bundle Nerd Font patched binaries or proprietary fonts; list exact Nerd Font twins only in `nfTwins` / `exactNfTwins`.
  - Keep `docs/fonts/` as the single binary source of truth (zero duplicate `.ttf`/`.otf`/`.woff2` files elsewhere in git; total `docs/fonts/` size 1–5 MB; valid SFNT checksum).
- **Antialiasing mode (`retroFontOf`):**
  - `aliased` — hardware text modes, CRT/bitmap eras, and pre-ClearType desktops (DOS, QBasic, MDA, Windows 3.1/95/98, Windows XP where ClearType was OFF by default, Apple II, Classic Mac OS, System 7, Linux TTY, XTerm, CDE, Phosphor Green, DEC VT220, Amiga Workbench, Commodore 64, BBC Micro, Atari ST).
  - `cleartype` — Windows ClearType eras (Windows Vista, Windows 7, PowerShell).
  - `grayscale` — macOS Quartz/CoreText (Mac OS X Aqua/Pro), FreeType Linux desktops (GNOME Tango, Ubuntu Human, KDE Breeze, Haiku), the IBM 3270 outline font, Mac OS X Homebrew, and modern Windows Terminal (`Campbell`).
- **Font weights & intense text (`retroMetricsOf`):**
  - Keep base `fontWeight: 400`.
  - **Single-weight / conhost / 16-color VGA eras** (MS-DOS, QBasic, Phosphor Amber/Green, Win 3.1/95/98/XP/Vista/7, Command Prompt, PowerShell, Linux TTY, IBM 3270, DEC VT220, Amiga Workbench, Commodore 64): `herdrBoldWeight: 400`, `wtIntenseTextStyle: 'bright'` (never synthetic bold).
  - **1-bit monochrome / no-bright eras** (Apple II, Classic Mac OS, System 7, Atari ST, BBC Micro): `herdrBoldWeight: 400`, `wtIntenseTextStyle: 'none'`.
  - **Bold-capable Unix / macOS eras** (Mac OS X Aqua/Pro/Homebrew, XTerm, CDE, GNOME Tango, Ubuntu Human, KDE Breeze, Haiku): `herdrBoldWeight: 700`.
  - **Modern Windows Terminal** (`Campbell`): `herdrBoldWeight: 400`, omit `wtIntenseTextStyle` override.
- **Native bitmap pixel grid (`retroMetricsOf` + `herdr-render/src/lib.rs`):**
  - Any fixed-grid bitmap font MUST declare its exact native pixel strike (`8`, `12`, `13`, `14`, `16`, or `20` px) in `HERDR_*PX_FACES` in `hooks/theme.ts` **and** in `bitmap_grid_base_px_lower` in `herdr-render/src/lib.rs` so DirectWrite renders crisp 1-bit aliased strokes at 1×/2× integer multiples and auto-smooths fractional zoom.
  - Herdr multiplies `font_size` by its app `zoom`: write fixed-grid sizes through `herdrZoomedGridSize` so the on-screen size stays a whole multiple of the strike, and keep fixed-grid faces out of `ui_font` (mod text sizes never land on the grid).
  - Keep `Math.fround` float tolerance in `sameSlotValue` (`hooks/theme.ts`) so Herdr's Rust `f32` serialization never falsely marks `font_size` or `terminal_line_height` as `userOwned`.
- **Cursor shape & blink (`retroCursorSpecOf`):**
  - Match the era's real cursor (`block` + blink for Apple II/Classic Mac/Ubuntu/CDE dtterm/GNOME Terminal/C64/Atari ST/VT220/Haiku; steady `block` for Phosphor Amber/OS X Pro/Homebrew/XTerm/Amiga/KDE Breeze; steady `underline` for IBM 3270; `bar` + blink for Campbell (Windows Terminal default)/System 7/Aqua; `underline`/`vintage` + blink for MS-DOS/QBasic (BIOS text-mode cursor)/Win 3.1/95/98/XP/Vista/7/Command Prompt/PowerShell/Linux TTY/Phosphor Green/BBC Micro (the Windows console defaulted to an underline cursor before Windows 10 1809)).
- **Window chrome (`wtWindowColors`, `docs/styles.css`, `docs/app.js`):**
  - Set era-accurate titlebar/frame colors in `wtWindowColors` (Windows themes) and matching card chrome/typography in `docs/styles.css` & `docs/app.js`.

### 2. Required File Checklist for Every New OS Theme

1. `hooks/themes.ts` — add the palette entry (one JSON line per theme, `os` + optional `windows: true`).
2. `hooks/theme.ts` — update `RETRO_FONT_FILES`, `retroFontProbesFor`, `retroFontOf`, `retroCursorSpecOf`, `wtWindowColors` (if Windows), `HERDR_*PX_FACES` (if fixed-grid bitmap), and `retroMetricsOf`.
3. `hooks/fonts.ts` — add `THEME_FONT_TARGETS[slug]` and (if adding a new font) `BUNDLED_FONTS` entry + `themeSlugs`. Set `bytesApprox` to the exact file size, because font sync rewrites a user's Themmey-owned copy whose size differs.
4. `docs/fonts/` — drop unmodified upstream `.ttf` if introducing a new bundled font.
5. `herdr-render/src/lib.rs` — add `bitmap_grid_base_px_lower` match + unit test if introducing a new fixed-grid bitmap font.
6. `docs/styles.css` & `docs/app.js` — add `@font-face` (always put `local(...)` ahead of `url("./fonts/...")`), era `.theme-card` font/line-height/chrome rules, and titlebar colors if needed.
7. `docs/data.js` — regenerate with `node scripts/build-site-data.mjs`.
8. `CREDITS.md` (& `THIRD-PARTY-NOTICES.md` if new license) — document upstream source URL, license, and SHA-256 of any bundled `.ttf`.
9. Tests — update `hooks/theme.test.ts` (including OS-theme contract assertions) and `scripts/build-site-data.test.mjs` if font list changed.

### 3. Verification & Sync Before Finishing

Run all checks before committing:

```bash
claude plugin validate --strict .
claude plugin test .
node --test agy-plugin/themmey.test.mjs orca-sync/src/worker.test.mjs orca-settings/sync-orca.test.mjs scripts/build-site-data.test.mjs scripts/icons.test.mjs herdr-render/install.test.mjs scripts/release-hygiene.test.mjs
cargo test --manifest-path herdr-render/Cargo.toml
```

Sync local installs when runtime, Herdr mod, or DirectWrite proxy changed:

```bash
node agy-plugin/install.mjs
node herdr-render/install.mjs --target all --no-restart   # only when herdr-render/ changed
```

For user-facing releases on `main`, bump `"version"` in both `.claude-plugin/plugin.json` and `agy-plugin/plugin.json`, add a matching top entry to `CHANGELOG.md`, and run `node C:/Users/Shelvi/.agents/bin/release-hygiene.mjs --check`.
