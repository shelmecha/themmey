import { expect, test } from 'claude-code/testing'
import type { EngineInterface } from 'claude-code'
import { formatMcodeTheme, isThemmeyMcodeTheme, toMcodeTheme, updateMcodeSettings } from './theme'
import type { McodeTheme } from './theme'
import {
  BUNDLED_FONTS,
  FONT_PROMPT_OPTIONS,
  THEME_FONT_TARGETS,
  detectFontInventory,
  findBundledFont,
  fontManifestPath,
  getFontStatusSummary,
  installFonts,
  invalidateFontInventoryCache,
  readFontManifest,
  resolveFontDirs,
  resolveThemeFontStatus,
  uninstallFonts,
} from './fonts'

import {
  LIGHT_SUBTLE_CONTRAST,
  DARK_TEXT_CONTRAST,
  DARK_ROLE_CONTRAST,
  DARK_SUBTLE_CONTRAST,
  DARK_BORDER_CONTRAST,
  LIVE_PREFERENCE,
  PROTECTED_TOKEN,
  DEFAULT_ACCENT,
  ROLE_CONTRAST,
  SUBTLE_CONTRAST,
  PANEL_MIN_STEP,
  PANEL_STEP,
  ROW_TEXT_CONTRAST,
  rowOn,
  tomlTable,
  difference,
  inkOn,
  TEXT_CONTRAST,
  TERMINAL_CONTRAST,
  THEMES,
  DEFAULT_THEME,
  ORCA_SYNC_PLUGIN_KEY,
  orcaCursorOf,
  toOrcaAppearanceSnapshot,
  updateOrcaSettings,
  orcaCandidates,
  toOrcaRequest,
  contrast,
  toHerdrTuiColors,
  updateHerdrTuiConfig,
  findTheme,
  matchStyle,
  lightness,
  luminance,
  ordered,
  mergeRestoring,
  preferenceOf,
  parseAccent,
  readableOn,
  slugOfLiveTheme,
  slugOfPreference,
  swatchCells,
  toAccent,
  toClaudeTheme,
  toLiveTheme,
  toWarpTheme,
  toHerdrColors,
  toHerdrTheme,
  updateHerdrSettings,
  HERDR_THEME,
  nextWarpFile,
  updateWarpSettings,
  WARP_FILES,
  toWtScheme,
  statusLineSlug,
  updateClaudeSettings,
  updateStatusLineTheme,
  AGY_THEME_NAME,
  agyCandidates,
  agyVersionSupportsCustomThemes,
  formatAgyTheme,
  formatLegacyAgyTheme,
  isThemmeyAgyTheme,
  parseAgyVersion,
  toAgyTheme,
  toLegacyAgyTheme,
  updateAgyColorScheme,
  updateAgySettings,
  toAgyColors,
  toDshTheme,
  toPiTheme,
  updateDshThemePref,
  updatePiSettings,
  toCodexTheme,
  toLegacyCodexTheme,
  isThemmeyCodexTheme,
  updateCodexConfig,
  updateWtSettings,
  windowStart,
  parseJsonc,
  toVscodeColors,
  toVscodeTokenColors,
  updateVscodeSettings,
  VSCODE_DARK_SCOPE,
  VSCODE_LIGHT_SCOPE,
  toGhosttyTheme,
  updateGhosttyConfig,
  toKittyTheme,
  updateKittyConfig,
  toAlacrittyTheme,
  updateAlacrittyConfig,
  toItermDynamicProfile,
  toWtWindowTheme,
  themeOs,
  isOsTheme,
  retroCursorSpecOf,
  retroCursorOf,
  RETRO_FONT_FILES,
  retroFontOf,
  retroFontProbesFor,
  retroMetricsOf,
  syncSlot,
  updateWtSettingsWithState,
  updateHerdrFonts,
  herdrRenderTarget,
  HERDR_RENDER_MODES,
  normalizeHerdrRenderMode,
  updateHerdrRender,
  retroHerdrFontSizeOf,
  herdrZoomedGridSize,
  extractWtActiveFontSize,
  updateWarpFont,
  normalizeVscodeRetroState,
  updateVscodeSettingsWithState,
  updateGhosttyConfigWithState,
} from './theme'

// The hand-made files from before this mod (2026-10-04): the reference mapping.
const DEFAULT_CLAUDE = {
  base: 'dark-daltonized',
  overrides: {
    claude: '#e594bf',
    text: '#F8F8F2',
    inverseText: '#2b252b',
    inactive: '#ab7b9d',
    subtle: '#666879',
    suggestion: '#a1e9ff',
    permission: '#9d8df6',
    remember: '#e88def',
    warning: '#EFA554',
    merged: '#9d8df6',
    promptBorder: '#7a546f',
    planMode: '#75D7EC',
    autoAccept: '#e88def',
    bashBorder: '#EFA554',
    ide: '#85FFEF',
    fastMode: '#FBFF90',
    effortUltra: '#ef57bf',
    userMessageBackground: '#3d343d',
    userMessageBackgroundHover: '#463b46',
    bashMessageBackgroundColor: '#3a3034',
    memoryBackgroundColor: '#3b3042',
    selectionBg: '#7a546f',
    rate_limit_fill: '#e594bf',
    rate_limit_empty: '#4a3f4a',
    briefLabelYou: '#a1e9ff',
    briefLabelClaude: '#e594bf',
  } as Record<string, string>,
}
// Two blended backgrounds were hand-tuned; the formula lands within a few RGB units.
const BLENDED = ['bashMessageBackgroundColor', 'memoryBackgroundColor']

const DEFAULT_WT = {
  background: '#342C34',
  black: '#2B252B',
  blue: '#9B6BDF',
  brightBlack: '#666879',
  brightBlue: '#B490E7',
  brightCyan: '#98E1F1',
  brightGreen: '#71EC91',
  brightPurple: '#EA80BD',
  brightRed: '#EC7575',
  brightWhite: '#FFFFFF',
  brightYellow: '#F3BC7F',
  cursorColor: '#E594BF',
  cyan: '#75D7EC',
  foreground: '#F8F8F2',
  green: '#42E66C',
  purple: '#E356A7',
  red: '#E74B4B',
  selectionBackground: '#7A546F',
  white: '#F8F8F2',
  yellow: '#EFA554',
}

const ANSI = ['black', 'red', 'green', 'yellow', 'blue', 'purple', 'cyan', 'white']
const channels = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
const fallback = DEFAULT_THEME
const dark = ordered().find(t => t.dark)!
const firstLight = ordered().find(t => !t.dark)!
const pref = preferenceOf(fallback)
const nextPref = preferenceOf(dark)
const schemeName = `Themmey ${dark.label}`
const fallbackName = `Themmey ${fallback.label}`

