import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderElement, RenderNode, UiKeyInput, UiKeyResult } from 'claude-code'

import type { Theme } from '../types'
import {
  ALACRITTY_THEME_FILE,
  GHOSTTY_THEME,
  HERDR_THEME,
  KITTY_THEME_FILE,
  LIVE_PREFERENCE,
  LIVE_SLUG,
  VSCODE_IDES,
  findTheme,
  liveName,
  mergeRestoring,
  ordered,
  preferenceOf,
  slugOfLiveTheme,
  slugOfPreference,
  stamp,
  DEFAULT_THEME,
  statusLineSlug,
  toAgyColors,
  swatchCells,
  toAccent,
  toAlacrittyTheme,
  toClaudeTheme,
  toGhosttyTheme,
  toHerdrTheme,
  toItermDynamicProfile,
  toKittyTheme,
  toLiveTheme,
  orcaCandidates,
  toOrcaRequest,
  toWarpTheme,
  toWtScheme,
  RETRO_FONT_FILES,
  extractWtActiveFontSize,
  retroFontOf,
  retroFontProbesFor,
  updateAlacrittyConfig,
  updateClaudeSettings,
  updateGhosttyConfig,
  updateHerdrFonts,
  updateHerdrRender,
  updateHerdrSettings,
  updateHerdrTuiConfig,
  updateKittyConfig,
  updateOrcaSettings,
  updateStatusLineTheme,
  updateAgySettings,
  updateVscodeSettingsWithState,
  nextWarpFile,
  updateWarpFont,
  updateWarpSettings,
  updateWtSettingsWithState,
  wtMatchesProfileId,
  toOrcaAppearanceSnapshot,
  warpThemeName,
} from './theme'
import type { HerdrRetroState, OrcaRenderRetroState, OrcaRetroState, RetroFontSpec, RetroPlatform, RetroSlot, RetroState, WarpRetroState, WtRetroState } from './theme'
import { cardLabel, cardRows, galleryLayout, moveIn, moveKeys, nextTab, tabs, themesIn, toggleFavorite } from './gallery'
import type { MoveKey, Tab } from './gallery'
import { splitBoxes, splitReply } from './labels'
import type { Piece } from './labels'

const PANE = 'themmey'
const COMMAND = 'themmey'
// Windows Terminal settings under %LOCALAPPDATA%: the Store build, the Preview build, the unpackaged build.
const WT_SETTINGS = [
  'Packages/Microsoft.WindowsTerminal_8wekyb3d8bbwe/LocalState/settings.json',
  'Packages/Microsoft.WindowsTerminalPreview_8wekyb3d8bbwe/LocalState/settings.json',
  'Microsoft/Windows Terminal/settings.json',
]

const HIGHLIGHT = { plugin: 'themmey', key: 'highlight' } as const
const TAB = { plugin: 'themmey', key: 'tab' } as const
const QUERY = { plugin: 'themmey', key: 'query' } as const
const SEARCHING = { plugin: 'themmey', key: 'searching' } as const
const highlight = atom(HIGHLIGHT, '')
const tab = atom(TAB, 'dark')
const query = atom(QUERY, '')
const searching = atom(SEARCHING, false)
const current = atom({ plugin: 'themmey', key: 'current' } as const, '')
const appliedFont = atom({ plugin: 'themmey', key: 'appliedFont' } as const, false)
// The theme whose scheme and accent were last written, for follow() when there is no accent file.
const followed = atom({ plugin: 'themmey', key: 'followed' } as const, '')
// The theme preference Claude Code draws with now. It reads the preference only at start and from /theme
// (seen in 2.1.302), so a pick shows at once only when this is the live file's preference.
const live = atom({ plugin: 'themmey', key: 'live' } as const, '')
// The preference settings.json held when this module last read or wrote it: a change it did not make is /theme's.
const seen = atom({ plugin: 'themmey', key: 'seen' } as const, '')
// True from the time this session opened /theme for the person until the preference is read again.
const asked = atom({ plugin: 'themmey', key: 'asked' } as const, false)
// A hook cannot run a command while its own event holds the turn: /theme opens this long after the pick.
const THEME_DIALOG_DELAY_MS = 1000
// A theme picked before Claude Code draws the live file; its terminal colors wait for the person's /theme selection.
const pending = atom({ plugin: 'themmey', key: 'pending' } as const, '')
// The slug whose colors the terminals show now: a pick that changes them between dark and light asks first.
const outside = atom({ plugin: 'themmey', key: 'outside' } as const, '')
const PENDING_POLLS = 90
const PENDING_POLL_MS = 2000

// A reply label's place on the engine's row: one blank row above the text, and the
// text two cells in after the reply bullet (none on a later block).
const LABEL_TOP = 1
const LABEL_INDENT = 2
// A category bullet's words ("- Done (2026-10-17)" draws DONE): the H2 tier under the labels.
// The color is a theme key, so each theme draws it in its own color: 'suggestion' is the theme's
// interface color, apart from the labels' 'claude' accent.
const HEADING_COLOR = 'suggestion'
// Labels drawn in inverse video (the Claude color as the background) so finished work stands out.
const INVERSE_LABELS = new Set(['DONE'])
const HEADING_UNDERLINE = true
const HEADING_CAPS = true
// A dash item with the H2 look reads as a heading line: its "-" mark is painted over with
// HEADING_DASH, one cell. A numbered item keeps its number.
const HEADING_HIDE_DASH = true
// The mark painted over the dash: a bullet every default font has (no Nerd Font needed). ' ' paints it blank.
const HEADING_DASH = '\u2022'
// The words start after the engine's "- " list mark, two cells.
const HEADING_INDENT = 2
// A callout block (`★ FYI ───` … `───`) is drawn in a box: the 'single' border of Ink's Box, as in
// the mods gallery's BOX BORDERS sample. The border takes the theme's quiet 'subtle' color; the
// title on the top border takes the HEADING_COLOR, bold.
const BOX_STYLE = 'single'
const BOX_COLOR = 'subtle'
const BOX_TITLE_COLOR = HEADING_COLOR
// The title starts this many cells into the top border: past the corner and one rule cell.
const BOX_TITLE_LEFT = 2
// The reply bullet a callout block draws when it opens the reply.
const BULLET = '●'

const LIST = ordered()
const SWATCHES = ['red', 'green', 'yellow', 'blue', 'magenta', 'cyan'] as const
// Key and wheel events carry no dimensions. Use the last measured terminal geometry.
let terminalSize = { width: 46, height: 30 }

function storedSlugs(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((slug): slug is string => typeof slug === 'string') : []
}

async function matches($: EngineInterface, section: Tab, text: string) {
  const favorites = section === 'favorites' ? storedSlugs(await $.store.get('favorites')) : []
  return themesIn(LIST, section, favorites, text)
}

// Live try-on: every app follows the highlight once it rests, Enter keeps it and Esc puts back the theme
// the picker opened on. Module values: a reload mid-pick only forgets the undo, the files stay consistent.
// The rest is long enough to pass over a held arrow key or a turning wheel, and short enough to feel at once.
export const TRY_ON_MS = 150
let tryOn = 0 // bumped by each highlight change; a waiting try-on runs only while it is still the latest
let applying: Promise<unknown> = Promise.resolve() // applies run one at a time
/** One opening of the picker: the slug and retro-font toggle it opened on, for Esc, and the backups made since: one per file, not one per try-on. */
type Picking = { opened: string; openedFont: boolean; toggledFont: boolean; backups: Set<string> }
let pick: Picking | undefined // the open picker
let settling: { slug: string } | undefined // the theme a keep or an undo still writes: a picker that opens now opens on it

/** Resolves when no apply runs or waits. */
export const idle = async () => {
  let last: unknown
  do {
    last = applying
    await last
  } while (last !== applying)
}

/** Runs `work` after every apply before it. The queue goes on after a failure. */
function queue<T>(work: () => Promise<T>): Promise<T> {
  const run = applying.then(work)
  applying = run.catch(() => undefined)
  return run
}

/** made: the backup set of the pick this apply belongs to. An apply outside a pick has none, and shares none. */
function queueApply($: EngineInterface, theme: Theme, quiet: boolean, made?: Set<string>, stillWanted: () => boolean | Promise<boolean> = () => true) {
  return queue(async () => {
    if (await stillWanted()) await apply($, theme, quiet, made)
  }).catch(error => $.ui.toast(`Could not apply ${theme.name}: ${String(error)}`))
}

/**
 * The picker opened on a theme that is not Themmey's (the first run, or a built-in theme): Esc has no theme to put
 * back. A highlight then shows in the pane only, and Enter makes the first write.
 */
const paneOnly = () => !!pick && !findTheme(pick.opened)

function scheduleTryOn($: EngineInterface, force = false) {
  const mine = ++tryOn
  if (paneOnly()) return
  const set = pick?.backups
  $.clock.after(TRY_ON_MS, async () => {
    if (mine !== tryOn) return
    const theme = findTheme(await read($, highlight))
    // The theme in use is read when this try-on's turn comes: a try-on that still writes has not changed it yet.
    if (theme) void queueApply($, theme, true, set, async () => mine === tryOn && (force || theme.slug !== (await read($, current))))
  })
}

/**
 * Enter and Esc: the pane closes first, so the key is released before file writes or terminal sync can exceed the
 * 50 ms budget. The place in the queue is taken at once, and `slug` is named as the theme on its way: a picker
 * opened before the writes end opens on it, and its Esc goes back to it.
 */
async function settle($: EngineInterface, slug: string | undefined, work: (made: Set<string> | undefined) => Promise<void>) {
  tryOn++
  const mine = pick
  pick = undefined
  const token = slug ? (settling = { slug }) : undefined
  let release = () => {}
  const released = new Promise<void>(resolve => { release = resolve })
  void queue(async () => {
    await released
    try {
      await work(mine?.backups)
    } finally {
      if (token && settling === token) settling = undefined
    }
  }).catch(error => $.ui.toast(`Could not apply the theme: ${String(error)}`))
  try {
    await $.ui.close({ id: PANE })
  } finally {
    // Without a timer the writes start now: a place in the queue that is never given up stops every later pick.
    try {
      $.clock.after(1, release)
    } catch {
      release()
    }
  }
}

async function setHighlight($: EngineInterface, slug: string) {
  await $.state.set(HIGHLIGHT, slug)
  if (slug) scheduleTryOn($)
}

async function switchTab($: EngineInterface, section: Tab) {
  const list = await matches($, section, await read($, query))
  await $.state.set(TAB, section)
  await setHighlight($, list[0]?.slug ?? '')
}

async function changeQuery($: EngineInterface, text: string, active = true) {
  const list = await matches($, await read($, tab), text)
  await Promise.all([$.state.set(QUERY, text), $.state.set(SEARCHING, active)])
  await setHighlight($, list[0]?.slug ?? '')
}

/** Enter: keep the theme (the full apply, with its toast and first-pick help). */
async function keep($: EngineInterface, theme: Theme) {
  await settle($, theme.slug, async made => {
    try {
      await apply($, theme, false, made)
    } catch (error) {
      $.ui.toast(`Could not apply ${theme.name}: ${String(error)}`)
    }
  })
}

/** Esc: put back the theme and retro-font toggle the picker opened on, if a try-on changed them. */
async function undo($: EngineInterface) {
  const mine = pick
  const back = findTheme(mine?.opened ?? '')
  const openedFont = mine?.openedFont
  const toggledFont = mine?.toggledFont === true
  await settle($, back?.slug, async made => {
    const storeFont = (await $.store.get('windowsFont')) === true
    if (toggledFont && openedFont !== undefined && storeFont !== openedFont) await setWindowsFont($, openedFont)
    const fontApplied = await read($, appliedFont)
    const expectedFont = Boolean(back?.windows && (toggledFont ? openedFont : storeFont))
    const fontDrifted = toggledFont && openedFont !== undefined && fontApplied !== expectedFont
    if (!back || (!fontDrifted && back.slug === (await read($, current)))) return
    try {
      await apply($, back, true, made)
      $.ui.toast(`Theme: back to ${back.label}`)
    } catch (error) {
      $.ui.toast(`Could not apply ${back.name}: ${String(error)}`)
    }
  })
}

async function navigate($: EngineInterface, key: MoveKey | 'random') {
  const [section, text, slug, active] = await Promise.all([read($, tab), read($, query), read($, highlight), read($, searching)])
  const list = await matches($, section, text)
  if (!list.length) return
  const { columns, visibleRows } = galleryLayout(terminalSize.width, terminalSize.height, active)
  const index = Math.max(0, list.findIndex(theme => theme.slug === slug))
  const target = key === 'random' ? Math.floor(Math.random() * list.length) : moveIn(list, index, key, columns, visibleRows)
  if (list[target]!.slug !== slug) await setHighlight($, list[target]!.slug)
}

async function favorite($: EngineInterface) {
  const [slug, section, text] = await Promise.all([read($, highlight), read($, tab), read($, query)])
  if (!slug) return
  // Another session may edit the same store key between the read and the write.
  for (;;) {
    const held = await $.store.get('favorites', { isVersioned: true })
    const slugs = toggleFavorite(storedSlugs(held.value), slug)
    if (!(await $.store.set('favorites', slugs, { ifVersion: held.version })).isSet) continue
    if (section === 'favorites' && !slugs.includes(slug)) {
      await setHighlight($, themesIn(LIST, section, slugs, text)[0]?.slug ?? '')
    }
    // Store reads, unlike state reads, do not subscribe the drawing.
    await $.ui.invalidate('ui.render')
    return
  }
}

async function setWindowsFont($: EngineInterface, nextValue?: boolean): Promise<boolean> {
  for (;;) {
    const held = await $.store.get('windowsFont', { isVersioned: true })
    const was = held.value === true
    const next = nextValue ?? !was
    if (!(await $.store.set('windowsFont', next, { ifVersion: held.version })).isSet) continue
    return next
  }
}

