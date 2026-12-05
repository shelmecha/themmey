// Pure conversions from a palette to application themes and the shared accent record.
import type { Accent, Theme } from '../types'
import { THEMES } from './themes'

export { THEMES } from './themes'

export const WT_PROFILE_GUID = '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}'

// Tokens that must stay with the daltonized (color-blind-safe) base: never overridden.
export const PROTECTED_TOKEN = /^(diff|success$|error$)/

type Rgb = [number, number, number]

const parse = (hex: string): Rgb => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as Rgb
const format = (rgb: readonly number[]): string =>
  '#' + rgb.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')

/** Blend `a` toward `b` by `t` (0..1). */
export function mix(a: string, b: string, t: number): string {
  const A = parse(a)
  const B = parse(b)
  return format(A.map((v, i) => v + ((B[i] ?? v) - v) * t))
}

/** Shift HSL lightness by `delta` (-1..1), keeping hue and saturation. */
export function lightness(hex: string, delta: number): string {
  const [r, g, b] = parse(hex).map(v => v / 255) as Rgb
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  let h = 0
  let s = 0
  let l = (max + min) / 2
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
    h /= 6
  }
  l = Math.max(0, Math.min(1, l + delta))
  if (s === 0) return format([l * 255, l * 255, l * 255])
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const channel = (t: number) => {
    if (t < 0) t += 1
    if (t > 1) t -= 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }
  return format([channel(h + 1 / 3) * 255, channel(h) * 255, channel(h - 1 / 3) * 255])
}

/** Relative luminance (0..1) of a #rrggbb color. */
export function luminance(hex: string): number {
  const [r, g, b] = parse(hex).map(v => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }) as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio (1..21) between two #rrggbb colors. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/** CIELAB color difference (ΔE 1976) between two #rrggbb colors. It counts hue as well as lightness; an eye sees a step from about 2.3. */
export function difference(a: string, b: string): number {
  const lab = (hex: string) => {
    const [r, g, bl] = parse(hex).map(v => {
      const s = v / 255
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }) as Rgb
    const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116)
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * bl) / 0.95047)
    const y = f(0.2126 * r + 0.7152 * g + 0.0722 * bl)
    const z = f((0.0193 * r + 0.1192 * g + 0.9505 * bl) / 1.08883)
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)] as const
  }
  const A = lab(a)
  const B = lab(b)
  return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2])
}

export const SUBTLE_CONTRAST = 2.5
export const TEXT_CONTRAST = 7
export const ROLE_CONTRAST = 4.5
export const LIGHT_SUBTLE_CONTRAST = 3.5
/** The least contrast a light theme's terminal color needs on its background: ANSI text and the cursor have to show. */
export const TERMINAL_CONTRAST = 3

/** `color` darkened (light `bg`) or lightened (dark `bg`) in 1% steps until it reaches `min`; unchanged if it already does.
 *  `lighten` sets the direction for a `bg` near the middle, where its own luminance does not tell the theme's. */
export function readableOn(bg: string, color: string, min: number, lighten = luminance(bg) < 0.5): string {
  const step = lighten ? 0.01 : -0.01
  for (let i = 0; i <= 100; i++) {
    const c = i === 0 ? color : lightness(color, step * i)
    if (contrast(bg, c) >= min) return c
  }
  return step < 0 ? '#000000' : '#ffffff'
}

/** Text drawn on `surface`: `color` moved until it reads there, or black or white when no step of it does.
 *  A mid-tone surface takes neither a light nor a dark ink far enough, so the better of the two ends wins. */
export function inkOn(surface: string, color: string, min = ROLE_CONTRAST): string {
  const ink = readableOn(surface, color, min)
  if (contrast(surface, ink) >= min) return ink
  return contrast(surface, '#000000') > contrast(surface, '#ffffff') ? '#000000' : '#ffffff'
}

export const preferenceOf = (theme: Theme): string => `custom:themmey-${theme.slug}`

/**
 * The one theme file the picker rewrites at each pick (~/.claude/themes/themmey.json) and the preference
 * that names it. Claude Code reads the theme preference only at start or from /theme, but it reloads a custom theme
 * file when the file changes (seen in 2.1.302): a preference that always names this file shows each pick at once.
 */
export const LIVE_SLUG = 'themmey'
export const LIVE_PREFERENCE = `custom:${LIVE_SLUG}`

/** The name /theme shows for the live file: the theme's own name with " (picker)". */
export const liveName = (theme: Theme): string => `Themmey ${theme.label} (picker)`

export type ClaudeTheme = { name: string; base: 'dark-daltonized' | 'light-daltonized'; overrides: Record<string, string> }

/** The live file's copy of a theme: the same colors as its own file, a name that tells the two apart in /theme. */
export function toLiveTheme(theme: Theme): ClaudeTheme {
  return { ...toClaudeTheme(theme), name: liveName(theme) }
}

/** The slug of the theme the live file holds, by its name; "" when the text is not a live file of a known theme. */
export function slugOfLiveTheme(text: string | undefined, themes: readonly Theme[] = THEMES): string {
  try {
    const name = (JSON.parse(text ?? '') as { name?: unknown }).name
    return themes.find(t => liveName(t) === name)?.slug ?? ''
  } catch {
    return ''
  }
}

/** Claude Code theme tokens derived from the palette. */
export function toClaudeTheme(theme: Theme): ClaudeTheme {
  const c = theme.colors
  // Dark themes lift message backgrounds toward light; light themes push them toward dark.
  const lift = (d: number) => lightness(c.bg, theme.dark ? d : -d)
  const ink = (hex: string, min = ROLE_CONTRAST) => inkFor(theme, hex, min)
  // A light theme draws its prompt border and its meter fill on the background: move them off it when the palette's own is too faint.
  const edge = (hex: string) => (theme.dark ? hex : readableOn(c.bg, hex, TERMINAL_CONTRAST, false))
  return {
    name: `Themmey ${theme.label}`,
    base: theme.dark ? 'dark-daltonized' : 'light-daltonized',
    overrides: {
      claude: ink(c.accent),
      text: ink(c.fg, TEXT_CONTRAST),
      inverseText: c.widget,
      inactive: ink(c.muted),
      subtle: ink(c.subtle, LIGHT_SUBTLE_CONTRAST),
      suggestion: ink(c.interface),
      permission: ink(c.purple),
      remember: ink(c.func),
      warning: ink(c.yellow),
      merged: ink(c.purple),
      promptBorder: edge(c.selection),
      planMode: ink(c.cyan),
      autoAccept: ink(c.func),
      bashBorder: c.yellow,
      ide: ink(c.constant),
      fastMode: ink(c.cls),
      effortUltra: ink(c.bool),
      userMessageBackground: lift(0.033),
      userMessageBackgroundHover: lift(0.065),
      bashMessageBackgroundColor: mix(c.bg, c.yellow, 0.03),
      memoryBackgroundColor: mix(c.bg, c.purple, 0.065),
      selectionBg: selectionBg(theme),
      rate_limit_fill: edge(c.accent),
      rate_limit_empty: lift(0.08),
      briefLabelYou: ink(c.interface),
      briefLabelClaude: ink(c.accent),
    },
  }
}

