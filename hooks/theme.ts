// Pure conversions from a palette to application themes and the shared accent record.
import type { Accent, Theme, ThemeOs } from '../types'
import { THEMES } from './themes'

export { THEMES } from './themes'
export type { ThemeOs } from '../types'

export const themeOs = (theme: Theme): ThemeOs | undefined => theme.os ?? (theme.windows ? 'windows' : undefined)
export const isOsTheme = (theme: Theme): boolean => themeOs(theme) !== undefined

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
export const DARK_TEXT_CONTRAST = 4.5
export const DARK_ROLE_CONTRAST = 3.5
export const DARK_SUBTLE_CONTRAST = 2.45
export const DARK_BORDER_CONTRAST = 1.8
/** The least contrast a terminal color needs on its background: ANSI text and the cursor have to show. */
export const TERMINAL_CONTRAST = 3.5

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
  const userBg = lift(0.033)
  const ink = (hex: string, lightMin = ROLE_CONTRAST, darkMin = DARK_ROLE_CONTRAST, userFloor = theme.dark ? Math.min(darkMin, 3.25) : lightMin) =>
    inkFor(theme, hex, lightMin, darkMin, userBg, userFloor)
  const edge = (hex: string) => readableOn(c.bg, hex, theme.dark ? DARK_BORDER_CONTRAST : TERMINAL_CONTRAST, theme.dark)
  const claude = ink(c.accent)
  const text = ink(c.fg, TEXT_CONTRAST, DARK_TEXT_CONTRAST, DARK_TEXT_CONTRAST)
  const inverseText =
    contrast(text, c.widget) >= ROLE_CONTRAST && contrast(claude, c.widget) >= DARK_ROLE_CONTRAST
      ? c.widget
      : inkOn(claude, c.widget, ROLE_CONTRAST)
  return {
    name: `Themmey ${theme.label}`,
    base: theme.dark ? 'dark-daltonized' : 'light-daltonized',
    overrides: {
      claude,
      text,
      inverseText,
      inactive: ink(c.muted),
      subtle: ink(c.subtle, LIGHT_SUBTLE_CONTRAST, DARK_SUBTLE_CONTRAST, theme.dark ? 2.15 : LIGHT_SUBTLE_CONTRAST),
      suggestion: ink(c.interface),
      permission: ink(c.purple),
      remember: ink(c.func),
      warning: ink(c.yellow),
      merged: ink(c.purple),
      promptBorder: edge(c.selection),
      planMode: ink(c.cyan),
      autoAccept: ink(c.func),
      bashBorder: ink(c.yellow),
      ide: ink(c.constant),
      fastMode: ink(c.cls),
      effortUltra: ink(c.bool),
      userMessageBackground: userBg,
      userMessageBackgroundHover: lift(0.065),
      bashMessageBackgroundColor: mix(c.bg, c.yellow, 0.03),
      memoryBackgroundColor: mix(c.bg, c.purple, 0.065),
      selectionBg: selectionBg(theme, text),
      rate_limit_fill: edge(c.accent),
      rate_limit_empty: lift(0.08),
      briefLabelYou: ink(c.interface),
      briefLabelClaude: claude,
    },
  }
}

/** A text color as the theme shows it: keeps palette colors that clear both `c.bg` and `userBg` contrast floors in the theme's polarity. */
function inkFor(
  theme: Theme,
  hex: string,
  lightMin: number,
  darkMin = DARK_ROLE_CONTRAST,
  userBg = lightness(theme.colors.bg, theme.dark ? 0.033 : -0.033),
  userFloor = theme.dark ? Math.min(darkMin, 3.25) : lightMin,
): string {
  const min = theme.dark ? darkMin : lightMin
  const onBg = readableOn(theme.colors.bg, hex, min, theme.dark)
  return readableOn(userBg, onBg, userFloor, theme.dark)
}

export type WtScheme = Record<string, string>

/** Selection background: the palette's own when `textHex` reads cleanly on it; else blended toward `c.bg` (or stepped off `c.bg` when identical). */
function selectionBg(theme: Theme, textHex = theme.colors.fg): string {
  const c = theme.colors
  if (contrast(c.selection, textHex) >= ROLE_CONTRAST && difference(c.bg, c.selection) >= PANEL_MIN_STEP) {
    return c.selection
  }
  for (let i = 0; i <= 100; i++) {
    const hex = mix(c.selection, c.bg, i / 100)
    if (contrast(hex, textHex) >= ROLE_CONTRAST) {
      if (difference(c.bg, hex) >= PANEL_MIN_STEP) return hex
      break
    }
  }
  return lightness(c.bg, theme.dark ? 0.14 : -0.14)
}

/** The terminal cursor: the palette's own, or the nearest shade in the theme's polarity that shows on `c.bg`. */
function cursorColor(theme: Theme): string {
  return readableOn(theme.colors.bg, theme.colors.cursor, TERMINAL_CONTRAST, theme.dark)
}

/** Windows Terminal scheme, using the full ANSI palette when available. */
export function toWtScheme(theme: Theme): WtScheme {
  const c = theme.colors
  const up = (hex: string) => hex.toUpperCase()
  const slot = (hex: string, min = TERMINAL_CONTRAST) => up(readableOn(c.bg, hex, min, theme.dark))
  const text = up(readableOn(c.bg, c.fg, theme.dark ? DARK_TEXT_CONTRAST : ROLE_CONTRAST, theme.dark))
  const subtleMin = theme.dark ? DARK_SUBTLE_CONTRAST : LIGHT_SUBTLE_CONTRAST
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
      ...Object.fromEntries(Object.entries(theme.ansi).map(([key, hex]) => {
        if (!theme.dark && (key === 'white' || key === 'brightWhite')) return [key, text]
        if (!theme.dark && key === 'black' && contrast(c.bg, hex) < TERMINAL_CONTRAST) return [key, text]
        if (theme.dark && key === 'black') return [key, up(hex)]
        if (key === 'brightBlack') return [key, slot(hex, subtleMin)]
        return [key, slot(hex)]
      })),
    }
  }
  return {
    ...head,
    black: up(theme.dark ? c.widget : text),
    red: slot(c.red),
    green: slot(c.green),
    yellow: slot(c.yellow),
    blue: slot(c.blue),
    purple: slot(c.func),
    cyan: slot(c.cyan),
    white: text,
    brightBlack: slot(c.subtle, subtleMin),
    brightRed: slot(c.error),
    brightGreen: slot(c.constant),
    brightYellow: slot(c.cls),
    brightBlue: slot(c.purple),
    brightPurple: slot(c.bool),
    brightCyan: slot(c.interface),
    brightWhite: theme.dark ? '#FFFFFF' : text,
  }
}

/** Classic OS era titlebar, cursor, and optional font profile for an OS theme. */
export type RetroCursorShape = 'block' | 'bar' | 'underline'
export type RetroCursor = 'vintage' | 'filledBox' | 'bar' | 'underscore'
export type RetroCursorSpec = {
  shape: RetroCursorShape
  wtShape: RetroCursor
  blink: boolean
}
export type RetroAntialiasing = 'aliased' | 'cleartype' | 'grayscale'
export type HerdrRenderMode = RetroAntialiasing | 'crisp'
export type HerdrRenderPreference = 'auto' | HerdrRenderMode
export const HERDR_RENDER_MODES: readonly HerdrRenderPreference[] = ['auto', 'grayscale', 'crisp', 'cleartype', 'aliased']
export function normalizeHerdrRenderMode(value: unknown): HerdrRenderPreference | undefined {
  if (typeof value !== 'string') return undefined
  const low = value.trim().toLowerCase()
  if (low === 'modern') return 'grayscale'
  if (low === 'retro') return 'aliased'
  return (HERDR_RENDER_MODES as readonly string[]).includes(low) ? (low as HerdrRenderPreference) : undefined
}
export type RetroPlatform = 'windows' | 'macos' | 'linux'
export type RetroFontOptions = {
  platform?: RetroPlatform
  installed?: ReadonlySet<string>
  /** False only when a real Windows Fonts directory exists on disk without CascadiaMono.ttf (e.g. older Win10). */
  hasSystemCascadia?: boolean
}
export type RetroFontSpec = {
  face: string
  /** Optional Windows Terminal-specific face when WT bundles a font (Cascadia Mono) not installed system-wide. */
  wtFace?: string
  antialiasingMode: RetroAntialiasing
}
export type RetroSlot<T = unknown> = {
  hadKey: boolean
  original?: T
  applied: T
  previousApplied?: T
  userOwned?: boolean
  restoring?: boolean
}
export type WtProfileRetroState = {
  hadFontObject?: boolean
  cursorShape?: RetroSlot<unknown>
  fontFace?: RetroSlot<unknown>
  fontSize?: RetroSlot<unknown>
  fontWeight?: RetroSlot<unknown>
  cellHeight?: RetroSlot<unknown>
  cellWidth?: RetroSlot<unknown>
  intenseTextStyle?: RetroSlot<unknown>
  antialiasingMode?: RetroSlot<unknown>
}
export type WtRetroState = {
  theme?: RetroSlot<unknown>
  profiles?: Record<string, WtProfileRetroState>
}
export type HerdrRetroState = {
  font?: RetroSlot<unknown>
  ui_font?: RetroSlot<unknown>
  font_ligatures?: RetroSlot<unknown>
  font_size?: RetroSlot<unknown>
  font_weight?: RetroSlot<unknown>
  font_weight_bold?: RetroSlot<unknown>
  terminal_line_height?: RetroSlot<unknown>
  terminal_cell_width?: RetroSlot<unknown>
  antialiasingMode?: RetroSlot<string>
  renderFont?: RetroSlot<string>
}
export type OrcaRenderRetroState = {
  antialiasingMode?: RetroSlot<string>
  renderFont?: RetroSlot<string>
}
export type OrcaRetroState = {
  terminalCursorStyle?: RetroSlot<unknown>
  terminalFontFamily?: RetroSlot<unknown>
  terminalFontSize?: RetroSlot<unknown>
  terminalFontWeight?: RetroSlot<unknown>
  terminalFontWeightBold?: RetroSlot<unknown>
  terminalLineHeight?: RetroSlot<unknown>
  terminalLigatures?: RetroSlot<unknown>
  codeFontSmoothing?: RetroSlot<unknown>
}
export type WarpRetroState = {
  font_name?: RetroSlot<string>
  ligature_rendering_enabled?: RetroSlot<boolean>
}
export type VscodeRetroState = {
  fontFamily?: RetroSlot<string>
  fontWeight?: RetroSlot<string>
  fontWeightBold?: RetroSlot<string>
  lineHeight?: RetroSlot<number>
  cursorStyle?: RetroSlot<string>
  cursorBlinking?: RetroSlot<boolean>
}

export function normalizeVscodeRetroState(
  prev: VscodeRetroState | RetroSlot<string> | undefined,
): VscodeRetroState | undefined {
  if (!prev || typeof prev !== 'object') return undefined
  if ('applied' in prev && 'hadKey' in prev) return { fontFamily: prev as RetroSlot<string> }
  return prev as VscodeRetroState
}

export type GhosttyRetroState = {
  fontFamily?: RetroSlot<string | string[]>
  adjustCellHeight?: RetroSlot<string>
  cursorStyle?: RetroSlot<string>
  cursorStyleBlink?: RetroSlot<boolean>
}

export type RetroState = {
  wt?: Record<string, WtRetroState>
  herdr?: Record<string, HerdrRetroState>
  orca?: Record<string, OrcaRetroState>
  orcaRender?: Record<string, OrcaRenderRetroState>
  warp?: Record<string, WarpRetroState>
  vscode?: Record<string, VscodeRetroState>
  ghostty?: Record<string, GhosttyRetroState>
}

const sameSlotValue = (a: unknown, b: unknown): boolean =>
  a === b ||
  (typeof a === 'number' &&
    typeof b === 'number' &&
    Number.isFinite(a) &&
    Number.isFinite(b) &&
    Math.fround(a) === Math.fround(b)) ||
  (typeof a === 'object' && typeof b === 'object' && a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b))

const STAGED_DISK = Symbol('stagedDisk')
type StagedDisk = { hasKey: boolean; current: unknown }

function withStagedDisk<T>(slot: RetroSlot<T>, hasKey: boolean, current: T | undefined): RetroSlot<T> {
  Object.defineProperty(slot, STAGED_DISK, { value: { hasKey, current }, enumerable: false })
  return slot
}

export function mergeRestoring<T>(prev: T | undefined, next: T | undefined): T | undefined {
  if (prev === undefined) return markRestoring(next)
  if (next === undefined) return markRestoring(prev)
  if (
    prev && next && typeof prev === 'object' && typeof next === 'object' &&
    !Array.isArray(prev) && !Array.isArray(next)
  ) {
    if ('applied' in prev && 'hadKey' in prev && 'applied' in next && 'hadKey' in next) {
      const p = prev as RetroSlot
      const n = next as RetroSlot & { [STAGED_DISK]?: StagedDisk }
      if (n.userOwned) return next
      const disk = n[STAGED_DISK]
      if (disk !== undefined) {
        const staged: Record<string, unknown> = { ...(next as Record<string, unknown>) }
        if (!disk.hasKey) {
          if (!n.hadKey) staged.restoring = true
        } else if (n.hadKey && sameSlotValue(disk.current, n.original)) {
          staged.restoring = true
        } else if (!sameSlotValue(disk.current, n.applied)) {
          staged.previousApplied = disk.current
        }
        return staged as T
      }
      const baseApplied = p.previousApplied !== undefined ? p.previousApplied : p.applied
      const staged: Record<string, unknown> = { ...(next as Record<string, unknown>) }
      if (p.restoring) staged.restoring = true
      if (!sameSlotValue(baseApplied, n.applied)) staged.previousApplied = baseApplied
      else if (p.previousApplied !== undefined) staged.previousApplied = p.previousApplied
      return staged as T
    }
    const out: Record<string, unknown> = { ...(next as Record<string, unknown>) }
    for (const [k, v] of Object.entries(prev as Record<string, unknown>)) {
      out[k] = k in out ? mergeRestoring(v, out[k]) : markRestoring(v)
    }
    for (const [k, v] of Object.entries(next as Record<string, unknown>)) {
      if (!(k in prev)) out[k] = markRestoring(v)
    }
    return out as T
  }
  return next
}

export function markRestoring<T>(slot: T): T {
  if (!slot || typeof slot !== 'object' || Array.isArray(slot)) return slot
  if ('applied' in slot && 'hadKey' in slot) {
    return (slot as RetroSlot).userOwned ? slot : ({ ...slot, restoring: true } as T)
  }
  return Object.fromEntries(Object.entries(slot).map(([k, v]) => [k, markRestoring(v)])) as T
}

/**
 * Non-clobbering state machine for a single app setting:
 * - Applying (`want !== undefined`): snapshots the pre-Themmey value once, or marks `userOwned` if the user edited it manually so subsequent applies never overwrite it.
 * - Restoring (`want === undefined`): restores the snapshot only if the setting still matches what Themmey wrote (retaining `userOwned` across temporary releases when `keepOwnership` is set).
 */
export function syncSlot<T>(
  hasKey: boolean,
  current: T | undefined,
  want: T | undefined,
  slot: RetroSlot<T> | undefined,
  keepOwnership = false,
): { write: boolean; remove?: boolean; value?: T; slot: RetroSlot<T> | undefined } {
  const matchesApplied = (s: RetroSlot<T>) =>
    sameSlotValue(current, s.applied) || (s.previousApplied !== undefined && sameSlotValue(current, s.previousApplied))

  if (want !== undefined) {
    if (slot !== undefined) {
      const restoredToOriginal = Boolean(slot.restoring && (slot.hadKey ? sameSlotValue(current, slot.original) : !hasKey))
      if (!restoredToOriginal && (slot.userOwned || !matchesApplied(slot))) {
        return {
          write: false,
          slot: { hadKey: slot.hadKey, ...(slot.hadKey ? { original: slot.original } : {}), applied: slot.applied, userOwned: true },
        }
      }
      const cleanSlot = withStagedDisk<T>(
        {
          hadKey: slot.hadKey,
          ...(slot.hadKey ? { original: slot.original } : {}),
          applied: want,
        },
        hasKey,
        current,
      )
      return sameSlotValue(current, want)
        ? { write: false, slot: cleanSlot }
        : { write: true, value: want, slot: cleanSlot }
    }
    return {
      write: !sameSlotValue(current, want),
      value: want,
      slot: withStagedDisk<T>({ hadKey: hasKey, ...(hasKey ? { original: current } : {}), applied: want }, hasKey, current),
    }
  }
  if (slot === undefined) return { write: false, slot: undefined }
  if (slot.restoring && (slot.hadKey ? sameSlotValue(current, slot.original) : !hasKey)) return { write: false, slot: undefined }
  if (slot.userOwned || !matchesApplied(slot)) {
    if (keepOwnership) {
      return {
        write: false,
        slot: { hadKey: slot.hadKey, ...(slot.hadKey ? { original: slot.original } : {}), applied: slot.applied, userOwned: true },
      }
    }
    return { write: false, slot: undefined }
  }
  if (!slot.hadKey) return { write: true, remove: true, slot: undefined }
  return { write: !sameSlotValue(current, slot.original), value: slot.original, slot: undefined }
}

export const RETRO_FONT_FILES: Readonly<Record<string, readonly string[]>> = {
  'PxPlus IBM VGA8': ['PxPlus_IBM_VGA8.ttf'],
  'PxPlus IBM VGA9': ['PxPlus_IBM_VGA9.ttf'],
  'PxPlus IBM VGA 8x16': ['PxPlus_IBM_VGA_8x16.ttf'],
  'PxPlus IBM VGA 9x16': ['PxPlus_IBM_VGA_9x16.ttf'],
  'Ac437 IBM VGA 8x16': ['Ac437_IBM_VGA_8x16.ttf'],
  'Ac437 IBM VGA 9x16': ['Ac437_IBM_VGA_9x16.ttf'],
  'Mx437 IBM VGA 8x16': ['Mx437_IBM_VGA_8x16.ttf'],
  'Mx437 IBM VGA 9x16': ['Mx437_IBM_VGA_9x16.ttf'],
  'More Perfect DOS VGA': ['MorePerfectDOSVGA.ttf'],
  'Perfect DOS VGA 437 Win': ['Perfect DOS VGA 437 Win.ttf'],
  'Perfect DOS VGA 437': ['Perfect DOS VGA 437.ttf'],
  'BigBlueTerm NF': ['BigBlueTermNF-Regular.ttf', 'BigBlueTermPlusNerdFontMono-Regular.ttf', 'BigBlueTerm437NerdFontMono-Regular.ttf'],
  'BigBlueTermPlus NF': ['BigBlueTermPlusNF-Regular.ttf', 'BigBlueTermPlusNerdFontMono-Regular.ttf'],
  'BigBlueTerm437 NF': ['BigBlueTerm437NF-Regular.ttf', 'BigBlueTerm437NerdFontMono-Regular.ttf'],
  'BigBlueTermPlus Nerd Font Mono': ['BigBlueTermPlusNerdFontMono-Regular.ttf'],
  'BigBlueTerm437 Nerd Font Mono': ['BigBlueTerm437NerdFontMono-Regular.ttf'],
  'Glass TTY VT220': ['Glass_TTY_VT220.ttf'],
  'PxPlus IBM MDA': ['PxPlus_IBM_MDA.ttf'],
  'Ac437 IBM MDA': ['Ac437_IBM_MDA.ttf'],
  'Mx437 IBM MDA': ['Mx437_IBM_MDA.ttf'],
  'VT323': ['VT323-Regular.ttf'],
  '3270 Nerd Font Mono': ['3270NerdFontMono-Regular.ttf'],
  'IBM 3270': ['3270-Regular.ttf', 'IBM3270-Regular.ttf'],
  'Fixedsys Excelsior 3.01': ['FSEX300.ttf'],
  'Fixedsys Excelsior': ['FSEX302.ttf'],
  'Cascadia Mono': ['CascadiaMono.ttf'],
  'Cascadia Mono PL': ['CascadiaMonoPL.ttf'],
  'CaskaydiaMono NF': ['CaskaydiaMonoNF-Regular.ttf', 'CaskaydiaMonoNerdFontMono-Regular.ttf', 'CaskaydiaMonoNerdFont-Regular.ttf', 'CaskaydiaMono NF Regular.ttf'],
  'CaskaydiaMono Nerd Font': ['CaskaydiaMonoNerdFont-Regular.ttf', 'CaskaydiaMonoNF-Regular.ttf'],
  'CaskaydiaMono Nerd Font Mono': ['CaskaydiaMonoNerdFontMono-Regular.ttf', 'CaskaydiaMonoNF-Regular.ttf'],
  'Consolas': ['consola.ttf', 'Consolas.ttf'],
  'Inconsolata': ['Inconsolata-Regular.ttf', 'Inconsolata.otf'],
  'Inconsolata NF': ['InconsolataNF-Regular.ttf'],
  'Inconsolata Nerd Font': ['InconsolataNerdFont-Regular.ttf'],
  'Inconsolata Nerd Font Mono': ['InconsolataNerdFontMono-Regular.ttf'],
  'Anonymous Pro': ['AnonymousPro-Regular.ttf'],
  'AnonymicePro NF': ['AnonymiceProNF-Regular.ttf'],
  'AnonymicePro Nerd Font': ['AnonymiceProNerdFont-Regular.ttf'],
  'AnonymicePro Nerd Font Mono': ['AnonymiceProNerdFontMono-Regular.ttf'],
  'Fixed 6x13': ['Fixed6x13-Regular.ttf'],
  'Fixed6x13': ['Fixed6x13-Regular.ttf'],
  'Courier New': ['cour.ttf', 'Courier_New.ttf', 'Courier New.ttf'],
  'Lucida Console': ['lucon.ttf', 'LucidaConsole.ttf'],
  'Lucida Sans Typewriter': ['ltype.ttf', 'LucidaSansTypewriterRegular.ttf', 'LucidaTypewriterRegular.ttf'],
  'Liberation Mono': ['LiberationMono-Regular.ttf'],
  'Print Char 21': ['PrintChar21.ttf'],
  'ProFontWindows': ['ProFontWindows.ttf'],
  'ProFont': ['ProFontWindows.ttf'],
  'ProFontIIx': ['ProFontIIx.ttf'],
  'ProFont IIx NF': ['ProFontIIxNF-Regular.ttf', 'ProFontIIxNerdFontMono-Regular.ttf', 'ProFontIIxNerdFont-Regular.ttf', 'ProFont IIx NF Regular.ttf'],
  'ProFont IIx Nerd Font': ['ProFontIIxNerdFont-Regular.ttf', 'ProFontIIxNF-Regular.ttf'],
  'ProFont IIx Nerd Font Mono': ['ProFontIIxNerdFontMono-Regular.ttf', 'ProFontIIxNF-Regular.ttf'],
  'ProFontIIx NF': ['ProFontIIxNF-Regular.ttf', 'ProFontIIxNerdFontMono-Regular.ttf', 'ProFontIIxNerdFont-Regular.ttf'],
  'ProFontIIx Nerd Font': ['ProFontIIxNerdFont-Regular.ttf', 'ProFontIIxNF-Regular.ttf'],
  'ProFontIIx Nerd Font Mono': ['ProFontIIxNerdFontMono-Regular.ttf', 'ProFontIIxNF-Regular.ttf'],
  'Meslo LG S': ['MesloLGS-Regular.ttf'],
  'MesloLGS NF': ['MesloLGSNF-Regular.ttf', 'MesloLGSNerdFontMono-Regular.ttf', 'MesloLGSNerdFont-Regular.ttf', 'MesloLGS NF Regular.ttf'],
  'MesloLGS Nerd Font': ['MesloLGSNerdFont-Regular.ttf', 'MesloLGSNF-Regular.ttf'],
  'MesloLGS Nerd Font Mono': ['MesloLGSNerdFontMono-Regular.ttf', 'MesloLGSNF-Regular.ttf'],
  'Monaco': ['Monaco.ttf', 'Monaco.dfont'],
  'Menlo': ['Menlo.ttc', 'Menlo-Regular.ttf'],
  'DejaVu Sans Mono': ['DejaVuSansMono.ttf'],
  'DejaVuSansM NF': ['DejaVuSansMNF-Regular.ttf', 'DejaVuSansMNerdFontMono-Regular.ttf', 'DejaVuSansMNerdFont-Regular.ttf', 'DejaVuSansM NF Regular.ttf'],
  'DejaVuSansM Nerd Font': ['DejaVuSansMNerdFont-Regular.ttf', 'DejaVuSansMNF-Regular.ttf'],
  'DejaVuSansM Nerd Font Mono': ['DejaVuSansMNerdFontMono-Regular.ttf', 'DejaVuSansMNF-Regular.ttf'],
  'Ubuntu Mono': ['UbuntuMono-R.ttf', 'UbuntuMono-Regular.ttf'],
  'UbuntuMono NF': ['UbuntuMonoNF-Regular.ttf', 'UbuntuMonoNerdFontMono-Regular.ttf', 'UbuntuMonoNerdFont-Regular.ttf', 'UbuntuMono NF Regular.ttf'],
  'UbuntuMono Nerd Font': ['UbuntuMonoNerdFont-Regular.ttf', 'UbuntuMonoNF-Regular.ttf'],
  'UbuntuMono Nerd Font Mono': ['UbuntuMonoNerdFontMono-Regular.ttf', 'UbuntuMonoNF-Regular.ttf'],
  'Ubuntu Sans Mono': ['UbuntuSansMono-Regular.ttf', 'UbuntuSansMono[wght].ttf'],
  'Topaz Unicode KS13': ['topaz_unicode_ks13_regular.ttf'],
  'Pet Me 64': ['PetMe64.ttf'],
  'C64 Pro Mono': ['C64_Pro_Mono-STYLE.ttf'],
  'Bedstead': ['bedstead.otf'],
  'Atari ST 8x16': ['AtariST8x16.ttf'],
  'Andale Mono': ['Andale Mono.ttf', 'andalemo.ttf', 'AndaleMono.ttf'],
  'Hack': ['Hack-Regular.ttf'],
  'Noto Sans Mono': ['NotoSansMono-Regular.ttf'],
  'Terminus': ['Terminus.ttf', 'TerminusTTF.ttf'],
  'Terminus (TTF)': ['TerminusTTF.ttf', 'Terminus.ttf'],
  'Terminus TTF': ['TerminusTTF.ttf', 'Terminus.ttf'],
  'GohuFont': ['gohufont-14.ttf'],
  'GohuFont 14': ['gohufont-14.ttf'],
  'GohuFont 14 NF': ['GohuFont14NF-Regular.ttf', 'GohuFont14NerdFontMono-Regular.ttf', 'GohuFont14NerdFont-Regular.ttf', 'GohuFontuni14NerdFontMono-Regular.ttf', 'GohuFont 14 NF Regular.ttf'],
  'GohuFont 14 Nerd Font': ['GohuFont14NerdFont-Regular.ttf', 'GohuFontuni14NerdFont-Regular.ttf', 'GohuFont14NF-Regular.ttf'],
  'GohuFont 14 Nerd Font Mono': ['GohuFont14NerdFontMono-Regular.ttf', 'GohuFontuni14NerdFontMono-Regular.ttf', 'GohuFont14NF-Regular.ttf'],
  'GohuFont14 NF': ['GohuFont14NF-Regular.ttf', 'GohuFont14NerdFontMono-Regular.ttf', 'GohuFont14NerdFont-Regular.ttf'],
  'GohuFont14 Nerd Font': ['GohuFont14NerdFont-Regular.ttf', 'GohuFont14NF-Regular.ttf'],
  'GohuFont14 Nerd Font Mono': ['GohuFont14NerdFontMono-Regular.ttf', 'GohuFont14NF-Regular.ttf'],
  'GohuFont uni14 NF': ['GohuFontuni14NF-Regular.ttf', 'GohuFontuni14NerdFontMono-Regular.ttf', 'GohuFontuni14NerdFont-Regular.ttf'],
  'GohuFont uni14 Nerd Font': ['GohuFontuni14NerdFont-Regular.ttf', 'GohuFontuni14NF-Regular.ttf'],
  'GohuFont uni14 Nerd Font Mono': ['GohuFontuni14NerdFontMono-Regular.ttf', 'GohuFontuni14NF-Regular.ttf'],
}