async function toggleWindowsFont($: EngineInterface) {
  if (pick) pick.toggledFont = true
  await setWindowsFont($)
  await $.ui.invalidate('ui.render')
  if (!paneOnly()) {
    const theme = findTheme(await read($, highlight))
    if (theme?.windows) scheduleTryOn($, true)
  }
}

async function applyCard($: EngineInterface, theme: Theme) {
  await keep($, theme)
}

async function home($: EngineInterface): Promise<string> {
  return fsPath((await $.env.get('USERPROFILE')) || (await $.env.get('HOME')) || '')
}

const fsPath = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '')

async function readOr($: EngineInterface, path: string): Promise<string | undefined> {
  try {
    if (!(await $.fs.exists(path))) return undefined
    const text = await $.fs.read(path)
    return typeof text === 'string' ? text : undefined
  } catch {
    return undefined
  }
}

// The folder under ~/.claude/backups for each kind of file the picker backs up.
const BACKUP_SECTIONS = {
  claudeSettings: 'settings/claude',
  wtSettings: 'settings/windows-terminal',
  warpTheme: 'settings/warp',
  vscodeSettings: 'settings/vscode',
  ghosttyConfig: 'settings/ghostty',
  kittyConfig: 'settings/kitty',
  alacrittyConfig: 'settings/alacritty',
  itermProfile: 'settings/iterm2',
  herdrSettings: 'settings/herdr',
  herdrTuiConfig: 'settings/herdr-terminal',
  agySettings: 'settings/agy',
  theme: 'themes',
} as const
type BackupSection = keyof typeof BACKUP_SECTIONS

/**
 * Copies a user file to ~/.claude/backups/<section>/<name>.<stamp> before it is changed.
 * $.fs.write makes the section folder when it is not there.
 */
async function backup($: EngineInterface, root: string, section: BackupSection, name: string, text: string, made: Set<string> | undefined, source = name): Promise<string> {
  const key = `${section}/${source}`
  if (made?.has(key)) return ''
  const base = `${root}/.claude/backups/${BACKUP_SECTIONS[section]}/${name}.${stamp(new Date())}`
  let target = base
  for (let i = 0; ; i++) {
    target = i === 0 ? base : `${base}.${i}`
    if (await $.fs.exists(target)) continue
    try {
      const claim = await $.fs.write(target, text, { ifVersion: 0 })
      if (!claim || claim.isSet) break
    } catch (error) {
      let exists = false
      try {
        exists = await $.fs.exists(target)
      } catch {}
      if (exists) continue
      throw error
    }
  }
  made?.add(key)
  return target
}

/** The theme preference in the user settings.json, as a custom theme preference; undefined when there is none. */
async function currentPreference($: EngineInterface): Promise<unknown> {
  const root = await home($)
  const settings = root ? await readOr($, `${root}/.claude/settings.json`) : undefined
  try {
    return (JSON.parse(settings ?? '{}') as { theme?: unknown }).theme
  } catch {
    return undefined
  }
}

async function currentSlug($: EngineInterface): Promise<string> {
  const preference = await currentPreference($)
  if (preference !== LIVE_PREFERENCE) return slugOfPreference(preference)
  return slugOfLiveTheme(await readOr($, `${await home($)}/.claude/themes/${LIVE_SLUG}.json`))
}

/**
 * Reads the preference in settings.json and keeps `live` in step: a change to another theme that this module did
 * not write came from /theme (or a hand edit), and Claude Code draws that theme now. A change to the live file's
 * preference is left out: another session's picker can write it, and this session still draws its own theme.
 * The exception: this session opened /theme for the person, so the change to the live file is their selection here.
 */
async function observe($: EngineInterface): Promise<unknown> {
  const preference = await currentPreference($)
  const key = typeof preference === 'string' ? preference : ''
  if (key !== (await read($, seen))) {
    await update($, seen, () => key)
    if (key !== LIVE_PREFERENCE || (await read($, asked))) await update($, live, () => key)
  }
  // One read after the dialog decides: a later change to the live file's preference is another session's.
  await update($, asked, () => false)
  if (preference === LIVE_PREFERENCE) await flushPending($)
  return preference
}

/** Claude Code now draws the live file: the terminals take the theme that waited for it, however late the selection came. */
async function flushPending($: EngineInterface): Promise<void> {
  const slug = await read($, pending)
  const theme = slug ? ordered().find(t => t.slug === slug) : undefined
  const root = await home($)
  if (!theme || !root) return
  await update($, pending, () => '')
  const winFontAtApply = (await $.store.get('windowsFont')) === true
  const outsideRes = await applyOutsideAsked($, root, theme, false, undefined, winFontAtApply)
  if (outsideRes.didRun) await update($, appliedFont, () => outsideRes.appliedFont)
}

/** Opens Claude Code's /theme for the person, after the hook that made the pick has returned. */
async function openThemeDialog($: EngineInterface): Promise<void> {
  try {
    await $.clock.sleep(THEME_DIALOG_DELAY_MS)
    await update($, asked, () => true)
    await $.command.run({ command: 'theme' })
    // Once the person selects the live file, the terminals follow the theme that waited for it.
    for (let i = 0; i < PENDING_POLLS; i++) {
      if ((await currentPreference($)) === LIVE_PREFERENCE) {
        await observe($)
        return
      }
      await $.clock.sleep(PENDING_POLL_MS)
    }
  } catch {
    // The toast and the command's answer name the step: the person can open /theme.
  }
}

/** Writes the theme everywhere it shows: Claude Code, Windows Terminal, the shared accent file. */
/** quiet: a try-on from the picker, so no toast and no /theme dialog until the person keeps a theme. */
async function apply($: EngineInterface, theme: Theme, quiet = false, made?: Set<string>): Promise<string[]> {
  const root = await home($)
  // With no home folder every path would start at the drive root: nothing is written there.
  if (!root) throw new Error(NO_HOME)
  const notes: string[] = []
  await observe($)

  // 1. The theme's own file, so /theme lists it, and the live file, which Claude Code reloads at once when it is
  // the theme in use: the preference names the live file, so each pick after the first start on it shows at once.
  const preference = LIVE_PREFERENCE
  for (const [file, content] of [
    [`${preferenceOf(theme).replace(/^custom:/, '')}.json`, toClaudeTheme(theme)],
    [`${LIVE_SLUG}.json`, toLiveTheme(theme)],
  ] as const) {
    const path = `${root}/.claude/themes/${file}`
    const old = await readOr($, path)
    if (old !== undefined) await backup($, root, 'theme', file, old, made)
    await $.fs.write(path, JSON.stringify(content, null, 2) + '\n')
    notes.push(`theme file ${path}`)
  }

  // 2. Point Claude Code at the live file: the /config row first, then make sure settings.json agrees.
  // The /config row takes the built-in themes only, so a refusal is expected; settings.json takes effect at the next start.
  let refused = false
  try {
    const { deny } = await $.config.set({ key: 'theme', value: preference })
    if (!deny) {
      notes.push('config.set theme')
      await update($, live, () => preference)
    }
  } catch (error) {
    notes.push(`config.set failed (${String(error).slice(0, 80)})`)
  }
  const settingsPath = `${root}/.claude/settings.json`
  const settings = await readOr($, settingsPath)
  try {
    if (settings === undefined) {
      // A fresh install can have no user settings.json yet: make one that holds only the theme.
      await $.fs.write(settingsPath, JSON.stringify({ theme: preference }, null, 2) + '\n')
      notes.push('settings.json theme')
    } else if ((JSON.parse(settings) as { theme?: unknown }).theme !== preference) {
      const next = updateClaudeSettings(settings, preference)
      await backup($, root, 'claudeSettings', 'settings.json', settings, made)
      await $.fs.write(settingsPath, next)
      notes.push('settings.json theme')
    }
    await update($, seen, () => preference)
  } catch (error) {
    notes.push(`settings.json skipped (${String(error).slice(0, 80)})`)
    refused = true
  }

  // Claude Code still draws another file: it changes to the live file at its next start, not now.
  const later = (await read($, live)) !== LIVE_PREFERENCE
  // Claude Code keeps its settings file closed to plugins (seen in 2.1.334): a restart changes nothing then.
  // The person selects the live file in /theme one time; each pick after that shows at once.
  const select = later && refused

  // 3 and 4. Windows Terminal and the accent file. While Claude Code still draws another theme, the terminals wait:
  // a light terminal under a dark Claude Code theme (or the other way) leaves the typed text unreadable.
  const winFontAtApply = (await $.store.get('windowsFont')) === true
  let appliedFontResult: boolean | undefined
  if (select) {
    if (!quiet) await update($, pending, () => theme.slug)
    notes.push('terminals wait until Claude Code shows the theme')
  } else {
    await update($, pending, () => '')
    const outsideRes = await applyOutsideAsked($, root, theme, quiet, made, winFontAtApply)
    notes.push(...outsideRes.notes)
    if (outsideRes.didRun) appliedFontResult = outsideRes.appliedFont
  }

  await update($, followed, () => theme.slug)
  await update($, current, () => theme.slug)
  if (appliedFontResult !== undefined) await update($, appliedFont, () => appliedFontResult)
  if (quiet) return notes
  if (select) {
    notes.push(`Claude Code: select "${liveName(theme)}" in /theme one time`)
    void openThemeDialog($)
  } else if (later) notes.push('Claude Code changes after a restart')
  const step = select ? `. Select "${liveName(theme)}" in /theme one time to see it here.` : later ? '. Restart Claude Code one time to see it here.' : ''
  $.ui.toast(`Theme: ${theme.label}${step}`)
  return notes
}

export const NO_HOME = 'no home folder (HOME and USERPROFILE are not set)'
export const FLIP_QUESTION = 'Other open Claude Code windows keep their old colors until they restart, and their text can be hard to read on the new terminal background. Change the terminals too?'
export const FLIP_YES = 'Change the terminals'
export const FLIP_NO = 'Only this Claude Code'

type RetroSlotGroup = 'wt' | 'herdr' | 'orca' | 'orcaRender' | 'warp' | 'vscode'
type RetroSlotMap = {
  wt: WtRetroState
  herdr: HerdrRetroState
  orca: OrcaRetroState
  orcaRender: OrcaRenderRetroState
  warp: WarpRetroState
  vscode: RetroSlot<string>
}

let retroChain: Promise<void> = Promise.resolve()

const nonEmptySlot = <T,>(slot: T | undefined): T | undefined =>
  slot && typeof slot === 'object' && !Object.keys(slot).length ? undefined : slot

function setRetroSlot<K extends RetroSlotGroup>(
  state: RetroState,
  group: K,
  path: string,
  slot: RetroSlotMap[K] | undefined,
): RetroState {
  const { claudeDesktop: _legacy, ...next } = state as RetroState & { claudeDesktop?: unknown }
  const prevMap = state[group] as Record<string, RetroSlotMap[K]> | undefined
  const nextMap: Record<string, RetroSlotMap[K]> = prevMap ? { ...prevMap } : {}
  if (slot !== undefined) {
    nextMap[path] = slot
    next[group] = nextMap as RetroState[K]
  } else if (prevMap && Object.hasOwn(prevMap, path)) {
    delete nextMap[path]
    if (Object.keys(nextMap).length) next[group] = nextMap as RetroState[K]
    else delete next[group]
  }
  return next
}

const RETRO_LOCK_TTL_MS = 10_000
const RETRO_LOCK_POLL_MS = 25
const RETRO_LOCK_MAX_ATTEMPTS = 440
let retroLockSeq = 0
let retroWriteSeq = 0

type RetroInflight = { id: string; path: string; text: string; baselineText?: string; hadBaseline?: boolean; absentText?: string }
type RetroEvictedPath = { writers: Record<string, string>; latestText?: string; hadLatest?: boolean; absentText?: string }
type RetroLock = {
  owner: string | null
  at: number
  inflights?: Record<string, RetroInflight>
  inflight?: RetroInflight
  evictedByPath?: Record<string, RetroEvictedPath>
}
type RetroBaseline = { hadBaseline?: boolean; baselineText?: string; absentText?: string }

const isRetroLock = (v: unknown): v is RetroLock =>
  Boolean(
    v &&
    typeof v === 'object' &&
    (((v as RetroLock).owner === null) || typeof (v as RetroLock).owner === 'string') &&
    typeof (v as RetroLock).at === 'number' &&
    Number.isFinite((v as RetroLock).at),
  )

const cloneInflights = (src?: Record<string, RetroInflight>): Record<string, RetroInflight> | undefined => {
  if (!src) return undefined
  const out: Record<string, RetroInflight> = {}
  for (const [k, v] of Object.entries(src)) {
    if (v && typeof v.id === 'string' && typeof v.path === 'string') out[k] = { ...v }
  }
  return Object.keys(out).length ? out : undefined
}

const cloneEvictedByPath = (src?: Record<string, RetroEvictedPath>): Record<string, RetroEvictedPath> | undefined => {
  if (!src) return undefined
  const out: Record<string, RetroEvictedPath> = {}
  for (const [k, v] of Object.entries(src)) {
    if (v && v.writers && Object.keys(v.writers).length > 0) {
      out[k] = {
        writers: { ...v.writers },
        ...(v.hadLatest ? { latestText: v.latestText, hadLatest: true } : {}),
        ...(v.absentText !== undefined ? { absentText: v.absentText } : {}),
      }
    }
  }
  return Object.keys(out).length ? out : undefined
}

const promoteInflights = (
  evictedSrc?: Record<string, RetroEvictedPath>,
  inflights?: Record<string, RetroInflight>,
  legacyInflight?: RetroInflight,
): Record<string, RetroEvictedPath> | undefined => {
  const claimed = cloneEvictedByPath(evictedSrc) ?? {}
  const list = Object.values(inflights ?? {})
  if (legacyInflight && !inflights?.[legacyInflight.id]) list.push(legacyInflight)
  for (const inf of list) {
    const existing = claimed[inf.path]
    const writers = { ...(existing?.writers ?? {}), [inf.id]: inf.text }
    const hadLatest = Boolean(existing?.hadLatest || inf.hadBaseline)
    const latestText = existing?.hadLatest ? existing.latestText : inf.baselineText
    const absentText = inf.absentText ?? existing?.absentText
    claimed[inf.path] = {
      writers,
      ...(hadLatest ? { latestText, hadLatest: true } : {}),
      ...(absentText !== undefined ? { absentText } : {}),
    }
  }
  return Object.keys(claimed).length ? claimed : undefined
}