/** A text color as the theme shows it: light themes darken it to `min` contrast; dark themes keep the source color.
 *  The direction is the theme's, not the background's: a light theme with a deep background still darkens its text. */
function inkFor(theme: Theme, hex: string, min: number): string {
  return theme.dark ? hex : readableOn(theme.colors.bg, hex, min, false)
}

export type WtScheme = Record<string, string>

/** A light theme's selection background: the palette's own, lightened toward the page until the theme's text reads on it.
 *  A dark selection on a light page would otherwise paint the page's own dark text on itself. */
function selectionBg(theme: Theme): string {
  const c = theme.colors
  if (theme.dark) return c.selection
  for (let i = 0; i <= 100; i++) {
    const hex = mix(c.selection, c.bg, i / 100)
    if (contrast(hex, c.fg) >= ROLE_CONTRAST) return hex
  }
  return c.bg
}

/** The terminal cursor: the palette's own, or the nearest shade of it that shows on a light background. */
function cursorColor(theme: Theme): string {
  const c = theme.colors
  return theme.dark ? c.cursor : readableOn(c.bg, c.cursor, TERMINAL_CONTRAST, false)
}

/** Windows Terminal scheme, using the full ANSI palette when available. */
export function toWtScheme(theme: Theme): WtScheme {
  const c = theme.colors
  const up = (hex: string) => hex.toUpperCase()
  // A light theme's terminal colors are the palette's own, darkened until each reads on its background;
  // a dark theme keeps its palette as it is.
  const slot = (hex: string) => up(theme.dark ? hex : readableOn(c.bg, hex, TERMINAL_CONTRAST, false))
  // A light theme's plain text is the palette's, darkened until body text reads; a dark theme keeps its own.
  const text = up(theme.dark ? c.fg : readableOn(c.bg, c.fg, ROLE_CONTRAST, false))
  const head = {
    name: `Themmey ${theme.label}`,
    background: up(c.bg),
    foreground: text,
    cursorColor: up(cursorColor(theme)),
    selectionBackground: up(c.selection),
  }
  if (theme.ansi) {
    return {
      ...head,
      // Light themes still print plain text in ANSI white (see below), and their black has to read as text, not as a tint.
      ...Object.fromEntries(Object.entries(theme.ansi).map(([key, hex]) => {
        if (!theme.dark && (key === 'white' || key === 'brightWhite')) return [key, text]
        if (!theme.dark && key === 'black' && contrast(c.bg, hex) < TERMINAL_CONTRAST) return [key, up(c.fg)]
        return [key, slot(hex)]
      })),
    }
  }
  return {
    ...head,
    black: up(theme.dark ? c.widget : c.fg),
    red: slot(c.red),
    green: slot(c.green),
    yellow: slot(c.yellow),
    blue: slot(c.blue),
    purple: slot(c.func),
    cyan: slot(c.cyan),
    // Light themes: shells print plain text in ANSI white (PSReadLine's default token is ESC[37m),
    // so white and brightWhite must be readable on the light background, not a background tint.
    white: text,
    brightBlack: slot(c.subtle),
    brightRed: slot(c.error),
    brightGreen: slot(c.constant),
    brightYellow: slot(c.cls),
    brightBlue: slot(c.purple),
    brightPurple: slot(c.bool),
    brightCyan: slot(c.interface),
    brightWhite: theme.dark ? '#FFFFFF' : text,
  }
}

/** The appearance request sent to the bundled Orca worker. */
export function toOrcaRequest(theme: Theme) {
  const { name, cursorColor, purple, brightPurple, ...colors } = toWtScheme(theme)
  const terminal = Object.fromEntries(
    Object.entries({ ...colors, cursor: cursorColor!, magenta: purple!, brightMagenta: brightPurple! }).map(([key, hex]) => [key, hex.toLowerCase()]),
  )
  return { name: theme.label, mode: theme.dark ? 'dark' : 'light', terminal } as const
}

/** Orca executable candidates in PATH order. */
export function orcaCandidates(path: string | undefined, windows = path !== undefined && (path.includes(';') || /^[a-zA-Z]:[\\/]/.test(path))): string[] {
  return (path ?? '')
    .split(windows ? ';' : ':')
    .map(dir => dir.trim().replace(/^"|"$/g, '').replace(/\\/g, '/'))
    .filter(Boolean)
    .map(dir => `${dir.replace(/\/+$/, '')}/${windows ? 'orca.exe' : 'orca'}`)
}

// Warp's custom theme files in %APPDATA%\warp\Warp\data\themes. Warp does not reload a theme file that changes,
// so each pick writes the other file and points settings.toml at it; Warp reloads settings.toml at once.
export const WARP_FILES = ['themmey-a.yaml', 'themmey-b.yaml'] as const
export const warpThemeName = (theme: Theme) => `Themmey: ${theme.label}`

