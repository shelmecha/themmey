import { expect, test } from 'claude-code/testing'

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
  updateAgySettings,
  toAgyColors,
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
  retroCursorOf,
  retroFontOf,
  retroFontProbesFor,
  retroMetricsOf,
  syncSlot,
  updateWtSettingsWithState,
  updateHerdrFonts,
  updateHerdrRender,
  retroHerdrFontSizeOf,
  extractWtActiveFontSize,
  updateWarpFont,
  updateVscodeSettingsWithState,
  ORCA_SYNC_PLUGIN_KEY,
  orcaCursorOf,
  toOrcaAppearanceSnapshot,
  updateOrcaSettings,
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
  brightBlue: '#9D8DF6',
  brightCyan: '#A1E9FF',
  brightGreen: '#85FFEF',
  brightPurple: '#EF57BF',
  brightRed: '#FF5555',
  brightWhite: '#FFFFFF',
  brightYellow: '#FBFF90',
  cursorColor: '#E594BF',
  cyan: '#75D7EC',
  foreground: '#F8F8F2',
  green: '#42E66C',
  purple: '#E88DEF',
  red: '#E356A7',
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

test('175 themes (including 8 classic Windows themes) have unique slugs and labels and valid colors', () => {
  expect(THEMES).toHaveLength(175)
  expect(new Set(THEMES.map(t => t.slug)).size).toBe(175)
  expect(new Set(THEMES.map(t => t.label)).size).toBe(175)
  const windows = THEMES.filter(t => t.windows)
  expect(windows).toHaveLength(8)
  expect(windows.filter(t => t.dark)).toHaveLength(6)
  expect(windows.filter(t => !t.dark)).toHaveLength(2)
  for (const t of THEMES) {
    expect(t.slug, t.label).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    for (const hex of [...Object.values(t.colors), ...Object.values(t.ansi ?? {})]) {
      expect(hex, t.label).toMatch(/^#[0-9a-f]{6}$/i)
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
    if (t.windows) {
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
  // Already ours: no write. Ours but off or with an old path: fixed.
  expect(updateAgySettings(JSON.stringify(added), cmd)).toBeUndefined()
  expect(JSON.parse(updateAgySettings(JSON.stringify({ statusLine: { type: 'command', command: cmd, enabled: false } }), cmd)!).statusLine.enabled).toBe(true)
  expect(JSON.parse(updateAgySettings(JSON.stringify({ statusLine: { command: 'node D:/old/agy-statusline.mjs' } }), cmd)!).statusLine.command).toBe(cmd)
  // The person's own status line, bad JSON, a non-object: untouched.
  expect(updateAgySettings('{"statusLine":{"type":"command","command":"mine.exe"}}', cmd)).toBeUndefined()
  expect(updateAgySettings('not json', cmd)).toBeUndefined()
  expect(updateAgySettings('[]', cmd)).toBeUndefined()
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

  expect(retroFontOf(campbell)).toEqual({ face: 'Cascadia Mono', antialiasingMode: 'cleartype' })
  expect(retroFontOf(campbell, { platform: 'windows', hasSystemCascadia: false })).toEqual({
    face: 'Consolas',
    wtFace: 'Cascadia Mono',
    antialiasingMode: 'cleartype',
  })
  expect(retroFontOf(campbell, { platform: 'windows', hasSystemCascadia: false, installed: new Set(['Cascadia Mono PL']) })).toEqual({
    face: 'Cascadia Mono PL',
    wtFace: 'Cascadia Mono',
    antialiasingMode: 'cleartype',
  })
  expect(retroFontOf(campbell, { platform: 'windows', installed: new Set(['Cascadia Mono PL']) })).toEqual({
    face: 'Cascadia Mono PL',
    wtFace: 'Cascadia Mono',
    antialiasingMode: 'cleartype',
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
  expect(retroFontOf(campbell, { platform: 'macos' })).toEqual({ face: 'Menlo', antialiasingMode: 'cleartype' })
  expect(retroFontOf(campbell, { platform: 'linux' })).toEqual({ face: 'DejaVu Sans Mono', antialiasingMode: 'cleartype' })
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
  expect(retroFontProbesFor('powershell', 'linux')).toEqual(['Consolas'])
  expect(retroCursorOf(msdos)).toBe('filledBox')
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
  expect(wtWithFontJson.profiles.list[0].intenseTextStyle).toBe('none')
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

  // Herdr & Warp fonts snapshot & restore cleanly and preserve `ui_font` (plus migrate any legacy `ui_font` snapshot back).
  const herdrInit = JSON.stringify({ font: 'Geist Mono', ui_font: 'Geist', font_ligatures: true }, null, 2) + '\n'
  const herdrApplied = updateHerdrFonts(herdrInit, 'Lucida Console')
  expect(JSON.parse(herdrApplied.text)).toMatchObject({ font: 'Lucida Console', ui_font: 'Geist', font_ligatures: false })
  expect(herdrApplied.state.ui_font).toBeUndefined()
  const herdrRestored = updateHerdrFonts(herdrApplied.text, undefined, herdrApplied.state)
  expect(JSON.parse(herdrRestored.text)).toMatchObject({ font: 'Geist Mono', ui_font: 'Geist', font_ligatures: true })
  // Legacy state with clobbered ui_font auto-restores original ui_font even when retro terminal font remains active.
  const legacyHerdr = JSON.stringify({ font: 'Lucida Console', ui_font: 'Lucida Console', font_ligatures: false }, null, 2) + '\n'
  const legacyState = {
    font: { hadKey: true, original: 'BitstromWera Nerd Font', applied: 'Lucida Console' },
    ui_font: { hadKey: true, original: 'BitstromWera Nerd Font Mono', applied: 'Lucida Console' },
    font_ligatures: { hadKey: true, original: false, applied: false },
  }
  const migratedHerdr = updateHerdrFonts(legacyHerdr, 'Lucida Console', legacyState)
  expect(JSON.parse(migratedHerdr.text)).toMatchObject({ font: 'Lucida Console', ui_font: 'BitstromWera Nerd Font Mono', font_ligatures: false })
  expect(migratedHerdr.state.ui_font).toBeUndefined()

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
  expect(retroHerdrFontSizeOf('Ac437 IBM MDA', 10)).toBe(14)
  expect(retroHerdrFontSizeOf('Glass TTY VT220', 10)).toBe(20)

  // retroMetricsOf across all 8 Windows themes + VileR v2.2 pixel faces
  expect(retroMetricsOf({ face: 'BigBlueTermPlus Nerd Font Mono', antialiasingMode: 'aliased' }, { themeSlug: 'qbasic', wtPointSize: 10 })).toEqual({
    fixedSize: true, herdrFontSize: 12, wtFontSize: 9, fontWeight: 400, herdrBoldWeight: 400, wtFontWeight: 'normal',
    herdrLineHeight: 1, herdrCellWidth: 1, wtCellHeight: '1.0', wtCellWidth: '1.0ch', wtIntenseTextStyle: 'none',
  })
  expect(retroMetricsOf({ face: 'PxPlus IBM VGA 8x16', antialiasingMode: 'aliased' }, { themeSlug: 'ms-dos', wtPointSize: 10 })).toEqual({
    fixedSize: true, herdrFontSize: 16, wtFontSize: 12, fontWeight: 400, herdrBoldWeight: 400, wtFontWeight: 'normal',
    herdrLineHeight: 1, herdrCellWidth: 1, wtCellHeight: '1.0', wtCellWidth: '1.0ch', wtIntenseTextStyle: 'none',
  })
  expect(retroMetricsOf({ face: 'Ac437 IBM MDA', antialiasingMode: 'aliased' }, { themeSlug: 'phosphor-amber', wtPointSize: 10 }).wtFontSize).toBe(10.5)
  expect(retroMetricsOf({ face: '3270 Nerd Font Mono', antialiasingMode: 'grayscale' }, { themeSlug: 'phosphor-amber', wtPointSize: 10 })).toEqual({
    fixedSize: true, herdrFontSize: 16, wtFontSize: 12, fontWeight: 400, herdrBoldWeight: 400, wtFontWeight: 'normal',
    herdrLineHeight: 1, herdrCellWidth: 1, wtCellHeight: '1.09', wtCellWidth: '1.0ch', wtIntenseTextStyle: 'none',
  })
  expect(retroMetricsOf({ face: 'Courier New', antialiasingMode: 'aliased' }, { themeSlug: 'windows-3-1', wtPointSize: 10 })).toEqual({
    fixedSize: false, herdrFontSize: 13.3333, fontWeight: 400, herdrBoldWeight: 400, wtFontWeight: 'normal',
    herdrLineHeight: 1, herdrCellWidth: 1, wtCellHeight: '1.13', wtCellWidth: '1.0ch', wtIntenseTextStyle: 'none',
  })
  expect(retroMetricsOf({ face: 'Fixedsys Excelsior 3.01', antialiasingMode: 'aliased' }, { themeSlug: 'windows-3-1', wtPointSize: 10 })).toEqual({
    fixedSize: true, herdrFontSize: 16, wtFontSize: 12, fontWeight: 400, herdrBoldWeight: 400, wtFontWeight: 'normal',
    herdrLineHeight: 1, herdrCellWidth: 1, wtCellHeight: '1.0', wtCellWidth: '1.0ch', wtIntenseTextStyle: 'none',
  })
  expect(retroMetricsOf({ face: 'Lucida Console', antialiasingMode: 'aliased' }, { themeSlug: 'command-prompt', wtPointSize: 10 })).toEqual({
    fixedSize: false, herdrFontSize: 13.3333, fontWeight: 400, herdrBoldWeight: 400, wtFontWeight: 'normal',
    herdrLineHeight: 1.05, herdrCellWidth: 1, wtCellHeight: '1.05', wtCellWidth: '1.0ch', wtIntenseTextStyle: 'none',
  })
  expect(retroMetricsOf({ face: 'Lucida Console', antialiasingMode: 'aliased' }, { themeSlug: 'command-silver', wtPointSize: 10 }).wtCellHeight).toBe('1.05')
  expect(retroMetricsOf({ face: 'Consolas', antialiasingMode: 'cleartype' }, { themeSlug: 'powershell', wtPointSize: 10 })).toEqual({
    fixedSize: false, herdrFontSize: 13.3333, fontWeight: 400, herdrBoldWeight: 400, wtFontWeight: 'normal',
    herdrLineHeight: 1, herdrCellWidth: 1, wtCellHeight: '1.17', wtCellWidth: '1.0ch', wtIntenseTextStyle: 'none',
  })
  expect(retroMetricsOf({ face: 'Cascadia Mono', antialiasingMode: 'cleartype' }, { themeSlug: 'campbell', wtPointSize: 10 })).toEqual({
    fixedSize: false, herdrFontSize: 13.3333, fontWeight: 400, herdrBoldWeight: 600, wtFontWeight: 'normal',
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
  const campbellApplied = updateHerdrFonts(psApplied.text, { face: 'Cascadia Mono', antialiasingMode: 'cleartype' }, psApplied.state, {
    wtPointSize: 10,
    themeSlug: 'campbell',
  })
  expect(JSON.parse(campbellApplied.text)).toMatchObject({
    font: 'Cascadia Mono',
    font_size: 13.3333,
    font_weight: 400,
    font_weight_bold: 600,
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
    intenseTextStyle: 'none',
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

  // Manual font.size = 17 and intenseTextStyle = "bright" edited on QBasic survive hops through Command Prompt & Campbell and stay protected back on QBasic!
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
  q1Json.profiles.list[0].intenseTextStyle = 'bright'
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
  expect(qBackJson.profiles.list[0].intenseTextStyle).toBe('bright')
  const qExit = updateWtSettingsWithState(qBack.text, toWtScheme(fallback), '{11111111-1111-1111-1111-111111111111}', {
    theme: fallback,
    windowsFont: false,
    state: qBack.state,
  })
  expect(qExit.state).toEqual({})
  expect(JSON.parse(qExit.text).profiles.list[0].font.size).toBe(17)
  expect(JSON.parse(qExit.text).profiles.list[0].intenseTextStyle).toBe('bright')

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
  expect(qb.settings.terminalCursorStyle).toBe('block')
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
  expect(w11NoShim.settings.terminalCursorStyle).toBe('underline')
  expect(w11NoShim.settings.terminalFontFamily).toBe('Cascadia Mono')
  expect(w11NoShim.settings.terminalFontWeightBold).toBe(600)
  expect(w11NoShim.settings.terminalLineHeight).toBe(1.03)
  expect(w11NoShim.settings.codeFontSmoothing).toBe('native')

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

  // 4) Returning to a non-Windows theme restores pre-Themmey typography and deletes codeFontSmoothing.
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
  expect(noFont.settings.terminalCursorStyle).toBe('underline')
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