type RetroLockHandle = {
  refresh: () => Promise<void>
  assertHeld: () => Promise<void>
  readProtected: (path: string, reader: () => Promise<string | undefined>) => Promise<string | undefined>
  fencedWrite: (path: string, text: string, baseline?: RetroBaseline) => Promise<void>
  repairWrite: (path: string, text: string, ackIds: string[], absentText?: string) => Promise<void>
  ackEvictedWriter: (path: string, writeId: string) => Promise<void>
  ackEvictedWriters: (path: string, writeIds: string[]) => Promise<void>
  release: () => Promise<void>
}

async function acquireRetroLock($: EngineInterface): Promise<RetroLockHandle> {
  const token = `${Date.now()}-${++retroLockSeq}-${Math.random().toString(36).slice(2, 10)}`
  let readErrors = 0
  let writeErrors = 0
  let seenVersion = -1
  let sameVersionSleeps = 0

  for (let attempt = 0; attempt < RETRO_LOCK_MAX_ATTEMPTS; attempt++) {
    let held: { value: unknown; version: number }
    try {
      held = await $.store.get('retroLock', { isVersioned: true })
      readErrors = 0
    } catch {
      if (++readErrors >= 3) {
        throw new Error('retroLock store unavailable')
      }
      try {
        await $.clock.sleep(RETRO_LOCK_POLL_MS)
      } catch {
        throw new Error('retroLock sleep interrupted')
      }
      continue
    }

    const now = Date.now()
    if (held.version !== seenVersion) {
      seenVersion = held.version
      sameVersionSleeps = 0
    }
    const active =
      isRetroLock(held.value) &&
      typeof held.value.owner === 'string' &&
      held.value.owner.length > 0 &&
      held.value.owner !== token &&
      held.value.at <= now + 1_000 &&
      now - held.value.at < RETRO_LOCK_TTL_MS &&
      sameVersionSleeps * RETRO_LOCK_POLL_MS < RETRO_LOCK_TTL_MS

    if (!active) {
      const prev = isRetroLock(held.value) ? held.value : undefined
      const nextEvicted =
        prev && prev.owner && prev.owner !== token
          ? promoteInflights(prev.evictedByPath, prev.inflights, prev.inflight)
          : cloneEvictedByPath(prev?.evictedByPath)
      const nextLock: RetroLock = {
        owner: token,
        at: now,
        ...(nextEvicted ? { evictedByPath: nextEvicted } : {}),
      }
      try {
        const claim = await $.store.set('retroLock', nextLock, { ifVersion: held.version })
        writeErrors = 0
        if (claim.isSet) {
          const updateOwned = async (buildNext: (cur: RetroLock) => RetroLock | null): Promise<boolean> => {
            for (let casAttempt = 0; casAttempt < 16; casAttempt++) {
              const cur = await $.store.get('retroLock', { isVersioned: true })
              if (!isRetroLock(cur.value) || cur.value.owner !== token) return false
              const updated = buildNext(cur.value)
              if (updated === cur.value) return true
              const res = await $.store.set('retroLock', updated, { ifVersion: cur.version })
              if (res.isSet) return true
            }
            return false
          }
          const assertHeld = async () => {
            if (!(await updateOwned(cur => ({ ...cur, owner: token, at: Date.now() })))) {
              throw new Error('retroLock lease lost')
            }
          }
          const ackEvictedWriters = async (path: string, writeIds: string[]) => {
            try {
              await updateOwned(cur => {
                const cloned = cloneEvictedByPath(cur.evictedByPath)
                if (!cloned || !cloned[path]) return cur
                for (const id of writeIds) delete cloned[path]!.writers[id]
                if (Object.keys(cloned[path]!.writers).length === 0) delete cloned[path]
                const remaining = Object.keys(cloned).length ? cloned : undefined
                const keptInflights = cloneInflights(cur.inflights)
                return {
                  owner: token,
                  at: Date.now(),
                  ...(keptInflights ? { inflights: keptInflights } : {}),
                  ...(remaining ? { evictedByPath: remaining } : {}),
                }
              })
            } catch {}
          }
          const ackEvictedWriter = (path: string, writeId: string) => ackEvictedWriters(path, [writeId])
          const performReadProtected = async (
            path: string,
            reader: () => Promise<string | undefined>,
          ): Promise<string | undefined> => {
            let diskRaw = await reader()
            const cur = await $.store.get('retroLock', { isVersioned: true })
            const ev = isRetroLock(cur.value) ? cur.value.evictedByPath?.[path] : undefined
            if (!ev) return diskRaw
            const staleSet = new Set(Object.values(ev.writers))
            if (diskRaw !== undefined && staleSet.has(diskRaw)) {
              if (ev.hadLatest) {
                diskRaw = ev.latestText
                const targetText = ev.latestText ?? ev.absentText
                if (targetText !== undefined) {
                  await performWrite(path, targetText, { repairAckIds: [], baseline: { absentText: ev.absentText } })
                }
              }
            } else if (!ev.hadLatest) {
              try {
                await updateOwned(lockNow => {
                  const cloned = cloneEvictedByPath(lockNow.evictedByPath)
                  if (!cloned?.[path] || cloned[path]!.hadLatest) return lockNow
                  cloned[path] = { ...cloned[path]!, latestText: diskRaw, hadLatest: true }
                  return { ...lockNow, owner: token, at: Date.now(), evictedByPath: cloned }
                })
              } catch {}
            }
            return diskRaw
          }
          const performWrite = async (
            path: string,
            text: string,
            opts?: { baseline?: RetroBaseline; repairAckIds?: string[] },
          ): Promise<void> => {
            const isRepair = opts?.repairAckIds !== undefined
            let effectiveBaseline = opts?.baseline
            if (!isRepair && !effectiveBaseline?.hadBaseline) {
              const autoBase = await performReadProtected(path, () => readOr($, path))
              effectiveBaseline = {
                hadBaseline: true,
                baselineText: autoBase,
                ...(effectiveBaseline?.absentText !== undefined ? { absentText: effectiveBaseline.absentText } : {}),
              }
            }
            const writeId = `${token}:w${++retroWriteSeq}`
            const began = await updateOwned(cur => {
              const cloned = cloneEvictedByPath(cur.evictedByPath)
              if (!isRepair && cloned?.[path] && !cloned[path]!.hadLatest && effectiveBaseline?.hadBaseline) {
                cloned[path] = {
                  ...cloned[path]!,
                  latestText: effectiveBaseline.baselineText,
                  hadLatest: true,
                  ...(effectiveBaseline.absentText !== undefined && cloned[path]!.absentText === undefined
                    ? { absentText: effectiveBaseline.absentText }
                    : {}),
                }
              }
              const nextInflights = cloneInflights(cur.inflights) ?? {}
              nextInflights[writeId] = {
                id: writeId,
                path,
                text,
                ...(!isRepair && effectiveBaseline?.hadBaseline
                  ? { baselineText: effectiveBaseline.baselineText, hadBaseline: true }
                  : {}),
                ...(effectiveBaseline?.absentText !== undefined ? { absentText: effectiveBaseline.absentText } : {}),
              }
              return {
                owner: token,
                at: Date.now(),
                inflights: nextInflights,
                ...(cloned ? { evictedByPath: cloned } : {}),
              }
            })
            if (!began) throw new Error('retroLock lease lost')

            try {
              await $.fs.write(path, text)
            } catch (writeErr) {
              try {
                await updateOwned(cur => {
                  if (!cur.inflights?.[writeId]) return cur
                  const nextInflights = cloneInflights(cur.inflights)
                  if (nextInflights) delete nextInflights[writeId]
                  const keptInflights = nextInflights && Object.keys(nextInflights).length > 0 ? nextInflights : undefined
                  const cloned = cloneEvictedByPath(cur.evictedByPath)
                  return {
                    owner: token,
                    at: Date.now(),
                    ...(keptInflights ? { inflights: keptInflights } : {}),
                    ...(cloned ? { evictedByPath: cloned } : {}),
                  }
                })
              } catch {}
              throw writeErr
            }

            const finished = await updateOwned(cur => {
              const nextInflights = cloneInflights(cur.inflights)
              if (nextInflights) delete nextInflights[writeId]
              const keptInflights = nextInflights && Object.keys(nextInflights).length > 0 ? nextInflights : undefined
              const cloned = cloneEvictedByPath(cur.evictedByPath)
              if (cloned?.[path]) {
                if (isRepair) {
                  for (const ackId of opts!.repairAckIds!) delete cloned[path]!.writers[ackId]
                  if (Object.keys(cloned[path]!.writers).length === 0) delete cloned[path]
                } else {
                  cloned[path] = {
                    ...cloned[path]!,
                    latestText: text,
                    hadLatest: true,
                    ...(effectiveBaseline?.absentText !== undefined ? { absentText: effectiveBaseline.absentText } : {}),
                  }
                }
              }
              const remaining = cloned && Object.keys(cloned).length > 0 ? cloned : undefined
              return {
                owner: token,
                at: Date.now(),
                ...(keptInflights ? { inflights: keptInflights } : {}),
                ...(remaining ? { evictedByPath: remaining } : {}),
              }
            })
            if (finished) return

            try {
              const idsToAck = [writeId, ...(opts?.repairAckIds ?? [])]
              const cur = await $.store.get('retroLock', { isVersioned: true })
              const lockVal = isRetroLock(cur.value) ? cur.value : undefined
              const hasPending = Boolean(lockVal && idsToAck.some(id => Boolean(lockVal.evictedByPath?.[path]?.writers[id])))
              if (hasPending) {
                const healLock = await acquireRetroLock($)
                try {
                  const latest = await $.store.get('retroLock', { isVersioned: true })
                  const ev = isRetroLock(latest.value) ? latest.value.evictedByPath?.[path] : undefined
                  const presentIds = ev ? idsToAck.filter(id => Object.hasOwn(ev.writers, id)) : []
                  if (isRetroLock(latest.value) && latest.value.owner !== null && ev && presentIds.length > 0) {
                    const diskNow = await readOr($, path)
                    const shouldRestore =
                      ev.hadLatest && (diskNow === undefined || diskNow === text || Object.values(ev.writers).includes(diskNow))
                    const targetText = ev.latestText ?? ev.absentText
                    if (shouldRestore && targetText !== undefined && diskNow !== targetText) {
                      await healLock.repairWrite(path, targetText, presentIds, ev.absentText)
                    } else {
                      await healLock.ackEvictedWriters(path, presentIds)
                    }
                  }
                } finally {
                  await healLock.release()
                }
              }
            } catch {}
            throw new Error('retroLock lease lost')
          }
          return {
            refresh: async () => {
              try {
                await updateOwned(cur => ({ ...cur, owner: token, at: Date.now() }))
              } catch {}
            },
            assertHeld,
            readProtected: performReadProtected,
            fencedWrite: (path, text, baseline) => performWrite(path, text, { baseline }),
            repairWrite: (path, text, ackIds, absentText) =>
              performWrite(path, text, { repairAckIds: ackIds, ...(absentText !== undefined ? { baseline: { absentText } } : {}) }),
            ackEvictedWriter,
            ackEvictedWriters,
            release: async () => {
              try {
                await updateOwned(cur => {
                  const remaining = promoteInflights(cur.evictedByPath, cur.inflights, cur.inflight)
                  return remaining ? { owner: null, at: 0, evictedByPath: remaining } : null
                })
              } catch {}
            },
          }
        }
        continue
      } catch {
        if (++writeErrors >= 3) {
          throw new Error('retroLock claim failed')
        }
      }
    }

    try {
      await $.clock.sleep(RETRO_LOCK_POLL_MS)
      sameVersionSleeps++
    } catch {
      throw new Error('retroLock sleep interrupted')
    }
  }
  throw new Error('retroLock busy')
}

/** Serializes read-modify-write access to `retro-state.json` across parallel app syncs, overlapping applies, and concurrent sessions. */
async function withRetroState<T>(
  $: EngineInterface,
  retroPath: string,
  fn: (ctx: {
    state: RetroState
    save: (next: RetroState) => Promise<void>
    assertHeld: () => Promise<void>
    readProtected: (path: string, reader: () => Promise<string | undefined>) => Promise<string | undefined>
    fencedWrite: (path: string, text: string, baseline?: RetroBaseline) => Promise<void>
  }) => Promise<T>,
): Promise<T> {
  let resolveOut!: (v: T) => void
  let rejectOut!: (e: unknown) => void
  const out = new Promise<T>((res, rej) => {
    resolveOut = res
    rejectOut = rej
  })
  retroChain = retroChain.then(async () => {
    let lock: RetroLockHandle | undefined
    let result!: T
    let hasResult = false
    try {
      lock = await acquireRetroLock($)
      let currentRaw = await lock.readProtected(retroPath, () => readOr($, retroPath))
      let state: RetroState = {}
      if (currentRaw) {
        try {
          const parsed = JSON.parse(currentRaw) as unknown
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) state = parsed as RetroState
        } catch {
          state = {}
        }
      }
      let wrote = currentRaw !== undefined
      const assertHeld = async () => {
        await lock?.assertHeld()
      }
      const readProtected: RetroLockHandle['readProtected'] = (path, reader) => lock!.readProtected(path, reader)
      const fencedWrite: RetroLockHandle['fencedWrite'] = (path, text, baseline) => lock!.fencedWrite(path, text, baseline)
      const save = async (next: RetroState) => {
        if (Object.keys(next).length === 0 && !wrote) return
        const text = JSON.stringify(next, null, 2) + '\n'
        await lock!.fencedWrite(retroPath, text, { hadBaseline: true, baselineText: currentRaw, absentText: '{}\n' })
        currentRaw = text
        wrote = true
      }
      result = await fn({ state, save, assertHeld, readProtected, fencedWrite })
      hasResult = true
    } catch (error) {
      await lock?.release()
      lock = undefined
      rejectOut(error)
    } finally {
      await lock?.release()
    }
    if (hasResult) resolveOut(result)
  })
  return out
}