/** The theme file the next pick writes: the one settings.toml does not name now. */
export function nextWarpFile(settings: string | undefined): (typeof WARP_FILES)[number] {
  const first = new RegExp(`path\\s*=\\s*"(?:[^"\\\\]*[\\\\/])?${WARP_FILES[0].replace('.', '\\.')}"`)
  const active = (settings ?? '').split(/\r?\n/).some(line => !/^\s*#/.test(line) && first.test(line))
  return active ? WARP_FILES[1] : WARP_FILES[0]
}

/** The table a TOML line opens (`[a.b]` or `[[a.b]]`, with spaces or a comment after it); undefined for any other line. */
export function tomlTable(line: string): string | undefined {
  const header = /^\s*\[\[?([^\[\]]*)\]\]?\s*(?:#.*)?$/.exec(line)
  return header ? header[1]!.trim().replace(/\s*\.\s*/g, '.') : undefined
}

/** Warp's settings.toml with [appearance.themes] set to the custom theme in `file`; other lines stay as they are. */
export function updateWarpSettings(settings: string | undefined, file: string, name: string): string {
  const line = `theme = { custom = { name = ${JSON.stringify(name)}, path = ${JSON.stringify(file)} } }`
  const lines = (settings ?? '').split(/\r?\n/)
  const start = lines.findIndex(l => tomlTable(l) === 'appearance.themes')
  if (start < 0) {
    const body = (settings ?? '').replace(/\s*$/, '')
    return `${body}${body ? '\n\n' : ''}[appearance.themes]\nsystem_theme = false\n${line}\n`
  }
  let end = lines.findIndex((l, i) => i > start && tomlTable(l) !== undefined)
  if (end < 0) end = lines.length
  const kept = lines.slice(start + 1, end).filter(l => l.trim() !== '' && !/^\s*(theme|system_theme)\s*=/.test(l))
  const out = [...lines.slice(0, start + 1), 'system_theme = false', line, ...kept]
  if (end < lines.length) out.push('')
  return [...out, ...lines.slice(end)].join('\n')
}

/** A Warp custom theme (YAML), with the same 16 terminal colors as the Windows Terminal scheme. */
export function toWarpTheme(theme: Theme): string {
  const s = toWtScheme(theme)
  const ansi = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white']
  const key = (name: string, bright: boolean) => {
    const base = name === 'magenta' ? 'purple' : name
    return bright ? `bright${base[0]!.toUpperCase()}${base.slice(1)}` : base
  }
  const block = (bright: boolean) => ansi.map(n => `    ${n}: '${s[key(n, bright)]}'`).join('\n')
  return [
    `# ${s.name}, written by themmey. Each pick rewrites this file.`,
    `name: ${JSON.stringify(warpThemeName(theme))}`,
    `accent: '${theme.colors.accent.toUpperCase()}'`,
    `cursor: '${s.cursorColor}'`,
    `background: '${s.background}'`,
    `foreground: '${s.foreground}'`,
    `details: ${theme.dark ? 'darker' : 'lighter'}`,
    `terminal_colors:`,
    `  normal:`,
    block(false),
    `  bright:`,
    block(true),
    '',
  ].join('\n')
}

// Herdr app (~/.config/herdr-app). Its theme menu pick beats settings.json "theme", so the picker also writes every
// UI color to settings.json "colors": those apply on top of any theme, live, for terminals and panels alike.
export const HERDR_THEME = 'themmey'

// Herdr draws the active tab and each terminal card in "background" on bars and sidebars in "chrome": with the two
// alike, a tab has no edge. PANEL_MIN_STEP is the least difference (CIELAB ΔE) that shows the edge; a palette color
// at or above it stays. PANEL_STEP is the difference themmey makes when the palette has none.
export const PANEL_MIN_STEP = 2.5
export const PANEL_STEP = 4

/** The bar and sidebar color: the palette's own when it stands apart from the background; else the background shaded
 *  toward black, or toward the text color when the background is too near black to shade. A shade stays clear of
 *  the `rows` colors (hover, selection, border, button) drawn on it, when one such shade exists. */
export function panelChrome(theme: Theme, rows: readonly string[] = []): string {
  const c = theme.colors
  const own = c.sidebar ?? c.widget
  if (difference(c.bg, own) >= PANEL_MIN_STEP) return own
  for (const clear of [rows, []]) {
    for (const to of ['#000000', c.fg]) {
      for (let i = 1; i <= 100; i++) {
        const shade = mix(c.bg, to, i / 100)
        if (difference(c.bg, shade) < PANEL_STEP) continue
        if (difference(c.bg, shade) > PANEL_STEP * 3) break
        if (clear.every(row => difference(shade, row) >= PANEL_MIN_STEP)) return shade
      }
    }
  }
  return own
}

// Herdr draws the selected row and tab, and its small buttons, on the bar. The text on a row that moves stays as
// readable as it was, up to this ratio.
export const ROW_TEXT_CONTRAST = 3.5

/** A row color drawn on the bar: `color` when it shows on every one of `surfaces`; else its nearest 1% lightness step,
 *  away from the background (toward it only when no such step exists), that shows on each, stays apart from the
 *  `others` rows when it can and keeps `text` readable. */
export function rowOn(color: string, surfaces: readonly string[], others: readonly string[], text: string, lighten: boolean): string {
  const shows = (c: string, on: readonly string[]) => on.every(s => difference(s, c) >= PANEL_MIN_STEP)
  if (shows(color, surfaces)) return color
  const readable = Math.min(ROW_TEXT_CONTRAST, contrast(color, text))
  for (const clear of [[...surfaces, ...others], surfaces]) {
    for (const step of lighten ? [0.01, -0.01] : [-0.01, 0.01]) {
      for (let i = 1; i <= 100; i++) {
        const c = lightness(color, step * i)
        if (shows(c, clear) && contrast(c, text) >= readable) return c
      }
    }
  }
  return color
}

/** Every Herdr UI color by its theme name, from the same colors as the Windows Terminal scheme. */
export function toHerdrColors(theme: Theme): Record<string, string> {
  const c = theme.colors
  const s = toWtScheme(theme)
  const lc = (hex: string) => hex.toLowerCase()
  const step = (delta: number) => lc(lightness(c.bg, theme.dark ? delta : -delta))
  const ansi = ['black', 'red', 'green', 'yellow', 'blue', 'purple', 'cyan', 'white']
  // Use the palette's panel colors when supplied, with background tints as fallbacks.
  const hover = lc(c.hover ?? step(0.07))
  const border = lc(c.border ?? step(0.1))
  const chrome = panelChrome(theme, [hover, c.selection, border, lc(c.button ?? step(0.05))])
  // The selected row and a button themmey shades itself show on the bar in every theme; a palette's own button stays.
  const row = (color: string) => lc(rowOn(color, [chrome, c.bg], [hover], c.fg, theme.dark))
  const raised = lc(c.button ?? row(step(0.05)))
  // Tab names and sidebar text sit on chrome, terminal-side text on the background: readable on both.
  const ink = (color: string, min: number) => readableOn(chrome, readableOn(c.bg, color, min, theme.dark), min, theme.dark)
  // A light theme's accent marks the active tab and the bar: it has to show on both.
  const accent = lc(theme.dark ? c.accent : ink(c.accent, TERMINAL_CONTRAST))
  const colors: Record<string, string> = {
    background: lc(c.bg),
    surface: lc(c.bg),
    canvas: lc(c.frame ?? lightness(c.bg, -0.02)),
    chrome: lc(chrome),
    popover: lc(c.popup ?? step(0.03)),
    raised,
    hover,
    selected: row(c.selection),
    border,
    input: lc(c.input ?? step(0.03)),
    foreground: lc(c.fg),
    muted: lc(ink(c.muted, ROLE_CONTRAST)),
    dim: lc(ink(c.subtle, SUBTLE_CONTRAST)),
    accent,
    accent_foreground: contrast(accent, '#ffffff') >= contrast(accent, '#000000') ? '#ffffff' : '#000000',
    solid: lc(c.fg),
    solid_foreground: lc(c.bg),
    selection: lc(c.selection),
  }
  ansi.forEach((name, i) => {
    colors[`ansi${i}`] = lc(s[name]!)
    colors[`ansi${i + 8}`] = lc(s[`bright${name[0]!.toUpperCase()}${name.slice(1)}`]!)
  })
  return colors
}

/** A Herdr theme file (themes/<name>.json): the terminal colors, with the UI colors as overrides. */
export function toHerdrTheme(theme: Theme): string {
  const colors = toHerdrColors(theme)
  const ansi = Array.from({ length: 16 }, (_, i) => colors[`ansi${i}`])
  const ui = Object.fromEntries(Object.entries(colors).filter(([k]) => !/^(ansi\d+|background|foreground|selection)$/.test(k)))
  const file = { background: colors.background, foreground: colors.foreground, selection: colors.selection, cursor: theme.colors.cursor.toLowerCase(), ansi, colors: ui }
  return JSON.stringify(file, null, 2) + '\n'
}

/** Herdr's settings.json with the theme, its appearance and every color set; other settings stay as they are. */
export function updateHerdrSettings(text: string | undefined, theme: Theme): string {
  const settings = JSON.parse(text?.trim() ? text : '{}') as Record<string, unknown>
  return JSON.stringify({ ...settings, theme: HERDR_THEME, appearance: theme.dark ? 'dark' : 'light', colors: toHerdrColors(theme) }, null, 2) + '\n'
}

/** Herdr terminal UI colors (config.toml [theme.custom]), from the same colors as the Windows Terminal scheme. */
export function toHerdrTuiColors(theme: Theme): Record<string, string> {
  const k = toHerdrColors(theme)
  return {
    panel_bg: k.background!,
    sidebar_bg: k.chrome!,
    active_row_bg: k.raised!,
    selection_bg: k.hover!,
    surface0: k.raised!,
    surface1: k.hover!,
    surface_dim: k.canvas!,
    overlay0: k.dim!,
    overlay1: k.muted!,
    text: k.foreground!,
    subtext0: k.muted!,
    accent: k.accent!,
    mauve: k.ansi5!,
    green: k.ansi2!,
    yellow: k.ansi3!,
    red: k.ansi1!,
    blue: k.ansi4!,
    teal: k.ansi6!,
    peach: k.ansi9!,
  }
}

/** Herdr terminal config.toml: the [theme] and [theme.custom] tables are set from the theme; every other line stays. */
export function updateHerdrTuiConfig(text: string | undefined, theme: Theme): string {
  const kept: string[] = []
  let skipping = false
  for (const line of (text ?? '').split(/\r?\n/)) {
    const table = tomlTable(line)
    if (table !== undefined) skipping = table === 'theme' || table.startsWith('theme.')
    if (!skipping) kept.push(line)
  }
  const body = kept.join('\n').replace(/\s*$/, '')
  const custom = Object.entries(toHerdrTuiColors(theme)).map(([key, value]) => `${key} = "${value}"`)
  return `${body}${body ? '\n\n' : ''}[theme]\nname = "terminal"\n\n[theme.custom]\n${custom.join('\n')}\n`
}

export const VSCODE_IDES = [
  { dir: 'Code', label: 'VS Code', slug: 'code' },
  { dir: 'Code - Insiders', label: 'VS Code Insiders', slug: 'code-insiders' },
  { dir: 'VSCodium', label: 'VSCodium', slug: 'vscodium' },
  { dir: 'Cursor', label: 'Cursor', slug: 'cursor' },
  { dir: 'Windsurf', label: 'Windsurf', slug: 'windsurf' },
  { dir: 'Antigravity IDE', label: 'Antigravity IDE', slug: 'antigravity-ide' },
  { dir: 'Antigravity', label: 'Antigravity', slug: 'antigravity' },
] as const

export const VSCODE_DARK_THEME = 'Default Dark Modern'
export const VSCODE_LIGHT_THEME = 'Default Light Modern'
export const VSCODE_DARK_SCOPE = '[Default Dark Modern][Dark Modern]'
export const VSCODE_LIGHT_SCOPE = '[Default Light Modern][Light Modern]'

const ANSI_NAMES = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'] as const
const capitalized = (name: string) => name[0]!.toUpperCase() + name.slice(1)
const ANSI_KEYS = ['', 'bright'].flatMap(prefix =>
  ANSI_NAMES.map(name => {
    const key = name === 'magenta' ? 'purple' : name
    return prefix ? prefix + capitalized(key) : key
  }),
)

function terminalPalette(theme: Theme) {
  const s = toWtScheme(theme)
  const hex = (key: string) => s[key]!.toLowerCase()
  const bg = hex('background'), fg = hex('foreground'), cursor = hex('cursorColor'), selection = hex('selectionBackground')
  return {
    bg, fg, cursor, selection,
    // The text drawn on the cursor and on a selection has to read on those, not on the background.
    cursorText: inkOn(cursor, bg).toLowerCase(),
    selectedText: inkOn(selection, fg).toLowerCase(),
    ansi: ANSI_KEYS.map(hex),
  }
}

export function toVscodeColors(theme: Theme): Record<string, string> {
  const c = theme.colors
  const t = terminalPalette(theme)
  const lc = (hex: string) => hex.toLowerCase()
  const editor = lc(c.bg)
  const sidebar = lc(c.sidebar ?? c.widget)
  const frame = lc(c.frame ?? c.widget)
  const widget = lc(c.popup ?? c.widget)
  const hoverBg = lc(c.hover ?? lightness(c.bg, theme.dark ? 0.07 : -0.07))
  const border = lc(c.border ?? c.muted)
  const input = lc(c.input ?? c.widget)
  const button = lc(c.button ?? c.accent)
  // A light theme's accent draws borders and badges on the editor: it has to show there.
  const accent = lc(theme.dark ? c.accent : readableOn(editor, c.accent, TERMINAL_CONTRAST, false))
  const selection = lc(c.selection)
  const role = (bg: string, color = c.fg, min = ROLE_CONTRAST) => lc(inkOn(bg, color, min))
  const ansi = t.ansi.map((hex, i) => {
    const name = capitalized(ANSI_NAMES[i % 8]!)
    return [`terminal.ansi${i < 8 ? '' : 'Bright'}${name}`, hex]
  })
  return {
    'terminal.background': t.bg,
    'terminal.foreground': t.fg,
    'terminalCursor.foreground': t.cursor,
    'terminal.selectionBackground': t.selection + '80',
    ...Object.fromEntries(ansi),
    'editor.background': editor,
    'editor.foreground': role(editor, c.fg, TEXT_CONTRAST),
    'editorCursor.foreground': role(editor, c.cursor),
    'editor.selectionBackground': selection + '66',
    'editor.lineHighlightBackground': hoverBg + '80',
    'editorLineNumber.foreground': role(editor, c.subtle, SUBTLE_CONTRAST),
    'editorLineNumber.activeForeground': role(editor, c.accent),
    'editorWidget.background': widget,
    'editorWidget.border': border,
    'sideBar.background': sidebar,
    'sideBar.foreground': role(sidebar),
    'sideBar.border': border,
    'sideBarSectionHeader.background': widget,
    'sideBarSectionHeader.foreground': role(widget),
    'activityBar.background': frame,
    'activityBar.foreground': role(frame),
    'activityBar.inactiveForeground': role(frame, c.muted),
    'activityBar.border': border,
    'activityBarBadge.background': accent,
    'activityBarBadge.foreground': role(accent, c.bg),
    'titleBar.activeBackground': frame,
    'titleBar.activeForeground': role(frame),
    'titleBar.inactiveBackground': frame,
    'titleBar.inactiveForeground': role(frame, c.muted),
    'titleBar.border': border,
    'statusBar.background': frame,
    'statusBar.foreground': role(frame),
    'statusBar.border': border,
    'editorGroupHeader.tabsBackground': frame,
    'tab.activeBackground': editor,
    'tab.activeForeground': role(editor),
    'tab.activeBorderTop': accent,
    'tab.inactiveBackground': frame,
    'tab.inactiveForeground': role(frame, c.muted, SUBTLE_CONTRAST),
    'tab.border': border,
    'panel.background': editor,
    'panel.border': border,
    'panelTitle.activeForeground': role(editor, c.accent),
    'panelTitle.activeBorder': accent,
    'input.background': input,
    'input.foreground': role(input),
    'input.border': border,
    focusBorder: accent,
    'button.background': button,
    'button.foreground': role(button, c.fg),
    'list.activeSelectionBackground': selection,
    'list.activeSelectionForeground': role(selection),
    'list.hoverBackground': hoverBg,
  }
}

export function toVscodeTokenColors(theme: Theme) {
  const c = theme.colors
  const ink = (hex: string, min = ROLE_CONTRAST) => readableOn(c.bg, hex, min, theme.dark).toLowerCase()
  return {
    comments: ink(c.subtle, LIGHT_SUBTLE_CONTRAST),
    strings: ink(c.green),
    keywords: ink(c.purple),
    functions: ink(c.func),
    types: ink(c.cls),
    numbers: ink(c.constant),
    variables: ink(c.fg, TEXT_CONTRAST),
    textMateRules: [
      { scope: ['constant.language', 'constant.Language'], settings: { foreground: ink(c.bool) } },
      { scope: ['variable.other.property', 'support.type.property-name', 'entity.name.type.interface'], settings: { foreground: ink(c.interface) } },
      { scope: ['entity.name.tag', 'invalid'], settings: { foreground: ink(c.red) } },
    ],
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

function jsoncTokens(text: string) {
  const pattern = /"(?:\\[\s\S]|[^"\\])*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|[{}\[\]:,]|[ \t\r\n]+|\uFEFF|[^"\/\uFEFF{}\[\]:, \t\r\n]+|./gs
  return [...text.matchAll(pattern)]
    .filter(m => !(m.index === 0 && m[0] === '\uFEFF') && !/^(?:[ \t\r\n]|\/\/|\/\*)/.test(m[0]))
    .map(m => ({ value: m[0], start: m.index!, end: m.index! + m[0].length }))
}

function jsoncObject(tokens: ReturnType<typeof jsoncTokens>): Record<string, unknown> {
  const values = tokens.map(token => token.value)
  const json = values.filter((value, i) => !(
    value === ',' && /^[}\]]$/.test(values[i + 1] ?? '') && !/^[{[:,]$/.test(values[i - 1] ?? '')
  )).join(' ')
  const parsed: unknown = JSON.parse(json)
  if (!isObject(parsed)) throw new Error('Expected a JSONC object')
  return parsed
}

export function parseJsonc(text: string): Record<string, unknown> {
  return jsoncObject(jsoncTokens(text))
}

export function updateVscodeSettings(text: string | undefined, theme: Theme): string {
  const base = text?.trim() ? text : '{\n}\n'
  const tokens = jsoncTokens(base)
  const settings = jsoncObject(tokens)
  const active = theme.dark ? VSCODE_DARK_SCOPE : VSCODE_LIGHT_SCOPE
  const inactive = theme.dark ? VSCODE_LIGHT_SCOPE : VSCODE_DARK_SCOPE
  const scoped = (key: string, value: unknown) => {
    const old = settings[key]
    const next = isObject(old) ? { ...old } : {}
    delete next[inactive]
    return { ...next, [active]: value }
  }
  const updates = new Map<string, unknown>([
    ['workbench.colorTheme', theme.dark ? VSCODE_DARK_THEME : VSCODE_LIGHT_THEME],
    ['workbench.colorCustomizations', scoped('workbench.colorCustomizations', toVscodeColors(theme))],
    ['editor.tokenColorCustomizations', scoped('editor.tokenColorCustomizations', toVscodeTokenColors(theme))],
  ])

  const eol = base.includes('\r\n') ? '\r\n' : '\n'
  const linePrefix = (start: number) => base.slice(base.lastIndexOf('\n', start - 1) + 1, start)
  const close = tokens.at(-1)!
  const closePrefix = linePrefix(close.start)
  const closeIndent = /^[ \t]*$/.test(closePrefix) ? closePrefix : ''
  const firstIndent = linePrefix(tokens[1]!.start)
  const indent = /^[ \t]+$/.test(firstIndent) && tokens[1] !== close
    ? firstIndent.slice(closeIndent.length) || '  '
    : /^[ \t]+(?=")/m.exec(base)?.[0] ?? '  '
  const propertyIndent = closeIndent + indent
  const serialize = (value: unknown, leading: string) => JSON.stringify(value, null, indent)
    .replace(/\n/g, eol + leading)

  const edits: { start: number; end: number; value: string }[] = []
  const seen = new Set<string>()
  let lastEnd = 0
  let trailing = false
  // The parsed object is valid. Each pass consumes one root property, skipping any nested values.
  for (let i = 1; i < tokens.length - 1;) {
    const property = tokens[i]!
    const key = JSON.parse(property.value) as string
    i += 2
    const start = tokens[i]!.start
    let depth = 0
    do {
      const token = tokens[i++]!
      if (token.value === '{' || token.value === '[') depth++
      if (token.value === '}' || token.value === ']') depth--
      lastEnd = token.end
    } while (depth > 0)
    if (updates.has(key)) {
      seen.add(key)
      const leading = /^[ \t]*/.exec(linePrefix(property.start))![0]
      edits.push({ start, end: lastEnd, value: serialize(updates.get(key), leading) })
    }
    trailing = tokens[i]!.value === ','
    if (trailing) i++
  }

  const missing = [...updates].filter(([key]) => !seen.has(key))
  if (missing.length) {
    if (lastEnd && !trailing) edits.push({ start: lastEnd, end: lastEnd, value: ',' })
    const at = close.start - closeIndent.length
    const lines = missing.map(([key, value]) => `${propertyIndent}${JSON.stringify(key)}: ${serialize(value, propertyIndent)}`)
    const separator = base[at - 1] === '\n' ? '' : eol
    edits.push({ start: at, end: at, value: separator + lines.join(',' + eol) + (trailing ? ',' : '') + eol })
  }
  let out = base
  for (const { start, end, value } of edits.reverse()) out = out.slice(0, start) + value + out.slice(end)
  parseJsonc(out)
  return out
}


export const GHOSTTY_THEME = 'themmey'
export const KITTY_THEME_FILE = 'themmey.conf'
export const ALACRITTY_THEME_FILE = 'themmey.toml'

export function toGhosttyTheme(theme: Theme): string {
  const t = terminalPalette(theme)
  return [
    `# Themmey ${theme.label}, written by themmey.`,
    `background = ${t.bg}`, `foreground = ${t.fg}`,
    `cursor-color = ${t.cursor}`, `cursor-text = ${t.cursorText}`,
    `selection-background = ${t.selection}`, `selection-foreground = ${t.selectedText}`,
    ...t.ansi.map((hex, i) => `palette = ${i}=${hex}`),
    '',
  ].join('\n')
}

function appendConfig(text: string, addition: string): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  return text + (text && !text.endsWith('\n') ? eol : '') + addition.replace(/\n/g, eol) + eol
}

export function updateGhosttyConfig(text = '', name = GHOSTTY_THEME): string {
  const line = `theme = ${name}`
  let replaced = false
  const next = text.replace(/^[ \t]*theme[ \t]*=[^\r\n]*(\r?\n|$)/gm, (_old, ending: string) => {
    if (replaced) return ''
    replaced = true
    return line + ending
  })
  return replaced ? next : appendConfig(text, line)
}

export function toKittyTheme(theme: Theme): string {
  const t = terminalPalette(theme)
  return [
    `# Themmey ${theme.label}, written by themmey.`,
    `background ${t.bg}`, `foreground ${t.fg}`,
    `cursor ${t.cursor}`, `cursor_text_color ${t.cursorText}`,
    `selection_background ${t.selection}`, `selection_foreground ${t.selectedText}`,
    ...t.ansi.map((hex, i) => `color${i} ${hex}`),
    '',
  ].join('\n')
}

export function updateKittyConfig(text = '', file = KITTY_THEME_FILE): string {
  const directive = `include ${file}`
  const isManaged = (line: string) => /^[ \t]*include[ \t]+/.test(line) &&
    line.trim().replace(/^include[ \t]+/, '') === file
  const affectsColors = /^[ \t]*(?:(?:glob|env)?include|color\d+|background|foreground|cursor|[\w]+_(?:background|foreground|color))[ \t]+/
  const last = text.split(/\r?\n/).filter(line => affectsColors.test(line)).at(-1)
  if (last !== undefined && isManaged(last)) return text
  const kept = text.replace(/^[^\r\n]*(?:\r?\n|$)/gm, line => isManaged(line) ? '' : line)
  return appendConfig(kept, directive)
}

export function toAlacrittyTheme(theme: Theme): string {
  const t = terminalPalette(theme)
  const table = (name: string, colors: readonly string[]) => [
    `[colors.${name}]`,
    ...ANSI_NAMES.map((key, i) => `${key} = "${colors[i]}"`),
    '',
  ]
  return [
    '[colors.primary]', `background = "${t.bg}"`, `foreground = "${t.fg}"`, '',
    '[colors.cursor]', `cursor = "${t.cursor}"`, `text = "${t.cursorText}"`, '',
    '[colors.selection]', `background = "${t.selection}"`, `text = "${t.selectedText}"`, '',
    ...table('normal', t.ansi.slice(0, 8)),
    ...table('bright', t.ansi.slice(8)),
  ].join('\n')
}

// Mask TOML strings and comments while keeping offsets and line boundaries. Brackets in
// strings, comments and multiline values cannot be confused with table headers.
const TOML_LITERALS = /"""(?:\\[\s\S]|[^"\\]|"(?!"")|""(?!"))*"{3,5}|'''(?:[^']|'(?!'')|''(?!'))*'{3,5}|"(?:\\.|[^"\\\r\n])*"|'[^'\r\n]*'|#[^\r\n]*/g

export function updateAlacrittyConfig(text: string | undefined, importPath: string): string {
  const base = text ?? ''
  const masked = base.replace(TOML_LITERALS, token => token.replace(/[^\r\n]/g, ' '))
  const headers: { start: number; end: number; general: boolean }[] = []
  let depth = 0
  for (const { 0: line, index: start } of masked.matchAll(/^[^\r\n]+/gm)) {
    if (depth === 0 && /^[ \t]*\[.*\][ \t]*$/.test(line)) {
      const original = base.slice(start, start + line.length)
      const general = /^[ \t]*\[[ \t]*(?:general|"general"|'general')[ \t]*\][ \t]*(?:#.*)?$/.test(original)
      headers.push({ start, end: start + line.length, general })
      continue
    }
    for (const ch of line.match(/[{}\[\]]/g) ?? []) depth += ch === '[' || ch === '{' ? 1 : -1
  }

  const generalIndex = headers.findIndex(header => header.general)
  const general = headers[generalIndex]
  const start = general?.end ?? 0
  const end = headers[generalIndex + 1]?.start ?? base.length
  const section = base.slice(start, end)
  const imports = [...section.matchAll(/^[ \t]*(?:(general|"general"|'general')[ \t]*\.[ \t]*)?(?:import|"import"|'import')[ \t]*=[ \t]*/gm)]
    .filter(match => (!general || !match[1]) && masked[start + match.index! + match[0].lastIndexOf('=')] === '=')
  const managed = imports.find(match => match[1]) ?? imports[0]
  const path = JSON.stringify(importPath)
  const eol = base.includes('\r\n') ? '\r\n' : '\n'
  if (managed) {
    const open = start + managed.index! + managed[0].length
    if (masked[open] !== '[') throw new Error('Expected an Alacritty import array')
    const close = masked.indexOf(']', open + 1)
    if (close < 0 || close >= end) throw new Error('Unclosed Alacritty import array')
    if (/[^,\s]/.test(masked.slice(open + 1, close))) throw new Error('Expected string paths in Alacritty import array')
    const items = [...base.slice(open + 1, close).matchAll(TOML_LITERALS)].filter(m => !m[0].startsWith('#'))
    if (items.some(([item]) => item === path || item === `'${importPath}'`)) return base
    if (!items.length) return base.slice(0, close) + path + base.slice(close)
    const last = items.at(-1)!
    const lastEnd = open + 1 + last.index! + last[0].length
    const trailing = masked.slice(lastEnd, close).includes(',')
    const closeLine = base.lastIndexOf('\n', close - 1) + 1
    if (closeLine <= lastEnd || !/^[ \t]*$/.test(base.slice(closeLine, close))) {
      return base.slice(0, lastEnd) + ', ' + path + base.slice(lastEnd)
    }
    const itemStart = open + 1 + last.index!
    const indent = /^[ \t]*/.exec(base.slice(base.lastIndexOf('\n', itemStart - 1) + 1, itemStart))![0]
    const comma = trailing ? '' : ','
    return base.slice(0, lastEnd) + comma + base.slice(lastEnd, closeLine) + indent + path + ',' + eol + base.slice(closeLine)
  }

  const directive = `import = [${path}]`
  if (!general) {
    const rootGeneral = [...section.matchAll(/^[ \t]*(?:general|"general"|'general')[ \t]*([.=])/gm)]
      .find(match => masked[start + match.index! + match[0].length - 1] === match[1])
    if (rootGeneral?.[1] === '=') throw new Error('Cannot add an import to an inline Alacritty general table')
    if (rootGeneral) return appendConfig(section, 'general.' + directive) + base.slice(end)
    return appendConfig(base, '[general]\n' + directive)
  }
  if (general.end === base.length) return appendConfig(base, directive)
  const lineEnd = base.indexOf('\n', general.end) + 1
  return base.slice(0, lineEnd) + directive + eol + base.slice(lineEnd)
}

export function toItermDynamicProfile(theme: Theme): string {
  const t = terminalPalette(theme)
  const color = (hex: string) => {
    const [red, green, blue] = parse(hex).map(byte => Number((byte / 255).toFixed(6)))
    return { 'Color Space': 'sRGB', 'Red Component': red, 'Green Component': green, 'Blue Component': blue }
  }
  const ansi = Object.fromEntries(t.ansi.map((hex, i) => [`Ansi ${i} Color`, color(hex)]))
  return JSON.stringify({
    Profiles: [{
      Name: 'Themmey', Guid: 'themmey-dynamic-profile',
      'Background Color': color(t.bg), 'Foreground Color': color(t.fg),
      'Cursor Color': color(t.cursor), 'Cursor Text Color': color(t.cursorText),
      'Selection Color': color(t.selection), 'Selected Text Color': color(t.selectedText),
      ...ansi,
    }],
  }, null, 2) + '\n'
}

export function toAccent(theme: Theme): Accent {
  const c = theme.colors
  const ink = (hex: string, min = ROLE_CONTRAST) => inkFor(theme, hex, min)
  return {
    name: theme.label,
    dark: theme.dark,
    accent: ink(c.accent),
    accent2: ink(c.interface),
    muted: ink(c.muted),
    text: ink(c.fg, TEXT_CONTRAST),
    subtle: ink(c.subtle, LIGHT_SUBTLE_CONTRAST),
  }
}

// Use the default palette when the shared accent file is missing or malformed.
export const DEFAULT_THEME = THEMES.find(theme => theme.slug === 'sakura-fog')!
export const DEFAULT_ACCENT: Accent = toAccent(DEFAULT_THEME)

/** Reads the shared accent file and fills in missing or malformed values. */
export function parseAccent(text: string | undefined): Accent {
  try {
    const raw = JSON.parse(text ?? '') as Partial<Accent>
    const hex = (v: unknown, fallback: string) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : fallback)
    return {
      name: typeof raw.name === 'string' ? raw.name : DEFAULT_ACCENT.name,
      dark: typeof raw.dark === 'boolean' ? raw.dark : DEFAULT_ACCENT.dark,
      accent: hex(raw.accent, DEFAULT_ACCENT.accent),
      accent2: hex(raw.accent2, DEFAULT_ACCENT.accent2),
      muted: hex(raw.muted, DEFAULT_ACCENT.muted),
      text: hex(raw.text, DEFAULT_ACCENT.text),
      subtle: hex(raw.subtle, DEFAULT_ACCENT.subtle),
    }
  } catch {
    return DEFAULT_ACCENT
  }
}

// Accents fold to their letter ("Rosé" is "rose"), as in the slugs.
const themeKey = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** Resolve a slug, display label, row name, or namespaced preference. */
export function findTheme(query: string, themes: readonly Theme[] = THEMES): Theme | undefined {
  const key = themeKey(query).replace(/^(?:custom-)?themmey-/, '')
  if (!key) return undefined
  const names = themes.filter(theme => themeKey(theme.name) === key)
  // The same name typed as one word ("peachmilk", "synthwave84").
  const joined = key.replaceAll('-', '')
  const joinedNames = themes.filter(theme => themeKey(theme.name).replaceAll('-', '') === joined)
  return (
    themes.find(theme => theme.slug === key) ??
    themes.find(theme => themeKey(theme.label) === key) ??
    names.find(theme => theme.dark) ??
    names[0] ??
    themes.find(theme => theme.slug.replaceAll('-', '') === joined) ??
    joinedNames.find(theme => theme.dark) ??
    joinedNames[0] ??
    themes.find(theme => theme.slug.startsWith(key))
  )
}

/** Extract the slug from a preference for an individual theme file. */
export function slugOfPreference(preference: unknown): string {
  const prefix = 'custom:themmey-'
  return typeof preference === 'string' && preference.startsWith(prefix) ? preference.slice(prefix.length) : ''
}

/** Dark themes first, then light themes, each sorted by row name. */
export function ordered(themes: readonly Theme[] = THEMES): Theme[] {
  return [...themes].sort((a, b) => Number(b.dark) - Number(a.dark) || a.name.localeCompare(b.name))
}

/** The first index of a `size`-row window over `count` rows that keeps `index` in its middle. */
export function windowStart(index: number, count: number, size: number): number {
  if (count <= size) return 0
  const start = index - Math.floor(size / 2)
  return Math.max(0, Math.min(count - size, start))
}

/** Gives freshly serialized `text` the line endings (CRLF or LF) and final newline (or none) of `original`. */
export function matchStyle(original: string, text: string): string {
  const eol = original.includes('\r\n') ? '\r\n' : '\n'
  const body = text.replace(/\r?\n$/, '').replace(/\r?\n/g, eol)
  return /\r?\n$/.test(original) ? body + eol : body
}

/**
 * Adds or replaces `scheme` (by name) and points one profile at it. Returns the new file text.
 * The profile: `current` (Windows Terminal's WT_PROFILE_ID, the tab Claude Code runs in), else the
 * default profile (a guid or a name), else Windows PowerShell.
 */
/** Color schemes Windows Terminal ships; they never appear in settings.json "schemes". */
export const WT_BUILTIN_SCHEMES: readonly string[] = [
  'Campbell', 'Campbell Powershell', 'Vintage', 'One Half Dark', 'One Half Light', 'Solarized Dark',
  'Solarized Light', 'Tango Dark', 'Tango Light', 'Dark+', 'CGA', 'IBM 5153', 'Ottosson',
]

export function updateWtSettings(text: string, scheme: WtScheme, current?: string | null): string {
  const settings = JSON.parse(text) as {
    defaultProfile?: unknown
    schemes?: WtScheme[]
    profiles?: { list?: Array<Record<string, unknown>> }
  }
  const list = settings.profiles?.list ?? []
  const same = (a: unknown, b: unknown) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase()
  const profile = [current, settings.defaultProfile, WT_PROFILE_GUID]
    .map(want => list.find(p => same(p.guid, want) || same(p.name, want)))
    .find(p => p !== undefined)
  if (!profile) throw new Error('Windows Terminal profile not found')
  const schemes = (settings.schemes ?? []).filter(s => s.name !== scheme.name)
  settings.schemes = [...schemes, scheme]
  profile.colorScheme = scheme.name
  // A profile naming a scheme that no longer exists makes Windows Terminal show an error dialog on
  // every launch. Point such dangling names at the scheme just applied.
  const known = new Set([...WT_BUILTIN_SCHEMES, ...settings.schemes.map(s => s.name)])
  const fix = (name: unknown) => (typeof name === 'string' && !known.has(name) ? scheme.name : name)
  const defaults = (settings.profiles as { defaults?: Record<string, unknown> } | undefined)?.defaults
  for (const p of [defaults, ...list]) {
    const cs = p?.colorScheme
    if (!p || cs === undefined) continue
    if (cs && typeof cs === 'object') {
      const pair = cs as { light?: unknown; dark?: unknown }
      p.colorScheme = { ...pair, light: fix(pair.light), dark: fix(pair.dark) }
    } else p.colorScheme = fix(cs)
  }
  return matchStyle(text, JSON.stringify(settings, null, 4))
}

/**
 * Sets the top-level "theme" key of Claude Code's settings.json text. Edits that one line in place
 * when it can (a one-line diff); otherwise re-serializes in the file's own line endings.
 */
export function updateClaudeSettings(text: string, preference: string): string {
  const line = /^( {2}"theme"\s*:\s*)"(?:[^"\\\r\n]|\\.)*"/gm
  if ((text.match(line) ?? []).length === 1) {
    const edited = text.replace(line, (_all, head: string) => `${head}${JSON.stringify(preference)}`)
    try {
      if ((JSON.parse(edited) as { theme?: unknown }).theme === preference) return edited
    } catch {
      // fall through to a full rewrite
    }
  }
  const settings = JSON.parse(text) as Record<string, unknown>
  settings.theme = preference
  return matchStyle(text, JSON.stringify(settings, null, 2))
}

/** The colors the Antigravity CLI (agy) status line draws with, taken from the Claude Code theme tokens. */
export const AGY_COLOR_KEYS = ['claude', 'autoAccept', 'planMode', 'warning', 'inactive', 'text'] as const
export function toAgyColors(theme: Theme): Record<string, string> {
  const { overrides } = toClaudeTheme(theme)
  return Object.fromEntries(AGY_COLOR_KEYS.map(key => [key, overrides[key] ?? '']))
}

/**
 * Points agy's settings.json at Themmey's status line. A statusLine that is not Themmey's is the person's own
 * and stays. Returns undefined when nothing changes, the text is not JSON, or the file is not an object.
 */
export function updateAgySettings(text: string, command: string): string | undefined {
  let settings: Record<string, unknown>
  try {
    const parsed = JSON.parse(text) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
    settings = parsed as Record<string, unknown>
  } catch {
    return undefined
  }
  const line = settings.statusLine as { command?: unknown; enabled?: unknown } | undefined
  if (line !== undefined) {
    if (typeof line !== 'object' || line === null || typeof line.command !== 'string' || !line.command.includes('agy-statusline.mjs')) return undefined
    if (line.command === command && line.enabled !== false) return undefined
  }
  settings.statusLine = { type: 'command', command, enabled: true }
  return matchStyle(text, JSON.stringify(settings, null, 2))
}

/** The theme's name for the status line's `--theme` argument: lower-case letters, digits and dashes only. */
export const statusLineSlug = (theme: Theme): string =>
  preferenceOf(theme)
    .replace(/^custom:/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

// The `--theme <name>` (or `--theme=<name>`) argument in a status line command.
const THEME_ARG = /(\s--theme(?:\s+|=))(\S*)/

/**
 * Sets the `--theme` argument of the statusLine command in Claude Code's settings.json text. Claude Code runs the
 * status line again when its command changes, so every open session redraws it with the new accent at once.
 * Only a command that already has `--theme` is changed: the argument is the person's opt-in, and their script
 * must ignore it. Edits the command string in place and nothing else. Returns undefined when nothing changes,
 * the text is not JSON, or the in-place edit cannot be made.
 */
export function updateStatusLineTheme(text: string, slug: string): string | undefined {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) return undefined
  let settings: { statusLine?: { command?: unknown } }
  try {
    settings = JSON.parse(text) as typeof settings
  } catch {
    return undefined
  }
  const command = settings?.statusLine?.command
  if (typeof command !== 'string' || !THEME_ARG.test(command)) return undefined
  const next = command.replace(THEME_ARG, (_all, head: string) => `${head}${slug}`)
  if (next === command) return undefined
  const key = text.search(/"statusLine"\s*:\s*\{/)
  const old = JSON.stringify(command)
  const at = key < 0 ? -1 : text.indexOf(old, key)
  if (at < 0) return undefined
  const edited = text.slice(0, at) + JSON.stringify(next) + text.slice(at + old.length)
  // The edit must change statusLine.command and nothing else.
  try {
    const parsed = JSON.parse(edited) as { statusLine: { command: unknown } }
    if (parsed.statusLine.command !== next) return undefined
    parsed.statusLine.command = command
    if (JSON.stringify(parsed) !== JSON.stringify(settings)) return undefined
  } catch {
    return undefined
  }
  return edited
}

/**
 * A Raster strip of the theme's colors: row 1 the UI colors, row 2 the terminal colors.
 * Each swatch is `width` full-block cells in that color.
 */
export function swatchCells(theme: Theme, width = 2): { columns: number; rows: number; cells: string } {
  const c = theme.colors
  const rows = [
    [c.bg, c.fg, c.accent, c.muted, c.subtle, c.selection, c.interface, c.purple],
    [c.red, c.green, c.yellow, c.blue, c.func, c.cyan, c.constant, c.cls],
  ]
  const columns = rows[0]!.length * width
  const words: number[] = []
  for (const row of rows) {
    for (const hex of row) {
      const color = parseInt(hex.slice(1, 7), 16)
      for (let i = 0; i < width; i++) words.push(0x2588, color, 0x01000000)
    }
  }
  const bytes = new Uint8Array(new Uint32Array(words).buffer)
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return { columns, rows: rows.length, cells: btoa(binary) }
}

export function stamp(date: Date): string {
  return date.toISOString().replace(/[:.]/g, '-')
}
