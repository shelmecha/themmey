import { expect, test } from 'claude-code/testing'

import {
  LIGHT_SUBTLE_CONTRAST,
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

test('167 themes have unique slugs and labels and valid colors', () => {
  expect(THEMES).toHaveLength(167)
  expect(new Set(THEMES.map(t => t.slug)).size).toBe(167)
  expect(new Set(THEMES.map(t => t.label)).size).toBe(167)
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

test('dark themes keep their palette text colors', async () => {
  for (const t of THEMES.filter(t => t.dark)) {
    const o = toClaudeTheme(t).overrides
    expect([o.text, o.subtle, o.warning, o.planMode, o.claude], t.name).toEqual([t.colors.fg, t.colors.subtle, t.colors.yellow, t.colors.cyan, t.colors.accent])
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
    const text = (t.dark ? t.colors.fg : readableOn(t.colors.bg, t.colors.fg, ROLE_CONTRAST, false)).toUpperCase()
    if (t.ansi) for (const [key, hex] of Object.entries(t.ansi)) {
      // A light theme prints plain text in ANSI white, and its black has to read as text; every other slot is the
      // palette's own color, darkened until it reads on the background.
      if (!t.dark && (key === 'white' || key === 'brightWhite')) expect(scheme[key], `${t.label}: ${key}`).toBe(text)
      else if (!t.dark && key === 'black' && contrast(t.colors.bg, hex) < TERMINAL_CONTRAST) expect(scheme[key], `${t.label}: black`).toBe(text)
      else expect(scheme[key], `${t.label}: ${key}`).toBe((t.dark ? hex : readableOn(t.colors.bg, hex, TERMINAL_CONTRAST, false)).toUpperCase())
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
    for (const row of ['selected', 'raised'] as const) {
      const was = authored[row].toLowerCase()
      if (colors[row] === was) continue
      moved[row]++
      // A row that moved does not show on the bar or the background as the palette has it, stays apart from the
      // hover row, and keeps its text as readable as it was.
      expect(Math.min(difference(colors.chrome!, was), difference(colors.background!, was))).toBeLessThan(PANEL_MIN_STEP)
      expect(difference(colors.hover!, colors[row]!)).toBeGreaterThanOrEqual(PANEL_MIN_STEP)
      expect(contrast(colors[row]!, colors.foreground!)).toBeGreaterThanOrEqual(Math.min(ROW_TEXT_CONTRAST, contrast(was, colors.foreground!)))
    }
    expect(toHerdrTuiColors(t).active_row_bg).toBe(colors.raised)
    for (const on of [colors.background!, colors.chrome!]) {
      expect(contrast(on, colors.muted!)).toBeGreaterThanOrEqual(ROLE_CONTRAST)
      expect(contrast(on, colors.dim!)).toBeGreaterThanOrEqual(SUBTLE_CONTRAST)
    }
  }
  // The palettes whose sidebar is the background color: about half of the pack.
  expect(shaded).toBe(88)
  // The rows that sat too near the bar: three palette selections and the buttons themmey shades.
  expect(moved).toEqual({ selected: 3, raised: 76 })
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