/**
 * The terminals are shared by every Claude Code window, and each window keeps its own theme until it restarts.
 * A pick that turns the terminals from dark to light (or back) asks first; a try-on never flips them.
 */
async function applyOutsideAsked(
  $: EngineInterface,
  root: string,
  theme: Theme,
  quiet: boolean,
  made: Set<string> | undefined,
  winFontAtApply?: boolean,
): Promise<{ notes: string[]; didRun: boolean; appliedFont: boolean }> {
  const shown = await read($, outside)
  const was = ordered().find(t => t.slug === shown)
  const flips = was ? was.dark !== theme.dark : !theme.dark
  if (flips) {
    if (quiet) return { notes: ['terminals keep their colors during a try-on'], didRun: false, appliedFont: false }
    let answer = ''
    try {
      answer = await $.ui.ask(FLIP_QUESTION, { header: 'Terminals', options: [FLIP_YES, FLIP_NO] })
    } catch {
      // Dismissed, or no one to ask: the terminals stay as they are.
    }
    if (answer !== FLIP_YES) return { notes: ['terminals kept their colors'], didRun: false, appliedFont: false }
  }
  await update($, outside, () => theme.slug)
  const res = await applyOutside($, root, theme, made, !quiet, winFontAtApply)
  return { ...res, didRun: true }
}

const LINUX_FC_TTL_MS = 10_000
const linuxFcCache = new Map<string, { families: Set<string>; at: number }>()
let linuxFcSeq = 0

async function queryLinuxFontFamilies($: EngineInterface, cacheKey: string, fresh = false): Promise<Set<string>> {
  const cached = linuxFcCache.get(cacheKey)
  if (!fresh && cached && Date.now() - cached.at < LINUX_FC_TTL_MS) return cached.families
  const seq = ++linuxFcSeq
  const families = new Set<string>()
  try {
    const ran = await $.process.run(['fc-list', '--format=%{family}\n'], { timeoutMs: 600 })
    if (ran.exitCode === 0 && !ran.isStdoutTruncated && !ran.isStderrTruncated && ran.stdout) {
      for (const line of ran.stdout.split(/\r?\n/)) {
        for (const part of line.split(',')) {
          const trimmed = part.trim()
          if (trimmed) families.add(trimmed)
        }
      }
      if (seq === linuxFcSeq) {
        if (linuxFcCache.size >= 8) linuxFcCache.clear()
        linuxFcCache.set(cacheKey, { families, at: Date.now() })
      }
    }
  } catch {
    // fc-list is optional; fall back to direct file probes and stock DejaVu Sans Mono without caching failures.
  }
  return families
}

/** Detects the host platform and installed optional retro TrueType fonts for a `windows: true` theme. */
async function detectRetroFont(
  $: EngineInterface,
  theme: Theme,
  dirs: { root: string; local: string; appData: string; xdgData: string; appSupport: string },
  fresh = false,
): Promise<RetroFontSpec> {
  const safeExists = async (path: string) => {
    try {
      return await $.fs.exists(path)
    } catch {
      return false
    }
  }
  const platform: RetroPlatform = dirs.appData || dirs.local
    ? 'windows'
    : await safeExists(dirs.appSupport)
      ? 'macos'
      : 'linux'

  let fontDirs: string[]
  if (platform === 'windows') {
    const sysRoot = fsPath((await $.env.get('SystemRoot')) || (await $.env.get('SYSTEMROOT')) || (await $.env.get('WINDIR')) || '')
    const drive = /^[a-zA-Z]:/.exec(dirs.local || dirs.appData || dirs.root)?.[0] ?? 'C:'
    const winRoot = sysRoot || `${drive}/Windows`
    fontDirs = [`${winRoot}/Fonts`, ...(dirs.local ? [`${dirs.local}/Microsoft/Windows/Fonts`] : [])]
  } else if (platform === 'macos') {
    fontDirs = [`${dirs.root}/Library/Fonts`, '/Library/Fonts', '/System/Library/Fonts', '/System/Library/Fonts/Supplemental']
  } else {
    fontDirs = [
      `${dirs.xdgData}/fonts`,
      `${dirs.xdgData}/fonts/truetype`,
      `${dirs.xdgData}/fonts/TTF`,
      `${dirs.xdgData}/fonts/NerdFonts`,
      `${dirs.root}/.fonts`,
      `${dirs.root}/.fonts/truetype`,
      `${dirs.root}/.fonts/NerdFonts`,
      '/usr/local/share/fonts',
      '/usr/share/fonts/truetype',
      '/usr/share/fonts/TTF',
      '/usr/share/fonts/truetype/cascadia-code',
      '/usr/share/fonts/CascadiaCode',
      '/usr/share/fonts/truetype/msttcorefonts',
      '/usr/share/fonts/truetype/liberation',
      '/usr/share/fonts/truetype/liberation2',
      '/usr/share/fonts/liberation-mono-fonts',
    ]
  }

  const probes = retroFontProbesFor(theme.slug, platform)
  const installed = new Set<string>()
  await Promise.all(
    probes.map(async face => {
      const files = RETRO_FONT_FILES[face] ?? []
      for (const dir of fontDirs) {
        for (const file of files) {
          if (await safeExists(`${dir}/${file}`)) {
            installed.add(face)
            return
          }
        }
      }
    }),
  )

  if (platform === 'linux' && probes.length > 0 && !installed.has(probes[0]!)) {
    const fcFamilies = await queryLinuxFontFamilies($, `${dirs.root}|${dirs.xdgData}`, fresh)
    for (const face of probes) {
      if (fcFamilies.has(face)) installed.add(face)
    }
  }

  let hasSystemCascadia: boolean | undefined
  if (platform === 'windows' && theme.slug === 'campbell') {
    const winFonts = fontDirs[0]!
    if (await safeExists(`${winFonts}/consola.ttf`)) {
      hasSystemCascadia = installed.has('Cascadia Mono')
    }
  }
  return retroFontOf(theme, { platform, installed, hasSystemCascadia })
}

/**
 * What Claude Code's own theme setting does not reach: every terminal and editor, the accent file and the status
 * lines. No two apps share a file, so the apps are written together: a pick costs the time of the slowest one, not
 * the sum. The notes keep the order of the list. wait: false is a try-on, which does not wait for Orca's CLI.
 */