const RETRO_VGA9_FACES = [
  'PxPlus IBM VGA 9x16',
  'PxPlus IBM VGA9',
  'Ac437 IBM VGA 9x16',
  'Mx437 IBM VGA 9x16',
] as const

const RETRO_VGA8_FACES = [
  'PxPlus IBM VGA8',
  'PxPlus IBM VGA 8x16',
  'Ac437 IBM VGA 8x16',
  'Mx437 IBM VGA 8x16',
] as const

const RETRO_VGA_FALLBACK_FACES = [
  'More Perfect DOS VGA',
  'Perfect DOS VGA 437 Win',
  'Perfect DOS VGA 437',
  'BigBlueTermPlus Nerd Font Mono',
  'BigBlueTerm437 Nerd Font Mono',
  'BigBlueTerm NF',
  'BigBlueTermPlus NF',
  'BigBlueTerm437 NF',
  'VT323',
] as const

const RETRO_VGA_FACES = [
  ...RETRO_VGA9_FACES,
  ...RETRO_VGA8_FACES,
  ...RETRO_VGA_FALLBACK_FACES,
] as const

const RETRO_CRT_FACES = [
  'PxPlus IBM MDA',
  'Ac437 IBM MDA',
  'Mx437 IBM MDA',
  'Glass TTY VT220',
  'VT323',
  '3270 Nerd Font Mono',
  'IBM 3270',
] as const

const RETRO_FIXEDSYS_FACES = ['Fixedsys Excelsior', 'Fixedsys Excelsior 3.01'] as const

const CASCADIA_NF_TWINS = [
  'CaskaydiaMono NF',
  'CaskaydiaMono Nerd Font',
  'CaskaydiaMono Nerd Font Mono',
  'Cascadia Mono PL',
] as const

const INCONSOLATA_FACES = [
  'Inconsolata',
  'Inconsolata NF',
  'Inconsolata Nerd Font',
  'Inconsolata Nerd Font Mono',
] as const

const ANONYMOUS_PRO_FACES = [
  'Monaco',
  'Anonymous Pro',
  'AnonymicePro NF',
  'AnonymicePro Nerd Font',
  'AnonymicePro Nerd Font Mono',
] as const

const FIXED_6X13_FACES = ['Fixed 6x13', 'Fixed6x13'] as const

const PROFONT_FACES = [
  'Monaco',
  'ProFontWindows',
  'ProFont',
  'ProFontIIx',
  'ProFont IIx NF',
  'ProFont IIx Nerd Font',
  'ProFont IIx Nerd Font Mono',
  'ProFontIIx NF',
  'ProFontIIx Nerd Font',
  'ProFontIIx Nerd Font Mono',
] as const

const MESLO_FACES = [
  'Menlo',
  'Meslo LG S',
  'MesloLGS NF',
  'MesloLGS Nerd Font',
  'MesloLGS Nerd Font Mono',
] as const

const GOHU_FACES = [
  'GohuFont',
  'GohuFont 14',
  'GohuFont 14 NF',
  'GohuFont 14 Nerd Font',
  'GohuFont 14 Nerd Font Mono',
  'GohuFont14 NF',
  'GohuFont14 Nerd Font',
  'GohuFont14 Nerd Font Mono',
  'GohuFont uni14 NF',
  'GohuFont uni14 Nerd Font',
  'GohuFont uni14 Nerd Font Mono',
] as const

const TERMINUS_FACES = ['Terminus (TTF)', 'Terminus', 'Terminus TTF'] as const

const DEJAVU_FACES = [
  'DejaVu Sans Mono',
  'DejaVuSansM NF',
  'DejaVuSansM Nerd Font',
  'DejaVuSansM Nerd Font Mono',
] as const

const UBUNTU_FACES = [
  'Ubuntu Mono',
  'UbuntuMono NF',
  'UbuntuMono Nerd Font',
  'UbuntuMono Nerd Font Mono',
] as const

const IBM_3270_FACES = ['IBM 3270', '3270 Nerd Font Mono'] as const

const VT220_FACES = ['Glass TTY VT220', 'VT323'] as const

const AMIGA_FACES = ['Topaz Unicode KS13', ...RETRO_VGA8_FACES] as const

const C64_FACES = ['Pet Me 64', 'C64 Pro Mono', ...RETRO_VGA8_FACES] as const

const BBC_FACES = ['Bedstead', ...RETRO_VGA8_FACES] as const

const ATARI_FACES = ['Atari ST 8x16', ...RETRO_VGA8_FACES] as const

const HOMEBREW_FACES = ['Andale Mono', 'Monaco', ...MESLO_FACES] as const

const BREEZE_FACES = ['Hack', ...DEJAVU_FACES] as const

const HAIKU_FACES = ['Noto Sans Mono', ...DEJAVU_FACES] as const

/** Optional font family names to probe on disk for an OS theme slug and host platform. */
export function retroFontProbesFor(slug: string, platform: RetroPlatform): readonly string[] {
  switch (slug) {
    case 'campbell':
      return ['Cascadia Mono', 'Cascadia Mono PL']
    case 'powershell':
    case 'windows-vista':
    case 'windows-7':
      return platform === 'windows' ? [] : ['Consolas', 'Inconsolata']
    case 'command-prompt':
    case 'command-silver':
    case 'windows-xp':
      return platform === 'windows' ? [] : ['Lucida Console', 'DejaVu Sans Mono', 'Liberation Mono']
    case 'windows-3-1':
      return platform === 'linux'
        ? [...RETRO_FIXEDSYS_FACES, 'Courier New', 'Liberation Mono']
        : RETRO_FIXEDSYS_FACES
    case 'windows-95':
    case 'windows-98':
      return platform === 'linux'
        ? [...RETRO_FIXEDSYS_FACES, 'Liberation Mono']
        : RETRO_FIXEDSYS_FACES
    case 'ms-dos':
    case 'qbasic':
      return RETRO_VGA_FACES
    case 'apple-ii':
      return ['Print Char 21', ...RETRO_VGA_FACES]
    case 'phosphor-amber':
      return RETRO_CRT_FACES
    case 'classic-mac-os':
    case 'system-7':
      return ['Monaco', 'Courier New', 'Liberation Mono']
    case 'mac-os-x-aqua':
      return ['Monaco', 'Anonymous Pro', 'Menlo', 'DejaVu Sans Mono']
    case 'mac-os-x-pro':
      return ['Menlo', 'Monaco', 'Liberation Mono']
    case 'linux-tty':
      return [...RETRO_VGA8_FACES, 'Terminus', ...RETRO_VGA9_FACES, ...RETRO_VGA_FALLBACK_FACES]
    case 'xterm':
      return [...FIXED_6X13_FACES, 'GohuFont', 'DejaVu Sans Mono', 'Liberation Mono', 'Courier New']
    case 'cde':
      return ['Lucida Sans Typewriter', 'Liberation Mono', 'DejaVu Sans Mono', 'Courier New']
    case 'ubuntu-human':
      return ['DejaVu Sans Mono', 'Ubuntu Mono', 'Ubuntu Sans Mono']
    case 'gnome-tango':
      return ['DejaVu Sans Mono', 'Liberation Mono']
    case 'phosphor-green':
      return RETRO_CRT_FACES
    case 'ibm-3270':
      return IBM_3270_FACES
    case 'dec-vt220':
      return VT220_FACES
    case 'mac-os-x-homebrew':
      return HOMEBREW_FACES
    case 'amiga-workbench':
      return AMIGA_FACES
    case 'commodore-64':
      return C64_FACES
    case 'bbc-micro':
      return BBC_FACES
    case 'atari-st':
      return ATARI_FACES
    case 'kde-breeze':
      return BREEZE_FACES
    case 'haiku':
      return HAIKU_FACES
    default:
      return []
  }
}

/** Era-accurate retro font and antialiasing profile for an OS theme. */
export function retroFontOf(theme: Theme, options: RetroFontOptions = {}): RetroFontSpec {
  const platform = options.platform ?? 'windows'
  const pick = (names: readonly string[]) => names.find(name => options.installed?.has(name))
  const hasInstalled = (options.installed?.size ?? 0) > 0
  const stockFallback = platform === 'windows' ? 'Lucida Console' : platform === 'macos' ? 'Monaco' : 'DejaVu Sans Mono'

  switch (theme.slug) {
    case 'campbell':
      if (platform === 'windows') {
        if (options.installed?.has('Cascadia Mono')) {
          return { face: 'Cascadia Mono', antialiasingMode: 'grayscale' }
        }
        const twin = pick(CASCADIA_NF_TWINS)
        if (twin) return { face: twin, wtFace: 'Cascadia Mono', antialiasingMode: 'grayscale' }
        return options.hasSystemCascadia === false
          ? { face: 'Consolas', wtFace: 'Cascadia Mono', antialiasingMode: 'grayscale' }
          : { face: 'Cascadia Mono', antialiasingMode: 'grayscale' }
      }
      return {
        face: pick(['Cascadia Mono', ...CASCADIA_NF_TWINS]) ?? (platform === 'macos' ? 'Menlo' : 'DejaVu Sans Mono'),
        antialiasingMode: 'grayscale',
      }
    case 'powershell':
    case 'windows-vista':
    case 'windows-7':
      if (platform === 'windows') {
        const winFace = !hasInstalled || options.installed?.has('Consolas')
          ? 'Consolas'
          : pick(['Consolas', ...INCONSOLATA_FACES, 'Cascadia Mono', ...CASCADIA_NF_TWINS]) ?? 'Consolas'
        return { face: winFace, antialiasingMode: 'cleartype' }
      }
      return {
        face: pick(['Consolas', ...INCONSOLATA_FACES, 'Cascadia Mono', ...CASCADIA_NF_TWINS]) ?? (platform === 'macos' ? 'Menlo' : 'DejaVu Sans Mono'),
        antialiasingMode: 'cleartype',
      }
    case 'command-prompt':
    case 'command-silver':
    case 'windows-xp':
      if (platform === 'windows') {
        const winFace = !hasInstalled || options.installed?.has('Lucida Console')
          ? 'Lucida Console'
          : pick(['Lucida Console', ...DEJAVU_FACES, 'Liberation Mono']) ?? stockFallback
        return { face: winFace, antialiasingMode: 'aliased' }
      }
      return {
        face: pick(['Lucida Console', ...DEJAVU_FACES, 'Liberation Mono']) ?? stockFallback,
        antialiasingMode: 'aliased',
      }
    case 'windows-3-1': {
      const fixedsys = pick(RETRO_FIXEDSYS_FACES)
      if (platform === 'linux') {
        return {
          face: fixedsys ?? pick(['Courier New', 'Liberation Mono']) ?? 'DejaVu Sans Mono',
          antialiasingMode: 'aliased',
        }
      }
      return { face: fixedsys ?? 'Courier New', antialiasingMode: 'aliased' }
    }
    case 'windows-95':
    case 'windows-98': {
      const fixedsys = pick(RETRO_FIXEDSYS_FACES)
      if (platform === 'linux') {
        return {
          face: fixedsys ?? pick(['Liberation Mono']) ?? stockFallback,
          antialiasingMode: 'aliased',
        }
      }
      return { face: fixedsys ?? stockFallback, antialiasingMode: 'aliased' }
    }
    case 'ms-dos':
    case 'qbasic':
      return { face: pick(RETRO_VGA_FACES) ?? stockFallback, antialiasingMode: 'aliased' }
    case 'apple-ii':
      return { face: pick(['Print Char 21', ...RETRO_VGA_FACES]) ?? stockFallback, antialiasingMode: 'aliased' }
    case 'phosphor-amber': {
      const crt = pick(RETRO_CRT_FACES)
      const antialiasingMode: RetroAntialiasing = crt === '3270 Nerd Font Mono' || crt === 'IBM 3270' ? 'grayscale' : 'aliased'
      return { face: crt ?? stockFallback, antialiasingMode }
    }
    case 'classic-mac-os':
    case 'system-7':
      if (platform === 'macos') return { face: pick(PROFONT_FACES) ?? 'Monaco', antialiasingMode: 'aliased' }
      if (platform === 'windows') return { face: pick(PROFONT_FACES) ?? 'Courier New', antialiasingMode: 'aliased' }
      return { face: pick([...PROFONT_FACES, 'Courier New', 'Liberation Mono']) ?? 'DejaVu Sans Mono', antialiasingMode: 'aliased' }
    case 'mac-os-x-aqua':
      if (platform === 'macos') return { face: pick([...ANONYMOUS_PRO_FACES, 'Menlo']) ?? 'Monaco', antialiasingMode: 'grayscale' }
      if (platform === 'windows') return { face: pick([...ANONYMOUS_PRO_FACES, 'Menlo']) ?? 'Consolas', antialiasingMode: 'grayscale' }
      return { face: pick([...ANONYMOUS_PRO_FACES, 'Menlo', 'DejaVu Sans Mono', 'Liberation Mono']) ?? 'DejaVu Sans Mono', antialiasingMode: 'grayscale' }
    case 'mac-os-x-pro':
      if (platform === 'macos') return { face: pick([...MESLO_FACES, 'Monaco']) ?? 'Menlo', antialiasingMode: 'grayscale' }
      if (platform === 'windows') return { face: pick([...MESLO_FACES, 'Monaco']) ?? 'Consolas', antialiasingMode: 'grayscale' }
      return { face: pick([...MESLO_FACES, 'Monaco', 'Liberation Mono']) ?? 'DejaVu Sans Mono', antialiasingMode: 'grayscale' }
    case 'linux-tty':
      return { face: pick([...RETRO_VGA8_FACES, ...TERMINUS_FACES, ...RETRO_VGA9_FACES, ...RETRO_VGA_FALLBACK_FACES]) ?? stockFallback, antialiasingMode: 'aliased' }
    case 'xterm':
      if (platform === 'windows') return { face: pick([...FIXED_6X13_FACES, ...GOHU_FACES, 'DejaVu Sans Mono', 'Liberation Mono']) ?? 'Courier New', antialiasingMode: 'aliased' }
      if (platform === 'macos') return { face: pick([...FIXED_6X13_FACES, ...GOHU_FACES, 'DejaVu Sans Mono', 'Liberation Mono']) ?? 'Monaco', antialiasingMode: 'aliased' }
      return { face: pick([...FIXED_6X13_FACES, ...GOHU_FACES, 'DejaVu Sans Mono', 'Liberation Mono', 'Courier New']) ?? 'DejaVu Sans Mono', antialiasingMode: 'aliased' }
    case 'cde':
      if (platform === 'windows') return { face: pick(['Lucida Sans Typewriter', 'Liberation Mono', 'DejaVu Sans Mono']) ?? 'Courier New', antialiasingMode: 'aliased' }
      if (platform === 'macos') return { face: pick(['Lucida Sans Typewriter', 'Liberation Mono', 'DejaVu Sans Mono']) ?? 'Monaco', antialiasingMode: 'aliased' }
      return { face: pick(['Lucida Sans Typewriter', 'Liberation Mono', 'DejaVu Sans Mono', 'Courier New']) ?? 'DejaVu Sans Mono', antialiasingMode: 'aliased' }
    case 'ubuntu-human':
      return {
        face: pick([...DEJAVU_FACES, ...UBUNTU_FACES, 'Ubuntu Sans Mono', 'Liberation Mono'])
          ?? (platform === 'windows' ? 'Consolas' : platform === 'macos' ? 'Menlo' : 'DejaVu Sans Mono'),
        antialiasingMode: 'grayscale',
      }
    case 'gnome-tango':
      return {
        face: pick([...DEJAVU_FACES, 'Liberation Mono'])
          ?? (platform === 'windows' ? 'Consolas' : platform === 'macos' ? 'Menlo' : 'DejaVu Sans Mono'),
        antialiasingMode: 'grayscale',
      }
    case 'phosphor-green': {
      const crt = pick(RETRO_CRT_FACES)
      const antialiasingMode: RetroAntialiasing = crt === '3270 Nerd Font Mono' || crt === 'IBM 3270' ? 'grayscale' : 'aliased'
      return { face: crt ?? stockFallback, antialiasingMode }
    }
    case 'ibm-3270':
      return { face: pick(IBM_3270_FACES) ?? stockFallback, antialiasingMode: 'grayscale' }
    case 'dec-vt220':
      return { face: pick([...VT220_FACES, ...RETRO_VGA8_FACES]) ?? stockFallback, antialiasingMode: 'aliased' }
    case 'mac-os-x-homebrew':
      if (platform === 'macos') return { face: pick(HOMEBREW_FACES) ?? 'Monaco', antialiasingMode: 'grayscale' }
      if (platform === 'windows') return { face: pick(HOMEBREW_FACES) ?? 'Consolas', antialiasingMode: 'grayscale' }
      return { face: pick([...HOMEBREW_FACES, 'Liberation Mono']) ?? 'DejaVu Sans Mono', antialiasingMode: 'grayscale' }
    case 'amiga-workbench':
      return { face: pick(AMIGA_FACES) ?? stockFallback, antialiasingMode: 'aliased' }
    case 'commodore-64':
      return { face: pick(C64_FACES) ?? stockFallback, antialiasingMode: 'aliased' }
    case 'bbc-micro':
      return { face: pick(BBC_FACES) ?? stockFallback, antialiasingMode: 'aliased' }
    case 'atari-st':
      return { face: pick(ATARI_FACES) ?? stockFallback, antialiasingMode: 'aliased' }
    case 'kde-breeze':
      return {
        face: pick([...BREEZE_FACES, 'Liberation Mono'])
          ?? (platform === 'windows' ? 'Consolas' : platform === 'macos' ? 'Menlo' : 'DejaVu Sans Mono'),
        antialiasingMode: 'grayscale',
      }
    case 'haiku':
      return {
        face: pick([...HAIKU_FACES, 'Liberation Mono'])
          ?? (platform === 'windows' ? 'Consolas' : platform === 'macos' ? 'Menlo' : 'DejaVu Sans Mono'),
        antialiasingMode: 'grayscale',
      }
    default:
      return { face: stockFallback, antialiasingMode: 'aliased' }
  }
}

export function retroCursorSpecOf(theme: Theme): RetroCursorSpec {
  switch (theme.slug) {
    case 'apple-ii':
    case 'classic-mac-os':
    case 'ubuntu-human':
    case 'cde':
    case 'gnome-tango':
    case 'commodore-64':
    case 'atari-st':
    case 'dec-vt220':
    case 'haiku':
      return { shape: 'block', wtShape: 'filledBox', blink: true }
    case 'phosphor-amber':
    case 'mac-os-x-pro':
    case 'xterm':
    case 'mac-os-x-homebrew':
    case 'amiga-workbench':
    case 'kde-breeze':
      return { shape: 'block', wtShape: 'filledBox', blink: false }
    case 'ibm-3270':
      return { shape: 'underline', wtShape: 'vintage', blink: false }
    case 'campbell':
    case 'system-7':
    case 'mac-os-x-aqua':
      return { shape: 'bar', wtShape: 'bar', blink: true }
    default:
      return { shape: 'underline', wtShape: 'vintage', blink: true }
  }
}

export function retroCursorOf(theme: Theme): RetroCursor {
  return retroCursorSpecOf(theme).wtShape
}

function wtWindowColors(theme: Theme): { titlebar: string; frame: string } {
  switch (theme.slug) {
    case 'campbell': return { titlebar: '#1F1F1F', frame: '#333333' }
    case 'ms-dos': return { titlebar: '#000000', frame: '#555555' }
    case 'phosphor-amber': return { titlebar: '#000000', frame: '#805500' }
    case 'phosphor-green': return { titlebar: '#000000', frame: '#006C32' }
    case 'ibm-3270': return { titlebar: '#000000', frame: '#1F7A3A' }
    case 'qbasic': return { titlebar: '#AAAAAA', frame: '#00AAAA' }
    case 'windows-95': return { titlebar: '#000080', frame: '#C0C0C0' }
    case 'windows-98': return { titlebar: '#0A246A', frame: '#A6CAF0' }
    case 'windows-xp': return { titlebar: '#0054E3', frame: '#3A6EA5' }
    case 'windows-vista': return { titlebar: '#102436', frame: '#2B4C6A' }
    case 'windows-7': return { titlebar: '#B9D1EA', frame: '#5A87B8' }
    default: return { titlebar: '#000080', frame: '#C0C0C0' }
  }
}

export type WtWindowTheme = {
  name: string
  window: { applicationTheme: 'dark' | 'light'; useMica: boolean; frame: string; unfocusedFrame: string }
  tabRow: { background: string; unfocusedBackground: string }
  tab: { background: string; unfocusedBackground: string }
}

export function toWtWindowTheme(theme: Theme): WtWindowTheme {
  const { titlebar, frame } = wtWindowColors(theme)
  return {
    name: `Themmey ${theme.label}`,
    window: {
      applicationTheme: theme.dark ? 'dark' : 'light',
      useMica: false,
      frame,
      unfocusedFrame: '#808080',
    },
    tabRow: {
      background: titlebar,
      unfocusedBackground: '#808080',
    },
    tab: {
      background: 'terminalBackground',
      unfocusedBackground: '#808080FF',
    },
  }
}

/** The appearance request sent to the bundled Orca worker. */
export function toOrcaRequest(theme: Theme) {
  const { name, cursorColor, purple, brightPurple, ...colors } = toWtScheme(theme)
  const terminal = Object.fromEntries(
    Object.entries({ ...colors, cursor: cursorColor!, magenta: purple!, brightMagenta: brightPurple! }).map(([key, hex]) => [key, hex.toLowerCase()]),
  )
  if (!isOsTheme(theme)) {
    return { name: theme.label, mode: theme.dark ? 'dark' : 'light', terminal } as const
  }
  const c = theme.colors
  const lc = (hex: string) => hex.toLowerCase()
  const sidebar = lc(c.sidebar ?? c.widget)
  const frame = lc(c.frame ?? c.widget)
  const accentBg = lc(c.accent)
  const tokens: Record<string, string> = {
    '--background': terminal.background!,
    '--foreground': terminal.foreground!,
    '--card': frame,
    '--card-foreground': lc(inkOn(frame, c.fg, ROLE_CONTRAST)),
    '--popover': lc(c.popup ?? c.widget),
    '--popover-foreground': lc(inkOn(c.popup ?? c.widget, c.fg, ROLE_CONTRAST)),
    '--sidebar': sidebar,
    '--sidebar-foreground': lc(inkOn(sidebar, c.fg, ROLE_CONTRAST)),
    '--sidebar-border': lc(c.border ?? c.subtle),
    '--border': lc(c.border ?? c.subtle),
    '--muted': lc(c.widget),
    '--muted-foreground': lc(readableOn(c.bg, c.muted, ROLE_CONTRAST, theme.dark)),
    '--accent': accentBg,
    '--accent-foreground': contrast(accentBg, '#000000') >= contrast(accentBg, '#ffffff') ? '#000000' : '#ffffff',
  }
  return { name: theme.label, mode: theme.dark ? 'dark' : 'light', terminal, tokens } as const
}

