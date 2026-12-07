import { expect, test } from 'claude-code/testing'
import { cardLabel, cardRows, galleryLayout, moveIn, nextTab, themesIn, toggleFavorite } from './gallery'
import { DEFAULT_THEME, ordered } from './theme'

const themes = ordered()
const dark = themes.filter(t => t.dark)
const light = themes.filter(t => !t.dark)
const windows = themes.filter(t => t.windows)

test('tabs cycle both ways and search within each list by name or slug', () => {
  expect(nextTab('favorites', false)).toBe('dark')
  expect(nextTab('dark', true)).toBe('favorites')
  expect(nextTab('light', false)).toBe('windows')
  expect(nextTab('windows', false)).toBe('favorites')
  expect(nextTab('favorites', true)).toBe('windows')
  expect(themesIn(themes, 'light', [])).toEqual(light)
  expect(themesIn(themes, 'windows', [])).toEqual(windows)
  expect(windows).toHaveLength(8)
  expect(themesIn(themes, 'dark', [], 'SAKURA FOG')).toContain(DEFAULT_THEME)
  expect(themesIn(themes, 'dark', [], 'KURA-FO')).toContain(DEFAULT_THEME)
  const favorites = toggleFavorite([], light[0]!.slug)
  expect(themesIn(themes, 'favorites', favorites)).toEqual([light[0]])
  expect(toggleFavorite(favorites, light[0]!.slug)).toEqual([])
  expect(favorites).toEqual([light[0]!.slug])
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
  expect(galleryLayout(46, 14, false).preview).toBe(false)
  expect(galleryLayout(46, 15, false).preview).toBe(true)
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