async function applyOutside(
  $: EngineInterface,
  root: string,
  theme: Theme,
  made: Set<string> | undefined,
  wait = true,
  winFontAtApply?: boolean,
): Promise<{ notes: string[]; appliedFont: boolean }> {
  const local = fsPath((await $.env.get('LOCALAPPDATA')) || '')
  const appData = fsPath((await $.env.get('APPDATA')) || '')
  const xdgConfig = fsPath((await $.env.get('XDG_CONFIG_HOME')) || `${root}/.config`)
  const xdgData = fsPath((await $.env.get('XDG_DATA_HOME')) || `${root}/.local/share`)
  const appSupport = `${root}/Library/Application Support`

  const windowsFont = winFontAtApply ?? ((await $.store.get('windowsFont')) === true)
  const wantRetroFont = theme.windows && windowsFont
    ? await detectRetroFont($, theme, { root, local, appData, xdgData, appSupport }, wait)
    : undefined
  const retroPath = `${root}/.claude/themmey/retro-state.json`
  let fontDegraded = false
  let restoreFailed = false

  type Notes = string[]
  const attempt = async (notes: Notes, label: string, sync: () => Promise<void>) => {
    try {
      await sync()
    } catch (error) {
      notes.push(`${label} skipped (${String(error).slice(0, 80)})`)
    }
  }
  const readConfig = async (path: string) => {
    if (!(await $.fs.exists(path))) return undefined
    return $.fs.read(path)
  }
  const writeConfig = async (
    path: string,
    section: BackupSection,
    name: string,
    old: string | undefined,
    next: string,
    beforeWrite?: () => Promise<void>,
  ) => {
    if (old !== undefined && next !== old) await backup($, root, section, name, old, made, path)
    await beforeWrite?.()
    await $.fs.write(path, next)
  }
  type RetroPlan = {
    group: RetroSlotGroup
    path: string
    label: string
    applying: boolean
    prev: RetroSlotMap[RetroSlotGroup] | undefined
    hadFont: boolean
    nextText: string
    fallbackText: string
    slotChanged: boolean
    nextSlot: RetroSlotMap[RetroSlotGroup] | undefined
    writeApp: (text: string, degraded?: boolean) => Promise<void>
    onSuccess?: () => void
    onError?: (err: unknown) => void
  }

  const hasTrackedFont = <K extends RetroSlotGroup>(group: K, slot: RetroSlotMap[K] | undefined): boolean => {
    if (!slot) return false
    if (group === 'wt') {
      const wtSlot = slot as WtRetroState
      return Object.values(wtSlot.profiles ?? {}).some(p =>
        Boolean(p.fontFace || p.fontSize || p.fontWeight || p.cellHeight || p.cellWidth || p.intenseTextStyle || p.antialiasingMode),
      )
    }
    if (group === 'orca') {
      const orcaSlot = slot as OrcaRetroState
      return Boolean(
        orcaSlot.terminalFontFamily ||
          orcaSlot.terminalFontSize ||
          orcaSlot.terminalFontWeight ||
          orcaSlot.terminalFontWeightBold ||
          orcaSlot.terminalLineHeight ||
          orcaSlot.terminalLigatures ||
          orcaSlot.codeFontSmoothing,
      )
    }
    if (group === 'orcaRender') {
      const renderSlot = slot as OrcaRenderRetroState
      return Boolean(renderSlot.antialiasingMode || renderSlot.renderFont)
    }
    return true
  }

  let resolveOrcaGate!: (offlineSynced: boolean) => void
  const orcaGate = new Promise<boolean>(resolve => {
    resolveOrcaGate = resolve
  })

  // Run all retro-capable app syncs (WT, VS Code IDEs, Warp, Herdr, Orca) under a single journal lock so reads, pre-save, writes, and rollbacks stay serialized against overlapping apply/follow calls.
  const retroApps = async (notes: Notes) => {
    let orcaOfflineDone = false
    try {
      await withRetroState($, retroPath, async ({ state, save, assertHeld, readProtected, fencedWrite }) => {
        const readAppConfig = (path: string) => readProtected(path, () => readConfig(path))
        const writeAppConfig = async (
          path: string,
          section: BackupSection,
          name: string,
          old: string | undefined,
          next: string,
          absentText?: string,
        ) => {
          if (old !== undefined && next !== old) await backup($, root, section, name, old, made, path)
          await fencedWrite(path, next, { hadBaseline: true, baselineText: old, absentText })
        }
        const plans: RetroPlan[] = []
        const safeExists = async (path: string) => {
          try {
            return await $.fs.exists(path)
          } catch {
            return false
          }
        }
        let wtFound = false
        let wtWritten = false
        let wtProfileId: string | undefined
        let wtPointSize: number | undefined

      const addPlan = <K extends RetroSlotGroup>(
        group: K,
        path: string,
        label: string,
        applying: boolean,
        oldText: string | undefined,
        compute: (text: string | undefined, prev: RetroSlotMap[K] | undefined, useRetro: boolean) => { text: string; slot?: RetroSlotMap[K] },
        writeApp: (text: string, degraded?: boolean) => Promise<void>,
        onSuccess?: () => void,
        onError?: (err: unknown) => void,
      ) => {
        const prev = state[group]?.[path] as RetroSlotMap[K] | undefined
        const next = compute(oldText, prev, applying)
        const nextSlot = nonEmptySlot(next.slot)
        plans.push({
          group,
          path,
          label,
          applying,
          prev,
          hadFont: hasTrackedFont(group, prev),
          nextText: next.text,
          fallbackText: compute(oldText, undefined, false).text,
          slotChanged: JSON.stringify(nextSlot) !== JSON.stringify(prev),
          nextSlot,
          writeApp,
          onSuccess,
          onError,
        })
      }

      const planWt = async () => {
        wtProfileId = await $.env.get('WT_PROFILE_ID')
        const wtPointSizes: Array<{ size: number | undefined; exact: boolean } | undefined> = []
        await allDone((local ? WT_SETTINGS : []).map(async (candidate, idx) => {
          const wtPath = `${local}/${candidate}`
          const wtText = await readProtected(wtPath, () => readOr($, wtPath))
          if (wtText === undefined) return
          wtFound = true
          wtPointSizes[idx] = {
            size: extractWtActiveFontSize(wtText, wtProfileId, state.wt?.[wtPath]),
            exact: wtMatchesProfileId(wtText, wtProfileId),
          }
          try {
            addPlan(
              'wt',
              wtPath,
              'Windows Terminal',
              Boolean(theme.windows),
              wtText,
              (text, prev, useRetro) => {
                const updated = updateWtSettingsWithState(
                  text!,
                  toWtScheme(theme),
                  wtProfileId,
                  useRetro ? { theme, windowsFont, font: wantRetroFont, state: prev } : prev ? { state: prev } : undefined,
                )
                return { text: updated.text, slot: updated.state }
              },
              async text => {
                await backup($, root, 'wtSettings', 'wt-settings.json', wtText, made, wtPath)
                await fencedWrite(wtPath, text, { hadBaseline: true, baselineText: wtText })
              },
              () => { wtWritten = true },
              err => notes.push(`Windows Terminal skipped (${String(err).slice(0, 80)})`),
            )
          } catch (error) {
            notes.push(`Windows Terminal skipped (${String(error).slice(0, 80)})`)
          }
        }))
        const exactWt = wtPointSizes.find(x => x?.exact)
        wtPointSize = exactWt ? (exactWt.size ?? 12) : wtPointSizes.find(x => x?.size !== undefined)?.size
      }

      const ideRoots = [appData || xdgConfig]
      const planIdes = async () => {
        await attempt(notes, 'VS Code-family macOS discovery', async () => {
          if (await $.fs.exists(appSupport)) ideRoots.push(appSupport)
        })
        await allDone(VSCODE_IDES.map(async ide => {
          for (const base of new Set(ideRoots)) {
            await attempt(notes, ide.label, async () => {
              const dir = `${base}/${ide.dir}/User`
              const path = `${dir}/settings.json`
              const oldText = await readAppConfig(path)
              if (oldText === undefined && !(await $.fs.exists(dir))) return
              addPlan(
                'vscode',
                path,
                ide.label,
                Boolean(wantRetroFont),
                oldText,
                (text, prev, useRetro) => updateVscodeSettingsWithState(
                  text,
                  theme,
                  useRetro ? { wantFont: wantRetroFont?.face, slot: prev } : prev ? { slot: prev } : undefined,
                ),
                async text => {
                  if (text !== oldText) await writeAppConfig(path, 'vscodeSettings', `${ide.slug}-settings.json`, oldText, text, '{}\n')
                },
                () => notes.push(`${ide.label} theme`),
              )
            })
          }
        }))
      }

      const planWarp = async () => {
        const planOne = async (dir: string, tomlPath: string, absolute: boolean) => {
          const oldText = await readAppConfig(tomlPath)
          const file = nextWarpFile(oldText)
          const warpThemePath = `${dir}/${file}`
          const oldWarpTheme = await readAppConfig(warpThemePath)
          addPlan(
            'warp',
            tomlPath,
            'Warp',
            Boolean(wantRetroFont),
            oldText,
            (text, prev, useRetro) => {
              const path = `${dir}/${file}`
              const baseNext = updateWarpSettings(text, absolute ? path : file, warpThemeName(theme))
              const res = useRetro
                ? updateWarpFont(baseNext, wantRetroFont?.face, prev)
                : prev
                  ? updateWarpFont(baseNext, undefined, prev)
                  : { text: baseNext, state: {} }
              return { text: res.text, slot: res.state }
            },
            async text => {
              await fencedWrite(warpThemePath, toWarpTheme(theme), {
                hadBaseline: true,
                baselineText: oldWarpTheme,
                absentText: '',
              })
              await writeAppConfig(tomlPath, 'warpTheme', 'settings.toml', oldText, text, '')
            },
            () => notes.push('Warp theme'),
          )
        }
        if (appData) {
          await attempt(notes, 'Warp', async () => {
            const dir = `${appData}/warp/Warp`
            if (local && await $.fs.exists(dir)) await planOne(`${dir}/data/themes`, `${local}/warp/Warp/config/settings.toml`, false)
          })
          return
        }
        await attempt(notes, 'Warp', async () => {
          const dir = `${root}/.warp`
          if (await $.fs.exists(dir)) await planOne(`${dir}/themes`, `${dir}/settings.toml`, true)
        })
        await attempt(notes, 'Warp', async () => {
          const config = `${xdgConfig}/warp-terminal`
          const data = `${xdgData}/warp-terminal`
          if (await $.fs.exists(config) || await $.fs.exists(data)) {
            await planOne(`${data}/themes`, `${config}/settings.toml`, true)
          }
        })
      }

      const planHerdr = async () => {
        let shimInstalled = Boolean(local && (await safeExists(`${local}/Programs/herdr-app/dwrite.dll`)))
        if (!shimInstalled && (local || appData)) {
          const pathEnv = (await $.env.get('PATH')) ?? (await $.env.get('Path')) ?? ''
          for (const rawDir of pathEnv.split(';')) {
            const binDir = fsPath(rawDir.trim().replace(/^"|"$/g, ''))
            if (!binDir) continue
            if ((await safeExists(`${binDir}/herdr-app.exe`)) && (await safeExists(`${binDir}/dwrite.dll`))) {
              shimInstalled = true
              break
            }
          }
        }
        const herdrAppHome = fsPath((await $.env.get('HERDR_APP_HOME')) || '')
        const userProfile = fsPath((await $.env.get('USERPROFILE')) || '')
        const homeEnv = fsPath((await $.env.get('HOME')) || '')
        const herdrDirs = new Set([
          ...(herdrAppHome ? [herdrAppHome] : []),
          `${xdgConfig}/herdr-app`,
          `${root}/.config/herdr-app`,
          ...(userProfile ? [`${userProfile}/.config/herdr-app`] : []),
          ...(homeEnv ? [`${homeEnv}/.config/herdr-app`] : []),
        ])
        for (const dir of herdrDirs) {
          await attempt(notes, 'Herdr', async () => {
            if (!(await $.fs.exists(dir))) return
            const path = `${dir}/settings.json`
            const oldText = await readAppConfig(path)
            const renderPath = `${dir}/render.json`
            const oldRender = await readAppConfig(renderPath)
            const herdrThemePath = `${dir}/themes/${HERDR_THEME}.json`
            const oldHerdrTheme = await readAppConfig(herdrThemePath)
            const prevState = state.herdr?.[path]
            const manageRender = shimInstalled || oldRender !== undefined || Boolean(prevState?.antialiasingMode || prevState?.renderFont)
            let nextRenderText: string | undefined
            let computedRenderState: Pick<HerdrRetroState, 'antialiasingMode' | 'renderFont'> = {}
            addPlan(
              'herdr',
              path,
              'Herdr',
              Boolean(wantRetroFont),
              oldText,
              (text, prev, useRetro) => {
                const baseNext = updateHerdrSettings(text, theme)
                const res = useRetro
                  ? updateHerdrFonts(baseNext, wantRetroFont, prev, { wtPointSize, themeSlug: theme.slug })
                  : prev
                    ? updateHerdrFonts(baseNext, undefined, prev, { wtPointSize, themeSlug: theme.slug })
                    : { text: baseNext, state: {} }
                const nextState: HerdrRetroState = { ...res.state }
                if (manageRender) {
                  const renderWant = useRetro && wantRetroFont
                    ? { antialiasingMode: wantRetroFont.antialiasingMode, font: wantRetroFont.face }
                    : undefined
                  const renderRes = useRetro || prev?.antialiasingMode || prev?.renderFont
                    ? updateHerdrRender(oldRender, renderWant, prev, Boolean(res.state.font?.userOwned))
                    : { text: oldRender }
                  if (renderRes.antialiasingMode) nextState.antialiasingMode = renderRes.antialiasingMode
                  if (renderRes.renderFont) nextState.renderFont = renderRes.renderFont
                  if (prev === prevState && useRetro === Boolean(wantRetroFont)) {
                    nextRenderText = renderRes.text
                    computedRenderState = {
                      ...(renderRes.antialiasingMode ? { antialiasingMode: renderRes.antialiasingMode } : {}),
                      ...(renderRes.renderFont ? { renderFont: renderRes.renderFont } : {}),
                    }
                  }
                }
                return { text: res.text, slot: nextState }
              },
              async (text, degraded) => {
                await fencedWrite(herdrThemePath, toHerdrTheme(theme), {
                  hadBaseline: true,
                  baselineText: oldHerdrTheme,
                  absentText: '{}\n',
                })
                let wroteRender = false
                if (!degraded && manageRender && nextRenderText !== undefined && nextRenderText !== oldRender) {
                  await fencedWrite(renderPath, nextRenderText, {
                    hadBaseline: true,
                    baselineText: oldRender,
                    absentText: '{\n  "antialiasingMode": "cleartype"\n}\n',
                  })
                  wroteRender = true
                }
                try {
                  await writeAppConfig(path, 'herdrSettings', 'settings.json', oldText, text, '{}\n')
                } catch (error) {
                  if (wroteRender) {
                    try {
                      await fencedWrite(renderPath, oldRender ?? '{\n  "antialiasingMode": "cleartype"\n}\n', {
                        hadBaseline: true,
                        baselineText: nextRenderText,
                        absentText: '{\n  "antialiasingMode": "cleartype"\n}\n',
                      })
                    } catch {
                      const kept: HerdrRetroState = { ...(prevState ?? {}) }
                      if (computedRenderState.antialiasingMode !== undefined) kept.antialiasingMode = computedRenderState.antialiasingMode
                      else delete kept.antialiasingMode
                      if (computedRenderState.renderFont !== undefined) kept.renderFont = computedRenderState.renderFont
                      else delete kept.renderFont
                      const rollbackSlot = nonEmptySlot(kept)
                      throw Object.assign(error instanceof Error ? error : new Error(String(error)), { rollbackSlot })
                    }
                  }
                  throw error
                }
              },
              () => notes.push('Herdr theme'),
            )
          })
        }
      }

      const planOrca = async () => {
        if (!wait) return
        const [cli, explicitUserDataPath, explicitUserData] = await Promise.all([
          orcaCli($),
          $.env.get('ORCA_USER_DATA_PATH'),
          $.env.get('ORCA_USER_DATA'),
        ])
        const resolvedOverrideData = explicitUserDataPath || explicitUserData
        const hasAppSupport = !resolvedOverrideData && !appData && appSupport ? await safeExists(appSupport) : false
        const orcaDataDir =
          fsPath(resolvedOverrideData || '') ||
          (appData ? `${appData}/orca` : hasAppSupport ? `${appSupport}/orca` : `${xdgConfig}/orca`)
        const probeOrcaRunningStatus = async (statusCli: string | undefined): Promise<'running' | 'stopped' | 'unknown'> => {
          if (!statusCli) return 'unknown'
          try {
            const statusRun = await $.process.run([statusCli, 'status', '--json'], { timeoutMs: ORCA_WAIT_MS })
            if (statusRun.exitCode !== 0 || !statusRun.stdout) return 'unknown'
            const statusObj = JSON.parse(statusRun.stdout) as {
              ok?: boolean
              result?: { app?: { running?: unknown } }
              app?: { running?: unknown }
            }
            if (statusObj?.ok === false) return 'unknown'
            const flag = statusObj?.result?.app?.running ?? statusObj?.app?.running
            return typeof flag === 'boolean' ? (flag ? 'running' : 'stopped') : 'unknown'
          } catch {
            return 'unknown'
          }
        }
        const [orcaAppDir, hasIndex, hasIndexBak, hasDefaultDb] = await Promise.all([
          resolveOrcaAppDir($, cli, { local, appData }),
          safeExists(`${orcaDataDir}/orca-profile-index.json`),
          safeExists(`${orcaDataDir}/orca-profile-index.json.bak`),
          safeExists(`${orcaDataDir}/profiles/local-default/profile-state.db`),
        ])
        const shimInstalled = Boolean(orcaAppDir && (await safeExists(`${orcaAppDir}/dwrite.dll`)))
        const hasOrcaDb = hasIndex || hasIndexBak || hasDefaultDb

        let orcaFontUserOwned = false
        let orcaRunning = false
        let orcaWriteBlocked = false
        let orcaOfflineReady = false
        let prevOrcaSnapshot: OrcaRetroState | undefined
        const orcaStatusCli =
          orcaAppDir && (await safeExists(`${orcaAppDir}/resources/bin/orca.exe`))
            ? `${orcaAppDir}/resources/bin/orca.exe`
            : orcaAppDir && (await safeExists(`${orcaAppDir}/resources/bin/orca`))
              ? `${orcaAppDir}/resources/bin/orca`
              : cli
        if (hasOrcaDb) {
          await attempt(notes, 'Orca', async () => {
            const syncScript = await ensureOrcaSyncScript($, root)
            if (!syncScript) return
            const readRun = await $.process.run(['node', syncScript, '--read', '--user-data', orcaDataDir], { timeoutMs: 3000 })
            if (readRun.exitCode !== 0 || !readRun.stdout) return
            let readRes:
              | {
                  ok?: boolean
                  busy?: boolean
                  profileId?: string
                  dbPath?: string
                  revision?: number
                  docRevision?: number
                  settingsJson?: string
                  appearanceJson?: string
                }
              | undefined
            try {
              readRes = JSON.parse(readRun.stdout) as typeof readRes
            } catch {
              return
            }
            if (!readRes?.ok || !readRes.dbPath || typeof readRes.settingsJson !== 'string') return
            const statusProbe = orcaStatusCli ? await probeOrcaRunningStatus(orcaStatusCli) : 'stopped'
            orcaRunning = Boolean(readRes.busy) || statusProbe === 'running'
            const dbKey = fsPath(readRes.dbPath)
            const prevOrca = state.orca?.[dbKey]
            prevOrcaSnapshot = prevOrca
            orcaFontUserOwned = Boolean(prevOrca?.terminalFontFamily?.userOwned)

            if (orcaRunning) {
              orcaWriteBlocked = true
              if (wantRetroFont || hasTrackedFont('orca', prevOrca)) {
                notes.push('Orca font/spacing queued for when Orca is closed')
              }
              return
            }
            if (statusProbe === 'unknown') {
              orcaWriteBlocked = true
              notes.push('Orca skipped (status unavailable)')
              return
            }
            orcaOfflineReady = true

            const fontArgs = {
              platform: (appData ? 'windows' : hasAppSupport ? 'macos' : 'linux') as RetroPlatform,
              installed: wantRetroFont ? new Set([wantRetroFont.face]) : undefined,
            }
            const nextAppearance = toOrcaAppearanceSnapshot(theme, readRes.appearanceJson)
            addPlan(
              'orca',
              dbKey,
              'Orca',
              Boolean(theme.windows),
              readRes.settingsJson,
              (text, prev, useRetro) => {
                const res = updateOrcaSettings(text, {
                  theme,
                  applyRetro: useRetro,
                  windowsFont: useRetro && Boolean(wantRetroFont),
                  state: prev,
                  ...(useRetro && wantRetroFont ? { font: wantRetroFont } : {}),
                  fontOptions: fontArgs,
                  wtPointSize,
                  shimInstalled,
                  applyPalette: true,
                })
                if (prev === prevOrca && useRetro === Boolean(theme.windows)) {
                  orcaFontUserOwned = Boolean(res.state.terminalFontFamily?.userOwned)
                }
                return { text: res.text, slot: res.state }
              },
              async (text) => {
                await orcaDir($)
                if (text === readRes!.settingsJson && nextAppearance === readRes!.appearanceJson) return
                const payloadPath = `${root}/.claude/themmey/.orca-write.json`
                await $.fs.write(
                  payloadPath,
                  JSON.stringify({
                    userDataDir: orcaDataDir,
                    expectedProfileId: readRes!.profileId,
                    expectedRevision: readRes!.revision,
                    expectedDocRevision: readRes!.docRevision,
                    settingsJson: text,
                    appearanceJson: nextAppearance,
                  }),
                )
                const writeRun = await $.process.run(
                  ['node', syncScript, '--write', '--user-data', orcaDataDir, '--payload-file', payloadPath],
                  { timeoutMs: 3000 },
                )
                let writeRes: { ok?: boolean; reason?: string } | undefined
                try {
                  if (writeRun.stdout) writeRes = JSON.parse(writeRun.stdout) as { ok?: boolean; reason?: string }
                } catch {}
                if (writeRun.exitCode === 0 && writeRes?.reason === 'busy') {
                  orcaWriteBlocked = true
                  throw Object.assign(new Error('busy'), { rollbackSlot: prevOrca, quietOrcaBusy: true })
                }
                if (writeRun.exitCode !== 0 || !writeRes?.ok) {
                  orcaWriteBlocked = true
                  throw new Error(writeRes?.reason || `exit ${writeRun.exitCode}`)
                }
              },
              () => {
                orcaOfflineDone = true
                notes.push(ORCA_DONE)
              },
              err => {
                orcaWriteBlocked = true
                if (err && typeof err === 'object' && 'quietOrcaBusy' in err) {
                  if (wantRetroFont || hasTrackedFont('orca', prevOrcaSnapshot)) {
                    notes.push('Orca font/spacing queued for when Orca is closed')
                  }
                } else {
                  const reason = err instanceof Error ? err.message : String(err)
                  notes.push(`Orca skipped (${reason.slice(0, 80)})`)
                }
              },
            )
          })
        }

        if (!orcaOfflineReady) orcaWriteBlocked = true

        if (orcaAppDir) {
          const renderPath = `${orcaAppDir}/render.json`
          const oldRender = await readAppConfig(renderPath)
          const prevRender = state.orcaRender?.[renderPath]
          const manageOrcaRender = shimInstalled || oldRender !== undefined || Boolean(prevRender?.antialiasingMode || prevRender?.renderFont)
          if (manageOrcaRender && !hasOrcaDb && !orcaRunning && !orcaWriteBlocked) {
            const statusProbe = await probeOrcaRunningStatus(orcaStatusCli)
            if (statusProbe === 'running') {
              orcaRunning = true
              orcaWriteBlocked = true
            } else if (statusProbe !== 'stopped') {
              orcaWriteBlocked = true
            }
          }
          if (manageOrcaRender && !orcaRunning && !orcaWriteBlocked) {
            await attempt(notes, 'Orca render', async () => {
              addPlan(
                'orcaRender',
                renderPath,
                'Orca render',
                Boolean(wantRetroFont),
                oldRender,
                (text, prev, useRetro) => {
                  const renderWant =
                    useRetro && wantRetroFont
                      ? { antialiasingMode: wantRetroFont.antialiasingMode, font: wantRetroFont.face }
                      : undefined
                  const res =
                    useRetro || prev?.antialiasingMode || prev?.renderFont
                      ? updateHerdrRender(text, renderWant, prev, orcaFontUserOwned)
                      : { text }
                  const slot: OrcaRenderRetroState = {
                    ...(res.antialiasingMode ? { antialiasingMode: res.antialiasingMode } : {}),
                    ...(res.renderFont ? { renderFont: res.renderFont } : {}),
                  }
                  return { text: res.text ?? text ?? '', slot }
                },
                async (text) => {
                  if (orcaWriteBlocked) {
                    throw Object.assign(new Error('orca blocked'), { rollbackSlot: prevRender, quietOrcaBusy: true })
                  }
                  if (text && text !== oldRender) {
                    if ((await probeOrcaRunningStatus(orcaStatusCli)) !== 'stopped') {
                      orcaWriteBlocked = true
                      throw Object.assign(new Error('busy'), { rollbackSlot: prevRender, quietOrcaBusy: true })
                    }
                    await fencedWrite(renderPath, text, { hadBaseline: true, baselineText: oldRender, absentText: '{\n  "antialiasingMode": "cleartype"\n}\n' })
                  }
                },
                undefined,
                err => {
                  if (!(err && typeof err === 'object' && 'quietOrcaBusy' in err)) {
                    const reason = err instanceof Error ? err.message : String(err)
                    notes.push(`Orca render skipped (${reason.slice(0, 80)})`)
                  }
                },
              )
            })
          }
        }
      }


      await planWt()
      await allDone([planIdes(), planWarp(), planHerdr(), planOrca()])

      let preState: RetroState = state
      let anyPreChanged = false
      const stagedByPlan = plans.map(plan => mergeRestoring(plan.prev, plan.nextSlot))
      for (let i = 0; i < plans.length; i++) {
        const plan = plans[i]!
        const staged = stagedByPlan[i]
        if (JSON.stringify(staged) !== JSON.stringify(plan.prev)) {
          preState = setRetroSlot(preState, plan.group, plan.path, staged as never)
          anyPreChanged = true
        }
      }
      let saveDegraded = false
      if (anyPreChanged) {
        try {
          await save(preState)
        } catch (error) {
          saveDegraded = true
          notes.push(`retro state skipped (${String(error).slice(0, 60)})`)
        }
      }

      let postState = saveDegraded ? state : preState
      let anyPostChanged = false
      for (let i = 0; i < plans.length; i++) {
        const plan = plans[i]!
        const staged = stagedByPlan[i]
        const degraded = saveDegraded && plan.slotChanged
        if (degraded) {
          if (wantRetroFont && !plan.hadFont) fontDegraded = true
          if (plan.hadFont && !wantRetroFont) restoreFailed = true
        }
        await assertHeld()
        try {
          await plan.writeApp(degraded ? plan.fallbackText : plan.nextText, degraded)
          plan.onSuccess?.()
          if (!saveDegraded && JSON.stringify(staged) !== JSON.stringify(plan.nextSlot)) {
            postState = setRetroSlot(postState, plan.group, plan.path, plan.nextSlot as never)
            anyPostChanged = true
          }
        } catch (error) {
          if (wantRetroFont && !plan.hadFont) fontDegraded = true
          if (plan.hadFont && !wantRetroFont) restoreFailed = true
          const fallbackSlot =
            error && typeof error === 'object' && 'rollbackSlot' in error
              ? (error as { rollbackSlot?: RetroSlotMap[RetroSlotGroup] }).rollbackSlot
              : plan.prev
          if (!saveDegraded && JSON.stringify(staged) !== JSON.stringify(fallbackSlot)) {
            postState = setRetroSlot(postState, plan.group, plan.path, fallbackSlot as never)
            anyPostChanged = true
          }
          if (plan.onError) plan.onError(error)
          else notes.push(`${plan.label} skipped (${String(error).slice(0, 80)})`)
        }
      }

      if (anyPostChanged) {
        try {
          await save(postState)
        } catch {}
      }
      if (wtWritten) notes.push('Windows Terminal scheme')
      else if (!wtFound) notes.push('Windows Terminal not found, skipped')
      })
    } catch (error) {
      if (wantRetroFont) fontDegraded = true
      notes.push(`retro settings skipped (${String(error).slice(0, 80)})`)
    } finally {
      resolveOrcaGate(orcaOfflineDone)
    }
  }
  const reload = async (signal: string, name: string) => {
    try {
      await $.process.run(['pkill', signal, '-x', name], { timeoutMs: 1000 })
    } catch {
      // A stopped terminal has no process to reload.
    }
  }

  // Ghostty, Kitty and iTerm2: macOS and Linux only.
  const ghostty = async (notes: Notes) => {
    if (appData) return
    let found = false
    for (const dir of new Set([`${xdgConfig}/ghostty`, `${appSupport}/com.mitchellh.ghostty`])) {
      await attempt(notes, 'Ghostty', async () => {
        const path = `${dir}/config`
        const old = await readConfig(path)
        if (old === undefined && !(await $.fs.exists(dir))) return
        await $.fs.write(`${dir}/themes/${GHOSTTY_THEME}`, toGhosttyTheme(theme))
        const next = updateGhosttyConfig(old)
        if (next !== old) await writeConfig(path, 'ghosttyConfig', 'config', old, next)
        found = true
      })
    }
    if (found) {
      await reload('-USR2', 'ghostty')
      notes.push('Ghostty theme')
    }
  }
  const kitty = async (notes: Notes) => {
    if (appData) return
    await attempt(notes, 'Kitty', async () => {
      const dir = fsPath((await $.env.get('KITTY_CONFIG_DIRECTORY')) || `${xdgConfig}/kitty`)
      const path = `${dir}/kitty.conf`
      const old = await readConfig(path)
      if (old === undefined && !(await $.fs.exists(dir))) return
      await $.fs.write(`${dir}/${KITTY_THEME_FILE}`, toKittyTheme(theme))
      const next = updateKittyConfig(old)
      if (next !== old) await writeConfig(path, 'kittyConfig', 'kitty.conf', old, next)
      await reload('-USR1', 'kitty')
      notes.push('Kitty theme')
    })
  }
  const iterm = async (notes: Notes) => {
    if (appData) return
    await attempt(notes, 'iTerm2', async () => {
      const dir = `${appSupport}/iTerm2`
      if (!(await $.fs.exists(dir))) return
      const path = `${dir}/DynamicProfiles/themmey.json`
      await writeConfig(path, 'itermProfile', 'themmey.json', await readConfig(path), toItermDynamicProfile(theme))
      notes.push('iTerm2 dynamic profile')
    })
  }

  const alacritty = async (notes: Notes) => {
    await attempt(notes, 'Alacritty', async () => {
      const dir = `${appData || xdgConfig}/alacritty`
      const path = `${dir}/alacritty.toml`
      const old = await readConfig(path)
      if (old === undefined && (!(await $.fs.exists(dir)) || await $.fs.exists(`${dir}/alacritty.yml`))) return
      const importPath = `${dir}/${ALACRITTY_THEME_FILE}`
      const next = updateAlacrittyConfig(old, importPath)
      await $.fs.write(importPath, toAlacrittyTheme(theme))
      // Rewrite the config to trigger the watcher even when its import is already set.
      await writeConfig(path, 'alacrittyConfig', 'alacritty.toml', old, next)
      notes.push('Alacritty theme')
    })
  }

  // Herdr's running terminal server reads the new colors on config reload.
  const herdrTerminal = async (notes: Notes) => {
    try {
      const dir = `${appData || xdgConfig}/herdr`
      if (await $.fs.exists(dir)) {
        const path = `${dir}/config.toml`
        const toml = await readOr($, path)
        if (toml !== undefined) await backup($, root, 'herdrTuiConfig', 'config.toml', toml, made)
        await $.fs.write(path, updateHerdrTuiConfig(toml, theme))
        // Herdr does not watch config.toml: ask the running server to read it again. No server, no harm.
        let reloaded = false
        try {
          const exe = local ? `${local}/Programs/herdr/herdr.exe` : undefined
          const cli = exe && (await $.fs.exists(exe)) ? exe : 'herdr'
          reloaded = (await $.process.run([cli, 'server', 'reload-config'], { timeoutMs: HERDR_WAIT_MS })).exitCode === 0
        } catch {
          reloaded = false
        }
        notes.push(reloaded ? 'Herdr terminal theme' : 'Herdr terminal theme (shows at its next start)')
      }
    } catch (error) {
      notes.push(`Herdr terminal skipped (${String(error).slice(0, 80)})`)
    }
  }

  // 3c. Orca: offline SQLite sync when closed; otherwise live worker palette RPC.
  const orca = async (notes: Notes) => {
    if (await orcaGate) return
    const sent = queueOrca($, theme)
    if (wait) notes.push(...(await sent))
  }

  // 4. The accent other mods draw with. Written only when ~/.claude/mods already exists, so a
  // person without local mods gets no extra folder.
  const accent = async (notes: Notes) => {
    try {
      if (await $.fs.exists(`${root}/.claude/mods`)) {
        await $.fs.write(`${root}/.claude/mods/theme-accent.json`, JSON.stringify(toAccent(theme), null, 2) + '\n')
        notes.push('accent file')
      }
    } catch (error) {
      notes.push(`accent file skipped (${String(error).slice(0, 80)})`)
    }
  }

  // 5. The status line: a new `--theme` argument makes every open session run it again with the new accent.
  const statusLine = async (notes: Notes) => void notes.push(...(await redrawStatusLine($, root, theme, made)))

  // 6. The Antigravity CLI (agy) status line: its colors, and its settings.json entry when agy is installed.
  const agy = async (notes: Notes) => void notes.push(...(await syncAgy($, root, theme, made)))

  const apps = [retroApps, ghostty, kitty, iterm, alacritty, herdrTerminal, orca, accent, statusLine, agy]
  const written = await allDone(apps.map(async app => {
    const notes: Notes = []
    await app(notes)
    return notes
  }))
  return { notes: written.flat(), appliedFont: Boolean(restoreFailed || (wantRetroFont && !fontDegraded)) }
}