export const ORCA_SYNC_PLUGIN_KEY = 'local.themmey-orca-sync'

const ORCA_RUNTIME_THEME_IDS = {
  dark: `plugin:${ORCA_SYNC_PLUGIN_KEY}/runtime-dark`,
  light: `plugin:${ORCA_SYNC_PLUGIN_KEY}/runtime-light`,
} as const

export function orcaCursorOf(theme: Theme): RetroCursorShape {
  return retroCursorSpecOf(theme).shape
}

/** Builds the `plugins-data/local.themmey-orca-sync/appearance.json` payload matching `worker.mjs`. */
export function toOrcaAppearanceSnapshot(theme: Theme, existingText?: string): string {
  const req = toOrcaRequest(theme)
  let base: Record<string, unknown> = { schemaVersion: 1 }
  if (existingText?.trim()) {
    try {
      const parsed = JSON.parse(existingText) as unknown
      if (isObject(parsed)) base = { ...parsed, schemaVersion: 1 }
    } catch {
      base = { schemaVersion: 1 }
    }
  }
  const app = JSON.stringify({
    schemaVersion: 1,
    base: req.mode,
    tokens: {
      '--background': req.terminal.background,
      '--foreground': req.terminal.foreground,
      ...('tokens' in req && req.tokens ? req.tokens : {}),
    },
  })
  const terminal = JSON.stringify({
    schemaVersion: 1,
    mode: req.mode,
    terminal: req.terminal,
  })
  return JSON.stringify({ ...base, schemaVersion: 1, [req.mode]: { app, terminal } })
}

export type OrcaSettingsOptions = {
  theme?: Theme
  applyRetro?: boolean
  windowsFont?: boolean
  fontUserOwned?: boolean
  state?: OrcaRetroState
  font?: RetroFontSpec
  fontOptions?: RetroFontOptions
  wtPointSize?: number
  shimInstalled?: boolean
  applyPalette?: boolean
  metrics?: RetroFontMetrics
}

export type OrcaSettingsPatch = {
  text: string
  settings: Record<string, unknown>
  changed: boolean
  state: OrcaRetroState
}

/**
 * Syncs Orca's `settings` document with era typography/cursor/smoothing slots (non-clobbering rollback in
 * `OrcaRetroState`) and offline plugin palette slots when `applyPalette !== false`.
 */
export function updateOrcaSettings(
  input: string | Record<string, unknown> | undefined,
  options: OrcaSettingsOptions = {},
): OrcaSettingsPatch {
  let settings: Record<string, unknown> = {}
  if (typeof input === 'string') {
    if (input.trim()) {
      try {
        const parsed = JSON.parse(input) as unknown
        if (isObject(parsed)) settings = { ...parsed }
      } catch {
        return { text: input, settings: {}, changed: false, state: options.state ?? {} }
      }
    }
  } else if (isObject(input)) {
    settings = { ...input }
  }

  const next: Record<string, unknown> = { ...settings }
  let paletteChanged = false

  if (options.theme && options.applyPalette !== false) {
    const req = toOrcaRequest(options.theme)
    const mode = req.mode
    const runtimeId = ORCA_RUNTIME_THEME_IDS[mode]
    const setField = (key: string, value: unknown) => {
      if (!sameSlotValue(next[key], value)) {
        next[key] = value
        paletteChanged = true
      }
    }
    setField('theme', mode)
    setField('pluginAppTheme', null)
    if (mode === 'dark') {
      setField('pluginAppThemeDark', runtimeId)
      setField('editorThemeDark', runtimeId)
      setField('terminalThemeDark', runtimeId)
      if (Object.hasOwn(next, 'terminalColorOverrides') && next.terminalColorOverrides !== undefined) {
        delete next.terminalColorOverrides
        paletteChanged = true
      }
    } else {
      setField('pluginAppThemeLight', runtimeId)
      setField('editorThemeLight', runtimeId)
      setField('terminalThemeLight', runtimeId)
      if (Object.hasOwn(next, 'terminalColorOverridesLight') && next.terminalColorOverridesLight !== undefined) {
        delete next.terminalColorOverridesLight
        paletteChanged = true
      }
    }
    setField('terminalUseSeparateLightTheme', true)

    const prevPalettes = Array.isArray(next.terminalPluginPalettes) ? next.terminalPluginPalettes : []
    const entry = { id: runtimeId, colors: req.terminal }
    const existingIdx = prevPalettes.findIndex(item => isObject(item) && item.id === runtimeId)
    const updatedPalettes =
      existingIdx >= 0
        ? prevPalettes.map((item, idx) => (idx === existingIdx ? entry : item))
        : [...prevPalettes, entry]
    if (!sameSlotValue(next.terminalPluginPalettes, updatedPalettes)) {
      next.terminalPluginPalettes = updatedPalettes
      paletteChanged = true
    }
  }

  const state = options.state ?? {}
  const nextState: OrcaRetroState = {}
  const theme = options.theme
  const osActive = options.applyRetro !== false && theme && isOsTheme(theme)
  const applyTypography = osActive && options.windowsFont !== false && !options.fontUserOwned
  const keepOwnership = Boolean(options.fontUserOwned)

  const font = applyTypography ? (options.font ?? retroFontOf(theme!, options.fontOptions)) : undefined
  const metrics =
    applyTypography && font
      ? (options.metrics ??
        retroMetricsOf(font, {
          themeSlug: theme!.slug,
          wtPointSize: options.wtPointSize,
        }))
      : undefined
  const wantCursor = osActive ? orcaCursorOf(theme!) : undefined
  const wantFamily = applyTypography && font ? font.face : undefined
  const wantSize = applyTypography && metrics ? metrics.herdrFontSize : undefined
  const wantWeight = applyTypography && metrics ? metrics.fontWeight : undefined
  const wantBold = applyTypography && metrics ? metrics.herdrBoldWeight : undefined
  const wantLineHeight = applyTypography && metrics ? metrics.herdrLineHeight : undefined
  const wantLigatures = applyTypography ? 'off' : undefined
  const wantSmoothing =
    applyTypography && font
      ? options.shimInstalled || font.antialiasingMode === 'cleartype'
        ? 'native'
        : 'grayscale'
      : undefined

  const slotPairs: [keyof OrcaRetroState, unknown, boolean][] = [
    ['terminalCursorStyle', wantCursor, false],
    ['terminalFontFamily', wantFamily, keepOwnership],
    ['terminalFontSize', wantSize, keepOwnership],
    ['terminalFontWeight', wantWeight, keepOwnership],
    ['terminalFontWeightBold', wantBold, keepOwnership],
    ['terminalLineHeight', wantLineHeight, keepOwnership],
    ['terminalLigatures', wantLigatures, keepOwnership],
    ['codeFontSmoothing', wantSmoothing, keepOwnership],
  ]

  let slotChanged = false
  for (const [key, want, keep] of slotPairs) {
    const res = syncSlot(Object.hasOwn(next, key), next[key], want, state[key], keep)
    if (res.slot) nextState[key] = res.slot
    if (!res.write) continue
    slotChanged = true
    if (res.remove) delete next[key]
    else next[key] = res.value
  }

  const changed = paletteChanged || slotChanged
  const formatted = JSON.stringify(next)
  const text = changed
    ? formatted
    : typeof input === 'string' && input.trim()
      ? input
      : formatted
  return { text, settings: next, changed, state: nextState }
}

/** Orca executable candidates in PATH order. */
export function orcaCandidates(path: string | undefined, windows = path !== undefined && (path.includes(';') || /^[a-zA-Z]:[\\/]/.test(path))): string[] {
  return (path ?? '')
    .split(windows ? ';' : ':')
    .map(dir => dir.trim().replace(/^"|"$/g, '').replace(/\\/g, '/'))
    .filter(Boolean)
    .map(dir => `${dir.replace(/\/+$/, '')}/${windows ? 'orca.exe' : 'orca'}`)
}

/** Antigravity CLI (`agy`) executable candidates in PATH order. */
export function agyCandidates(path: string | undefined, windows = path !== undefined && (path.includes(';') || /^[a-zA-Z]:[\\/]/.test(path))): string[] {
  const raw = path ?? ''
  // Respect colon-separated POSIX/MSYS PATH values even when USERPROFILE is present on Windows.
  const useSemicolon = raw.includes(';') || (windows && !raw.includes(':')) || /^[a-zA-Z]:[\\/]/.test(raw)
  const dirs = raw
    .split(useSemicolon ? ';' : ':')
    .map(dir => dir.trim().replace(/^"|"$/g, '').replace(/\\/g, '/'))
    .filter(Boolean)
  const out: string[] = []
  for (const dir of dirs) {
    const normalized = windows ? dir.replace(/^\/([a-zA-Z])(?=\/|$)/, (_, d: string) => `${d.toUpperCase()}:`) : dir
    const clean = normalized.replace(/\/+$/, '')
    if (windows) {
      out.push(`${clean}/agy.exe`, `${clean}/agy`)
    } else {
      out.push(`${clean}/agy`)
    }
  }
  return out
}

/**
 * Parses an Antigravity CLI version banner (such as `1.6.1`, `agy 1.5.30-beta`, `agy version 1.6.1`,
 * or `1.6.1 (build abc)`) into `[major, minor, patch]`. Explicit line-leading `agy`/`antigravity`
 * banners take precedence (never matching mid-sentence warning text); unlabelled bare version lines
 * are accepted only when output is a single non-empty line; prereleases at the `1.6.0` compatibility
 * floor are rejected as unverified (`undefined`), and runtime versions (`Node 22.4.1`) or dates
 * (`2026.12.21`) never match.
 */
export function parseAgyVersion(raw: string): [number, number, number] | undefined {
  const lines = raw.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const accept = (m: RegExpExecArray): [number, number, number] | undefined => {
    const maj = Number(m[1])
    const min = Number(m[2])
    const pat = Number(m[3] ?? '0')
    const pre = m[4] ?? ''
    if (maj >= 1900) return undefined
    // Do not assume an unverified 1.6.0 prerelease (e.g. 1.6.0-rc1) satisfies the stable 1.6.0 floor.
    if (maj === 1 && min === 6 && pat === 0 && pre.startsWith('-')) return undefined
    return [maj, min, pat]
  }
  for (const trimmed of lines) {
    const named = /^(?:agy(?:\.exe)?|antigravity(?:\s+cli)?)(?:\s+version)?\s+v?(\d+)\.(\d+)(?:\.(\d+))?(-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?(?:\s+\([^)]*\))?$/i.exec(trimmed)
    if (named) return accept(named)
  }
  if (lines.length === 1) {
    const bare = /^v?(\d+)\.(\d+)(?:\.(\d+))?(-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?(?:\s+\([^)]*\))?$/.exec(lines[0]!)
    if (bare) return accept(bare)
  }
  return undefined
}

