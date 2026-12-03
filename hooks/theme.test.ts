import { expect, test } from 'claude-code/testing'

import {
  LIGHT_SUBTLE_CONTRAST,
  LIVE_PREFERENCE,
  PROTECTED_TOKEN,
  DEFAULT_ACCENT,
  ROLE_CONTRAST,
  TEXT_CONTRAST,
  THEMES,
  DEFAULT_THEME,
  orcaCandidates,
  toOrcaRequest,
  contrast,
  toHerdrTuiColors,
  updateHerdrTuiConfig,
  findTheme,
  matchStyle,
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
  updateWtSettings,
  windowStart,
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

test('every Windows Terminal scheme has the 16 ansi colors', async () => {
  for (const t of THEMES) {
    const scheme = toWtScheme(t)
    const names = [...ANSI, ...ANSI.map(n => `bright${n[0]!.toUpperCase()}${n.slice(1)}`)]
    expect(names).toHaveLength(16)
    for (const n of names) expect(scheme[n], `${t.name}: ${n}`).toMatch(/^#[0-9A-F]{6}$/)
    expect(scheme.name).toBe(`Themmey ${t.label}`)
    if (t.ansi) for (const [key, hex] of Object.entries(t.ansi)) {
      const lightText = !t.dark && (key === 'white' || key === 'brightWhite')
      expect(scheme[key], `${t.label}: ${key}`).toBe((lightText ? t.colors.fg : hex).toUpperCase())
    }
    if (!t.dark) {
      expect(scheme.white).toBe(t.colors.fg.toUpperCase())
      expect(scheme.brightWhite).toBe(t.colors.fg.toUpperCase())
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
    const panels = { chrome: 'sidebar', canvas: 'frame', border: 'border', hover: 'hover', input: 'input', popover: 'popup', raised: 'button' } as const
    for (const [key, field] of Object.entries(panels)) {
      const hex = t.colors[field]
      if (hex) expect(colors[key]).toBe(hex.toLowerCase())
    }
    const next = JSON.parse(updateHerdrSettings('{"zoom":1,"colors":{"accent":"#000000"}}', t))
    expect(next).toMatchObject({ zoom: 1, theme: HERDR_THEME, appearance: t.dark ? 'dark' : 'light', colors })
  }
  expect(JSON.parse(updateHerdrSettings(undefined, fallback)).theme).toBe(HERDR_THEME)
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