/** Waits for every one, then fails with the first failure: no write is still on its way when the pick ends. */
async function allDone<T>(work: Promise<T>[]): Promise<T[]> {
  const done = await Promise.allSettled(work)
  const values: T[] = []
  for (const one of done) {
    if (one.status === 'rejected') throw one.reason
    values.push(one.value)
  }
  return values
}

/** Orca's CLI: an explicit override, a PATH entry, or the macOS app bundle. */
async function orcaCli($: EngineInterface): Promise<string | undefined> {
  const set = await $.env.get('ORCA_CLI')
  const path = (await $.env.get('PATH')) ?? (await $.env.get('Path'))
  const windows = Boolean(path?.includes(';') || (await $.env.get('USERPROFILE')) || (await $.env.get('APPDATA')))
  const candidates = orcaCandidates(path, windows)
  for (const exe of set ? [fsPath(set), ...candidates] : candidates) {
    // A folder that cannot be read (a network share that is away) is passed over.
    try {
      if (await $.fs.exists(exe)) return exe
    } catch {}
  }
  try {
    if (await $.fs.exists(`${await home($)}/Library/Application Support`)) {
      for (const exe of ['/Applications/Orca.app/Contents/Resources/bin/orca', '/Applications/Orca.app/Contents/MacOS/orca']) {
        if (await $.fs.exists(exe)) return exe
      }
    }
  } catch {}
  return undefined
}
const ORCA_WAIT_MS = 1000
const HERDR_WAIT_MS = 3000
// The worker's files. They are copied out of the plugin, because the plugin's own folder changes with each
// update and Orca approves a development plugin by its folder.
const ORCA_WORKER = ['orca-plugin.json', 'src/worker.mjs']