test('200 themes (including 33 OS themes: 15 Windows, 10 Mac, 8 Linux) have unique slugs and labels and valid colors', () => {
  expect(THEMES).toHaveLength(200)
  expect(new Set(THEMES.map(t => t.slug)).size).toBe(200)
  expect(new Set(THEMES.map(t => t.label)).size).toBe(200)
  const windows = THEMES.filter(t => t.windows)
  const mac = THEMES.filter(t => themeOs(t) === 'mac')
  const linux = THEMES.filter(t => themeOs(t) === 'linux')
  const os = THEMES.filter(t => isOsTheme(t))
  expect(windows).toHaveLength(15)
  expect(windows.filter(t => t.dark)).toHaveLength(11)
  expect(windows.filter(t => !t.dark)).toHaveLength(4)
  expect(mac).toHaveLength(10)
  expect(mac.filter(t => t.dark)).toHaveLength(6)
  expect(mac.filter(t => !t.dark)).toHaveLength(4)
  expect(linux).toHaveLength(8)
  expect(linux.filter(t => t.dark)).toHaveLength(5)
  expect(linux.filter(t => !t.dark)).toHaveLength(3)
  expect(os).toHaveLength(33)
  for (const t of windows) expect(themeOs(t)).toBe('windows')
  for (const t of THEMES) {
    expect(t.slug, t.label).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    for (const hex of [...Object.values(t.colors), ...Object.values(t.ansi ?? {})]) {
      expect(hex, t.label).toMatch(/^#[0-9a-f]{6}$/i)
    }
  }
  const newSlugs = new Set([
    'windows-95', 'windows-98', 'windows-xp', 'windows-vista', 'windows-7',
    'apple-ii', 'classic-mac-os', 'system-7', 'mac-os-x-aqua', 'mac-os-x-pro',
    'linux-tty', 'xterm', 'cde', 'ubuntu-human', 'gnome-tango',
  ])
  for (const t of THEMES.filter(x => newSlugs.has(x.slug))) {
    expect(contrast(t.colors.bg, t.colors.fg), `${t.slug}: fg`).toBeGreaterThanOrEqual(7.0)
    expect(difference(t.colors.bg, t.colors.sidebar!), `${t.slug}: sidebar`).toBeGreaterThanOrEqual(PANEL_MIN_STEP)
    expect(t.colors.button, `${t.slug}: button`).toBeDefined()
    expect(difference(t.colors.sidebar!, t.colors.button!), `${t.slug}: button`).toBeGreaterThanOrEqual(PANEL_MIN_STEP)
    expect(difference(t.colors.sidebar!, t.colors.hover!), `${t.slug}: hover`).toBeGreaterThanOrEqual(PANEL_MIN_STEP)
    expect(difference(t.colors.sidebar!, t.colors.border!), `${t.slug}: border`).toBeGreaterThanOrEqual(PANEL_MIN_STEP)
    if (t.dark) {
      expect(contrast(t.colors.bg, t.ansi!.brightBlack), `${t.slug}: brightBlack`).toBeGreaterThanOrEqual(3.0)
      for (const k of ['red', 'green', 'yellow', 'blue', 'purple', 'cyan', 'white'] as const) {
        expect(contrast(t.colors.bg, t.ansi![k]), `${t.slug}: ${k}`).toBeGreaterThanOrEqual(3.5)
      }
    } else {
      expect(contrast(t.colors.bg, t.colors.subtle), `${t.slug}: subtle`).toBeGreaterThanOrEqual(3.5)
      expect(contrast(t.colors.bg, t.colors.muted), `${t.slug}: muted`).toBeGreaterThanOrEqual(4.5)
    }
  }
})

test('the default palette keeps the reference Claude Code colors', async () => {
  const theme = toClaudeTheme(fallback)
  expect(theme.name).toBe(fallbackName)
  expect(theme.base).toBe(DEFAULT_CLAUDE.base)
  expect(Object.keys(theme.overrides).sort()).toEqual(Object.keys(DEFAULT_CLAUDE.overrides).sort())
  for (const [token, want] of Object.entries(DEFAULT_CLAUDE.overrides)) {
    const got = theme.overrides[token]!
    if (BLENDED.includes(token)) {
      const drift = channels(got).map((v, i) => Math.abs(v - channels(want)[i]!))
      expect(Math.max(...drift) <= 3, `${token} ${got} vs ${want}`).toBe(true)
    } else {
      expect(got.toLowerCase(), token).toBe(want.toLowerCase())
    }
  }
})

test('the default palette keeps the reference Windows Terminal colors', async () => {
  expect(toWtScheme(fallback)).toEqual({ ...DEFAULT_WT, name: fallbackName })
})

test('every theme keeps the daltonized base and never overrides diff, success or error', async () => {
  for (const t of THEMES) {
    const theme = toClaudeTheme(t)
    expect(theme.name).toBe(`Themmey ${t.label}`)
    expect(theme.base, t.name).toBe(t.dark ? 'dark-daltonized' : 'light-daltonized')
    for (const token of Object.keys(theme.overrides)) expect(PROTECTED_TOKEN.test(token), `${t.name}: ${token}`).toBe(false)
    for (const [token, value] of Object.entries(theme.overrides)) expect(value, `${t.name}: ${token}`).toMatch(/^#[0-9a-fA-F]{6}$/)
  }
  expect(PROTECTED_TOKEN.test('diffAdded')).toBe(true)
  expect(PROTECTED_TOKEN.test('success')).toBe(true)
  expect(PROTECTED_TOKEN.test('error')).toBe(true)
})

test('light themes get light-daltonized', async () => {
  expect(firstLight.dark).toBe(false)
  expect(toClaudeTheme(firstLight).base).toBe('light-daltonized')
  for (const t of THEMES.filter(t => !t.dark)) expect(toClaudeTheme(t).base).toBe('light-daltonized')
  // Light message backgrounds are darker than the page, not lighter.
  const page = channels(firstLight.colors.bg).reduce((a, b) => a + b)
  expect(channels(toClaudeTheme(firstLight).overrides.userMessageBackground!).reduce((a, b) => a + b) < page).toBe(true)
})

// The Claude Code tokens that are text, and the contrast each needs on a light theme's background.
const TEXT_TOKENS: Record<string, number> = {
  text: TEXT_CONTRAST,
  subtle: LIGHT_SUBTLE_CONTRAST,
  ...Object.fromEntries(
    ['claude', 'inactive', 'suggestion', 'permission', 'remember', 'warning', 'merged', 'planMode', 'autoAccept', 'ide', 'fastMode', 'effortUltra', 'briefLabelYou', 'briefLabelClaude'].map(
      t => [t, ROLE_CONTRAST],
    ),
  ),
}

test('light themes darken every text color to a readable contrast', async () => {
  const light = THEMES.filter(t => !t.dark)
  expect(light.length).toBeGreaterThanOrEqual(24)
  for (const t of light) {
    const o = toClaudeTheme(t).overrides
    for (const [token, min] of Object.entries(TEXT_TOKENS)) {
      expect(contrast(t.colors.bg, o[token]!) >= min, `${t.name}: ${token} ${o[token]} on ${t.colors.bg}`).toBe(true)
    }
    const a = toAccent(t)
    expect(contrast(t.colors.bg, a.text) >= TEXT_CONTRAST, `${t.name}: accent text`).toBe(true)
    for (const hex of [a.accent, a.accent2, a.muted]) expect(contrast(t.colors.bg, hex) >= ROLE_CONTRAST, `${t.name}: accent ${hex}`).toBe(true)
    expect(contrast(t.colors.bg, a.subtle) >= LIGHT_SUBTLE_CONTRAST, `${t.name}: accent subtle`).toBe(true)
  }
  const palette = light.find(t => contrast(t.colors.bg, t.colors.fg) >= TEXT_CONTRAST && contrast(t.colors.bg, t.colors.subtle) < LIGHT_SUBTLE_CONTRAST)!
  const adjusted = toClaudeTheme(palette).overrides
  expect(adjusted.text).toBe(palette.colors.fg)
  expect(adjusted.subtle).not.toBe(palette.colors.subtle)
})

test('dark themes keep readable palette colors and lift faint ones on bg and user message surfaces', async () => {
  for (const t of THEMES.filter(t => t.dark)) {
    const o = toClaudeTheme(t).overrides
    expect(contrast(t.colors.bg, o.text!), `${t.name}: text`).toBeGreaterThanOrEqual(DARK_TEXT_CONTRAST)
    expect(contrast(t.colors.bg, o.subtle!), `${t.name}: subtle`).toBeGreaterThanOrEqual(DARK_SUBTLE_CONTRAST)
    for (const key of ['claude', 'inactive', 'warning', 'planMode', 'suggestion', 'permission', 'autoAccept', 'bashBorder'] as const) {
      expect(contrast(t.colors.bg, o[key]!), `${t.name}: ${key} on bg`).toBeGreaterThanOrEqual(DARK_ROLE_CONTRAST)
      expect(contrast(o.userMessageBackground!, o[key]!), `${t.name}: ${key} on userBg`).toBeGreaterThanOrEqual(3.25)
    }
    expect(contrast(o.selectionBg!, o.text!), `${t.name}: selectionBg`).toBeGreaterThanOrEqual(ROLE_CONTRAST)
    expect(contrast(t.colors.bg, o.promptBorder!), `${t.name}: promptBorder`).toBeGreaterThanOrEqual(DARK_BORDER_CONTRAST)
  }
})

test('readableOn keeps a passing color and moves a faint one away from the background', async () => {
  expect(readableOn('#fbf0ff', '#4D4D4A', 7)).toBe('#4D4D4A')
  expect(contrast('#fbf0ff', readableOn('#fbf0ff', '#aaaaaa', 3.5))).toBeGreaterThanOrEqual(3.5)
  expect(luminance(readableOn('#fbf0ff', '#aaaaaa', 3.5))).toBeLessThan(luminance('#aaaaaa'))
  expect(luminance(readableOn('#282A36', '#44475A', 4.5))).toBeGreaterThan(luminance('#44475A'))
})

test('inkOn keeps an ink that reads and ends at black or white on a mid-tone surface', () => {
  expect(inkOn('#282A36', '#F8F8F2')).toBe('#F8F8F2')
  // Neither a lighter nor a darker step of a light ink reaches the ratio on a mid-tone selection: the better end wins.
  expect(inkOn('#A277FF', '#edecee')).toBe('#000000')
  expect(contrast('#A277FF', inkOn('#A277FF', '#edecee'))).toBeGreaterThanOrEqual(ROLE_CONTRAST)
  // A surface as light as the ink darkens the ink instead of leaving it invisible.
  expect(inkOn('#FFFFFF', '#FFFFFF')).not.toBe('#FFFFFF')
  expect(contrast('#FFFFFF', inkOn('#FFFFFF', '#FFFFFF'))).toBeGreaterThanOrEqual(ROLE_CONTRAST)
})

test('a light theme darkens every terminal color until it reads on its background', () => {
  const names = [...ANSI, ...ANSI.map(n => `bright${n[0]!.toUpperCase()}${n.slice(1)}`)]
  for (const t of THEMES.filter(t => !t.dark)) {
    const scheme = toWtScheme(t)
    const text = readableOn(t.colors.bg, t.colors.fg, ROLE_CONTRAST, false).toUpperCase()
    expect(scheme.foreground, t.name).toBe(text)
    expect(scheme.white, t.name).toBe(text)
    expect(scheme.brightWhite, t.name).toBe(text)
    for (const n of names) {
      expect(contrast(scheme.background!, scheme[n]!), `${t.name}: ${n} ${scheme[n]}`).toBeGreaterThanOrEqual(TERMINAL_CONTRAST)
      expect(scheme[n]!.toLowerCase(), `${t.name}: ${n}`).not.toBe(scheme.background!.toLowerCase())
    }
    // The cursor, the prompt border and the meter fill are drawn on the background; a selection keeps the text on it.
    expect(contrast(scheme.background!, scheme.cursorColor!), `${t.name}: cursor`).toBeGreaterThanOrEqual(TERMINAL_CONTRAST)
    const o = toClaudeTheme(t).overrides
    expect(contrast(t.colors.bg, o.promptBorder!), `${t.name}: promptBorder`).toBeGreaterThanOrEqual(TERMINAL_CONTRAST)
    expect(contrast(t.colors.bg, o.rate_limit_fill!), `${t.name}: rate_limit_fill`).toBeGreaterThanOrEqual(TERMINAL_CONTRAST)
    expect(contrast(o.selectionBg!, o.text!), `${t.name}: selectionBg`).toBeGreaterThanOrEqual(ROLE_CONTRAST)
  }
  // A light theme whose palette black is a background tint prints black as its text color instead.
  const tinted = THEMES.find(t => !t.dark && t.ansi && contrast(t.colors.bg, t.ansi.black) < TERMINAL_CONTRAST)!
  expect(toWtScheme(tinted).black).toBe(readableOn(tinted.colors.bg, tinted.colors.fg, ROLE_CONTRAST, false).toUpperCase())
})

test('the text on the cursor and on a selection reads there, in every terminal file', () => {
  for (const t of THEMES) {
    const scheme = toWtScheme(t)
    const cursorText = inkOn(scheme.cursorColor!, scheme.background!).toLowerCase()
    const selectedText = inkOn(scheme.selectionBackground!, scheme.foreground!).toLowerCase()
    expect(contrast(scheme.cursorColor!, cursorText), `${t.name}: cursor text`).toBeGreaterThanOrEqual(ROLE_CONTRAST)
    expect(contrast(scheme.selectionBackground!, selectedText), `${t.name}: selected text`).toBeGreaterThanOrEqual(ROLE_CONTRAST)
    expect(toGhosttyTheme(t), t.name).toContain(`cursor-text = ${cursorText}`)
    expect(toGhosttyTheme(t), t.name).toContain(`selection-foreground = ${selectedText}`)
    expect(toKittyTheme(t), t.name).toContain(`cursor_text_color ${cursorText}`)
    expect(toKittyTheme(t), t.name).toContain(`selection_foreground ${selectedText}`)
    expect(toAlacrittyTheme(t), t.name).toContain(`text = "${cursorText}"`)
    expect(toAlacrittyTheme(t), t.name).toContain(`text = "${selectedText}"`)
  }
  // A selection as light as the text is the case the ink exists for.
  expect(toWtScheme(THEMES.find(t => t.slug === 'high-contrast')!).selectionBackground).toBe('#FFFFFF')
})

test('the credited light palettes carry their own colors', () => {
  const own = (slug: string) => THEMES.find(t => t.slug === slug)!
  // The slots that held another color of the palette, or a color the palette does not have.
  expect(own('catppuccin-latte').colors).toMatchObject({ cyan: '#179299', magenta: '#ea76cb', subtle: '#acb0be', widget: '#e6e9ef' })
  expect(own('gruvbox-light').colors).toMatchObject({ red: '#cc241d', green: '#98971a', yellow: '#d79921', blue: '#458588', magenta: '#b16286', cyan: '#689d6a', subtle: '#a89984' })
  expect(own('ayu-light').colors).toMatchObject({ red: '#f07171', error: '#e65050', cyan: '#4cbf99', func: '#eba400', cls: '#22a4e6', constant: '#a37acc' })
  expect(own('flexoki-light').colors).toMatchObject({ blue: '#205ea6' })
  expect(own('rose-pine-dawn').colors).toMatchObject({ fg: '#575279', subtle: '#797593', cyan: '#d7827e' })
  expect(own('everforest-light').colors).toMatchObject({ yellow: '#dfa000', blue: '#3a94c5', magenta: '#df69ba', subtle: '#829181' })
  expect(own('solarized-light').colors).toMatchObject({ blue: '#268bd2', subtle: '#93a1a1' })
  expect(own('github-light').colors).toMatchObject({ subtle: '#818b98' })
  expect(own('cute-pink-light').colors).toMatchObject({ cyan: '#0598bc' })
  // The palettes that ship a terminal palette of their own bring all 16 colors.
  const names = [...ANSI, ...ANSI.map(n => `bright${n[0]!.toUpperCase()}${n.slice(1)}`)].sort()
  for (const slug of ['catppuccin-latte', 'gruvbox-light', 'ayu-light', 'flexoki-light', 'rose-pine-dawn', 'cute-pink-light']) {
    expect(Object.keys(own(slug).ansi ?? {}).sort(), slug).toEqual(names)
  }
})

/** The palettes taken from Doki Theme, whose upstream stores a pink as red and a red as magenta. */
const DOKI = `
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
`.trim().split(/\s+/)

test('every theme names its own terminal colors, and each slot in the corrected palettes has the hue of its name', () => {
  const hue = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
    const max = Math.max(r, g, b)
    const d = max - Math.min(r, g, b)
    return ((max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360
  }
  // No theme may fall back to syntax colors, where a "blue" can be orange.
  expect(THEMES.filter(t => !t.ansi).map(t => t.slug)).toEqual([])
  expect(DOKI.length).toBe(88)
  // Doki's own blue is a violet-blue (#9b6bdf, light #5c358d), so blue reaches 275.
  const ranges = { red: [340, 20], green: [85, 170], yellow: [20, 75], blue: [185, 275], purple: [255, 340], cyan: [160, 210] } as const
  const others = ['amoled', 'aura', 'carbonfox', 'default', 'high-contrast', 'high-contrast-light', 'lucent-orng', 'matrix', 'mercury', 'mint-fizz', 'oc-2', 'orng']
  // These palettes have pinker reds, or an orange as yellow, upstream.
  const own: Record<string, Partial<Record<keyof typeof ranges, readonly [number, number]>>> = {
    mercury: { yellow: [15, 75] },
    'mint-fizz': { red: [330, 20] },
  }
  for (const slug of [...DOKI, ...others]) {
    const w = toWtScheme(THEMES.find(t => t.slug === slug)!) as unknown as Record<string, string>
    for (const [name, range] of Object.entries(ranges) as [keyof typeof ranges, readonly [number, number]][]) {
      const [from, to] = own[slug]?.[name] ?? range
      for (const key of [name, `bright${name[0]!.toUpperCase()}${name.slice(1)}`]) {
        const h = hue(w[key]!)
        expect(from > to ? h >= from || h <= to : h >= from && h <= to, `${slug}: ${key} ${w[key]} hue ${Math.round(h)}`).toBe(true)
      }
    }
  }
})

test('theme files made before the terminal colors were corrected are still recognized, and edited ones are not', () => {
  const before = (slug: string, colors: Partial<(typeof THEMES)[number]['colors']>): (typeof THEMES)[number] => {
    const t = THEMES.find(x => x.slug === slug)!
    return { ...t, ansi: undefined, colors: { ...t.colors, ...colors } }
  }
  const old = [
    before('almond-fog', { red: '#E356A7', green: '#42E66C', yellow: '#EFA554', blue: '#9B6BDF', magenta: '#E64747', cyan: '#75D7EC' }),
    before('coral-mist', { red: '#E356A7', green: '#38B85C', yellow: '#EFA554', blue: '#9B6BDF', magenta: '#E64747', cyan: '#75D7EC' }),
    before('lucent-orng', { blue: '#56b6c2', magenta: '#3d2521', cyan: '#56b6c2' }),
  ]
  for (const t of old) {
    for (const [text, owned] of [[formatAgyTheme(t), isThemmeyAgyTheme], [formatMcodeTheme(t), isThemmeyMcodeTheme], [toCodexTheme(t), isThemmeyCodexTheme]] as [string, (text: string) => boolean][]) {
      expect(owned(text), t.slug).toBe(true)
      const at = text.lastIndexOf('#')
      expect(owned(text.slice(0, at) + '#123456' + text.slice(at + 7)), `${t.slug} edited`).toBe(false)
    }
  }
})

test('well-known palettes show their own blue, magenta and yellow in the terminal, not a syntax color', () => {
  const hue = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
    const max = Math.max(r, g, b)
    const d = max - Math.min(r, g, b)
    return ((max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360
  }
  const within = (hex: string, from: number, to: number, what: string) => {
    expect(hue(hex), `${what} ${hex}`).toBeGreaterThanOrEqual(from)
    expect(hue(hex), `${what} ${hex}`).toBeLessThanOrEqual(to)
  }
  for (const slug of [
    'everforest', 'everforest-light', 'catppuccin', 'catppuccin-frappe', 'catppuccin-macchiato', 'dracula', 'flexoki',
    'github', 'github-light', 'kanagawa', 'night-owl', 'nord', 'one-dark', 'one-dark-pro', 'opencode', 'solarized',
    'solarized-light', 'tokyo-night', 'vercel', 'ayu', 'cobalt2', 'material', 'palenight', 'synthwave-84',
  ]) {
    const s = toWtScheme(THEMES.find(t => t.slug === slug)!)
    within(s.blue!, 170, 275, `${slug} blue`)
    within(s.brightBlue!, 170, 275, `${slug} brightBlue`)
    within(s.purple!, 250, 345, `${slug} purple`)
    // Night Owl's own yellow is a yellow-green (#addb67).
    within(s.yellow!, 25, slug === 'night-owl' ? 85 : 70, `${slug} yellow`)
    within(s.brightYellow!, 20, 70, `${slug} brightYellow`)
  }
  // Upstream Osaka Jade prints yellow as a second green; warnings must not look like success.
  within(toWtScheme(THEMES.find(t => t.slug === 'osaka-jade')!).yellow!, 25, 70, 'osaka-jade yellow')
  expect(toHerdrColors(THEMES.find(t => t.slug === 'everforest-light')!).accent).toBe('#738301')
})

test('every Windows Terminal scheme has the 16 ansi colors', async () => {
  for (const t of THEMES) {
    const scheme = toWtScheme(t)
    const names = [...ANSI, ...ANSI.map(n => `bright${n[0]!.toUpperCase()}${n.slice(1)}`)]
    expect(names).toHaveLength(16)
    for (const n of names) expect(scheme[n], `${t.name}: ${n}`).toMatch(/^#[0-9A-F]{6}$/)
    expect(scheme.name).toBe(`Themmey ${t.label}`)
    const text = readableOn(t.colors.bg, t.colors.fg, t.dark ? DARK_TEXT_CONTRAST : ROLE_CONTRAST, t.dark).toUpperCase()
    if (t.ansi) for (const [key, hex] of Object.entries(t.ansi)) {
      // Light themes print plain text in ANSI white and keep black readable; dark themes preserve ANSI black
      // and lift any low-contrast slot (e.g. blue `#0000AA` on QBasic `#0000AA`) in the theme's polarity.
      if (!t.dark && (key === 'white' || key === 'brightWhite')) expect(scheme[key], `${t.label}: ${key}`).toBe(text)
      else if (!t.dark && key === 'black' && contrast(t.colors.bg, hex) < TERMINAL_CONTRAST) expect(scheme[key], `${t.label}: black`).toBe(text)
      else if (t.dark && key === 'black') expect(scheme[key], `${t.label}: black`).toBe(hex.toUpperCase())
      else {
        const min = key === 'brightBlack' ? (t.dark ? DARK_SUBTLE_CONTRAST : LIGHT_SUBTLE_CONTRAST) : TERMINAL_CONTRAST
        expect(scheme[key], `${t.label}: ${key}`).toBe(readableOn(t.colors.bg, hex, min, t.dark).toUpperCase())
        expect(contrast(scheme.background!, scheme[key]!), `${t.label}: ${key} contrast`).toBeGreaterThanOrEqual(min)
      }
    }
    if (!t.dark) {
      expect(scheme.foreground).toBe(text)
      expect(scheme.white).toBe(text)
      expect(scheme.brightWhite).toBe(text)
    }
  }
})

test('accent record and its file fallback', async () => {
  expect(DEFAULT_ACCENT).toEqual({
    name: fallback.label, dark: true, accent: '#e594bf', accent2: '#a1e9ff',
    muted: '#ab7b9d', text: '#F8F8F2', subtle: '#666879',
  })
  expect(toAccent(fallback)).toEqual(DEFAULT_ACCENT)
  expect(parseAccent(undefined)).toEqual(DEFAULT_ACCENT)
  expect(parseAccent('{bad json')).toEqual(DEFAULT_ACCENT)
  expect(parseAccent(JSON.stringify(toAccent(dark))).name).toBe(dark.label)
  expect(parseAccent('{"accent":"pink"}').accent).toBe(DEFAULT_ACCENT.accent)
})

test('findTheme resolves slugs, labels, row names, preferences and slug prefixes', () => {
  for (const theme of THEMES) {
    expect(findTheme(theme.slug)).toBe(theme)
    expect(findTheme(theme.label)).toBe(theme)
    expect(findTheme(preferenceOf(theme).toUpperCase())).toBe(theme)
    expect(findTheme(`THEMMEY: ${theme.label.replaceAll(' ', ' / ')}`)).toBe(theme)
    const sameName = THEMES.find(other => other.dark && other.name === theme.name)
    expect(findTheme(theme.name)).toBe(sameName ?? theme)
  }
  const shared = THEMES.find(t => !t.dark && THEMES.some(other => other.dark && other.name === t.name))!
  expect(findTheme(shared.name)?.dark).toBe(true)
  expect(findTheme(`${shared.name} light`)).toBe(shared)
  const partial = THEMES.find(t => THEMES.filter(other => other.slug.startsWith(t.slug.slice(0, -1))).length === 1)!
  expect(findTheme(partial.slug.slice(0, -1))).toBe(partial)
  expect(findTheme('nope-not-a-theme')).toBeUndefined()
  expect(findTheme('  ')).toBeUndefined()
})

test('list order is dark first, and the window keeps the highlight inside', async () => {
  const list = ordered()
  expect(list[0]!.dark).toBe(true)
  expect(list[list.length - 1]!.dark).toBe(false)
  let previous = list[0]!
  for (const theme of list.slice(1)) {
    expect(previous.dark || !theme.dark).toBe(true)
    if (theme.dark === previous.dark) expect(previous.name.localeCompare(theme.name)).toBeLessThanOrEqual(0)
    previous = theme
  }
  expect(windowStart(0, 90, 10)).toBe(0)
  expect(windowStart(89, 90, 10)).toBe(80)
  expect(windowStart(50, 90, 10)).toBe(45)
  expect(windowStart(5, 8, 10)).toBe(0)
})

test('settings updates change only what they should', async () => {
  const wt = JSON.stringify({
    schemes: [{ name: schemeName, background: '#000000' }, { name: 'Tango Light' }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: fallbackName, name: 'Windows PowerShell' }] },
    keep: 1,
  })
  const next = JSON.parse(updateWtSettings(wt, toWtScheme(dark)))
  expect(next.keep).toBe(1)
  expect(next.schemes).toHaveLength(2)
  expect(next.schemes.find((s: { name: string }) => s.name === schemeName).background).toBe(dark.colors.bg.toUpperCase())
  expect(next.profiles.list[0].colorScheme).toBe(schemeName)
  expect(() => updateWtSettings(JSON.stringify({ profiles: { list: [] } }), toWtScheme(fallback))).toThrow('not found')

  // Dangling scheme names (deleted schemes) are repointed; built-in and existing names are kept.
  const dangling = JSON.parse(updateWtSettings(JSON.stringify({
    schemes: [{ name: 'Mine' }],
    profiles: {
      defaults: { colorScheme: 'Doki Konata' },
      list: [
        { name: 'Windows PowerShell', guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}' },
        { name: 'cmd', colorScheme: 'IBM 5153' },
        { name: 'b', colorScheme: { light: 'Mine', dark: 'Gone' } },
      ],
    },
  }), toWtScheme(dark)))
  expect(dangling.profiles.defaults.colorScheme).toBe(schemeName)
  expect(dangling.profiles.list[1].colorScheme).toBe('IBM 5153')
  expect(dangling.profiles.list[2].colorScheme).toEqual({ light: 'Mine', dark: schemeName })

  // The profile: the tab's WT_PROFILE_ID first, then defaultProfile (a guid or a name), then Windows PowerShell.
  const three = JSON.stringify({
    defaultProfile: 'Command Prompt',
    profiles: {
      list: [
        { guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', name: 'Windows PowerShell' },
        { guid: '{0caa0dad-35be-5f56-a8ff-afceeeaa6101}', name: 'Command Prompt' },
        { guid: '{574e775e-4f2a-5b96-ac1e-a2962a402336}', name: 'PowerShell' },
      ],
    },
  })
  const schemeOf = (text: string) => (JSON.parse(text) as { profiles: { list: Array<{ colorScheme?: string }> } }).profiles.list.map(p => p.colorScheme)
  expect(schemeOf(updateWtSettings(three, toWtScheme(fallback), '{574E775E-4F2A-5B96-AC1E-A2962A402336}'))).toEqual([undefined, undefined, fallbackName])
  expect(schemeOf(updateWtSettings(three, toWtScheme(fallback), '{not-in-the-list}'))).toEqual([undefined, fallbackName, undefined])
  expect(schemeOf(updateWtSettings(three.replace('Command Prompt"', 'Gone"'), toWtScheme(fallback)))).toEqual([fallbackName, undefined, undefined])

  const settings = JSON.parse(updateClaudeSettings(JSON.stringify({ env: { A: '1' }, theme: pref }), nextPref))
  expect(settings).toEqual({ env: { A: '1' }, theme: nextPref })
})

test('settings.json keeps its CRLF and gets a one-line diff', async () => {
  const before = `{\r\n  "env": {\r\n    "theme": "nested-stays"\r\n  },\r\n  "theme": "${pref}",\r\n  "model": "opus"\r\n}`
  const after = updateClaudeSettings(before, nextPref)
  expect(after).toBe(before.replace(JSON.stringify(pref), JSON.stringify(nextPref)))
  // No top-level line to edit: a full rewrite, still CRLF, still no final newline.
  const compact = '{"a":1}\r\n'
  expect(updateClaudeSettings(compact, pref)).toBe(`{\r\n  "a": 1,\r\n  "theme": "${pref}"\r\n}\r\n`)
  expect(matchStyle('{\n}', '{\n  "a": 1\n}\n')).toBe('{\n  "a": 1\n}')
})

test('status line slug: the preference name in safe characters', async () => {
  expect(statusLineSlug(fallback)).toBe(pref.slice('custom:'.length))
  for (const theme of ordered()) expect(statusLineSlug(theme)).toMatch(/^[a-z0-9][a-z0-9-]*$/)
})

test('status line --theme: only that argument changes, in place, and only when the command has one', async () => {
  const cmd = 'node C:/x/statusline-usage.mjs'
  const before = `{\r\n  "hooks": { "Stop": [{ "command": "${cmd} --theme ${statusLineSlug(fallback)}" }] },\r\n  "statusLine": {\r\n    "type": "command",\r\n    "command": "${cmd} --theme ${statusLineSlug(fallback)}",\r\n    "padding": 0\r\n  },\r\n  "theme": "custom:themmey"\r\n}\r\n`
  const after = updateStatusLineTheme(before, statusLineSlug(dark))
  // One line changes; the same text in another key, CRLF and the final newline stay.
  expect(after).toBe(before.replace(`"command": "${cmd} --theme ${statusLineSlug(fallback)}",`, `"command": "${cmd} --theme ${statusLineSlug(dark)}",`))
  expect(JSON.parse(after!).hooks.Stop[0].command).toBe(`${cmd} --theme ${statusLineSlug(fallback)}`)
  // Same theme: no write.
  expect(updateStatusLineTheme(after!, statusLineSlug(dark))).toBeUndefined()
  // `--theme=name` form.
  expect(JSON.parse(updateStatusLineTheme(`{"statusLine":{"command":"${cmd} --theme=a"}}`, 'b')!).statusLine.command).toBe(`${cmd} --theme=b`)
  // No --theme argument, no statusLine, not JSON, an unsafe slug: nothing changes.
  expect(updateStatusLineTheme(`{"statusLine":{"type":"command","command":"${cmd}"}}`, statusLineSlug(dark))).toBeUndefined()
  expect(updateStatusLineTheme('{"theme":"x"}', statusLineSlug(dark))).toBeUndefined()
  expect(updateStatusLineTheme('{ not json', statusLineSlug(dark))).toBeUndefined()
  expect(updateStatusLineTheme(before, 'a; rm -rf')).toBeUndefined()
})

test('swatch strip is a valid 2-row raster', async () => {
  const strip = swatchCells(fallback, 2)
  expect(strip.columns).toBe(16)
  expect(strip.rows).toBe(2)
  expect(atob(strip.cells).length).toBe(16 * 2 * 12)
})

test('the live file holds the same colors, and its name finds the theme again', async () => {
  expect(LIVE_PREFERENCE).toBe('custom:themmey')
  expect(slugOfPreference('custom:other')).toBe('')
  expect(slugOfPreference(LIVE_PREFERENCE)).toBe('')
  for (const theme of THEMES) {
    expect(preferenceOf(theme)).toBe(`custom:themmey-${theme.slug}`)
    expect(slugOfPreference(preferenceOf(theme))).toBe(theme.slug)
    const own = toClaudeTheme(theme)
    const live = toLiveTheme(theme)
    expect(live.name).toBe(`${own.name} (picker)`)
    expect(live.base).toBe(own.base)
    expect(live.overrides).toEqual(own.overrides)
    expect(slugOfLiveTheme(JSON.stringify(live, null, 2) + '\n')).toBe(theme.slug)
  }
  // Each name is used once, so the name in the live file names one theme.
  expect(new Set(THEMES.map(t => toLiveTheme(t).name)).size).toBe(THEMES.length)
  expect(slugOfLiveTheme(undefined)).toBe('')
  expect(slugOfLiveTheme('{bad json')).toBe('')
  expect(slugOfLiveTheme(JSON.stringify(toClaudeTheme(fallback)))).toBe('')
})

test('Warp settings.toml points at the other theme file each pick and keeps the other lines', () => {
  const toml = '[appearance]\n\n[appearance.themes]\nsystem_theme = true\ntheme = "Dark"\n\n[appearance.text]\nfont_size = 12.0\n'
  expect(nextWarpFile(toml)).toBe(WARP_FILES[0])
  const once = updateWarpSettings(toml, WARP_FILES[0], `Themmey: ${fallback.label}`)
  expect(once).toBe(
    '[appearance]\n\n[appearance.themes]\nsystem_theme = false\n' +
      `theme = { custom = { name = "Themmey: ${fallback.label}", path = "themmey-a.yaml" } }\n\n[appearance.text]\nfont_size = 12.0\n`,
  )
  expect(nextWarpFile(once)).toBe(WARP_FILES[1])
  expect(updateWarpSettings(updateWarpSettings(once, WARP_FILES[1], 'X'), WARP_FILES[0], `Themmey: ${fallback.label}`)).toBe(once)
  expect(updateWarpSettings(undefined, WARP_FILES[0], 'Y')).toContain('[appearance.themes]\nsystem_theme = false\ntheme = ')
})

test('a TOML table header with spaces or a comment after it is still the table: Warp and Herdr keep one of each', () => {
  expect(tomlTable('[appearance.themes] # mine')).toBe('appearance.themes')
  expect(tomlTable('  [ theme . custom ]  ')).toBe('theme.custom')
  expect(tomlTable('[[profiles]] # a list')).toBe('profiles')
  expect(tomlTable('theme = ["a"]')).toBeUndefined()
  expect(tomlTable('# [theme]')).toBeUndefined()
  const count = (text: string, header: string) => text.split('\n').filter(line => tomlTable(line) === header).length
  const warp = updateWarpSettings('[appearance.themes] # mine\ntheme = "Dark"\nopacity = 90\n[[tabs]] # kept\nname = "a"\n', WARP_FILES[0], 'X')
  expect(count(warp, 'appearance.themes')).toBe(1)
  expect(warp).toContain('[appearance.themes] # mine\nsystem_theme = false\ntheme = { custom = ')
  expect(warp).not.toContain('theme = "Dark"')
  expect(warp).toContain('opacity = 90\n\n[[tabs]] # kept\nname = "a"\n')
  const herdr = updateHerdrTuiConfig('a = 1\n[theme] # mine\nname = "old"\n[theme.custom]   # colors\ntext = "#000000"\n[[panes]] # kept\nb = 2\n', fallback)
  expect(count(herdr, 'theme')).toBe(1)
  expect(count(herdr, 'theme.custom')).toBe(1)
  expect(herdr).not.toContain('name = "old"')
  expect(herdr).not.toContain('text = "#000000"')
  expect(herdr).toContain('a = 1\n[[panes]] # kept\nb = 2\n\n[theme]\n')
  expect(updateHerdrTuiConfig(herdr, fallback)).toBe(herdr)
})

test('the Warp theme is named after the pick and has the 16 terminal colors of the Windows Terminal scheme', () => {
  for (const t of THEMES) {
    const yaml = toWarpTheme(t)
    const wt = toWtScheme(t)
    expect(yaml).toContain(`name: "Themmey: ${t.label}"\n`)
    expect(yaml).toContain(`background: '${wt.background}'`)
    expect(yaml).toContain(`details: ${t.dark ? 'darker' : 'lighter'}`)
    expect(yaml).toContain(`    magenta: '${wt.purple}'`)
    expect(yaml).toContain(`    white: '${wt.brightWhite}'`)
    expect(yaml.match(/^ {4}\w+: '#[0-9A-F]{6}'$/gm)).toHaveLength(16)
  }
})

test('Herdr gets every UI color, the 16 terminal colors and the matching appearance; other settings stay', () => {
  for (const t of THEMES) {
    const colors = toHerdrColors(t)
    const wt = toWtScheme(t)
    expect(Object.keys(colors)).toHaveLength(34)
    for (const hex of Object.values(colors)) expect(hex).toMatch(/^#[0-9a-f]{6}$/)
    expect(colors.background).toBe(wt.background!.toLowerCase())
    expect(colors.ansi5).toBe(wt.purple!.toLowerCase())
    expect(colors.ansi15).toBe(wt.brightWhite!.toLowerCase())
    const file = JSON.parse(toHerdrTheme(t))
    expect(file.ansi).toHaveLength(16)
    expect(file.colors.chrome).toBe(colors.chrome)
    const panels = { canvas: 'frame', border: 'border', hover: 'hover', input: 'input', popover: 'popup', raised: 'button' } as const
    for (const [key, field] of Object.entries(panels)) {
      const hex = t.colors[field]
      if (hex) expect(colors[key]).toBe(hex.toLowerCase())
    }
    const next = JSON.parse(updateHerdrSettings('{"zoom":1,"colors":{"accent":"#000000"}}', t))
    expect(next).toMatchObject({ zoom: 1, theme: HERDR_THEME, appearance: t.dark ? 'dark' : 'light', colors })
  }
  expect(JSON.parse(updateHerdrSettings(undefined, fallback)).theme).toBe(HERDR_THEME)
})

test('Herdr shows a tab in every theme: bars stand apart from the background, and their rows and text stay clear', () => {
  expect(difference('#1b1b1b', '#1b1b1b')).toBe(0)
  expect(difference('#000000', '#0a0a0a')).toBeGreaterThanOrEqual(PANEL_MIN_STEP)
  expect(difference('#3a141d', '#37131b')).toBeLessThan(PANEL_MIN_STEP)
  let shaded = 0
  const moved = { selected: 0, raised: 0 }
  for (const t of THEMES) {
    const colors = toHerdrColors(t)
    const own = (t.colors.sidebar ?? t.colors.widget).toLowerCase()
    const step = difference(colors.background!, colors.chrome!)
    // A palette bar color that shows stays; one that does not gives way to a shade of the background.
    if (difference(colors.background!, own) >= PANEL_MIN_STEP) expect(colors.chrome).toBe(own)
    else {
      shaded++
      expect(step).toBeGreaterThanOrEqual(PANEL_STEP)
      expect(step).toBeLessThanOrEqual(PANEL_STEP * 3)
    }
    expect(step).toBeGreaterThanOrEqual(PANEL_MIN_STEP)
    expect(toHerdrTuiColors(t).sidebar_bg).toBe(colors.chrome)
    for (const row of ['hover', 'border', 'selected', 'raised'] as const) expect(difference(colors.chrome!, colors[row]!)).toBeGreaterThanOrEqual(PANEL_MIN_STEP)
    // The selected row and tab, and a button themmey shades itself, also show on the background; the terminal's
    // text selection and a palette's own button stay as the palette has them.
    expect(difference(colors.background!, colors.selected!)).toBeGreaterThanOrEqual(PANEL_MIN_STEP)
    if (!t.colors.button) expect(difference(colors.background!, colors.raised!)).toBeGreaterThanOrEqual(PANEL_MIN_STEP)
    else expect(colors.raised).toBe(t.colors.button.toLowerCase())
    expect(colors.selection).toBe(t.colors.selection.toLowerCase())
    const authored = { selected: t.colors.selection, raised: t.colors.button ?? lightness(t.colors.bg, t.dark ? 0.05 : -0.05) }
    expect(contrast(colors.selected!, colors.foreground!), `${t.label}: selected fg`).toBeGreaterThanOrEqual(ROLE_CONTRAST)
    for (const surf of [colors.background!, colors.chrome!, colors.popover!, colors.raised!, colors.hover!, colors.input!]) {
      expect(contrast(surf, colors.foreground!), `${t.label}: fg on ${surf}`).toBeGreaterThanOrEqual(ROLE_CONTRAST)
    }
    for (const row of ['selected', 'raised'] as const) {
      const was = authored[row].toLowerCase()
      if (colors[row] === was) continue
      moved[row]++
      // A row that moved was either too close to chrome/bg in ΔE or needed higher foreground contrast on `selected`.
      const lackedStep = Math.min(difference(colors.chrome!, was), difference(colors.background!, was)) < PANEL_MIN_STEP
      const lackedFgContrast = row === 'selected' && contrast(was, colors.foreground!) < ROLE_CONTRAST
      expect(lackedStep || lackedFgContrast, `${t.label}: ${row} moved unexpectedly`).toBe(true)
      if (lackedStep) expect(difference(colors.hover!, colors[row]!)).toBeGreaterThanOrEqual(PANEL_MIN_STEP)
      expect(contrast(colors[row]!, colors.foreground!)).toBeGreaterThanOrEqual(Math.min(ROW_TEXT_CONTRAST, contrast(was, colors.foreground!)))
    }
    expect(toHerdrTuiColors(t).active_row_bg).toBe(colors.raised)
    for (const on of [colors.background!, colors.chrome!, colors.popover!, colors.raised!, colors.hover!, colors.input!]) {
      expect(contrast(on, colors.muted!), `${t.label}: muted on ${on}`).toBeGreaterThanOrEqual(DARK_ROLE_CONTRAST)
      expect(contrast(on, colors.dim!), `${t.label}: dim on ${on}`).toBeGreaterThanOrEqual(3.0)
      expect(contrast(on, colors.accent!), `${t.label}: accent on ${on}`).toBeGreaterThanOrEqual(TERMINAL_CONTRAST)
    }
    if (isOsTheme(t)) {
      const wt = toWtScheme(t)
      expect(contrast(wt.background!, wt.brightBlack!), `${t.label}: WT brightBlack`).toBeGreaterThanOrEqual(3.0)
    }
  }
  // The palettes whose sidebar is the background color: about half of the pack.
  expect(shaded).toBe(88)
  expect(moved.raised).toBe(76)
  expect(moved.selected).toBeGreaterThanOrEqual(3)
  // A row that shows stays; one that does not moves away from the background, or toward it when no such step exists.
  expect(rowOn('#404040', ['#202020', '#101010'], [], '#ffffff', true)).toBe('#404040')
  expect(luminance(rowOn('#222222', ['#202020', '#101010'], [], '#ffffff', true))).toBeGreaterThan(luminance('#222222'))
  expect(luminance(rowOn('#fdfdfd', ['#ffffff'], [], '#000000', true))).toBeLessThan(luminance('#fdfdfd'))
  const cherry = toHerdrColors(THEMES.find(t => t.slug === 'cherry-jam')!)
  expect([cherry.background, cherry.chrome]).toEqual(['#1b1b1b', '#121212'])
  // Too near black to shade: the bar goes lighter.
  const blackCherry = toHerdrColors(THEMES.find(t => t.slug === 'black-cherry')!)
  expect(luminance(blackCherry.chrome!)).toBeGreaterThan(luminance(blackCherry.background!))
  expect(toHerdrColors(THEMES.find(t => t.slug === 'amoled')!).chrome).toBe('#0a0a0a')
})

test('authentic light-theme highlights stay off syntax tokens and Herdr never neon-shifts selected rows', () => {
  const expectedLightSelections: Record<string, string> = {
    'ayu-light': '#d7e4f6',
    'everforest-light': '#eaedc8',
    'flexoki-light': '#cecdc3',
    'github-light': '#b6e3ff',
    'gruvbox-light': '#d5c4a1',
    'rose-pine-dawn': '#dfdad9',
    'solarized-light': '#eee8d5',
  }
  const syntaxKeys = ['red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'accent', 'purple', 'func', 'constant', 'cls', 'bool', 'interface'] as const
  for (const [slug, hex] of Object.entries(expectedLightSelections)) {
    const t = THEMES.find(x => x.slug === slug)!
    expect(t.colors.selection.toLowerCase(), slug).toBe(hex)
    for (const k of syntaxKeys) {
      expect(t.colors.selection.toLowerCase(), `${slug} selection != ${k}`).not.toBe(t.colors[k].toLowerCase())
    }
    expect(difference(t.colors.bg, t.colors.selection), `${slug} visible on bg`).toBeGreaterThanOrEqual(4)
    expect(toHerdrColors(t).selected, `${slug} Herdr selected`).toBe(hex)
  }

  // When a theme's selection fails foreground contrast, Herdr blends toward the background instead of cranking HSL saturation.
  const sat = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2
    return max === min ? 0 : (max - min) / (l > 0.5 ? 2 - max - min : max + min)
  }
  for (const t of THEMES) {
    const colors = toHerdrColors(t)
    const orig = t.colors.selection.toLowerCase()
    if (colors.selected === orig) continue
    // A tint toward bg never jumps from a muted color into neon saturation.
    expect(sat(colors.selected!) - sat(orig), `${t.slug} selected saturation jump`).toBeLessThanOrEqual(0.2)
  }

  // Exact unmodified pre-fix v0.15.0 Codex and MCode files for Everforest Light still pass ownership checks for safe upgrades.
  const ef = THEMES.find(x => x.slug === 'everforest-light')!
  const efPrior = { ...ef, colors: { ...ef.colors, selection: '#8da101' } }
  expect(isThemmeyCodexTheme(toCodexTheme(efPrior))).toBe(true)
  expect(isThemmeyCodexTheme(toLegacyCodexTheme(efPrior))).toBe(true)
  expect(isThemmeyMcodeTheme(formatMcodeTheme(efPrior, 'light'))).toBe(true)
  expect(isThemmeyMcodeTheme(formatMcodeTheme(efPrior, 'light').replace('"userMessageBg": "#EAE8BD"', '"userMessageBg": "#FFFFFF"'))).toBe(false)
})

test('readableOn takes the direction it is given on a mid-tone background', () => {
  // Orange Jam's shaded bar is just under mid luminance; its text must still go darker, as on the light background.
  const orange = THEMES.find(t => t.slug === 'orange-jam')!
  const colors = toHerdrColors(orange)
  expect(luminance(colors.chrome!)).toBeLessThan(0.5)
  expect(luminance(colors.muted!)).toBeLessThan(luminance(colors.chrome!))
  expect(readableOn('#f09d6b', '#733d2c', 4.5, false)).not.toBe('#ffffff')
})

test('the Herdr terminal config is valid and readable for every theme, and rewriting it twice changes nothing', () => {
  for (const t of THEMES) {
    const colors = toHerdrTuiColors(t)
    expect(Object.keys(colors)).toHaveLength(19)
    for (const hex of Object.values(colors)) expect(hex).toMatch(/^#[0-9a-f]{6}$/)
    expect(contrast(colors.text!, colors.panel_bg!)).toBeGreaterThanOrEqual(4)
    expect(contrast(colors.text!, colors.sidebar_bg!)).toBeGreaterThanOrEqual(3.5)
    expect(contrast(colors.text!, colors.active_row_bg!)).toBeGreaterThanOrEqual(3.5)
    const once = updateHerdrTuiConfig('onboarding = false\n', t)
    expect(updateHerdrTuiConfig(once, t)).toBe(once)
    expect(once).toContain('onboarding = false')
  }
})

test('Orca gets a labeled mode and exactly 20 lowercase terminal colors', () => {
  for (const theme of THEMES) {
    const request = toOrcaRequest(theme)
    const scheme = toWtScheme(theme)
    expect(request.name).toBe(theme.label)
    expect(request.mode).toBe(theme.dark ? 'dark' : 'light')
    expect(Object.keys(request.terminal)).toHaveLength(20)
    const aliases: Record<string, string> = { cursorColor: 'cursor', purple: 'magenta', brightPurple: 'brightMagenta' }
    for (const [key, value] of Object.entries(scheme)) {
      if (key === 'name') continue
      expect(request.terminal[aliases[key] ?? key]).toBe(value.toLowerCase())
    }
  }
})

test('the Orca CLI is looked for in each PATH folder, in order', () => {
  expect(orcaCandidates('C:\\Windows\\system32;"E:\\Programs\\Orca\\bin\\"; ;C:/tools/')).toEqual([
    'C:/Windows/system32/orca.exe',
    'E:/Programs/Orca/bin/orca.exe',
    'C:/tools/orca.exe',
  ])
  expect(orcaCandidates(undefined)).toEqual([])
})

test('findTheme finds a name typed with or without its accents and marks', () => {
  const marked = THEMES.filter(t => /[^a-zA-Z0-9 ]/.test(t.label))
  expect(marked.length).toBeGreaterThan(0)
  for (const t of marked) {
    expect(findTheme(t.label), t.label).toBe(t)
    expect(findTheme(t.label.normalize('NFKD').replace(/\p{M}/gu, '')), t.label).toBe(t)
    expect(findTheme(t.label.toUpperCase()), t.label).toBe(t)
  }
})

test('findTheme folds an accent in a part of a name, typed as one letter or as a letter and a mark', () => {
  const list = [{ ...THEMES[0]!, name: 'Café Noir', label: 'Café Noir', slug: 'cafe-noir' }]
  for (const typed of ['café n', 'CAFÉ NOIR', 'café noir', 'cafe n']) expect(findTheme(typed, list), typed).toBe(list[0])
})

test('findTheme finds a label typed as one word, without spaces or marks', () => {
  for (const t of THEMES) {
    const joined = t.label.normalize('NFKD').replace(/[^a-zA-Z0-9]/g, '')
    expect(findTheme(joined), t.label).toBe(t)
  }
})

test('VS Code colors are readable and keep all 20 shared terminal colors for every palette', () => {
  const roles = [
    ['editor.foreground', 'editor.background', 7],
    ['editorLineNumber.foreground', 'editor.background', 2.5],
    ['tab.inactiveForeground', 'tab.inactiveBackground', 2.5],
    ['sideBar.foreground', 'sideBar.background', 4.5],
    ['sideBarSectionHeader.foreground', 'sideBarSectionHeader.background', 4.5],
    ['activityBar.foreground', 'activityBar.background', 4.5],
    ['activityBar.inactiveForeground', 'activityBar.background', 4.5],
    ['activityBarBadge.foreground', 'activityBarBadge.background', 4.5],
    ['titleBar.activeForeground', 'titleBar.activeBackground', 4.5],
    ['titleBar.inactiveForeground', 'titleBar.inactiveBackground', 4.5],
    ['statusBar.foreground', 'statusBar.background', 4.5],
    ['tab.activeForeground', 'tab.activeBackground', 4.5],
    ['panelTitle.activeForeground', 'panel.background', 4.5],
    ['input.foreground', 'input.background', 4.5],
    ['button.foreground', 'button.background', 4.5],
    ['list.activeSelectionForeground', 'list.activeSelectionBackground', 4.5],
  ] as const
  for (const theme of THEMES) {
    const colors = toVscodeColors(theme)
    const scheme = toWtScheme(theme)
    const expected: Record<string, string> = {
      'terminal.background': scheme.background!.toLowerCase(),
      'terminal.foreground': scheme.foreground!.toLowerCase(),
      'terminalCursor.foreground': scheme.cursorColor!.toLowerCase(),
      'terminal.selectionBackground': scheme.selectionBackground!.toLowerCase() + '80',
    }
    for (const [key, hex] of Object.entries(scheme)) {
      if (['name', 'background', 'foreground', 'cursorColor', 'selectionBackground'].includes(key)) continue
      const ansi = key.replace(/purple/i, 'Magenta').replace(/^bright(.)/, (_, ch: string) => 'Bright' + ch.toUpperCase())
      expected[`terminal.ansi${ansi[0]!.toUpperCase()}${ansi.slice(1)}`] = hex.toLowerCase()
    }
    expect(Object.fromEntries(Object.entries(colors).filter(([key]) => key.startsWith('terminal')))).toEqual(expected)
    for (const hex of Object.values(colors)) expect(hex).toMatch(/^#[0-9a-f]{6}([0-9a-f]{2})?$/)
    for (const [fg, bg, min] of roles) expect(contrast(colors[fg]!, colors[bg]!)).toBeGreaterThanOrEqual(min)

    const { textMateRules, ...tokens } = toVscodeTokenColors(theme)
    for (const [role, hex] of Object.entries(tokens)) {
      expect(hex).toMatch(/^#[0-9a-f]{6}$/)
      const min = role === 'variables' ? 7 : role === 'comments' ? 3.5 : 4.5
      expect(contrast(theme.colors.bg, hex)).toBeGreaterThanOrEqual(min)
    }
    expect(textMateRules.flatMap(rule => rule.scope)).toEqual([
      'constant.language', 'constant.Language', 'variable.other.property', 'support.type.property-name',
      'entity.name.type.interface', 'entity.name.tag', 'invalid',
    ])
    for (const rule of textMateRules) {
      expect(rule.settings.foreground).toMatch(/^#[0-9a-f]{6}$/)
      expect(contrast(theme.colors.bg, rule.settings.foreground)).toBeGreaterThanOrEqual(4.5)
    }
  }
})

test('the JSONC editor preserves surrounding text, user scopes, indents and line endings', () => {
  const light = THEMES.find(theme => !theme.dark)!
  for (const [eol, indent] of [['\r\n', '    '], ['\n', '  '], ['\n', '\t']] as const) {
    const unrelated = `${indent}"example": {"url": "https://example.test/*x*/", "escaped": "a\\\"//b", "list": [1, 2,],}, // keep me`
    const old = [
      '\uFEFF{  /* start */', unrelated, `${indent}"workbench.colorTheme": /* before */ "Mine" /* after */,`,
      `${indent}"workbench.colorCustomizations": {"[Other Theme]": {"editor.background":"#ababab"}, "editor.foreground": "#123456"},`,
      `${indent}"editor.tokenColorCustomizations": {"[Other Theme]": {"comments":"#abcdef"}},`,
      `${indent}// keep this too`, '}', '',
    ].join(eol)
    const dark = updateVscodeSettings(old, DEFAULT_THEME)
    expect(dark).toContain(unrelated + eol)
    expect(dark).toContain('/* before */ "Default Dark Modern" /* after */,')
    expect(dark).toContain(eol + indent + indent + JSON.stringify(VSCODE_DARK_SCOPE))
    expect(dark.endsWith(eol + indent + '// keep this too' + eol + '}' + eol)).toBe(true)
    expect(dark.charCodeAt(0)).toBe(0xfeff)
    if (eol === '\r\n') expect(dark.replace(/\r\n/g, '')).not.toContain('\n')
    const changed = parseJsonc(updateVscodeSettings(dark, light))
    expect(changed['workbench.colorTheme']).toBe('Default Light Modern')
    expect(changed['workbench.colorCustomizations']).toEqual({
      '[Other Theme]': { 'editor.background': '#ababab' },
      'editor.foreground': '#123456',
      [VSCODE_LIGHT_SCOPE]: toVscodeColors(light),
    })
    expect(changed['editor.tokenColorCustomizations']).toEqual({
      '[Other Theme]': { comments: '#abcdef' },
      [VSCODE_LIGHT_SCOPE]: toVscodeTokenColors(light),
    })
    const restored = updateVscodeSettings(updateVscodeSettings(dark, light), DEFAULT_THEME)
    expect(restored).toBe(dark)
  }
})

test('JSONC inserts missing keys around comments and trailing commas and rejects corrupt input', () => {
  for (const old of [undefined, ' ', '{}', '{ /* comment */ }', '{ "one": [1] /* end */ }', '{\n  "one": [1], // preserve\n}\n']) {
    const next = updateVscodeSettings(old, DEFAULT_THEME)
    expect(parseJsonc(next)['workbench.colorTheme']).toBe('Default Dark Modern')
    if (old?.includes('/*')) expect(next).toContain(old.includes('comment') ? '/* comment */' : '/* end */')
    if (old?.includes('//')) expect(next).toContain('"one": [1], // preserve')
    expect(updateVscodeSettings(next, DEFAULT_THEME)).toBe(next)
  }
  for (const bad of ['[]', 'null', '1', '"string"', '{', '{,}', '{"x": [,]}', '{"n": 1/* join */2}', '{} /* unfinished']) {
    expect(() => parseJsonc(bad)).toThrow()
    expect(() => updateVscodeSettings(bad, DEFAULT_THEME)).toThrow()
  }
})

test('Ghostty and Kitty use the shared terminal palette and preserve config comments and line endings', () => {
  const light = THEMES.find(theme => !theme.dark)!
  const scheme = toWtScheme(light)
  const ghostty = toGhosttyTheme(light)
  const kitty = toKittyTheme(light)
  expect(ghostty).toContain(`background = ${scheme.background!.toLowerCase()}\n`)
  expect(kitty).toContain(`background ${scheme.background!.toLowerCase()}\n`)
  expect(ghostty.match(/^palette = \d+=#[0-9a-f]{6}$/gm)).toHaveLength(16)
  expect(kitty.match(/^color\d+ #[0-9a-f]{6}$/gm)).toHaveLength(16)
  expect(ghostty).toContain(`palette = 15=${scheme.brightWhite!.toLowerCase()}`)
  expect(kitty).toContain(`color15 ${scheme.brightWhite!.toLowerCase()}`)
  const config = '# theme = keep\r\n  theme = old\r\nfont-size = 14\r\ntheme=duplicate\r\n# end'
  expect(updateGhosttyConfig(config)).toBe('# theme = keep\r\ntheme = themmey\r\nfont-size = 14\r\n# end')
  expect(updateGhosttyConfig('# keep\r\n')).toBe('# keep\r\ntheme = themmey\r\n')
  const prior = 'include themmey.conf\r\n# keep\r\ninclude other.conf\r\ncolor15 #aaaaaa\r\nfont_size 14'
  const updated = '# keep\r\ninclude other.conf\r\ncolor15 #aaaaaa\r\nfont_size 14\r\ninclude themmey.conf\r\n'
  expect(updateKittyConfig(prior)).toBe(updated)
  expect(updateKittyConfig(updated + '# end\r\nfont_size 16')).toBe(updated + '# end\r\nfont_size 16')
  expect(updateKittyConfig(undefined)).toBe('include themmey.conf\n')
})

test('Alacritty preserves bare root keys and adds an idempotent import to the correct table', () => {
  const path = '/home/alice/.config/alacritty/themmey.toml'
  const quoted = JSON.stringify(path)
  const cases = [
    ['', `[general]\nimport = [${quoted}]\n`],
    ['live_config_reload = true\n[window]\nopacity = 0.9\n', `live_config_reload = true\n[window]\nopacity = 0.9\n[general]\nimport = [${quoted}]\n`],
    ['[general] # keep\nworking_directory = "/tmp"\n[font]\nsize = 14\n', `[general] # keep\nimport = [${quoted}]\nworking_directory = "/tmp"\n[font]\nsize = 14\n`],
    ['[general]\nimport = ["a]#b.toml",] # keep\n', `[general]\nimport = ["a]#b.toml", ${quoted},] # keep\n`],
    ["import = ['old.toml']\n[font]\nsize = 14\n", `import = ['old.toml', ${quoted}]\n[font]\nsize = 14\n`],
    ['general.live_config_reload = true\n[font]\nsize = 14\n', `general.live_config_reload = true\ngeneral.import = [${quoted}]\n[font]\nsize = 14\n`],
    ['[general]\r\nimport = [\r\n  "old.toml" # keep ]\r\n]\r\n[font]\r\nsize = 14\r\n', `[general]\r\nimport = [\r\n  "old.toml", # keep ]\r\n  ${quoted},\r\n]\r\n[font]\r\nsize = 14\r\n`],
    ['message = """\n[general]\nimport = ["]"]\n"""\n[font]\nsize = 14\n', `message = """\n[general]\nimport = ["]"]\n"""\n[font]\nsize = 14\n[general]\nimport = [${quoted}]\n`],
  ]
  for (const [old, expected] of cases) {
    expect(updateAlacrittyConfig(old, path)).toBe(expected)
    expect(updateAlacrittyConfig(expected, path)).toBe(expected)
  }
  const scheme = toWtScheme(DEFAULT_THEME)
  const theme = toAlacrittyTheme(DEFAULT_THEME)
  expect(theme).toContain(`[colors.primary]\nbackground = "${scheme.background!.toLowerCase()}"`)
  expect(theme).toContain(`magenta = "${scheme.purple!.toLowerCase()}"`)
  expect(theme).toContain(`magenta = "${scheme.brightPurple!.toLowerCase()}"`)
  expect(theme.match(/^[a-z]+ = "#[0-9a-f]{6}"$/gm)).toHaveLength(22)
})

test('iTerm2 produces one stable sRGB dynamic profile with the full terminal palette', () => {
  const scheme = toWtScheme(DEFAULT_THEME)
  const { Profiles: [profile] } = JSON.parse(toItermDynamicProfile(DEFAULT_THEME))
  expect(profile.Name).toBe('Themmey')
  expect(profile.Guid).toBe('themmey-dynamic-profile')
  const names = ['black', 'red', 'green', 'yellow', 'blue', 'purple', 'cyan', 'white']
  const colors: Record<string, string> = {
    'Background Color': scheme.background!, 'Foreground Color': scheme.foreground!,
    'Cursor Color': scheme.cursorColor!, 'Cursor Text Color': inkOn(scheme.cursorColor!, scheme.background!),
    'Selection Color': scheme.selectionBackground!, 'Selected Text Color': inkOn(scheme.selectionBackground!, scheme.foreground!),
  }
  names.forEach((name, i) => {
    colors[`Ansi ${i} Color`] = scheme[name]!
    colors[`Ansi ${i + 8} Color`] = scheme[`bright${name[0]!.toUpperCase()}${name.slice(1)}`]!
  })
  for (const [name, hex] of Object.entries(colors)) {
    const [red, green, blue] = [1, 3, 5].map(i => Number((parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(6)))
    expect(profile[name]).toEqual({ 'Color Space': 'sRGB', 'Red Component': red, 'Green Component': green, 'Blue Component': blue })
  }
})

test('Warp and Orca recognize absolute POSIX paths', () => {
  for (const dir of ['/Users/alice/.warp/themes', '/home/alice/.local/share/warp-terminal/themes']) {
    expect(nextWarpFile(`theme = { custom = { path  = "${dir}/themmey-a.yaml" } }`)).toBe('themmey-b.yaml')
    expect(nextWarpFile(`theme = { custom = { path="${dir}/themmey-b.yaml" } }`)).toBe('themmey-a.yaml')
  }
  expect(orcaCandidates('/usr/local/bin:/opt/homebrew/bin')).toEqual(['/usr/local/bin/orca', '/opt/homebrew/bin/orca'])
})

test('agy status line: colors come from every theme, and only Themmey own statusLine entry is written', async () => {
  for (const t of THEMES) {
    const colors = toAgyColors(t)
    const { overrides } = toClaudeTheme(t)
    expect(Object.keys(colors).sort()).toEqual(['autoAccept', 'claude', 'inactive', 'planMode', 'text', 'warning'])
    for (const [key, hex] of Object.entries(colors)) {
      expect(hex, `${t.slug}.${key}`).toMatch(/^#[0-9a-f]{6}$/i)
      expect(hex).toBe(overrides[key])
    }
  }
  const cmd = 'node "C:/u/.claude/themmey/agy-statusline.mjs"'
  // No statusLine yet: added, other keys kept.
  const added = JSON.parse(updateAgySettings('{"model":"m"}', cmd)!)
  expect(added).toEqual({ model: 'm', statusLine: { type: 'command', command: cmd, enabled: true } })
  // Already ours: no write. Ours but turned off: it stays off, no write.
  expect(updateAgySettings(JSON.stringify(added), cmd)).toBeUndefined()
  expect(updateAgySettings(JSON.stringify({ statusLine: { type: 'command', command: cmd, enabled: false } }), cmd)).toBeUndefined()
  // Ours with an old home folder: the path is fixed, and off stays off.
  const moved = (line: object) => JSON.parse(updateAgySettings(JSON.stringify({ statusLine: line }), cmd)!).statusLine
  expect(moved({ command: 'node "D:/old/.claude/themmey/agy-statusline.mjs"' })).toEqual({ type: 'command', command: cmd, enabled: true })
  expect(moved({ command: 'node "D:\\old\\.claude\\themmey\\agy-statusline.mjs"', enabled: false })).toEqual({ type: 'command', command: cmd, enabled: false })
  // The person's own status line (also one with the same file name in another folder), bad JSON, a non-object: untouched.
  expect(updateAgySettings('{"statusLine":{"type":"command","command":"mine.exe"}}', cmd)).toBeUndefined()
  expect(updateAgySettings('{"statusLine":{"type":"command","command":"node D:/mine/agy-statusline.mjs","enabled":false}}', cmd)).toBeUndefined()
  // A longer file name in Themmey's folder is the person's too; Themmey's script with an argument after it is still Themmey's.
  expect(updateAgySettings('{"statusLine":{"type":"command","command":"node \\"C:/u/.claude/themmey/agy-statusline.mjs.backup\\""}}', cmd)).toBeUndefined()
  expect(updateAgySettings('{"statusLine":{"type":"command","command":"node C:/u/.claude/themmey/agy-statusline.mjs-old --x"}}', cmd)).toBeUndefined()
  expect(moved({ command: 'node D:/old/.claude/themmey/agy-statusline.mjs --flag' })).toEqual({ type: 'command', command: cmd, enabled: true })
  // A custom wrapper that only names Themmey's script as an argument is the person's, never Themmey's.
  expect(updateAgySettings(JSON.stringify({ statusLine: { type: 'command', command: 'python wrapper.py "C:/u/.claude/themmey/agy-statusline.mjs"' } }), cmd)).toBeUndefined()
  expect(updateAgySettings(JSON.stringify({ statusLine: { type: 'command', command: 'node "C:/u/wrapper.mjs" "C:/u/.claude/themmey/agy-statusline.mjs"' } }), cmd)).toBeUndefined()
  expect(updateAgySettings(JSON.stringify({ statusLine: { type: 'command', command: `bash -c 'node "C:/u/.claude/themmey/agy-statusline.mjs"'` } }), cmd)).toBeUndefined()
  // A different executable that only ends in "node", and a shell chain or pipe after the script, are the person's.
  expect(updateAgySettings(JSON.stringify({ statusLine: { type: 'command', command: '"/usr/local/bin/notnode" "C:/u/.claude/themmey/agy-statusline.mjs"' } }), cmd)).toBeUndefined()
  expect(updateAgySettings(JSON.stringify({ statusLine: { type: 'command', command: 'node "C:/u/.claude/themmey/agy-statusline.mjs" && printf custom' } }), cmd)).toBeUndefined()
  expect(updateAgySettings(JSON.stringify({ statusLine: { type: 'command', command: 'node "C:/u/.claude/themmey/agy-statusline.mjs" | tee custom.log' } }), cmd)).toBeUndefined()
  // A newline between tokens, an assignment prefix, and a semicolon inside either token are the person's.
  expect(updateAgySettings(JSON.stringify({ statusLine: { type: 'command', command: 'node\n"C:/u/.claude/themmey/agy-statusline.mjs"' } }), cmd)).toBeUndefined()
  expect(updateAgySettings(JSON.stringify({ statusLine: { type: 'command', command: 'FOO=/usr/bin/node "C:/u/.claude/themmey/agy-statusline.mjs"' } }), cmd)).toBeUndefined()
  expect(updateAgySettings(JSON.stringify({ statusLine: { type: 'command', command: 'foo;/bin/node "C:/u/.claude/themmey/agy-statusline.mjs"' } }), cmd)).toBeUndefined()
  expect(updateAgySettings(JSON.stringify({ statusLine: { type: 'command', command: 'node foo;C:/u/.claude/themmey/agy-statusline.mjs' } }), cmd)).toBeUndefined()
  // A quoted node path is still Themmey's, and its old home folder is fixed.
  expect(moved({ command: '"/usr/local/bin/node" "D:/old/.claude/themmey/agy-statusline.mjs"' })).toEqual({ type: 'command', command: cmd, enabled: true })
  // A quoted path may hold shell characters (a home folder like "Art & Design"): still Themmey's, fixed, and off stays off.
  expect(moved({ command: 'node "D:/Art & Design/.claude/themmey/agy-statusline.mjs"' })).toEqual({ type: 'command', command: cmd, enabled: true })
  expect(moved({ command: 'node "D:/Art & Design/.claude/themmey/agy-statusline.mjs"', enabled: false })).toEqual({ type: 'command', command: cmd, enabled: false })
  expect(moved({ command: 'node "D:/a;b/.claude/themmey/agy-statusline.mjs"' })).toEqual({ type: 'command', command: cmd, enabled: true })
  expect(updateAgySettings('not json', cmd)).toBeUndefined()
  expect(updateAgySettings('[]', cmd)).toBeUndefined()
})

test('toAgyTheme builds valid WCAG-readable native agy CLI themes for all 200 palettes and respects custom colorScheme', () => {
  const colorKeys = [
    'bg', 'fg', 'accent', 'border', 'userFg', 'agentFg', 'addFg', 'addBg', 'addWordBg',
    'removeFg', 'removeBg', 'removeWordBg', 'lineNumFg', 'toolFg', 'taskFg', 'errorFg',
    'warningFg', 'linkFg', 'mutedFg', 'dimFg', 'hoverBg', 'searchBg', 'searchActiveBg',
  ]
  const codeKeys = [
    'keyword', 'string', 'comment', 'number', 'type', 'func', 'atom',
    'variable', 'builtin', 'operator', 'meta', 'property', 'tag',
  ]
  const failures: string[] = []
  let contrastChecks = 0
  let stepChecks = 0
  const sortedColorKeys = [...colorKeys].sort()
  const sortedCodeKeys = [...codeKeys].sort()
  for (const t of THEMES) {
    const agy = toAgyTheme(t)
    if (agy.name !== AGY_THEME_NAME) failures.push(`${t.slug} name=${agy.name}`)
    if (agy.base !== (t.dark ? 'dark' : 'light')) failures.push(`${t.slug} base=${agy.base}`)
    if (agy.light !== !t.dark) failures.push(`${t.slug} light=${agy.light}`)
    if (agy.paintScreen !== false) failures.push(`${t.slug} paintScreen=${agy.paintScreen}`)
    if (JSON.stringify(Object.keys(agy.colors).sort()) !== JSON.stringify(sortedColorKeys)) failures.push(`${t.slug} color keys`)
    if (JSON.stringify(Object.keys(agy.code).sort()) !== JSON.stringify(sortedCodeKeys)) failures.push(`${t.slug} code keys`)
    for (const hex of [...Object.values(agy.colors), ...Object.values(agy.code)]) {
      if (!/^#[0-9a-f]{6}$/i.test(hex)) failures.push(`${t.slug} invalid hex ${hex}`)
    }
    const bg = agy.colors.bg!
    const claudeUserBg = toClaudeTheme(t).overrides.userMessageBackground!
    const uiSurfaces = [bg, agy.colors.hoverBg!, agy.colors.searchBg!, agy.colors.searchActiveBg!]
    const codeSurfaces = [bg, agy.colors.addBg!, agy.colors.addWordBg!, agy.colors.removeBg!, agy.colors.removeWordBg!, agy.colors.searchBg!, agy.colors.searchActiveBg!]
    const allSurfaces = [...uiSurfaces, agy.colors.addBg!, agy.colors.addWordBg!, agy.colors.removeBg!, agy.colors.removeWordBg!]

    contrastChecks++
    const userOnPromptBar = contrast(claudeUserBg, agy.colors.userFg!)
    if (userOnPromptBar < 4.5) failures.push(`${t.slug} userFg on prompt bar ${claudeUserBg}: ${userOnPromptBar.toFixed(2)}`)
    if (agy.colors.userFg!.toLowerCase() === agy.colors.fg!.toLowerCase()) {
      failures.push(`${t.slug} userFg collides with fg (${agy.colors.fg})`)
    }

    for (const surf of allSurfaces) {
      contrastChecks++
      const r = contrast(surf, agy.colors.fg!)
      if (r < 4.5) failures.push(`${t.slug} fg on ${surf}: ${r.toFixed(2)}`)
    }
    for (const key of ['accent', 'userFg', 'agentFg', 'addFg', 'removeFg', 'toolFg', 'taskFg', 'errorFg', 'warningFg', 'linkFg', 'mutedFg'] as const) {
      for (const surf of uiSurfaces) {
        contrastChecks++
        const r = contrast(surf, agy.colors[key]!)
        if (r < 4.5) failures.push(`${t.slug} ${key} on ${surf}: ${r.toFixed(2)}`)
      }
    }
    for (const surf of [bg, agy.colors.addBg!, agy.colors.addWordBg!]) {
      contrastChecks++
      const r = contrast(surf, agy.colors.addFg!)
      if (r < 4.5) failures.push(`${t.slug} addFg on ${surf}: ${r.toFixed(2)}`)
    }
    for (const surf of [bg, agy.colors.removeBg!, agy.colors.removeWordBg!]) {
      contrastChecks++
      const r = contrast(surf, agy.colors.removeFg!)
      if (r < 4.5) failures.push(`${t.slug} removeFg on ${surf}: ${r.toFixed(2)}`)
    }
    for (const surf of [bg, agy.colors.hoverBg!, agy.colors.addBg!, agy.colors.removeBg!]) {
      contrastChecks += 2
      const rDim = contrast(surf, agy.colors.dimFg!)
      const rLine = contrast(surf, agy.colors.lineNumFg!)
      if (rDim < 3.0) failures.push(`${t.slug} dimFg on ${surf}: ${rDim.toFixed(2)}`)
      if (rLine < 3.0) failures.push(`${t.slug} lineNumFg on ${surf}: ${rLine.toFixed(2)}`)
    }
    for (const key of codeKeys) {
      for (const surf of codeSurfaces) {
        contrastChecks++
        const r = contrast(surf, agy.code[key]!)
        if (r < 4.5) failures.push(`${t.slug} code.${key} on ${surf}: ${r.toFixed(2)}`)
      }
    }
    // Every highlight and diff surface is visibly separated from bg and its paired interactive/diff step.
    for (const [label, a, b] of [
      ['hoverBg', bg, agy.colors.hoverBg!],
      ['searchBg', bg, agy.colors.searchBg!],
      ['searchBg vs hoverBg', agy.colors.hoverBg!, agy.colors.searchBg!],
      ['searchActiveBg', bg, agy.colors.searchActiveBg!],
      ['searchActive vs search', agy.colors.searchBg!, agy.colors.searchActiveBg!],
      ['addBg', bg, agy.colors.addBg!],
      ['addWord vs add', agy.colors.addBg!, agy.colors.addWordBg!],
      ['removeBg', bg, agy.colors.removeBg!],
      ['removeWord vs remove', agy.colors.removeBg!, agy.colors.removeWordBg!],
    ] as const) {
      stepChecks++
      const d = difference(a, b)
      if (d < 3) failures.push(`${t.slug} ${label}: dE=${d.toFixed(2)}`)
    }
  }
  expect(contrastChecks).toBe(THEMES.length * (1 + 8 + 11 * 4 + 3 + 3 + 8 + 13 * 7))
  expect(stepChecks).toBe(THEMES.length * 9)
  expect(failures).toEqual([])

  const ef = THEMES.find(t => t.slug === 'everforest-light')!
  const efAgy = toAgyTheme(ef)
  expect(efAgy.colors.bg).toBe('#fdf6e3')
  expect(efAgy.colors.hoverBg).toBe('#f4f0d9')
  expect(efAgy.colors.searchBg).toBe('#eaedc8')
  expect(isThemmeyAgyTheme(formatAgyTheme(ef))).toBe(true)
  expect(isThemmeyAgyTheme(formatLegacyAgyTheme(ef))).toBe(true)
  expect(isThemmeyAgyTheme('\uFEFF' + formatAgyTheme(ef).replace(/\n/g, '\r\n'))).toBe(true)
  expect(toLegacyAgyTheme(ef).colors.bg).toBe('#fdf6e3')
  expect(isThemmeyAgyTheme(formatAgyTheme(ef).replace('#fdf6e3', '#ffffff'))).toBe(false)
  expect(isThemmeyAgyTheme(formatLegacyAgyTheme(ef).replace('#fdf6e3', '#ffffff'))).toBe(false)

  // Unset or built-in defaults switch to "themmey" (preserving BOM & CRLF); adaptive, accessibility, and custom schemes stay untouched.
  const fromUnset = JSON.parse(updateAgyColorScheme('{"statusLine":{"type":"command","command":"mine.exe"}}')!)
  expect(fromUnset).toEqual({ statusLine: { type: 'command', command: 'mine.exe' }, colorScheme: 'themmey' })
  const bomCrlf = updateAgyColorScheme('\uFEFF{\r\n  "colorScheme": "terminal"\r\n}\r\n')!
  expect(bomCrlf.startsWith('\uFEFF')).toBe(true)
  expect(bomCrlf.includes('\r\n')).toBe(true)
  expect(JSON.parse(bomCrlf.slice(1)).colorScheme).toBe('themmey')
  const bomStatus = updateAgySettings(bomCrlf, 'node "C:/home/.claude/themmey/agy-statusline.mjs"')!
  expect(bomStatus.startsWith('\uFEFF')).toBe(true)
  expect(bomStatus.includes('\r\n')).toBe(true)
  expect(JSON.parse(bomStatus.slice(1))).toEqual({
    colorScheme: 'themmey',
    statusLine: { type: 'command', command: 'node "C:/home/.claude/themmey/agy-statusline.mjs"', enabled: true },
  })
  expect(JSON.parse(updateAgyColorScheme('{"colorScheme":"Tokyo Night"}')!).colorScheme).toBe('themmey')
  expect(updateAgyColorScheme('{"colorScheme":"themmey"}')).toBeUndefined()
  expect(updateAgyColorScheme('{"colorScheme":"adaptive"}')).toBeUndefined()
  expect(updateAgyColorScheme('{"colorScheme":"colorblind-friendly dark"}')).toBeUndefined()
  expect(updateAgyColorScheme('{"colorScheme":"colorblind-friendly light"}')).toBeUndefined()
  expect(updateAgyColorScheme('{"colorScheme":"my custom theme"}')).toBeUndefined()
  expect(updateAgyColorScheme('not json')).toBeUndefined()

  // Version & PATH discovery helpers guard agy < 1.6.0, reject unverified 1.6.0 prereleases, and prioritize explicit agy banners.
  expect(parseAgyVersion('1.6.1\n')).toEqual([1, 6, 1])
  expect(parseAgyVersion('1.6.1 (build abc123)\n')).toEqual([1, 6, 1])
  expect(parseAgyVersion('agy 1.5.30-beta')).toEqual([1, 5, 30])
  expect(parseAgyVersion('agy 1.6.0-rc1')).toBeUndefined()
  expect(parseAgyVersion('1.6.0-beta.1')).toBeUndefined()
  expect(parseAgyVersion('22.4.1\nagy 1.5.18\n')).toEqual([1, 5, 18])
  expect(parseAgyVersion('22.4.1\nAntigravity CLI (Node 22.4.1) 1.5.18\n')).toBeUndefined()
  expect(parseAgyVersion('WARNING: required agy 1.6.0 for custom palettes\n1.5.18\n')).toBeUndefined()
  expect(parseAgyVersion('agy version 1.6.1')).toEqual([1, 6, 1])
  expect(parseAgyVersion('Antigravity CLI 1.6.0')).toEqual([1, 6, 0])
  expect(parseAgyVersion('Antigravity CLI (Node 22.4.1) 1.5.18')).toBeUndefined()
  expect(parseAgyVersion('build 2026.12.21')).toBeUndefined()
  expect(parseAgyVersion('2026.12.21')).toBeUndefined()
  expect(parseAgyVersion('unknown')).toBeUndefined()
  expect(agyVersionSupportsCustomThemes([1, 5, 30])).toBe(false)
  expect(agyVersionSupportsCustomThemes([1, 6, 0])).toBe(true)
  expect(agyVersionSupportsCustomThemes([1, 6, 1])).toBe(true)
  expect(agyVersionSupportsCustomThemes([2, 0, 0])).toBe(true)
  expect(agyCandidates('D:\\Apps\\agy;"C:\\bin"', true)).toEqual([
    'D:/Apps/agy/agy.exe', 'D:/Apps/agy/agy', 'C:/bin/agy.exe', 'C:/bin/agy',
  ])
  expect(agyCandidates('/d/Apps/agy:/c/Windows', true)).toEqual([
    'D:/Apps/agy/agy.exe', 'D:/Apps/agy/agy', 'C:/Windows/agy.exe', 'C:/Windows/agy',
  ])
  expect(agyCandidates('/usr/local/bin:/opt/agy/bin', false)).toEqual([
    '/usr/local/bin/agy', '/opt/agy/bin/agy',
  ])
})

test('Herdr smooths regular palettes with the proxy and keeps each OS font mode', () => {
  for (const theme of THEMES) {
    if (isOsTheme(theme)) {
      const font = retroFontOf(theme)!
      expect(herdrRenderTarget(theme, font, true)).toEqual({ antialiasingMode: font.antialiasingMode, font: font.face })
      expect(herdrRenderTarget(theme, undefined, true)).toBeUndefined()
    } else {
      expect(herdrRenderTarget(theme, undefined, true)).toEqual({ antialiasingMode: 'grayscale' })
      expect(herdrRenderTarget(theme, undefined, false)).toBeUndefined()
    }
  }
  const smooth = { antialiasingMode: 'grayscale' } as const
  const old = { antialiasingMode: { hadKey: false, applied: 'aliased' } }
  for (const invalid of ['{"custom":', '[]', 'null']) {
    const next = updateHerdrRender(invalid, smooth, old)
    expect(next.text).toBe(invalid)
    expect(next.antialiasingMode).toEqual(old.antialiasingMode)
  }

  // Render preference: 'auto' uses each theme's default; explicit modes apply uniformly across OS and non-OS themes.
  expect(HERDR_RENDER_MODES).toEqual(['auto', 'grayscale', 'crisp', 'cleartype', 'aliased'])
  expect(normalizeHerdrRenderMode('  CRISP ')).toBe('crisp')
  expect(normalizeHerdrRenderMode('AUTO')).toBe('auto')
  expect(normalizeHerdrRenderMode('modern')).toBe('grayscale')
  expect(normalizeHerdrRenderMode('Retro')).toBe('aliased')
  expect(normalizeHerdrRenderMode('unknown')).toBeUndefined()
  const nonOs = THEMES.find(t => !isOsTheme(t))!
  const osTheme = THEMES.find(t => isOsTheme(t))!
  const osFont = retroFontOf(osTheme)!
  expect(herdrRenderTarget(nonOs, undefined, true, 'auto')).toEqual({ antialiasingMode: 'grayscale' })
  expect(herdrRenderTarget(osTheme, osFont, true, 'auto')).toEqual({
    antialiasingMode: osFont.antialiasingMode,
    font: osFont.face,
  })
  for (const mode of ['grayscale', 'crisp', 'cleartype', 'aliased'] as const) {
    expect(herdrRenderTarget(nonOs, undefined, true, mode)).toEqual({ antialiasingMode: mode })
    expect(herdrRenderTarget(osTheme, osFont, true, mode)).toEqual({ antialiasingMode: mode })
    expect(herdrRenderTarget(osTheme, undefined, true, mode)).toEqual({ antialiasingMode: mode })
  }

  // Explicit render override (forceAa = true) updates even when antialiasingMode was previously userOwned.
  const userOwnedState = { antialiasingMode: { hadKey: true, original: 'cleartype', applied: 'grayscale', userOwned: true } }
  const kept = updateHerdrRender('{"antialiasingMode":"cleartype"}\n', { antialiasingMode: 'crisp' }, userOwnedState, false, false)
  expect(JSON.parse(kept.text!).antialiasingMode).toBe('cleartype')
  const forced = updateHerdrRender('{"antialiasingMode":"cleartype"}\n', { antialiasingMode: 'crisp' }, userOwnedState, false, true)
  expect(JSON.parse(forced.text!).antialiasingMode).toBe('crisp')
  expect(forced.antialiasingMode?.userOwned).toBeUndefined()
  expect(forced.antialiasingMode?.original).toBe('cleartype')

  // forceAa=true also succeeds when render.json or antialiasingMode is missing while prior state exists.
  const forcedMissing = updateHerdrRender(undefined, { antialiasingMode: 'crisp' }, userOwnedState, false, true)
  expect(JSON.parse(forcedMissing.text!).antialiasingMode).toBe('crisp')
  expect(forcedMissing.antialiasingMode?.userOwned).toBeUndefined()
  expect(forcedMissing.antialiasingMode?.hadKey).toBe(false)

  // Explicit render mode still applies when fontUserOwned is true (not tied to retro font), and returning to auto restores font filter cleanly.
  const explicitWithUserFont = updateHerdrRender('{"antialiasingMode":"grayscale"}\n', { antialiasingMode: 'crisp' }, {}, true, false)
  expect(JSON.parse(explicitWithUserFont.text!).antialiasingMode).toBe('crisp')
  const osAfterExplicit = updateHerdrRender(
    '{"antialiasingMode":"crisp"}\n',
    { antialiasingMode: 'aliased', font: 'BigBlueTermPlus Nerd Font Mono' },
    {
      font: { hadKey: true, original: 'JetBrains Mono', applied: 'BigBlueTermPlus Nerd Font Mono' },
      antialiasingMode: { hadKey: false, applied: 'crisp' },
    },
    false,
    true,
  )
  expect(JSON.parse(osAfterExplicit.text!)).toEqual({ antialiasingMode: 'aliased', font: 'BigBlueTermPlus Nerd Font Mono' })
  expect(osAfterExplicit.renderFont?.userOwned).toBeUndefined()

  // Under forceAa=true: user-owned render.json font filter stays intact, while legacy non-user-owned font filter is stripped.
  const keepUserRenderFont = updateHerdrRender(
    '{"antialiasingMode":"aliased","font":"My Custom Filter"}\n',
    { antialiasingMode: 'crisp' },
    {
      antialiasingMode: { hadKey: false, applied: 'aliased' },
      renderFont: { hadKey: false, applied: 'Lucida Console', userOwned: true },
    },
    false,
    true,
  )
  expect(JSON.parse(keepUserRenderFont.text!)).toEqual({ antialiasingMode: 'crisp', font: 'My Custom Filter' })
  expect(keepUserRenderFont.renderFont).toBeUndefined()

  const stripLegacyRenderFont = updateHerdrRender(
    '{"antialiasingMode":"aliased","font":"Lucida Console"}\n',
    { antialiasingMode: 'crisp' },
    {
      font: { hadKey: true, original: 'JetBrains Mono', applied: 'Lucida Console' },
      antialiasingMode: { hadKey: false, applied: 'aliased' },
    },
    false,
    true,
  )
  expect(JSON.parse(stripLegacyRenderFont.text!)).toEqual({ antialiasingMode: 'crisp' })
  expect(stripLegacyRenderFont.renderFont).toBeUndefined()
})

test('Windows themes configure WT window chrome/cursor and optional non-clobbering retro fonts across WT, Herdr, Warp, VS Code, and Orca', () => {
  const winThemes = THEMES.filter(t => t.windows)
  const cmdPrompt = winThemes.find(t => t.slug === 'command-prompt')!
  const cmdSilver = winThemes.find(t => t.slug === 'command-silver')!
  const campbell = winThemes.find(t => t.slug === 'campbell')!
  const powershell = winThemes.find(t => t.slug === 'powershell')!
  const win31 = winThemes.find(t => t.slug === 'windows-3-1')!
  const msdos = winThemes.find(t => t.slug === 'ms-dos')!
  const qbasic = winThemes.find(t => t.slug === 'qbasic')!
  const amber = winThemes.find(t => t.slug === 'phosphor-amber')!

  expect(retroFontOf(campbell)).toEqual({ face: 'Cascadia Mono', antialiasingMode: 'grayscale' })
  expect(retroFontOf(campbell, { platform: 'windows', hasSystemCascadia: false })).toEqual({
    face: 'Consolas',
    wtFace: 'Cascadia Mono',
    antialiasingMode: 'grayscale',
  })
  expect(retroFontOf(campbell, { platform: 'windows', hasSystemCascadia: false, installed: new Set(['Cascadia Mono PL']) })).toEqual({
    face: 'Cascadia Mono PL',
    wtFace: 'Cascadia Mono',
    antialiasingMode: 'grayscale',
  })
  expect(retroFontOf(campbell, { platform: 'windows', installed: new Set(['Cascadia Mono PL']) })).toEqual({
    face: 'Cascadia Mono PL',
    wtFace: 'Cascadia Mono',
    antialiasingMode: 'grayscale',
  })
  expect(retroFontProbesFor('campbell', 'windows')).toEqual(['Cascadia Mono', 'Cascadia Mono PL'])
  expect(retroFontOf(powershell)).toEqual({ face: 'Consolas', antialiasingMode: 'cleartype' })
  expect(retroFontOf(win31)).toEqual({ face: 'Courier New', antialiasingMode: 'aliased' })
  expect(retroFontOf(cmdPrompt)).toEqual({ face: 'Lucida Console', antialiasingMode: 'aliased' })
  expect(retroFontOf(cmdSilver)).toEqual({ face: 'Lucida Console', antialiasingMode: 'aliased' })
  expect(retroFontOf(msdos)).toEqual({ face: 'Lucida Console', antialiasingMode: 'aliased' })
  expect(retroFontOf(qbasic)).toEqual({ face: 'Lucida Console', antialiasingMode: 'aliased' })
  expect(retroFontOf(amber)).toEqual({ face: 'Lucida Console', antialiasingMode: 'aliased' })

  // Installed optional retro TrueType fonts override era fallbacks with matching antialiasing.
  expect(retroFontOf(msdos, { installed: new Set(['BigBlueTermPlus Nerd Font Mono']) })).toEqual({
    face: 'BigBlueTermPlus Nerd Font Mono',
    antialiasingMode: 'aliased',
  })
  expect(retroFontOf(qbasic, { installed: new Set(['VT323']) })).toEqual({
    face: 'VT323',
    antialiasingMode: 'aliased',
  })
  expect(retroFontOf(amber, { installed: new Set(['3270 Nerd Font Mono']) })).toEqual({
    face: '3270 Nerd Font Mono',
    antialiasingMode: 'grayscale',
  })
  expect(retroFontOf(amber, { installed: new Set(['VT323']) })).toEqual({
    face: 'VT323',
    antialiasingMode: 'aliased',
  })
  expect(retroFontOf(win31, { installed: new Set(['Fixedsys Excelsior 3.01']) })).toEqual({
    face: 'Fixedsys Excelsior 3.01',
    antialiasingMode: 'aliased',
  })

  // macOS & Linux platform counterparts and installed probes.
  expect(retroFontOf(campbell, { platform: 'macos' })).toEqual({ face: 'Menlo', antialiasingMode: 'grayscale' })
  expect(retroFontOf(campbell, { platform: 'linux' })).toEqual({ face: 'DejaVu Sans Mono', antialiasingMode: 'grayscale' })
  expect(retroFontOf(powershell, { platform: 'macos' })).toEqual({ face: 'Menlo', antialiasingMode: 'cleartype' })
  expect(retroFontOf(powershell, { platform: 'linux' })).toEqual({ face: 'DejaVu Sans Mono', antialiasingMode: 'cleartype' })
  expect(retroFontOf(win31, { platform: 'macos' })).toEqual({ face: 'Courier New', antialiasingMode: 'aliased' })
  expect(retroFontOf(win31, { platform: 'linux' })).toEqual({ face: 'DejaVu Sans Mono', antialiasingMode: 'aliased' })
  expect(retroFontOf(win31, { platform: 'linux', installed: new Set(['Liberation Mono']) })).toEqual({
    face: 'Liberation Mono',
    antialiasingMode: 'aliased',
  })
  expect(retroFontOf(cmdPrompt, { platform: 'macos' })).toEqual({ face: 'Monaco', antialiasingMode: 'aliased' })
  expect(retroFontOf(cmdPrompt, { platform: 'linux' })).toEqual({ face: 'DejaVu Sans Mono', antialiasingMode: 'aliased' })
  expect(retroFontProbesFor('ms-dos', 'windows')).toContain('BigBlueTermPlus Nerd Font Mono')
  expect(retroFontProbesFor('phosphor-amber', 'windows')).toContain('3270 Nerd Font Mono')
  expect(retroFontProbesFor('powershell', 'windows')).toEqual([])
  expect(retroFontProbesFor('powershell', 'linux')).toEqual(['Consolas', 'Inconsolata'])
  expect(retroCursorOf(msdos)).toBe('vintage')
  expect(retroCursorOf(cmdPrompt)).toBe('vintage')
  expect(toWtWindowTheme(cmdPrompt).window.useMica).toBe(false)
  expect(toWtWindowTheme(cmdPrompt).tabRow.background).toBe('#000080')
  expect(toOrcaRequest(cmdPrompt)).toHaveProperty('tokens')
  expect(toOrcaRequest(cmdPrompt).tokens!['--sidebar']).toBe('#121212')

  // WT: chrome + cursor apply on Windows theme even with windowsFont=false, preserving user's font;
  // toggling windowsFont=true sets Lucida Console / aliased, and restores original on non-Windows theme unless user edited it.
  const wtBase = JSON.stringify({
    theme: 'dark',
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', cursorShape: 'bar', font: { face: 'JetBrains Mono', size: 10 } }] },
  })
  const wtNoFont = updateWtSettingsWithState(wtBase, toWtScheme(cmdPrompt), undefined, { theme: cmdPrompt, windowsFont: false })
  const wtNoFontJson = JSON.parse(wtNoFont.text)
  expect(wtNoFontJson.theme).toBe('Themmey Command Prompt')
  expect(wtNoFontJson.profiles.list[0].cursorShape).toBe('vintage')
  expect(wtNoFontJson.profiles.list[0].font.face).toBe('JetBrains Mono')

  const wtWithFont = updateWtSettingsWithState(wtNoFont.text, toWtScheme(cmdPrompt), undefined, { theme: cmdPrompt, windowsFont: true, state: wtNoFont.state })
  const wtWithFontJson = JSON.parse(wtWithFont.text)
  expect(wtWithFontJson.profiles.list[0].font).toEqual({
    face: 'Lucida Console',
    size: 10,
    weight: 'normal',
    cellHeight: '1.05',
    cellWidth: '1.0ch',
  })
  expect(wtWithFontJson.profiles.list[0].intenseTextStyle).toBe('bright')
  expect(wtWithFontJson.profiles.list[0].antialiasingMode).toBe('aliased')

  // User manually switches font in WT to 'Cascadia Mono' -> restoring does not overwrite it, and releases spacing/weights!
  const userEditedWt = JSON.stringify({
    ...wtWithFontJson,
    profiles: { list: [{ ...wtWithFontJson.profiles.list[0], font: { ...wtWithFontJson.profiles.list[0].font, face: 'Cascadia Mono', size: 10 } }] },
  })
  const wtRestored = updateWtSettingsWithState(userEditedWt, toWtScheme(fallback), undefined, { theme: fallback, windowsFont: false, state: wtWithFont.state })
  const wtRestoredJson = JSON.parse(wtRestored.text)
  expect(wtRestoredJson.theme).toBe('dark')
  expect(wtRestoredJson.themes).toBeUndefined()
  expect(wtRestoredJson.profiles.list[0].cursorShape).toBe('bar')
  expect(wtRestoredJson.profiles.list[0].font).toEqual({ face: 'Cascadia Mono', size: 10 })
  expect(wtRestoredJson.profiles.list[0].intenseTextStyle).toBeUndefined()
  expect(wtRestoredJson.profiles.list[0].antialiasingMode).toBeUndefined()

  // Herdr syncs both font slots and keeps their original values across theme switches.
  const herdrInit = JSON.stringify({ font: 'Geist Mono', ui_font: 'Geist', font_ligatures: true }, null, 2) + '\n'
  const herdrApplied = updateHerdrFonts(herdrInit, 'Lucida Console')
  expect(JSON.parse(herdrApplied.text)).toMatchObject({ font: 'Lucida Console', ui_font: 'Lucida Console', font_ligatures: false })
  expect(herdrApplied.state.ui_font).toMatchObject({ hadKey: true, original: 'Geist', applied: 'Lucida Console' })
  const herdrSwitched = updateHerdrFonts(herdrApplied.text, 'Consolas', herdrApplied.state)
  expect(JSON.parse(herdrSwitched.text)).toMatchObject({ font: 'Consolas', ui_font: 'Consolas' })
  const herdrRestored = updateHerdrFonts(herdrSwitched.text, undefined, herdrSwitched.state)
  expect(JSON.parse(herdrRestored.text)).toEqual(JSON.parse(herdrInit))

  const herdrManual = JSON.stringify({ ...JSON.parse(herdrSwitched.text), ui_font: 'Inter' })
  const herdrAfterEdit = updateHerdrFonts(herdrManual, 'Courier New', herdrSwitched.state)
  expect(herdrAfterEdit.state.ui_font?.userOwned).toBe(true)
  expect(JSON.parse(herdrAfterEdit.text)).toMatchObject({ font: 'Courier New', ui_font: 'Inter' })
  const herdrAfterEditRestored = updateHerdrFonts(herdrAfterEdit.text, undefined, herdrAfterEdit.state)
  expect(JSON.parse(herdrAfterEditRestored.text)).toEqual({ font: 'Geist Mono', ui_font: 'Inter', font_ligatures: true })

  const herdrWithoutUi = updateHerdrFonts('{"font":"Geist Mono"}', 'Lucida Console')
  expect(JSON.parse(herdrWithoutUi.text).ui_font).toBe('Lucida Console')
  expect(herdrWithoutUi.state.ui_font).toMatchObject({ hadKey: false, applied: 'Lucida Console' })
  const herdrWithoutUiRestored = updateHerdrFonts(herdrWithoutUi.text, undefined, herdrWithoutUi.state)
  expect(JSON.parse(herdrWithoutUiRestored.text)).toEqual({ font: 'Geist Mono' })

  const warpInit = '[appearance.themes]\ntheme = "Dark"\n\n[appearance.text]\nfont_size = 12.0\nfont_name = "Fira Code"\n'
  const warpApplied = updateWarpFont(warpInit, 'Lucida Console')
  expect(warpApplied.text).toContain('font_name = "Lucida Console"')
  expect(warpApplied.text).toContain('ligature_rendering_enabled = false')
  const warpRestored = updateWarpFont(warpApplied.text, undefined, warpApplied.state)
  expect(warpRestored.text).toContain('font_name = "Fira Code"')
  expect(warpRestored.text).not.toContain('ligature_rendering_enabled')

  // VS Code JSONC adds & removes terminal.integrated.fontFamily cleanly when !hadKey.
  const vsInit = '{\n  // keep\n  "editor.fontSize": 14\n}\n'
  const vsApplied = updateVscodeSettingsWithState(vsInit, cmdPrompt, { wantFont: 'Lucida Console' })
  expect(parseJsonc(vsApplied.text)['terminal.integrated.fontFamily']).toBe('Lucida Console')
  const vsRestored = updateVscodeSettingsWithState(vsApplied.text, fallback, { slot: vsApplied.slot })
  expect(vsRestored.text).toContain('// keep')
  expect(parseJsonc(vsRestored.text)['terminal.integrated.fontFamily']).toBeUndefined()

  // syncSlot backs off on manual override across multiple subsequent reapplies until leaving retro mode.
  const first = syncSlot(true, 'Consolas', 'Lucida Console', undefined)
  expect(first.write).toBe(true)
  const manual = syncSlot(true, 'Comic Mono', 'Consolas', first.slot)
  expect(manual.write).toBe(false)
  expect(manual.slot?.userOwned).toBe(true)
  const manualAgain = syncSlot(true, 'Comic Mono', 'Lucida Console', manual.slot)
  expect(manualAgain.write).toBe(false)
  expect(manualAgain.slot?.userOwned).toBe(true)
  const leaveRetro = syncSlot(true, 'Comic Mono', undefined, manualAgain.slot)
  expect(leaveRetro).toEqual({ write: false, slot: undefined })

  // Warp font names containing backslash-escaped quotes and TOML \UXXXXXXXX / \uXXXX escapes round-trip cleanly.
  const escWarp = '[appearance.text]\nfont_name = "Foo \\"Bar\\""\n'
  const escApplied = updateWarpFont(escWarp, 'Lucida Console')
  const escRestored = updateWarpFont(escApplied.text, undefined, escApplied.state)
  expect(escRestored.text).toBe(escWarp)

  const unicodeWarp = '[appearance.text]\nfont_name = "Retro \\U0001F600 \\u0041 \\x7F \\\\U0001F600"\n'
  const unicodeApplied = updateWarpFont(unicodeWarp, 'Lucida Console')
  expect(unicodeApplied.state.font_name?.original).toBe(`Retro ${String.fromCodePoint(0x1f600)} A \x7f \\U0001F600`)
  const unicodeRestored = updateWarpFont(unicodeApplied.text, undefined, unicodeApplied.state)
  expect(unicodeRestored.text).toContain(
    `font_name = "Retro ${String.fromCodePoint(0x1f600)} A \\u007f \\\\U0001F600"`,
  )

  // WT multi-profile: switching profiles preserves both snapshots and restores both on non-Windows themes.
  const multiWt = JSON.stringify({
    theme: 'dark',
    profiles: {
      list: [
        { guid: '{11111111-1111-1111-1111-111111111111}', name: 'PS', cursorShape: 'bar', font: { face: 'FontA' } },
        { guid: '{22222222-2222-2222-2222-222222222222}', name: 'CMD', cursorShape: 'underscore', font: { face: 'FontB' } },
      ],
    },
  })
  const m1 = updateWtSettingsWithState(multiWt, toWtScheme(cmdPrompt), '{11111111-1111-1111-1111-111111111111}', { theme: cmdPrompt, windowsFont: true })
  const m2 = updateWtSettingsWithState(m1.text, toWtScheme(msdos), '{22222222-2222-2222-2222-222222222222}', { theme: msdos, windowsFont: true, state: m1.state })
  const m3 = updateWtSettingsWithState(m2.text, toWtScheme(fallback), '{22222222-2222-2222-2222-222222222222}', { theme: fallback, windowsFont: false, state: m2.state })
  const m3Json = JSON.parse(m3.text)
  expect(m3Json.profiles.list[0].font.face).toBe('FontA')
  expect(m3Json.profiles.list[0].cursorShape).toBe('bar')
  expect(m3Json.profiles.list[1].font.face).toBe('FontB')
  expect(m3Json.profiles.list[1].cursorShape).toBe('underscore')

  // Restoring removes only Themmey-generated WT window themes and preserves user themes sharing the "Themmey " prefix.
  const personalWt = JSON.stringify({
    theme: 'Themmey Personal',
    themes: [{ name: 'Themmey Personal', window: { applicationTheme: 'dark' } }],
    profiles: { list: [{ guid: '{11111111-1111-1111-1111-111111111111}', cursorShape: 'bar' }] },
  })
  const p1 = updateWtSettingsWithState(personalWt, toWtScheme(cmdPrompt), '{11111111-1111-1111-1111-111111111111}', { theme: cmdPrompt })
  const p2 = updateWtSettingsWithState(p1.text, toWtScheme(fallback), '{11111111-1111-1111-1111-111111111111}', { state: p1.state })
  const p2Json = JSON.parse(p2.text)
  expect(p2Json.theme).toBe('Themmey Personal')
  expect(p2Json.themes).toEqual([{ name: 'Themmey Personal', window: { applicationTheme: 'dark' } }])

  // Warp quoted key names ("font_name") update in place without inserting duplicate keys.
  const quotedWarp = '[appearance.text]\n"font_name" = "Fira Code"\n'
  const quotedApplied = updateWarpFont(quotedWarp, 'Lucida Console')
  expect(quotedApplied.text.match(/font_name/g)?.length).toBe(1)
  expect(quotedApplied.text).toContain('font_name = "Lucida Console"')
  const quotedRestored = updateWarpFont(quotedApplied.text, undefined, quotedApplied.state)
  expect(quotedRestored.text.match(/font_name/g)?.length).toBe(1)
  expect(quotedRestored.text).toContain('font_name = "Fira Code"')

  // VS Code font restore removes last-property fontFamily cleanly even while reinserting missing color customizations.
  const lastPropInit = '{\n  "editor.fontSize": 14\n}\n'
  const lastPropApplied = updateVscodeSettingsWithState(lastPropInit, cmdPrompt, { wantFont: 'Lucida Console' })
  // Simulate user deleting workbench.colorCustomizations while keeping terminal.integrated.fontFamily as the last property.
  const stripped = '{\n  "editor.fontSize": 14,\n  "terminal.integrated.fontFamily": "Lucida Console"\n}\n'
  const lastPropRestored = updateVscodeSettingsWithState(stripped, fallback, { slot: lastPropApplied.slot })
  const lastPropJson = parseJsonc(lastPropRestored.text)
  expect(lastPropJson['editor.fontSize']).toBe(14)
  expect(lastPropJson['terminal.integrated.fontFamily']).toBeUndefined()
  expect(lastPropJson['workbench.colorCustomizations']).toBeDefined()

  // Warp triple-quoted multiline font_name ("""...""" and '''...''') replaces and restores valid single-line TOML cleanly.
  const triWarp = '[appearance.text]\nfont_name = """\nFira Code\n"""\n'
  const triApplied = updateWarpFont(triWarp, 'Lucida Console')
  expect(triApplied.state.font_name?.original).toBe('Fira Code\n')
  expect(triApplied.text).toContain('font_name = "Lucida Console"')
  expect(triApplied.text).toContain('ligature_rendering_enabled = false')
  expect(triApplied.text).not.toContain('Fira Code')
  const triRestored = updateWarpFont(triApplied.text, undefined, triApplied.state)
  expect(triRestored.text).toBe('[appearance.text]\nfont_name = "Fira Code\\n"\n')

  // Partial sub-slot restore (Campbell --no-font interrupted after staging) retains restoring:true so retry restores JetBrains Mono.
  const appliedCmd = updateWtSettingsWithState(multiWt, toWtScheme(cmdPrompt), '{11111111-1111-1111-1111-111111111111}', { theme: cmdPrompt, windowsFont: true })
  const partialOff = updateWtSettingsWithState(appliedCmd.text, toWtScheme(campbell), '{11111111-1111-1111-1111-111111111111}', { theme: campbell, windowsFont: false, state: appliedCmd.state })
  const staged = mergeRestoring(appliedCmd.state, partialOff.state)!
  expect(staged.profiles?.['{11111111-1111-1111-1111-111111111111}']?.fontFace?.restoring).toBe(true)
  const retryOff = updateWtSettingsWithState(appliedCmd.text, toWtScheme(campbell), '{11111111-1111-1111-1111-111111111111}', { theme: campbell, windowsFont: false, state: staged })
  expect(JSON.parse(retryOff.text).profiles.list[0].font.face).toBe('FontA')

  // Manual font.face override in WT (e.g. MS-DOS -> manual Consolas -> QBasic) releases antialiasingMode so Consolas is never left paired with 'aliased'.
  const dosInit = JSON.stringify({
    theme: 'dark',
    profiles: { list: [{ guid: '{11111111-1111-1111-1111-111111111111}', font: { face: 'JetBrains Mono' } }] },
  })
  const dosApplied = updateWtSettingsWithState(dosInit, toWtScheme(msdos), '{11111111-1111-1111-1111-111111111111}', { theme: msdos, windowsFont: true })
  const dosJson = JSON.parse(dosApplied.text)
  expect(dosJson.profiles.list[0].antialiasingMode).toBe('aliased')
  dosJson.profiles.list[0].font.face = 'Consolas'
  const qbasicAfterManual = updateWtSettingsWithState(JSON.stringify(dosJson), toWtScheme(qbasic), '{11111111-1111-1111-1111-111111111111}', {
    theme: qbasic,
    windowsFont: true,
    state: dosApplied.state,
  })
  const qbasicJson = JSON.parse(qbasicAfterManual.text)
  expect(qbasicJson.profiles.list[0].font.face).toBe('Consolas')
  expect(qbasicJson.profiles.list[0].antialiasingMode).toBeUndefined()
  expect(qbasicAfterManual.state.profiles?.['{11111111-1111-1111-1111-111111111111}']?.fontFace?.userOwned).toBe(true)

  // When original had explicit antialiasingMode: 'cleartype' and user manually switches face to Consolas, switching to QBasic restores 'cleartype'; manual AA edits also stay intact.
  const ctInit = JSON.stringify({
    theme: 'dark',
    profiles: { list: [{ guid: '{11111111-1111-1111-1111-111111111111}', font: { face: 'JetBrains Mono' }, antialiasingMode: 'cleartype' }] },
  })
  const ctDos = updateWtSettingsWithState(ctInit, toWtScheme(msdos), '{11111111-1111-1111-1111-111111111111}', { theme: msdos, windowsFont: true })
  const ctDosJson = JSON.parse(ctDos.text)
  ctDosJson.profiles.list[0].font.face = 'Consolas'
  const ctQbasic = updateWtSettingsWithState(JSON.stringify(ctDosJson), toWtScheme(qbasic), '{11111111-1111-1111-1111-111111111111}', {
    theme: qbasic,
    windowsFont: true,
    state: ctDos.state,
  })
  expect(JSON.parse(ctQbasic.text).profiles.list[0].antialiasingMode).toBe('cleartype')
})

test('Herdr & WT era metrics, spacing sync, WT point-size recovery, and render.json sync', () => {
  expect(retroHerdrFontSizeOf('Lucida Console', 10)).toBe(13.3333)
  expect(retroHerdrFontSizeOf('Lucida Console', 11)).toBe(14.6667)
  expect(retroHerdrFontSizeOf('Lucida Console')).toBe(13.3333)
  expect(retroHerdrFontSizeOf('Consolas')).toBe(16)
  expect(retroHerdrFontSizeOf('BigBlueTermPlus Nerd Font Mono', 10)).toBe(12)
  expect(retroHerdrFontSizeOf('PxPlus IBM VGA8', 10)).toBe(16)
  expect(retroHerdrFontSizeOf('PxPlus IBM VGA 8x16', 10)).toBe(16)
  expect(retroHerdrFontSizeOf('Ac437 IBM MDA', 10)).toBe(16)
  expect(retroHerdrFontSizeOf('Glass TTY VT220', 10)).toBe(20)

  // retroMetricsOf across all 8 Windows themes + VileR v2.2 pixel faces
  expect(retroMetricsOf({ face: 'BigBlueTermPlus Nerd Font Mono', antialiasingMode: 'aliased' }, { themeSlug: 'qbasic', wtPointSize: 10 })).toEqual({
    fixedSize: true, herdrFontSize: 12, wtFontSize: 9, fontWeight: 400, herdrBoldWeight: 400, wtFontWeight: 'normal',
    herdrLineHeight: 1, herdrCellWidth: 1, wtCellHeight: '1.0', wtCellWidth: '1.0ch', wtIntenseTextStyle: 'bright',
  })
  expect(retroMetricsOf({ face: 'PxPlus IBM VGA 8x16', antialiasingMode: 'aliased' }, { themeSlug: 'ms-dos', wtPointSize: 10 })).toEqual({
    fixedSize: true, herdrFontSize: 16, wtFontSize: 12, fontWeight: 400, herdrBoldWeight: 400, wtFontWeight: 'normal',
    herdrLineHeight: 1, herdrCellWidth: 1, wtCellHeight: '1.0', wtCellWidth: '1.0ch', wtIntenseTextStyle: 'bright',
  })
  expect(retroMetricsOf({ face: 'Ac437 IBM MDA', antialiasingMode: 'aliased' }, { themeSlug: 'phosphor-amber', wtPointSize: 10 }).wtFontSize).toBe(12)
  expect(retroMetricsOf({ face: '3270 Nerd Font Mono', antialiasingMode: 'grayscale' }, { themeSlug: 'phosphor-amber', wtPointSize: 10 })).toEqual({
    fixedSize: false, herdrFontSize: 16, wtFontSize: 12, fontWeight: 400, herdrBoldWeight: 400, wtFontWeight: 'normal',
    herdrLineHeight: 1, herdrCellWidth: 1, wtCellHeight: '1.09', wtCellWidth: '1.0ch', wtIntenseTextStyle: 'bright',
  })
  expect(retroMetricsOf({ face: 'Courier New', antialiasingMode: 'aliased' }, { themeSlug: 'windows-3-1', wtPointSize: 10 })).toEqual({
    fixedSize: false, herdrFontSize: 13.3333, fontWeight: 400, herdrBoldWeight: 400, wtFontWeight: 'normal',
    herdrLineHeight: 1, herdrCellWidth: 1, wtCellHeight: '1.13', wtCellWidth: '1.0ch', wtIntenseTextStyle: 'bright',
  })
  expect(retroMetricsOf({ face: 'Fixedsys Excelsior 3.01', antialiasingMode: 'aliased' }, { themeSlug: 'windows-3-1', wtPointSize: 10 })).toEqual({
    fixedSize: true, herdrFontSize: 16, wtFontSize: 12, fontWeight: 400, herdrBoldWeight: 400, wtFontWeight: 'normal',
    herdrLineHeight: 1, herdrCellWidth: 1, wtCellHeight: '1.0', wtCellWidth: '1.0ch', wtIntenseTextStyle: 'bright',
  })
  expect(retroMetricsOf({ face: 'Lucida Console', antialiasingMode: 'aliased' }, { themeSlug: 'command-prompt', wtPointSize: 10 })).toEqual({
    fixedSize: false, herdrFontSize: 13.3333, fontWeight: 400, herdrBoldWeight: 400, wtFontWeight: 'normal',
    herdrLineHeight: 1.05, herdrCellWidth: 1, wtCellHeight: '1.05', wtCellWidth: '1.0ch', wtIntenseTextStyle: 'bright',
  })
  expect(retroMetricsOf({ face: 'Lucida Console', antialiasingMode: 'aliased' }, { themeSlug: 'command-silver', wtPointSize: 10 }).wtCellHeight).toBe('1.05')
  expect(retroMetricsOf({ face: 'Consolas', antialiasingMode: 'cleartype' }, { themeSlug: 'powershell', wtPointSize: 10 })).toEqual({
    fixedSize: false, herdrFontSize: 13.3333, fontWeight: 400, herdrBoldWeight: 400, wtFontWeight: 'normal',
    herdrLineHeight: 1, herdrCellWidth: 1, wtCellHeight: '1.17', wtCellWidth: '1.0ch', wtIntenseTextStyle: 'bright',
  })
  expect(retroMetricsOf({ face: 'Cascadia Mono', antialiasingMode: 'grayscale' }, { themeSlug: 'campbell', wtPointSize: 10 })).toEqual({
    fixedSize: false, herdrFontSize: 13.3333, fontWeight: 400, herdrBoldWeight: 400, wtFontWeight: 'normal',
    herdrLineHeight: 1.03, herdrCellWidth: 1, wtCellHeight: '1.2', wtCellWidth: '1.0ch',
  })

  const wtSample = JSON.stringify({
    defaultProfile: '{11111111-1111-1111-1111-111111111111}',
    profiles: {
      defaults: { font: { size: 9 } },
      list: [
        { guid: '{11111111-1111-1111-1111-111111111111}', font: { face: 'Lucida Console', size: 10 } },
        { guid: '{22222222-2222-2222-2222-222222222222}', font: { face: 'Consolas' } },
      ],
    },
  })
  expect(extractWtActiveFontSize(wtSample)).toBe(10)
  expect(extractWtActiveFontSize(wtSample, '{22222222-2222-2222-2222-222222222222}')).toBe(9)
  // Recover pre-Themmey WT point size even while Themmey has temporarily applied a fixed pixel size (9pt or !hadKey 12pt -> defaults.font.size 9).
  expect(
    extractWtActiveFontSize(
      wtSample.replace('"size": 10', '"size": 9'),
      '{11111111-1111-1111-1111-111111111111}',
      { profiles: { '{11111111-1111-1111-1111-111111111111}': { fontSize: { hadKey: true, original: 10, applied: 9 } } } },
    ),
  ).toBe(10)
  expect(
    extractWtActiveFontSize(
      JSON.stringify({
        profiles: {
          defaults: { font: { size: 11 } },
          list: [{ guid: '{22222222-2222-2222-2222-222222222222}', font: { face: 'PxPlus IBM VGA8', size: 12 } }],
        },
      }),
      '{22222222-2222-2222-2222-222222222222}',
      { profiles: { '{22222222-2222-2222-2222-222222222222}': { fontSize: { hadKey: false, applied: 12 } } } },
    ),
  ).toBe(11)

  const initSettings = JSON.stringify({
    font: 'Geist Mono',
    font_size: 14,
    font_weight: 200,
    font_weight_bold: 600,
    terminal_line_height: 1.4,
    terminal_cell_width: 1.1,
    font_ligatures: true,
  }, null, 2) + '\n'

  // Applying QBasic (BigBlueTermPlus) syncs 12px size, 400/400 weights, 1.0 line height, and 1.0 cell width.
  const qbasicSpec = { face: 'BigBlueTermPlus Nerd Font Mono', antialiasingMode: 'aliased' as const }
  const qbasicApplied = updateHerdrFonts(initSettings, qbasicSpec, {}, { wtPointSize: 10, themeSlug: 'qbasic' })
  expect(JSON.parse(qbasicApplied.text)).toMatchObject({
    font: 'BigBlueTermPlus Nerd Font Mono',
    font_size: 12,
    font_weight: 400,
    font_weight_bold: 400,
    terminal_line_height: 1,
    terminal_cell_width: 1,
    font_ligatures: false,
  })

  // Switching to Command Prompt syncs 13.3333px Lucida Console and 1.05 line height.
  const cmdApplied = updateHerdrFonts(qbasicApplied.text, { face: 'Lucida Console', antialiasingMode: 'aliased' }, qbasicApplied.state, {
    wtPointSize: 10,
    themeSlug: 'command-prompt',
  })
  expect(JSON.parse(cmdApplied.text)).toMatchObject({
    font: 'Lucida Console',
    font_size: 13.3333,
    font_weight: 400,
    font_weight_bold: 400,
    terminal_line_height: 1.05,
    terminal_cell_width: 1,
  })

  // Switching to PowerShell (Consolas, cleartype) syncs 1.0 line height and 400 bold weight; Campbell syncs 1.03 line height and 600 bold weight.
  const psApplied = updateHerdrFonts(cmdApplied.text, { face: 'Consolas', antialiasingMode: 'cleartype' }, cmdApplied.state, {
    wtPointSize: 10,
    themeSlug: 'powershell',
  })
  expect(JSON.parse(psApplied.text)).toMatchObject({
    font: 'Consolas',
    font_size: 13.3333,
    font_weight: 400,
    font_weight_bold: 400,
    terminal_line_height: 1,
    terminal_cell_width: 1,
  })
  const campbellApplied = updateHerdrFonts(psApplied.text, { face: 'Cascadia Mono', antialiasingMode: 'grayscale' }, psApplied.state, {
    wtPointSize: 10,
    themeSlug: 'campbell',
  })
  expect(JSON.parse(campbellApplied.text)).toMatchObject({
    font: 'Cascadia Mono',
    font_size: 13.3333,
    font_weight: 400,
    font_weight_bold: 400,
    terminal_line_height: 1.03,
    terminal_cell_width: 1,
  })

  // Manual terminal_line_height edit protects only line height as userOwned while font changes still apply.
  const manualLh = JSON.stringify({ ...JSON.parse(campbellApplied.text), terminal_line_height: 1.5 }, null, 2) + '\n'
  const afterManualLh = updateHerdrFonts(manualLh, qbasicSpec, campbellApplied.state, { wtPointSize: 10, themeSlug: 'qbasic' })
  expect(afterManualLh.state.terminal_line_height?.userOwned).toBe(true)
  expect(JSON.parse(afterManualLh.text)).toMatchObject({
    font: 'BigBlueTermPlus Nerd Font Mono',
    font_size: 12,
    terminal_line_height: 1.5,
  })

  // Manual font edit marks font userOwned and restores Themmey-managed size/weights/cell_width while preserving manual terminal_line_height.
  const manualSettings = JSON.stringify({ ...JSON.parse(afterManualLh.text), font: 'JetBrains Mono' }, null, 2) + '\n'
  const afterManual = updateHerdrFonts(manualSettings, { face: 'Lucida Console', antialiasingMode: 'aliased' }, afterManualLh.state)
  expect(afterManual.state.font?.userOwned).toBe(true)
  expect(JSON.parse(afterManual.text)).toMatchObject({
    font: 'JetBrains Mono',
    font_size: 14,
    font_weight: 200,
    font_weight_bold: 600,
    terminal_line_height: 1.5,
    terminal_cell_width: 1.1,
  })

  // Full restore when leaving retro mode restores font_ligatures too, leaving manual terminal_line_height untouched.
  const restored = updateHerdrFonts(afterManual.text, undefined, afterManual.state)
  expect(JSON.parse(restored.text)).toMatchObject({
    font: 'JetBrains Mono',
    font_size: 14,
    font_weight: 200,
    font_weight_bold: 600,
    terminal_line_height: 1.5,
    terminal_cell_width: 1.1,
    font_ligatures: true,
  })

  // WT multi-theme switch sequence (QBasic -> Command Prompt -> Windows 3.1 -> PowerShell -> Campbell -> non-Windows restore) + manual cellHeight protection
  const wtThemes = THEMES.filter(t => t.windows)
  const tQbasic = wtThemes.find(t => t.slug === 'qbasic')!
  const tCmdPrompt = wtThemes.find(t => t.slug === 'command-prompt')!
  const tWin31 = wtThemes.find(t => t.slug === 'windows-3-1')!
  const tPowerShell = wtThemes.find(t => t.slug === 'powershell')!
  const tCampbell = wtThemes.find(t => t.slug === 'campbell')!
  const wtInit = JSON.stringify({
    theme: 'dark',
    profiles: {
      list: [{
        guid: '{11111111-1111-1111-1111-111111111111}',
        cursorShape: 'vintage',
        font: { face: 'JetBrains Mono', size: 10, weight: 'medium', cellHeight: '1.6' },
        intenseTextStyle: 'all',
      }],
    },
  })
  const w1 = updateWtSettingsWithState(wtInit, toWtScheme(tQbasic), '{11111111-1111-1111-1111-111111111111}', {
    theme: tQbasic,
    windowsFont: true,
    font: retroFontOf(tQbasic, { installed: new Set(['BigBlueTermPlus Nerd Font Mono']) }),
  })
  expect(JSON.parse(w1.text).profiles.list[0]).toMatchObject({
    font: { face: 'BigBlueTermPlus Nerd Font Mono', size: 9, weight: 'normal', cellHeight: '1.0', cellWidth: '1.0ch' },
    intenseTextStyle: 'bright',
    antialiasingMode: 'aliased',
  })
  const w2 = updateWtSettingsWithState(w1.text, toWtScheme(tCmdPrompt), '{11111111-1111-1111-1111-111111111111}', {
    theme: tCmdPrompt,
    windowsFont: true,
    state: w1.state,
  })
  expect(JSON.parse(w2.text).profiles.list[0].font).toEqual({
    face: 'Lucida Console', size: 10, weight: 'normal', cellHeight: '1.05', cellWidth: '1.0ch',
  })
  const w3 = updateWtSettingsWithState(w2.text, toWtScheme(tWin31), '{11111111-1111-1111-1111-111111111111}', {
    theme: tWin31,
    windowsFont: true,
    state: w2.state,
  })
  expect(JSON.parse(w3.text).profiles.list[0].font.cellHeight).toBe('1.13')
  const w4 = updateWtSettingsWithState(w3.text, toWtScheme(tPowerShell), '{11111111-1111-1111-1111-111111111111}', {
    theme: tPowerShell,
    windowsFont: true,
    state: w3.state,
  })
  expect(JSON.parse(w4.text).profiles.list[0].font).toMatchObject({ face: 'Consolas', cellHeight: '1.17' })
  const w5 = updateWtSettingsWithState(w4.text, toWtScheme(tCampbell), '{11111111-1111-1111-1111-111111111111}', {
    theme: tCampbell,
    windowsFont: true,
    state: w4.state,
  })
  const w5Json = JSON.parse(w5.text)
  expect(w5Json.profiles.list[0].font).toMatchObject({ face: 'Cascadia Mono', size: 10, weight: 'normal', cellHeight: '1.2', cellWidth: '1.0ch' })
  expect(w5Json.profiles.list[0].intenseTextStyle).toBe('all')
  // Manual cellHeight edit in WT stays protected when switching themes and restoring
  w5Json.profiles.list[0].font.cellHeight = '1.45'
  const w6 = updateWtSettingsWithState(JSON.stringify(w5Json), toWtScheme(tQbasic), '{11111111-1111-1111-1111-111111111111}', {
    theme: tQbasic,
    windowsFont: true,
    font: retroFontOf(tQbasic, { installed: new Set(['BigBlueTermPlus Nerd Font Mono']) }),
    state: w5.state,
  })
  expect(w6.state.profiles?.['{11111111-1111-1111-1111-111111111111}']?.cellHeight?.userOwned).toBe(true)
  expect(JSON.parse(w6.text).profiles.list[0].font).toMatchObject({ face: 'BigBlueTermPlus Nerd Font Mono', size: 9, cellHeight: '1.45' })
  const wRestored = updateWtSettingsWithState(w6.text, toWtScheme(fallback), '{11111111-1111-1111-1111-111111111111}', {
    theme: fallback,
    windowsFont: false,
    state: w6.state,
  })
  expect(JSON.parse(wRestored.text).profiles.list[0].font).toEqual({ face: 'JetBrains Mono', size: 10, weight: 'medium', cellHeight: '1.45' })

  // Manual font.size = 17 and intenseTextStyle = "bold" edited on QBasic survive hops through Command Prompt & Campbell and stay protected back on QBasic!
  const qInit = JSON.stringify({
    theme: 'dark',
    profiles: { list: [{ guid: '{11111111-1111-1111-1111-111111111111}', font: { face: 'JetBrains Mono', size: 10 } }] },
  })
  const q1 = updateWtSettingsWithState(qInit, toWtScheme(tQbasic), '{11111111-1111-1111-1111-111111111111}', {
    theme: tQbasic,
    windowsFont: true,
    font: retroFontOf(tQbasic, { installed: new Set(['BigBlueTermPlus Nerd Font Mono']) }),
  })
  const q1Json = JSON.parse(q1.text)
  q1Json.profiles.list[0].font.size = 17
  q1Json.profiles.list[0].intenseTextStyle = 'bold'
  const qToCmd = updateWtSettingsWithState(JSON.stringify(q1Json), toWtScheme(tCmdPrompt), '{11111111-1111-1111-1111-111111111111}', {
    theme: tCmdPrompt,
    windowsFont: true,
    state: q1.state,
  })
  const qToCamp = updateWtSettingsWithState(qToCmd.text, toWtScheme(tCampbell), '{11111111-1111-1111-1111-111111111111}', {
    theme: tCampbell,
    windowsFont: true,
    state: qToCmd.state,
  })
  const qBack = updateWtSettingsWithState(qToCamp.text, toWtScheme(tQbasic), '{11111111-1111-1111-1111-111111111111}', {
    theme: tQbasic,
    windowsFont: true,
    font: retroFontOf(tQbasic, { installed: new Set(['BigBlueTermPlus Nerd Font Mono']) }),
    state: qToCamp.state,
  })
  const qBackJson = JSON.parse(qBack.text)
  expect(qBackJson.profiles.list[0].font.size).toBe(17)
  expect(qBackJson.profiles.list[0].intenseTextStyle).toBe('bold')
  const qExit = updateWtSettingsWithState(qBack.text, toWtScheme(fallback), '{11111111-1111-1111-1111-111111111111}', {
    theme: fallback,
    windowsFont: false,
    state: qBack.state,
  })
  expect(qExit.state).toEqual({})
  expect(JSON.parse(qExit.text).profiles.list[0].font.size).toBe(17)
  expect(JSON.parse(qExit.text).profiles.list[0].intenseTextStyle).toBe('bold')

  // Original "font": {} and explicit null fields round-trip identically on restore
  for (const initFont of [{}, { cellHeight: null, weight: null }]) {
    const emptyWt = JSON.stringify({
      theme: 'dark',
      profiles: { list: [{ guid: '{11111111-1111-1111-1111-111111111111}', font: initFont }] },
    })
    const emptyApplied = updateWtSettingsWithState(emptyWt, toWtScheme(tQbasic), '{11111111-1111-1111-1111-111111111111}', {
      theme: tQbasic,
      windowsFont: true,
      font: retroFontOf(tQbasic, { installed: new Set(['BigBlueTermPlus Nerd Font Mono']) }),
    })
    const emptyRestored = updateWtSettingsWithState(emptyApplied.text, toWtScheme(fallback), '{11111111-1111-1111-1111-111111111111}', {
      theme: fallback,
      windowsFont: false,
      state: emptyApplied.state,
    })
    expect(JSON.parse(emptyRestored.text).profiles.list[0].font).toEqual(initFont)
  }

  // Legacy flat fontSize: 17 (with defaults.font.size = 11 and no profile.font) is preserved into scalable Command Prompt and cleanly deleted on exit
  const flatWt = JSON.stringify({
    theme: 'dark',
    profiles: {
      defaults: { font: { size: 11 } },
      list: [{ guid: '{11111111-1111-1111-1111-111111111111}', fontSize: 17 }],
    },
  })
  expect(extractWtActiveFontSize(flatWt, '{11111111-1111-1111-1111-111111111111}')).toBe(17)
  const flatQ = updateWtSettingsWithState(flatWt, toWtScheme(tQbasic), '{11111111-1111-1111-1111-111111111111}', {
    theme: tQbasic,
    windowsFont: true,
    font: retroFontOf(tQbasic, { installed: new Set(['BigBlueTermPlus Nerd Font Mono']) }),
  })
  expect(extractWtActiveFontSize(flatQ.text, '{11111111-1111-1111-1111-111111111111}', flatQ.state)).toBe(17)
  const flatCmd = updateWtSettingsWithState(flatQ.text, toWtScheme(tCmdPrompt), '{11111111-1111-1111-1111-111111111111}', {
    theme: tCmdPrompt,
    windowsFont: true,
    state: flatQ.state,
  })
  expect(JSON.parse(flatCmd.text).profiles.list[0].font.size).toBe(17)
  const flatRestored = updateWtSettingsWithState(flatCmd.text, toWtScheme(fallback), '{11111111-1111-1111-1111-111111111111}', {
    theme: fallback,
    windowsFont: false,
    state: flatCmd.state,
  })
  expect(JSON.parse(flatRestored.text).profiles.list[0].font).toBeUndefined()
  expect(JSON.parse(flatRestored.text).profiles.list[0].fontSize).toBe(17)

  // Interrupted switch (mergeRestoring staging QBasic -> Command Prompt without writing WT) recovers Lucida Console and 1.05 on retry instead of marking BigBlueTermPlus userOwned
  const intCmd = updateWtSettingsWithState(q1.text, toWtScheme(tCmdPrompt), '{11111111-1111-1111-1111-111111111111}', {
    theme: tCmdPrompt,
    windowsFont: true,
    state: q1.state,
  })
  const intStaged = mergeRestoring(q1.state, intCmd.state)!
  const intRetry = updateWtSettingsWithState(q1.text, toWtScheme(tCmdPrompt), '{11111111-1111-1111-1111-111111111111}', {
    theme: tCmdPrompt,
    windowsFont: true,
    state: intStaged,
  })
  expect(intRetry.state.profiles?.['{11111111-1111-1111-1111-111111111111}']?.fontFace?.userOwned).toBeUndefined()
  expect(JSON.parse(intRetry.text).profiles.list[0].font).toEqual({
    face: 'Lucida Console', size: 10, weight: 'normal', cellHeight: '1.05', cellWidth: '1.0ch',
  })
  const intExit = updateWtSettingsWithState(intRetry.text, toWtScheme(fallback), '{11111111-1111-1111-1111-111111111111}', {
    theme: fallback,
    windowsFont: false,
    state: intRetry.state,
  })
  expect(JSON.parse(intExit.text).profiles.list[0].font).toEqual({ face: 'JetBrains Mono', size: 10 })

  // Twice-interrupted switch (QBasic -> Command Prompt staged & crashed twice before WT write) still recovers Lucida Console cleanly on retry #2
  const intDoubleStaged = mergeRestoring(intStaged, intRetry.state)!
  const intRetry2 = updateWtSettingsWithState(q1.text, toWtScheme(tCmdPrompt), '{11111111-1111-1111-1111-111111111111}', {
    theme: tCmdPrompt,
    windowsFont: true,
    state: intDoubleStaged,
  })
  expect(intRetry2.state.profiles?.['{11111111-1111-1111-1111-111111111111}']?.fontFace?.userOwned).toBeUndefined()
  expect(JSON.parse(intRetry2.text).profiles.list[0].font.face).toBe('Lucida Console')

  // Mixed interruption: QBasic -> Command Prompt writes WT Lucida Console while journal keeps intStaged -> PowerShell stages without WT write -> retry PowerShell switches cleanly without userOwned
  const mixedPsAttempt = updateWtSettingsWithState(intCmd.text, toWtScheme(tPowerShell), '{11111111-1111-1111-1111-111111111111}', {
    theme: tPowerShell,
    windowsFont: true,
    state: intStaged,
  })
  const mixedPsStaged = mergeRestoring(intStaged, mixedPsAttempt.state)!
  expect(mixedPsStaged.profiles?.['{11111111-1111-1111-1111-111111111111}']?.fontFace?.previousApplied).toBe('Lucida Console')
  const mixedPsRetry = updateWtSettingsWithState(intCmd.text, toWtScheme(tPowerShell), '{11111111-1111-1111-1111-111111111111}', {
    theme: tPowerShell,
    windowsFont: true,
    state: mixedPsStaged,
  })
  expect(mixedPsRetry.state.profiles?.['{11111111-1111-1111-1111-111111111111}']?.fontFace?.userOwned).toBeUndefined()
  expect(JSON.parse(mixedPsRetry.text).profiles.list[0].font.face).toBe('Consolas')
  const mixedExit = updateWtSettingsWithState(mixedPsRetry.text, toWtScheme(fallback), '{11111111-1111-1111-1111-111111111111}', {
    theme: fallback,
    windowsFont: false,
    state: mixedPsRetry.state,
  })
  expect(JSON.parse(mixedExit.text).profiles.list[0].font).toEqual({ face: 'JetBrains Mono', size: 10 })

  // First apply interrupted after staging preState and before WT write (including twice-interrupted retry!) still applies QBasic cleanly without marking JetBrains Mono userOwned
  const firstStaged = mergeRestoring(undefined, q1.state)!
  const firstRetry1 = updateWtSettingsWithState(qInit, toWtScheme(tQbasic), '{11111111-1111-1111-1111-111111111111}', {
    theme: tQbasic,
    windowsFont: true,
    font: retroFontOf(tQbasic, { installed: new Set(['BigBlueTermPlus Nerd Font Mono']) }),
    state: firstStaged,
  })
  expect(firstRetry1.state.profiles?.['{11111111-1111-1111-1111-111111111111}']?.fontFace?.userOwned).toBeUndefined()
  expect(JSON.parse(firstRetry1.text).profiles.list[0].font.face).toBe('BigBlueTermPlus Nerd Font Mono')
  const firstDoubleStaged = mergeRestoring(firstStaged, firstRetry1.state)!
  const firstRetry2 = updateWtSettingsWithState(qInit, toWtScheme(tQbasic), '{11111111-1111-1111-1111-111111111111}', {
    theme: tQbasic,
    windowsFont: true,
    font: retroFontOf(tQbasic, { installed: new Set(['BigBlueTermPlus Nerd Font Mono']) }),
    state: firstDoubleStaged,
  })
  expect(JSON.parse(firstRetry2.text).profiles.list[0].font.face).toBe('BigBlueTermPlus Nerd Font Mono')

  // Legacy Pass-1 journal missing `hadFontObject` on flat fontSize: 17 reads 17pt over 11pt defaults and deletes generated `font` on exit
  const pass1Wt = JSON.stringify({
    theme: 'dark',
    profiles: {
      defaults: { font: { size: 11 } },
      list: [{ guid: '{11111111-1111-1111-1111-111111111111}', fontSize: 17, font: { face: 'Lucida Console' } }],
    },
  })
  const pass1State = {
    profiles: {
      '{11111111-1111-1111-1111-111111111111}': { fontFace: { hadKey: false, applied: 'Lucida Console' } },
    },
  }
  expect(extractWtActiveFontSize(pass1Wt, '{11111111-1111-1111-1111-111111111111}', pass1State)).toBe(17)
  const pass1Exit = updateWtSettingsWithState(pass1Wt, toWtScheme(fallback), '{11111111-1111-1111-1111-111111111111}', {
    theme: fallback,
    windowsFont: false,
    state: pass1State,
  })
  expect(JSON.parse(pass1Exit.text).profiles.list[0].font).toBeUndefined()
  expect(JSON.parse(pass1Exit.text).profiles.list[0].fontSize).toBe(17)

  // updateHerdrRender creates, updates while preserving user keys like scope, and restores cleanly.
  const r1 = updateHerdrRender(undefined, { antialiasingMode: 'aliased', font: 'Lucida Console' })
  expect(JSON.parse(r1.text!)).toEqual({ antialiasingMode: 'aliased', font: 'Lucida Console' })
  const withScope = JSON.stringify({ ...JSON.parse(r1.text!), scope: 'all' }, null, 2) + '\n'
  const r2 = updateHerdrRender(withScope, { antialiasingMode: 'grayscale', font: '3270 Nerd Font Mono' }, {
    antialiasingMode: r1.antialiasingMode,
    renderFont: r1.renderFont,
  })
  expect(JSON.parse(r2.text!)).toEqual({ antialiasingMode: 'grayscale', font: '3270 Nerd Font Mono', scope: 'all' })
  const r3 = updateHerdrRender(r2.text, undefined, { antialiasingMode: r2.antialiasingMode, renderFont: r2.renderFont })
  expect(JSON.parse(r3.text!)).toEqual({ antialiasingMode: 'cleartype', scope: 'all' })
  expect(r3.antialiasingMode).toBeUndefined()
  expect(r3.renderFont).toBeUndefined()

  // Pre-existing render.json font filter + mode are both snapshotted and restored, and manual filter edits are preserved.
  const preRender = JSON.stringify({ antialiasingMode: 'grayscale', font: 'Consolas', scope: 'font' }, null, 2) + '\n'
  const rPre1 = updateHerdrRender(preRender, { antialiasingMode: 'aliased', font: 'Lucida Console' })
  expect(JSON.parse(rPre1.text!)).toEqual({ antialiasingMode: 'aliased', font: 'Lucida Console', scope: 'font' })
  const rPreRestored = updateHerdrRender(rPre1.text, undefined, {
    antialiasingMode: rPre1.antialiasingMode,
    renderFont: rPre1.renderFont,
  })
  expect(JSON.parse(rPreRestored.text!)).toEqual({ antialiasingMode: 'grayscale', font: 'Consolas', scope: 'font' })

  const manualFilter = JSON.stringify({ antialiasingMode: 'aliased', font: 'Lucida Console, Consolas' }, null, 2) + '\n'
  const rManual = updateHerdrRender(manualFilter, { antialiasingMode: 'grayscale', font: '3270 Nerd Font Mono' }, {
    antialiasingMode: r1.antialiasingMode,
    renderFont: r1.renderFont,
  })
  expect(rManual.renderFont?.userOwned).toBe(true)
  expect(JSON.parse(rManual.text!)).toEqual({ antialiasingMode: 'grayscale', font: 'Lucida Console, Consolas' })

  // Cleartype Windows theme -> --no-font strips Themmey's render.json font filter cleanly.
  const rCt = updateHerdrRender(undefined, { antialiasingMode: 'cleartype', font: 'Consolas' })
  const rCtOff = updateHerdrRender(rCt.text, undefined, { antialiasingMode: rCt.antialiasingMode, renderFont: rCt.renderFont })
  expect(JSON.parse(rCtOff.text!)).toEqual({ antialiasingMode: 'cleartype' })

  // fontUserOwned releases render.json antialiasingMode and font back to original.
  const r4 = updateHerdrRender(r2.text, { antialiasingMode: 'aliased', font: 'Consolas' }, {
    antialiasingMode: r2.antialiasingMode,
    renderFont: r2.renderFont,
  }, true)
  expect(JSON.parse(r4.text!)).toEqual({ antialiasingMode: 'cleartype', scope: 'all' })

  // Legacy state without renderFont infers applied font cleanly: preserves manual edit on restore, removes Themmey's font on reapply -> restore.
  const legacyRenderState = {
    font: { hadKey: true, original: 'Geist', applied: 'Lucida Console' },
    antialiasingMode: { hadKey: false, applied: 'aliased' },
  }
  const legacyManualEdit = JSON.stringify({ antialiasingMode: 'aliased', font: 'Custom Filter' }, null, 2) + '\n'
  const legacyManualOff = updateHerdrRender(legacyManualEdit, undefined, legacyRenderState)
  expect(JSON.parse(legacyManualOff.text!)).toEqual({ antialiasingMode: 'cleartype', font: 'Custom Filter' })

  const legacyClean = JSON.stringify({ antialiasingMode: 'aliased', font: 'Lucida Console' }, null, 2) + '\n'
  const legacyReapply = updateHerdrRender(legacyClean, { antialiasingMode: 'cleartype', font: 'Consolas' }, legacyRenderState)
  expect(JSON.parse(legacyReapply.text!)).toEqual({ antialiasingMode: 'cleartype', font: 'Consolas' })
  const legacyReapplyOff = updateHerdrRender(legacyReapply.text, undefined, {
    antialiasingMode: legacyReapply.antialiasingMode,
    renderFont: legacyReapply.renderFont,
  })
  expect(JSON.parse(legacyReapplyOff.text!)).toEqual({ antialiasingMode: 'cleartype' })

  // Crash recovery: if post-restore journal save failed (restoring:true, !hadKey) after writing cleartype, next aliased apply recovers instead of marking userOwned.
  const crashedRestore = updateHerdrRender(
    JSON.stringify({ antialiasingMode: 'cleartype' }, null, 2) + '\n',
    { antialiasingMode: 'aliased', font: 'Lucida Console' },
    {
      antialiasingMode: { hadKey: false, applied: 'aliased', restoring: true },
      renderFont: { hadKey: false, applied: 'Lucida Console', restoring: true },
    },
  )
  expect(crashedRestore.antialiasingMode?.userOwned).toBeUndefined()
  expect(JSON.parse(crashedRestore.text!)).toEqual({ antialiasingMode: 'aliased', font: 'Lucida Console' })
})

test('all 33 OS themes resolve era fonts, cursor specs, bold weights, WT window chrome, and Orca tokens', () => {
  const bySlug = (slug: string) => THEMES.find(t => t.slug === slug)!

  // Platform fallbacks & probes for the 15 new OS themes.
  const fontExpectations: Array<[string, string, string, string, string]> = [
    ['windows-95', 'Lucida Console', 'Monaco', 'DejaVu Sans Mono', 'aliased'],
    ['windows-98', 'Lucida Console', 'Monaco', 'DejaVu Sans Mono', 'aliased'],
    ['windows-xp', 'Lucida Console', 'Monaco', 'DejaVu Sans Mono', 'aliased'],
    ['windows-vista', 'Consolas', 'Menlo', 'DejaVu Sans Mono', 'cleartype'],
    ['windows-7', 'Consolas', 'Menlo', 'DejaVu Sans Mono', 'cleartype'],
    ['apple-ii', 'Lucida Console', 'Monaco', 'DejaVu Sans Mono', 'aliased'],
    ['classic-mac-os', 'Courier New', 'Monaco', 'DejaVu Sans Mono', 'aliased'],
    ['system-7', 'Courier New', 'Monaco', 'DejaVu Sans Mono', 'aliased'],
    ['mac-os-x-aqua', 'Consolas', 'Monaco', 'DejaVu Sans Mono', 'grayscale'],
    ['mac-os-x-pro', 'Consolas', 'Menlo', 'DejaVu Sans Mono', 'grayscale'],
    ['linux-tty', 'Lucida Console', 'Monaco', 'DejaVu Sans Mono', 'aliased'],
    ['xterm', 'Courier New', 'Monaco', 'DejaVu Sans Mono', 'aliased'],
    ['cde', 'Courier New', 'Monaco', 'DejaVu Sans Mono', 'aliased'],
    ['ubuntu-human', 'Consolas', 'Menlo', 'DejaVu Sans Mono', 'grayscale'],
    ['gnome-tango', 'Consolas', 'Menlo', 'DejaVu Sans Mono', 'grayscale'],
    ['phosphor-green', 'Lucida Console', 'Monaco', 'DejaVu Sans Mono', 'aliased'],
    ['ibm-3270', 'Lucida Console', 'Monaco', 'DejaVu Sans Mono', 'grayscale'],
    ['dec-vt220', 'Lucida Console', 'Monaco', 'DejaVu Sans Mono', 'aliased'],
    ['mac-os-x-homebrew', 'Consolas', 'Monaco', 'DejaVu Sans Mono', 'grayscale'],
    ['amiga-workbench', 'Lucida Console', 'Monaco', 'DejaVu Sans Mono', 'aliased'],
    ['commodore-64', 'Lucida Console', 'Monaco', 'DejaVu Sans Mono', 'aliased'],
    ['bbc-micro', 'Lucida Console', 'Monaco', 'DejaVu Sans Mono', 'aliased'],
    ['atari-st', 'Lucida Console', 'Monaco', 'DejaVu Sans Mono', 'aliased'],
    ['kde-breeze', 'Consolas', 'Menlo', 'DejaVu Sans Mono', 'grayscale'],
    ['haiku', 'Consolas', 'Menlo', 'DejaVu Sans Mono', 'grayscale'],
  ]
  for (const [slug, winFace, macFace, linuxFace, aa] of fontExpectations) {
    const theme = bySlug(slug)
    expect(isOsTheme(theme), slug).toBe(true)
    expect(retroFontOf(theme, { platform: 'windows' }), `${slug} win`).toEqual({ face: winFace, antialiasingMode: aa })
    expect(retroFontOf(theme, { platform: 'macos' }), `${slug} mac`).toEqual({ face: macFace, antialiasingMode: aa })
    expect(retroFontOf(theme, { platform: 'linux' }), `${slug} linux`).toEqual({ face: linuxFace, antialiasingMode: aa })
    expect(toOrcaRequest(theme), `${slug} orca`).toHaveProperty('tokens')
  }
  expect(toOrcaRequest(fallback)).not.toHaveProperty('tokens')

  // Installed optional probes override fallbacks cleanly.
  expect(retroFontOf(bySlug('linux-tty'), { platform: 'linux', installed: new Set(['PxPlus IBM VGA8', 'Terminus']) }).face).toBe('PxPlus IBM VGA8')
  expect(retroFontOf(bySlug('linux-tty'), { platform: 'linux', installed: new Set(['Terminus']) }).face).toBe('Terminus')
  expect(retroFontOf(bySlug('ms-dos'), { platform: 'windows', installed: new Set(['PxPlus IBM VGA 9x16', 'PxPlus IBM VGA8']) }).face).toBe('PxPlus IBM VGA 9x16')
  expect(retroFontOf(bySlug('xterm'), { platform: 'linux', installed: new Set(['Fixed 6x13', 'GohuFont']) }).face).toBe('Fixed 6x13')
  expect(retroFontOf(bySlug('ubuntu-human'), { platform: 'linux', installed: new Set(['DejaVu Sans Mono', 'Ubuntu Mono']) }).face).toBe('DejaVu Sans Mono')
  expect(retroFontOf(bySlug('ubuntu-human'), { platform: 'linux', installed: new Set(['Ubuntu Mono']) }).face).toBe('Ubuntu Mono')
  expect(retroFontOf(bySlug('ubuntu-human'), { platform: 'linux', installed: new Set(['Ubuntu Sans Mono']) }).face).toBe('Ubuntu Sans Mono')
  expect(retroFontOf(bySlug('classic-mac-os'), { platform: 'windows', installed: new Set(['Monaco']) }).face).toBe('Monaco')
  expect(retroFontOf(bySlug('mac-os-x-aqua'), { platform: 'windows', installed: new Set(['Anonymous Pro']) }).face).toBe('Anonymous Pro')
  expect(retroFontOf(bySlug('windows-vista'), { platform: 'linux', installed: new Set(['Inconsolata']) }).face).toBe('Inconsolata')
  expect(retroFontProbesFor('linux-tty', 'linux')[0]).toBe('PxPlus IBM VGA8')
  expect(retroFontProbesFor('ubuntu-human', 'linux')).toEqual(['DejaVu Sans Mono', 'Ubuntu Mono', 'Ubuntu Sans Mono'])
  expect(retroFontProbesFor('windows-vista', 'windows')).toEqual([])
  expect(retroFontProbesFor('windows-vista', 'linux')).toEqual(['Consolas', 'Inconsolata'])

  // Cursor specs across all 23 OS themes.
  const cursorExpectations: Array<[string, 'block' | 'bar' | 'underline', string, boolean]> = [
    ['ms-dos', 'underline', 'vintage', true],
    ['qbasic', 'underline', 'vintage', true],
    ['phosphor-amber', 'block', 'filledBox', false],
    ['campbell', 'bar', 'bar', true],
    ['windows-95', 'underline', 'vintage', true],
    ['windows-98', 'underline', 'vintage', true],
    ['windows-xp', 'underline', 'vintage', true],
    ['windows-vista', 'underline', 'vintage', true],
    ['windows-7', 'underline', 'vintage', true],
    ['apple-ii', 'block', 'filledBox', true],
    ['classic-mac-os', 'block', 'filledBox', true],
    ['system-7', 'bar', 'bar', true],
    ['mac-os-x-aqua', 'bar', 'bar', true],
    ['mac-os-x-pro', 'block', 'filledBox', false],
    ['linux-tty', 'underline', 'vintage', true],
    ['xterm', 'block', 'filledBox', false],
    ['cde', 'block', 'filledBox', true],
    ['ubuntu-human', 'block', 'filledBox', true],
    ['gnome-tango', 'block', 'filledBox', true],
    ['phosphor-green', 'underline', 'vintage', true],
    ['ibm-3270', 'underline', 'vintage', false],
    ['dec-vt220', 'block', 'filledBox', true],
    ['mac-os-x-homebrew', 'block', 'filledBox', false],
    ['amiga-workbench', 'block', 'filledBox', false],
    ['commodore-64', 'block', 'filledBox', true],
    ['bbc-micro', 'underline', 'vintage', true],
    ['atari-st', 'block', 'filledBox', true],
    ['kde-breeze', 'block', 'filledBox', false],
    ['haiku', 'block', 'filledBox', true],
  ]
  for (const [slug, shape, wtShape, blink] of cursorExpectations) {
    const t = bySlug(slug)
    expect(retroCursorSpecOf(t), slug).toEqual({ shape, wtShape, blink })
    expect(retroCursorOf(t), slug).toBe(wtShape)
  }

  // wtIntenseTextStyle rule: omitted on Campbell (preserves WT default 'bright') and 700-bold Unix/macOS eras;
  // 'bright' on 16-color VGA/VT/conhost eras (preserves SGR 1 intensity without faux bold); 'none' on 1-bit monochrome Mac/Apple II eras.
  for (const slug of ['mac-os-x-aqua', 'mac-os-x-pro', 'xterm', 'cde', 'ubuntu-human', 'gnome-tango', 'mac-os-x-homebrew', 'kde-breeze', 'haiku']) {
    const t = bySlug(slug)
    const m = retroMetricsOf(retroFontOf(t), { themeSlug: slug, wtPointSize: 10 })
    expect(m.herdrBoldWeight, slug).toBe(700)
    expect(m.wtIntenseTextStyle, slug).toBeUndefined()
  }
  const campbellMetrics = retroMetricsOf(retroFontOf(bySlug('campbell')), { themeSlug: 'campbell', wtPointSize: 10 })
  expect(campbellMetrics.herdrBoldWeight).toBe(400)
  expect(campbellMetrics.wtIntenseTextStyle).toBeUndefined()
  for (const slug of ['powershell', 'windows-vista', 'windows-7', 'windows-3-1', 'command-prompt', 'command-silver', 'ms-dos', 'qbasic', 'phosphor-amber', 'windows-95', 'windows-98', 'windows-xp', 'linux-tty', 'phosphor-green', 'ibm-3270', 'dec-vt220', 'amiga-workbench', 'commodore-64']) {
    const t = bySlug(slug)
    const m = retroMetricsOf(retroFontOf(t), { themeSlug: slug, wtPointSize: 10 })
    expect(m.herdrBoldWeight, slug).toBe(400)
    expect(m.wtIntenseTextStyle, slug).toBe('bright')
  }
  for (const slug of ['apple-ii', 'classic-mac-os', 'system-7', 'atari-st', 'bbc-micro']) {
    const t = bySlug(slug)
    const m = retroMetricsOf(retroFontOf(t), { themeSlug: slug, wtPointSize: 10 })
    expect(m.herdrBoldWeight, slug).toBe(400)
    expect(m.wtIntenseTextStyle, slug).toBe('none')
  }

  // WT window colors for the 5 new Windows themes.
  expect(toWtWindowTheme(bySlug('windows-95')).tabRow.background).toBe('#000080')
  expect(toWtWindowTheme(bySlug('windows-98')).window.frame).toBe('#A6CAF0')
  expect(toWtWindowTheme(bySlug('windows-xp')).tabRow.background).toBe('#0054E3')
  expect(toWtWindowTheme(bySlug('windows-vista')).tabRow.background).toBe('#102436')
  expect(toWtWindowTheme(bySlug('windows-7')).tabRow.background).toBe('#B9D1EA')
  expect(toWtWindowTheme(bySlug('phosphor-green')).window.frame).toBe('#006C32')
  expect(toWtWindowTheme(bySlug('ibm-3270')).window.frame).toBe('#1F7A3A')
  // Upstream palettes stay pinned where readable: x3270 3.3 3279 scheme, GNOME Tango, Terminal.app Pro.
  expect(bySlug('ibm-3270').colors.bg).toBe('#000000')
  expect(bySlug('ibm-3270').ansi).toMatchObject({ blue: '#00BFFF', purple: '#FFC0CB', cyan: '#40E0D0', white: '#FFFFFF', brightBlack: '#BEBEBE', brightRed: '#FFA500', brightPurple: '#A020F0', brightGreen: '#98FB98', brightCyan: '#AEEEEE' })
  expect(bySlug('gnome-tango').colors.fg).toBe('#D3D7CF')
  expect(bySlug('mac-os-x-pro').colors).toMatchObject({ bg: '#000000', fg: '#F2F2F2' })
  // Bundled era fonts win once installed: Topaz for the Amiga, Glass TTY for the VT220, IBM 3270 for the mainframe.
  expect(retroFontOf(bySlug('amiga-workbench'), { platform: 'windows', installed: new Set(['Topaz Unicode KS13', 'PxPlus IBM VGA8']) }).face).toBe('Topaz Unicode KS13')
  expect(retroFontOf(bySlug('dec-vt220'), { platform: 'linux', installed: new Set(['Glass TTY VT220', 'VT323']) }).face).toBe('Glass TTY VT220')
  expect(retroFontOf(bySlug('ibm-3270'), { platform: 'macos', installed: new Set(['3270 Nerd Font Mono']) })).toEqual({ face: '3270 Nerd Font Mono', antialiasingMode: 'grayscale' })
  expect(retroFontOf(bySlug('commodore-64'), { platform: 'windows', installed: new Set(['Pet Me 64', 'PxPlus IBM VGA8']) }).face).toBe('Pet Me 64')
  expect(retroFontOf(bySlug('commodore-64'), { platform: 'windows', installed: new Set(['PxPlus IBM VGA8']) }).face).toBe('PxPlus IBM VGA8')
  expect(retroFontOf(bySlug('kde-breeze'), { platform: 'linux', installed: new Set(['Hack', 'DejaVu Sans Mono']) }).face).toBe('Hack')
  expect(retroFontOf(bySlug('haiku'), { platform: 'linux', installed: new Set(['DejaVu Sans Mono']) }).face).toBe('DejaVu Sans Mono')
  expect(retroFontOf(bySlug('mac-os-x-homebrew'), { platform: 'macos', installed: new Set(['Andale Mono', 'Monaco']) }).face).toBe('Andale Mono')
  expect(retroHerdrFontSizeOf('Topaz Unicode KS13')).toBe(16)
  expect(retroHerdrFontSizeOf('Pet Me 64')).toBe(16)
  // Herdr multiplies font_size by its zoom: bitmap faces land back on their native strike, vector faces keep their size.
  expect(herdrZoomedGridSize({ fixedSize: true, herdrFontSize: 16 }, 0.8999999761581421)).toBe(17.7778)
  expect(Math.abs(Math.fround(17.7778) * Math.fround(0.8999999761581421) - 16) < 0.001).toBe(true)
  expect(herdrZoomedGridSize({ fixedSize: true, herdrFontSize: 16 }, 1.5)).toBe(21.3333)
  expect(herdrZoomedGridSize({ fixedSize: true, herdrFontSize: 16 }, 1)).toBe(16)
  expect(herdrZoomedGridSize({ fixedSize: true, herdrFontSize: 16 }, 'x')).toBe(16)
  expect(herdrZoomedGridSize({ fixedSize: false, herdrFontSize: 13.3333 }, 0.9)).toBe(13.3333)
  expect(herdrZoomedGridSize({ fixedSize: false, herdrFontSize: 13.3333 }, 0.9, 'Anonymous Pro')).toBe(14.4444)
  expect(herdrZoomedGridSize({ fixedSize: false, herdrFontSize: 13.3333 }, 1, 'Anonymous Pro')).toBe(13.3333)
  const amigaSpec = retroFontOf(bySlug('amiga-workbench'), { platform: 'windows', installed: new Set(['Topaz Unicode KS13']) })
  const amigaHerdrFonts = updateHerdrFonts(JSON.stringify({ zoom: 0.9, font: 'Cascadia Mono', ui_font: 'Geist' }), amigaSpec, {}, { themeSlug: 'amiga-workbench' })
  // Bitmap faces stay out of ui_font: mod text sizes never land on the pixel grid.
  expect(JSON.parse(amigaHerdrFonts.text)).toMatchObject({ font: 'Topaz Unicode KS13', ui_font: 'Geist', font_size: 17.7778 })
  const aquaSpec = retroFontOf(bySlug('mac-os-x-aqua'), { platform: 'windows', installed: new Set(['Anonymous Pro']) })
  const aquaHerdrFonts = updateHerdrFonts(JSON.stringify({ zoom: 0.9, font: 'Cascadia Mono', ui_font: 'Geist' }), aquaSpec, {}, { themeSlug: 'mac-os-x-aqua' })
  expect(JSON.parse(aquaHerdrFonts.text)).toMatchObject({ font: 'Anonymous Pro', ui_font: 'Geist', font_size: 14.4444 })
  // Amiga Workbench chrome stays darker than #0055aa so Herdr preserves the vivid orange pen instead of bleaching it to pale peach.
  const amigaHerdr = toHerdrColors(bySlug('amiga-workbench'))
  expect(amigaHerdr.background).toBe('#0055aa')
  expect(amigaHerdr.accent).toBe('#ff9d2e')
  expect(contrast(amigaHerdr.background!, amigaHerdr.accent!)).toBeGreaterThanOrEqual(TERMINAL_CONTRAST)

  // WT accepts non-Windows OS themes for cursorShape + retro font without writing WT window chrome.
  const wtBase = JSON.stringify({
    theme: 'dark',
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', cursorShape: 'vintage', font: { face: 'JetBrains Mono', size: 10 } }] },
  })
  const macPro = bySlug('mac-os-x-pro')
  const wtMac = updateWtSettingsWithState(wtBase, toWtScheme(macPro), undefined, {
    theme: macPro,
    windowsFont: true,
    font: retroFontOf(macPro, { platform: 'windows' }),
  })
  const wtMacJson = JSON.parse(wtMac.text)
  expect(wtMacJson.theme).toBe('dark')
  expect(wtMacJson.themes).toBeUndefined()
  expect(wtMacJson.profiles.list[0].cursorShape).toBe('filledBox')
  expect(wtMacJson.profiles.list[0].font).toEqual({
    face: 'Consolas', size: 10, weight: 'normal', cellHeight: '1.15', cellWidth: '1.0ch',
  })
  expect(wtMacJson.profiles.list[0].intenseTextStyle).toBeUndefined()
  expect(wtMacJson.profiles.list[0].antialiasingMode).toBe('grayscale')
  const wtMacRestored = updateWtSettingsWithState(wtMac.text, toWtScheme(fallback), undefined, { theme: fallback, state: wtMac.state })
  expect(JSON.parse(wtMacRestored.text).profiles.list[0]).toMatchObject({
    cursorShape: 'vintage',
    font: { face: 'JetBrains Mono', size: 10 },
  })
})

test('VS Code retro state handles cursor, weights, line height, legacy migration, userOwned, and multi-key JSONC cleanup', () => {
  const bySlug = (slug: string) => THEMES.find(t => t.slug === slug)!
  const ubuntu = bySlug('ubuntu-human')
  const xterm = bySlug('xterm')
  const barTheme = bySlug('system-7')

  // Legacy flat RetroSlot<string> normalizes cleanly and restores original fontFamily.
  expect(normalizeVscodeRetroState(undefined)).toBeUndefined()
  const legacySlot = { hadKey: true, original: 'Fira Code', applied: 'Lucida Console' }
  expect(normalizeVscodeRetroState(legacySlot)).toEqual({ fontFamily: legacySlot })
  const legacyDisk = '{\n  "terminal.integrated.fontFamily": "Lucida Console"\n}\n'
  const legacyMigrated = updateVscodeSettingsWithState(legacyDisk, fallback, { slot: legacySlot })
  expect(parseJsonc(legacyMigrated.text)['terminal.integrated.fontFamily']).toBe('Fira Code')
  expect(legacyMigrated.slot).toBeUndefined()

  // Applying OS theme with windowsFont=false sets cursorStyle + cursorBlinking only.
  const baseJsonc = '{\n  // user comment\n  "editor.fontSize": 14,\n  "terminal.integrated.cursorStyle": "line" // keep comment\n}\n'
  // Omitted fontOpt leaves terminal.integrated.* untouched (degraded fallback); empty options {} on an OS theme applies cursor-only.
  expect(updateVscodeSettingsWithState(baseJsonc, xterm).text).not.toContain('cursorBlinking')
  const omittedOpt = updateVscodeSettingsWithState(baseJsonc, xterm, {})
  const omittedJson = parseJsonc(omittedOpt.text)
  expect(omittedJson['terminal.integrated.cursorStyle']).toBe('block')
  expect(omittedJson['terminal.integrated.cursorBlinking']).toBe(false)
  expect(omittedJson['terminal.integrated.fontFamily']).toBeUndefined()
  const omittedRestored = updateVscodeSettingsWithState(omittedOpt.text, fallback, { slot: omittedOpt.slot })
  expect(parseJsonc(omittedRestored.text)['terminal.integrated.cursorStyle']).toBe('line')
  expect(parseJsonc(omittedRestored.text)['terminal.integrated.cursorBlinking']).toBeUndefined()

  const cursorOnly = updateVscodeSettingsWithState(baseJsonc, xterm, { windowsFont: false })
  const cursorOnlyJson = parseJsonc(cursorOnly.text)
  expect(cursorOnlyJson['terminal.integrated.cursorStyle']).toBe('block')
  expect(cursorOnlyJson['terminal.integrated.cursorBlinking']).toBe(false)
  expect(cursorOnlyJson['terminal.integrated.fontFamily']).toBeUndefined()
  expect(cursorOnlyJson['terminal.integrated.fontWeight']).toBeUndefined()

  // Enabling windowsFont=true sets fontFamily, fontWeight, fontWeightBold, lineHeight.
  const withFont = updateVscodeSettingsWithState(cursorOnly.text, ubuntu, {
    windowsFont: true,
    retroFont: { face: 'Ubuntu Mono', antialiasingMode: 'grayscale' },
    slot: cursorOnly.slot,
  })
  const withFontJson = parseJsonc(withFont.text)
  expect(withFontJson['terminal.integrated.fontFamily']).toBe('Ubuntu Mono')
  expect(withFontJson['terminal.integrated.fontWeight']).toBe('normal')
  expect(withFontJson['terminal.integrated.fontWeightBold']).toBe('bold')
  expect(withFontJson['terminal.integrated.lineHeight']).toBe(1.05)
  expect(withFontJson['terminal.integrated.cursorStyle']).toBe('block')
  expect(withFontJson['terminal.integrated.cursorBlinking']).toBe(true)

  // Manual fontFamily edit marks fontFamily.userOwned and releases fontWeight/fontWeightBold/lineHeight while keeping cursor independent!
  const userEdited = withFont.text.replace('"Ubuntu Mono"', '"JetBrains Mono"')
  const afterUserEdit = updateVscodeSettingsWithState(userEdited, barTheme, {
    windowsFont: true,
    retroFont: { face: 'Consolas', antialiasingMode: 'cleartype' },
    slot: withFont.slot,
  })
  const afterUserJson = parseJsonc(afterUserEdit.text)
  expect(afterUserEdit.slot?.fontFamily?.userOwned).toBe(true)
  expect(afterUserJson['terminal.integrated.fontFamily']).toBe('JetBrains Mono')
  expect(afterUserJson['terminal.integrated.fontWeight']).toBeUndefined()
  expect(afterUserJson['terminal.integrated.fontWeightBold']).toBeUndefined()
  expect(afterUserJson['terminal.integrated.lineHeight']).toBeUndefined()
  expect(afterUserJson['terminal.integrated.cursorStyle']).toBe('line')
  expect(afterUserJson['terminal.integrated.cursorBlinking']).toBe(true)

  // Multi-key consecutive trailing JSONC deletion restores cleanly without dangling commas.
  const multiTrailing = [
    '{',
    '  "editor.fontSize": 14, // keep me',
    '  "terminal.integrated.fontFamily": "Ubuntu Mono",',
    '  "terminal.integrated.fontWeight": "normal",',
    '  "terminal.integrated.fontWeightBold": "bold",',
    '  // trailing comment',
    '  "terminal.integrated.lineHeight": 1.05',
    '}',
    '',
  ].join('\n')
  const multiApplied = updateVscodeSettingsWithState(
    '{\n  "editor.fontSize": 14 // keep me\n}\n',
    ubuntu,
    { windowsFont: true, retroFont: { face: 'Ubuntu Mono', antialiasingMode: 'grayscale' } },
  )
  const multiRestored = updateVscodeSettingsWithState(
    multiTrailing.replace('"editor.fontSize": 14, // keep me', `"workbench.colorTheme": "Default Dark Modern",\n  "workbench.colorCustomizations": {},\n  "editor.tokenColorCustomizations": {},\n  "editor.fontSize": 14, // keep me`),
    fallback,
    { slot: multiApplied.slot },
  )
  const multiParsed = parseJsonc(multiRestored.text)
  expect(multiParsed['editor.fontSize']).toBe(14)
  expect(multiParsed['terminal.integrated.fontFamily']).toBeUndefined()
  expect(multiParsed['terminal.integrated.fontWeight']).toBeUndefined()
  expect(multiParsed['terminal.integrated.fontWeightBold']).toBeUndefined()
  expect(multiParsed['terminal.integrated.lineHeight']).toBeUndefined()
  expect(multiRestored.text).toContain('// trailing comment')
})

test('Ghostty, Kitty, Alacritty, and iTerm2 apply and restore OS retro styling while keeping non-OS output identical', () => {
  const bySlug = (slug: string) => THEMES.find(t => t.slug === slug)!
  const macPro = bySlug('mac-os-x-pro')
  const ubuntu = bySlug('ubuntu-human')
  const msdos = bySlug('ms-dos')

  // Ghostty: unquoting, trailing # comments, comment-only reset (`font-family = # reset`), ordered font-family fallback stack + empty reset, CRLF preservation, userOwned, and !hadKey cleanup.
  const ghosttyInit = [
    '# top comment',
    'font-family = # reset',
    "font-family = 'Fira Code' # user font",
    'font-family = "Cascadia Code"',
    'cursor-style = bar',
    'theme = old',
    '',
  ].join('\r\n')
  const g1 = updateGhosttyConfigWithState(ghosttyInit, {
    theme: ubuntu,
    windowsFont: true,
    font: { face: 'Ubuntu Mono', antialiasingMode: 'grayscale' },
  })
  expect(g1.text.match(/^font-family\b/gm)).toHaveLength(1)
  expect(g1.text).toContain('theme = themmey\r\n')
  expect(g1.text).toContain('font-family = "Ubuntu Mono"\r\n')
  expect(g1.text).toContain('adjust-cell-height = 5%\r\n')
  expect(g1.text).toContain('cursor-style = block\r\n')
  expect(g1.text).toContain('cursor-style-blink = true\r\n')
  expect(g1.state.fontFamily?.original).toEqual(['', 'Fira Code', 'Cascadia Code'])

  // Switching to --no-font restores the full ordered font-family stack & removes adjust-cell-height while keeping cursor.
  const gNoFont = updateGhosttyConfigWithState(g1.text, { theme: macPro, windowsFont: false }, g1.state)
  expect(gNoFont.text).toContain('font-family = ""\r\nfont-family = "Fira Code"\r\nfont-family = "Cascadia Code"\r\n')
  expect(gNoFont.text).not.toContain('adjust-cell-height')
  expect(gNoFont.text).toContain('cursor-style = block\r\n')
  expect(gNoFont.text).toContain('cursor-style-blink = false\r\n')

  // Leaving OS themes restores cursor-style and deletes !hadKey cursor-style-blink.
  const gExit = updateGhosttyConfigWithState(gNoFont.text, { theme: fallback }, gNoFont.state)
  expect(gExit.text).toContain('# top comment\r\n')
  expect(gExit.text).toContain('cursor-style = bar\r\n')
  expect(gExit.text).not.toContain('cursor-style-blink')
  expect(gExit.state).toEqual({})

  // Ghostty userOwned font-family (including adding a fallback line) releases adjust-cell-height.
  const gManual = updateGhosttyConfigWithState(
    g1.text.replace('font-family = "Ubuntu Mono"', 'font-family = JetBrains Mono'),
    { theme: macPro, windowsFont: true, font: { face: 'Menlo', antialiasingMode: 'grayscale' } },
    g1.state,
  )
  expect(gManual.state.fontFamily?.userOwned).toBe(true)
  expect(gManual.text).toContain('font-family = JetBrains Mono')
  expect(gManual.text).not.toContain('adjust-cell-height')
  const gFallbackEdit = updateGhosttyConfigWithState(
    g1.text.replace('font-family = "Ubuntu Mono"', 'font-family = "Ubuntu Mono"\r\nfont-family = "Symbols Nerd Font"'),
    { theme: macPro, windowsFont: true, font: { face: 'Menlo', antialiasingMode: 'grayscale' } },
    g1.state,
  )
  expect(gFallbackEdit.state.fontFamily?.userOwned).toBe(true)
  expect(gFallbackEdit.text).toContain('font-family = "Symbols Nerd Font"')
  expect(gFallbackEdit.text).not.toContain('adjust-cell-height')

  // Ghostty preserves literal backslashes, embedded double quotes, and UTF-8 BOM first-line keys on apply and restore.
  const ghosttyBackslash = 'font-family = "Example\\Mono"\n'
  const gBsApply = updateGhosttyConfigWithState(ghosttyBackslash, {
    theme: ubuntu,
    windowsFont: true,
    font: { face: 'Ubuntu Mono', antialiasingMode: 'grayscale' },
  })
  expect(gBsApply.state.fontFamily?.original).toBe('Example\\Mono')
  const gBsRestore = updateGhosttyConfigWithState(gBsApply.text, { theme: fallback }, gBsApply.state)
  expect(gBsRestore.text).toContain('font-family = "Example\\Mono"\n')

  const ghosttyQuoteInner = 'font-family = "Font\\"Mono"\n'
  const gQiApply = updateGhosttyConfigWithState(ghosttyQuoteInner, {
    theme: ubuntu,
    windowsFont: true,
    font: { face: 'Ubuntu Mono', antialiasingMode: 'grayscale' },
  })
  expect(gQiApply.state.fontFamily?.original).toBe('Font\\"Mono')
  const gQiRestore = updateGhosttyConfigWithState(gQiApply.text, { theme: fallback }, gQiApply.state)
  expect(gQiRestore.text).toContain('font-family = "Font\\"Mono"\n')

  const ghosttyBareQuote = 'font-family = JetBrains "Mono"\n'
  const gBqApply = updateGhosttyConfigWithState(ghosttyBareQuote, {
    theme: ubuntu,
    windowsFont: true,
    font: { face: 'Ubuntu Mono', antialiasingMode: 'grayscale' },
  })
  expect(gBqApply.state.fontFamily?.original).toBe('JetBrains "Mono"')
  const gBqRestore = updateGhosttyConfigWithState(gBqApply.text, { theme: fallback }, gBqApply.state)
  expect(gBqRestore.text).toContain('font-family = "JetBrains "Mono""\n')

  const ghosttyBom = '\uFEFFfont-family = "Fira Code"\ntheme = old\n'
  const gBomApply = updateGhosttyConfigWithState(ghosttyBom, {
    theme: ubuntu,
    windowsFont: true,
    font: { face: 'Ubuntu Mono', antialiasingMode: 'grayscale' },
  })
  expect(gBomApply.text.startsWith('\uFEFFfont-family = "Ubuntu Mono"\n')).toBe(true)
  expect(gBomApply.text.match(/^\uFEFF?font-family\b/gm)).toHaveLength(1)
  const gBomRestore = updateGhosttyConfigWithState(gBomApply.text, { theme: fallback }, gBomApply.state)
  expect(gBomRestore.text).toBe('\uFEFFfont-family = "Fira Code"\ntheme = themmey\n')

  const ghosttyBomThemeFirst = '\uFEFFtheme = old\nfont-family = "Fira Code"\n'
  const gBomThemeApply = updateGhosttyConfigWithState(ghosttyBomThemeFirst, {
    theme: ubuntu,
    windowsFont: true,
    font: { face: 'Ubuntu Mono', antialiasingMode: 'grayscale' },
  })
  expect(gBomThemeApply.text).toBe(
    '\uFEFFtheme = themmey\nfont-family = "Ubuntu Mono"\nadjust-cell-height = 5%\ncursor-style = block\ncursor-style-blink = true\n',
  )

  const ghosttyCommentQuotes = 'font-family = "Fira Code" # formerly "Monaco"\n'
  const gCqApply = updateGhosttyConfigWithState(ghosttyCommentQuotes, {
    theme: ubuntu,
    windowsFont: true,
    font: { face: 'Ubuntu Mono', antialiasingMode: 'grayscale' },
  })
  expect(gCqApply.state.fontFamily?.original).toBe('Fira Code')
  const gCqRestore = updateGhosttyConfigWithState(gCqApply.text, { theme: fallback }, gCqApply.state)
  expect(gCqRestore.text).toContain('font-family = "Fira Code"\n')

  const ghosttyHashInQuotes = 'font-family = "Name"#2" # old default\n'
  const gHqApply = updateGhosttyConfigWithState(ghosttyHashInQuotes, {
    theme: ubuntu,
    windowsFont: true,
    font: { face: 'Ubuntu Mono', antialiasingMode: 'grayscale' },
  })
  expect(gHqApply.state.fontFamily?.original).toBe('Name"#2')
  const gHqRestore = updateGhosttyConfigWithState(gHqApply.text, { theme: fallback }, gHqApply.state)
  expect(gHqRestore.text).toContain('font-family = "Name"#2"\n')

  const ghosttySingleQuotedQuoteHash = 'font-family = \'Name" #2\'\n'
  const gSqApply = updateGhosttyConfigWithState(ghosttySingleQuotedQuoteHash, {
    theme: ubuntu,
    windowsFont: true,
    font: { face: 'Ubuntu Mono', antialiasingMode: 'grayscale' },
  })
  expect(gSqApply.state.fontFamily?.original).toBe('Name" #2')
  const gSqRestore = updateGhosttyConfigWithState(gSqApply.text, { theme: fallback }, gSqApply.state)
  expect(gSqRestore.text).toContain('font-family = "Name" #2"\n')
  const gSqReapply = updateGhosttyConfigWithState(gSqRestore.text, {
    theme: ubuntu,
    windowsFont: true,
    font: { face: 'Ubuntu Mono', antialiasingMode: 'grayscale' },
  }, gSqRestore.state)
  expect(gSqReapply.state.fontFamily?.original).toBe('Name" #2')

  // Multi-boundary scan handles inner quote + `#` inside outer quotes followed by an inline comment.
  const ghosttyMultiBoundaryDbl = 'font-family = "Name" #2" # old default\n'
  const gMbDbl = updateGhosttyConfigWithState(ghosttyMultiBoundaryDbl, {
    theme: ubuntu,
    windowsFont: true,
    font: { face: 'Ubuntu Mono', antialiasingMode: 'grayscale' },
  })
  expect(gMbDbl.state.fontFamily?.original).toBe('Name" #2')
  expect(updateGhosttyConfigWithState(gMbDbl.text, { theme: fallback }, gMbDbl.state).text).toContain('font-family = "Name" #2"\n')

  const ghosttyMultiBoundarySgl = "font-family = 'Name' #2' # old default\n"
  const gMbSgl = updateGhosttyConfigWithState(ghosttyMultiBoundarySgl, {
    theme: ubuntu,
    windowsFont: true,
    font: { face: 'Ubuntu Mono', antialiasingMode: 'grayscale' },
  })
  expect(gMbSgl.state.fontFamily?.original).toBe("Name' #2")
  expect(updateGhosttyConfigWithState(gMbSgl.text, { theme: fallback }, gMbSgl.state).text).toContain('font-family = "Name\' #2"\n')

  const ghosttyApostropheComment = "font-family = 'Menlo' # user's default\n"
  const gAcApply = updateGhosttyConfigWithState(ghosttyApostropheComment, {
    theme: ubuntu,
    windowsFont: true,
    font: { face: 'Ubuntu Mono', antialiasingMode: 'grayscale' },
  })
  expect(gAcApply.state.fontFamily?.original).toBe('Menlo')
  expect(updateGhosttyConfigWithState(gAcApply.text, { theme: fallback }, gAcApply.state).text).toBe(
    'font-family = "Menlo"\ntheme = themmey\n',
  )

  // Kitty: non-OS and omitted retro keep exact color-only output; OS retro emits cursor + font + expanded precedence.
  expect(toKittyTheme(fallback, { font: { face: 'Menlo', antialiasingMode: 'grayscale' } })).toBe(toKittyTheme(fallback))
  expect(toKittyTheme(ubuntu)).not.toContain('cursor_shape')
  const kUbuntu = toKittyTheme(ubuntu, { font: { face: 'Ubuntu Mono', antialiasingMode: 'grayscale' } })
  expect(kUbuntu).toContain('cursor_shape block\n')
  expect(kUbuntu).toContain('cursor_blink_interval 0.5\n')
  expect(kUbuntu).toContain('font_family Ubuntu Mono\n')
  expect(kUbuntu).toContain('bold_font auto\n')
  expect(kUbuntu).toContain('disable_ligatures always\n')
  expect(kUbuntu).toContain('modify_font cell_height 105%\n')
  const kDos = toKittyTheme(msdos, { font: { face: 'Lucida Console', antialiasingMode: 'aliased' } })
  expect(kDos).toContain('bold_font Lucida Console\n')
  expect(kDos).not.toContain('modify_font cell_height')

  const kittyPrior = 'include themmey.conf\nfont_family JetBrains Mono\ncursor_shape beam\nmodify_font cell_height 110%\n'
  const kittyMoved = updateKittyConfig(kittyPrior)
  expect(kittyMoved.trimEnd().endsWith('include themmey.conf')).toBe(true)
  expect(updateKittyConfig(kittyMoved)).toBe(kittyMoved)

  // Alacritty: non-OS and omitted retro unchanged; OS retro adds [cursor.style], [font.normal] (no style), conditional [font.bold], [font.offset].
  expect(toAlacrittyTheme(fallback, { font: { face: 'Menlo', antialiasingMode: 'grayscale' } })).toBe(toAlacrittyTheme(fallback))
  expect(toAlacrittyTheme(ubuntu)).not.toContain('[cursor.style]')
  const aUbuntu = toAlacrittyTheme(ubuntu, { font: { face: 'Ubuntu Mono', antialiasingMode: 'grayscale' } })
  expect(aUbuntu).toContain('[cursor.style]\nshape = "Block"\nblinking = "On"')
  expect(aUbuntu).toContain('[font.normal]\nfamily = "Ubuntu Mono"\n\n')
  expect(aUbuntu).not.toContain('[font.bold]')
  expect(aUbuntu).toContain('[font.offset]\ny = 1\n')
  const aDos = toAlacrittyTheme(msdos, { font: { face: 'Lucida Console', antialiasingMode: 'aliased' } })
  expect(aDos).toContain('[font.bold]\nfamily = "Lucida Console"\nstyle = "Regular"')
  expect(aDos).toContain('[font.offset]\ny = 0\n')

  // iTerm2: non-OS and omitted retro unchanged; OS retro adds cursor + PostScript font name + spacing properties.
  expect(toItermDynamicProfile(fallback, { font: { face: 'Menlo', antialiasingMode: 'grayscale' } })).toBe(toItermDynamicProfile(fallback))
  const itermAqua = JSON.parse(toItermDynamicProfile(bySlug('mac-os-x-aqua'), { font: { face: 'Monaco', antialiasingMode: 'grayscale' } })).Profiles[0]
  expect(itermAqua['Cursor Type']).toBe(1)
  expect(itermAqua['Blinking Cursor']).toBe(true)
  expect(itermAqua['Normal Font']).toBe('Monaco 10')
  expect(itermAqua['Use Bold Font']).toBe(true)
  expect(itermAqua['Vertical Spacing']).toBe(1.05)
  const itermUbuntu = JSON.parse(toItermDynamicProfile(ubuntu, { font: { face: 'Ubuntu Mono', antialiasingMode: 'grayscale' } })).Profiles[0]
  expect(itermUbuntu['Normal Font']).toBe('UbuntuMono-Regular 10')
  const itermDejaVu = JSON.parse(toItermDynamicProfile(bySlug('gnome-tango'), { font: { face: 'DejaVu Sans Mono', antialiasingMode: 'grayscale' } })).Profiles[0]
  expect(itermDejaVu['Normal Font']).toBe('DejaVuSansMono 10')
  const itermApple = JSON.parse(toItermDynamicProfile(bySlug('apple-ii'), { font: { face: 'Print Char 21', antialiasingMode: 'aliased' } })).Profiles[0]
  expect(itermApple['Normal Font']).toBe('PrintChar21 12')
  const itermXterm = JSON.parse(toItermDynamicProfile(bySlug('xterm'), { font: { face: 'GohuFont', antialiasingMode: 'aliased' } })).Profiles[0]
  expect(itermXterm['Normal Font']).toBe('GohuFont-14 11')
  const itermTty = JSON.parse(toItermDynamicProfile(bySlug('linux-tty'), { font: { face: 'Terminus (TTF)', antialiasingMode: 'aliased' } })).Profiles[0]
  expect(itermTty['Normal Font']).toBe('TerminusTTF 12')
  const itermMacPro = JSON.parse(toItermDynamicProfile(macPro, { font: { face: 'Meslo LG S', antialiasingMode: 'grayscale' } })).Profiles[0]
  expect(itermMacPro['Normal Font']).toBe('MesloLGS-Regular 10')
  const itermProFont = JSON.parse(toItermDynamicProfile(bySlug('classic-mac-os'), { font: { face: 'ProFontWindows', antialiasingMode: 'aliased' } })).Profiles[0]
  expect(itermProFont['Normal Font']).toBe('ProFontWindows 9')
})

function createMockFontHost(opts: {
  pluginRoot?: string
  env?: Record<string, string | undefined>
  initialFiles?: Record<string, string | { base64: string }>
  initialStore?: Record<string, unknown>
  onProcessRun?: (argv: readonly string[], init?: unknown) => Promise<{ exitCode: number; stdout: string; stderr: string; isStdoutTruncated: boolean; isStderrTruncated: boolean }> | { exitCode: number; stdout: string; stderr: string; isStdoutTruncated: boolean; isStderrTruncated: boolean }
  onWrite?: (path: string, data: unknown, options?: unknown) => void
  onRemove?: (path: string, options?: unknown) => void
} = {}) {
  const norm = (p: string) => p.replace(/\\/g, '/')
  const files = new Map<string, { data: string | { base64: string }; version: number }>()
  const dirs = new Set<string>()
  const ensureParents = (p: string) => {
    const parts = norm(p).split('/')
    for (let i = 1; i < parts.length; i++) {
      dirs.add(parts.slice(0, i).join('/'))
    }
  }
  for (const [k, v] of Object.entries(opts.initialFiles ?? {})) {
    const nk = norm(k)
    ensureParents(nk)
    files.set(nk, { data: v, version: 1 })
  }
  const store = new Map<string, { value: unknown; version: number }>()
  for (const [k, v] of Object.entries(opts.initialStore ?? {})) {
    store.set(k, { value: v, version: 1 })
  }
  const envMap = opts.env ?? {}
  const pluginRoot = norm(opts.pluginRoot ?? 'C:/plugin')
  const processCalls: Array<{ argv: readonly string[] }> = []

  const $ = {
    plugin: { root: pluginRoot },
    env: {
      get: async (key: string) => envMap[key],
    },
    store: {
      get: async (key: string, options?: { isVersioned?: boolean }) => {
        const entry = store.get(key)
        if (options?.isVersioned) return entry ? { value: entry.value, version: entry.version } : { value: undefined, version: 0 }
        return entry?.value
      },
      set: async (key: string, value: unknown, options?: { ifVersion?: number }) => {
        const curVer = store.get(key)?.version ?? 0
        if (options?.ifVersion !== undefined && options.ifVersion !== curVer) return { isSet: false, version: curVer }
        const nextVer = curVer + 1
        store.set(key, { value, version: nextVer })
        return { isSet: true, version: nextVer }
      },
    },
    clock: {
      sleep: async () => undefined,
    },
    fs: {
      exists: async (path: string) => {
        const np = norm(path)
        return files.has(np) || dirs.has(np)
      },
      stat: async (path: string) => {
        const np = norm(path)
        const entry = files.get(np)
        if (!entry) throw new Error(`stat failed: ENOENT ${np}`)
        return { kind: 'file' as const, size: 100, mtimeMs: Date.now(), isLink: false, version: entry.version }
      },
      read: async (path: string, options?: { as?: 'text' | 'bytes' }) => {
        const np = norm(path)
        const entry = files.get(np)
        if (!entry) throw new Error(`read failed: ENOENT ${np}`)
        if (options?.as === 'bytes') {
          if (typeof entry.data === 'object' && 'base64' in entry.data) return entry.data
          return { base64: btoa(entry.data) }
        }
        return typeof entry.data === 'string' ? entry.data : atob(entry.data.base64)
      },
      write: async (path: string, data: string | { base64: string }, options?: { ifVersion?: number }) => {
        const np = norm(path)
        opts.onWrite?.(np, data, options)
        const cur = files.get(np)
        const curVer = cur?.version ?? 0
        if (options?.ifVersion !== undefined && options.ifVersion !== curVer) {
          return { isSet: false, version: curVer }
        }
        ensureParents(np)
        const nextVer = curVer + 1
        files.set(np, { data, version: nextVer })
        return { isSet: true, version: nextVer }
      },
      remove: async (path: string, options?: { ifVersion?: number }) => {
        const np = norm(path)
        opts.onRemove?.(np, options)
        const cur = files.get(np)
        if (dirs.has(np) && !cur) {
          const hasChild = [...files.keys()].some(k => k.startsWith(`${np}/`))
          if (hasChild) throw new Error(`ENOTEMPTY ${np}`)
          dirs.delete(np)
          return options?.ifVersion !== undefined ? { isDeleted: true, version: 0 } : undefined
        }
        const curVer = cur?.version ?? 0
        if (options?.ifVersion !== undefined) {
          if (options.ifVersion !== curVer) return { isDeleted: false, version: curVer }
          files.delete(np)
          return { isDeleted: true, version: curVer }
        }
        if (!cur) throw new Error(`ENOENT ${np}`)
        files.delete(np)
        return undefined
      },
    },
    process: {
      run: async (argv: readonly string[], init?: unknown) => {
        processCalls.push({ argv })
        if (opts.onProcessRun) return opts.onProcessRun(argv, init)
        if (argv[0] === 'cmd' && argv[1] === '/c' && argv[2] === 'mkdir') {
          const d = norm(argv[3]!)
          if (dirs.has(d) || files.has(d)) return { exitCode: 1, stdout: '', stderr: 'A subdirectory or file already exists.', isStdoutTruncated: false, isStderrTruncated: false }
          ensureParents(d)
          dirs.add(d)
          return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
        }
        if (argv[0] === 'cmd' && argv[1] === '/c' && argv[2] === 'rmdir') {
          const d = norm(argv[3]!)
          dirs.delete(d)
          return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
        }
        if (argv[0] === 'mkdir' && argv[1] === '-p') {
          ensureParents(norm(argv[2]!) + '/_')
          dirs.add(norm(argv[2]!))
          return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
        }
        if (argv[0] === 'mkdir') {
          const d = norm(argv[1]!)
          if (dirs.has(d) || files.has(d)) return { exitCode: 1, stdout: '', stderr: 'mkdir: File exists', isStdoutTruncated: false, isStderrTruncated: false }
          ensureParents(d)
          dirs.add(d)
          return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
        }
        if (argv[0] === 'rmdir') {
          dirs.delete(norm(argv[1]!))
          return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
        }
        return { exitCode: 1, stdout: '', stderr: 'unmocked command', isStdoutTruncated: false, isStderrTruncated: false }
      },
    },
  } as unknown as EngineInterface

  return { $, files, dirs, store, processCalls }
}

function decodeBase64Json(b64: string): Record<string, unknown> {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>
}

test('hooks/fonts resolves all 33 OS themes: native preference, bundled twins, exact NF twins, loose lookalikes, and prompt labels', () => {
  const osThemes = THEMES.filter(isOsTheme)
  expect(osThemes).toHaveLength(33)
  expect(Object.keys(THEME_FONT_TARGETS)).toHaveLength(33)
  expect(BUNDLED_FONTS).toHaveLength(19)

  // Every OS theme has a valid target in THEME_FONT_TARGETS & BUNDLED_FONTS
  for (const theme of osThemes) {
    const req = THEME_FONT_TARGETS[theme.slug]
    expect(req, theme.slug).toBeDefined()
    const bundled = BUNDLED_FONTS.find(f => f.id === req!.bundledId)
    expect(bundled, `${theme.slug} -> ${req!.bundledId}`).toBeDefined()
  }

  // Exact 4-choice prompt strings
  expect(FONT_PROMPT_OPTIONS('PxPlus IBM VGA8', 'MS-DOS')).toEqual([
    'Install PxPlus IBM VGA8 for MS-DOS',
    'Install all vintage OS fonts',
    'Skip this time (use fallback)',
    "Don't ask again",
  ])

  const bySlug = (slug: string) => THEMES.find(t => t.slug === slug)!

  // 1. Native OS font preference vs bundled twin
  const cmdPrompt = bySlug('command-prompt')
  expect(resolveThemeFontStatus(cmdPrompt, { platform: 'windows', installed: new Set(['Lucida Console', 'DejaVu Sans Mono']) })).toMatchObject({
    status: 'native',
    targetFontId: 'dejavu-sans-mono',
    targetFont: 'DejaVu Sans Mono',
    installedFace: 'Lucida Console',
    activeFallback: { face: 'Lucida Console', antialiasingMode: 'aliased' },
  })
  expect(resolveThemeFontStatus(cmdPrompt, { platform: 'linux', installed: new Set(['DejaVu Sans Mono']) })).toMatchObject({
    status: 'bundled',
    targetFontId: 'dejavu-sans-mono',
    installedFace: 'DejaVu Sans Mono',
    activeFallback: { face: 'DejaVu Sans Mono', antialiasingMode: 'aliased' },
  })

  const win7 = bySlug('windows-7')
  expect(resolveThemeFontStatus(win7, { platform: 'windows', installed: new Set(['Consolas', 'Inconsolata']) })).toMatchObject({
    status: 'native',
    targetFontId: 'inconsolata',
    installedFace: 'Consolas',
    activeFallback: { face: 'Consolas', antialiasingMode: 'cleartype' },
  })
  expect(resolveThemeFontStatus(win7, { platform: 'linux', installed: new Set(['Inconsolata NF']) })).toMatchObject({
    status: 'nf-twin',
    targetFontId: 'inconsolata',
    installedFace: 'Inconsolata NF',
    activeFallback: { face: 'Inconsolata NF', antialiasingMode: 'cleartype' },
  })

  // Campbell: Consolas is a loose lookalike only -> status remains missing, while activeFallback uses Consolas
  const campbell = bySlug('campbell')
  expect(resolveThemeFontStatus(campbell, { platform: 'windows', installed: new Set(['Consolas']), hasSystemCascadia: false })).toMatchObject({
    status: 'missing',
    targetFontId: 'cascadia-mono',
    targetFont: 'Cascadia Mono',
    activeFallback: { face: 'Consolas', wtFace: 'Cascadia Mono', antialiasingMode: 'grayscale' },
  })
  expect(resolveThemeFontStatus(campbell, { platform: 'windows', installed: new Set(['Consolas', 'Cascadia Mono']), hasSystemCascadia: true })).toMatchObject({
    status: 'bundled',
    targetFontId: 'cascadia-mono',
    installedFace: 'Cascadia Mono',
    activeFallback: { face: 'Cascadia Mono', antialiasingMode: 'grayscale' },
  })

  // 2. Exact Nerd Font twin recognition across NF-paired OS themes
  const nfChecks: Array<[string, string, string]> = [
    ['classic-mac-os', 'ProFont IIx NF', 'profont'],
    ['system-7', 'ProFont IIx Nerd Font Mono', 'profont'],
    ['mac-os-x-aqua', 'AnonymicePro NF', 'anonymous-pro'],
    ['ubuntu-human', 'DejaVuSansM NF', 'dejavu-sans-mono'],
    ['windows-vista', 'Inconsolata Nerd Font Mono', 'inconsolata'],
    ['gnome-tango', 'DejaVuSansM NF', 'dejavu-sans-mono'],
    ['mac-os-x-pro', 'MesloLGS NF', 'meslo-lg-s'],
  ]
  for (const [slug, nfFace, fontId] of nfChecks) {
    const res = resolveThemeFontStatus(bySlug(slug), { platform: 'linux', installed: new Set([nfFace]) })
    expect(res.status, `${slug} ${nfFace}`).toBe('nf-twin')
    expect(res.targetFontId, `${slug} ${nfFace}`).toBe(fontId)
    expect(res.installedFace, `${slug} ${nfFace}`).toBe(nfFace)
    expect(res.activeFallback.face, `${slug} ${nfFace}`).toBe(nfFace)
  }

  // Bundled M1 ID 1 names (ProFontWindows, PxPlus IBM VGA8, Fixed 6x13, Print Char 21, PxPlus IBM VGA 9x16)
  expect(resolveThemeFontStatus(bySlug('classic-mac-os'), { platform: 'windows', installed: new Set(['ProFontWindows']) })).toMatchObject({
    status: 'bundled',
    targetFontId: 'profont',
    targetFont: 'ProFont',
    installedFace: 'ProFontWindows',
    activeFallback: { face: 'ProFontWindows', antialiasingMode: 'aliased' },
  })
  expect(resolveThemeFontStatus(bySlug('linux-tty'), { platform: 'linux', installed: new Set(['PxPlus IBM VGA8']) })).toMatchObject({
    status: 'bundled',
    targetFontId: 'pxplus-ibm-vga8',
    targetFont: 'PxPlus IBM VGA8',
    installedFace: 'PxPlus IBM VGA8',
    activeFallback: { face: 'PxPlus IBM VGA8', antialiasingMode: 'aliased' },
  })
  expect(resolveThemeFontStatus(bySlug('xterm'), { platform: 'linux', installed: new Set(['Fixed 6x13']) })).toMatchObject({
    status: 'bundled',
    targetFontId: 'fixed-6x13',
    targetFont: 'Fixed 6x13',
    installedFace: 'Fixed 6x13',
    activeFallback: { face: 'Fixed 6x13', antialiasingMode: 'aliased' },
  })
  expect(resolveThemeFontStatus(bySlug('apple-ii'), { platform: 'macos', installed: new Set(['Print Char 21']) })).toMatchObject({
    status: 'bundled',
    targetFontId: 'print-char-21',
    targetFont: 'Print Char 21',
    installedFace: 'Print Char 21',
    activeFallback: { face: 'Print Char 21', antialiasingMode: 'aliased' },
  })

  // 3. Loose lookalike distinction: BigBlueTerm NF / BigBlueTermPlus Nerd Font Mono provides activeFallback while status stays 'missing'
  for (const bbtFace of ['BigBlueTerm NF', 'BigBlueTermPlus Nerd Font Mono']) {
    const dosRes = resolveThemeFontStatus(bySlug('ms-dos'), { platform: 'windows', installed: new Set([bbtFace]) })
    expect(dosRes.status, `ms-dos with ${bbtFace}`).toBe('missing')
    expect(dosRes.targetFont, `ms-dos with ${bbtFace}`).toBe('PxPlus IBM VGA 9x16')
    expect(dosRes.targetFontId).toBe('pxplus-ibm-vga9')
    expect(dosRes.installedFace).toBeUndefined()
    expect(dosRes.activeFallback).toEqual({ face: bbtFace, antialiasingMode: 'aliased' })
  }

  expect(findBundledFont('ms-dos')?.id).toBe('pxplus-ibm-vga9')
  expect(findBundledFont('linux-tty')?.id).toBe('pxplus-ibm-vga8')
  expect(findBundledFont('xterm')?.id).toBe('fixed-6x13')
  expect(findBundledFont('ProFontWindows')?.id).toBe('profont')
})

test('hooks/fonts detectFontInventory probes platform dirs, fc-list aliases, and 10s TTL cache', async () => {
  invalidateFontInventoryCache()
  let fcCalls = 0
  const host = createMockFontHost({
    env: { LOCALAPPDATA: undefined, APPDATA: undefined, XDG_DATA_HOME: '/home/u/.local/share' },
    initialFiles: {
      '/home/u/.local/share/fonts/themmey/gohufont-14.ttf': { base64: 'QQ==' },
      '/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf': { base64: 'QQ==' },
    },
    onProcessRun: argv => {
      if (argv[0] === 'fc-list') {
        fcCalls++
        return {
          exitCode: 0,
          stdout: 'GohuFont\nProFont IIx NF\nUbuntuMono Nerd Font Mono\nBigBlueTerm NF\n',
          stderr: '',
          isStdoutTruncated: false,
          isStderrTruncated: false,
        }
      }
      return { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
    },
  })
  const dirs = await resolveFontDirs(host.$, '/home/u')
  const inv1 = await detectFontInventory(host.$, dirs)
  expect(inv1.platform).toBe('linux')
  expect(inv1.installed.has('GohuFont')).toBe(true)
  expect(inv1.installed.has('GohuFont 14')).toBe(true)
  expect(inv1.installed.has('ProFont IIx NF')).toBe(true)
  expect(inv1.installed.has('UbuntuMono Nerd Font Mono')).toBe(true)
  expect(inv1.installed.has('Liberation Mono')).toBe(true)
  expect(fcCalls).toBe(1)

  // Cached within 10s TTL
  const inv2 = await detectFontInventory(host.$, dirs)
  expect(inv2.installed.has('GohuFont')).toBe(true)
  expect(fcCalls).toBe(1)

  // fresh=true bypasses cache
  await detectFontInventory(host.$, dirs, true)
  expect(fcCalls).toBe(2)

  // Windows hasSystemCascadia false when consola.ttf exists without CascadiaMono.ttf, then true when bundled CascadiaMono.ttf exists
  invalidateFontInventoryCache()
  const winHost = createMockFontHost({
    env: { LOCALAPPDATA: 'C:/local', SystemRoot: 'C:/Windows' },
    initialFiles: {
      'C:/Windows/Fonts/consola.ttf': { base64: 'QQ==' },
      'C:/Windows/Fonts/lucon.ttf': { base64: 'QQ==' },
    },
  })
  const winDirs = await resolveFontDirs(winHost.$, 'C:/home')
  const winInv1 = await detectFontInventory(winHost.$, winDirs, true)
  expect(winInv1.platform).toBe('windows')
  expect(winInv1.hasSystemCascadia).toBe(false)
  expect(winInv1.installed.has('Consolas')).toBe(true)
  expect(winInv1.installed.has('Lucida Console')).toBe(true)

  winHost.files.set('C:/local/Microsoft/Windows/Fonts/CascadiaMono.ttf', { data: { base64: 'QQ==' }, version: 1 })
  const winInv2 = await detectFontInventory(winHost.$, winDirs, true)
  expect(winInv2.hasSystemCascadia).toBe(true)
  expect(winInv2.installed.has('Cascadia Mono')).toBe(true)
})

test('hooks/fonts installFonts and uninstallFonts enforce Windows HKCU, GDI ref-counting, ordering, rollback, and non-overwrite safety', async () => {
  invalidateFontInventoryCache()
  const events: string[] = []
  const psPayloads: Array<Record<string, unknown>> = []
  const preExistingDst = 'C:/local/Microsoft/Windows/Fonts/PxPlus_IBM_MDA.ttf'
  const preExistingContent = { base64: btoa('USER_CUSTOM_MDA') }
  const preExistingHkcu = new Set(['PxPlus IBM MDA (TrueType)'])
  const createdHkcu = new Set<string>()
  let nextAddResult = 1
  let nextRemoveOk = true
  let failRemovePath = ''

  const host = createMockFontHost({
    pluginRoot: 'C:/plugin',
    env: { LOCALAPPDATA: 'C:/local', SystemRoot: 'C:/Windows' },
    initialFiles: {
      'C:/plugin/docs/fonts/PxPlus_IBM_VGA8.ttf': { base64: btoa('VGA8_TTF') },
      'C:/plugin/docs/fonts/PxPlus_IBM_MDA.ttf': { base64: btoa('MDA_TTF') },
      'C:/plugin/docs/fonts/FSEX302.ttf': { base64: btoa('FSEX_TTF') },
      [preExistingDst]: preExistingContent,
    },
    onRemove: path => {
      events.push(`remove:${path}`)
      if (failRemovePath && path === failRemovePath) {
        throw new Error('EBUSY: resource busy or locked')
      }
    },
    onProcessRun: argv => {
      if (argv[0] === 'powershell') {
        const payload = decodeBase64Json(argv[argv.length - 1]!)
        psPayloads.push(payload)
        const regName = String(payload.registryName ?? '')
        if (payload.action === 'install-batch') {
          const items = Array.isArray(payload.items) ? (payload.items as Array<Record<string, unknown>>) : []
          const results = items.map(item => {
            const itemReg = String(item.registryName ?? '')
            events.push(`ps-install:${itemReg}:skip=${String(item.skipAddFontResource)}`)
            let ownedRegistry = Boolean(item.existingOwnedRegistry)
            let createdHere = false
            if (!preExistingHkcu.has(itemReg) && !createdHkcu.has(itemReg)) {
              createdHkcu.add(itemReg)
              ownedRegistry = true
              createdHere = true
            }
            if (!item.skipAddFontResource && nextAddResult <= 0) {
              if (createdHere) createdHkcu.delete(itemReg)
              return { id: String(item.id ?? ''), ok: false, ownedRegistry: false, added: 0, error: 'AddFontResourceW returned 0' }
            }
            return { id: String(item.id ?? ''), ok: true, ownedRegistry, added: item.skipAddFontResource ? 0 : nextAddResult }
          })
          return {
            exitCode: 0,
            stdout: JSON.stringify({ ok: true, results }),
            stderr: '',
            isStdoutTruncated: false,
            isStderrTruncated: false,
          }
        }
        if (payload.action === 'install') {
          events.push(`ps-install:${regName}:skip=${String(payload.skipAddFontResource)}`)
          let ownedRegistry = Boolean(payload.existingOwnedRegistry)
          let createdHere = false
          if (!preExistingHkcu.has(regName) && !createdHkcu.has(regName)) {
            createdHkcu.add(regName)
            ownedRegistry = true
            createdHere = true
          }
          if (!payload.skipAddFontResource && nextAddResult <= 0) {
            if (createdHere) createdHkcu.delete(regName)
            return {
              exitCode: 1,
              stdout: JSON.stringify({ ok: false, ownedRegistry: false, added: 0, error: 'AddFontResourceW returned 0' }),
              stderr: '',
              isStdoutTruncated: false,
              isStderrTruncated: false,
            }
          }
          return {
            exitCode: 0,
            stdout: JSON.stringify({ ok: true, ownedRegistry, added: payload.skipAddFontResource ? 0 : nextAddResult }),
            stderr: '',
            isStdoutTruncated: false,
            isStderrTruncated: false,
          }
        }
        if (payload.action === 'uninstall') {
          events.push(`ps-uninstall:${regName}:count=${String(payload.loadedCount)}`)
          let rem = Number(payload.loadedCount ?? 0)
          if (nextRemoveOk) {
            rem = 0
            if (payload.ownedRegistry) createdHkcu.delete(regName)
          }
          return {
            exitCode: 0,
            stdout: JSON.stringify({ ok: true, remainingLoadedCount: rem, regRemoved: nextRemoveOk }),
            stderr: '',
            isStdoutTruncated: false,
            isStderrTruncated: false,
          }
        }
      }
      if (argv[0] === 'cmd' && argv[1] === '/c' && argv[2] === 'mkdir') {
        const d = argv[3]!.replace(/\\/g, '/')
        if (host.dirs.has(d)) return { exitCode: 1, stdout: '', stderr: 'already exists', isStdoutTruncated: false, isStderrTruncated: false }
        host.dirs.add(d)
        return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
      }
      if (argv[0] === 'cmd' && argv[1] === '/c' && argv[2] === 'rmdir') {
        host.dirs.delete(argv[3]!.replace(/\\/g, '/'))
        return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
      }
      return { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
    },
  })

  // 1. Install VGA8 (fresh) + MDA (pre-existing file & HKCU entry) in a single batched PowerShell call
  const r1 = await installFonts(host.$, 'C:/home', ['pxplus-ibm-vga8', 'pxplus-ibm-mda'], { platform: 'windows' })
  expect(r1.ok).toBe(true)
  expect(psPayloads).toHaveLength(1)
  expect(psPayloads[0]?.action).toBe('install-batch')
  expect(r1.installed).toEqual(['pxplus-ibm-vga8', 'pxplus-ibm-mda'])
  expect(host.files.get('C:/local/Microsoft/Windows/Fonts/PxPlus_IBM_VGA8.ttf')?.data).toEqual({ base64: btoa('VGA8_TTF') })
  // Pre-existing user file was NOT overwritten
  expect(host.files.get(preExistingDst)?.data).toEqual(preExistingContent)
  expect(createdHkcu.has('PxPlus IBM VGA8 (TrueType)')).toBe(true)
  expect(r1.manifest.fonts['pxplus-ibm-vga8']).toMatchObject({
    ownedFile: true,
    ownedRegistry: true,
    loadedCount: 1,
  })
  expect(r1.manifest.fonts['pxplus-ibm-mda']).toMatchObject({
    ownedFile: false,
    ownedRegistry: false,
    loadedCount: 1,
  })

  // 2. Idempotent retry: skipAddFontResource must be true so GDI ref-count stays 1
  const r2 = await installFonts(host.$, 'C:/home', ['pxplus-ibm-vga8'], { platform: 'windows' })
  expect(r2.ok).toBe(true)
  expect(r2.manifest.fonts['pxplus-ibm-vga8']?.loadedCount).toBe(1)
  expect(psPayloads.at(-1)?.skipAddFontResource).toBe(true)

  // 3. AddFontResourceW === 0 rollback: newly written file and HKCU entry are rolled back
  nextAddResult = 0
  const rFail = await installFonts(host.$, 'C:/home', ['fixedsys-excelsior'], { platform: 'windows' })
  expect(rFail.ok).toBe(false)
  expect(rFail.failed).toHaveLength(1)
  expect(host.files.has('C:/local/Microsoft/Windows/Fonts/FSEX302.ttf')).toBe(false)
  expect(createdHkcu.has('Fixedsys Excelsior (TrueType)')).toBe(false)
  expect(rFail.manifest.fonts['fixedsys-excelsior']).toBeUndefined()
  nextAddResult = 1

  // 4. Uninstall with EBUSY on VGA8 file removal: RemoveFontResourceW runs BEFORE fs.remove,
  //    pre-existing MDA file & HKCU stay intact, and EBUSY VGA8 retains ownedFile: true with loadedCount: 0
  events.length = 0
  failRemovePath = 'C:/local/Microsoft/Windows/Fonts/PxPlus_IBM_VGA8.ttf'
  const u1 = await uninstallFonts(host.$, 'C:/home')
  expect(u1.ok).toBe(false)
  expect(u1.removed).toEqual(['pxplus-ibm-mda'])
  expect(u1.retained.map(r => r.id)).toEqual(['pxplus-ibm-vga8'])
  expect(events.indexOf('ps-uninstall:PxPlus IBM VGA8 (TrueType):count=1')).toBeLessThan(
    events.indexOf('remove:C:/local/Microsoft/Windows/Fonts/PxPlus_IBM_VGA8.ttf'),
  )
  // Pre-existing user MDA file & HKCU entry are untouched
  expect(host.files.get(preExistingDst)?.data).toEqual(preExistingContent)
  expect(preExistingHkcu.has('PxPlus IBM MDA (TrueType)')).toBe(true)
  // VGA8 HKCU was removed and GDI unloaded, only file removal failed -> retained with ownedFile: true, ownedRegistry: false, loadedCount: 0
  expect(u1.manifest.fonts['pxplus-ibm-vga8']).toMatchObject({
    ownedFile: true,
    ownedRegistry: false,
    loadedCount: 0,
  })

  // 5. Retry uninstall after EBUSY clears -> deletes file and removes empty font-manifest.json
  failRemovePath = ''
  const u2 = await uninstallFonts(host.$, 'C:/home')
  expect(u2.ok).toBe(true)
  expect(u2.removed).toEqual(['pxplus-ibm-vga8'])
  expect(host.files.has('C:/local/Microsoft/Windows/Fonts/PxPlus_IBM_VGA8.ttf')).toBe(false)
  expect(host.files.has(fontManifestPath('C:/home'))).toBe(false)
  // Lock dir cleaned up
  expect(host.dirs.has('C:/home/.claude/themmey/font-manifest.lock.d')).toBe(false)
})

test('hooks/fonts macOS, Linux fc-cache, getFontStatusSummary, and stale-lock PID safety work cleanly', async () => {
  invalidateFontInventoryCache()
  // 1. macOS: ~/Library/Fonts + pre-existing preservation
  const macHost = createMockFontHost({
    pluginRoot: '/plugin',
    env: {},
    initialFiles: {
      '/Users/u/Library/Application Support/.keep': '',
      '/Users/u/Library/Fonts/PrintChar21.ttf': { base64: btoa('PREEXISTING_MAC') },
      '/plugin/docs/fonts/PrintChar21.ttf': { base64: btoa('BUNDLED_PRINTCHAR') },
      '/plugin/docs/fonts/ProFontWindows.ttf': { base64: btoa('BUNDLED_PROFONT') },
    },
  })
  const macInst = await installFonts(macHost.$, '/Users/u', ['print-char-21', 'profont'], { platform: 'macos' })
  expect(macInst.ok).toBe(true)
  expect(macInst.installed).toEqual(['profont'])
  expect(macInst.skippedExisting).toEqual(['print-char-21'])
  expect(macHost.files.get('/Users/u/Library/Fonts/PrintChar21.ttf')?.data).toEqual({ base64: btoa('PREEXISTING_MAC') })
  expect(macHost.files.get('/Users/u/Library/Fonts/ProFontWindows.ttf')?.data).toEqual({ base64: btoa('BUNDLED_PROFONT') })

  const macUninst = await uninstallFonts(macHost.$, '/Users/u')
  expect(macUninst.ok).toBe(true)
  expect(macHost.files.has('/Users/u/Library/Fonts/ProFontWindows.ttf')).toBe(false)
  expect(macHost.files.has('/Users/u/Library/Fonts/PrintChar21.ttf')).toBe(true)

  // 2. Linux: ~/.local/share/fonts/themmey + non-fatal missing fc-cache + getFontStatusSummary
  invalidateFontInventoryCache()
  const fcCalls: string[][] = []
  const linuxHost = createMockFontHost({
    pluginRoot: '/plugin',
    env: { XDG_DATA_HOME: '/home/u/.local/share' },
    initialStore: { fontPromptDontAsk: true },
    initialFiles: {
      '/plugin/docs/fonts/Fixed6x13-Regular.ttf': { base64: btoa('FIXED6X13_TTF') },
    },
    onProcessRun: argv => {
      if (argv[0] === 'fc-cache') {
        fcCalls.push([...argv])
        throw new Error('ENOENT fc-cache')
      }
      if (argv[0] === 'mkdir' && argv[1] === '-p') {
        linuxHost.dirs.add(argv[2]!)
        return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
      }
      if (argv[0] === 'mkdir') {
        if (linuxHost.dirs.has(argv[1]!)) return { exitCode: 1, stdout: '', stderr: 'File exists', isStdoutTruncated: false, isStderrTruncated: false }
        linuxHost.dirs.add(argv[1]!)
        return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
      }
      if (argv[0] === 'rmdir') {
        linuxHost.dirs.delete(argv[1]!)
        return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
      }
      return { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
    },
  })
  const linInst = await installFonts(linuxHost.$, '/home/u', ['xterm'], { platform: 'linux' })
  expect(linInst.ok).toBe(true)
  expect(linInst.installed).toEqual(['fixed-6x13'])
  expect(linInst.warnings.some(w => w.includes('fc-cache'))).toBe(true)
  expect(fcCalls).toEqual([['fc-cache', '-f', '/home/u/.local/share/fonts/themmey']])
  expect(linuxHost.files.has('/home/u/.local/share/fonts/themmey/Fixed6x13-Regular.ttf')).toBe(true)

  const summary = await getFontStatusSummary(linuxHost.$, '/home/u', true)
  expect(summary.windowsFont).toBe(true)
  expect(summary.fontPromptDontAsk).toBe(true)
  expect(summary.manifestCount).toBe(1)
  expect(summary.themes.find(t => t.slug === 'xterm')?.status).toBe('bundled')
  expect(summary.bundled.find(b => b.id === 'fixed-6x13')?.themmeyManaged).toBe(true)

  const linUninst = await uninstallFonts(linuxHost.$, '/home/u')
  expect(linUninst.ok).toBe(true)
  expect(linuxHost.files.has('/home/u/.local/share/fonts/themmey/Fixed6x13-Regular.ttf')).toBe(false)

  // 3. Stale-lock PID safety: >120s lock owned by a DEAD PID is reclaimed; >120s lock with LIVE PID is NOT reclaimed
  invalidateFontInventoryCache()
  let pidAlive = false
  const lockHost = createMockFontHost({
    pluginRoot: '/plugin',
    env: { XDG_DATA_HOME: '/home/u/.local/share' },
    initialFiles: {
      '/plugin/docs/fonts/Fixed6x13-Regular.ttf': { base64: btoa('FIXED6X13_TTF') },
      '/home/u/.claude/themmey/font-manifest.lock.d/owner.json': JSON.stringify({
        owner: 'dead-holder',
        at: Date.now() - 200_000,
        pid: 999999,
      }),
    },
    onProcessRun: argv => {
      if (argv[0] === 'kill' && argv[1] === '-0') {
        return { exitCode: pidAlive ? 0 : 1, stdout: '', stderr: pidAlive ? '' : 'No such process', isStdoutTruncated: false, isStderrTruncated: false }
      }
      if (argv[0] === 'mkdir' && argv[1] === '-p') {
        lockHost.dirs.add(argv[2]!)
        return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
      }
      if (argv[0] === 'mkdir') {
        if (lockHost.dirs.has(argv[1]!)) return { exitCode: 1, stdout: '', stderr: 'File exists', isStdoutTruncated: false, isStderrTruncated: false }
        lockHost.dirs.add(argv[1]!)
        return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
      }
      if (argv[0] === 'rmdir') {
        lockHost.dirs.delete(argv[1]!)
        return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
      }
      return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
    },
  })
  const reclaimed = await installFonts(lockHost.$, '/home/u', ['fixed-6x13'], { platform: 'linux' })
  expect(reclaimed.ok).toBe(true)
  expect((await readFontManifest(lockHost.$, '/home/u')).fonts['fixed-6x13']?.ownedFile).toBe(true)

  // Live PID holding stale-timestamp (>120s) lock MUST NOT be preempted while PID is alive; only succeeds once PID exits.
  pidAlive = true
  let killPolls = 0
  const livePidHost = createMockFontHost({
    pluginRoot: '/plugin',
    env: { XDG_DATA_HOME: '/home/u/.local/share' },
    initialFiles: {
      '/plugin/docs/fonts/Fixed6x13-Regular.ttf': { base64: btoa('FIXED6X13_TTF') },
      '/home/u/.claude/themmey/font-manifest.lock.d/owner.json': JSON.stringify({
        owner: 'paused-live-holder',
        at: Date.now() - 200_000,
        pid: 4242,
      }),
    },
    onProcessRun: argv => {
      if (argv[0] === 'kill' && argv[1] === '-0') {
        killPolls++
        if (killPolls >= 3) pidAlive = false
        return { exitCode: pidAlive ? 0 : 1, stdout: '', stderr: pidAlive ? '' : 'No such process', isStdoutTruncated: false, isStderrTruncated: false }
      }
      if (argv[0] === 'mkdir' && argv[1] === '-p') {
        livePidHost.dirs.add(argv[2]!)
        return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
      }
      if (argv[0] === 'mkdir') {
        if (livePidHost.dirs.has(argv[1]!)) return { exitCode: 1, stdout: '', stderr: 'File exists', isStdoutTruncated: false, isStderrTruncated: false }
        livePidHost.dirs.add(argv[1]!)
        return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
      }
      if (argv[0] === 'rmdir') {
        livePidHost.dirs.delete(argv[1]!)
        return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
      }
      return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
    },
  })
  const afterExit = await installFonts(livePidHost.$, '/home/u', ['fixed-6x13'], { platform: 'linux' })
  expect(afterExit.ok).toBe(true)
  expect(killPolls).toBeGreaterThanOrEqual(3)

  // Every one of the 23 OS themes resolves cleanly from missing -> bundled when installed is empty vs populated
  for (const osTheme of THEMES.filter(isOsTheme)) {
    const missing = resolveThemeFontStatus(osTheme, { platform: 'linux', installed: new Set(), hasSystemCascadia: false })
    expect(missing.status, `${osTheme.slug} missing`).toBe('missing')
    const bundledSpec = BUNDLED_FONTS.find(f => f.id === missing.targetFontId)!
    const bundled = resolveThemeFontStatus(osTheme, { platform: 'linux', installed: new Set([bundledSpec.family]) })
    expect(bundled.status, `${osTheme.slug} bundled`).toBe('bundled')
    expect(bundled.installedFace, `${osTheme.slug} installedFace`).toBe(bundledSpec.family)
  }
  // With both C64 faces installed, the status reports Pet Me 64, the face the theme applies.
  const c64Both = resolveThemeFontStatus(THEMES.find(t => t.slug === 'commodore-64')!, { platform: 'windows', installed: new Set(['Pet Me 64', 'C64 Pro Mono']) })
  expect(c64Both).toMatchObject({ status: 'bundled', installedFace: 'Pet Me 64' })
  expect(c64Both.activeFallback.face).toBe('Pet Me 64')

  // Now simulate synthetic host without $.process (falls back to ifVersion: 0)
  const noProcHost = createMockFontHost({
    pluginRoot: '/plugin',
    env: { XDG_DATA_HOME: '/home/u/.local/share' },
    initialFiles: {
      '/plugin/docs/fonts/Fixed6x13-Regular.ttf': { base64: btoa('FIXED6X13_TTF') },
    },
  })
  delete (noProcHost.$ as unknown as { process?: unknown }).process
  const fallbackRes = await installFonts(noProcHost.$, '/home/u', ['fixed-6x13'], { platform: 'linux' })
  expect(fallbackRes.ok).toBe(true)
  expect(fallbackRes.installed).toEqual(['fixed-6x13'])
})

test('updateOrcaSettings syncs palette, typography, smoothing, and cursor with non-clobbering rollback', () => {
  const qbasic = findTheme('qbasic')!
  const win11 = findTheme('campbell')!
  const cmdSilver = findTheme('command-silver')!
  const fallback = findTheme('rose-pine') ?? DEFAULT_THEME
  const installed = new Set([
    'BigBlueTermPlus Nerd Font Mono',
    '3270 Nerd Font Mono',
    'Lucida Console',
    'Cascadia Mono',
    'Fixedsys Excelsior',
    'WebPlus IBM VGA 8x16',
  ])

  const initial = JSON.stringify({
    theme: 'dark',
    terminalFontFamily: 'JetBrains Mono NL',
    terminalFontSize: 14,
    terminalFontWeight: 400,
    terminalFontWeightBold: 900,
    terminalLineHeight: 1,
    terminalLigatures: 'auto',
    terminalCursorStyle: 'block',
    terminalPluginPalettes: [{ id: 'other.plugin/dark', colors: { background: '#111111' } }],
  })

  // 1) QBasic with dwrite shim installed: BigBlueTermPlus Nerd Font Mono 12px, underline cursor, native smoothing.
  const qb = updateOrcaSettings(initial, {
    theme: qbasic,
    fontOptions: { platform: 'windows', installed },
    wtPointSize: 9,
    shimInstalled: true,
  })
  expect(qb.changed).toBe(true)
  expect(qb.settings.theme).toBe('dark')
  expect(qb.settings.pluginAppThemeDark).toBe(`plugin:${ORCA_SYNC_PLUGIN_KEY}/runtime-dark`)
  expect(qb.settings.terminalFontFamily).toBe('BigBlueTermPlus Nerd Font Mono')
  expect(qb.settings.terminalFontSize).toBe(12)
  expect(qb.settings.terminalFontWeight).toBe(400)
  expect(qb.settings.terminalFontWeightBold).toBe(400)
  expect(qb.settings.terminalLineHeight).toBe(1)
  expect(qb.settings.terminalLigatures).toBe('off')
  expect(qb.settings.terminalCursorStyle).toBe('underline')
  expect(qb.settings.codeFontSmoothing).toBe('native')
  expect(Array.isArray(qb.settings.terminalPluginPalettes)).toBe(true)
  expect((qb.settings.terminalPluginPalettes as { id: string }[]).map(p => p.id)).toEqual([
    'other.plugin/dark',
    `plugin:${ORCA_SYNC_PLUGIN_KEY}/runtime-dark`,
  ])

  // 2) Without dwrite shim, aliased theme drops codeFontSmoothing to grayscale while ClearType Windows 11 keeps native.
  const qbNoShim = updateOrcaSettings(qb.text, {
    theme: qbasic,
    fontOptions: { platform: 'windows', installed },
    wtPointSize: 9,
    shimInstalled: false,
    state: qb.state,
  })
  expect(qbNoShim.settings.codeFontSmoothing).toBe('grayscale')

  const w11NoShim = updateOrcaSettings(qbNoShim.text, {
    theme: win11,
    fontOptions: { platform: 'windows', installed },
    wtPointSize: 10,
    shimInstalled: false,
    state: qbNoShim.state,
  })
  expect(w11NoShim.settings.terminalCursorStyle).toBe('bar')
  expect(w11NoShim.settings.terminalFontFamily).toBe('Cascadia Mono')
  expect(w11NoShim.settings.terminalFontWeightBold).toBe(400)
  expect(w11NoShim.settings.terminalLineHeight).toBe(1.03)
  expect(w11NoShim.settings.codeFontSmoothing).toBe('grayscale')

  const win7NoShim = updateOrcaSettings(w11NoShim.text, {
    theme: findTheme('windows-7')!,
    fontOptions: { platform: 'windows', installed: new Set([...installed, 'Consolas']) },
    wtPointSize: 10,
    shimInstalled: false,
    state: w11NoShim.state,
  })
  expect(win7NoShim.settings.codeFontSmoothing).toBe('native')

  // 3) Command Silver uses 1.05 lineHeight and light runtime id + orcaCursorOf === 'underline'.
  expect(orcaCursorOf(cmdSilver)).toBe('underline')
  const w95 = updateOrcaSettings(w11NoShim.text, {
    theme: cmdSilver,
    fontOptions: { platform: 'windows', installed },
    shimInstalled: true,
    state: w11NoShim.state,
  })
  expect(w95.settings.theme).toBe('light')
  expect(w95.settings.pluginAppThemeLight).toBe(`plugin:${ORCA_SYNC_PLUGIN_KEY}/runtime-light`)
  expect(w95.settings.terminalLineHeight).toBe(1.05)

  // 4) Returning to a non-OS theme restores pre-Themmey typography and deletes codeFontSmoothing.
  const back = updateOrcaSettings(w95.text, {
    theme: fallback,
    state: w95.state,
  })
  expect(back.settings.terminalFontFamily).toBe('JetBrains Mono NL')
  expect(back.settings.terminalFontSize).toBe(14)
  expect(back.settings.terminalFontWeightBold).toBe(900)
  expect(back.settings.terminalLigatures).toBe('auto')
  expect(back.settings.terminalCursorStyle).toBe('block')
  expect(Object.hasOwn(back.settings, 'codeFontSmoothing')).toBe(false)
  expect(back.state).toEqual({})

  // 5) Manual user edit to terminalFontSize marks slot userOwned and is never overwritten on reapply or restore.
  const qb2 = updateOrcaSettings(initial, {
    theme: qbasic,
    fontOptions: { platform: 'windows', installed },
    shimInstalled: true,
  })
  const edited = JSON.stringify({ ...qb2.settings, terminalFontSize: 16 })
  const reapplied = updateOrcaSettings(edited, {
    theme: win11,
    fontOptions: { platform: 'windows', installed },
    shimInstalled: true,
    state: qb2.state,
  })
  expect(reapplied.state.terminalFontSize?.userOwned).toBe(true)
  expect(reapplied.settings.terminalFontSize).toBe(16)
  expect(reapplied.settings.terminalFontFamily).toBe('Cascadia Mono')

  const noFont = updateOrcaSettings(reapplied.text, {
    theme: win11,
    windowsFont: false,
    fontOptions: { platform: 'windows', installed },
    shimInstalled: true,
    state: reapplied.state,
  })
  expect(noFont.settings.terminalCursorStyle).toBe('bar')
  expect(noFont.settings.terminalFontFamily).toBe('JetBrains Mono NL')
  expect(noFont.settings.terminalFontSize).toBe(16)

  // 6) Appearance snapshot merges dark & light modes matching worker.mjs format.
  const snap1 = toOrcaAppearanceSnapshot(qbasic)
  const snap2 = toOrcaAppearanceSnapshot(cmdSilver, snap1)
  const parsedSnap = JSON.parse(snap2)
  expect(parsedSnap.schemaVersion).toBe(1)
  expect(JSON.parse(parsedSnap.dark.terminal).mode).toBe('dark')
  expect(JSON.parse(parsedSnap.light.app).base).toBe('light')
})

test('Orca uses the shared cursor shape for every OS theme, including with fonts off', () => {
  for (const theme of THEMES.filter(isOsTheme)) {
    const patch = updateOrcaSettings({}, { theme, windowsFont: false })
    expect(patch.settings.terminalCursorStyle).toBe(retroCursorSpecOf(theme).shape)
    expect(patch.settings.terminalFontFamily).toBeUndefined()
    expect(updateOrcaSettings({}, { theme }).settings.terminalFontFamily).toBe(retroFontOf(theme).face)
  }
})

test('updateHerdrFonts tolerates Rust f32 serialization without falsely marking font_size or line_height userOwned', () => {
  const initial = JSON.stringify({
    font: 'BitstromWera Nerd Font',
    ui_font: 'Inter',
    font_size: 14,
    font_weight: 400,
    font_weight_bold: 700,
    terminal_line_height: 1.05,
    terminal_cell_width: 1,
  })
  const vista = findTheme('windows-vista')!
  const dos = findTheme('ms-dos')!
  const fallback = findTheme('dracula')!

  const step1 = updateHerdrFonts(initial, { face: 'Consolas', antialiasingMode: 'cleartype' }, {}, { wtPointSize: 10, themeSlug: vista.slug })
  expect(step1.state.font_size?.applied).toBe(13.3333)
  expect(step1.state.font_size?.userOwned).toBeUndefined()

  // Simulate Herdr (Rust/GPUI) re-serializing float fields as f32.
  const f32Disk = JSON.parse(step1.text) as Record<string, unknown>
  f32Disk.font_size = Math.fround(Number(f32Disk.font_size))
  f32Disk.terminal_line_height = Math.fround(Number(f32Disk.terminal_line_height))

  // Switching to MS-DOS must update font_size to 16px (not freeze at 13.3333 as userOwned).
  const step2 = updateHerdrFonts(JSON.stringify(f32Disk), { face: 'PxPlus IBM VGA 9x16', antialiasingMode: 'aliased' }, step1.state, { wtPointSize: 10, themeSlug: dos.slug })
  const parsed2 = JSON.parse(step2.text) as Record<string, unknown>
  expect(step2.state.font_size?.userOwned).toBeUndefined()
  expect(step2.state.terminal_line_height?.userOwned).toBeUndefined()
  expect(parsed2.font_size).toBe(16)

  // Genuine user edit (e.g. 16 -> 18) still sets userOwned and is preserved.
  const manualDisk = { ...parsed2, font_size: 18 }
  const step3 = updateHerdrFonts(JSON.stringify(manualDisk), { face: 'Consolas', antialiasingMode: 'cleartype' }, step2.state, { wtPointSize: 10, themeSlug: vista.slug })
  expect(step3.state.font_size?.userOwned).toBe(true)
  expect((JSON.parse(step3.text) as Record<string, unknown>).font_size).toBe(18)

  // Restoring to non-OS theme restores f32-matched line height cleanly while keeping manual font_size.
  const restored = updateHerdrFonts(step3.text, undefined, step3.state, { themeSlug: fallback.slug })
  const parsedRestored = JSON.parse(restored.text) as Record<string, unknown>
  expect(parsedRestored.font_size).toBe(18)
  expect(parsedRestored.terminal_line_height).toBe(1.05)
})

test('every OS theme obeys historical contract across THEME_FONT_TARGETS, RETRO_FONT_FILES, retroFontOf, retroMetricsOf, and retroCursorSpecOf', () => {
  const osThemes = THEMES.filter(isOsTheme)
  expect(osThemes.length).toBeGreaterThanOrEqual(33)

  for (const theme of osThemes) {
    const os = themeOs(theme)
    expect(os === 'windows' || os === 'mac' || os === 'linux', theme.slug).toBe(true)
    expect(Boolean(theme.windows), theme.slug).toBe(os === 'windows')

    const req = THEME_FONT_TARGETS[theme.slug]
    expect(req, `${theme.slug} missing THEME_FONT_TARGETS`).toBeDefined()
    expect(req!.os, theme.slug).toBe(os)

    const bundled = BUNDLED_FONTS.find(f => f.id === req!.bundledId)
    expect(bundled, `${theme.slug} missing BUNDLED_FONTS[${req!.bundledId}]`).toBeDefined()
    expect(bundled!.themeSlugs.includes(theme.slug), `${bundled!.id}.themeSlugs must include ${theme.slug}`).toBe(true)
    expect(
      RETRO_FONT_FILES[bundled!.family]?.includes(bundled!.fileName),
      `RETRO_FONT_FILES[${bundled!.family}] must include ${bundled!.fileName}`,
    ).toBe(true)

    const allowedFaces = new Set([
      ...(req!.nativeFaces ?? []),
      bundled!.family,
      ...bundled!.aliases,
    ])
    for (const platform of ['windows', 'macos', 'linux'] as const) {
      const spec = retroFontOf(theme, { platform, installed: allowedFaces, hasSystemCascadia: true })
      expect(
        allowedFaces.has(spec.face),
        `${theme.slug} on ${platform} resolved to unexpected face "${spec.face}"`,
      ).toBe(true)
      expect(['aliased', 'grayscale', 'cleartype']).toContain(spec.antialiasingMode)

      const metrics = retroMetricsOf(spec, { themeSlug: theme.slug, wtPointSize: 10 })
      expect(metrics.fontWeight, `${theme.slug} fontWeight`).toBe(400)
      expect([400, 700]).toContain(metrics.herdrBoldWeight)
      expect(metrics.herdrLineHeight).toBeGreaterThanOrEqual(1)
      expect(metrics.herdrLineHeight).toBeLessThanOrEqual(1.15)
      if (metrics.fixedSize) {
        expect(Number.isInteger(metrics.herdrFontSize), `${theme.slug} fixed bitmap size must be integer px`).toBe(true)
      }
    }

    const cursor = retroCursorSpecOf(theme)
    expect(['block', 'bar', 'underline']).toContain(cursor.shape)
    expect(typeof cursor.blink).toBe('boolean')
  }
})

test('toPiTheme generates WCAG-readable strict Pi themes for all 200 palettes and updatePiSettings respects custom themes', () => {
  for (const theme of THEMES) {
    const pi = toPiTheme(theme)
    expect(pi.name, theme.slug).toBe('themmey')
    expect(pi.appearance, theme.slug).toBe(theme.dark ? 'dark' : 'light')
    expect(contrast(theme.colors.bg, pi.colors.text!), `${theme.slug} text`).toBeGreaterThanOrEqual(4.5)
    expect(contrast(theme.colors.bg, pi.colors.muted!), `${theme.slug} muted`).toBeGreaterThanOrEqual(4.5)
    expect(contrast(theme.colors.bg, pi.colors.thinkingText!), `${theme.slug} thinkingText`).toBeGreaterThanOrEqual(4.5)
    expect(contrast(pi.colors.selectedBg!, pi.colors.text!), `${theme.slug} selectedBg text`).toBeGreaterThanOrEqual(4.5)
    expect(contrast(pi.colors.selectedBg!, pi.colors.accent!), `${theme.slug} selectedBg accent`).toBeGreaterThanOrEqual(4.5)
    expect(contrast(pi.colors.userMessageBg!, pi.colors.userMessageText!), `${theme.slug} userMessage`).toBeGreaterThanOrEqual(4.5)
    for (const bgKey of ['toolPendingBg', 'toolSuccessBg', 'toolErrorBg'] as const) {
      expect(contrast(pi.colors[bgKey]!, pi.colors.toolTitle!), `${theme.slug} ${bgKey} toolTitle`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(pi.colors[bgKey]!, pi.colors.toolOutput!), `${theme.slug} ${bgKey} toolOutput`).toBeGreaterThanOrEqual(4.5)
    }
    expect(contrast(pi.colors.searchMatchBg!, pi.colors.searchMatchText!), `${theme.slug} searchMatch`).toBeGreaterThanOrEqual(4.5)
    expect(contrast(pi.colors.customMessageBg!, pi.colors.customMessageLabel!), `${theme.slug} customLabel`).toBeGreaterThanOrEqual(4.5)
  }

  // Everforest Light uses its warm cream widget surface instead of mixing olive selection (#8da101).
  const everforestPi = toPiTheme(findTheme('everforest-light')!)
  expect(everforestPi.colors.userMessageBg).toBe('#f4f0d9')
  expect(everforestPi.export.infoBg).toBe('#f4f0d9')

  // Unset or built-in theme gets switched to "themmey"; any pinned or custom theme stays untouched.
  const fromUnset = updatePiSettings('{\n  "defaultProvider": "nanogpt"\n}\n')
  expect(fromUnset).toBeDefined()
  expect((JSON.parse(fromUnset!) as { theme?: string }).theme).toBe('themmey')
  expect((JSON.parse(fromUnset!) as { defaultProvider?: string }).defaultProvider).toBe('nanogpt')
  expect(updatePiSettings('{"theme":"dark"}')).toBeDefined()
  expect(updatePiSettings('{"theme":"system"}')).toBeDefined()
  expect(updatePiSettings('{"theme":"themmey"}')).toBeUndefined()
  expect(updatePiSettings('{"theme":"themmey-sakura-fog"}')).toBeUndefined()
  expect(updatePiSettings('{"theme":"themmey-my-custom"}')).toBeUndefined()
  expect(updatePiSettings('{"theme":"my-custom-theme"}')).toBeUndefined()
  expect(updatePiSettings('not json')).toBeUndefined()
})

test('toDshTheme generates readable custom dsh-tui themes for all 200 palettes and updateDshThemePref respects custom choices', () => {
  for (const theme of THEMES) {
    const dsh = toDshTheme(theme)
    expect(dsh.name, theme.slug).toBe('themmey')
    expect(dsh.base, theme.slug).toBe(theme.dark ? 'dark' : 'light')
    expect(contrast(theme.colors.bg, dsh.colors.text!), `${theme.slug} text`).toBeGreaterThanOrEqual(4.5)
    expect(contrast(theme.colors.bg, dsh.colors.accent!), `${theme.slug} accent`).toBeGreaterThanOrEqual(4.5)
    expect(contrast(dsh.colors.background!, dsh.colors.inverseText!), `${theme.slug} badge`).toBeGreaterThanOrEqual(4.5)
    expect(dsh.colors.inputBackground, theme.slug).toBe('')
  }

  const everforestDsh = toDshTheme(findTheme('everforest-light')!)
  expect(everforestDsh.colors.toolCardBackground).toBe('#f4f0d9')
  expect(everforestDsh.colors.toolCardBackground).not.toBe('#FFFFFF')

  expect(JSON.parse(updateDshThemePref(undefined)!)).toEqual({ theme: 'themmey' })
  expect(updateDshThemePref('{"theme":"auto"}')).toBeDefined()
  expect(updateDshThemePref('{"theme":"light"}')).toBeDefined()
  expect(updateDshThemePref('{"theme":"themmey"}')).toBeUndefined()
  expect(updateDshThemePref('{"theme":"pink-day"}')).toBeUndefined()
  expect(updateDshThemePref('not json')).toBeUndefined()
})

test('toCodexTheme covers Markdown/diff/status-line scopes with WCAG AA (4.5:1) across all 200 palettes', () => {
  const scopeFg = (xml: string, token: string): string | undefined => {
    const re = new RegExp(`<key>scope</key><string>[^<]*${token.replace(/\./g, '\\.')}[^<]*</string><key>settings</key><dict>([^]*?)</dict>`)
    const m = re.exec(xml)
    if (!m) return undefined
    return /<key>foreground<\/key><string>(#[0-9a-fA-F]{6})<\/string>/.exec(m[1]!)?.[1]
  }

  for (const theme of THEMES) {
    const xml = toCodexTheme(theme)
    expect(xml, theme.slug).toContain(`<key>background</key><string>${theme.colors.bg.toUpperCase()}</string>`)
    expect(xml, theme.slug).toContain('<!-- generated by themmey -->')
    expect(xml, theme.slug).not.toMatch(/undefined|NaN/)

    // Every emitted foreground (base + comments + every scope) must clear WCAG AA (>= 4.5:1) on bg.
    const allFgs = [...xml.matchAll(/<key>foreground<\/key><string>(#[0-9a-fA-F]{6})<\/string>/g)].map(m => m[1]!)
    expect(allFgs.length, `${theme.slug} emitted foreground count`).toBeGreaterThanOrEqual(20)
    for (const fg of allFgs) {
      expect(contrast(theme.colors.bg, fg), `${theme.slug} ${fg} contrast`).toBeGreaterThanOrEqual(4.5)
    }

    for (const scope of [
      'punctuation.definition.comment',
      'markup.heading.1.markdown',
      'markup.bold.markdown',
      'markup.italic.markdown',
      'markup.underline.link.markdown',
      'markup.inline.raw.string.markdown',
      'markup.quote.markdown',
      'markup.list.bullet.markdown',
      'markup.inserted.diff',
      'markup.deleted.diff',
      'markup.changed.diff',
      'entity.name.function',
      'entity.name.type',
      'keyword.control',
      'constant.numeric',
      'constant.language',
    ]) {
      const fg = scopeFg(xml, scope)
      expect(fg, `${theme.slug} ${scope}`).toBeDefined()
    }
  }

  // Everforest Light and Rose Pine Dawn avoid collapsing strings/keywords/functions/numbers into one color.
  for (const slug of ['everforest-light', 'rose-pine-dawn']) {
    const xml = toCodexTheme(findTheme(slug)!)
    const distinct = new Set([
      scopeFg(xml, 'string'),
      scopeFg(xml, 'keyword.control'),
      scopeFg(xml, 'entity.name.function'),
      scopeFg(xml, 'constant.numeric'),
      scopeFg(xml, 'entity.name.type'),
    ])
    expect(distinct.size, `${slug} distinct syntax/status colors`).toBeGreaterThanOrEqual(4)
  }

  // Exact ownership check accepts unmodified current/legacy output and rejects edited files even with the marker intact.
  const ef = findTheme('everforest-light')!
  const currentXml = toCodexTheme(ef)
  const legacyXml = toLegacyCodexTheme(ef)
  expect(isThemmeyCodexTheme(currentXml)).toBe(true)
  expect(isThemmeyCodexTheme(legacyXml)).toBe(true)
  expect(isThemmeyCodexTheme(currentXml.replace('#FDF6E3', '#FFFFFF'))).toBe(false)
  expect(isThemmeyCodexTheme(legacyXml.replace('#FDF6E3', '#FFFFFF'))).toBe(false)
})

test('updateCodexConfig updates managed Codex themes safely and preserves formatting, multiline strings, and custom themes', () => {
  // Built-in theme inside [tui] with adjacent subtable and comments
  const builtIn = [
    'model = "gpt-6.3-astra"',
    'developer_instructions = "Contains [tui] and theme = \'fake\' inside string"',
    '[tui]',
    'status_line_use_colors = true',
    'theme = "catppuccin-mocha" # keep comment',
    'pet = "disabled"',
    '[tui.model_availability_nux]',
    '"gpt-6.1-sol" = 4',
    '',
  ].join('\n')
  const updated = updateCodexConfig(builtIn)
  expect(updated).toBeDefined()
  expect(updated).toContain('theme = "themmey" # keep comment')
  expect(updated).toContain('developer_instructions = "Contains [tui] and theme = \'fake\' inside string"')
  expect(updated).toContain('[tui.model_availability_nux]\n"gpt-6.1-sol" = 4')
  expect(updateCodexConfig(updated!)).toBeUndefined()

  // Pinned static themmey-<slug> and custom themes stay untouched (matching updatePiSettings).
  expect(updateCodexConfig('[tui]\ntheme = "themmey-everforest-light"\n')).toBeUndefined()
  expect(updateCodexConfig('[tui]\ntheme = "themmey-my-custom"\n')).toBeUndefined()
  expect(updateCodexConfig('[tui]\ntheme = "my-personal-theme"\n')).toBeUndefined()

  // Quoted table headers and Unicode-escaped keys are recognized without creating duplicates.
  expect(updateCodexConfig('["tui"]\ntheme = "my-custom"\n')).toBeUndefined()
  expect(updateCodexConfig('["tui"]\ntheme = "catppuccin-mocha"\n')).toBe('["tui"]\ntheme = "themmey"\n')
  expect(updateCodexConfig('[tui]\n"th\\u0065me" = "my-custom"\n')).toBeUndefined()
  expect(updateCodexConfig('[tui]\n"th\\u0065me" = "dracula"\n')).toBe('[tui]\n"th\\u0065me" = "themmey"\n')

  // Multiline string values containing literal `theme = "dark"` are never mutated or mistaken for keys.
  const multiOnly = '[tui]\nnote = """\ntheme = "dark"\n"""\n'
  expect(updateCodexConfig(multiOnly)).toBe('[tui]\ntheme = "themmey"\nnote = """\ntheme = "dark"\n"""\n')
  const multiPlusReal = '[tui]\nnote = """\ntheme = "dark"\n"""\ntheme = "catppuccin-mocha"\n'
  expect(updateCodexConfig(multiPlusReal)).toBe('[tui]\nnote = """\ntheme = "dark"\n"""\ntheme = "themmey"\n')

  // Existing [tui] without theme inserts theme inside [tui], preserving CRLF.
  expect(updateCodexConfig('[tui]\r\npet = "disabled"\r\n')).toBe('[tui]\r\ntheme = "themmey"\r\npet = "disabled"\r\n')

  // Missing [tui] appends [tui] cleanly; root dotted tui.* preserves blank lines before next table.
  expect(updateCodexConfig('model = "m"\n')).toBe('model = "m"\n\n[tui]\ntheme = "themmey"\n')
  expect(updateCodexConfig('tui.pet = "disabled"\n\n\n[desktop]\nx = 1\n')).toBe('tui.pet = "disabled"\ntui.theme = "themmey"\n\n\n[desktop]\nx = 1\n')
  expect(updateCodexConfig('tui.theme = "solarized-dark"\n')).toBe('tui.theme = "themmey"\n')

  // Inline table, array-of-tables, conflicting [tui.theme] table, duplicate, or unclosed string bail out safely.
  expect(updateCodexConfig('tui = { theme = "dracula" }\n')).toBeUndefined()
  expect(updateCodexConfig('[[tui]]\ntheme = "dracula"\n')).toBeUndefined()
  expect(updateCodexConfig('[tui.theme]\nx = 1\n')).toBeUndefined()
  expect(updateCodexConfig('[tui]\ntheme = "dracula"\n[tui]\npet = "off"\n')).toBeUndefined()
  expect(updateCodexConfig('[tui]\ntheme = "unclosed\n')).toBeUndefined()
})

test('MCode variants match the strict schema and maintain 4-surface WCAG AA contrast across all 200 palettes', () => {
  const colorKeys = 'brand wordmarkHighlight wordmarkShadow signal orbit accent markdownHeading markdownCode markdownLink userMessageBg diffAddedBg diffRemovedBg text muted dim border line success warning error'.split(' ')
  const syntaxKeys = 'blue flamingo green mauve overlay2 peach pink red sapphire subtext0 teal text yellow'.split(' ')
  const representative = new Set('everforest-light gruvbox-light rose-pine-dawn catppuccin-latte github-light cute-pink-light clover-tea-light grape-milk'.split(' '))
  const chatColors = new Set<string>()
  const failures: string[] = []
  for (const theme of THEMES) {
    const bg = theme.colors.bg
    const darkFormatted = formatMcodeTheme(theme, 'dark')
    const rendered: McodeTheme = JSON.parse(darkFormatted)
    const lightFormatted = formatMcodeTheme(theme, 'light')
    const check = (valid: boolean, field: string) => {
      if (!valid) failures.push(`${theme.slug}: ${field}`)
    }
    check(Object.keys(rendered).join(' ') === 'name label description appearance colors syntax', 'root keys')
    check(rendered.name === 'themmey' && rendered.label === 'Themmey', 'theme identity')
    check(rendered.description.length <= 120 && rendered.appearance === 'dark', 'metadata')
    check(darkFormatted === JSON.stringify(rendered, null, 2) + '\n', 'format dark')
    check(lightFormatted === JSON.stringify({ ...rendered, appearance: 'light' }, null, 2) + '\n', 'format light')
    const { colors, syntax } = rendered
    check(Object.keys(colors).join(' ') === colorKeys.join(' '), 'color keys')
    check(Object.keys(syntax).join(' ') === syntaxKeys.join(' '), 'syntax keys')
    check([...Object.values(colors), ...Object.values(syntax)].every(hex => /^#[0-9A-F]{6}$/.test(hex)), 'hex format')
    const { userMessageBg: chat, diffAddedBg: added, diffRemovedBg: removed } = colors
    const surfaces = [bg, chat, added, removed]
    check(!['#F5F5F5', '#FFFFFF'].includes(chat) && contrast(bg, chat) >= 1.12, 'chat surface')
    if (representative.has(theme.slug)) chatColors.add(chat)
    const preferred = theme.dark ? 7 : 5.5
    const onChat = (ink: string) => Math.min(contrast(bg, ink), contrast(chat, ink))
    if (Math.max(onChat('#FFFFFF'), onChat('#000000')) >= preferred) {
      check(onChat(colors.text) >= preferred, 'preferred text contrast')
    }
    check(contrast(bg, colors.line) >= 2.4 && contrast(bg, colors.border) >= 1.8, 'line and border')
    for (const [key, hex] of Object.entries(colors)) {
      if (!['userMessageBg', 'diffAddedBg', 'diffRemovedBg', 'line', 'border'].includes(key)) {
        check(surfaces.every(surface => contrast(surface, hex) >= 4.5), `${key} on all 4 surfaces`)
      }
    }
    for (const [key, hex] of Object.entries(syntax)) {
      check(surfaces.every(surface => contrast(surface, hex) >= 4.5), `syntax.${key} on all 4 surfaces`)
    }
  }
  expect(failures).toEqual([])
  expect(chatColors.size).toBe(representative.size)
  expect(toMcodeTheme(findTheme('rose-pine-dawn')!).colors.userMessageBg).toBe('#F4E1DA')
})

test('MCode ownership requires exact generated bytes', () => {
  for (const appearance of ['dark', 'light'] as const) {
    const generated = formatMcodeTheme(DEFAULT_THEME, appearance)
    expect(isThemmeyMcodeTheme(generated)).toBe(true)
    expect(isThemmeyMcodeTheme(generated.replace('"Themmey"', '"Themmez"'))).toBe(false)
    expect(isThemmeyMcodeTheme(formatMcodeTheme(DEFAULT_THEME, appearance, 'custom'))).toBe(false)
  }
  expect(isThemmeyMcodeTheme('invalid')).toBe(false)
})

test('MCode settings preserve formatting and custom selections', () => {
  for (const theme of [undefined, '', 'minimax', 'Midnight/LIGHT', 'graphite/dark', 'aurora']) {
    for (const eol of ['\r\n', '\n']) {
      const settings = { theme, tuiMode: 'fullscreen', nested: { custom: true } }
      const original = '\uFEFF' + JSON.stringify(settings, null, 2).replace(/\n/g, eol)
      const next = updateMcodeSettings(original)!
      expect(next).toBe('\uFEFF' + (JSON.stringify({ ...JSON.parse(original.slice(1)), theme: 'themmey' }, null, 2) + '\n').replace(/\n/g, eol))
    }
  }
  for (const theme of ['themmey', 'themmey/light', 'themmey/dark', 'themmey-nord', 'custom', 'minimax/other', null, 1]) {
    expect(updateMcodeSettings(JSON.stringify({ theme }))).toBeUndefined()
  }
  for (const invalid of ['{', 'null', '[]', '42']) expect(updateMcodeSettings(invalid)).toBeUndefined()
})
