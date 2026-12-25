import { expect, test } from 'claude-code/testing'
import { OS_SECTIONS, cardLabel, cardRows, galleryLayout, moveIn, nextTab, osDisplayRows, tabs, themesIn, toggleFavorite } from './gallery'
import { DEFAULT_THEME, isOsTheme, ordered, themeOs } from './theme'

const themes = ordered()
const dark = themes.filter(t => t.dark)
const light = themes.filter(t => !t.dark)
const windows = themes.filter(t => t.windows)
const osThemes = themes.filter(t => isOsTheme(t))

test('tabs cycle both ways and search within each list by name or slug', () => {
  expect(tabs).toEqual(['dark', 'light', 'os', 'favorites'])
  expect(nextTab('favorites', false)).toBe('dark')
  expect(nextTab('dark', true)).toBe('favorites')
  expect(nextTab('light', false)).toBe('os')
  expect(nextTab('os', false)).toBe('favorites')
  expect(nextTab('favorites', true)).toBe('os')
  expect(themesIn(themes, 'light', [])).toEqual(light)
  const osList = themesIn(themes, 'os', [])
  expect(osList).toHaveLength(33)
  expect(windows).toHaveLength(15)
  expect(osThemes).toHaveLength(33)
  const winSection = osList.filter(t => themeOs(t) === 'windows')
  const macSection = osList.filter(t => themeOs(t) === 'mac')
  const linuxSection = osList.filter(t => themeOs(t) === 'linux')
  expect(winSection).toHaveLength(15)
  expect(macSection).toHaveLength(10)
  expect(linuxSection).toHaveLength(8)
  expect(osList).toEqual([
    ...[...winSection].sort((a, b) => a.name.localeCompare(b.name)),
    ...[...macSection].sort((a, b) => a.name.localeCompare(b.name)),
    ...[...linuxSection].sort((a, b) => a.name.localeCompare(b.name)),
  ])
  expect(themesIn(themes, 'os', [], 'aqua')).toEqual([osThemes.find(t => t.slug === 'mac-os-x-aqua')!])
  expect(themesIn(themes, 'dark', [], 'SAKURA FOG')).toContain(DEFAULT_THEME)
  expect(themesIn(themes, 'dark', [], 'KURA-FO')).toContain(DEFAULT_THEME)
  for (const typed of ['antigravity pink', 'Anti Gravity', 'anti-gravity pink', 'antigravitypink'])
    expect(themesIn(themes, 'dark', [], typed).map(t => t.slug), typed).toEqual(['antigravity-pink'])
  for (const typed of ['???', 'c++']) expect(themesIn(themes, 'dark', [], typed), typed).toEqual([])
  const favorites = toggleFavorite([], light[0]!.slug)
  expect(themesIn(themes, 'favorites', favorites)).toEqual([light[0]])
  expect(toggleFavorite(favorites, light[0]!.slug)).toEqual([])
  expect(favorites).toEqual([light[0]!.slug])
})

test('osDisplayRows groups by Windows, Mac, Linux, skips empty sections, and guards visibleRows < 2', () => {
  expect(OS_SECTIONS.map(s => s.os)).toEqual(['windows', 'mac', 'linux'])
  const osList = themesIn(themes, 'os', [])
  expect(osDisplayRows([], 0, 5)).toEqual([])
  expect(osDisplayRows(osList, 0, 0)).toEqual([])

  // Full list in plenty of rows shows all 3 headers + 33 themes = 36 rows.
  const allRows = osDisplayRows(osList, 0, 40)
  expect(allRows).toHaveLength(36)
  expect(allRows.filter(r => r.kind === 'header')).toEqual([
    { kind: 'header', os: 'windows', title: 'Windows', count: 15 },
    { kind: 'header', os: 'mac', title: 'Mac', count: 10 },
    { kind: 'header', os: 'linux', title: 'Linux', count: 8 },
  ])

  // Filtered list skips empty sections.
  const macOnly = themesIn(themes, 'os', [], 'mac')
  const macRows = osDisplayRows(macOnly, 0, 10)
  expect(macRows.filter(r => r.kind === 'header')).toEqual([
    { kind: 'header', os: 'mac', title: 'Mac', count: macOnly.length },
  ])

  // Windowed slicing always keeps the selected theme row in view.
  for (let i = 0; i < osList.length; i++) {
    const win = osDisplayRows(osList, i, 5)
    expect(win.length).toBeLessThanOrEqual(5)
    expect(win.some(r => r.kind === 'theme' && r.index === i && r.theme === osList[i])).toBe(true)
  }

  // Tight-terminal guard: visibleRows === 1 never evicts the selected theme with a header.
  for (let i = 0; i < osList.length; i++) {
    expect(osDisplayRows(osList, i, 1)).toEqual([{ kind: 'theme', theme: osList[i]!, index: i }])
  }

  // Footer shows retro font toggle on the OS tab.
  expect(galleryLayout(46, 30, false, 'os', true).footer).toContain('t font:on')
  expect(galleryLayout(40, 30, false, 'os', false).footer).toContain('t font:off')
})

test('movement clamps at the ends and pages by the visible number of rows', () => {
  const list = dark.slice(0, 11)
  expect(moveIn([], 0, 'down', 3)).toBe(-1)
  expect(moveIn(list, 0, 'up', 3)).toBe(0)
  expect(moveIn(list, 2, 'right', 3)).toBe(3)
  expect(moveIn(list, 8, 'down', 3)).toBe(10)
  expect(moveIn(list, 8, 'pageup', 3, 2)).toBe(2)
  expect(moveIn(list, 2, 'pagedown', 3, 2)).toBe(8)
  expect(moveIn(list, 2, 'home', 3)).toBe(0)
  expect(moveIn(list, 2, 'end', 3)).toBe(10)
})

test('one theme per line, the highlight stays in view and the preview goes first', () => {
  expect(galleryLayout(46, 30, false).columns).toBe(1)
  expect(galleryLayout(70, 30, false).columns).toBe(1)
  expect(galleryLayout(46, 30, false).visibleRows).toBe(18)
  expect(galleryLayout(46, 30, false, 'os', true, 0).visibleRows).toBe(18)
  expect(galleryLayout(46, 30, false, 'os', true, 1).visibleRows).toBe(17)
  expect(galleryLayout(46, 14, false).preview).toBe(false)
  expect(galleryLayout(46, 15, false).preview).toBe(true)
  expect(galleryLayout(46, 15, false, 'os', true, 1).preview).toBe(false)
  expect(galleryLayout(46, 16, false, 'os', true, 1).preview).toBe(true)
  expect(galleryLayout(46, 16, false, 'os', true, 1).visibleRows).toBe(3)
  const list = dark.slice(0, 11)
  expect(cardRows(list, 10, 3, 2)).toEqual([list.slice(6, 9), list.slice(9)])
  expect(cardRows([], -1, 2, 1)).toEqual([])
  for (let i = 0; i < list.length; i++) expect(cardRows(list, i, 3, 2).flat()).toContain(list[i])
})

test('a narrow label gives the current and favorite marks room before fitting the name', () => {
  expect(cardLabel(DEFAULT_THEME, 10, true, true)).toBe('◆ Saku… ●♥')
  expect(cardLabel(light[0]!, 20, false, true)).toMatch(/^◇ .+ ♥$/)
  expect(cardLabel(DEFAULT_THEME, 20, false, false).trimEnd()).toBe('◆ Sakura Fog')
})