async function resolveOrcaAppDir(
  $: EngineInterface,
  cli: string | undefined,
  { local, appData }: { local: string; appData: string },
): Promise<string | undefined> {
  const [explicitRaw, pathA, pathB] = await Promise.all([
    $.env.get('ORCA_APP_DIR'),
    $.env.get('PATH'),
    $.env.get('Path'),
  ])
  const explicit = fsPath(explicitRaw || '')
  if (!local && !appData && !explicit) return undefined

  const pathEnv = pathA ?? pathB
  const hasResources = async (dir: string) => {
    try {
      const [binExe, binPosix] = await Promise.all([
        $.fs.exists(`${dir}/resources/bin/orca.exe`),
        $.fs.exists(`${dir}/resources/bin/orca`),
      ])
      if (!binExe && !binPosix) return false
      const [asar, app] = await Promise.all([
        $.fs.exists(`${dir}/resources/app.asar`),
        $.fs.exists(`${dir}/resources/app`),
      ])
      return asar || app
    } catch {
      return false
    }
  }
  if (explicit) return (await hasResources(explicit)) ? explicit : undefined

  const candidateDirs: string[] = []
  const addAppFromExe = (exe: string | undefined) => {
    if (!exe) return
    const normExe = fsPath(exe)
    const binMatch = normExe.match(/^(.*)\/resources\/bin\/orca(?:\.exe)?$/i)
    if (binMatch?.[1]) {
      candidateDirs.push(binMatch[1])
      return
    }
    const exeMatch = normExe.match(/^(.*)\/orca(?:\.exe)?$/i)
    if (exeMatch?.[1]) candidateDirs.push(exeMatch[1])
  }

  addAppFromExe(cli)
  for (const exe of orcaCandidates(pathEnv, Boolean(pathEnv?.includes(';') || local || appData))) {
    addAppFromExe(exe)
  }
  if (local) candidateDirs.push(`${local}/Programs/Orca`, `${local}/Programs/orca`)
  candidateDirs.push('D:/Apps/Orca')

  const uniqueDirs = [...new Set(candidateDirs.filter(Boolean))]
  const checked = await Promise.all(uniqueDirs.map(async dir => ((await hasResources(dir)) ? dir : undefined)))
  return checked.find(Boolean)
}

async function ensureOrcaSyncScript($: EngineInterface, root: string): Promise<string | undefined> {
  const from = `${$.plugin.root.replace(/\\/g, '/')}/orca-settings/sync-orca.mjs`
  const to = `${root}/.claude/themmey/sync-orca.mjs`
  try {
    const source = await readOr($, from)
    if (source !== undefined) {
      if ((await readOr($, to)) !== source) await $.fs.write(to, source)
      return to
    }
    return (await $.fs.exists(to)) ? to : undefined
  } catch {
    return undefined
  }
}

/** The folder Orca loads the worker from: THEMMEY_ORCA_SYNC_DIR, else ~/.claude/themmey/orca-sync, kept equal to the bundled one. */
async function orcaDir($: EngineInterface): Promise<string | undefined> {
  const set = await $.env.get('THEMMEY_ORCA_SYNC_DIR')
  if (set) return (await $.fs.exists(set)) ? set.replace(/\\/g, '/') : undefined
  const root = await home($)
  if (!root) return undefined
  const from = `${$.plugin.root.replace(/\\/g, '/')}/orca-sync`
  const to = `${root}/.claude/themmey/orca-sync`
  for (const file of ORCA_WORKER) {
    const text = await readOr($, `${from}/${file}`)
    if (text === undefined) return undefined
    if ((await readOr($, `${to}/${file}`)) !== text) await $.fs.write(`${to}/${file}`, text)
  }
  return to
}

/**
 * Asks Orca to switch its terminal to the same-named theme: `orca plugin dev request <folder> apply`. It does
 * nothing when Orca or the worker folder is missing, never throws, and waits one second at most for an answer.
 */
async function syncOrca($: EngineInterface, theme: Theme): Promise<string[]> {
  try {
    const cli = await orcaCli($)
    if (!cli) return []
    const dir = await orcaDir($)
    if (!dir) return []
    const ran = await $.process.run([cli, 'plugin', 'dev', 'request', dir, 'apply', '--data', JSON.stringify(toOrcaRequest(theme)), '--timeout-ms', '900'], {
      timeoutMs: ORCA_WAIT_MS,
    })
    return [ran.exitCode === 0 ? ORCA_DONE : 'Orca not reached, skipped']
  } catch (error) {
    return [`Orca skipped (${String(error).slice(0, 80)})`]
  }
}

// Orca's CLI takes 0.3 to 1 second for each call. One call runs at a time, and a theme that a later one replaced
// while it waited is not sent: a try-on sends its theme here and goes on, a kept theme waits for the answer.
const ORCA_DONE = 'Orca terminal theme'
let orcaWanted: Theme | undefined // the last theme asked for
let orcaSent: Theme | undefined // the theme of the call that runs now or ran last
let orcaAnswer: string[] = [] // what the call that ran last answered
let orcaWaiting = 0 // calls that wait or run
let orcaCalls: Promise<string[]> = Promise.resolve([])

function queueOrca($: EngineInterface, theme: Theme): Promise<string[]> {
  const repeat = orcaWaiting > 0
  orcaWanted = theme
  orcaWaiting++
  orcaCalls = orcaCalls.then(async () => {
    try {
      // A later theme replaced this one while it waited: it is not sent, and no other call's answer is its own.
      if (orcaWanted !== theme) return []
      // Asked while the call that sent this same theme still ran, and Orca took it: that answer serves both.
      // An answer that failed does not: the theme is sent again.
      if (repeat && orcaSent === theme && orcaAnswer.includes(ORCA_DONE)) return orcaAnswer
      orcaSent = theme
      orcaAnswer = await syncOrca($, theme)
      return orcaAnswer
    } catch {
      // No failure stops the calls that come after this one.
      return ['Orca skipped']
    } finally {
      orcaWaiting--
    }
  })
  return orcaCalls
}

/**
 * Sets the `--theme` argument of the statusLine command in settings.json, when the command has one.
 * Reads the file again just before the write, so a change another session or Claude Code made meanwhile is kept.
 */
async function redrawStatusLine($: EngineInterface, root: string, theme: Theme, made: Set<string> | undefined): Promise<string[]> {
  const path = `${root}/.claude/settings.json`
  const slug = statusLineSlug(theme)
  try {
    const text = await readOr($, path)
    if (text === undefined || updateStatusLineTheme(text, slug) === undefined) return []
    await backup($, root, 'claudeSettings', 'settings.json', text, made)
    const fresh = await readOr($, path)
    const next = fresh === undefined ? undefined : updateStatusLineTheme(fresh, slug)
    if (fresh === undefined || next === undefined) return []
    if (fresh !== text) await backup($, root, 'claudeSettings', 'settings.json', fresh, made)
    await $.fs.write(path, next)
    return ['status line theme']
  } catch (error) {
    return [`status line skipped (${String(error).slice(0, 80)})`]
  }
}

/**
 * Themes the Antigravity CLI's status line (mode, model, context and the /rename title). Does nothing when agy
 * has no settings file. The script is copied out of the plugin, like the Orca worker, because the plugin's own
 * folder changes with each update. An agy statusLine that is not Themmey's is left alone.
 */
async function syncAgy($: EngineInterface, root: string, theme: Theme, made: Set<string> | undefined): Promise<string[]> {
  const settings = `${root}/.gemini/antigravity-cli/settings.json`
  try {
    const text = await readOr($, settings)
    if (text === undefined) return []
    const dir = `${root}/.claude/themmey`
    const script = await readOr($, `${$.plugin.root.replace(/\\/g, '/')}/agy-statusline/statusline.mjs`)
    if (script === undefined) return []
    if ((await readOr($, `${dir}/agy-statusline.mjs`)) !== script) await $.fs.write(`${dir}/agy-statusline.mjs`, script)
    // The colors file sits beside the script.
    const colors = JSON.stringify(toAgyColors(theme), null, 2) + '\n'
    if ((await readOr($, `${dir}/agy-colors.json`)) !== colors) await $.fs.write(`${dir}/agy-colors.json`, colors)
    const next = updateAgySettings(text, `node "${dir}/agy-statusline.mjs"`)
    if (next === undefined) return ['agy status line colors']
    await backup($, root, 'agySettings', 'settings.json', text, made)
    await $.fs.write(settings, next)
    return ['agy status line']
  } catch (error) {
    return [`agy status line skipped (${String(error).slice(0, 80)})`]
  }
}

/**
 * Claude Code's /theme picked a theme: if it is one of ours, bring the live theme file,
 * the terminals and the status lines along, so both commands leave the same result.
 */
async function follow($: EngineInterface, preference: unknown): Promise<string[]> {
  const theme = findTheme(slugOfPreference(preference))
  if (!theme) return []
  const root = await home($)
  if (!root) return []
  const livePath = `${root}/.claude/themes/${LIVE_SLUG}.json`
  const oldLive = await readOr($, livePath)
  const nextLive = JSON.stringify(toLiveTheme(theme), null, 2) + '\n'
  const mods = await $.fs.exists(`${root}/.claude/mods`)
  const agy = (await $.fs.exists(`${root}/.gemini/antigravity-cli/settings.json`)) &&
    (await $.fs.exists(`${$.plugin.root.replace(/\\/g, '/')}/agy-statusline/statusline.mjs`))
  const accentOk = !mods || (await readOr($, `${root}/.claude/mods/theme-accent.json`)) === JSON.stringify(toAccent(theme), null, 2) + '\n'
  const agyOk = !agy || (await readOr($, `${root}/.claude/themmey/agy-colors.json`)) === JSON.stringify(toAgyColors(theme), null, 2) + '\n'
  const liveOk = oldLive !== undefined ? oldLive === nextLive : mods ? accentOk : (await read($, followed)) === theme.slug
  if (liveOk && accentOk && agyOk) return []
  const notes: string[] = []
  if (oldLive !== nextLive) {
    if (oldLive !== undefined) await backup($, root, 'theme', `${LIVE_SLUG}.json`, oldLive, undefined)
    await $.fs.write(livePath, nextLive)
    notes.push(`theme file ${livePath}`)
  }
  const winFontAtApply = (await $.store.get('windowsFont')) === true
  const outsideRes = await applyOutside($, root, theme, undefined, true, winFontAtApply)
  notes.push(...outsideRes.notes)
  await update($, outside, () => theme.slug)
  await update($, followed, () => theme.slug)
  await update($, current, () => theme.slug)
  await update($, appliedFont, () => outsideRes.appliedFont)
  return notes
}

export const openPicker = async ($: EngineInterface) => {
  const shown = (await read($, current)) || (await currentSlug($))
  await update($, current, was => was || shown)
  // A keep or an undo that still writes: its theme is the one this picker opens on.
  const now = settling?.slug ?? shown
  const start = findTheme(now) ?? DEFAULT_THEME
  tryOn++
  const openedFont = (await $.store.get('windowsFont')) === true
  pick = { opened: now, openedFont, toggledFont: false, backups: new Set() }
  await Promise.all([
    $.state.set(HIGHLIGHT, start.slug), $.state.set(TAB, start.windows ? 'windows' : start.dark ? 'dark' : 'light'),
    $.state.set(QUERY, ''), $.state.set(SEARCHING, false),
  ])
  return $.ui.open({ id: PANE, title: 'Themes', focus: true, closeOnEscape: true, columns: 48 })
}