/** Custom color schemes in `~/.gemini/antigravity-cli/themes/` landed in Antigravity CLI 1.6.0. */
export function agyVersionSupportsCustomThemes(version: readonly [number, number, number]): boolean {
  return version[0] > 1 || (version[0] === 1 && version[1] >= 6)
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

// Mask TOML strings and comments while keeping offsets and line boundaries. Brackets in
// strings, comments and multiline values cannot be confused with table headers.
const TOML_LITERALS = /"""(?:\\[\s\S]|[^"\\]|"(?!"")|""(?!"))*"{3,5}|'''(?:[^']|'(?!'')|''(?!'))*'{3,5}|"(?:\\.|[^"\\\r\n])*"|'[^'\r\n]*'|#[^\r\n]*/g

/** Warp's [appearance.text] font keys (`font_name`, `ligature_rendering_enabled`), synced without clobbering manual edits. */
export function updateWarpFont(
  settings: string | undefined,
  wantFace: string | undefined,
  state: WarpRetroState = {},
): { text: string; state: WarpRetroState } {
  const base = settings ?? ''
  const eol = base.includes('\r\n') ? '\r\n' : '\n'
  const maskedBase = base.replace(TOML_LITERALS, tok => tok.replace(/[^\r\n]/g, ' '))
  let secStart = -1
  let secEnd = base.length
  let depth = 0
  for (const { 0: line, index: pos = 0 } of maskedBase.matchAll(/^[^\r\n]+/gm)) {
    if (depth === 0 && /^[ \t]*\[.*\][ \t]*$/.test(line)) {
      const table = tomlTable(base.slice(pos, pos + line.length))
      if (secStart < 0 && table === 'appearance.text') {
        const nl = base.indexOf('\n', pos)
        secStart = nl < 0 ? base.length : nl + 1
      } else if (secStart >= 0) {
        secEnd = pos
        break
      }
    }
    for (const ch of line.match(/[{}\[\]]/g) ?? []) depth += ch === '[' || ch === '{' ? 1 : -1
  }
  let secText = secStart >= 0 ? base.slice(secStart, secEnd) : ''

  const unescapeTomlBasic = (raw: string): string =>
    raw.replace(
      /\\(?:([\\"bfnrte])|x([0-9A-Fa-f]{2})|u([0-9A-Fa-f]{4})|U([0-9A-Fa-f]{8}))/g,
      (m, simple: string | undefined, x2: string | undefined, u4: string | undefined, u8: string | undefined) => {
        if (simple) {
          return ({ '\\': '\\', '"': '"', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', e: '\x1b' } as Record<string, string>)[simple]!
        }
        const cp = parseInt((x2 ?? u4 ?? u8)!, 16)
        if ((cp >= 0xd800 && cp <= 0xdfff) || cp > 0x10ffff) return m
        return String.fromCodePoint(cp)
      },
    )
  const maskMultilineAndComments = (text: string) =>
    text.replace(/"""(?:\\[\s\S]|[^"\\]|"(?!"")|""(?!"))*"{3,5}|'''(?:[^']|'(?!'')|''(?!'))*'{3,5}|#[^\r\n]*/g, tok => tok.replace(/[^\r\n]/g, ' '))
  const keyRe = (key: string) => new RegExp(`^[ \\t]*(?:${key}|"${key}"|'${key}')[ \\t]*=`, 'gm')
  const findEntry = (text: string, key: string) => {
    const masked = maskMultilineAndComments(text)
    const re = keyRe(key)
    let m: RegExpExecArray | null
    while ((m = re.exec(masked)) !== null) {
      const eqEnd = m.index + m[0].length
      const ws = /^[ \t]*/.exec(text.slice(eqEnd))![0].length
      const valStart = eqEnd + ws
      const rest = text.slice(valStart)
      const strLit = /^(?:"""(?:\\[\s\S]|[^"\\]|"(?!"")|""(?!"))*"{3,5}|'''(?:[^']|'(?!'')|''(?!'))*'{3,5}|"(?:\\.|[^"\\\r\n])*"|'[^'\r\n]*')/.exec(rest)
      if (strLit) return { start: m.index, valStart, end: valStart + strLit[0].length, raw: strLit[0] }
      const boolLit = /^(?:true|false)(?=[ \t]*(?:#[^\r\n]*)?(?:\r?\n|$))/.exec(rest)
      if (boolLit) return { start: m.index, valStart, end: valStart + boolLit[0].length, raw: boolLit[0] }
      const nl = rest.search(/\r?\n|$/)
      return { start: m.index, valStart, end: valStart + (nl < 0 ? rest.length : nl), raw: '' }
    }
    return undefined
  }
  const readTomlString = (key: string): { has: boolean; val?: string } => {
    const entry = findEntry(secText, key)
    if (!entry) return { has: false }
    const raw = entry.raw
    if (raw.startsWith('"""')) {
      return { has: true, val: unescapeTomlBasic(raw.slice(3, -3).replace(/^\r?\n/, '').replace(/\\[ \t]*\r?\n[\s]*/g, '')) }
    }
    if (raw.startsWith("'''")) return { has: true, val: raw.slice(3, -3).replace(/^\r?\n/, '') }
    if (raw.startsWith('"')) return { has: true, val: unescapeTomlBasic(raw.slice(1, -1)) }
    if (raw.startsWith("'")) return { has: true, val: raw.slice(1, -1) }
    return { has: true }
  }
  const readTomlBool = (key: string): { has: boolean; val?: boolean } => {
    const entry = findEntry(secText, key)
    if (!entry) return { has: false }
    return entry.raw === 'true' || entry.raw === 'false' ? { has: true, val: entry.raw === 'true' } : { has: true }
  }

  const curFace = readTomlString('font_name')
  const curLig = readTomlBool('ligature_rendering_enabled')
  const faceSync = syncSlot(curFace.has, curFace.val, wantFace, state.font_name)
  const ligSync = syncSlot(curLig.has, curLig.val, wantFace ? false : undefined, state.ligature_rendering_enabled)
  const nextState: WarpRetroState = {}
  if (faceSync.slot) nextState.font_name = faceSync.slot
  if (ligSync.slot) nextState.ligature_rendering_enabled = ligSync.slot

  if (!faceSync.write && !ligSync.write) return { text: base, state: nextState }

  const applyEntry = (text: string, key: string, res: { write: boolean; remove?: boolean; value?: unknown }, serialize: (v: unknown) => string) => {
    if (!res.write) return text
    const entry = findEntry(text, key)
    if (res.remove) {
      if (!entry) return text
      const tail = text.slice(entry.end)
      const tailMatch = /^[ \t]*(?:#[^\r\n]*)?(?:\r?\n|$)/.exec(tail)
      const delEnd = entry.end + (tailMatch ? tailMatch[0].length : 0)
      return text.slice(0, entry.start) + text.slice(delEnd)
    }
    if (entry) {
      return text.slice(0, entry.start) + `${key} = ${serialize(res.value)}` + text.slice(entry.end)
    }
    const line = `${key} = ${serialize(res.value)}`
    return text ? `${line}${eol}${text}` : `${line}${eol}`
  }

  const encodeTomlBasic = (s: string) => JSON.stringify(s).replace(/\x7f/g, '\\u007f')
  secText = applyEntry(secText, 'font_name', faceSync, v => encodeTomlBasic(String(v)))
  secText = applyEntry(secText, 'ligature_rendering_enabled', ligSync, v => String(v))

  if (secStart < 0) {
    const body = base.replace(/\s*$/, '')
    const block = secText.trimEnd()
    if (!block) return { text: base, state: nextState }
    return { text: `${body}${body ? eol + eol : ''}[appearance.text]${eol}${block}${eol}`, state: nextState }
  }
  const out = base.slice(0, secStart) + secText + base.slice(secEnd)
  return { text: matchStyle(base || '\n', out), state: nextState }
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
    `accent: '${readableOn(theme.colors.bg, theme.colors.accent, TERMINAL_CONTRAST, theme.dark).toUpperCase()}'`,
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
export function rowOn(color: string, surfaces: readonly string[], others: readonly string[], text: string, lighten: boolean, minContrast?: number): string {
  const minC = minContrast ?? Math.min(ROW_TEXT_CONTRAST, contrast(color, text))
  const shows = (c: string, on: readonly string[]) => on.every(s => difference(s, c) >= PANEL_MIN_STEP) && contrast(c, text) >= minC
  if (shows(color, surfaces)) return color
  for (const clear of [[...surfaces, ...others], surfaces]) {
    for (const step of lighten ? [0.01, -0.01] : [-0.01, 0.01]) {
      for (let i = 1; i <= 100; i++) {
        const c = lightness(color, step * i)
        if (shows(c, clear)) return c
      }
    }
  }
  return contrast(color, text) >= minC ? color : lighten ? lightness(surfaces[0] ?? '#000000', 0.14) : lightness(surfaces[0] ?? '#ffffff', -0.14)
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
  const popover = lc(c.popup ?? step(0.03))
  const input = lc(c.input ?? step(0.03))
  const chrome = panelChrome(theme, [hover, c.selection, border, lc(c.button ?? step(0.05))])
  // The selected row and a button themmey shades itself show on the bar in every theme; a palette's own button stays.
  const row = (color: string, minC?: number) => lc(rowOn(color, [chrome, c.bg], [hover], c.fg, theme.dark, minC))
  const raised = lc(c.button ?? row(step(0.05)))
  // Find the most constraining panel surface in this theme's polarity so text/muted/dim/accent remain readable everywhere.
  const panelSurfaces = [c.bg, chrome, popover, raised, hover, input]
  const worstSurface = panelSurfaces.reduce((best, sf) =>
    theme.dark ? (luminance(sf) > luminance(best) ? sf : best) : (luminance(sf) < luminance(best) ? sf : best),
  )
  const ink = (color: string, min: number, floorMin = min) => {
    const base = readableOn(chrome, readableOn(c.bg, color, min, theme.dark), min, theme.dark)
    return readableOn(worstSurface, base, floorMin, theme.dark)
  }
  const foreground = lc(ink(c.fg, ROLE_CONTRAST))
  const showsRow = (color: string, surfaces: readonly string[], others: readonly string[], text: string, minContrast: number) =>
    surfaces.every(s => difference(s, color) >= PANEL_MIN_STEP) &&
    others.every(o => difference(o, color) >= PANEL_MIN_STEP) &&
    contrast(color, text) >= minContrast
  const tintSelected = (color: string, surfaces: readonly string[], others: readonly string[], text: string) => {
    if (showsRow(color, surfaces, [], text, ROLE_CONTRAST)) return color
    // When a selection color is too bright/dark/saturated for readable UI text, blend it toward the theme background
    // instead of shifting HSL lightness at full saturation (which turns olive/blue/teal highlights into neon).
    const lacksStep = surfaces.some(s => difference(s, color) < PANEL_MIN_STEP)
    if (contrast(color, text) < ROLE_CONTRAST) {
      const clearSets: readonly (readonly string[])[] = lacksStep ? [others, []] : [[]]
      for (const othersToClear of clearSets) {
        for (let i = 85; i >= 8; i -= 1) {
          const blended = mix(c.bg, color, i / 100)
          if (showsRow(blended, surfaces, othersToClear, text, ROLE_CONTRAST)) return blended
        }
      }
    }
    return rowOn(color, surfaces, others, text, theme.dark, ROLE_CONTRAST)
  }
  const selected = lc(tintSelected(c.selection, [chrome, c.bg], [hover], foreground))
  const accent = lc(ink(c.accent, TERMINAL_CONTRAST))
  const colors: Record<string, string> = {
    background: lc(c.bg),
    surface: lc(c.bg),
    canvas: lc(c.frame ?? lightness(c.bg, -0.02)),
    chrome: lc(chrome),
    popover,
    raised,
    hover,
    selected,
    border,
    input,
    foreground,
    muted: lc(ink(c.muted, ROLE_CONTRAST, DARK_ROLE_CONTRAST)),
    dim: lc(ink(c.subtle, 3.0)),
    accent,
    accent_foreground: contrast(accent, '#ffffff') >= contrast(accent, '#000000') ? '#ffffff' : '#000000',
    solid: foreground,
    solid_foreground: lc(inkOn(foreground, c.bg, ROLE_CONTRAST)),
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
  const s = toWtScheme(theme)
  const colors = toHerdrColors(theme)
  const ansi = Array.from({ length: 16 }, (_, i) => colors[`ansi${i}`])
  const ui = Object.fromEntries(Object.entries(colors).filter(([k]) => !/^(ansi\d+|background|foreground|selection)$/.test(k)))
  const file = { background: colors.background, foreground: colors.foreground, selection: colors.selection, cursor: s.cursorColor!.toLowerCase(), ansi, colors: ui }
  return JSON.stringify(file, null, 2) + '\n'
}

/** Herdr's settings.json with the theme, its appearance and every color set; other settings stay as they are. */
export function updateHerdrSettings(text: string | undefined, theme: Theme): string {
  const settings = JSON.parse(text?.trim() ? text : '{}') as Record<string, unknown>
  return JSON.stringify({ ...settings, theme: HERDR_THEME, appearance: theme.dark ? 'dark' : 'light', colors: toHerdrColors(theme) }, null, 2) + '\n'
}

const HERDR_12PX_FACES = new Set([
  'BigBlueTermPlus Nerd Font Mono',
  'BigBlueTerm437 Nerd Font Mono',
  'BigBlueTerm NF',
  'BigBlueTermPlus NF',
  'BigBlueTerm437 NF',
  'ProFontWindows',
  'ProFont',
  'ProFontIIx',
  'ProFont IIx NF',
  'ProFont IIx Nerd Font',
  'ProFont IIx Nerd Font Mono',
  'ProFontIIx NF',
  'ProFontIIx Nerd Font',
  'ProFontIIx Nerd Font Mono',
])
const HERDR_13PX_FACES = new Set(['Fixed 6x13', 'Fixed6x13'])
const HERDR_14PX_FACES = new Set([
  'GohuFont',
  'GohuFont 14',
  'GohuFont 14 NF',
  'GohuFont 14 Nerd Font',
  'GohuFont 14 Nerd Font Mono',
  'GohuFont14 NF',
  'GohuFont14 Nerd Font',
  'GohuFont14 Nerd Font Mono',
  'GohuFont uni14 NF',
  'GohuFont uni14 Nerd Font',
  'GohuFont uni14 Nerd Font Mono',
])
const HERDR_20PX_FACES = new Set(['Glass TTY VT220'])
// Topaz Unicode KS13 ships an 8x16 strike; Kreative Pet Me 64 and Style64 C64 Pro Mono use an 8px grid drawn at 2x like Print Char 21.
// IBM MDA recreations draw a 9x14 cell on a 1600-unit em (100 units per pixel), so their native size is 16 px.
const HERDR_16PX_FACES = new Set([
  'PxPlus IBM MDA',
  'Ac437 IBM MDA',
  'Mx437 IBM MDA',
  'PxPlus IBM VGA8',
  'PxPlus IBM VGA9',
  'PxPlus IBM VGA 8x16',
  'PxPlus IBM VGA 9x16',
  'Ac437 IBM VGA 8x16',
  'Ac437 IBM VGA 9x16',
  'Mx437 IBM VGA 8x16',
  'Mx437 IBM VGA 9x16',
  'More Perfect DOS VGA',
  'Perfect DOS VGA 437 Win',
  'Perfect DOS VGA 437',
  'Fixedsys Excelsior 3.01',
  'Fixedsys Excelsior',
  'Print Char 21',
  'Topaz Unicode KS13',
  'Pet Me 64',
  'Atari ST 8x16',
  'C64 Pro Mono',
  'Terminus (TTF)',
  'Terminus',
  'Terminus TTF',
  'VT323',
])

const HERDR_MODERN_16PX_FALLBACK_FACES = new Set(['Cascadia Mono', 'Cascadia Mono PL', 'Consolas', 'Menlo'])
// IBM 3270 is an outline font off any pixel grid (2000-unit em, free outline steps): it keeps 16 px but scales with zoom.
const HERDR_SCALABLE_16PX_FACES = new Set(['3270 Nerd Font Mono', 'IBM 3270'])
// Bedstead draws the SAA5050's 6x10 cell on a 1000-unit em with smoothed diagonals: 20 px gives two screen pixels per teletext pixel.
const HERDR_SCALABLE_20PX_FACES = new Set(['Bedstead'])

export type RetroFontMetrics = {
  fixedSize: boolean
  herdrFontSize: number
  wtFontSize?: number
  fontWeight: number
  herdrBoldWeight: number
  wtFontWeight: string
  herdrLineHeight: number
  herdrCellWidth: number
  wtCellHeight: string
  wtCellWidth: string
  wtIntenseTextStyle?: string
}

/** Exact pixel font size in Herdr matching Windows Terminal (96 DPI) or 1:1 pixel-grid TrueType faces. */
export function retroHerdrFontSizeOf(face: string, wtPointSize?: number): number {
  if (HERDR_12PX_FACES.has(face)) return 12
  if (HERDR_13PX_FACES.has(face)) return 13
  if (HERDR_14PX_FACES.has(face)) return 14
  if (HERDR_20PX_FACES.has(face)) return 20
  if (HERDR_16PX_FACES.has(face) || HERDR_SCALABLE_16PX_FACES.has(face)) return 16
  if (HERDR_SCALABLE_20PX_FACES.has(face)) return 20
  if (typeof wtPointSize === 'number' && Number.isFinite(wtPointSize) && wtPointSize >= 6 && wtPointSize <= 54) {
    return Math.round(((wtPointSize * 96) / 72) * 10000) / 10000
  }
  return HERDR_MODERN_16PX_FALLBACK_FACES.has(face) ? 16 : 13.3333
}

/** Era-matched cell spacing, weights, and sizes across Herdr and Windows Terminal for a retro font spec. */
export function retroMetricsOf(
  spec: RetroFontSpec,
  options: { themeSlug?: string; wtPointSize?: number } = {},
): RetroFontMetrics {
  const fixedSize =
    HERDR_12PX_FACES.has(spec.face) ||
    HERDR_13PX_FACES.has(spec.face) ||
    HERDR_14PX_FACES.has(spec.face) ||
    HERDR_20PX_FACES.has(spec.face) ||
    HERDR_16PX_FACES.has(spec.face)
  const herdrFontSize = retroHerdrFontSizeOf(spec.face, options.wtPointSize)
  const wtFontSize = fixedSize || HERDR_SCALABLE_16PX_FACES.has(spec.face) || HERDR_SCALABLE_20PX_FACES.has(spec.face) ? Math.round(((herdrFontSize * 72) / 96) * 10000) / 10000 : undefined
  const isModernWt =
    options.themeSlug === 'campbell' ||
    (!options.themeSlug && (spec.face === 'Cascadia Mono' || spec.face === 'Cascadia Mono PL'))

  let herdrLineHeight = 1.05
  let wtCellHeight = '1.05'
  let herdrBoldWeight = 400
  if (spec.face === '3270 Nerd Font Mono' || spec.face === 'IBM 3270') {
    herdrLineHeight = 1
    wtCellHeight = '1.09'
  } else if (isModernWt) {
    herdrLineHeight = 1.03
    wtCellHeight = '1.2'
    herdrBoldWeight = 400
  } else if (options.themeSlug === 'powershell' || (!options.themeSlug && spec.face === 'Consolas')) {
    herdrLineHeight = 1
    wtCellHeight = '1.17'
  } else if (options.themeSlug === 'windows-3-1') {
    herdrLineHeight = 1
    wtCellHeight = HERDR_16PX_FACES.has(spec.face) ? '1.0' : '1.13'
  } else if (options.themeSlug === 'windows-95') {
    herdrLineHeight = 1
    wtCellHeight = '1.05'
  } else if (options.themeSlug === 'windows-98') {
    herdrLineHeight = 1.02
    wtCellHeight = '1.06'
  } else if (options.themeSlug === 'windows-xp') {
    herdrLineHeight = 1.05
    wtCellHeight = '1.12'
  } else if (options.themeSlug === 'windows-vista' || options.themeSlug === 'windows-7') {
    herdrLineHeight = 1.02
    wtCellHeight = '1.16'
  } else if (options.themeSlug === 'classic-mac-os') {
    herdrLineHeight = 1
    wtCellHeight = '1.05'
  } else if (options.themeSlug === 'system-7') {
    herdrLineHeight = 1.02
    wtCellHeight = '1.08'
  } else if (
    options.themeSlug === 'mac-os-x-aqua' ||
    options.themeSlug === 'mac-os-x-pro' ||
    options.themeSlug === 'ubuntu-human' ||
    options.themeSlug === 'mac-os-x-homebrew' ||
    options.themeSlug === 'kde-breeze' ||
    options.themeSlug === 'haiku'
  ) {
    herdrLineHeight = 1.05
    wtCellHeight = '1.15'
    herdrBoldWeight = 700
  } else if (options.themeSlug === 'linux-tty') {
    herdrLineHeight = 1
    wtCellHeight = '1.0'
  } else if (options.themeSlug === 'xterm') {
    herdrLineHeight = 1
    wtCellHeight = '1.05'
    herdrBoldWeight = 700
  } else if (options.themeSlug === 'cde') {
    herdrLineHeight = 1.05
    wtCellHeight = '1.1'
    herdrBoldWeight = 700
  } else if (options.themeSlug === 'gnome-tango') {
    herdrLineHeight = 1.04
    wtCellHeight = '1.14'
    herdrBoldWeight = 700
  } else if (
    options.themeSlug === 'command-prompt' ||
    options.themeSlug === 'command-silver'
  ) {
    herdrLineHeight = 1.05
    wtCellHeight = '1.05'
  } else if (
    options.themeSlug === 'ms-dos' ||
    options.themeSlug === 'qbasic' ||
    options.themeSlug === 'phosphor-amber' ||
    options.themeSlug === 'apple-ii' ||
    options.themeSlug === 'phosphor-green' ||
    options.themeSlug === 'dec-vt220' ||
    options.themeSlug === 'amiga-workbench' ||
    options.themeSlug === 'commodore-64' ||
    options.themeSlug === 'bbc-micro' ||
    options.themeSlug === 'atari-st' ||
    (!options.themeSlug && fixedSize)
  ) {
    herdrLineHeight = 1
    wtCellHeight = '1.0'
  } else if (!options.themeSlug && spec.face === 'Courier New') {
    herdrLineHeight = 1
    wtCellHeight = '1.13'
  }

  const isMonochromeNoBright =
    options.themeSlug === 'apple-ii' ||
    options.themeSlug === 'classic-mac-os' ||
    options.themeSlug === 'system-7' ||
    options.themeSlug === 'atari-st' ||
    options.themeSlug === 'bbc-micro'

  return {
    fixedSize,
    herdrFontSize,
    ...(wtFontSize !== undefined ? { wtFontSize } : {}),
    fontWeight: 400,
    herdrBoldWeight,
    wtFontWeight: 'normal',
    herdrLineHeight,
    herdrCellWidth: 1,
    wtCellHeight,
    wtCellWidth: '1.0ch',
    ...(!isModernWt && herdrBoldWeight < 600
      ? { wtIntenseTextStyle: isMonochromeNoBright ? 'none' : 'bright' }
      : {}),
  }
}

/**
 * Sets Herdr's retro font in `font` and `ui_font` so the terminal, Linear views, and Markdown prose share the same face.
 * Fixed-grid bitmap faces, and faces that break below a minimum screen size, stay out of `ui_font`: mods size their own
 * text (about 12 px on screen at zoom 0.9), which Themmey cannot move onto a safe size, so letters break (`m` reads as `n`).
 * Also syncs terminal ligatures, sizing, weights, and cell spacing. Snapshots each setting's original value or absence,
 * preserves manual edits as `userOwned`, and restores managed settings on non-OS themes or `--no-font`.
 */
// Anonymous Pro hand-tunes 10-13 ppem as embedded bitmaps; DirectWrite draws its outline at 12 ppem with `c` closed into `o`.
const HERDR_MIN_SCREEN_PX: Readonly<Record<string, number>> = { 'Anonymous Pro': 13 }

/**
 * Herdr multiplies `font_size` by its app-wide `zoom`, so a bitmap face at 16 px and zoom 0.9 lands on 14.4 screen
 * pixels, off its pixel grid: rows drop and glyphs break. Fixed-grid faces get the size that lands on the nearest
 * whole multiple of their native strike after zoom.
 */
export function herdrZoomedGridSize(
  metrics: Pick<RetroFontMetrics, 'fixedSize' | 'herdrFontSize'>,
  zoom: unknown,
  face?: string,
): number {
  const z = typeof zoom === 'number' && Number.isFinite(zoom) && zoom > 0 ? zoom : 1
  const minPx = face ? HERDR_MIN_SCREEN_PX[face] : undefined
  if (!metrics.fixedSize && minPx !== undefined && metrics.herdrFontSize * z < minPx - 1e-3) {
    return Math.round((minPx / z) * 10000) / 10000
  }
  if (!metrics.fixedSize || Math.abs(z - 1) < 1e-6) return metrics.herdrFontSize
  const multiple = Math.max(1, Math.round(z))
  return Math.round(((metrics.herdrFontSize * multiple) / z) * 10000) / 10000
}

export function updateHerdrFonts(
  text: string,
  want: string | RetroFontSpec | undefined,
  state: HerdrRetroState = {},
  options: { wtPointSize?: number; themeSlug?: string } = {},
): { text: string; state: HerdrRetroState } {
  const settings = JSON.parse(text?.trim() ? text : '{}') as Record<string, unknown>
  const spec = typeof want === 'object' && want !== null ? want : undefined
  const wantFace = typeof want === 'string' ? want : spec?.face
  const fontSync = syncSlot(Object.hasOwn(settings, 'font'), settings.font, wantFace, state.font)
  const uiWant = spec && (retroMetricsOf(spec, options).fixedSize || HERDR_MIN_SCREEN_PX[spec.face] !== undefined) ? undefined : wantFace
  const uiSync = syncSlot(Object.hasOwn(settings, 'ui_font'), settings.ui_font, uiWant, state.ui_font)
  const ligSync = syncSlot(Object.hasOwn(settings, 'font_ligatures'), settings.font_ligatures, wantFace ? false : undefined, state.font_ligatures)
  const nextState: HerdrRetroState = {}
  if (fontSync.slot) nextState.font = fontSync.slot
  if (uiSync.slot) nextState.ui_font = uiSync.slot
  if (ligSync.slot) nextState.font_ligatures = ligSync.slot

  const edits: Array<readonly [string, ReturnType<typeof syncSlot>]> = [
    ['font', fontSync],
    ['ui_font', uiSync],
    ['font_ligatures', ligSync],
  ]

  if (
    spec !== undefined ||
    state.font_size !== undefined ||
    state.font_weight !== undefined ||
    state.font_weight_bold !== undefined ||
    state.terminal_line_height !== undefined ||
    state.terminal_cell_width !== undefined
  ) {
    const keepMetricOwnership = Boolean(spec && !fontSync.slot?.userOwned)
    const metrics = keepMetricOwnership ? retroMetricsOf(spec!, options) : undefined
    const sizeSync = syncSlot(
      Object.hasOwn(settings, 'font_size'),
      settings.font_size,
      metrics ? herdrZoomedGridSize(metrics, settings.zoom, spec!.face) : undefined,
      state.font_size,
      keepMetricOwnership,
    )
    const weightSync = syncSlot(
      Object.hasOwn(settings, 'font_weight'),
      settings.font_weight,
      metrics?.fontWeight,
      state.font_weight,
      keepMetricOwnership,
    )
    const boldSync = syncSlot(
      Object.hasOwn(settings, 'font_weight_bold'),
      settings.font_weight_bold,
      metrics?.herdrBoldWeight,
      state.font_weight_bold,
      keepMetricOwnership,
    )
    const lineHeightSync = syncSlot(
      Object.hasOwn(settings, 'terminal_line_height'),
      settings.terminal_line_height,
      metrics?.herdrLineHeight,
      state.terminal_line_height,
      keepMetricOwnership,
    )
    const cellWidthSync = syncSlot(
      Object.hasOwn(settings, 'terminal_cell_width'),
      settings.terminal_cell_width,
      metrics?.herdrCellWidth,
      state.terminal_cell_width,
      keepMetricOwnership,
    )
    if (sizeSync.slot) nextState.font_size = sizeSync.slot
    if (weightSync.slot) nextState.font_weight = weightSync.slot
    if (boldSync.slot) nextState.font_weight_bold = boldSync.slot
    if (lineHeightSync.slot) nextState.terminal_line_height = lineHeightSync.slot
    if (cellWidthSync.slot) nextState.terminal_cell_width = cellWidthSync.slot
    edits.push(
      ['font_size', sizeSync],
      ['font_weight', weightSync],
      ['font_weight_bold', boldSync],
      ['terminal_line_height', lineHeightSync],
      ['terminal_cell_width', cellWidthSync],
    )
  }

  if (edits.every(([, res]) => !res.write)) return { text, state: nextState }
  const next = { ...settings }
  for (const [key, res] of edits) {
    if (!res.write) continue
    if (res.remove) delete next[key]
    else next[key] = res.value
  }
  return { text: matchStyle(text, JSON.stringify(next, null, 2) + '\n'), state: nextState }
}

type HerdrRenderTarget = { antialiasingMode: HerdrRenderMode; font?: string }

export const DEFAULT_HERDR_RENDER = '{\n  "antialiasingMode": "cleartype"\n}\n'

/** Applies an explicit render mode across all themes (OS and non-OS), or 'auto' for each theme's default (era rendering on OS themes, grayscale on regular palettes). */
export function herdrRenderTarget(
  theme: Theme,
  font: RetroFontSpec | undefined,
  shimInstalled: boolean,
  renderPref: HerdrRenderPreference = 'auto',
): HerdrRenderTarget | undefined {
  if (renderPref !== 'auto') return shimInstalled ? { antialiasingMode: renderPref } : undefined
  if (!isOsTheme(theme)) return shimInstalled ? { antialiasingMode: 'grayscale' } : undefined
  return font ? { antialiasingMode: font.antialiasingMode, font: font.face } : undefined
}

/** Syncs Herdr's `render.json` DirectWrite proxy settings (`antialiasingMode`, `font`) non-destructively. */
export function updateHerdrRender(
  text: string | undefined,
  want: HerdrRenderTarget | undefined,
  state: HerdrRetroState = {},
  fontUserOwned = false,
  forceAa = false,
): { text: string | undefined; antialiasingMode?: RetroSlot<string>; renderFont?: RetroSlot<string> } {
  let obj: Record<string, unknown> = {}
  if (text?.trim()) {
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {}
    if (!isObject(parsed)) {
      // Preserve unreadable custom settings and ownership for a later retry.
      return { text, antialiasingMode: state.antialiasingMode, renderFont: state.renderFont }
    }
    obj = { ...parsed }
  }
  const hasAa = text !== undefined && Object.hasOwn(obj, 'antialiasingMode') && typeof obj.antialiasingMode === 'string'
  const curAa = hasAa ? (obj.antialiasingMode as string) : undefined
  // A !hadKey restore writes 'cleartype' rather than deleting the key; recognize it as the restored baseline on crash-recovery retries.
  const restoredDefaultAa = Boolean(state.antialiasingMode?.restoring && !state.antialiasingMode.hadKey && curAa === 'cleartype')
  const effectiveHasAa = hasAa && !restoredDefaultAa
  const effectiveCurAa = effectiveHasAa ? curAa : undefined
  const hasFont = text !== undefined && Object.hasOwn(obj, 'font') && typeof obj.font === 'string'
  const curFont = hasFont ? (obj.font as string) : undefined

  const suppressForUserFont = fontUserOwned && Boolean(want?.font)
  const effectiveAa = suppressForUserFont ? undefined : want?.antialiasingMode
  const effectiveFont = suppressForUserFont ? undefined : want?.font
  const inferredFontSlot: RetroSlot<string> | undefined =
    state.renderFont ??
    (hasFont && state.antialiasingMode && !state.antialiasingMode.hadKey && typeof state.font?.applied === 'string'
      ? { hadKey: false, applied: state.font.applied }
      : undefined)
  const aaSlot: RetroSlot<string> | undefined =
    forceAa && state.antialiasingMode
      ? effectiveHasAa
        ? {
            hadKey: state.antialiasingMode.hadKey,
            ...(state.antialiasingMode.hadKey ? { original: state.antialiasingMode.original } : {}),
            applied: effectiveCurAa as string,
          }
        : undefined
      : state.antialiasingMode
  const aaRes = syncSlot(effectiveHasAa, effectiveCurAa, effectiveAa, aaSlot)
  const fontRes = syncSlot(hasFont, curFont, effectiveFont, inferredFontSlot)

  if (!aaRes.write && !fontRes.write) {
    return { text, antialiasingMode: aaRes.slot, renderFont: fontRes.slot }
  }

  const nextObj = { ...obj }
  if (aaRes.write) {
    if (aaRes.remove) nextObj.antialiasingMode = 'cleartype'
    else nextObj.antialiasingMode = aaRes.value
  }
  if (fontRes.write) {
    if (fontRes.remove) delete nextObj.font
    else nextObj.font = fontRes.value
  }
  const formatted = JSON.stringify(nextObj, null, 2) + '\n'
  return {
    text: text !== undefined ? matchStyle(text, formatted) : formatted,
    antialiasingMode: aaRes.slot,
    renderFont: fontRes.slot,
  }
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
  const accent = lc(readableOn(editor, c.accent, TERMINAL_CONTRAST, theme.dark))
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
    'textLink.foreground': role(editor, c.blue),
    'textLink.activeForeground': role(editor, c.cyan),
    'textPreformat.foreground': role(editor, c.interface),
    'textPreformat.background': widget,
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
    'list.hoverForeground': role(hoverBg, c.fg),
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

export type VscodeRetroOptions = {
  wantFont?: string
  retroFont?: RetroFontSpec
  metrics?: RetroFontMetrics
  windowsFont?: boolean
  slot?: VscodeRetroState | RetroSlot<string>
}

export function updateVscodeSettings(
  text: string | undefined,
  theme: Theme,
  fontOpt?: VscodeRetroOptions,
): string {
  return updateVscodeSettingsWithState(text, theme, fontOpt).text
}

export function updateVscodeSettingsWithState(
  text: string | undefined,
  theme: Theme,
  fontOpt?: VscodeRetroOptions,
): { text: string; slot?: VscodeRetroState } {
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

  const prevState = normalizeVscodeRetroState(fontOpt?.slot)
  let nextSlot: VscodeRetroState | undefined = prevState
  const removeKeys = new Set<string>()
  if (fontOpt) {
    const osActive = isOsTheme(theme)
    const fontActive = osActive && (fontOpt.windowsFont ?? Boolean(fontOpt.wantFont || fontOpt.retroFont))
    const cursorSpec = osActive ? retroCursorSpecOf(theme) : undefined
    const wantFace = fontActive ? (fontOpt?.retroFont?.face ?? fontOpt?.wantFont ?? retroFontOf(theme).face) : undefined

    const readVal = <T>(key: string): { has: boolean; val: T | undefined } => {
      const has = Object.hasOwn(settings, key)
      return { has, val: has ? (settings[key] as T) : undefined }
    }

    const curFont = readVal<string>('terminal.integrated.fontFamily')
    const fontFamilySync = syncSlot(curFont.has, curFont.val, wantFace, prevState?.fontFamily)

    const keepFontSub = Boolean(fontActive && !fontFamilySync.slot?.userOwned)
    const spec = keepFontSub
      ? (fontOpt?.retroFont ?? { face: wantFace!, antialiasingMode: retroFontOf(theme).antialiasingMode })
      : undefined
    const metrics = keepFontSub ? (fontOpt?.metrics ?? retroMetricsOf(spec!, { themeSlug: theme.slug })) : undefined

    const curWeight = readVal<string>('terminal.integrated.fontWeight')
    const fontWeightSync = syncSlot(
      curWeight.has,
      curWeight.val,
      metrics?.wtFontWeight,
      prevState?.fontWeight,
      keepFontSub,
    )

    const curBold = readVal<string>('terminal.integrated.fontWeightBold')
    const fontWeightBoldSync = syncSlot(
      curBold.has,
      curBold.val,
      metrics ? (metrics.herdrBoldWeight >= 600 ? 'bold' : 'normal') : undefined,
      prevState?.fontWeightBold,
      keepFontSub,
    )

    const curLh = readVal<number>('terminal.integrated.lineHeight')
    const lineHeightSync = syncSlot(
      curLh.has,
      curLh.val,
      metrics?.herdrLineHeight,
      prevState?.lineHeight,
      keepFontSub,
    )

    const curCursorStyle = readVal<string>('terminal.integrated.cursorStyle')
    const wantCursorStyle = cursorSpec ? (cursorSpec.shape === 'bar' ? 'line' : cursorSpec.shape) : undefined
    const cursorStyleSync = syncSlot(curCursorStyle.has, curCursorStyle.val, wantCursorStyle, prevState?.cursorStyle)

    const curCursorBlink = readVal<boolean>('terminal.integrated.cursorBlinking')
    const cursorBlinkSync = syncSlot(
      curCursorBlink.has,
      curCursorBlink.val,
      cursorSpec ? cursorSpec.blink : undefined,
      prevState?.cursorBlinking,
    )

    const outState: VscodeRetroState = {}
    if (fontFamilySync.slot) outState.fontFamily = fontFamilySync.slot
    if (fontWeightSync.slot) outState.fontWeight = fontWeightSync.slot
    if (fontWeightBoldSync.slot) outState.fontWeightBold = fontWeightBoldSync.slot
    if (lineHeightSync.slot) outState.lineHeight = lineHeightSync.slot
    if (cursorStyleSync.slot) outState.cursorStyle = cursorStyleSync.slot
    if (cursorBlinkSync.slot) outState.cursorBlinking = cursorBlinkSync.slot
    nextSlot = Object.keys(outState).length ? outState : undefined

    const applySync = (key: string, res: { write: boolean; remove?: boolean; value?: unknown }) => {
      if (!res.write) return
      if (res.remove) removeKeys.add(key)
      else updates.set(key, res.value)
    }
    applySync('terminal.integrated.fontFamily', fontFamilySync)
    applySync('terminal.integrated.fontWeight', fontWeightSync)
    applySync('terminal.integrated.fontWeightBold', fontWeightBoldSync)
    applySync('terminal.integrated.lineHeight', lineHeightSync)
    applySync('terminal.integrated.cursorStyle', cursorStyleSync)
    applySync('terminal.integrated.cursorBlinking', cursorBlinkSync)
  }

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
  let lastKeptEnd = 0
  let trailing = false
  let prevCommaAt = -1
  let pendingDropComma = -1
  let keptProps = 0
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
    const hasComma = tokens[i]!.value === ','
    const commaAt = hasComma ? tokens[i]!.start : -1
    const commaEnd = hasComma ? tokens[i]!.end : lastEnd
    if (removeKeys.has(key)) {
      const lineStart = base.lastIndexOf('\n', property.start - 1) + 1
      const onlyIndentBefore = /^[ \t]*$/.test(base.slice(lineStart, property.start))
      if (hasComma) {
        const afterComma = base.slice(commaEnd)
        const nlMatch = /^[ \t]*(?:\r?\n)/.exec(afterComma)
        const delStart = onlyIndentBefore ? lineStart : property.start
        const delEnd = onlyIndentBefore && nlMatch ? commaEnd + nlMatch[0].length : commaEnd
        edits.push({ start: delStart, end: delEnd, value: '' })
      } else {
        if (keptProps > 0 && prevCommaAt >= 0) pendingDropComma = prevCommaAt
        const delStart = onlyIndentBefore ? lineStart : property.start
        const afterVal = base.slice(lastEnd)
        const nlMatch = /^[ \t]*(?:\r?\n)/.exec(afterVal)
        const delEnd = onlyIndentBefore && nlMatch ? lastEnd + nlMatch[0].length : lastEnd
        edits.push({ start: delStart, end: delEnd, value: '' })
        trailing = keptProps > 0 ? false : trailing
      }
      if (hasComma) i++
      continue
    }
    keptProps++
    lastKeptEnd = lastEnd
    pendingDropComma = -1
    if (updates.has(key)) {
      seen.add(key)
      const leading = /^[ \t]*/.exec(linePrefix(property.start))![0]
      edits.push({ start, end: lastEnd, value: serialize(updates.get(key), leading) })
    }
    trailing = hasComma
    prevCommaAt = commaAt
    if (trailing) i++
  }

  const missing = [...updates].filter(([key]) => !seen.has(key))
  if (missing.length) {
    if (pendingDropComma < 0 && lastKeptEnd && !trailing && keptProps > 0) {
      edits.push({ start: lastKeptEnd, end: lastKeptEnd, value: ',' })
    }
    const at = close.start - closeIndent.length
    const lines = missing.map(([key, value]) => `${propertyIndent}${JSON.stringify(key)}: ${serialize(value, propertyIndent)}`)
    const separator = base[at - 1] === '\n' ? '' : eol
    edits.push({ start: at, end: at, value: separator + lines.join(',' + eol) + (trailing ? ',' : '') + eol })
  } else if (pendingDropComma >= 0) {
    edits.push({ start: pendingDropComma, end: pendingDropComma + 1, value: '' })
  }
  let out = base
  for (const { start, end, value } of edits.sort((a, b) => a.start - b.start || a.end - b.end).reverse()) {
    out = out.slice(0, start) + value + out.slice(end)
  }
  parseJsonc(out)
  return { text: out, slot: nextSlot }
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
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : ''
  const src = bom ? text.slice(1) : text
  const line = `theme = ${name}`
  let replaced = false
  const next = src.replace(/^[ \t]*theme[ \t]*=[^\r\n]*(\r?\n|$)/gm, (_old, ending: string) => {
    if (replaced) return ''
    replaced = true
    return line + ending
  })
  return bom + (replaced ? next : appendConfig(src, line))
}

export type GhosttyRetroOptions = {
  theme?: Theme
  windowsFont?: boolean
  font?: RetroFontSpec
  metrics?: RetroFontMetrics
}

function parseGhosttyValue(raw: string): string {
  const s = raw.trim()
  for (const q of ['"', "'"] as const) {
    if (!s.startsWith(q)) continue
    const matches = [...s.matchAll(new RegExp(`${q}[ \\t]+#`, 'g'))].filter(m => m.index! > 0)
    for (const m of matches) {
      const idx = m.index!
      const tail = s.slice(idx + m[0].length)
      const cleanedTail = q === "'" ? tail.replace(/\w'\w/g, '') : tail
      if ((cleanedTail.split(q).length - 1) % 2 === 0) return s.slice(1, idx)
    }
    if (s.length >= 2 && s.endsWith(q)) return s.slice(1, -1)
    if (matches.length) return s.slice(1, matches.at(-1)!.index!)
    return s.slice(1)
  }
  return s.replace(/#.*$/, '').trim()
}

export function updateGhosttyConfigWithState(
  text: string | undefined,
  want?: GhosttyRetroOptions,
  state: GhosttyRetroState = {},
): { text: string; state: GhosttyRetroState } {
  const withTheme = updateGhosttyConfig(text ?? '', GHOSTTY_THEME)
  const bom = withTheme.startsWith('\uFEFF') ? '\uFEFF' : ''
  let out = bom ? withTheme.slice(1) : withTheme
  const osActive = Boolean(want?.theme && isOsTheme(want.theme))
  const fontActive = Boolean(osActive && want?.windowsFont)
  const cursorSpec = osActive ? retroCursorSpecOf(want!.theme!) : undefined
  const fontSpec = fontActive ? (want!.font ?? retroFontOf(want!.theme!)) : undefined

  const readGhosttyKey = (src: string, key: string): { has: boolean; val?: string; all: string[] } => {
    const re = new RegExp(`^[ \\t]*${key}[ \\t]*=([^\\r\\n]*)`, 'gm')
    const all: string[] = []
    let m: RegExpExecArray | null
    while ((m = re.exec(src)) !== null) {
      all.push(parseGhosttyValue(m[1]!))
    }
    return all.length ? { has: true, val: all.at(-1), all } : { has: false, all }
  }

  const curFont = readGhosttyKey(out, 'font-family')
  const curFontVal: string | string[] | undefined =
    curFont.all.length > 1 ? curFont.all : curFont.all[0]
  const fontFamilySync = syncSlot<string | string[]>(curFont.has, curFontVal, fontSpec?.face, state.fontFamily)

  const keepFontSub = Boolean(fontActive && !fontFamilySync.slot?.userOwned)
  const metrics = keepFontSub
    ? (want!.metrics ?? retroMetricsOf(fontSpec!, { themeSlug: want!.theme!.slug }))
    : undefined
  const wantAdjust = metrics ? `${Math.round((metrics.herdrLineHeight - 1) * 100)}%` : undefined
  const curAdjust = readGhosttyKey(out, 'adjust-cell-height')
  const adjustSync = syncSlot(curAdjust.has, curAdjust.val, wantAdjust, state.adjustCellHeight, keepFontSub)

  const curCursor = readGhosttyKey(out, 'cursor-style')
  const cursorSync = syncSlot(curCursor.has, curCursor.val, cursorSpec?.shape, state.cursorStyle)

  const curBlinkRaw = readGhosttyKey(out, 'cursor-style-blink')
  const curBlinkVal: boolean | string | undefined =
    curBlinkRaw.val === 'true' ? true : curBlinkRaw.val === 'false' ? false : curBlinkRaw.val
  const blinkSync = syncSlot<boolean | string>(
    curBlinkRaw.has,
    curBlinkVal,
    cursorSpec ? cursorSpec.blink : undefined,
    state.cursorStyleBlink as RetroSlot<boolean | string> | undefined,
  )

  const nextState: GhosttyRetroState = {}
  if (fontFamilySync.slot) nextState.fontFamily = fontFamilySync.slot
  if (adjustSync.slot) nextState.adjustCellHeight = adjustSync.slot
  if (cursorSync.slot) nextState.cursorStyle = cursorSync.slot
  if (blinkSync.slot) nextState.cursorStyleBlink = blinkSync.slot as RetroSlot<boolean>

  const quoteGhosttyValue = (val: string) => `"${val}"`
  const edits: Array<readonly [string, { write: boolean; remove?: boolean; value?: unknown }, (v: unknown) => string[]]> = [
    ['font-family', fontFamilySync, v => Array.isArray(v) ? v.map(f => quoteGhosttyValue(String(f))) : [quoteGhosttyValue(String(v))]],
    ['adjust-cell-height', adjustSync, v => [String(v)]],
    ['cursor-style', cursorSync, v => [String(v)]],
    ['cursor-style-blink', blinkSync, v => [String(v)]],
  ]

  if (edits.every(([, res]) => !res.write)) return { text: bom + out, state: nextState }

  const eol = out.includes('\r\n') ? '\r\n' : '\n'
  const hadTrailingEol = /\r?\n$/.test(out)
  let lines = (hadTrailingEol ? out.replace(/\r?\n$/, '') : out).split(/\r?\n/)

  for (const [key, res, serialize] of edits) {
    if (!res.write) continue
    const keyRe = new RegExp(`^[ \\t]*${key}[ \\t]*=`)
    if (res.remove) {
      lines = lines.filter(line => !keyRe.test(line))
      continue
    }
    const newLines = serialize(res.value).map(v => `${key} = ${v}`)
    let replaced = false
    lines = lines.flatMap(line => {
      if (!keyRe.test(line)) return [line]
      if (replaced) return []
      replaced = true
      return newLines
    })
    if (!replaced) lines.push(...newLines)
  }

  out = lines.length ? lines.join(eol) + (hadTrailingEol ? eol : '') : ''
  return { text: bom + out, state: nextState }
}

export function toKittyTheme(theme: Theme, retro?: { font?: RetroFontSpec; metrics?: RetroFontMetrics }): string {
  const t = terminalPalette(theme)
  const lines = [
    `# Themmey ${theme.label}, written by themmey.`,
    `background ${t.bg}`, `foreground ${t.fg}`,
    `cursor ${t.cursor}`, `cursor_text_color ${t.cursorText}`,
    `selection_background ${t.selection}`, `selection_foreground ${t.selectedText}`,
    ...t.ansi.map((hex, i) => `color${i} ${hex}`),
  ]
  if (retro && isOsTheme(theme)) {
    const cursorSpec = retroCursorSpecOf(theme)
    const kittyShape = cursorSpec.shape === 'bar' ? 'beam' : cursorSpec.shape
    lines.push(`cursor_shape ${kittyShape}`, `cursor_blink_interval ${cursorSpec.blink ? '0.5' : '0'}`)
    if (retro.font) {
      const metrics = retro.metrics ?? retroMetricsOf(retro.font, { themeSlug: theme.slug })
      lines.push(
        `font_family ${retro.font.face}`,
        `bold_font ${metrics.herdrBoldWeight >= 600 ? 'auto' : retro.font.face}`,
        `disable_ligatures always`,
      )
      if (metrics.herdrLineHeight !== 1) {
        lines.push(`modify_font cell_height ${Math.round(metrics.herdrLineHeight * 100)}%`)
      }
    }
  }
  lines.push('')
  return lines.join('\n')
}

export function updateKittyConfig(text = '', file = KITTY_THEME_FILE): string {
  const directive = `include ${file}`
  const isManaged = (line: string) => /^[ \t]*include[ \t]+/.test(line) &&
    line.trim().replace(/^include[ \t]+/, '') === file
  const affectsColors = /^[ \t]*(?:(?:glob|env)?include|color\d+|background|foreground|cursor|[\w]+_(?:background|foreground|color)|font_family|bold_font|italic_font|bold_italic_font|disable_ligatures|modify_font|cursor_shape|cursor_blink_interval|cursor_stop_blinking_after)[ \t]+/
  const last = text.split(/\r?\n/).filter(line => affectsColors.test(line)).at(-1)
  if (last !== undefined && isManaged(last)) return text
  const kept = text.replace(/^[^\r\n]*(?:\r?\n|$)/gm, line => isManaged(line) ? '' : line)
  return appendConfig(kept, directive)
}

export function toAlacrittyTheme(theme: Theme, retro?: { font?: RetroFontSpec; metrics?: RetroFontMetrics }): string {
  const t = terminalPalette(theme)
  const table = (name: string, colors: readonly string[]) => [
    `[colors.${name}]`,
    ...ANSI_NAMES.map((key, i) => `${key} = "${colors[i]}"`),
    '',
  ]
  const lines = [
    '[colors.primary]', `background = "${t.bg}"`, `foreground = "${t.fg}"`, '',
    '[colors.cursor]', `cursor = "${t.cursor}"`, `text = "${t.cursorText}"`, '',
    '[colors.selection]', `background = "${t.selection}"`, `text = "${t.selectedText}"`, '',
    ...table('normal', t.ansi.slice(0, 8)),
    ...table('bright', t.ansi.slice(8)),
  ]
  if (retro && isOsTheme(theme)) {
    const cursorSpec = retroCursorSpecOf(theme)
    const shape = cursorSpec.shape === 'bar' ? 'Beam' : cursorSpec.shape === 'block' ? 'Block' : 'Underline'
    const blinking = cursorSpec.blink ? 'On' : 'Off'
    lines.push('[cursor.style]', `shape = "${shape}"`, `blinking = "${blinking}"`, '')
    if (retro.font) {
      const metrics = retro.metrics ?? retroMetricsOf(retro.font, { themeSlug: theme.slug })
      lines.push('[font.normal]', `family = ${JSON.stringify(retro.font.face)}`, '')
      if (metrics.herdrBoldWeight < 600) {
        lines.push('[font.bold]', `family = ${JSON.stringify(retro.font.face)}`, 'style = "Regular"', '')
      }
      const offsetY = metrics.herdrLineHeight > 1 ? Math.round((metrics.herdrLineHeight - 1) * 16) : 0
      lines.push('[font.offset]', `y = ${offsetY}`, '')
    }
  }
  return lines.join('\n')
}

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

const ITERM_POSTSCRIPT_NAMES: Record<string, string> = {
  'Cascadia Mono': 'CascadiaMono-Regular',
  'Cascadia Mono PL': 'CascadiaMonoPL-Roman',
  'Courier New': 'CourierNewPSMT',
  'Lucida Console': 'LucidaConsole',
  'Lucida Sans Typewriter': 'LucidaSans-Typewriter',
  'DejaVu Sans Mono': 'DejaVuSansMono',
  'Liberation Mono': 'LiberationMono',
  'Ubuntu Mono': 'UbuntuMono-Regular',
  'Ubuntu Sans Mono': 'UbuntuSansMono-Regular',
  'Fixedsys Excelsior 3.01': 'FixedsysExcelsiorIIIb',
  'Fixedsys Excelsior': 'FixedsysExcelsiorIIIb',
  'PxPlus IBM VGA8': 'PxPlus_IBM_VGA8',
  'PxPlus IBM VGA 9x16': 'PxPlus_IBM_VGA_9x16',
  'PxPlus IBM VGA9': 'PxPlus_IBM_VGA_9x16',
  'PxPlus IBM MDA': 'PxPlus_IBM_MDA',
  'Print Char 21': 'PrintChar21',
  'ProFontWindows': 'ProFontWindows',
  'ProFont': 'ProFontWindows',
  'Anonymous Pro': 'AnonymousPro-Regular',
  'Inconsolata': 'Inconsolata-Regular',
  'Meslo LG S': 'MesloLGS-Regular',
  'Fixed 6x13': 'Fixed6x13-Regular',
  'Fixed6x13': 'Fixed6x13-Regular',
  'Terminus (TTF)': 'TerminusTTF',
  'Terminus': 'TerminusTTF',
  'Terminus TTF': 'TerminusTTF',
  'GohuFont': 'GohuFont-14',
  'GohuFont 14': 'GohuFont-14',
  '3270 Nerd Font Mono': '3270NFM',
  'BigBlueTerm437 Nerd Font Mono': 'BigBlueTerm437NFM',
  'BigBlueTermPlus Nerd Font Mono': 'BigBlueTermPlusNFM',
  'Glass TTY VT220': 'Glass_TTY_VT220',
  'Pet Me 64': 'PetMe64',
  'Atari ST 8x16': 'AtariST8x16',
  'IBM 3270': '3270-Regular',
  'VT323': 'VT323-Regular',
}

function itermFontName(face: string): string {
  return ITERM_POSTSCRIPT_NAMES[face] ?? face.replace(/\s+/g, '')
}

export function toItermDynamicProfile(theme: Theme, retro?: { font?: RetroFontSpec; metrics?: RetroFontMetrics }): string {
  const t = terminalPalette(theme)
  const color = (hex: string) => {
    const [red, green, blue] = parse(hex).map(byte => Number((byte / 255).toFixed(6)))
    return { 'Color Space': 'sRGB', 'Red Component': red, 'Green Component': green, 'Blue Component': blue }
  }
  const ansi = Object.fromEntries(t.ansi.map((hex, i) => [`Ansi ${i} Color`, color(hex)]))
  const profile: Record<string, unknown> = {
    Name: 'Themmey', Guid: 'themmey-dynamic-profile',
    'Background Color': color(t.bg), 'Foreground Color': color(t.fg),
    'Cursor Color': color(t.cursor), 'Cursor Text Color': color(t.cursorText),
    'Selection Color': color(t.selection), 'Selected Text Color': color(t.selectedText),
    ...ansi,
  }
  if (retro && isOsTheme(theme)) {
    const cursorSpec = retroCursorSpecOf(theme)
    profile['Cursor Type'] = cursorSpec.shape === 'underline' ? 0 : cursorSpec.shape === 'bar' ? 1 : 2
    profile['Blinking Cursor'] = cursorSpec.blink
    if (retro.font) {
      const metrics = retro.metrics ?? retroMetricsOf(retro.font, { themeSlug: theme.slug })
      profile['Normal Font'] = `${itermFontName(retro.font.face)} ${Math.round((metrics.herdrFontSize * 72) / 96)}`
      profile['Use Bold Font'] = metrics.herdrBoldWeight >= 600
      profile['Vertical Spacing'] = metrics.herdrLineHeight
    }
  }
  return JSON.stringify({ Profiles: [profile] }, null, 2) + '\n'
}

export function toAccent(theme: Theme): Accent {
  const c = theme.colors
  const ink = (hex: string, lightMin = ROLE_CONTRAST, darkMin = DARK_ROLE_CONTRAST) =>
    inkFor(theme, hex, lightMin, darkMin, c.bg, theme.dark ? darkMin : lightMin)
  return {
    name: theme.label,
    dark: theme.dark,
    accent: ink(c.accent),
    accent2: ink(c.interface),
    muted: ink(c.muted),
    text: ink(c.fg, TEXT_CONTRAST, DARK_TEXT_CONTRAST),
    subtle: ink(c.subtle, LIGHT_SUBTLE_CONTRAST, DARK_SUBTLE_CONTRAST),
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

const wtProfileKey = (p: Record<string, unknown>) =>
  ((typeof p.guid === 'string' && p.guid) || (typeof p.name === 'string' && p.name) || 'default').toLowerCase()

const WT_MANAGED_FONT_KEYS = new Set(['face', 'size', 'weight', 'cellHeight', 'cellWidth'])

function inferHadFontObject(fontObj: Record<string, unknown> | undefined, pState: WtProfileRetroState | undefined): boolean {
  if (pState?.hadFontObject !== undefined) return pState.hadFontObject
  if (pState) {
    const fontSlots = [pState.fontFace, pState.fontSize, pState.fontWeight, pState.cellHeight, pState.cellWidth]
    if (fontSlots.some(Boolean)) {
      if (fontSlots.some(s => s?.hadKey)) return true
      return Boolean(fontObj && Object.keys(fontObj).some(k => !WT_MANAGED_FONT_KEYS.has(k)))
    }
  }
  return Boolean(fontObj)
}

/** True iff `profileId` explicitly matches a profile's `guid` or `name` in the given WT settings.json text. */
export function wtMatchesProfileId(text: string, profileId?: string | null): boolean {
  if (!profileId) return false
  try {
    const settings = JSON.parse(text) as { profiles?: { list?: Array<Record<string, unknown>> } }
    const list = settings.profiles?.list ?? []
    const needle = profileId.toLowerCase()
    return list.some(
      p =>
        (typeof p.guid === 'string' && p.guid.toLowerCase() === needle) ||
        (typeof p.name === 'string' && p.name.toLowerCase() === needle),
    )
  } catch {
    return false
  }
}

/** Extracts the active Windows Terminal profile's configured point `font.size`, recovering pre-Themmey original and legacy flat sizes and falling back to `profiles.defaults`. */
export function extractWtActiveFontSize(text: string, current?: string | null, prevState?: WtRetroState): number | undefined {
  try {
    const settings = JSON.parse(text) as {
      defaultProfile?: unknown
      profiles?: { defaults?: Record<string, unknown>; list?: Array<Record<string, unknown>> }
    }
    const list = settings.profiles?.list ?? []
    const same = (a: unknown, b: unknown) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase()
    const profile = [current, settings.defaultProfile, WT_PROFILE_GUID]
      .map(want => list.find(p => same(p.guid, want) || same(p.name, want)))
      .find(p => p !== undefined)
    if (profile) {
      const font = isObject(profile.font) ? profile.font : undefined
      const size = font?.size
      const pState = prevState?.profiles?.[wtProfileKey(profile)]
      const hadFontObj = inferHadFontObject(font, pState)
      const matchesThemmeySize = Boolean(
        pState?.fontSize &&
          !pState.fontSize.userOwned &&
          (sameSlotValue(size, pState.fontSize.applied) ||
            (pState.fontSize.previousApplied !== undefined && sameSlotValue(size, pState.fontSize.previousApplied))),
      )
      if (matchesThemmeySize) {
        if (pState!.fontSize!.hadKey && typeof pState!.fontSize!.original === 'number' && Number.isFinite(pState!.fontSize!.original)) {
          return pState!.fontSize!.original
        }
        if (!hadFontObj && typeof profile.fontSize === 'number' && Number.isFinite(profile.fontSize)) {
          return profile.fontSize
        }
      } else if (typeof size === 'number' && Number.isFinite(size)) {
        return size
      } else if (!hadFontObj && typeof profile.fontSize === 'number' && Number.isFinite(profile.fontSize)) {
        return profile.fontSize
      }
    }
    const defaults = settings.profiles?.defaults
    const defFont = isObject(defaults?.font) ? defaults!.font : undefined
    if (typeof defFont?.size === 'number' && Number.isFinite(defFont.size)) return defFont.size
    if (!defFont && typeof defaults?.fontSize === 'number' && Number.isFinite(defaults.fontSize)) return defaults.fontSize
  } catch {
    return undefined
  }
  return undefined
}

export type WtRetroOptions = { theme?: Theme; windowsFont?: boolean; font?: RetroFontSpec; state?: WtRetroState }

export function updateWtSettings(text: string, scheme: WtScheme, current?: string | null, retro?: WtRetroOptions): string {
  return updateWtSettingsWithState(text, scheme, current, retro).text
}

export function updateWtSettingsWithState(
  text: string,
  scheme: WtScheme,
  current?: string | null,
  retro?: WtRetroOptions,
): { text: string; state: WtRetroState } {
  const settings = JSON.parse(text) as {
    defaultProfile?: unknown
    theme?: unknown
    themes?: Array<{ name?: string; [key: string]: unknown }>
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

  const nextState: WtRetroState = {}
  if (retro) {
    const { theme, windowsFont = false, font, state = {} } = retro
    const winTheme = theme?.windows ? toWtWindowTheme(theme) : undefined
    if (winTheme) {
      const keptThemes = (settings.themes ?? []).filter(t => t.name !== winTheme.name)
      settings.themes = [...keptThemes, winTheme]
    } else if (Array.isArray(settings.themes)) {
      const ownNames = new Set(THEMES.filter(t => t.windows).map(t => `Themmey ${t.label}`))
      if (typeof state.theme?.applied === 'string') ownNames.add(state.theme.applied)
      const keptThemes = settings.themes.filter(t => typeof t.name !== 'string' || !ownNames.has(t.name))
      if (keptThemes.length) settings.themes = keptThemes
      else delete settings.themes
    }

    const themeSync = syncSlot(Object.hasOwn(settings, 'theme'), settings.theme, winTheme?.name, state.theme)
    if (themeSync.slot) nextState.theme = themeSync.slot
    if (themeSync.write) {
      if (themeSync.remove) delete settings.theme
      else settings.theme = themeSync.value
    }

    const syncProfile = (target: Record<string, unknown>, pState: WtProfileRetroState, active: boolean): WtProfileRetroState => {
      const out: WtProfileRetroState = {}
      const cursorSync = syncSlot<unknown>(
        Object.hasOwn(target, 'cursorShape'),
        target.cursorShape,
        active && theme && isOsTheme(theme) ? retroCursorOf(theme) : undefined,
        pState.cursorShape,
      )
      if (cursorSync.slot) out.cursorShape = cursorSync.slot
      if (cursorSync.write) {
        if (cursorSync.remove) delete target.cursorShape
        else target.cursorShape = cursorSync.value
      }

      const wantFont = active && theme && isOsTheme(theme) && windowsFont ? (font ?? retroFontOf(theme)) : undefined
      const fontObj = isObject(target.font) ? target.font : undefined
      const hadFontObj = inferHadFontObject(fontObj, pState)
      const nextFont: Record<string, unknown> = fontObj ? { ...fontObj } : {}
      let fontChanged = false
      const hasFontKey = (key: string) => Boolean(fontObj && Object.hasOwn(fontObj, key))
      const applyFontKey = <T>(key: string, res: { write: boolean; remove?: boolean; value?: T }) => {
        if (!res.write) return
        fontChanged = true
        if (res.remove) delete nextFont[key]
        else nextFont[key] = res.value
      }

      const faceSync = syncSlot<unknown>(
        hasFontKey('face'),
        fontObj?.face,
        wantFont ? (wantFont.wtFace ?? wantFont.face) : undefined,
        pState.fontFace,
      )
      if (faceSync.slot) out.fontFace = faceSync.slot
      applyFontKey('face', faceSync)

      // When the person manually overrides font.face (userOwned), release all font metrics and antialiasingMode so Consolas/user faces keep their own spacing and ClearType; otherwise keep ownership across temporary theme releases (e.g. QBasic font.size -> Command Prompt).
      const keepFontSubOwnership = Boolean(wantFont && !faceSync.slot?.userOwned)
      const activeMetrics = keepFontSubOwnership ? retroMetricsOf(wantFont!, { themeSlug: theme?.slug }) : undefined
      const legacyFlatSize =
        activeMetrics &&
        activeMetrics.wtFontSize === undefined &&
        !hadFontObj &&
        typeof target.fontSize === 'number' &&
        Number.isFinite(target.fontSize)
          ? target.fontSize
          : undefined

      const sizeSync = syncSlot<unknown>(
        hasFontKey('size'),
        fontObj?.size,
        activeMetrics ? (activeMetrics.wtFontSize ?? legacyFlatSize) : undefined,
        pState.fontSize,
        keepFontSubOwnership,
      )
      if (sizeSync.slot) out.fontSize = sizeSync.slot
      applyFontKey('size', sizeSync)

      const weightSync = syncSlot<unknown>(
        hasFontKey('weight'),
        fontObj?.weight,
        activeMetrics?.wtFontWeight,
        pState.fontWeight,
        keepFontSubOwnership,
      )
      if (weightSync.slot) out.fontWeight = weightSync.slot
      applyFontKey('weight', weightSync)

      const cellHeightSync = syncSlot<unknown>(
        hasFontKey('cellHeight'),
        fontObj?.cellHeight,
        activeMetrics?.wtCellHeight,
        pState.cellHeight,
        keepFontSubOwnership,
      )
      if (cellHeightSync.slot) out.cellHeight = cellHeightSync.slot
      applyFontKey('cellHeight', cellHeightSync)

      const cellWidthSync = syncSlot<unknown>(
        hasFontKey('cellWidth'),
        fontObj?.cellWidth,
        activeMetrics?.wtCellWidth,
        pState.cellWidth,
        keepFontSubOwnership,
      )
      if (cellWidthSync.slot) out.cellWidth = cellWidthSync.slot
      applyFontKey('cellWidth', cellWidthSync)

      if (out.fontFace || out.fontSize || out.fontWeight || out.cellHeight || out.cellWidth) {
        out.hadFontObject = hadFontObj
      }

      if (fontChanged) {
        if (Object.keys(nextFont).length === 0) {
          if (hadFontObj) target.font = {}
          else delete target.font
        } else {
          target.font = nextFont
        }
      }

      const intenseSync = syncSlot<unknown>(
        Object.hasOwn(target, 'intenseTextStyle'),
        target.intenseTextStyle,
        activeMetrics?.wtIntenseTextStyle,
        pState.intenseTextStyle,
        keepFontSubOwnership,
      )
      if (intenseSync.slot) out.intenseTextStyle = intenseSync.slot
      if (intenseSync.write) {
        if (intenseSync.remove) delete target.intenseTextStyle
        else target.intenseTextStyle = intenseSync.value
      }

      const wantAa = faceSync.slot?.userOwned ? undefined : wantFont?.antialiasingMode
      const aaSync = syncSlot<unknown>(
        Object.hasOwn(target, 'antialiasingMode'),
        target.antialiasingMode,
        wantAa,
        pState.antialiasingMode,
      )
      if (aaSync.slot) out.antialiasingMode = aaSync.slot
      if (aaSync.write) {
        if (aaSync.remove) delete target.antialiasingMode
        else target.antialiasingMode = aaSync.value
      }
      return out
    }

    const activeKey = wtProfileKey(profile)
    const prevProfiles = state.profiles ?? {}
    const nextProfiles: Record<string, WtProfileRetroState> = {}
    for (const [pKey, pState] of Object.entries(prevProfiles)) {
      if (pKey === activeKey) continue
      const other = list.find(p => wtProfileKey(p) === pKey)
      if (!other) continue
      const res = syncProfile(other, pState, false)
      if (Object.keys(res).length) nextProfiles[pKey] = res
    }
    const activeRes = syncProfile(profile, prevProfiles[activeKey] ?? {}, true)
    if (Object.keys(activeRes).length) nextProfiles[activeKey] = activeRes
    if (Object.keys(nextProfiles).length) nextState.profiles = nextProfiles
  }
  return { text: matchStyle(text, JSON.stringify(settings, null, 4)), state: nextState }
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
 * Themmey's own status line command: the script in `.claude/themmey`. The same file name in another folder, or a
 * longer file name in that folder (`agy-statusline.mjs.backup`), is the person's.
 */
const isThemmeyAgyCommand = (command: string): boolean => {
  const trimmed = command.trim()
  if (!trimmed || /[\r\n]/.test(trimmed)) return false
  const match = /^("[^"]+"|'[^']+'|[^\s"']+)[ \t]+("[^"]+"|'[^']+'|[^\s"']+)(.*)$/.exec(trimmed)
  if (!match) return false
  const [rawExe, rawScript, tail] = [match[1]!, match[2]!, match[3] ?? '']
  if (tail && !/^[ \t]/.test(tail)) return false
  const hasShellMeta = (tok: string) =>
    tok.startsWith('"')
      ? /`|\$\(/.test(tok)
      : tok.startsWith("'")
        ? false
        : /[&|;<>`]|\$\(/.test(tok)
  if (hasShellMeta(rawExe) || hasShellMeta(rawScript)) return false
  const tailOutside = tail.replace(/"[^"]*"|'[^']*'/g, m => (m.startsWith('"') && /`|\$\(/.test(m) ? ';' : ''))
  if (/["'&|;<>`]|\$\(/.test(tailOutside)) return false
  const unquote = (tok: string) =>
    (tok.startsWith('"') && tok.endsWith('"')) || (tok.startsWith("'") && tok.endsWith("'")) ? tok.slice(1, -1) : tok
  const exe = unquote(rawExe)
  const script = unquote(rawScript)
  if (exe.includes('=')) return false
  if (!/^(?:.*[\\/])?node(?:\.exe)?$/i.test(exe)) return false
  return /[\\/]\.claude[\\/]themmey[\\/]agy-statusline\.mjs$/.test(script)
}

/**
 * Points agy's settings.json at Themmey's status line. A statusLine that is not Themmey's is the person's own
 * and stays, and one the person turned off stays off. Returns undefined when nothing changes, the text is not
 * JSON, or the file is not an object.
 */
export function updateAgySettings(text: string, command: string): string | undefined {
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : ''
  const raw = bom ? text.slice(1) : text
  let settings: Record<string, unknown>
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
    settings = parsed as Record<string, unknown>
  } catch {
    return undefined
  }
  const line = settings.statusLine as { command?: unknown; enabled?: unknown } | undefined
  if (line !== undefined) {
    if (typeof line !== 'object' || line === null || typeof line.command !== 'string' || !isThemmeyAgyCommand(line.command)) return undefined
    if (line.command === command) return undefined
  }
  settings.statusLine = { type: 'command', command, enabled: line?.enabled !== false }
  return bom + matchStyle(raw, JSON.stringify(settings, null, 2))
}

export const AGY_THEME_NAME = LIVE_SLUG

export type AgyTheme = {
  name: string
  base: 'dark' | 'light'
  light: boolean
  paintScreen: boolean
  colors: Record<string, string>
  code: Record<string, string>
}

const AGY_MANAGED_SCHEMES = new Set([
  'terminal',
  'light',
  'dark',
  'solarized light',
  'solarized dark',
  'tokyo night',
  AGY_THEME_NAME,
])

const AGY_MIN_STEP = 3
const AGY_SUBTLE_CONTRAST = 3.0

/**
 * Fits a subtle tinted surface (hover/search/diff) for Antigravity CLI by blending `bg` toward
 * `tint` inside a bounded luminance contrast band `[min, max]`, keeping chromatic hues intact
 * when `requireTint` is true and visually clear of `bg` and any `avoid` surfaces.
 */
function fitAgySurface(
  bg: string,
  tint: string | undefined,
  dark: boolean,
  target: number,
  min: number,
  max: number,
  opts: { avoid?: readonly string[]; requireTint?: boolean; minChroma?: number } = {},
): string {
  const { avoid = [], requireTint = false, minChroma = 0.04 } = opts
  const bgLum = luminance(bg)
  const tintChroma = tint ? chroma(tint) : 0
  const wantTint = requireTint && tintChroma >= 0.06
  let best: string | undefined
  let bestScore = Infinity

  const tryCand = (cand: string, isNeutralFallback = false) => {
    const lum = luminance(cand)
    const ratio = (Math.max(bgLum, lum) + 0.05) / (Math.min(bgLum, lum) + 0.05)
    const step = difference(bg, cand)
    const avoidOk = avoid.every(a => difference(a, cand) >= AGY_MIN_STEP)
    const inBand = ratio >= min && ratio <= max && step >= AGY_MIN_STEP
    const wrongDir = dark ? bgLum < 0.2 && lum <= bgLum : bgLum > 0.5 && lum >= bgLum
    const lowChroma = wantTint && chroma(cand) < Math.min(minChroma, tintChroma * 0.5)
    const score =
      Math.abs(ratio - target) +
      (inBand
        ? 0
        : 10 +
          Math.max(0, min - ratio) * 25 +
          Math.max(0, ratio - max) * 25 +
          (step < AGY_MIN_STEP ? 6 : 0)) +
      (avoidOk ? 0 : 4) +
      (wrongDir ? 2 : 0) +
      (lowChroma ? 8 : 0) +
      (isNeutralFallback ? 5 : 0)
    if (score < bestScore) {
      bestScore = score
      best = cand
    }
  }

  if (tint) {
    for (let p = 6; p <= 82; p += 2) tryCand(mix(bg, tint, p / 100))
    for (const lift of [0.05, 0.09, 0.14, 0.20]) {
      const lifted = lightness(bg, (dark ? 1 : -1) * lift)
      for (const t of [0.30, 0.45, 0.60, 0.75]) {
        tryCand(mix(lifted, tint, t))
      }
    }
  }
  if (!wantTint) {
    for (let p = 4; p <= 35; p += 2) {
      tryCand(mix(bg, dark ? '#ffffff' : '#000000', p / 100), true)
    }
    for (let d = 3; d <= 20; d += 2) {
      tryCand(lightness(bg, (dark ? 1 : -1) * (d / 100)), true)
    }
  }
  return best ?? lightness(bg, dark ? 0.08 : -0.08)
}

function onAgySurfaces(surfaces: readonly string[], color: string, min: number, dark: boolean): string {
  const lums = surfaces.map(luminance)
  const lo = Math.min(...lums)
  const hi = Math.max(...lums)
  const cr = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
  const worst = (hex: string) => {
    const l = luminance(hex)
    return Math.min(cr(l, lo), cr(l, hi))
  }
  if (worst(color) >= min) return color
  const step = dark ? 0.01 : -0.01
  for (let i = 1; i <= 100; i++) {
    const cand = lightness(color, step * i)
    if (worst(cand) >= min) return cand
  }
  return Math.min(cr(0, lo), cr(0, hi)) >= Math.min(cr(1, lo), cr(1, hi)) ? '#000000' : '#ffffff'
}

const agyThemeCache = new WeakMap<Theme, AgyTheme>()
const agyLegacyThemeCache = new WeakMap<Theme, AgyTheme>()

/**
 * Antigravity CLI (v1.6.0+) native JSON theme derived from a Themmey palette.
 * Keeps `paintScreen: false` so Herdr / Windows Terminal own the terminal canvas while agy
 * live-reloads all 23 UI color roles and 13 syntax tokens from `~/.gemini/antigravity-cli/themes/themmey.json`
 * with multi-surface WCAG AA contrast across plain, hover, search, and diff backgrounds.
 */
export function toAgyTheme(theme: Theme, name = AGY_THEME_NAME): AgyTheme {
  let built = agyThemeCache.get(theme)
  if (!built) {
    const c = theme.colors
    const bg = c.bg
    const dark = theme.dark
    const onBg = (color: string, min = ROLE_CONTRAST) => readableOn(bg, color, min, dark)

    // hoverBg: calm neutral surface (prefer theme hover/widget when subtle, else gentle blend toward fg).
    const rawHover = c.hover ?? c.widget
    const hoverRatio = rawHover ? contrast(bg, rawHover) : 0
    const hoverBg =
      rawHover && hoverRatio >= 1.04 && hoverRatio <= (dark ? 1.32 : 1.22) && difference(bg, rawHover) >= AGY_MIN_STEP
        ? rawHover
        : fitAgySurface(bg, c.fg, dark, dark ? 1.15 : 1.09, 1.06, dark ? 1.28 : 1.18)

    // searchBg: preserve authentic selection hex when inside a calm highlight band and distinct from hoverBg (e.g. everforest-light #eaedc8).
    const selRatio = contrast(bg, c.selection)
    const searchBg =
      selRatio >= 1.06 &&
      selRatio <= (dark ? 1.48 : 1.30) &&
      difference(bg, c.selection) >= AGY_MIN_STEP &&
      difference(hoverBg, c.selection) >= AGY_MIN_STEP
        ? c.selection
        : fitAgySurface(bg, c.selection ?? c.accent, dark, dark ? 1.24 : 1.15, 1.08, dark ? 1.40 : 1.26, {
            avoid: [hoverBg],
            requireTint: true,
          })

    // searchActiveBg: warm highlight clearly distinct from searchBg.
    const searchActiveBg = fitAgySurface(bg, c.yellow, dark, dark ? 1.36 : 1.23, 1.14, dark ? 1.52 : 1.34, {
      avoid: [searchBg],
      requireTint: true,
    })

    // Diff surfaces: green-tinted added and red-tinted removed, word highlight noticeably stronger than line tint.
    const addBg = fitAgySurface(bg, c.green, dark, dark ? 1.15 : 1.09, 1.06, dark ? 1.26 : 1.18, { requireTint: true })
    const addWordBg = fitAgySurface(bg, c.green, dark, dark ? 1.33 : 1.21, 1.15, dark ? 1.48 : 1.34, {
      avoid: [addBg],
      requireTint: true,
    })
    const removeBg = fitAgySurface(bg, c.error, dark, dark ? 1.15 : 1.09, 1.06, dark ? 1.26 : 1.18, { requireTint: true })
    const removeWordBg = fitAgySurface(bg, c.error, dark, dark ? 1.33 : 1.21, 1.15, dark ? 1.48 : 1.34, {
      avoid: [removeBg],
      requireTint: true,
    })

    const uiSurfaces = [bg, hoverBg, searchBg, searchActiveBg]
    const codeSurfaces = [bg, addBg, addWordBg, removeBg, removeWordBg, searchBg, searchActiveBg]
    const allSurfaces = [...uiSurfaces, addBg, addWordBg, removeBg, removeWordBg]

    const fg = onAgySurfaces(allSurfaces, c.fg, ROLE_CONTRAST, dark)
    const addFg = onAgySurfaces([bg, addBg, addWordBg, hoverBg, searchBg, searchActiveBg], c.green, ROLE_CONTRAST, dark)
    const removeFg = onAgySurfaces([bg, removeBg, removeWordBg, hoverBg, searchBg, searchActiveBg], c.error, ROLE_CONTRAST, dark)
    const accent = onAgySurfaces(uiSurfaces, c.accent, ROLE_CONTRAST, dark)
    const border = onBg(c.border ?? c.subtle, dark ? DARK_BORDER_CONTRAST : 2.5)
    const mutedFg = onAgySurfaces(uiSurfaces, c.muted, ROLE_CONTRAST, dark)
    const dimFg = onAgySurfaces([bg, hoverBg, addBg, removeBg], c.subtle, dark ? AGY_SUBTLE_CONTRAST : Math.max(LIGHT_SUBTLE_CONTRAST, AGY_SUBTLE_CONTRAST), dark)
    const linkFg = onAgySurfaces(uiSurfaces, c.blue, ROLE_CONTRAST, dark)
    const warningFg = onAgySurfaces(uiSurfaces, c.yellow, ROLE_CONTRAST, dark)
    const toolFg = onAgySurfaces(uiSurfaces, c.cyan, ROLE_CONTRAST, dark)
    const taskFg = onAgySurfaces(uiSurfaces, c.purple, ROLE_CONTRAST, dark)
    const userFg = onAgySurfaces(uiSurfaces, c.interface, ROLE_CONTRAST, dark)

    built = {
      name: AGY_THEME_NAME,
      base: dark ? 'dark' : 'light',
      light: !dark,
      paintScreen: false,
      colors: {
        bg,
        fg,
        accent,
        border,
        userFg,
        agentFg: addFg,
        addFg,
        addBg,
        addWordBg,
        removeFg,
        removeBg,
        removeWordBg,
        lineNumFg: dimFg,
        toolFg,
        taskFg,
        errorFg: removeFg,
        warningFg,
        linkFg,
        mutedFg,
        dimFg,
        hoverBg,
        searchBg,
        searchActiveBg,
      },
      code: {
        keyword: onAgySurfaces(codeSurfaces, c.accent, ROLE_CONTRAST, dark),
        string: onAgySurfaces(codeSurfaces, c.green, ROLE_CONTRAST, dark),
        comment: onAgySurfaces(codeSurfaces, c.muted, ROLE_CONTRAST, dark),
        number: onAgySurfaces(codeSurfaces, c.constant, ROLE_CONTRAST, dark),
        type: onAgySurfaces(codeSurfaces, c.cls, ROLE_CONTRAST, dark),
        func: onAgySurfaces(codeSurfaces, c.blue, ROLE_CONTRAST, dark),
        atom: onAgySurfaces(codeSurfaces, c.bool, ROLE_CONTRAST, dark),
        variable: fg,
        builtin: onAgySurfaces(codeSurfaces, c.cyan, ROLE_CONTRAST, dark),
        operator: onAgySurfaces(codeSurfaces, c.interface, ROLE_CONTRAST, dark),
        meta: onAgySurfaces(codeSurfaces, c.purple, ROLE_CONTRAST, dark),
        property: onAgySurfaces(codeSurfaces, c.interface, ROLE_CONTRAST, dark),
        tag: onAgySurfaces(codeSurfaces, c.red, ROLE_CONTRAST, dark),
      },
    }
    agyThemeCache.set(theme, built)
  }
  return { ...built, name, colors: { ...built.colors }, code: { ...built.code } }
}

/** Exact v1 `toAgyTheme` output, kept so unmodified v1 `themmey.json` files upgrade safely without false custom skips. */
export function toLegacyAgyTheme(theme: Theme, name = AGY_THEME_NAME): AgyTheme {
  let built = agyLegacyThemeCache.get(theme)
  if (!built) {
    const c = theme.colors
    const bg = c.bg
    const dark = theme.dark
    const onAll = (surfaces: readonly string[], color: string, min = ROLE_CONTRAST): string => {
      const step = dark ? 0.01 : -0.01
      for (let i = 0; i <= 100; i++) {
        const cand = i === 0 ? color : lightness(color, step * i)
        if (surfaces.every(s => contrast(s, cand) >= min)) return cand
      }
      const blackMin = Math.min(...surfaces.map(s => contrast(s, '#000000')))
      const whiteMin = Math.min(...surfaces.map(s => contrast(s, '#ffffff')))
      return blackMin >= whiteMin ? '#000000' : '#ffffff'
    }
    const onBg = (color: string, min = ROLE_CONTRAST) => readableOn(bg, color, min, dark)
    const fitHighlight = (raw: string | undefined, fallback: string, minFg: number, textHex: string): string => {
      if (raw && contrast(raw, textHex) >= minFg && difference(bg, raw) >= PANEL_MIN_STEP) return raw
      const base = raw ?? fallback
      for (const t of [0.35, 0.25, 0.18, 0.12, 0.08]) {
        const cand = mix(bg, base, t)
        if (contrast(cand, textHex) >= minFg && difference(bg, cand) >= PANEL_MIN_STEP) return cand
      }
      for (const t of [0.22, 0.15, 0.10, 0.06]) {
        const cand = mix(bg, fallback, t)
        if (contrast(cand, textHex) >= minFg && difference(bg, cand) >= PANEL_MIN_STEP) return cand
      }
      return lightness(bg, dark ? 0.09 : -0.09)
    }

    let fg = onBg(c.fg, ROLE_CONTRAST)
    const hoverBg = fitHighlight(c.hover, c.fg, ROLE_CONTRAST, fg)
    const searchBg = fitHighlight(c.selection, c.accent, ROLE_CONTRAST, fg)
    const searchActiveBg = fitHighlight(mix(bg, c.yellow, dark ? 0.32 : 0.28), c.yellow, ROLE_CONTRAST, fg)
    fg = onAll([bg, hoverBg, searchBg, searchActiveBg], fg, ROLE_CONTRAST)

    const fitDiff = (hue: string, baseT: number, wordT: number): { line: string; word: string; ink: string } => {
      for (const [lt, wt] of [[baseT, wordT], [baseT * 0.75, wordT * 0.65], [baseT * 0.5, wordT * 0.4], [0.06, 0.12]] as const) {
        const line = mix(bg, hue, lt)
        const word = mix(bg, hue, wt)
        const ink = onAll([bg, line, word], hue, ROLE_CONTRAST)
        if ([bg, line, word].every(s => contrast(s, ink) >= ROLE_CONTRAST)) return { line, word, ink }
      }
      return { line: bg, word: bg, ink: onBg(hue, ROLE_CONTRAST) }
    }
    const added = fitDiff(c.green, dark ? 0.16 : 0.12, dark ? 0.30 : 0.24)
    const removed = fitDiff(c.error, dark ? 0.16 : 0.12, dark ? 0.30 : 0.24)
    const addBg = added.line
    const addWordBg = added.word
    const removeBg = removed.line
    const removeWordBg = removed.word

    const accent = onBg(c.accent, ROLE_CONTRAST)
    const border = onBg(c.border ?? c.subtle, dark ? DARK_BORDER_CONTRAST : 2.5)
    const mutedFg = onBg(c.muted, ROLE_CONTRAST)
    const dimFg = onBg(c.subtle, dark ? DARK_SUBTLE_CONTRAST : LIGHT_SUBTLE_CONTRAST)
    const addFg = added.ink
    const removeFg = removed.ink
    const linkFg = onBg(c.blue, ROLE_CONTRAST)
    const warningFg = onBg(c.yellow, ROLE_CONTRAST)
    const toolFg = onBg(c.cyan, ROLE_CONTRAST)
    const taskFg = onBg(c.purple, ROLE_CONTRAST)
    const userFg = onBg(c.interface, ROLE_CONTRAST)

    built = {
      name: AGY_THEME_NAME,
      base: dark ? 'dark' : 'light',
      light: !dark,
      paintScreen: false,
      colors: {
        bg,
        fg,
        accent,
        border,
        userFg,
        agentFg: addFg,
        addFg,
        addBg,
        addWordBg,
        removeFg,
        removeBg,
        removeWordBg,
        lineNumFg: dimFg,
        toolFg,
        taskFg,
        errorFg: removeFg,
        warningFg,
        linkFg,
        mutedFg,
        dimFg,
        hoverBg,
        searchBg,
        searchActiveBg,
      },
      code: {
        keyword: accent,
        string: onBg(c.green, ROLE_CONTRAST),
        comment: mutedFg,
        number: onBg(c.constant, ROLE_CONTRAST),
        type: onBg(c.cls, ROLE_CONTRAST),
        func: linkFg,
        atom: onBg(c.bool, ROLE_CONTRAST),
        variable: fg,
        builtin: toolFg,
        operator: userFg,
        meta: taskFg,
        property: userFg,
        tag: onBg(c.red, ROLE_CONTRAST),
      },
    }
    agyLegacyThemeCache.set(theme, built)
  }
  return { ...built, name, colors: { ...built.colors }, code: { ...built.code } }
}

export function formatAgyTheme(theme: Theme, name = AGY_THEME_NAME): string {
  return JSON.stringify(toAgyTheme(theme, name), null, 2) + '\n'
}

export function formatLegacyAgyTheme(theme: Theme, name = AGY_THEME_NAME): string {
  return JSON.stringify(toLegacyAgyTheme(theme, name), null, 2) + '\n'
}

export function isThemmeyAgyTheme(text: string): boolean {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  if (!normalized.includes(`"name": "${AGY_THEME_NAME}"`) || !normalized.includes('"paintScreen": false') || !normalized.includes('"searchActiveBg"')) {
    return false
  }
  return THEMES.some(
    theme =>
      normalized.includes(`"bg": ${JSON.stringify(theme.colors.bg)}`) &&
      priorPaletteVariants(theme).some(variant => formatAgyTheme(variant) === normalized || formatLegacyAgyTheme(variant) === normalized),
  )
}

/**
 * Points agy's `colorScheme` at Themmey's live theme file (`"themmey"`) when unset or set to a
 * built-in default scheme. Leaves `"adaptive"` and any custom user theme untouched.
 */
export function updateAgyColorScheme(text: string, themeName = AGY_THEME_NAME): string | undefined {
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : ''
  const raw = bom ? text.slice(1) : text
  let settings: Record<string, unknown>
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
    settings = parsed as Record<string, unknown>
  } catch {
    return undefined
  }
  const current = settings.colorScheme
  if (current === themeName) return undefined
  if (current !== undefined && (typeof current !== 'string' || !AGY_MANAGED_SCHEMES.has(current.toLowerCase()))) {
    return undefined
  }
  settings.colorScheme = themeName
  return bom + matchStyle(raw, JSON.stringify(settings, null, 2))
}

export const PI_THEME_SCHEMA = 'https://pi.dev/schemas/theme.schema.json'

export type PiTheme = {
  $schema: string
  name: string
  appearance: 'dark' | 'light'
  colors: Record<string, string>
  export: { pageBg: string; cardBg: string; infoBg: string }
}

/**
 * Pi coding agent theme JSON derived from a Themmey palette.
 * Conforms strictly to https://pi.dev/schemas/theme.schema.json (no extra keys) and keeps
 * foregrounds readable on both the terminal canvas and tinted message/tool/selection surfaces.
 */
export function toPiTheme(theme: Theme, name = LIVE_SLUG): PiTheme {
  const c = theme.colors
  const bg = c.bg
  const dark = theme.dark
  const lift = (d: number) => lightness(bg, dark ? d : -d)
  const onBg = (hex: string, min = ROLE_CONTRAST) => readableOn(bg, hex, min, dark)

  const onAllSurfaces = (surfaces: readonly string[], color: string, min = ROLE_CONTRAST): string => {
    const step = dark ? 0.01 : -0.01
    for (let i = 0; i <= 100; i++) {
      const cand = i === 0 ? color : lightness(color, step * i)
      if (surfaces.every(s => contrast(s, cand) >= min)) return cand
    }
    const blackMin = Math.min(...surfaces.map(s => contrast(s, '#000000')))
    const whiteMin = Math.min(...surfaces.map(s => contrast(s, '#ffffff')))
    return blackMin >= whiteMin ? '#000000' : '#ffffff'
  }

  let text = onBg(c.fg, ROLE_CONTRAST)
  let accent = onBg(c.accent, ROLE_CONTRAST)
  const muted = onBg(c.muted, ROLE_CONTRAST)
  const dim = onBg(c.subtle, dark ? DARK_SUBTLE_CONTRAST : LIGHT_SUBTLE_CONTRAST)
  const border = onBg(c.accent, 3)
  const borderMuted = onBg(c.border ?? c.subtle, dark ? DARK_BORDER_CONTRAST : 2.5)
  const success = onBg(c.green, ROLE_CONTRAST)
  const error = onBg(c.error, ROLE_CONTRAST)
  const warning = onBg(c.yellow, ROLE_CONTRAST)
  const blue = onBg(c.blue, ROLE_CONTRAST)
  const purple = onBg(c.purple, ROLE_CONTRAST)
  const magenta = onBg(c.magenta, ROLE_CONTRAST)

  // Keep selectedBg visibly distinct from bg while guaranteeing WCAG AA (>=4.5:1) for both text and accent.
  let selectedBg = contrast(bg, c.selection) >= 1.15 ? c.selection : lift(0.08)
  if (contrast(selectedBg, text) < ROLE_CONTRAST || contrast(selectedBg, accent) < ROLE_CONTRAST) {
    let found: string | undefined
    for (const t of [0.42, 0.32, 0.24, 0.16, 0.1]) {
      const cand = mix(bg, c.selection, t)
      if (contrast(bg, cand) >= 1.08 && contrast(cand, text) >= ROLE_CONTRAST && contrast(cand, accent) >= ROLE_CONTRAST) {
        found = cand
        break
      }
    }
    selectedBg = found ?? lift(0.06)
  }
  if (contrast(selectedBg, text) < ROLE_CONTRAST) text = onAllSurfaces([bg, selectedBg], text, ROLE_CONTRAST)
  if (contrast(selectedBg, accent) < ROLE_CONTRAST) accent = onAllSurfaces([bg, selectedBg], accent, ROLE_CONTRAST)

  // Use the theme's own surface color when visibly distinct from bg; never wash user messages
  // or prompt panels with a saturated selection hue (e.g. Everforest Light's olive #8da101).
  const widgetContrast = contrast(bg, c.widget)
  const userMessageBg = widgetContrast >= 1.06 && widgetContrast <= 1.45
    ? c.widget
    : mix(bg, c.fg, dark ? 0.09 : 0.065)
  const customMessageBg = mix(bg, c.purple, dark ? 0.16 : 0.11)
  const toolPendingBg = lift(0.05)
  const toolSuccessBg = mix(bg, c.green, dark ? 0.12 : 0.09)
  const toolErrorBg = mix(bg, c.error, dark ? 0.12 : 0.09)
  const searchMatchBg = mix(bg, c.yellow, dark ? 0.22 : 0.2)

  // Ensure text colors drawn across all three tool panels stay WCAG AA (>=4.5:1) on every tool background.
  const toolBgs = [toolPendingBg, toolSuccessBg, toolErrorBg] as const
  const toolTitle = onAllSurfaces(toolBgs, text, ROLE_CONTRAST)
  const toolOutput = onAllSurfaces(toolBgs, muted, ROLE_CONTRAST)

  return {
    $schema: PI_THEME_SCHEMA,
    name,
    appearance: dark ? 'dark' : 'light',
    colors: {
      accent,
      border,
      borderAccent: accent,
      borderMuted,
      success,
      error,
      warning,
      muted,
      dim,
      text,
      thinkingText: onBg(mix(c.muted, c.fg, 0.25), ROLE_CONTRAST),
      scrollbarTrack: onBg(c.subtle, 1.5),
      scrollbarThumb: muted,
      selectedBg,
      searchMatchBg,
      searchMatchText: inkOn(searchMatchBg, text, ROLE_CONTRAST),
      userMessageBg,
      userMessageText: inkOn(userMessageBg, text, ROLE_CONTRAST),
      customMessageBg,
      customMessageText: inkOn(customMessageBg, muted, ROLE_CONTRAST),
      customMessageLabel: inkOn(customMessageBg, accent, ROLE_CONTRAST),
      toolPendingBg,
      toolSuccessBg,
      toolErrorBg,
      toolTitle,
      toolOutput,
      mdHeading: warning,
      mdLink: blue,
      mdLinkUrl: muted,
      mdCode: accent,
      mdCodeBlock: success,
      mdCodeBlockBorder: borderMuted,
      mdQuote: muted,
      mdQuoteBorder: borderMuted,
      mdHr: borderMuted,
      mdListBullet: accent,
      toolDiffAdded: success,
      toolDiffRemoved: error,
      toolDiffContext: muted,
      syntaxComment: muted,
      syntaxKeyword: blue,
      syntaxFunction: onBg(c.func, ROLE_CONTRAST),
      syntaxVariable: onBg(c.cyan, ROLE_CONTRAST),
      syntaxString: success,
      syntaxNumber: onBg(c.constant, ROLE_CONTRAST),
      syntaxType: onBg(c.cls, ROLE_CONTRAST),
      syntaxOperator: onBg(c.interface, ROLE_CONTRAST),
      syntaxPunctuation: muted,
      thinkingOff: borderMuted,
      thinkingMinimal: muted,
      thinkingLow: blue,
      thinkingMedium: purple,
      thinkingHigh: accent,
      thinkingXhigh: magenta,
      thinkingMax: error,
      bashMode: success,
    },
    export: {
      pageBg: bg,
      cardBg: c.widget,
      infoBg: userMessageBg,
    },
  }
}

export type DshTheme = {
  name: string
  displayName: string
  base: 'dark' | 'light'
  colors: Record<string, string>
}

/**
 * dsh-tui (DeepSeek Harness) custom theme JSON derived from a Themmey palette.
 * Keeps tool cards and prompt chrome on the theme's own surface instead of dsh-tui's
 * built-in pure-white (#FFFFFF) / mist-blue light theme defaults.
 */
export function toDshTheme(theme: Theme, name = LIVE_SLUG): DshTheme {
  const c = theme.colors
  const bg = c.bg
  const dark = theme.dark
  const onBg = (hex: string, min = ROLE_CONTRAST) => readableOn(bg, hex, min, dark)
  const widgetContrast = contrast(bg, c.widget)
  const cardBg = widgetContrast >= 1.06 && widgetContrast <= 1.45
    ? c.widget
    : mix(bg, c.fg, dark ? 0.09 : 0.065)
  const cardDimBg = mix(bg, cardBg, 0.65)
  const hoverBg = mix(bg, c.accent, dark ? 0.14 : 0.09)
  const selBg = mix(bg, c.selection, dark ? 0.25 : 0.18)

  const text = onBg(c.fg, ROLE_CONTRAST)
  const accent = onBg(c.accent, ROLE_CONTRAST)
  const muted = onBg(c.muted, ROLE_CONTRAST)
  const subtle = onBg(c.subtle, dark ? DARK_SUBTLE_CONTRAST : LIGHT_SUBTLE_CONTRAST)
  const border = onBg(c.border ?? c.subtle, dark ? DARK_BORDER_CONTRAST : 2.5)
  const success = onBg(c.green, ROLE_CONTRAST)
  const error = onBg(c.error, ROLE_CONTRAST)
  const warning = onBg(c.yellow, ROLE_CONTRAST)
  const blue = onBg(c.blue, ROLE_CONTRAST)
  const cyan = onBg(c.cyan, ROLE_CONTRAST)
  const purple = onBg(c.purple, ROLE_CONTRAST)
  const magenta = onBg(c.magenta, ROLE_CONTRAST)
  const badgeBg = accent
  const inverseText = inkOn(badgeBg, bg, ROLE_CONTRAST)

  const diffAdded = mix(bg, c.green, dark ? 0.18 : 0.14)
  const diffRemoved = mix(bg, c.error, dark ? 0.18 : 0.14)
  const diffAddedDimmed = mix(bg, c.green, dark ? 0.10 : 0.08)
  const diffRemovedDimmed = mix(bg, c.error, dark ? 0.10 : 0.08)
  const diffAddedWord = mix(bg, c.green, dark ? 0.32 : 0.26)
  const diffRemovedWord = mix(bg, c.error, dark ? 0.32 : 0.26)

  const shimmer = (hex: string) => onBg(lightness(hex, dark ? 0.08 : -0.06), 3)

  return {
    name,
    displayName: 'Themmey',
    base: dark ? 'dark' : 'light',
    colors: {
      accent,
      accentShimmer: shimmer(accent),
      activity: accent,
      activityShimmer: shimmer(accent),
      autoAccept: purple,
      permission: accent,
      permissionShimmer: shimmer(accent),
      planMode: success,
      ide: blue,
      bashBorder: warning,
      promptBorder: border,
      promptBorderShimmer: accent,
      text,
      inverseText,
      inactive: muted,
      inactiveShimmer: text,
      subtle,
      suggestion: accent,
      remember: accent,
      background: badgeBg,
      success,
      error,
      warning,
      warningShimmer: shimmer(warning),
      merged: purple,
      diffAdded,
      diffRemoved,
      diffAddedDimmed,
      diffRemovedDimmed,
      diffAddedWord,
      diffRemovedWord,
      toolCardBackground: cardBg,
      toolCardBackgroundDim: cardDimBg,
      presentCardWarm: mix(bg, c.yellow, dark ? 0.12 : 0.10),
      presentCardTint: purple,
      toolNameMutate: warning,
      toolNameExec: cyan,
      toolDotExec: success,
      toolDotRead: cyan,
      toolDotWrite: purple,
      toolDotWeb: blue,
      toolDotTask: magenta,
      syntaxKeyword: blue,
      syntaxString: success,
      syntaxComment: muted,
      syntaxNumber: onBg(c.constant, ROLE_CONTRAST),
      syntaxFunction: onBg(c.func, ROLE_CONTRAST),
      syntaxType: onBg(c.cls, ROLE_CONTRAST),
      syntaxVariable: text,
      syntaxOperator: onBg(c.interface, ROLE_CONTRAST),
      syntaxPunctuation: muted,
      syntaxConstant: magenta,
      professionalBlue: blue,
      chromeYellow: warning,
      inputBackground: '',
      userMessageBackground: '',
      userMessageBackgroundHover: hoverBg,
      messageActionsBackground: cardBg,
      selectionBg: selBg,
      bashMessageBackgroundColor: cardBg,
      memoryBackgroundColor: cardBg,
      rate_limit_fill: accent,
      rate_limit_empty: cardDimBg,
      fastMode: warning,
      fastModeShimmer: shimmer(warning),
      userPromptLabel: accent,
      subagentBullet: accent,
      subagentDescription: text,
      subagentModel: muted,
      subagentElapsed: muted,
      subagentToolName: cyan,
      subagentStatusRunning: accent,
      subagentStatusCompleted: success,
      subagentStatusFailed: error,
    },
  }
}

const DSH_MANAGED_THEMES = new Set(['auto', 'dark', 'light', LIVE_SLUG])

/**
 * Points ~/.dsh-tui/theme.json at Themmey's live theme file (`"themmey"`) when unset or on a
 * built-in default (`auto`, `dark`, `light`). Leaves any explicit user choice untouched.
 */
export function updateDshThemePref(text: string | undefined, themeName = LIVE_SLUG): string | undefined {
  if (text === undefined) return JSON.stringify({ theme: themeName }, null, 2) + '\n'
  let settings: Record<string, unknown>
  try {
    const parsed = JSON.parse(text) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
    settings = parsed as Record<string, unknown>
  } catch {
    return undefined
  }
  const current = settings.theme
  if (current === themeName) return undefined
  if (current !== undefined && (typeof current !== 'string' || !DSH_MANAGED_THEMES.has(current))) {
    return undefined
  }
  settings.theme = themeName
  return matchStyle(text, JSON.stringify(settings, null, 2))
}

const PI_MANAGED_THEMES = new Set(['system', 'dark', 'light', 'light/dark', LIVE_SLUG])

/**
 * Points Pi's settings.json at Themmey's live theme file (`"themmey"`) when Pi is still on an unset
 * or built-in theme (`system`, `dark`, `light`, `light/dark`). Leaves any user-selected custom or
 * pinned static theme untouched. Returns undefined when nothing changes or the file is not a JSON object.
 */
export function updatePiSettings(text: string, themeName = LIVE_SLUG): string | undefined {
  let settings: Record<string, unknown>
  try {
    const parsed = JSON.parse(text) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
    settings = parsed as Record<string, unknown>
  } catch {
    return undefined
  }
  const current = settings.theme
  if (current === themeName) return undefined
  if (current !== undefined && (typeof current !== 'string' || !PI_MANAGED_THEMES.has(current))) {
    return undefined
  }
  settings.theme = themeName
  return matchStyle(text, JSON.stringify(settings, null, 2))
}

const xmlEscape = (value: string): string =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

const plistFields = (values: Record<string, string>): string =>
  Object.entries(values).map(([key, value]) => `<key>${key}</key><string>${xmlEscape(value)}</string>`).join('')

const CODEX_THEMMEY_MARKER = '<!-- generated by themmey -->'

const MCODE_DESCRIPTION = 'Follows the active Themmey theme'
export const MCODE_BUILTIN_THEMES = /^(?:minimax|midnight|graphite|aurora)(?:\/(?:light|dark))?$/i

const chroma = (hex: string): number => {
  const rgb = parse(hex)
  return (Math.max(...rgb) - Math.min(...rgb)) / 255
}

function fitMcodeSurface(bg: string, tint: string, dark: boolean, target: number, min: number): string {
  const bgLum = luminance(bg)
  let best = bg
  let bestScore = Infinity
  for (let step = 6; step <= 69; step++) {
    const candidate = mix(bg, tint, step / 100)
    const lum = luminance(candidate)
    const ratio = (Math.max(bgLum, lum) + 0.05) / (Math.min(bgLum, lum) + 0.05)
    const wrongDirection = dark ? bgLum < 0.2 && lum <= bgLum : bgLum > 0.5 && lum >= bgLum
    const score = Math.abs(ratio - target) + (wrongDirection ? 2 : 0)
    if (score < bestScore) {
      best = candidate
      bestScore = score
    }
  }
  if (contrast(bg, best) >= min) return best
  const lifted = lightness(bg, dark ? 0.085 : -0.065)
  const blended = mix(lifted, tint, 0.28)
  return contrast(bg, blended) >= min ? blended : lightness(blended, dark ? 0.05 : -0.05)
}

function toMcodeChatSurface(theme: Theme): string {
  const { colors: c, dark } = theme
  const min = dark ? 1.20 : 1.13
  const tints = [c.selection, c.hover, c.accent, c.purple, c.blue]
    .filter((tint): tint is string => !!tint && chroma(tint) >= 0.08)
  const fit = (tint: string) => fitMcodeSurface(c.bg, tint, dark, dark ? 1.28 : 1.16, min)
  const fitted = tints.map(fit)
  const chosen = fitted.find(surface => chroma(surface) >= (dark ? 0.035 : 0.045))
    ?? fitted[0] ?? fit(c.selection || c.widget || c.bg)
  if (dark) return chosen
  const cap = Math.max(chroma(c.bg) + 0.11, 0.16)
  const saturation = chroma(chosen)
  if (saturation <= cap) return chosen
  const gray = format(Array<number>(3).fill((Math.max(...parse(chosen)) + Math.min(...parse(chosen))) / 2))
  const softened = mix(chosen, gray, 1 - cap / saturation)
  return contrast(c.bg, softened) >= min ? softened : chosen
}

function onMcodeSurfaces(surfaces: string[], color: string, min: number, dark: boolean): string {
  const lums = surfaces.map(luminance)
  const lo = Math.min(...lums)
  const hi = Math.max(...lums)
  const cr = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
  const worst = (ink: string) => {
    const l = luminance(ink)
    return Math.min(cr(l, lo), cr(l, hi))
  }
  if (worst(color) >= min) return color.toUpperCase()
  const dir = dark ? 0.01 : -0.01
  for (let step = 1; step <= 100; step++) {
    const ink = lightness(color, dir * step)
    if (worst(ink) >= min) return ink.toUpperCase()
  }
  return Math.min(cr(0, lo), cr(0, hi)) >= Math.min(cr(1, lo), cr(1, hi)) ? '#000000' : '#FFFFFF'
}

type McodePalette = {
  description: string
  colors: Record<
    | 'brand' | 'wordmarkHighlight' | 'wordmarkShadow' | 'signal' | 'orbit' | 'accent'
    | 'markdownHeading' | 'markdownCode' | 'markdownLink' | 'userMessageBg'
    | 'diffAddedBg' | 'diffRemovedBg' | 'text' | 'muted' | 'dim' | 'border' | 'line'
    | 'success' | 'warning' | 'error',
    string
  >
  syntax: Record<
    | 'blue' | 'flamingo' | 'green' | 'mauve' | 'overlay2' | 'peach' | 'pink'
    | 'red' | 'sapphire' | 'subtext0' | 'teal' | 'text' | 'yellow',
    string
  >
}

const mcodePaletteCache = new WeakMap<Theme, McodePalette>()

function mcodePaletteOf(theme: Theme): McodePalette {
  const cached = mcodePaletteCache.get(theme)
  if (cached) return cached
  const { colors: c, dark } = theme
  const { bg } = c
  const userMessageBg = toMcodeChatSurface(theme).toUpperCase()
  const diffAddedBg = fitMcodeSurface(bg, c.green, dark, dark ? 1.24 : 1.15, 1.10).toUpperCase()
  const diffRemovedBg = fitMcodeSurface(bg, c.error, dark, dark ? 1.24 : 1.15, 1.10).toUpperCase()
  const onAll = (surfaces: string[], color: string, min = ROLE_CONTRAST) => onMcodeSurfaces(surfaces, color, min, dark)
  const onBg = (color: string, min = ROLE_CONTRAST) => onAll([bg], color, min)
  const chat = [bg, userMessageBg]
  const surfaces = [...chat, diffAddedBg, diffRemovedBg]
  const onSurface = (color: string, min = ROLE_CONTRAST) => onAll(surfaces, color, min)
  // Aim for stronger canvas/chat text while keeping both diff surfaces at AA.
  const preferred = dark ? 7 : 5.5
  let text = onAll(surfaces, c.fg, preferred)
  if (surfaces.some(surface => contrast(surface, text) < preferred)) {
    const chatText = onAll(chat, c.fg, preferred)
    text = surfaces.every(surface => contrast(surface, chatText) >= ROLE_CONTRAST)
      ? chatText
      : onAll(surfaces, c.fg, ROLE_CONTRAST)
  }
  const differsFromGreen = (color: string) => color.toLowerCase() !== c.green.toLowerCase()
  const accent = onSurface(c.accent)
  const green = onSurface(c.green)
  const blue = onSurface(c.blue)
  const yellow = onSurface(c.yellow)
  const cyan = onSurface(c.cyan)
  const error = onSurface(c.error)
  const muted = onSurface(c.muted)
  const dim = onSurface(c.subtle)
  const purple = differsFromGreen(c.purple) ? onSurface(c.purple) : undefined
  const magenta = onSurface(c.magenta)
  const built: McodePalette = {
    description: `${MCODE_DESCRIPTION} (${theme.label})`.slice(0, 120),
    colors: {
      brand: accent,
      wordmarkHighlight: onSurface(lightness(c.accent, dark ? 0.12 : 0.06)),
      wordmarkShadow: onSurface(lightness(c.accent, dark ? -0.10 : -0.08)),
      signal: accent,
      orbit: cyan,
      accent,
      markdownHeading: purple ?? yellow,
      markdownCode: green,
      markdownLink: blue,
      userMessageBg,
      diffAddedBg,
      diffRemovedBg,
      text,
      muted,
      dim,
      border: onBg(c.border ?? c.subtle, 1.8),
      line: onBg(c.border ?? c.subtle, 2.4),
      success: green,
      warning: yellow,
      error,
    },
    syntax: {
      blue,
      flamingo: onSurface(c.red),
      green,
      mauve: purple ?? magenta,
      overlay2: dim,
      peach: differsFromGreen(c.constant) ? onSurface(c.constant) : yellow,
      pink: magenta,
      red: error,
      sapphire: differsFromGreen(c.func) ? onSurface(c.func) : blue,
      subtext0: muted,
      teal: cyan,
      text,
      yellow,
    },
  }
  mcodePaletteCache.set(theme, built)
  return built
}

export type McodeTheme = ReturnType<typeof toMcodeTheme>

export function toMcodeTheme(theme: Theme, appearance: 'dark' | 'light' = theme.dark ? 'dark' : 'light', name = LIVE_SLUG) {
  const { description, colors, syntax } = mcodePaletteOf(theme)
  return {
    name,
    label: 'Themmey',
    description,
    appearance,
    colors: { ...colors },
    syntax: { ...syntax },
  }
}

export function formatMcodeTheme(theme: Theme, appearance?: 'dark' | 'light', name = LIVE_SLUG): string {
  return JSON.stringify(toMcodeTheme(theme, appearance, name), null, 2) + '\n'
}

/** Exact pre-highlight-fix selection hexes for the 7 light themes so unmodified v0.11/v0.15 installs still upgrade safely. */
const PRIOR_LIGHT_SELECTIONS: Readonly<Record<string, string>> = {
  'ayu-light': '#22a4e6',
  'everforest-light': '#8da101',
  'flexoki-light': '#bc5215',
  'github-light': '#0969da',
  'gruvbox-light': '#076678',
  'rose-pine-dawn': '#286983',
  'solarized-light': '#268bd2',
}

/** What the palettes that gained their upstream terminal colors held before, so files generated from them still upgrade. */
const PRIOR_COLORS: Readonly<Record<string, Partial<Theme['colors']>>> = {
  ayu: { yellow: '#e4a75c', blue: '#66c6f1', magenta: '#242a33', cyan: '#66c6f1' },
  catppuccin: { yellow: '#F9E2AF', blue: '#89B4FA', magenta: '#89B4FA', cyan: '#89B4FA' },
  'catppuccin-frappe': { blue: '#81c8be', magenta: '#414559' },
  'catppuccin-macchiato': { blue: '#8bd5ca', magenta: '#363a4f' },
  'cobalt2': { blue: '#ff9d00', magenta: '#284156', cyan: '#ff9d00' },
  cursor: { yellow: '#f1b467', magenta: '#242424', cyan: '#81a1c1' },
  dracula: { yellow: '#F1FA8C', blue: '#8BE9FD', magenta: '#6272A4', cyan: '#8BE9FD' },
  everforest: { accent: '#d699b6', cursor: '#d699b6', yellow: '#e69875', blue: '#83c092', magenta: '#373e44' },
  flexoki: { yellow: '#da702c', blue: '#3aa99f', magenta: '#1a1916' },
  github: { yellow: '#e3b341', blue: '#d29922', magenta: '#21262d', cyan: '#d29922' },
  gruvbox: { yellow: '#fabd2f', blue: '#d3869b', magenta: '#32302f', cyan: '#d3869b' },
  kanagawa: { yellow: '#d7a657', blue: '#76946a', magenta: '#292a3f', cyan: '#76946a' },
  material: { blue: '#ffcb6b', magenta: '#37474f', cyan: '#ffcb6b' },
  monokai: { yellow: '#E6DB74', blue: '#66D9E8', magenta: '#66D9E8', cyan: '#66D9E8' },
  'night-owl': { yellow: '#ecc48d', magenta: '#021a2b', cyan: '#82aaff' },
  nord: { yellow: '#EBCB8B', blue: '#5E81AC', magenta: '#4C566A', cyan: '#5E81AC' },
  'one-dark': { yellow: '#E5C07B', blue: '#56B6C2', magenta: '#C678DD', cyan: '#56B6C2' },
  'one-dark-pro': { blue: '#56b6c2', magenta: '#2c313a' },
  opencode: { blue: '#56b6c2', magenta: '#151515' },
  'osaka-jade': {},
  palenight: { blue: '#f78c6c', magenta: '#383d4f', cyan: '#f78c6c' },
  'rose-pine': { magenta: '#262330', cyan: '#9ccfd8' },
  'shades-of-purple': { yellow: '#FF9D00', blue: '#9EFFFF', magenta: '#1E1E3F', cyan: '#9EFFFF' },
  solarized: { yellow: '#B58900', blue: '#2AA198', magenta: '#2AA198', cyan: '#2AA198' },
  'synthwave-84': { yellow: '#fede5d', blue: '#ff8b39', magenta: '#35334a', cyan: '#ff8b39' },
  'tokyo-night': { yellow: '#E0AF68', blue: '#7DCFFF', magenta: '#BB9AF7', cyan: '#7DCFFF' },
  vercel: { yellow: '#ffb224', blue: '#52a8ff', magenta: '#1a1a1a', cyan: '#52a8ff' },
  vesper: { yellow: '#ffc799', blue: '#ffc799', magenta: '#181818', cyan: '#ffc799' },
  zenburn: { blue: '#dfaf8f', magenta: '#4f4f4f', cyan: '#dfaf8f' },
  'everforest-light': { accent: '#df69ba', cursor: '#df69ba' },
  'github-light': {},
  'solarized-light': {},
  amoled: { blue: '#18ffff', magenta: '#333333', cyan: '#18ffff' },
  aura: { blue: '#82e2ff', magenta: '#2a2834', cyan: '#82e2ff' },
  carbonfox: { blue: '#78a9ff', magenta: '#454545', cyan: '#78a9ff' },
  default: { blue: '#3B82F6', magenta: '#6B7280', cyan: '#3B82F6' },
  'high-contrast': { blue: '#00CCFF', magenta: '#FFFF00', cyan: '#00CCFF' },
  'lucent-orng': { blue: '#56b6c2', magenta: '#3d2521', cyan: '#56b6c2' },
  matrix: { blue: '#30b3ff', magenta: '#0f140f', cyan: '#30b3ff' },
  mercury: { blue: '#77becf', magenta: '#1e1e28', cyan: '#77becf' },
  'mint-fizz': { red: '#00dfdb', green: '#00b4ff', yellow: '#ff4297', blue: '#00c15a', cyan: '#ff74b8', error: '#00dfdb' },
  'oc-2': { blue: '#edb2f1', magenta: '#262626', cyan: '#edb2f1' },
  orng: { blue: '#56b6c2', magenta: '#151515', cyan: '#56b6c2' },
  'high-contrast-light': { blue: '#004499', magenta: '#6600CC', cyan: '#004499' },
}

/** Terminal colors a palette already had before they were corrected (every other changed palette had none). */
const PRIOR_ANSI: Readonly<Record<string, Theme['ansi']>> = {
  'mint-fizz': {
    black: '#161616',
    red: '#00dfdb',
    green: '#00b4ff',
    yellow: '#ff4297',
    blue: '#00c15a',
    purple: '#c693ff',
    cyan: '#ff74b8',
    white: '#f2f4f8',
    brightBlack: '#585858',
    brightRed: '#00dfdb',
    brightGreen: '#00b4ff',
    brightYellow: '#ff4297',
    brightBlue: '#00c15a',
    brightPurple: '#c693ff',
    brightCyan: '#ff74b8',
    brightWhite: '#f2f4f8',
  },
}

/** Doki palettes, which all held one shared set of six terminal colors (with red and magenta swapped) before. */
const DOKI_SLUGS = new Set(`
  almond-fog apricot-jam berry-fudge berry-slate black-cherry bluebell cherry-cocoa cherry-jam citrus-pop
  clover-tea coral-reef cotton-candy deep-lagoon denim-dusk dragonfruit dusk-blue dusty-petal frost-wave
  grape-soda guava-fizz hibiscus-tea honey-butter honey-cocoa honeybee kiwi-grape kiwi-sky lagoon-fog
  lavender-ink lemon-plum lychee-plum maple-mocha mint-mocha mint-pebble mint-truffle misty-harbor mocha-foam
  navy-berry ocean-fizz ocean-ink orchid-jam peach-indigo peony-dusk persimmon plum-cherry pomegranate
  rainy-sky raspberry red-velvet ruby-wine saffron-fig sakura-fog sea-breeze sea-glass silver-mist sky-frost
  soda-pop spiced-berry starry-honey sunset-plum taro-boba taro-cocoa tide-pool toasted-chai vanilla-dusk
  apple-milk apricot-jam-light cherry-jam-light citrus-pop-light clover-tea-light coral-mist
  cotton-candy-light cream-soda dragonfruit-light grape-milk honey-butter-light honeybee-light lilac-cream
  lychee-milk mango-tart orange-jam orchid-jam-light peach-cream peach-indigo-light pistachio sakura-sky
  sea-breeze-light soda-pop-light taro-boba-light
`.trim().split(/\s+/))

function priorColorsOf(theme: Theme): Partial<Theme['colors']> | undefined {
  if (!DOKI_SLUGS.has(theme.slug)) return PRIOR_COLORS[theme.slug]
  return { red: '#E356A7', green: theme.dark ? '#42E66C' : '#38B85C', yellow: '#EFA554', blue: '#9B6BDF', magenta: '#E64747', cyan: '#75D7EC' }
}

function priorPaletteVariants(theme: Theme): Theme[] {
  const colors = priorColorsOf(theme)
  const palettes = colors ? [theme, { ...theme, ansi: PRIOR_ANSI[theme.slug], colors: { ...theme.colors, ...colors } }] : [theme]
  const selection = PRIOR_LIGHT_SELECTIONS[theme.slug]
  return selection && selection.toLowerCase() !== theme.colors.selection.toLowerCase()
    ? palettes.flatMap(p => [p, { ...p, colors: { ...p.colors, selection } }])
    : palettes
}

export function isThemmeyMcodeTheme(text: string): boolean {
  if (!text.includes('"name": "themmey"') || !text.includes(MCODE_DESCRIPTION)) return false
  // The description narrows the search. Ownership still requires byte equality.
  return THEMES.some(theme => text.includes(JSON.stringify(`${MCODE_DESCRIPTION} (${theme.label})`.slice(0, 120))) &&
    priorPaletteVariants(theme).some(variant =>
      text === formatMcodeTheme(variant, 'dark') || text === formatMcodeTheme(variant, 'light')))
}

export function updateMcodeSettings(text: string, themeName = LIVE_SLUG): string | undefined {
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : ''
  let settings: unknown
  try {
    settings = JSON.parse(text.slice(bom.length))
  } catch {
    return undefined
  }
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return undefined
  const fields = settings as Record<string, unknown>
  const theme = fields.theme
  if (theme === themeName ||
    (theme !== undefined && theme !== '' && (typeof theme !== 'string' || !MCODE_BUILTIN_THEMES.test(theme)))) return undefined
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  return bom + (JSON.stringify({ ...fields, theme: themeName }, null, 2) + '\n').replace(/\n/g, eol)
}

/** True only when a `.tmTheme` file matches exact unmodified Themmey output (current or v0.11.0 legacy) for a catalog palette (or the specified `expectedTheme`). */
export function isThemmeyCodexTheme(text: string, expectedTheme?: Theme): boolean {
  // The name narrows the search, as building every palette's file takes hundreds of milliseconds. Ownership still requires byte equality.
  const candidates = (expectedTheme ? [expectedTheme] : THEMES).filter(theme => text.includes(`<string>${xmlEscape(`Themmey ${theme.label}`)}</string>`))
  if (text.includes(CODEX_THEMMEY_MARKER)) {
    return candidates.some(theme => priorPaletteVariants(theme).some(variant => toCodexTheme(variant) === text))
  }
  if (
    !text.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n<key>name</key><string>Themmey ')
  ) {
    return false
  }
  return candidates.some(theme => priorPaletteVariants(theme).some(variant => toLegacyCodexTheme(variant) === text))
}

/** Exact v0.11.0 `.tmTheme` output, used to recognize and safely upgrade unmodified legacy static installs. */
export function toLegacyCodexTheme(theme: Theme): string {
  const t = toVscodeTokenColors(theme)
  const { name, background, foreground, cursorColor, selectionBackground } = toWtScheme(theme)
  const base = plistFields({
    background: background!,
    foreground: foreground!,
    caret: cursorColor!,
    selection: selectionBackground!,
  })
  const rules: Array<[string, string]> = [
    ['comment, punctuation.definition.comment', t.comments],
    ['string, markup.inserted', t.strings],
    ['keyword, storage, keyword.operator', t.keywords],
    ['entity.name.function, support.function, variable.function', t.functions],
    ['entity.name.type, entity.name.class, support.type, support.class', t.types],
    ['constant, constant.numeric', t.numbers],
    ['variable', t.variables],
    ...t.textMateRules.map(({ scope, settings }): [string, string] => [
      (scope.includes('invalid') ? [...scope, 'markup.deleted'] : scope).join(', '),
      settings.foreground,
    ]),
  ]
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0"><dict>',
    plistFields({ name: name! }),
    '<key>settings</key><array>',
    `<dict><key>settings</key><dict>${base}</dict></dict>`,
    ...rules.map(([scope, fg]) =>
      `<dict>${plistFields({ scope })}<key>settings</key><dict>${plistFields({ foreground: fg })}</dict></dict>`),
    '</array></dict></plist>',
    '',
  ].join('\n')
}

/**
 * Codex CLI TextMate theme (`.tmTheme`) covering code tokens, Markdown headings/bold/italic/links/code/quotes/lists,
 * diffs, and colored status-line scopes. Every emitted foreground clears WCAG AA (>= 4.5:1) on `theme.colors.bg`
 * across all 200 dark, light, and OS palettes.
 */
export function toCodexTheme(theme: Theme, name = `Themmey ${theme.label}`): string {
  const c = theme.colors
  const ink = (hex: string, min = ROLE_CONTRAST) => readableOn(c.bg, hex, min, theme.dark).toLowerCase()
  const { background, cursorColor, selectionBackground } = toWtScheme(theme)
  const foreground = ink(c.fg, theme.dark ? DARK_TEXT_CONTRAST : TEXT_CONTRAST)
  const comments = ink(c.subtle, ROLE_CONTRAST)
  const strings = ink(c.green)
  const keywords = ink(c.purple.toLowerCase() !== c.green.toLowerCase() ? c.purple : c.magenta)
  const functions = ink(c.func.toLowerCase() !== c.green.toLowerCase() ? c.func : c.blue)
  const types = ink(c.cls)
  const numbers = ink(c.constant.toLowerCase() !== c.green.toLowerCase() ? c.constant : c.yellow)
  const booleans = ink(c.bool)
  const properties = ink(c.interface)
  const tags = ink(c.red)
  const heading = ink(c.yellow)
  const bold = ink(c.accent)
  const italic = ink(c.magenta)
  const link = ink(c.blue)
  const quote = ink(c.muted)

  const base = plistFields({
    background: background!,
    foreground: foreground.toUpperCase(),
    caret: cursorColor!,
    selection: selectionBackground!,
  })
  const rules: Array<[string, Record<string, string>]> = [
    ['comment, punctuation.definition.comment, constant.other', { foreground: comments }],
    ['string', { foreground: strings }],
    ['keyword, keyword.control, storage, storage.type, storage.modifier, keyword.operator', { foreground: keywords }],
    ['entity.name.function, support.function, variable.function', { foreground: functions }],
    ['entity.name.type, entity.name.class, support.type, support.class', { foreground: types }],
    ['constant, constant.numeric', { foreground: numbers }],
    ['variable', { foreground }],
    ['constant.language, constant.Language', { foreground: booleans }],
    ['variable.other.property, support.type.property-name, entity.name.type.interface', { foreground: properties }],
    ['entity.name.tag, invalid', { foreground: tags }],
    [
      'markup.heading, markup.heading.markdown, markup.heading.1.markdown, markup.heading.2.markdown, markup.heading.3.markdown, markup.heading.4.markdown, markup.heading.5.markdown, markup.heading.6.markdown, entity.name.section',
      { foreground: heading, fontStyle: 'bold' },
    ],
    ['markup.bold, markup.bold.markdown', { foreground: bold, fontStyle: 'bold' }],
    ['markup.italic, markup.italic.markdown', { foreground: italic, fontStyle: 'italic' }],
    ['markup.underline.link, markup.underline.link.markdown', { foreground: link, fontStyle: 'underline' }],
    ['markup.inline.raw, markup.inline.raw.string.markdown, markup.raw.inline.markdown, markup.raw', { foreground: properties }],
    ['markup.quote, markup.quote.markdown', { foreground: quote, fontStyle: 'italic' }],
    ['markup.list.numbered.markdown, markup.list.unnumbered.markdown, markup.list.bullet.markdown, punctuation.definition.list.begin.markdown', { foreground: bold }],
    ['markup.inserted, markup.inserted.diff, diff.inserted', { foreground: strings }],
    ['markup.deleted, markup.deleted.diff, diff.deleted', { foreground: tags }],
    ['markup.changed, markup.changed.diff', { foreground: heading }],
  ]
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    CODEX_THEMMEY_MARKER,
    '<plist version="1.0"><dict>',
    plistFields({ name }),
    '<key>settings</key><array>',
    `<dict><key>settings</key><dict>${base}</dict></dict>`,
    ...rules.map(([scope, settings]) =>
      `<dict>${plistFields({ scope })}<key>settings</key><dict>${plistFields(settings)}</dict></dict>`),
    '</array></dict></plist>',
    '',
  ].join('\n')
}

export const CODEX_BUILTIN_THEMES = new Set([
  '',
  'default',
  'dark',
  'light',
  'system',
  'ansi',
  'base16',
  'base16-eighties-dark',
  'base16-mocha-dark',
  'base16-ocean-dark',
  'base16-ocean-light',
  'base16-256',
  'catppuccin-frappe',
  'catppuccin-latte',
  'catppuccin-macchiato',
  'catppuccin-mocha',
  'coldark-cold',
  'coldark-dark',
  'dark-neon',
  'dracula',
  'github',
  'gruvbox-dark',
  'gruvbox-light',
  'inspired-github',
  '1337',
  'monokai-extended',
  'monokai-extended-bright',
  'monokai-extended-light',
  'monokai-extended-origin',
  'nord',
  'one-half-dark',
  'one-half-light',
  'solarized-dark',
  'solarized-light',
  'sublime-snazzy',
  'two-dark',
  'zenburn',
])

function isCodexManagedTheme(value: string): boolean {
  return value === LIVE_SLUG || CODEX_BUILTIN_THEMES.has(value)
}

function unescapeTomlString(raw: string): string | undefined {
  const unescapeBasic = (body: string) =>
    body.replace(
      /\\(?:([\\"bfnrte])|x([0-9A-Fa-f]{2})|u([0-9A-Fa-f]{4})|U([0-9A-Fa-f]{8}))/g,
      (m, simple: string | undefined, x2: string | undefined, u4: string | undefined, u8: string | undefined) => {
        if (simple) {
          return ({ '\\': '\\', '"': '"', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', e: '\x1b' } as Record<string, string>)[simple]!
        }
        const cp = parseInt((x2 ?? u4 ?? u8)!, 16)
        if ((cp >= 0xd800 && cp <= 0xdfff) || cp > 0x10ffff) return m
        return String.fromCodePoint(cp)
      },
    )
  if (raw.startsWith('"""') && raw.endsWith('"""') && raw.length >= 6) {
    return unescapeBasic(raw.slice(3, -3).replace(/^\r?\n/, '').replace(/\\[ \t]*\r?\n[\s]*/g, ''))
  }
  if (raw.startsWith("'''") && raw.endsWith("'''") && raw.length >= 6) {
    return raw.slice(3, -3).replace(/^\r?\n/, '')
  }
  if (raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2) return unescapeBasic(raw.slice(1, -1))
  if (raw.startsWith("'") && raw.endsWith("'") && raw.length >= 2) return raw.slice(1, -1)
  return undefined
}

/** Parses a TOML bare/quoted/dotted key or table header path into decoded key segments; undefined if invalid. */
function parseTomlKeySegments(raw: string): string[] | undefined {
  const segs: string[] = []
  let i = 0
  const n = raw.length
  const skipWs = () => {
    while (i < n && (raw[i] === ' ' || raw[i] === '\t')) i++
  }
  for (;;) {
    skipWs()
    if (i >= n) return undefined
    let seg: string | undefined
    if (raw[i] === '"') {
      const m = /^"(?:\\.|[^"\\\r\n])*"/.exec(raw.slice(i))
      if (!m) return undefined
      seg = unescapeTomlString(m[0])
      i += m[0].length
    } else if (raw[i] === "'") {
      const m = /^'[^'\r\n]*'/.exec(raw.slice(i))
      if (!m) return undefined
      seg = unescapeTomlString(m[0])
      i += m[0].length
    } else {
      const m = /^[A-Za-z0-9_-]+/.exec(raw.slice(i))
      if (!m) return undefined
      seg = m[0]
      i += m[0].length
    }
    if (seg === undefined) return undefined
    segs.push(seg)
    skipWs()
    if (i >= n) return segs
    if (raw[i] !== '.') return undefined
    i++
  }
}

/**
 * Points Codex CLI's `config.toml` `[tui].theme` at Themmey's live `.tmTheme` (`"themmey"`) when
 * `theme` is unset or a built-in Codex theme. Preserves all comments, formatting, line endings,
 * multiline strings, pinned static `themmey-<slug>` themes, and custom user `.tmTheme` selections.
 * Returns undefined when nothing changes or the TOML structure is ambiguous/malformed.
 */
export function updateCodexConfig(text: string, themeName = LIVE_SLUG): string | undefined {
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : ''
  const base = bom ? text.slice(1) : text
  const eol = base.includes('\r\n') ? '\r\n' : '\n'
  const masked = base.replace(TOML_LITERALS, tok => tok.replace(/[^\r\n]/g, ' '))
  // Bail safely on unclosed string quotes left unmasked.
  if (/["']/.test(masked)) return undefined

  const headers: Array<{ start: number; end: number; table: string[]; isArray: boolean }> = []
  let depth = 0
  for (const { 0: line, index: pos = 0 } of masked.matchAll(/^[^\r\n]+/gm)) {
    if (depth === 0 && /^[ \t]*\[.*\][ \t]*$/.test(line)) {
      const openIdx = line.indexOf('[')
      const closeIdx = line.lastIndexOf(']')
      const isArray =
        line.slice(openIdx, openIdx + 2) === '[[' && line.slice(closeIdx - 1, closeIdx + 1) === ']]'
      const inner = base.slice(pos + openIdx + (isArray ? 2 : 1), pos + closeIdx - (isArray ? 1 : 0))
      const table = parseTomlKeySegments(inner)
      if (!table) return undefined
      headers.push({ start: pos, end: pos + line.length, table, isArray })
      continue
    }
    for (const ch of line.match(/[{}\[\]]/g) ?? []) {
      depth += ch === '[' || ch === '{' ? 1 : -1
      if (depth < 0) return undefined
    }
  }
  if (depth !== 0) return undefined

  const tuiHeaders = headers.filter(h => h.table.length === 1 && h.table[0] === 'tui')
  if (tuiHeaders.length > 1 || tuiHeaders.some(h => h.isArray)) return undefined
  if (headers.some(h => h.table.length >= 2 && h.table[0] === 'tui' && h.table[1] === 'theme')) return undefined
  const tuiHeader = tuiHeaders[0]
  const firstTableStart = headers[0]?.start ?? base.length

  const scanTopLevelAssignments = (from: number, to: number) => {
    const out: Array<{ pos: number; eqEnd: number; segments: string[] }> = []
    let d = 0
    const sliceMasked = masked.slice(from, to)
    for (const { 0: mLine, index: rel = 0 } of sliceMasked.matchAll(/^[^\r\n]+/gm)) {
      const pos = from + rel
      if (d === 0) {
        const eqRel = mLine.indexOf('=')
        if (eqRel >= 0) {
          const segments = parseTomlKeySegments(base.slice(pos, pos + eqRel))
          if (!segments) return undefined
          out.push({ pos, eqEnd: pos + eqRel + 1, segments })
        }
      }
      for (const ch of mLine.match(/[{}\[\]]/g) ?? []) {
        d += ch === '[' || ch === '{' ? 1 : -1
        if (d < 0) return undefined
      }
    }
    return d === 0 ? out : undefined
  }

  const parseStringValueAt = (eqEnd: number, limit: number): { valStart: number; valEnd: number; val: string } | undefined => {
    const ws = /^[ \t]*/.exec(base.slice(eqEnd, limit))![0].length
    const valStart = eqEnd + ws
    const rest = base.slice(valStart, limit)
    const strLit = /^(?:"""(?:\\[\s\S]|[^"\\]|"(?!"")|""(?!"))*"{3,5}|'''(?:[^']|'(?!'')|''(?!'))*'{3,5}|"(?:\\.|[^"\\\r\n])*"|'[^'\r\n]*')/.exec(rest)
    if (!strLit) return undefined
    const valEnd = valStart + strLit[0].length
    const tail = base.slice(valEnd, limit)
    if (!/^[ \t]*(?:#[^\r\n]*)?(?:\r?\n|$)/.test(tail)) return undefined
    const val = unescapeTomlString(strLit[0])
    return val === undefined ? undefined : { valStart, valEnd, val }
  }

  const rootAssignments = scanTopLevelAssignments(0, firstTableStart)
  if (!rootAssignments) return undefined

  let rootHasTuiInline = false
  let rootHasTuiDotted = false
  let rootHasThemeSubkey = false
  const rootThemeMatches: Array<{ eqEnd: number }> = []
  for (const entry of rootAssignments) {
    if (entry.segments[0] !== 'tui') continue
    if (entry.segments.length === 1) {
      rootHasTuiInline = true
    } else {
      rootHasTuiDotted = true
      if (entry.segments[1] === 'theme') {
        if (entry.segments.length === 2) rootThemeMatches.push({ eqEnd: entry.eqEnd })
        else rootHasThemeSubkey = true
      }
    }
  }
  if (rootHasTuiInline || rootHasThemeSubkey || rootThemeMatches.length > 1) return undefined
  if (rootHasTuiDotted && tuiHeader) return undefined

  if (rootThemeMatches.length === 1) {
    const parsed = parseStringValueAt(rootThemeMatches[0]!.eqEnd, firstTableStart)
    if (!parsed || parsed.val === themeName || !isCodexManagedTheme(parsed.val)) return undefined
    return bom + base.slice(0, parsed.valStart) + JSON.stringify(themeName) + base.slice(parsed.valEnd)
  }

  if (tuiHeader) {
    const hdrIdx = headers.indexOf(tuiHeader)
    const secStart = base.indexOf('\n', tuiHeader.end)
    const bodyStart = secStart < 0 ? base.length : secStart + 1
    const bodyEnd = headers[hdrIdx + 1]?.start ?? base.length
    const secAssignments = scanTopLevelAssignments(bodyStart, bodyEnd)
    if (!secAssignments) return undefined

    const themeMatches: Array<{ eqEnd: number }> = []
    for (const entry of secAssignments) {
      if (entry.segments[0] !== 'theme') continue
      if (entry.segments.length > 1) return undefined
      themeMatches.push({ eqEnd: entry.eqEnd })
    }
    if (themeMatches.length > 1) return undefined
    if (themeMatches.length === 1) {
      const parsed = parseStringValueAt(themeMatches[0]!.eqEnd, bodyEnd)
      if (!parsed || parsed.val === themeName || !isCodexManagedTheme(parsed.val)) return undefined
      return bom + base.slice(0, parsed.valStart) + JSON.stringify(themeName) + base.slice(parsed.valEnd)
    }

    const line = `theme = ${JSON.stringify(themeName)}`
    if (secStart < 0) return `${bom}${base}${eol}${line}${eol}`
    return bom + base.slice(0, bodyStart) + line + eol + base.slice(bodyStart)
  }

  if (rootHasTuiDotted) {
    const line = `tui.theme = ${JSON.stringify(themeName)}`
    const rootRegion = base.slice(0, firstTableStart)
    const trimmedRoot = rootRegion.replace(/[ \t\r\n]+$/, '')
    const trailingRootWs = rootRegion.slice(trimmedRoot.length)
    const tail = base.slice(firstTableStart)
    return bom + trimmedRoot + eol + line + (trailingRootWs || eol) + tail
  }

  const trimmed = base.replace(/[ \t\r\n]+$/, '')
  const sep = trimmed ? `${eol}${eol}` : ''
  return `${bom}${trimmed}${sep}[tui]${eol}theme = ${JSON.stringify(themeName)}${eol}`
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
