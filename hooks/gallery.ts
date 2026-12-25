import type { Theme, ThemeOs } from '../types'
import { isOsTheme, themeOs, windowStart } from './theme'

export const tabs = ['dark', 'light', 'os', 'favorites'] as const
export type Tab = (typeof tabs)[number]

export const OS_SECTIONS = [
  { os: 'windows', title: 'Windows' },
  { os: 'mac', title: 'Mac' },
  { os: 'linux', title: 'Linux' },
] as const

const OS_ORDER: Record<ThemeOs, number> = { windows: 0, mac: 1, linux: 2 }

export type DisplayRow =
  | { kind: 'header'; os: ThemeOs; title: string; count: number }
  | { kind: 'theme'; theme: Theme; index: number }

export function nextTab(tab: Tab, backward: boolean): Tab {
  return tabs[(tabs.indexOf(tab) + (backward ? tabs.length - 1 : 1)) % tabs.length]!
}

export function themesIn(themes: readonly Theme[], tab: Tab, favorites: readonly string[], query = ''): Theme[] {
  const needle = query.toLowerCase()
  // The same words with other spaces or dashes ("antigravity pink", "synthwave 84") still find the theme.
  const bare = /^[a-z0-9\s-]+$/.test(needle) ? needle.replace(/[\s-]+/g, '') : ''
  const matched = themes.filter(theme =>
    (tab === 'favorites'
      ? favorites.includes(theme.slug)
      : tab === 'os'
        ? isOsTheme(theme)
        : theme.dark === (tab === 'dark')) &&
    (theme.name.toLowerCase().includes(needle) || theme.slug.toLowerCase().includes(needle) ||
      (bare !== '' && theme.slug.replaceAll('-', '').includes(bare))),
  )
  if (tab !== 'os') return matched
  return [...matched].sort((a, b) => OS_ORDER[themeOs(a)!] - OS_ORDER[themeOs(b)!] || a.name.localeCompare(b.name))
}

export function toggleFavorite(favorites: readonly string[], slug: string): string[] {
  return favorites.includes(slug) ? favorites.filter(value => value !== slug) : [...favorites, slug]
}

// The picker is one list: up and down choose; left and right are free for the engine.
export const moveKeys = ['up', 'down', 'pageup', 'pagedown', 'home', 'end'] as const
export type MoveKey = (typeof moveKeys)[number] | 'left' | 'right'

export function moveIn(list: readonly Theme[], index: number, key: MoveKey, columns: number, visibleRows = 1): number {
  if (!list.length) return -1
  const last = list.length - 1
  const step = { left: -1, right: 1, up: -columns, down: columns, pageup: -columns * visibleRows, pagedown: columns * visibleRows }
  if (key === 'home') return 0
  if (key === 'end') return last
  return Math.max(0, Math.min(last, index + step[key]))
}

export const keyHint = 'Tab sections/♥ · ↑↓ try on · Enter keep · Esc undo'
export const shortcuts = ['r random', '♥ f favorite', '/ search'] as const

/** One theme per line: the list fills what the tabs, preview, search line, shortcuts and hints leave. */
export function galleryLayout(
  width: number,
  height: number,
  searching: boolean,
  section?: Tab,
  windowsFont = false,
  extraPreviewRows = 0,
) {
  const columns = 1
  const cardWidth = Math.max(3, width)
  const compact = width < 35
  const fontToggle = `t font:${windowsFont ? 'on' : 'off'}`
  const footer = section === 'os'
    ? (width < 46 ? ['r rand', 'f fav', '/ find', fontToggle] : ['r random', 'f fav', '/ search', fontToggle])
    : (compact ? ['r random', 'f favorite', '/ search'] : shortcuts)
  const hints = width >= keyHint.length ? [keyHint] : ['Tab sections/♥ · ↑↓ try on', 'Enter keep · Esc undo']
  const body = height - 2 - hints.length - Number(searching) // tabs and shortcut row
  const preview = body >= 3 + 8 + extraPreviewRows // three list lines plus title, strip, mock terminal, and extra preview rows
  return { columns, cardWidth, footer, hints, preview, visibleRows: Math.max(1, body - (preview ? 8 + extraPreviewRows : 0)) }
}

export function osDisplayRows(list: readonly Theme[], selectedIndex: number, visibleRows: number): DisplayRow[] {
  if (!list.length || visibleRows <= 0) return []
  const clamped = Math.max(0, Math.min(list.length - 1, selectedIndex))
  if (visibleRows < 2) {
    return [{ kind: 'theme', theme: list[clamped]!, index: clamped }]
  }
  const rows: DisplayRow[] = []
  for (const sec of OS_SECTIONS) {
    const items: Array<{ theme: Theme; index: number }> = []
    list.forEach((theme, index) => {
      if (themeOs(theme) === sec.os) items.push({ theme, index })
    })
    if (!items.length) continue
    rows.push({ kind: 'header', os: sec.os, title: sec.title, count: items.length })
    for (const item of items) {
      rows.push({ kind: 'theme', theme: item.theme, index: item.index })
    }
  }
  if (!rows.length) return [{ kind: 'theme', theme: list[clamped]!, index: clamped }]
  const selectedRow = rows.findIndex(row => row.kind === 'theme' && row.index === clamped)
  if (selectedRow < 0) return rows.slice(0, visibleRows)
  const start = windowStart(selectedRow, rows.length, visibleRows)
  return rows.slice(start, start + visibleRows)
}

export function cardRows(list: readonly Theme[], index: number, columns: number, visibleRows: number): Theme[][] {
  const count = Math.ceil(list.length / columns)
  const first = windowStart(Math.floor(Math.max(0, index) / columns), count, visibleRows)
  const rows: Theme[][] = []
  for (let row = first; row < Math.min(count, first + visibleRows); row++) {
    rows.push(list.slice(row * columns, (row + 1) * columns))
  }
  return rows
}

// Catalog names and status marks are single-cell characters from ICONS (default Windows and Mac fonts).
export function cardLabel(theme: Theme, width: number, current: boolean, favorite: boolean): string {
  const prefix = theme.dark ? '◆ ' : '◇ '
  const marks = (current ? '●' : '') + (favorite ? '♥' : '')
  const suffix = marks ? ' ' + marks : ''
  const room = Math.max(0, width - prefix.length - suffix.length)
  const name = theme.name.length <= room ? theme.name : room ? theme.name.slice(0, room - 1) + '…' : ''
  return (prefix + name.padEnd(room) + suffix).slice(0, width)
}
