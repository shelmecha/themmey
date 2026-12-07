import type { Theme } from '../types'
import { windowStart } from './theme'

export const tabs = ['dark', 'light', 'windows', 'favorites'] as const
export type Tab = (typeof tabs)[number]

export function nextTab(tab: Tab, backward: boolean): Tab {
  return tabs[(tabs.indexOf(tab) + (backward ? tabs.length - 1 : 1)) % tabs.length]!
}

export function themesIn(themes: readonly Theme[], tab: Tab, favorites: readonly string[], query = ''): Theme[] {
  const needle = query.toLowerCase()
  return themes.filter(theme =>
    (tab === 'favorites'
      ? favorites.includes(theme.slug)
      : tab === 'windows'
        ? Boolean(theme.windows)
        : theme.dark === (tab === 'dark')) &&
    (theme.name.toLowerCase().includes(needle) || theme.slug.toLowerCase().includes(needle)),
  )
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
export function galleryLayout(width: number, height: number, searching: boolean, section?: Tab, windowsFont = false) {
  const columns = 1
  const cardWidth = Math.max(3, width)
  const compact = width < 35
  const fontToggle = `t font:${windowsFont ? 'on' : 'off'}`
  const footer = section === 'windows'
    ? (width < 46 ? ['r rand', 'f fav', '/ find', fontToggle] : ['r random', 'f fav', '/ search', fontToggle])
    : (compact ? ['r random', 'f favorite', '/ search'] : shortcuts)
  const hints = width >= keyHint.length ? [keyHint] : ['Tab sections/♥ · ↑↓ try on', 'Enter keep · Esc undo']
  const body = height - 2 - hints.length - Number(searching) // tabs and shortcut row
  const preview = body >= 3 + 8 // three list lines plus title, strip and mock terminal
  return { columns, cardWidth, footer, hints, preview, visibleRows: Math.max(1, body - (preview ? 8 : 0)) }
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