export async function pickerKey($: EngineInterface, e: UiKeyInput, next: (event: UiKeyInput) => Promise<UiKeyResult>) {
  if (e.ctrl || e.meta) return next(e)
  const key = e.key
  if (key === 'tab') {
    await switchTab($, nextTab(await read($, tab), !!e.shift))
  } else if (moveKeys.some(move => move === key)) {
    await navigate($, key as MoveKey)
  } else if (key === 'return') {
    const [slug, section, text] = await Promise.all([read($, highlight), read($, tab), read($, query)])
    // Apply what the pane shows: a highlight another session unfavorited falls back to the first card.
    const list = await matches($, section, text)
    const theme = list.find(item => item.slug === slug) ?? list[0]
    if (theme) await keep($, theme)
  } else {
    const active = await read($, searching)
    if (active && key === 'escape') await changeQuery($, '', false)
    else if (key === 'escape') await undo($)
    else if (active && key === 'backspace') await changeQuery($, Array.from(await read($, query)).slice(0, -1).join(''))
    else if (active && (key === 'space' || (Array.from(key).length === 1 && !/\p{Cc}/u.test(key)))) {
      await changeQuery($, (await read($, query)) + (key === 'space' ? ' ' : key))
    } else if (key === '/') await changeQuery($, '')
    else if (key === 'f') await favorite($)
    else if (key === 'r') await navigate($, 'random')
    else if (key === 't' && (await read($, tab)) === 'windows') await toggleWindowsFont($)
    else return next(e)
  }
  return {}
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await update($, current, () => '')
    // Claude Code has read the theme preference before this hook runs (seen in 2.1.302): it draws this one.
    const preference = await currentPreference($)
    const key = typeof preference === 'string' ? preference : ''
    await update($, live, () => key)
    await update($, seen, () => key)
    const atStart = await currentSlug($)
    await update($, followed, was => was || atStart)
    await update($, outside, was => was || atStart)
    const startWinFont = (await $.store.get('windowsFont')) === true
    await update($, appliedFont, () => Boolean(findTheme(atStart)?.windows && startWinFont))
    await $.command.register({
      name: COMMAND,
      description: 'Pick a color theme for Claude Code, IDEs, and terminals (↑↓ try on, Enter keep)',
      argumentHint: '[theme name]',
    })
    return next(e)
  })

  on('command.run', { command: COMMAND }, async ($, e) => {
    let raw = e.args.trim()
    let fontFlag: boolean | undefined
    const fontMatch = raw.match(/(?:^|\s)(--no-font|--font(?:=(on|off)|\s+(on|off))?)(?=\s|$)/i)
    if (fontMatch) {
      const full = fontMatch[1]!.toLowerCase()
      const mode = (fontMatch[2] ?? fontMatch[3] ?? '').toLowerCase()
      fontFlag = full === '--no-font' || mode === 'off' ? false : true
      raw = raw.replace(fontMatch[0]!, ' ').trim()
    }
    const query = raw
    if (query) {
      const theme = findTheme(query)
      if (!theme) return { text: `No theme matches "${query}". Run /${COMMAND} to browse.`, exitCode: 1 }
      if (fontFlag !== undefined) await setWindowsFont($, fontFlag)
      try {
        // After a pick that still writes, and in place of a try-on that still waits: every app ends on this theme.
        tryOn++
        const notes = await queue(() => apply($, theme))
        return { text: `Theme: ${theme.label} (${notes.join('; ')})` }
      } catch (error) {
        return { text: `Could not apply ${theme.label}: ${String(error)}`, exitCode: 1 }
      }
    }
    if (fontFlag !== undefined) {
      await setWindowsFont($, fontFlag)
      const activeTheme = findTheme((await read($, current)) || (await currentSlug($)))
      if (activeTheme?.windows) {
        try {
          tryOn++
          const notes = await queue(() => apply($, activeTheme))
          return { text: `Windows retro font: ${fontFlag ? 'on' : 'off'} (${activeTheme.label}; ${notes.join('; ')})` }
        } catch (error) {
          return { text: `Could not update font on ${activeTheme.label}: ${String(error)}`, exitCode: 1 }
        }
      }
      return { text: `Windows retro font: ${fontFlag ? 'on' : 'off'}` }
    }
    const opened = await openPicker($)
    const keys = paneOnly() ? '↑↓ to preview, Enter to apply, Esc to close.' : '↑↓ to try on, Enter to keep, Esc to undo.'
    return { text: opened.isPlaced ? `Theme picker opened: ${keys}` : 'Theme picker is waiting for room.' }
  })

  // Claude Code's /theme writes settings.json only and raises no event (seen live 2026-10-06): check at each prompt.
  // A slash command another plugin answers may not reach this hook; the next typed prompt does.
  on('prompt.submit', async ($, e, next) => {
    try {
      await follow($, await observe($))
    } catch {
      // Never block a prompt over a theme.
    }
    return next(e)
  })

  on('ui.key', { requestId: PANE }, pickerKey)

  on('ui.scroll', { requestId: PANE }, async ($, e, next) => {
    if (e.origin.kind !== 'person' || !e.by) return next(e)
    await navigate($, e.by > 0 ? 'down' : 'up')
    return {}
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input } = $.ui.resolve(e)
    const [section, text, active, slug, chosen, stored, winFontRaw] = await Promise.all([
      read($, tab), read($, query), read($, searching), read($, highlight), read($, current), $.store.get('favorites'), $.store.get('windowsFont'),
    ])
    const windowsFont = winFontRaw === true
    const favorites = storedSlugs(stored)
    const list = themesIn(LIST, section, favorites, text)
    const index = Math.max(0, list.findIndex(theme => theme.slug === slug))
    const theme = list[index]
    const c = (theme ?? DEFAULT_THEME).colors
    const width = e.props.bodyColumns
    const height = e.props.scroll.bodyRows
    if (e.surface === 'terminal') terminalSize = { width, height }
    const { columns, cardWidth, visibleRows, preview, footer, hints } = galleryLayout(width, height, active, section, windowsFont)
    const prompt = preview && theme?.windows
      ? (theme.slug === 'powershell' ? 'PS C:\\WINDOWS> ' : 'C:\\WINDOWS> ')
      : preview && await $.env.get('USERPROFILE') ? 'PS C:\\projects> ' : '~/projects $ '
    let strip = null
    if (preview && theme && e.surface === 'terminal') {
      const { Raster } = $.ui.resolve(e)
      const swatch = swatchCells(theme, width >= 16 ? 2 : 1)
      strip = <Raster key="swatch" columns={swatch.columns} rows={swatch.rows} cells={swatch.cells} />
    }
    // A colour strip after each name when the line has room for both.
    const chip = cardWidth >= 34 ? 2 : cardWidth >= 22 ? 1 : 0
    const chips = chip * SWATCHES.length
    return (
      <Box flexDirection="column">
        {preview && theme && <Box flexDirection="column">
          <Text color={c.accent} bold wrap="truncate-end">{`${theme.label}${theme.windows ? ' · windows' : ''} · ${theme.dark ? 'dark' : 'light'}${theme.slug === chosen ? ' · current' : ''}`}</Text>
          {strip}
          <Box key="mock" flexDirection="column" backgroundColor={c.bg} paddingX={1}>
            <Text color={c.fg} wrap="truncate-end">{prompt}<Text color={c.accent}>claude</Text></Text>
            <Text color={c.accent} wrap="truncate-end">● Update(src/theme.ts)</Text>
            <Text color={c.red} wrap="truncate-end">- const theme = 'old'</Text>
            <Text color={c.green} wrap="truncate-end">+ const theme = '{theme.slug}'</Text>
            <Text color={c.muted} wrap="truncate-end">* Thinking…</Text>
          </Box>
        </Box>}
        <Box flexDirection="row" gap={1}>
          {tabs.map(item => {
            const count = themesIn(LIST, item, favorites).length
            const name = item === 'favorites' ? '♥' : item === 'windows' && width < 40 ? 'WIN' : item.toUpperCase()
            const label = name + ' ' + count
            return <Button key={`tab-${item}`} plain label={label} onPress={() => switchTab($, item)}>
              <Text bold={item === section} inverse={item === section} color={item === section ? c.accent : c.muted}>{item === section ? ` ${label} ` : ` ${label} `}</Text>
            </Button>
          })}
        </Box>
        {active && (e.surface === 'terminal'
          ? <Text wrap="truncate-start">{`/ ${text}▏`}</Text>
          : <Input key="query" label="Search" value={text} submitLabel="Apply" onInput={value => changeQuery($, value)}
              onSubmit={async value => {
                const first = (await matches($, section, value))[0]
                if (first) await applyCard($, first)
              }} />)}
        {!theme && <Text wrap="truncate-end">{section === 'favorites' && !themesIn(LIST, section, favorites).length
          ? 'Press f on a theme to add it here.' : `No theme matches "${text}"`}</Text>}
        {cardRows(list, index, columns, visibleRows).flat().map(item => {
          const selected = item === theme
          const label = cardLabel(item, Math.max(3, cardWidth - 2 - (chips ? chips + 1 : 0)), item.slug === chosen, favorites.includes(item.slug))
          return <Button key={`card-${item.slug}`} label={label.trimEnd()} plain onPress={() => applyCard($, item)}>
            <Text bold={selected} color={selected ? c.accent : c.fg}>{(selected ? '> ' : '  ') + label + (chips ? ' ' : '')}</Text>
            {chips ? SWATCHES.map(color => <Text color={item.colors[color]}>{'▇'.repeat(chip)}</Text>) : null}
          </Button>
        })}
        <Box flexDirection="row" gap={1}>
          <Button key="random" plain label={footer[0]} onPress={() => navigate($, 'random')} />
          <Button key="favorite" plain label={footer[1]} onPress={() => favorite($)} />
          <Button key="search" plain label={footer[2]} onPress={() => changeQuery($, '', !active)} />
          {footer[3] && <Button key="font" plain label={footer[3]} onPress={() => toggleWindowsFont($)} />}
        </Box>
        {hints.map(line => <Text color={c.muted} wrap="truncate-end">{line}</Text>)}
      </Box>
    )
  })

  // Capital label or heading words (FYI:, WAITS ON YOU) that open a paragraph: bold in the theme's Claude color.
  // Category words that open a top-level bullet (- Done): underlined capitals in the HEADING_COLOR.
  // A callout block (`★ FYI ───` … `───`): a box with a single border, its title on the top border.
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    try {
      // Cell offsets fit the terminal alone; a summary row keeps its mark.
      if (e.surface !== 'terminal' || e.props.isSummary) return next(e)
      const { Box, Markdown, Text } = $.ui.resolve(e)

      // The overlays of a piece: its label or heading words, and a blank over its dash.
      const marks = (piece: Piece, top: number, left: number): RenderNode[] => {
        const mark = piece.label
          ? Box({ position: 'absolute', top, left, children: [Text({ color: 'claude', weight: 'bold', ...(INVERSE_LABELS.has(piece.label.replace(/:$/, '')) ? { inverse: true } : {}), children: [piece.label] })] })
          : piece.heading
            ? Box({ position: 'absolute', top, left: left + (piece.bare ? 0 : HEADING_INDENT) + (piece.headingAt ?? 0), children: [Text({ color: HEADING_COLOR, underline: HEADING_UNDERLINE, children: [HEADING_CAPS ? piece.heading.toUpperCase() : piece.heading] })] })
            : undefined
        if (!mark) return []
        // The dot over the dash cell: the engine's "-" is hidden, the cells around it stay.
        const dot = piece.heading && HEADING_HIDE_DASH && piece.text.startsWith('- ')
          ? Box({ position: 'absolute', top, left, children: [Text({ children: [HEADING_DASH] })] })
          : undefined
        return dot ? [dot, mark] : [mark]
      }

      // Text with no callout block: engine blocks, split where a label or heading opens a piece.
      const drawText = async (text: string, first: boolean): Promise<RenderElement> => {
        const whole = text === e.props.text && first === e.props.isFirstOfReply
        const props = { ...e.props, text, isFirstOfReply: first }
        const pieces = splitReply(text)
        if (!pieces) return next(whole ? e : { ...e, props })
        const left = first ? LABEL_INDENT : 0
        const rows: RenderNode[] = []
        for (const [i, piece] of pieces.entries()) {
          const same = whole && pieces.length === 1 && text.startsWith(piece.text)
          // A tight piece goes on from the row above with no blank row, so it is drawn as the
          // reply's markdown alone; any other piece is an engine block, a blank row above it.
          const row = piece.tight
            ? Markdown({ text: piece.text })
            : await next(same ? e : { ...e, props: { ...props, text: piece.text, isFirstOfReply: first && i === 0 } })
          // A later piece has no bullet, so it keeps the first piece's indent itself; a piece under
          // a numbered heading moves right to its title.
          const pad = (i > 0 ? left : 0) + (piece.under ?? 0)
          const body = pad ? Box({ flexDirection: 'column', paddingLeft: pad, children: [row] }) : row
          // The engine still draws the words; the overlay repaints the same cells.
          const over = marks(piece, piece.tight ? 0 : LABEL_TOP, left + (piece.under ?? 0))
          rows.push(over.length ? Box({ flexDirection: 'column', children: [body, ...over] }) : body)
        }
        return Box({ flexDirection: 'column', children: rows })
      }

      // A callout block: its lines as markdown inside the border, wrapped to the box width.
      const drawBox = (title: string, text: string, first: boolean): RenderElement => {
        const pieces: Piece[] = text ? (splitReply(text) ?? [{ text }]) : []
        const inner = pieces.map((piece, j) =>
          Box({ flexDirection: 'column', marginTop: j > 0 && !piece.tight ? 1 : 0, paddingLeft: piece.under ?? 0, children: [Markdown({ text: piece.text }), ...marks(piece, 0, piece.under ?? 0)] }),
        )
        const frame = Box({
          flexDirection: 'column',
          borderStyle: BOX_STYLE,
          borderColor: BOX_COLOR,
          paddingX: 1,
          children: inner.length ? inner : [Text({ children: [' '] })],
        })
        const name = Box({ position: 'absolute', top: 0, left: BOX_TITLE_LEFT, children: [Text({ color: BOX_TITLE_COLOR, weight: 'bold', children: [` ◆ ${title} `] })] })
        const box = Box({ flexDirection: 'column', children: [frame, name] })
        // The first block of a reply keeps its bullet, on the top border row.
        const bullet = first ? [Box({ position: 'absolute', top: 0, left: 0, children: [Text({ children: [BULLET] })] })] : []
        return Box({ flexDirection: 'column', marginTop: LABEL_TOP, paddingLeft: first ? LABEL_INDENT : 0, children: [box, ...bullet] })
      }

      const segments = splitBoxes(e.props.text)
      if (!segments) return await drawText(e.props.text, e.props.isFirstOfReply)
      const left = e.props.isFirstOfReply ? LABEL_INDENT : 0
      const rows: RenderNode[] = []
      for (const [i, segment] of segments.entries()) {
        const first = e.props.isFirstOfReply && i === 0
        const row = segment.kind === 'box' ? drawBox(segment.title, segment.text, first) : await drawText(segment.text, first)
        // A later segment has no bullet, so it keeps the first segment's indent itself.
        rows.push(i > 0 && left ? Box({ flexDirection: 'column', paddingLeft: left, children: [row] }) : row)
      }
      return Box({ flexDirection: 'column', children: rows })
    } catch {
      return next(e)
    }
  })
}
