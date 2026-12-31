import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderElement, RenderNode, UiFocusInput, UiFocusResult, UiKeyInput, UiKeyResult } from 'claude-code'

import type { Theme } from '../types'
import {
  ALACRITTY_THEME_FILE,
  GHOSTTY_THEME,
  DEFAULT_HERDR_RENDER,
  HERDR_THEME,
  KITTY_THEME_FILE,
  LIVE_PREFERENCE,
  LIVE_SLUG,
  VSCODE_IDES,
  findTheme,
  liveName,
  mergeRestoring,
  ordered,
  parseJsonc,
  preferenceOf,
  slugOfLiveTheme,
  slugOfPreference,
  stamp,
  DEFAULT_THEME,
  AGY_THEME_NAME,
  agyCandidates,
  agyVersionSupportsCustomThemes,
  formatAgyTheme,
  isThemmeyAgyTheme,
  parseAgyVersion,
  statusLineSlug,
  toAgyColors,
  swatchCells,
  toAccent,
  toAlacrittyTheme,
  toClaudeTheme,
  toCodexTheme,
  isThemmeyCodexTheme,
  formatMcodeTheme,
  isThemmeyMcodeTheme,
  updateMcodeSettings,
  toGhosttyTheme,
  toHerdrTheme,
  toItermDynamicProfile,
  toKittyTheme,
  toLiveTheme,
  toDshTheme,
  orcaCandidates,
  toOrcaRequest,
  toOrcaAppearanceSnapshot,
  toWarpTheme,
  toWtScheme,
  extractWtActiveFontSize,
  retroFontOf,
  updateAlacrittyConfig,
  updateClaudeSettings,
  updateHerdrFonts,
  herdrRenderTarget,
  HERDR_RENDER_MODES,
  normalizeHerdrRenderMode,
  updateHerdrRender,
  updateHerdrSettings,
  updateHerdrTuiConfig,
  updateKittyConfig,
  updateOrcaSettings,
  updateStatusLineTheme,
  updateAgyColorScheme,
  updateAgySettings,
  updateCodexConfig,
  updateDshThemePref,
  updateVscodeSettingsWithState,
  nextWarpFile,
  updateWarpFont,
  updateWarpSettings,
  updateWtSettingsWithState,
  wtMatchesProfileId,
  warpThemeName,
  isOsTheme,
  normalizeVscodeRetroState,
  retroMetricsOf,
  themeOs,
  updateGhosttyConfigWithState,
} from './theme'
import type { GhosttyRetroState, HerdrRenderPreference, HerdrRetroState, OrcaRetroState, OrcaRenderRetroState, RetroFontSpec, RetroSlot, RetroState, VscodeRetroState, WarpRetroState, WtRetroState } from './theme'
import {
  BUNDLED_FONTS,
  FONT_PROMPT_OPTIONS,
  detectFontInventory,
  findBundledFont,
  getFontStatusSummary,
  installFonts,
  invalidateFontInventoryCache,
  resolveFontDirs,
  resolveThemeFontStatus,
  syncBundledFonts,
  uninstallFonts,
} from './fonts'
import type { FontDirs, FontInventory } from './fonts'
import { cardLabel, cardRows, galleryLayout, moveIn, moveKeys, nextTab, osDisplayRows, tabs, themesIn, toggleFavorite } from './gallery'
import type { MoveKey, Tab } from './gallery'
import { splitBoxes, splitReply } from './labels'
import type { Piece } from './labels'
import { checkAtStart, runUpdate } from './updates'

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
export const TRY_ON_MS = 80
let tryOn = 0 // bumped by each highlight change; a waiting try-on runs only while it is still the latest
/**
 * A try-on writes Herdr first and gives up its other color writes once the highlight moves on: the next try-on makes
 * them. True until an apply reaches every app again: the next try-on and Esc then write, even for the theme in use.
 */
let cutShort = false
let applying: Promise<unknown> = Promise.resolve() // applies run one at a time
type PendingCursorRestore = {
  retroPath: string
  retroRaw: string | undefined
  livePath: string
  liveRaw: string | undefined
  lockVersion: number | undefined
  restoringOnly?: boolean
}
let pendingCursorRestore: PendingCursorRestore | undefined // set when a cursor-only restore failed and still awaits retry
let lastKnownRetro: PendingCursorRestore | undefined // last lock-verified retro snapshot from this session
/** One opening of the picker: the slugs and retro-font toggle it opened on, for Esc, and the backups made since: one per file, not one per try-on. */
type Picking = { opened: string; openedOutside: string; openedFont: boolean; toggledFont: boolean; backups: Set<string>; openedRetro?: PendingCursorRestore }
let pick: Picking | undefined // the open picker
let settling: { slug: string; outside?: string } | undefined // the theme a keep or an undo still writes: a picker that opens now opens on it

/** Resolves when no apply runs or waits. */
/** The font sync a session start began; settled before idle() returns. */
let fontSyncing: Promise<void> = Promise.resolve()

export const idle = async () => {
  await fontSyncing
  let last: unknown
  let lastKeys: unknown
  do {
    lastKeys = keyWork
    await lastKeys
    last = applying
    await last
  } while (last !== applying || lastKeys !== keyWork)
}

// Claude Code waits 50 ms for the answer to a key, `$` calls included. After that the key goes on to the pane's own
// focus ring, the hook's late writes are refused, and the arrows look dead. So `pickerKey` answers from the values
// below, with no `$` call before the answer, and the work runs after it, one key at a time.
// A try-on can keep this module busy for longer than 50 ms, and then even that answer is late. The late key still does
// its work, through the `$` that opened the pane, and `ringMove` stops the ring from moving for the same key.
let keyWork: Promise<unknown> = Promise.resolve()
let keysWaiting = 0
let searchingNow = false // `searching`, as the keys taken so far leave it
let tabNow: Tab = 'dark' // `tab`, as the keys taken so far leave it
let takeKey: ((e: UiKeyInput) => boolean) | undefined // bound to the `$` that opened the pane: a late key does not end it
let keyAt = 0 // when the last key was taken
const LATE_KEY_MS = 40 // a ring move this soon after a key is that key's, not a click
let leaving = false // Enter or Esc is on its way to close the pane: a key after it must not start another try-on

/** Resolves when no picker key waits for its work. */
export const keysDone = () => keyWork

function runKey($: EngineInterface, work: () => Promise<unknown>): Promise<unknown> {
  if (leaving) return keyWork
  return queueKey($, work)
}

function queueKey($: EngineInterface, work: () => Promise<unknown>): Promise<unknown> {
  keysWaiting++
  keyWork = keyWork
    .then(work)
    .catch(error => $.ui.toast(`Theme picker: ${String(error)}`))
    .finally(() => { keysWaiting-- })
  return keyWork
}

/** Takes the pane's own values when no key is on its way to change them. */
function syncKeyState(section: Tab, active: boolean) {
  if (keysWaiting) return
  tabNow = section
  searchingNow = active
}

/** Runs `work` after every apply before it. The queue goes on after a failure. */
function queue<T>(work: () => Promise<T>): Promise<T> {
  const run = applying.then(work)
  applying = run.catch(() => undefined)
  return run
}

/** made: the backup set of the pick this apply belongs to. An apply outside a pick has none, and shares none. */
function queueApply(
  $: EngineInterface,
  theme: Theme,
  quiet: boolean,
  made?: Set<string>,
  stillWanted: () => boolean | Promise<boolean> = () => true,
  codexMode?: CodexSyncMode,
  moved?: () => boolean,
) {
  return queue(async () => {
    if (await stillWanted()) await apply($, theme, quiet, made, !quiet, theme, quiet, codexMode, moved)
  }).catch(error => $.ui.toast(`Could not apply ${theme.name}: ${String(error)}`))
}

/**
 * The picker opened on a theme that is not Themmey's (the first run, or a built-in theme): Esc has no theme to put
 * back. A highlight then shows in the pane only, and Enter makes the first write.
 */
const paneOnly = () => !!pick && !findTheme(pick.opened)

/** Writes the apps that a cut-short try-on left, when no other theme comes to write them. Runs in the queue. */
async function finishCut($: EngineInterface, made?: Set<string>) {
  if (!cutShort) return
  const root = await home($)
  const theme = findTheme(await read($, outside))
  if (!root || !theme) return
  const winFont = (await $.store.get('windowsFont')) !== false
  const res = await applyOutside($, root, theme, made, false, winFont, undefined, undefined, 'theme-only')
  if (theme.slug === (await read($, current))) await update($, appliedFont, () => res.appliedFont)
}

function scheduleTryOn($: EngineInterface, force = false, codexMode?: CodexSyncMode) {
  const mine = ++tryOn
  if (paneOnly()) return
  const set = pick?.backups
  $.clock.after(TRY_ON_MS, async () => {
    if (mine !== tryOn) return
    const theme = findTheme(await read($, highlight))
    // The theme in use is read when this try-on's turn comes: a try-on that still writes has not changed it yet.
    if (!theme) {
      // A search with no match: no try-on follows the one the highlight left, so its other apps are written now.
      void queue(async () => {
        if (mine === tryOn) await finishCut($, set)
      }).catch(() => {})
      return
    }
    const wanted = async () => mine === tryOn && (force || cutShort || theme.slug !== (await read($, current)))
    void queueApply($, theme, true, set, wanted, codexMode, () => mine !== tryOn)
  })
}

/**
 * Enter and Esc: the pane closes first, so the key is released before file writes or terminal sync can exceed the
 * 50 ms budget. The place in the queue is taken at once, and `slug` is named as the theme on its way: a picker
 * opened before the writes end opens on it, and its Esc goes back to it.
 */
async function settle($: EngineInterface, slug: string | undefined, work: (made: Set<string> | undefined) => Promise<void>, outsideSlug?: string) {
  tryOn++
  clearPickerInv()
  const mine = pick
  pick = undefined
  takeKey = undefined
  const token = slug ? (settling = { slug, outside: outsideSlug }) : undefined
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
  if (slug === (await read($, highlight))) return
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
      await apply($, theme, false, made, false)
    } catch (error) {
      $.ui.toast(`Could not apply ${theme.name}: ${String(error)}`)
    }
  })
}

/** Esc: put back the theme and retro-font toggle the picker opened on, if a try-on changed them. */
async function undo($: EngineInterface) {
  const mine = pick
  const back = findTheme(mine?.opened ?? '')
  const backOutside = findTheme(mine?.openedOutside ?? '') ?? back
  const openedFont = mine?.openedFont
  const toggledFont = mine?.toggledFont === true
  await settle($, back?.slug, async made => {
    const storeFont = (await $.store.get('windowsFont')) !== false
    if (toggledFont && openedFont !== undefined && storeFont !== openedFont) await setWindowsFont($, openedFont)
    const fontApplied = await read($, appliedFont)
    const expectedTarget = backOutside ?? back
    const expectedFont = Boolean(expectedTarget && isOsTheme(expectedTarget) && (toggledFont ? openedFont : storeFont))
    const fontDrifted = toggledFont && openedFont !== undefined && fontApplied !== expectedFont
    const curOutside = await read($, outside)
    const outsideDrifted = cutShort || Boolean(backOutside && curOutside && backOutside.slug !== curOutside)
    const curSlug = await read($, current)
    let cursorNeedsRestore = false
    if (pendingCursorRestore) {
      const [curRetroRaw, curLive, curLock] = await Promise.all([
        readOr($, pendingCursorRestore.retroPath),
        readOr($, pendingCursorRestore.livePath),
        $.store.get('retroLock', { isVersioned: true }).catch(() => undefined),
      ])
      const lockVal = curLock && typeof curLock === 'object' && 'value' in curLock ? curLock.value : curLock
      const curRetro = isEmptyOrMissingRetroRaw(curRetroRaw)
        ? resolveLogicalFromLock(pendingCursorRestore.retroPath, curRetroRaw, lockVal)
        : curRetroRaw
      const liveThemeNow = findTheme(slugOfLiveTheme(curLive))
      const supersededByLock =
        pendingCursorRestore.lockVersion !== undefined &&
        curLock?.version !== undefined &&
        curLock.version !== pendingCursorRestore.lockVersion
      const supersededByLive =
        pendingCursorRestore.liveRaw !== undefined &&
        curLive !== pendingCursorRestore.liveRaw &&
        Boolean(liveThemeNow && isOsTheme(liveThemeNow))
      const supersededByJournal =
        curRetro !== undefined &&
        (pendingCursorRestore.restoringOnly ||
          (pendingCursorRestore.retroRaw !== undefined && curRetro !== pendingCursorRestore.retroRaw)) &&
        (() => {
          try {
            const parsed = JSON.parse(curRetro) as unknown
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false
            const rs = parsed as RetroState
            return pendingCursorRestore.restoringOnly
              ? !stateHasRestoringCursor(rs)
              : stateHasTrackedCursor(rs) && !stateHasRestoringCursor(rs)
          } catch {
            return false
          }
        })()
      if (supersededByLock || supersededByLive || supersededByJournal) {
        pendingCursorRestore = undefined
      } else {
        cursorNeedsRestore = true
      }
    }
    if (!cursorNeedsRestore && expectedTarget && !isOsTheme(expectedTarget)) {
      const root = await home($)
      if (root) cursorNeedsRestore = await diskHasRestoringCursor($, `${root}/.claude/themmey/retro-state.json`)
    }
    if (!back || (!fontDrifted && !cursorNeedsRestore && !outsideDrifted && back.slug === curSlug)) return
    const paletteUnchanged = !outsideDrifted && back.slug === curSlug
    const cursorRecoveryOnly = !fontDrifted && paletteUnchanged
    try {
      if (cursorRecoveryOnly && expectedTarget) {
        const root = await home($)
        if (!root) throw new Error(NO_HOME)
        const outsideRes = await applyOutside($, root, expectedTarget, made, false, undefined, { pending: pendingCursorRestore }, undefined, 'skip')
        if (!outsideRes.superseded) {
          await update($, appliedFont, () => outsideRes.appliedFont)
          $.ui.toast(`Theme: back to ${back.label}`)
        }
        return
      }
      await apply($, back, true, made, false, backOutside ?? back, true, paletteUnchanged ? 'skip' : 'theme-only')
      $.ui.toast(`Theme: back to ${back.label}`)
    } catch (error) {
      $.ui.toast(`Could not apply ${back.name}: ${String(error)}`)
    }
  }, backOutside?.slug)
}

const PICKER_INV_TTL_MS = 10_000
let pickerInv: { key: string; inv: FontInventory; at: number; refreshing: boolean } | undefined
let pickerInvGen = 0
let pickerColdProbe: { key: string; gen: number; promise: Promise<FontInventory | undefined> } | undefined
let pendingColdFontSync: ((inv: FontInventory, resolvedGen: number) => void) | undefined

function clearPickerInv() {
  pickerInvGen++
  pickerInv = undefined
  pickerColdProbe = undefined
  pendingColdFontSync = undefined
}

function pickerInvKey(dirs: FontDirs): string {
  return `${dirs.root}|${dirs.local}|${dirs.appData}|${dirs.xdgData}|${dirs.appSupport}`
}

async function getPickerFontInventory($: EngineInterface, dirs: FontDirs, allowBlock: true): Promise<FontInventory>
async function getPickerFontInventory($: EngineInterface, dirs: FontDirs, allowBlock?: boolean): Promise<FontInventory | undefined>
async function getPickerFontInventory($: EngineInterface, dirs: FontDirs, allowBlock = true): Promise<FontInventory | undefined> {
  const key = pickerInvKey(dirs)
  for (let attempt = 0; attempt < 3; attempt++) {
    const cached = pickerInv
    if (cached && cached.key === key) {
      if (Date.now() - cached.at >= PICKER_INV_TTL_MS && !cached.refreshing) {
        cached.refreshing = true
        const gen = pickerInvGen
        void detectFontInventory($, dirs).then(
          inv => {
            if (pickerInvGen === gen && pickerInv?.key === key) {
              pickerInv = { key, inv, at: Date.now(), refreshing: false }
              void Promise.resolve($.ui.invalidate('ui.render')).catch(() => {})
            }
          },
          () => {
            if (pickerInvGen === gen && pickerInv?.key === key) pickerInv.refreshing = false
          },
        )
      }
      return cached.inv
    }
    const gen = pickerInvGen
    let probe = pickerColdProbe
    if (!probe || probe.key !== key || probe.gen !== gen) {
      const promise = detectFontInventory($, dirs).then(
        inv => {
          if (pickerInvGen === gen) {
            pickerInv = { key, inv, at: Date.now(), refreshing: false }
            if (pickerColdProbe?.promise === promise) pickerColdProbe = undefined
            void Promise.resolve($.ui.invalidate('ui.render')).catch(() => {})
            const sync = pendingColdFontSync
            pendingColdFontSync = undefined
            sync?.(inv, gen)
          }
          return inv
        },
        () => {
          if (pickerColdProbe?.promise === promise) pickerColdProbe = undefined
          return undefined
        },
      )
      probe = { key, gen, promise }
      pickerColdProbe = probe
    }
    if (!allowBlock) return undefined
    const inv = await probe.promise
    if (inv && pickerInvGen === gen) return inv
  }
  const latest = pickerInv
  if (latest && latest.key === key) return latest.inv
  throw new Error('Font inventory invalidated concurrently')
}

async function missingFontBadgeFor(
  $: EngineInterface,
  theme: Theme | undefined,
  windowsFont: boolean,
  allowBlock = true,
): Promise<string | undefined> {
  if (!theme || !isOsTheme(theme) || !windowsFont) return undefined
  const root = await home($)
  if (!root) return undefined
  try {
    const dirs = await resolveFontDirs($, root)
    const inv = await getPickerFontInventory($, dirs, allowBlock)
    if (!inv) return undefined
    const status = resolveThemeFontStatus(theme, inv)
    return status.status === 'missing' ? `Missing font: ${status.targetFont}` : undefined
  } catch {
    return undefined
  }
}

async function navigate($: EngineInterface, key: MoveKey | 'random') {
  const [section, text, slug, active, winFontRaw] = await Promise.all([
    read($, tab), read($, query), read($, highlight), read($, searching), $.store.get('windowsFont'),
  ])
  const list = await matches($, section, text)
  if (!list.length) return
  const windowsFont = winFontRaw !== false
  const index = Math.max(0, list.findIndex(theme => theme.slug === slug))
  const extraPreviewRows = (await missingFontBadgeFor($, list[index], windowsFont, false)) ? 1 : 0
  const { columns, visibleRows } = galleryLayout(terminalSize.width, terminalSize.height, active, section, windowsFont, extraPreviewRows)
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
    const was = held.value !== false
    const next = nextValue ?? !was
    if (!(await $.store.set('windowsFont', next, { ifVersion: held.version })).isSet) continue
    return next
  }
}

async function setHerdrRender($: EngineInterface, nextValue: HerdrRenderPreference): Promise<HerdrRenderPreference> {
  for (;;) {
    const held = await $.store.get('herdrRender', { isVersioned: true })
    if (held.value === nextValue) return nextValue
    if (!(await $.store.set('herdrRender', nextValue, { ifVersion: held.version })).isSet) continue
    return nextValue
  }
}

async function setFontPromptDontAsk($: EngineInterface, nextValue: boolean): Promise<boolean> {
  for (;;) {
    const held = await $.store.get('fontPromptDontAsk', { isVersioned: true })
    if (held.value === nextValue) return nextValue
    if (!(await $.store.set('fontPromptDontAsk', nextValue, { ifVersion: held.version })).isSet) continue
    return nextValue
  }
}

async function toggleWindowsFont($: EngineInterface) {
  if (pick) pick.toggledFont = true
  await setWindowsFont($)
  await $.ui.invalidate('ui.render')
  if (!paneOnly()) {
    const theme = findTheme(await read($, highlight))
    if (theme && isOsTheme(theme)) scheduleTryOn($, true, 'skip')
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
  agyTheme: 'themes/agy',
  dshSettings: 'settings/dsh',
  dshTheme: 'themes/dsh',
  codexConfig: 'settings/codex',
  codexTheme: 'themes/codex',
  mcodeSettings: 'settings/mcode',
  mcodeTheme: 'themes/mcode',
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
  const raw = await read($, pending)
  const askPendingFlip = !raw.endsWith(':no-ask')
  const slug = raw.replace(/:no-ask$/, '')
  const theme = slug ? ordered().find(t => t.slug === slug) : undefined
  const root = await home($)
  if (!theme || !root) return
  await update($, pending, () => '')
  const winFontAtApply = (await $.store.get('windowsFont')) !== false
  const outsideRes = await applyOutsideAsked($, root, theme, false, undefined, winFontAtApply, askPendingFlip, true)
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
// 'agy-only' undoes a Herdr preview, which recolors the Antigravity CLI and leaves Codex and MCode alone.
type CodexSyncMode = 'full' | 'theme-only' | 'agy-only' | 'skip'

async function apply(
  $: EngineInterface,
  theme: Theme,
  quiet = false,
  made?: Set<string>,
  askFlip = !quiet,
  outsideTheme: Theme = theme,
  skipFontPrompt = quiet,
  codexMode: CodexSyncMode = quiet ? 'theme-only' : 'full',
  moved?: () => boolean,
): Promise<string[]> {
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
  const winFontAtApply = (await $.store.get('windowsFont')) !== false
  let appliedFontResult: boolean | undefined
  if (select) {
    if (!quiet) {
      const flipDeclined = askFlip && (await willFlipBrightness($, outsideTheme)) && !(await askBrightnessFlip($))
      if (flipDeclined) {
        await update($, pending, () => '')
        notes.push('terminals kept their colors')
      } else {
        if (await shouldPromptFont($, outsideTheme, winFontAtApply, skipFontPrompt)) {
          await maybePromptRetroFont($, root, outsideTheme)
        }
        await update($, pending, () => `${theme.slug}:no-ask`)
        notes.push('terminals wait until Claude Code shows the theme')
      }
    } else {
      notes.push('terminals wait until Claude Code shows the theme')
    }
  } else {
    await update($, pending, () => '')
    const outsideRes = await applyOutsideAsked($, root, outsideTheme, quiet, made, winFontAtApply, askFlip, skipFontPrompt, codexMode, moved)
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

type RetroSlotGroup = 'wt' | 'orca' | 'orcaRender' | 'herdr' | 'warp' | 'vscode' | 'ghostty'
type RetroSlotMap = {
  wt: WtRetroState
  orca: OrcaRetroState
  orcaRender: OrcaRenderRetroState
  herdr: HerdrRetroState
  warp: WarpRetroState
  vscode: VscodeRetroState
  ghostty: GhosttyRetroState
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

function hasTrackedCursor<K extends RetroSlotGroup>(group: K, slot: RetroSlotMap[K] | undefined): boolean {
  if (!slot) return false
  if (group === 'wt') {
    const wtSlot = slot as WtRetroState
    return Object.values(wtSlot.profiles ?? {}).some(p => Boolean(p.cursorShape))
  }
  if (group === 'vscode') {
    const vsSlot = normalizeVscodeRetroState(slot as VscodeRetroState | RetroSlot<string>)
    return Boolean(vsSlot && (vsSlot.cursorStyle || vsSlot.cursorBlinking))
  }
  if (group === 'ghostty') {
    const ghSlot = slot as GhosttyRetroState
    return Boolean(ghSlot.cursorStyle || ghSlot.cursorStyleBlink)
  }
  return false
}

const wtProfileIdKey = (p: Record<string, unknown>) =>
  ((typeof p.guid === 'string' && p.guid) || (typeof p.name === 'string' && p.name) || 'default').toLowerCase()

function splitRestoringCursorSlot<K extends RetroSlotGroup>(
  group: K,
  slot: RetroSlotMap[K] | undefined,
): { restoring: RetroSlotMap[K] | undefined; preserved: RetroSlotMap[K] | undefined } {
  if (!slot) return { restoring: undefined, preserved: undefined }
  if (group === 'vscode') {
    const src = slot as VscodeRetroState
    const rest: VscodeRetroState = {}
    const keep: VscodeRetroState = {}
    for (const [k, v] of Object.entries(src)) {
      if (!v) continue
      if ((k === 'cursorStyle' || k === 'cursorBlinking') && (v as RetroSlot<unknown>).restoring) {
        ;(rest as Record<string, unknown>)[k] = v
      } else {
        ;(keep as Record<string, unknown>)[k] = v
      }
    }
    return {
      restoring: nonEmptySlot(rest) as RetroSlotMap[K] | undefined,
      preserved: nonEmptySlot(keep) as RetroSlotMap[K] | undefined,
    }
  }
  if (group === 'ghostty') {
    const src = slot as GhosttyRetroState
    const rest: GhosttyRetroState = {}
    const keep: GhosttyRetroState = {}
    for (const [k, v] of Object.entries(src)) {
      if (!v) continue
      if ((k === 'cursorStyle' || k === 'cursorStyleBlink') && (v as RetroSlot<unknown>).restoring) {
        ;(rest as Record<string, unknown>)[k] = v
      } else {
        ;(keep as Record<string, unknown>)[k] = v
      }
    }
    return {
      restoring: nonEmptySlot(rest) as RetroSlotMap[K] | undefined,
      preserved: nonEmptySlot(keep) as RetroSlotMap[K] | undefined,
    }
  }
  if (group === 'wt') {
    const src = slot as WtRetroState
    const restProfiles: Record<string, { cursorShape?: RetroSlot<unknown> }> = {}
    const keepProfiles: Record<string, Record<string, unknown>> = {}
    for (const [pKey, pSlot] of Object.entries(src.profiles ?? {})) {
      if (!pSlot) continue
      const keepProfile: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(pSlot)) {
        if (v === undefined) continue
        if (k === 'cursorShape' && (v as RetroSlot<unknown>)?.restoring) {
          restProfiles[pKey] = { cursorShape: v as RetroSlot<unknown> }
        } else {
          keepProfile[k] = v
        }
      }
      if (Object.keys(keepProfile).length) keepProfiles[pKey] = keepProfile
    }
    const rest: WtRetroState = Object.keys(restProfiles).length ? { profiles: restProfiles } : {}
    const keep: WtRetroState = {}
    if (src.theme !== undefined) keep.theme = src.theme
    if (Object.keys(keepProfiles).length) keep.profiles = keepProfiles
    return {
      restoring: nonEmptySlot(rest) as RetroSlotMap[K] | undefined,
      preserved: nonEmptySlot(keep) as RetroSlotMap[K] | undefined,
    }
  }
  return { restoring: undefined, preserved: slot }
}

function mergePreservedRetroSlot<K extends RetroSlotGroup>(
  group: K,
  active: RetroSlotMap[K] | undefined,
  preserved: RetroSlotMap[K] | undefined,
): RetroSlotMap[K] | undefined {
  if (!preserved) return nonEmptySlot(active)
  if (!active) return nonEmptySlot(preserved)
  if (group === 'wt') {
    const a = active as WtRetroState
    const p = preserved as WtRetroState
    const profiles: Record<string, Record<string, unknown>> = {}
    for (const [k, v] of Object.entries(p.profiles ?? {})) {
      if (v) profiles[k] = { ...v }
    }
    for (const [k, v] of Object.entries(a.profiles ?? {})) {
      if (v) profiles[k] = { ...(profiles[k] ?? {}), ...v }
    }
    const merged: WtRetroState = {
      ...(p.theme !== undefined ? { theme: p.theme } : {}),
      ...(a.theme !== undefined ? { theme: a.theme } : {}),
      ...(Object.keys(profiles).length ? { profiles } : {}),
    }
    return nonEmptySlot(merged) as RetroSlotMap[K] | undefined
  }
  return nonEmptySlot({
    ...(preserved as Record<string, unknown>),
    ...(active as Record<string, unknown>),
  }) as RetroSlotMap[K] | undefined
}

const VSCODE_CURSOR_KEYS = ['terminal.integrated.cursorStyle', 'terminal.integrated.cursorBlinking'] as const

function patchJsoncRootKeys(base: string, updates: Map<string, unknown>, removeKeys: Set<string>): string {
  const pattern = /"(?:\\[\s\S]|[^"\\])*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|[{}\[\]:,]|[ \t\r\n]+|\uFEFF|[^"\/\uFEFF{}\[\]:, \t\r\n]+|./gs
  const tokens = [...base.matchAll(pattern)]
    .filter(m => !(m.index === 0 && m[0] === '\uFEFF') && !/^(?:[ \t\r\n]|\/\/|\/\*)/.test(m[0]))
    .map(m => ({ value: m[0], start: m.index!, end: m.index! + m[0].length }))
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
  const serialize = (value: unknown, leading: string) => JSON.stringify(value, null, indent).replace(/\n/g, eol + leading)

  const edits: { start: number; end: number; value: string }[] = []
  const seen = new Set<string>()
  let lastEnd = 0
  let lastKeptEnd = 0
  let trailing = false
  let prevCommaAt = -1
  let pendingDropComma = -1
  let keptProps = 0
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
      const spanEnd = hasComma ? commaEnd : lastEnd
      const afterVal = base.slice(spanEnd)
      const nlMatch = /^[ \t]*(?:\r?\n)/.exec(afterVal)
      const delStart = onlyIndentBefore ? lineStart : property.start
      const delEnd = onlyIndentBefore && nlMatch ? spanEnd + nlMatch[0].length : spanEnd
      const innerComments = [...base.slice(property.start, spanEnd).matchAll(/"(?:\\[\s\S]|[^"\\])*"|(\/\/[^\r\n]*|\/\*[\s\S]*?\*\/)/g)]
        .map(m => m[1])
        .filter((c): c is string => Boolean(c))
      if (!hasComma) {
        if (keptProps > 0 && prevCommaAt >= 0) pendingDropComma = prevCommaAt
        trailing = keptProps > 0 ? false : trailing
      }
      let replacement = ''
      if (innerComments.length) {
        const joined = innerComments.join(eol)
        const endsWithLineComment = innerComments.at(-1)!.startsWith('//')
        const prefix = onlyIndentBefore ? linePrefix(property.start) : ''
        const suffix = onlyIndentBefore && nlMatch ? eol : endsWithLineComment ? eol : ''
        replacement = prefix + joined + suffix
      }
      edits.push({ start: delStart, end: delEnd, value: replacement })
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
  return out
}

function patchVscodeCursorOnly(
  text: string | undefined,
  prev: VscodeRetroState | undefined,
  theme: Theme,
): { text: string; slot?: VscodeRetroState } {
  if (text === undefined) return { text: '', slot: undefined }
  const curObj = parseJsonc(text)
  const probe: Record<string, unknown> = {}
  for (const key of VSCODE_CURSOR_KEYS) {
    if (Object.hasOwn(curObj, key)) probe[key] = curObj[key]
  }
  const res = updateVscodeSettingsWithState(
    JSON.stringify(probe, null, 2) + '\n',
    { ...theme, os: undefined, windows: undefined },
    { slot: prev },
  )
  const nextObj = parseJsonc(res.text)
  const updates = new Map<string, unknown>()
  const removeKeys = new Set<string>()
  for (const key of VSCODE_CURSOR_KEYS) {
    if (Object.hasOwn(nextObj, key)) {
      if (!Object.hasOwn(curObj, key) || curObj[key] !== nextObj[key]) updates.set(key, nextObj[key])
    } else if (Object.hasOwn(curObj, key)) {
      removeKeys.add(key)
    }
  }
  if (updates.size === 0 && removeKeys.size === 0) return { text, slot: res.slot }
  return { text: patchJsoncRootKeys(text, updates, removeKeys), slot: res.slot }
}

function patchGhosttyCursorOnly(
  text: string | undefined,
  prev: GhosttyRetroState | undefined,
): { text: string; slot: GhosttyRetroState } {
  if (text === undefined) return { text: '', slot: {} }
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : ''
  const src = bom ? text.slice(1) : text
  const eol = src.includes('\r\n') ? '\r\n' : '\n'
  const rawLines = src ? (src.match(/[^\r\n]*(?:\r?\n|$)/g) ?? []).filter(Boolean) : []
  let entries = rawLines.map(raw => {
    const m = /\r?\n$/.exec(raw)
    return { body: m ? raw.slice(0, m.index) : raw, sep: m ? m[0] : '' }
  })
  const cursorRe = /^[ \t]*(?:cursor-style|cursor-style-blink)[ \t]*=/
  const cursorLines = entries.filter(e => cursorRe.test(e.body)).map(e => e.body)
  const probeText = ['theme = themmey', ...cursorLines].join('\n') + '\n'
  const res = updateGhosttyConfigWithState(probeText, undefined, prev)
  if (res.text === probeText) return { text, slot: res.state }
  const resNoTrail = res.text.replace(/\r?\n$/, '')
  const resLines = resNoTrail === '' ? [] : resNoTrail.split(/\r?\n/)
  for (const key of ['cursor-style', 'cursor-style-blink'] as const) {
    const keyRe = new RegExp(`^[ \\t]*${key}[ \\t]*=`)
    const before = cursorLines.filter(line => keyRe.test(line))
    const after = resLines.filter(line => keyRe.test(line))
    if (before.length === after.length && before.every((line, idx) => line === after[idx])) continue
    if (after.length === 0) {
      entries = entries.filter(e => !keyRe.test(e.body))
      continue
    }
    let replaced = false
    entries = entries.flatMap(e => {
      if (!keyRe.test(e.body)) return [e]
      if (replaced) return []
      replaced = true
      return after.map((line, idx) => ({ body: line, sep: idx === after.length - 1 ? e.sep : eol }))
    })
    if (!replaced) {
      if (entries.length && entries.at(-1)!.sep === '') {
        entries[entries.length - 1] = { ...entries.at(-1)!, sep: eol }
      }
      entries.push(...after.map(line => ({ body: line, sep: eol })))
    }
  }
  return { text: bom + entries.map(e => e.body + e.sep).join(''), slot: res.state }
}

function stateHasTrackedCursor(retroState: RetroState): boolean {
  for (const group of ['wt', 'vscode', 'ghostty'] as const) {
    const slots = retroState[group]
    if (!slots) continue
    for (const slot of Object.values(slots)) {
      if (hasTrackedCursor(group, slot as RetroSlotMap[typeof group])) return true
    }
  }
  return false
}

function isSlotCursorRestoring(slot: unknown): boolean {
  if (!slot || typeof slot !== 'object') return false
  const s = slot as Record<string, unknown>
  if (s.profiles && typeof s.profiles === 'object') {
    return Object.values(s.profiles as Record<string, Record<string, { restoring?: boolean }>>).some(
      p => Boolean(p?.cursorShape?.restoring),
    )
  }
  const vs = normalizeVscodeRetroState(slot as VscodeRetroState | RetroSlot<string>)
  if (vs && (vs.cursorStyle?.restoring || vs.cursorBlinking?.restoring)) return true
  const gh = slot as GhosttyRetroState
  return Boolean(gh.cursorStyle?.restoring || gh.cursorStyleBlink?.restoring)
}

function stateHasRestoringCursor(retroState: RetroState): boolean {
  for (const group of ['wt', 'vscode', 'ghostty'] as const) {
    const slots = retroState[group]
    if (!slots) continue
    for (const slot of Object.values(slots)) {
      if (isSlotCursorRestoring(slot)) return true
    }
  }
  return false
}

function isEmptyOrMissingRetroRaw(raw: string | undefined): boolean {
  if (!raw || !raw.trim()) return true
  try {
    const parsed = JSON.parse(raw) as unknown
    return Boolean(parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Object.keys(parsed as Record<string, unknown>).length === 0)
  } catch {
    return false
  }
}

function resolveLogicalFromLock(path: string, diskRaw: string | undefined, lockRaw: unknown, now = Date.now()): string | undefined {
  if (!isRetroLock(lockRaw)) return diskRaw
  const isActive =
    typeof lockRaw.owner === 'string' &&
    lockRaw.owner.length > 0 &&
    lockRaw.at <= now + 1_000 &&
    now - lockRaw.at < RETRO_LOCK_TTL_MS
  const evicted =
    lockRaw.owner && !isActive
      ? promoteInflights(lockRaw.evictedByPath, lockRaw.inflights, lockRaw.inflight)
      : lockRaw.evictedByPath
  const ev = evicted?.[path]
  if (!ev?.hadLatest) return diskRaw
  if (diskRaw === undefined || Object.values(ev.writers).includes(diskRaw)) return ev.latestText
  return diskRaw
}

async function diskHasRestoringCursor($: EngineInterface, retroPath: string): Promise<boolean> {
  const hasRestoringJson = (txt: string | undefined): boolean => {
    if (!txt) return false
    try {
      const parsed = JSON.parse(txt) as unknown
      return Boolean(parsed && typeof parsed === 'object' && !Array.isArray(parsed) && stateHasRestoringCursor(parsed as RetroState))
    } catch {
      return false
    }
  }
  try {
    const raw = (await $.fs.exists(retroPath)) ? await $.fs.read(retroPath) : undefined
    if (hasRestoringJson(raw)) return true
    if (!isEmptyOrMissingRetroRaw(raw)) return false
    const lockRes = await $.store.get('retroLock', { isVersioned: true })
    const lockVal = lockRes && typeof lockRes === 'object' && 'value' in lockRes ? lockRes.value : lockRes
    return hasRestoringJson(resolveLogicalFromLock(retroPath, raw, lockVal))
  } catch {
    return false
  }
}

async function diskHasTrackedCursorOnError($: EngineInterface, retroPath: string): Promise<boolean> {
  try {
    if (!(await $.fs.exists(retroPath))) return false
    const raw = await $.fs.read(retroPath)
    if (typeof raw !== 'string' || !raw) return false
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false
    return stateHasTrackedCursor(parsed as RetroState)
  } catch {
    return true
  }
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
type RetroBaseline = { hadBaseline?: boolean; baselineText?: string; absentText?: string; onlyIfExists?: boolean; baselineVersion?: number }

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
  preClaimVersion: number
  refresh: () => Promise<void>
  assertHeld: () => Promise<void>
  readProtected: (
    path: string,
    reader: () => Promise<string | undefined>,
    opts?: { onlyIfExists?: boolean; onVersion?: (version: number | undefined) => void },
  ) => Promise<string | undefined>
  fencedWrite: (path: string, text: string, baseline?: RetroBaseline) => Promise<boolean>
  repairWrite: (
    path: string,
    text: string,
    ackIds: string[],
    absentText?: string,
    onlyIfExists?: boolean,
    baselineVersion?: number,
  ) => Promise<boolean>
  ackEvictedWriter: (path: string, writeId: string) => Promise<void>
  ackEvictedWriters: (path: string, writeIds: string[]) => Promise<void>
  release: () => Promise<number | undefined>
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
          const updateOwned = async (
            buildNext: (cur: RetroLock) => RetroLock | null,
            onVersion?: (nextVersion: number) => void,
          ): Promise<boolean> => {
            for (let casAttempt = 0; casAttempt < 16; casAttempt++) {
              const cur = await $.store.get('retroLock', { isVersioned: true })
              if (!isRetroLock(cur.value) || cur.value.owner !== token) return false
              const updated = buildNext(cur.value)
              if (updated === cur.value) {
                onVersion?.(cur.version)
                return true
              }
              const res = await $.store.set('retroLock', updated, { ifVersion: cur.version })
              if (res.isSet) {
                onVersion?.(cur.version + 1)
                return true
              }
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
          const readStatVersion = async (path: string): Promise<number | undefined> => {
            try {
              const st = await $.fs.stat(path)
              return st && typeof st.version === 'number' ? st.version : undefined
            } catch (statErr) {
              if (statErr instanceof TypeError && /\bis not a function\b/i.test(statErr.message)) return undefined
              if (/ENOENT|not found|no such/i.test(String(statErr))) return 0
              throw statErr
            }
          }
          const performReadProtected = async (
            path: string,
            reader: () => Promise<string | undefined>,
            opts?: { onlyIfExists?: boolean; onVersion?: (version: number | undefined) => void },
          ): Promise<string | undefined> => {
            const preVer = opts?.onVersion ? await readStatVersion(path) : undefined
            if (opts?.onlyIfExists && preVer === 0) {
              opts?.onVersion?.(undefined)
              return undefined
            }
            let diskRaw = await reader()
            if (opts?.onlyIfExists && diskRaw === undefined) {
              opts?.onVersion?.(undefined)
              return undefined
            }
            let finalVer = preVer
            const cur = await $.store.get('retroLock', { isVersioned: true })
            const ev = isRetroLock(cur.value) ? cur.value.evictedByPath?.[path] : undefined
            if (!ev) {
              opts?.onVersion?.(finalVer)
              return diskRaw
            }
            const staleSet = new Set(Object.values(ev.writers))
            const needsRepair =
              diskRaw !== undefined
                ? staleSet.has(diskRaw)
                : Boolean(!opts?.onlyIfExists && ev.hadLatest && ev.latestText !== undefined)
            if (needsRepair) {
              if (ev.hadLatest) {
                diskRaw = ev.latestText
                const targetText = ev.latestText ?? ev.absentText
                if (targetText !== undefined) {
                  const rep = await performWrite(path, targetText, {
                    repairAckIds: [],
                    baseline: {
                      absentText: ev.absentText,
                      ...(opts?.onlyIfExists ? { onlyIfExists: true } : {}),
                      ...(preVer !== undefined && preVer > 0 ? { baselineVersion: preVer } : {}),
                    },
                  })
                  if (rep.version !== undefined) finalVer = rep.version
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
            opts?.onVersion?.(finalVer)
            return diskRaw
          }
          const performWrite = async (
            path: string,
            text: string,
            opts?: { baseline?: RetroBaseline; repairAckIds?: string[] },
          ): Promise<{ wrote: boolean; version?: number }> => {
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
            if (effectiveBaseline?.onlyIfExists && !(await $.fs.exists(path))) return { wrote: false }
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

            const clearInflight = async () => {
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
            }

            let onlyIfVersion: number | undefined
            if (effectiveBaseline?.onlyIfExists) {
              if (!(await $.fs.exists(path))) {
                await clearInflight()
                return { wrote: false }
              }
              if (effectiveBaseline.baselineVersion !== undefined) {
                if (effectiveBaseline.baselineVersion <= 0) {
                  await clearInflight()
                  return { wrote: false }
                }
                onlyIfVersion = effectiveBaseline.baselineVersion
              } else {
                const ver = await readStatVersion(path).catch(async statErr => {
                  await clearInflight()
                  throw statErr
                })
                if (ver !== undefined) {
                  if (ver <= 0) {
                    await clearInflight()
                    return { wrote: false }
                  }
                  onlyIfVersion = ver
                }
              }
            }

            let writtenVersion: number | undefined
            try {
              if (onlyIfVersion !== undefined) {
                const wr = await $.fs.write(path, text, { ifVersion: onlyIfVersion })
                if (wr && typeof wr === 'object' && 'isSet' in wr && wr.isSet === false) {
                  await clearInflight()
                  if (await $.fs.exists(path)) throw new Error(`version conflict writing ${path}`)
                  return { wrote: false }
                }
                if (wr && typeof wr === 'object' && 'version' in wr && typeof wr.version === 'number') {
                  writtenVersion = wr.version
                }
              } else {
                await $.fs.write(path, text)
              }
            } catch (writeErr) {
              await clearInflight()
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
            if (finished) return { wrote: true, version: writtenVersion }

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
                    const onlyIfExists = effectiveBaseline?.onlyIfExists
                    const healVer = onlyIfExists ? await readStatVersion(path) : undefined
                    const diskNow = healVer === 0 ? undefined : await readOr($, path)
                    const shouldRestore =
                      !(onlyIfExists && diskNow === undefined) &&
                      ev.hadLatest &&
                      (diskNow === undefined || diskNow === text || Object.values(ev.writers).includes(diskNow))
                    const targetText = ev.latestText ?? ev.absentText
                    if (shouldRestore && targetText !== undefined && diskNow !== targetText) {
                      const repaired = await healLock.repairWrite(path, targetText, presentIds, ev.absentText, onlyIfExists, healVer)
                      if (!repaired) await healLock.ackEvictedWriters(path, presentIds)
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
            preClaimVersion: held.version,
            refresh: async () => {
              try {
                await updateOwned(cur => ({ ...cur, owner: token, at: Date.now() }))
              } catch {}
            },
            assertHeld,
            readProtected: performReadProtected,
            fencedWrite: async (path, text, baseline) => (await performWrite(path, text, { baseline })).wrote,
            repairWrite: async (path, text, ackIds, absentText, onlyIfExists, baselineVersion) =>
              (await performWrite(path, text, {
                repairAckIds: ackIds,
                ...(absentText !== undefined || onlyIfExists || baselineVersion !== undefined
                  ? {
                      baseline: {
                        ...(absentText !== undefined ? { absentText } : {}),
                        ...(onlyIfExists ? { onlyIfExists: true } : {}),
                        ...(baselineVersion !== undefined ? { baselineVersion } : {}),
                      },
                    }
                  : {}),
              })).wrote,
            ackEvictedWriter,
            ackEvictedWriters,
            release: async () => {
              let releasedVersion: number | undefined
              try {
                await updateOwned(cur => {
                  const remaining = promoteInflights(cur.evictedByPath, cur.inflights, cur.inflight)
                  return remaining ? { owner: null, at: 0, evictedByPath: remaining } : null
                }, nextVer => {
                  releasedVersion = nextVer
                })
              } catch {}
              return releasedVersion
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
export async function withRetroState<T>(
  $: EngineInterface,
  retroPath: string,
  fn: (ctx: {
    state: RetroState
    rawState: string | undefined
    preClaimVersion: number
    save: (next: RetroState) => Promise<void>
    assertHeld: () => Promise<void>
    readProtected: (
      path: string,
      reader: () => Promise<string | undefined>,
      opts?: { onlyIfExists?: boolean; onVersion?: (version: number | undefined) => void },
    ) => Promise<string | undefined>
    fencedWrite: (path: string, text: string, baseline?: RetroBaseline) => Promise<boolean>
  }) => Promise<T>,
  opts?: {
    canProceed?: (info: {
      preClaimVersion: number
      readNoRepair: () => Promise<string | undefined>
      readEffectiveNoRepair: () => Promise<string | undefined>
    }) => Promise<boolean>
    abortedValue?: T
    beforeRelease?: (hadError: boolean) => Promise<void>
    onRelease?: (info: { rawState: string | undefined; postReleaseVersion: number | undefined }) => void
  },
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
    let currentRaw: string | undefined
    let postReleaseVersion: number | undefined
    let aborted = false
    try {
      lock = await acquireRetroLock($)
      if (opts?.canProceed) {
        const readNoRepair = async () => ((await $.fs.exists(retroPath)) ? $.fs.read(retroPath) : undefined)
        const allow = await opts.canProceed({
          preClaimVersion: lock.preClaimVersion,
          readNoRepair,
          readEffectiveNoRepair: async () => {
            const raw = await readNoRepair()
            if (!isEmptyOrMissingRetroRaw(raw)) return raw
            const curLock = await $.store.get('retroLock', { isVersioned: true }).catch(() => undefined)
            const lockVal = curLock && typeof curLock === 'object' && 'value' in curLock ? curLock.value : curLock
            return resolveLogicalFromLock(retroPath, raw, lockVal)
          },
        })
        if (!allow) {
          aborted = true
          result = opts.abortedValue as T
          hasResult = true
        }
      }
      if (!aborted) {
        currentRaw = await lock.readProtected(retroPath, async () =>
          (await $.fs.exists(retroPath)) ? $.fs.read(retroPath) : undefined,
        )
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
        const readProtected: RetroLockHandle['readProtected'] = (path, reader, readOpts) => lock!.readProtected(path, reader, readOpts)
        const fencedWrite: RetroLockHandle['fencedWrite'] = (path, text, baseline) => lock!.fencedWrite(path, text, baseline)
        const save = async (next: RetroState) => {
          if (Object.keys(next).length === 0 && !wrote) return
          const text = JSON.stringify(next, null, 2) + '\n'
          await lock!.fencedWrite(retroPath, text, { hadBaseline: true, baselineText: currentRaw, absentText: '{}\n' })
          currentRaw = text
          wrote = true
        }
        result = await fn({ state, rawState: currentRaw, preClaimVersion: lock.preClaimVersion, save, assertHeld, readProtected, fencedWrite })
        hasResult = true
        if (opts?.beforeRelease) {
          try {
            await opts.beforeRelease(false)
          } catch {}
        }
      }
    } catch (error) {
      if (lock) {
        if (!aborted && opts?.beforeRelease) {
          try {
            await opts.beforeRelease(true)
          } catch {}
        }
        postReleaseVersion = await lock.release()
        lock = undefined
        if (!aborted) opts?.onRelease?.({ rawState: currentRaw, postReleaseVersion })
      }
      rejectOut(error)
    } finally {
      if (lock) postReleaseVersion = await lock.release()
    }
    if (hasResult) {
      if (!aborted) opts?.onRelease?.({ rawState: currentRaw, postReleaseVersion })
      resolveOut(result)
    }
  }).catch(rejectOut) // An error during release must not block the next queued apply.
  return out
}

async function willFlipBrightness($: EngineInterface, theme: Theme): Promise<boolean> {
  const shown = await read($, outside)
  const was = ordered().find(t => t.slug === shown)
  return was ? was.dark !== theme.dark : !theme.dark
}

async function askBrightnessFlip($: EngineInterface): Promise<boolean> {
  let answer = ''
  try {
    answer = await $.ui.ask(FLIP_QUESTION, { header: 'Terminals', options: [FLIP_YES, FLIP_NO] })
  } catch {
    // Dismissed, or no one to ask: the terminals stay as they are.
  }
  return answer === FLIP_YES
}

async function shouldPromptFont(
  $: EngineInterface,
  theme: Theme,
  windowsFont: boolean,
  skipFontPrompt: boolean,
): Promise<boolean> {
  if (skipFontPrompt || !windowsFont || !isOsTheme(theme)) return false
  return (await $.store.get('fontPromptDontAsk')) !== true
}

async function maybePromptRetroFont(
  $: EngineInterface,
  root: string,
  theme: Theme,
): Promise<{ inv?: FontInventory }> {
  const dirs = await resolveFontDirs($, root)
  const inv = await detectFontInventory($, dirs, true)
  const status = resolveThemeFontStatus(theme, inv)
  if (status.status !== 'missing') return { inv }
  const options = FONT_PROMPT_OPTIONS(status.targetFont, theme.label)
  const question = `${status.targetFont} is not installed for ${theme.label}. Install it to your user fonts folder? (Using ${status.activeFallback.face} as fallback.)`
  let answer = ''
  try {
    answer = await $.ui.ask(question, { header: 'Retro Font', options: [...options] })
  } catch {
    return { inv }
  }
  if (answer === options[0] && status.targetFontId) {
    try {
      await installFonts($, root, [status.targetFontId])
    } catch {
      // Fall back cleanly if installation cannot proceed.
    }
    clearPickerInv()
    invalidateFontInventoryCache()
    return {}
  }
  if (answer === options[1]) {
    try {
      await installFonts($, root, BUNDLED_FONTS.map(f => f.id))
    } catch {
      // Fall back cleanly if installation cannot proceed.
    }
    clearPickerInv()
    invalidateFontInventoryCache()
    return {}
  }
  if (answer === options[3]) {
    await setFontPromptDontAsk($, true)
  }
  return { inv }
}

/**
 * The terminals are shared by every Claude Code window, and each window keeps its own theme until it restarts.
 * Live picker try-ons, picker keeps, and Esc undo switch terminals between dark and light directly;
 * direct non-picker commands that flip brightness ask first.
 */
async function applyOutsideAsked(
  $: EngineInterface,
  root: string,
  theme: Theme,
  quiet: boolean,
  made: Set<string> | undefined,
  winFontAtApply?: boolean,
  askFlip = !quiet,
  skipFontPrompt = quiet,
  codexMode: CodexSyncMode = quiet ? 'theme-only' : 'full',
  moved?: () => boolean,
): Promise<{ notes: string[]; didRun: boolean; appliedFont: boolean }> {
  if (askFlip && !quiet && (await willFlipBrightness($, theme))) {
    if (!(await askBrightnessFlip($))) {
      await finishCut($, made)
      return { notes: ['terminals kept their colors'], didRun: false, appliedFont: false }
    }
  }
  const effectiveWinFont = winFontAtApply ?? ((await $.store.get('windowsFont')) !== false)
  let prefetchedInv: FontInventory | undefined
  pendingColdFontSync = undefined
  if (!quiet && (await shouldPromptFont($, theme, effectiveWinFont, skipFontPrompt))) {
    prefetchedInv = (await maybePromptRetroFont($, root, theme)).inv
  } else if (quiet && isOsTheme(theme) && effectiveWinFont) {
    const curTryOn = tryOn
    const coldGen = pickerInvGen
    const dirs = await resolveFontDirs($, root)
    const dirsKey = pickerInvKey(dirs)
    try {
      prefetchedInv = await getPickerFontInventory($, dirs, false)
    } catch {}
    if (!prefetchedInv && pickerInvGen === coldGen && pickerInv?.key === dirsKey) {
      prefetchedInv = pickerInv.inv
    }
    if (!prefetchedInv) {
      let hostPlatform: 'windows' | 'macos' | 'linux' = 'linux'
      if (dirs.appData || dirs.local) hostPlatform = 'windows'
      else {
        try {
          if (await $.fs.exists(dirs.appSupport)) hostPlatform = 'macos'
        } catch {}
      }
      if (pickerInvGen === coldGen && pickerInv?.key === dirsKey) {
        prefetchedInv = pickerInv.inv
      } else {
        if (pickerInvGen === coldGen && pickerColdProbe?.gen === coldGen && pickerColdProbe.key === dirsKey && pick) {
          const expectedSlug = theme.slug
          pendingColdFontSync = (inv, resolvedGen) => {
            if (resolvedGen !== coldGen || curTryOn !== tryOn || !pick) return
            if (resolveThemeFontStatus(theme, inv).status === 'missing') return
            void queue(async () => {
              const stillValid = () => curTryOn === tryOn && Boolean(pick) && pickerInvGen === resolvedGen
              if (!stillValid()) return
              const curRoot = await home($)
              if (!curRoot || !stillValid()) return
              const curTheme = findTheme(await read($, outside))
              if (!stillValid() || !curTheme || curTheme.slug !== expectedSlug || !isOsTheme(curTheme)) return
              const winFont = (await $.store.get('windowsFont')) !== false
              if (!stillValid() || !winFont) return
              const curDirs = await resolveFontDirs($, curRoot)
              if (!stillValid()) return
              const curInv = await getPickerFontInventory($, curDirs, false)
              if (!stillValid() || !curInv || resolveThemeFontStatus(curTheme, curInv).status === 'missing') return
              const res = await applyOutside($, curRoot, curTheme, made, false, winFont, undefined, curInv, 'skip')
              if (!stillValid()) return
              const curSlug = await read($, current)
              if (stillValid() && curTheme.slug === curSlug) {
                await update($, appliedFont, was => (stillValid() ? res.appliedFont : was))
              }
            }).catch(() => {})
          }
        }
        prefetchedInv = { platform: hostPlatform, installed: new Set() }
      }
    }
  }
  await update($, outside, () => theme.slug)
  const res = await applyOutside($, root, theme, made, !quiet, effectiveWinFont, undefined, prefetchedInv, codexMode, moved)
  return { ...res, didRun: true }
}

/** Detects the host platform and installed optional retro TrueType fonts for an OS theme. */
async function detectRetroFont(
  $: EngineInterface,
  theme: Theme,
  dirs: FontDirs,
  fresh = false,
  prefetchedInv?: FontInventory,
): Promise<RetroFontSpec> {
  const inv = prefetchedInv ?? (await detectFontInventory($, dirs, fresh))
  return retroFontOf(theme, inv)
}

/**
 * What Claude Code's own theme setting does not reach: every terminal and editor, the accent file and the status
 * lines. No two apps share a file, so the apps are written together: a pick costs the time of the slowest one, not
 * the sum. The notes keep the order of the list. wait: false is a try-on, which does not wait for Orca's CLI.
 * moved: a try-on whose highlight may move on. Its other apps start after Herdr shows the theme, and only if it is
 * still wanted.
 */
async function applyOutside(
  $: EngineInterface,
  root: string,
  theme: Theme,
  made: Set<string> | undefined,
  wait = true,
  winFontAtApply?: boolean,
  recoveryFence?: { pending?: PendingCursorRestore },
  prefetchedInv?: FontInventory,
  codexMode: CodexSyncMode = wait ? 'full' : 'theme-only',
  moved?: () => boolean,
): Promise<{ notes: string[]; appliedFont: boolean; superseded?: boolean }> {
  const local = fsPath((await $.env.get('LOCALAPPDATA')) || '')
  const appData = fsPath((await $.env.get('APPDATA')) || '')
  const xdgConfig = fsPath((await $.env.get('XDG_CONFIG_HOME')) || `${root}/.config`)
  const xdgData = fsPath((await $.env.get('XDG_DATA_HOME')) || `${root}/.local/share`)
  const appSupport = `${root}/Library/Application Support`

  const windowsFont = winFontAtApply ?? ((await $.store.get('windowsFont')) !== false)
  const wantRetroFont = isOsTheme(theme) && windowsFont
    ? await detectRetroFont($, theme, { root, local, appData, xdgData, appSupport }, wait, prefetchedInv)
    : undefined
  const wantRetroMetrics = wantRetroFont
    ? retroMetricsOf(wantRetroFont, { themeSlug: theme.slug })
    : undefined
  const retroThemeOpts = isOsTheme(theme)
    ? (wantRetroFont ? { font: wantRetroFont, metrics: wantRetroMetrics } : {})
    : undefined
  const retroPath = `${root}/.claude/themmey/retro-state.json`
  const livePath = `${root}/.claude/themes/${LIVE_SLUG}.json`
  let fontDegraded = false
  let restoreFailed = false
  let cursorRestoreFailed = false
  let superseded = false
  const restoringOnly = Boolean(recoveryFence && (recoveryFence.pending ? recoveryFence.pending.restoringOnly : true))
  let capturedLiveUnderLock: string | undefined
  let releasedSnapshot: { retroRaw: string | undefined; lockVersion: number | undefined; hadError: boolean } | undefined

  const reload = async (signal: string, name: string) => {
    try {
      await $.process.run(['pkill', signal, '-x', name], { timeoutMs: 1000 })
    } catch {
      // A stopped terminal has no process to reload.
    }
  }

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
    rawPrev: unknown
    prev: RetroSlotMap[RetroSlotGroup] | undefined
    hadFont: boolean
    hadCursor: boolean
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
    if (group === 'vscode') {
      const vsSlot = normalizeVscodeRetroState(slot as VscodeRetroState | RetroSlot<string>)
      return Boolean(vsSlot && (vsSlot.fontFamily || vsSlot.fontWeight || vsSlot.fontWeightBold || vsSlot.lineHeight))
    }
    if (group === 'ghostty') {
      const ghSlot = slot as GhosttyRetroState
      return Boolean(ghSlot.fontFamily || ghSlot.adjustCellHeight)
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

  // The apps a try-on left are written now, also by an apply that would skip the unchanged ones.
  if (cutShort && (codexMode === 'skip' || codexMode === 'agy-only') && !recoveryFence) codexMode = 'theme-only'
  let cut = false
  const givesUp = () => {
    if (!moved?.()) return false
    cut = cutShort = true
    return true
  }
  let herdrShown!: () => void
  const herdrGate = new Promise<void>(resolve => {
    herdrShown = resolve
  })

  let resolveOrcaGate!: (offlineSynced: boolean) => void
  const orcaGate = new Promise<boolean>(resolve => {
    resolveOrcaGate = resolve
  })

  // Run all retro-capable app syncs (WT, VS Code IDEs, Warp, Herdr, Ghostty, Orca) under a single journal lock so reads, pre-save, writes, and rollbacks stay serialized against overlapping apply/follow calls.
  const retroApps = async (notes: Notes) => {
    let orcaOfflineDone = false
    try {
      await withRetroState(
        $,
        retroPath,
        async ({ state, save, assertHeld, readProtected, fencedWrite }) => {
          const baselineVersions = new Map<string, number>()
          const trackBaselineVersion = (path: string) => (v: number | undefined) => {
            if (v !== undefined) baselineVersions.set(path, v)
            else baselineVersions.delete(path)
          }
          const readAppConfig = (path: string) =>
            readProtected(
              path,
              () => readConfig(path),
              restoringOnly ? { onlyIfExists: true, onVersion: trackBaselineVersion(path) } : undefined,
            )
        const writeAppConfig = async (
          path: string,
          section: BackupSection,
          name: string,
          old: string | undefined,
          next: string,
          absentText?: string,
          onlyIfExists = false,
        ): Promise<boolean> => {
          if (onlyIfExists && !(await $.fs.exists(path))) return false
          if (old !== undefined && next !== old) await backup($, root, section, name, old, made, path)
          if (onlyIfExists && !(await $.fs.exists(path))) return false
          const baselineVersion = onlyIfExists ? baselineVersions.get(path) : undefined
          return fencedWrite(path, next, {
            hadBaseline: true,
            baselineText: old,
            absentText,
            onlyIfExists,
            ...(baselineVersion !== undefined ? { baselineVersion } : {}),
          })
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
        let ghosttyWritten = false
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
        const rawPrev = state[group]?.[path]
        const prev = (group === 'vscode'
          ? normalizeVscodeRetroState(rawPrev as VscodeRetroState | RetroSlot<string> | undefined)
          : rawPrev) as RetroSlotMap[K] | undefined
        const split = restoringOnly ? splitRestoringCursorSlot(group, prev) : undefined
        const effectivePrev = restoringOnly ? split?.restoring : prev
        const preserved = restoringOnly ? split?.preserved : undefined
        if (restoringOnly && !effectivePrev) return
        const next = compute(oldText, effectivePrev, applying)
        const nextActiveSlot = nonEmptySlot(next.slot)
        const nextSlot = restoringOnly ? mergePreservedRetroSlot(group, nextActiveSlot, preserved) : nextActiveSlot
        const fallbackText =
          restoringOnly
            ? (oldText ?? '')
            : compute(oldText, undefined, false).text
        plans.push({
          group,
          path,
          label,
          applying,
          rawPrev,
          prev,
          hadFont: hasTrackedFont(group, effectivePrev),
          hadCursor: hasTrackedCursor(group, effectivePrev),
          nextText: next.text,
          fallbackText,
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
          if (restoringOnly && !splitRestoringCursorSlot('wt', state.wt?.[wtPath])?.restoring) return
          const wtText = await readProtected(
            wtPath,
            () => readOr($, wtPath),
            restoringOnly ? { onlyIfExists: true, onVersion: trackBaselineVersion(wtPath) } : undefined,
          )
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
              Boolean(isOsTheme(theme)),
              wtText,
              (text, prev, useRetro) => {
                if (restoringOnly && text) {
                  const targetKeys = new Set(Object.keys((prev as WtRetroState | undefined)?.profiles ?? {}))
                  const oldWt = JSON.parse(text) as Record<string, unknown> & { profiles?: { list?: Array<Record<string, unknown>>; [k: string]: unknown } }
                  const oldList = Array.isArray(oldWt.profiles?.list) ? oldWt.profiles!.list : []
                  const probeWt = {
                    ...oldWt,
                    profiles: {
                      ...(oldWt.profiles && typeof oldWt.profiles === 'object' ? oldWt.profiles : {}),
                      list: [...oldList, { guid: '__themmey_restore_probe__' }],
                    },
                  }
                  const updated = updateWtSettingsWithState(
                    JSON.stringify(probeWt),
                    toWtScheme(theme),
                    '__themmey_restore_probe__',
                    prev ? { state: prev } : undefined,
                  )
                  const restoredWt = JSON.parse(updated.text) as { profiles?: { list?: Array<Record<string, unknown>> } }
                  const restoredList = restoredWt.profiles?.list ?? []
                  let anyCursorChanged = false
                  for (const oldProf of oldList) {
                    const key = wtProfileIdKey(oldProf)
                    if (!targetKeys.has(key)) continue
                    const match = restoredList.find(p => wtProfileIdKey(p) === key)
                    if (!match) continue
                    if (Object.hasOwn(match, 'cursorShape')) {
                      if (!Object.hasOwn(oldProf, 'cursorShape') || oldProf.cursorShape !== match.cursorShape) {
                        oldProf.cursorShape = match.cursorShape
                        anyCursorChanged = true
                      }
                    } else if (Object.hasOwn(oldProf, 'cursorShape')) {
                      delete oldProf.cursorShape
                      anyCursorChanged = true
                    }
                  }
                  if (!anyCursorChanged) return { text, slot: updated.state }
                  const eol = /\r\n/.test(text) ? '\r\n' : '\n'
                  const trailing = /\n$/.test(text) ? eol : ''
                  const body = JSON.stringify(oldWt, null, 4).replace(/\n/g, eol) + trailing
                  return { text: body, slot: updated.state }
                }
                const updated = updateWtSettingsWithState(
                  text!,
                  toWtScheme(theme),
                  wtProfileId,
                  useRetro ? { theme, windowsFont, font: wantRetroFont, state: prev } : prev ? { state: prev } : undefined,
                )
                return { text: updated.text, slot: updated.state }
              },
              async text => {
                if (restoringOnly && (text === wtText || !(await $.fs.exists(wtPath)))) return
                await backup($, root, 'wtSettings', 'wt-settings.json', wtText, made, wtPath)
                if (restoringOnly && !(await $.fs.exists(wtPath))) return
                const baselineVersion = restoringOnly ? baselineVersions.get(wtPath) : undefined
                await fencedWrite(wtPath, text, {
                  hadBaseline: true,
                  baselineText: wtText,
                  onlyIfExists: restoringOnly,
                  ...(baselineVersion !== undefined ? { baselineVersion } : {}),
                })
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
              if (restoringOnly && !splitRestoringCursorSlot('vscode', normalizeVscodeRetroState(state.vscode?.[path]))?.restoring) return
              const oldText = await readAppConfig(path)
              if (oldText === undefined && !(await $.fs.exists(dir))) return
              addPlan(
                'vscode',
                path,
                ide.label,
                Boolean(isOsTheme(theme)),
                oldText,
                (text, prev, useRetro) =>
                  restoringOnly
                    ? patchVscodeCursorOnly(text, prev, theme)
                    : updateVscodeSettingsWithState(
                        text,
                        useRetro || prev ? theme : { ...theme, os: undefined, windows: undefined },
                        useRetro
                          ? { retroFont: wantRetroFont, metrics: wantRetroMetrics, windowsFont: Boolean(wantRetroFont), slot: prev }
                          : prev
                            ? { slot: prev }
                            : undefined,
                      ),
                async text => {
                  if (restoringOnly && oldText === undefined) return
                  if (text !== oldText) await writeAppConfig(path, 'vscodeSettings', `${ide.slug}-settings.json`, oldText, text, '{}\n', restoringOnly)
                },
                () => notes.push(`${ide.label} theme`),
              )
            })
          }
        }))
      }

      const planWarp = async () => {
        if (restoringOnly) return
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
        if (restoringOnly) return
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
            const renderPref = manageRender ? (normalizeHerdrRenderMode(await $.store.get('herdrRender')) ?? 'auto') : 'auto'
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
                  const renderWant = herdrRenderTarget(theme, useRetro ? wantRetroFont : undefined, shimInstalled, renderPref)
                  const renderRes = renderWant || prev?.antialiasingMode || prev?.renderFont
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
                    absentText: DEFAULT_HERDR_RENDER,
                  })
                  wroteRender = true
                }
                try {
                  await writeAppConfig(path, 'herdrSettings', 'settings.json', oldText, text, '{}\n')
                } catch (error) {
                  if (wroteRender) {
                    try {
                      await fencedWrite(renderPath, oldRender ?? DEFAULT_HERDR_RENDER, {
                        hadBaseline: true,
                        baselineText: nextRenderText,
                        absentText: DEFAULT_HERDR_RENDER,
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

      const planGhostty = async () => {
        if (appData) return
        for (const dir of new Set([`${xdgConfig}/ghostty`, `${appSupport}/com.mitchellh.ghostty`])) {
          await attempt(notes, 'Ghostty', async () => {
            const path = `${dir}/config`
            if (restoringOnly && !splitRestoringCursorSlot('ghostty', state.ghostty?.[path])?.restoring) return
            const oldText = await readAppConfig(path)
            if (oldText === undefined && !(await $.fs.exists(dir))) return
            const themePath = `${dir}/themes/${GHOSTTY_THEME}`
            const oldTheme = restoringOnly ? undefined : await readAppConfig(themePath)
            addPlan(
              'ghostty',
              path,
              'Ghostty',
              Boolean(isOsTheme(theme)),
              oldText,
              (text, prev, useRetro) => {
                if (restoringOnly) return patchGhosttyCursorOnly(text, prev)
                const res = updateGhosttyConfigWithState(
                  text,
                  useRetro
                    ? { theme, windowsFont: Boolean(wantRetroFont), font: wantRetroFont, metrics: wantRetroMetrics }
                    : undefined,
                  prev,
                )
                return { text: res.text, slot: res.state }
              },
              async text => {
                if (!restoringOnly) {
                  await fencedWrite(themePath, toGhosttyTheme(theme), {
                    hadBaseline: true,
                    baselineText: oldTheme,
                    absentText: '',
                  })
                }
                if (text !== oldText && !(restoringOnly && (oldText === undefined || !(await $.fs.exists(path))))) {
                  const wrote = await writeAppConfig(path, 'ghosttyConfig', 'config', oldText, text, '', restoringOnly)
                  if (wrote) ghosttyWritten = true
                } else if (!restoringOnly) {
                  ghosttyWritten = true
                }
              },
            )
          })
        }
      }

      const planOrca = async () => {
        if (!wait || restoringOnly) return
        const [explicitUserDataPath, explicitUserData] = await Promise.all([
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
        // An offline write needs a profile. Skip installation discovery on hosts without one.
        const profileFiles = [
          'orca-profile-index.json',
          'orca-profile-index.json.bak',
          'profiles/local-default/profile-state.db',
        ]
        const profilesFound = await Promise.all(profileFiles.map(path => safeExists(`${orcaDataDir}/${path}`)))
        if (!profilesFound.some(Boolean)) return
        const cli = await orcaCli($)
        const orcaAppDir = await resolveOrcaAppDir($, cli, { local, appData })
        const shimInstalled = Boolean(orcaAppDir && (await safeExists(`${orcaAppDir}/dwrite.dll`)))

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

          const nextAppearance = toOrcaAppearanceSnapshot(theme, readRes.appearanceJson)
          addPlan(
            'orca',
            dbKey,
            'Orca',
            isOsTheme(theme),
            readRes.settingsJson,
            (text, prev, useRetro) => {
              const res = updateOrcaSettings(text, {
                theme,
                applyRetro: useRetro,
                windowsFont: useRetro && Boolean(wantRetroFont),
                state: prev,
                ...(useRetro && wantRetroFont ? { font: wantRetroFont } : {}),
                wtPointSize,
                shimInstalled,
                applyPalette: true,
              })
              if (prev === prevOrca && useRetro === isOsTheme(theme)) {
                orcaFontUserOwned = Boolean(res.state.terminalFontFamily?.userOwned)
              }
              return { text: res.text, slot: res.state }
            },
            async (text) => {
              if (cli) await orcaDir($)
              if (text === readRes!.settingsJson && nextAppearance === readRes!.appearanceJson) return
              const payloadPath = `${root}/.claude/themmey/.orca-write-${Date.now()}-${Math.random().toString(36).slice(2)}.json`
              await assertHeld()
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
              ).finally(() => $.fs.remove(payloadPath).catch(() => {}))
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

        if (!orcaOfflineReady) orcaWriteBlocked = true

        if (orcaAppDir) {
          const renderPath = `${orcaAppDir}/render.json`
          const oldRender = await readAppConfig(renderPath)
          const prevRender = state.orcaRender?.[renderPath]
          const manageOrcaRender = shimInstalled || oldRender !== undefined || Boolean(prevRender?.antialiasingMode || prevRender?.renderFont)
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
      await allDone([planIdes(), planWarp(), planHerdr(), planGhostty(), planOrca()])

      // A try-on shows in Herdr first. The sort is stable: the other apps keep their order.
      if (moved) plans.sort((a, b) => Number(b.group === 'herdr') - Number(a.group === 'herdr'))

      let preState: RetroState = state
      let anyPreChanged = false
      const stagedByPlan = plans.map(plan => mergeRestoring(plan.prev, plan.nextSlot))
      for (let i = 0; i < plans.length; i++) {
        const plan = plans[i]!
        const staged = stagedByPlan[i]
        if (JSON.stringify(staged) !== JSON.stringify(plan.rawPrev)) {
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
        if (plan.group !== 'herdr') {
          herdrShown()
          // Only a plain color write can be left to the next try-on: a tracked font or cursor change is finished here.
          if (!plan.slotChanged && JSON.stringify(staged) === JSON.stringify(plan.nextSlot) && givesUp()) continue
        }
        const degraded = saveDegraded && plan.slotChanged
        if (degraded) {
          if (wantRetroFont && !plan.hadFont) fontDegraded = true
          if (plan.hadFont && !wantRetroFont) restoreFailed = true
          if (plan.hadCursor && !isOsTheme(theme)) cursorRestoreFailed = true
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
          if (plan.hadCursor && !isOsTheme(theme)) cursorRestoreFailed = true
          const fallbackSlot =
            error && typeof error === 'object' && 'rollbackSlot' in error
              ? (error as { rollbackSlot?: RetroSlotMap[RetroSlotGroup] }).rollbackSlot
              : !plan.applying && plan.hadCursor
                ? staged
                : plan.prev
          if (!saveDegraded && JSON.stringify(staged) !== JSON.stringify(fallbackSlot)) {
            postState = setRetroSlot(postState, plan.group, plan.path, fallbackSlot as never)
            anyPostChanged = true
          }
          if (plan.onError) plan.onError(error)
          else notes.push(`${plan.label} skipped (${String(error).slice(0, 80)})`)
        }
      }

      let savedPost = true
      if (anyPostChanged) {
        try {
          await save(postState)
        } catch {
          savedPost = false
        }
      }
      const effectiveState = savedPost ? postState : (saveDegraded ? state : preState)
      const unresolvedCursor =
        restoringOnly
          ? stateHasRestoringCursor(effectiveState)
          : stateHasTrackedCursor(effectiveState)
      if (!isOsTheme(theme) && unresolvedCursor) cursorRestoreFailed = true
      if (ghosttyWritten) {
        await reload('-USR2', 'ghostty')
        notes.push('Ghostty theme')
      }
      if (wtWritten) notes.push('Windows Terminal scheme')
      else if (!wtFound) notes.push('Windows Terminal not found, skipped')
      },
      {
        beforeRelease: async hadError => {
          if (hadError || cursorRestoreFailed) capturedLiveUnderLock = await readOr($, livePath)
        },
        canProceed: recoveryFence
          ? async ({ preClaimVersion, readEffectiveNoRepair }) => {
              const curLive = await readOr($, livePath)
              const liveThemeNow = findTheme(slugOfLiveTheme(curLive))
              if (recoveryFence.pending) {
                const p = recoveryFence.pending
                const supersededByLock = p.lockVersion !== undefined && preClaimVersion !== p.lockVersion
                const supersededByLive =
              p.liveRaw !== undefined &&
              curLive !== p.liveRaw &&
              Boolean(liveThemeNow && isOsTheme(liveThemeNow))
                if (supersededByLock || supersededByLive) {
                  superseded = true
                  return false
                }
                const rawOnDisk = await readEffectiveNoRepair()
                let parsed: RetroState = {}
                if (rawOnDisk) {
                  try {
                    const obj = JSON.parse(rawOnDisk) as unknown
                    if (obj && typeof obj === 'object' && !Array.isArray(obj)) parsed = obj as RetroState
                  } catch {}
                }
                const supersededByJournal =
                  rawOnDisk !== undefined &&
                  (p.restoringOnly || (p.retroRaw !== undefined && rawOnDisk !== p.retroRaw)) &&
                  (p.restoringOnly
                    ? !stateHasRestoringCursor(parsed)
                    : stateHasTrackedCursor(parsed) && !stateHasRestoringCursor(parsed))
                if (supersededByJournal) {
                  superseded = true
                  return false
                }
                return true
              }
              try {
                const rawOnDisk = await readEffectiveNoRepair()
                if (!rawOnDisk) {
                  superseded = true
                  return false
                }
                const obj = JSON.parse(rawOnDisk) as unknown
                if (!obj || typeof obj !== 'object' || Array.isArray(obj) || !stateHasRestoringCursor(obj as RetroState)) {
                  superseded = true
                  return false
                }
                return true
              } catch {
                superseded = true
                return false
              }
            }
          : undefined,
        onRelease: ({ rawState, postReleaseVersion }) => {
          const snap = {
            retroRaw: rawState,
            lockVersion: postReleaseVersion ?? -1,
            hadError: false,
          }
          releasedSnapshot = snap
          if (!superseded) {
            lastKnownRetro = {
              retroPath,
              retroRaw: rawState,
              livePath,
              liveRaw: undefined,
              lockVersion: postReleaseVersion ?? -1,
            }
          }
        },
      })
    } catch (error) {
      if (wantRetroFont) fontDegraded = true
      if (!isOsTheme(theme)) {
        if (releasedSnapshot !== undefined) {
          if (pendingCursorRestore || (await diskHasTrackedCursorOnError($, retroPath))) {
            cursorRestoreFailed = true
          }
        } else {
          const provenance =
            (lastKnownRetro?.retroPath === retroPath ? lastKnownRetro : undefined) ??
            (pick?.openedRetro?.retroPath === retroPath ? pick.openedRetro : undefined)
          const hadTrackedProvenance = (() => {
            if (!provenance?.retroRaw) return false
            try {
              const parsed = JSON.parse(provenance.retroRaw) as unknown
              return Boolean(
                parsed &&
                typeof parsed === 'object' &&
                !Array.isArray(parsed) &&
                stateHasTrackedCursor(parsed as RetroState),
              )
            } catch {
              return false
            }
          })()
          if (pendingCursorRestore || hadTrackedProvenance) {
            cursorRestoreFailed = true
          }
        }
      }
      notes.push(`retro settings skipped (${String(error).slice(0, 80)})`)
    } finally {
      herdrShown()
      resolveOrcaGate(orcaOfflineDone)
    }
  }

  // Kitty and iTerm2: macOS and Linux only.
  const kitty = async (notes: Notes) => {
    if (appData) return
    await attempt(notes, 'Kitty', async () => {
      const dir = fsPath((await $.env.get('KITTY_CONFIG_DIRECTORY')) || `${xdgConfig}/kitty`)
      const path = `${dir}/kitty.conf`
      const old = await readConfig(path)
      if (old === undefined && !(await $.fs.exists(dir))) return
      await $.fs.write(`${dir}/${KITTY_THEME_FILE}`, toKittyTheme(theme, retroThemeOpts))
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
      await writeConfig(path, 'itermProfile', 'themmey.json', await readConfig(path), toItermDynamicProfile(theme, retroThemeOpts))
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
      await $.fs.write(importPath, toAlacrittyTheme(theme, retroThemeOpts))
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
    if (wait && await orcaGate) return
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

  // 6. Antigravity CLI (agy): status line colors, live native theme (v1.6.0+), and settings.json.
  const agy = async (notes: Notes) => {
    if (codexMode === 'skip') return
    notes.push(...(await syncAgy($, root, theme, made, codexMode === 'full')))
  }

  // 7. DeepSeek Harness (dsh-tui): custom theme (`~/.dsh-tui/themes/themmey.json`) and theme.json when dsh-tui exists.
  const dsh = async (notes: Notes) => void notes.push(...(await syncDsh($, root, theme, made)))

  // 8. Codex CLI: live TextMate theme (`themes/themmey.tmTheme`) and `[tui].theme = "themmey"` when Codex config.toml exists.
  const codex = async (notes: Notes) => {
    if (codexMode === 'skip' || codexMode === 'agy-only') return
    notes.push(...(await syncCodex($, root, theme, made, codexMode === 'full')))
  }

  const mcode = async (notes: Notes) => {
    if (codexMode === 'skip' || codexMode === 'agy-only') return
    notes.push(...(await syncMcode($, root, theme, made, codexMode === 'full')))
  }

  const apps = recoveryFence ? [retroApps] : [retroApps, kitty, iterm, alacritty, herdrTerminal, orca, accent, statusLine, agy, dsh, codex, mcode]
  const written = await allDone(apps.map(async app => {
    const notes: Notes = []
    if (moved && app !== retroApps && app !== herdrTerminal) {
      await herdrGate
      if (givesUp()) return notes
    }
    await app(notes)
    return notes
  }))
  if (!recoveryFence && !cut && codexMode !== 'skip' && codexMode !== 'agy-only') cutShort = false
  if (superseded) {
    pendingCursorRestore = undefined
    return { notes: [], appliedFont: false, superseded: true }
  }
  if (cursorRestoreFailed) {
    if (releasedSnapshot) {
      pendingCursorRestore = {
        retroPath,
        retroRaw: releasedSnapshot.retroRaw,
        livePath,
        liveRaw: capturedLiveUnderLock,
        lockVersion: releasedSnapshot.lockVersion,
        ...(restoringOnly ? { restoringOnly: true } : {}),
      }
    } else {
      const provenance =
        (lastKnownRetro?.retroPath === retroPath ? lastKnownRetro : undefined) ??
        (pick?.openedRetro?.retroPath === retroPath ? pick.openedRetro : undefined)
      pendingCursorRestore = provenance && provenance.lockVersion !== undefined
        ? { ...provenance, ...(restoringOnly ? { restoringOnly: true } : {}) }
        : undefined
    }
  } else {
    pendingCursorRestore = undefined
  }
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

async function agyCli($: EngineInterface, root: string): Promise<string | undefined> {
  const explicit = (await $.env.get('AGY_CLI'))?.trim()
  if (explicit) {
    const clean = fsPath(explicit)
    try {
      if (await $.fs.exists(clean)) return clean
    } catch {}
  }
  const path = (await $.env.get('PATH')) ?? (await $.env.get('Path'))
  const windows = Boolean(path?.includes(';') || (await $.env.get('USERPROFILE')) || (await $.env.get('APPDATA')))
  const candidates = [
    ...agyCandidates(path, windows),
    ...(windows ? [`${root}/.gemini/bin/agy.exe`, `${root}/.gemini/bin/agy`] : [`${root}/.gemini/bin/agy`]),
  ]
  for (const exe of new Set(candidates)) {
    try {
      if (await $.fs.exists(exe)) return exe
    } catch {}
  }
  return undefined
}

type AgyThemeSupport = 'supported' | 'unsupported' | 'unknown'

/**
 * Checks whether a discoverable `agy` CLI executable positively proves custom `colorScheme` support (`>= 1.6.0`).
 * Never authorizes `colorScheme` from metadata files alone so stale metadata or unverifiable installs cannot
 * trigger the blocking startup Settings Error screen.
 */
async function agySupportsCustomThemes($: EngineInterface, root: string): Promise<AgyThemeSupport> {
  const exe = await agyCli($, root)
  if (!exe) return 'unknown'
  try {
    const ran = await $.process.run([exe, '--version'], { timeoutMs: 2500 })
    if (ran.exitCode !== 0) return 'unknown'
    const parsed = parseAgyVersion(`${ran.stdout ?? ''}\n${ran.stderr ?? ''}`)
    if (!parsed) return 'unknown'
    return agyVersionSupportsCustomThemes(parsed) ? 'supported' : 'unsupported'
  } catch {
    return 'unknown'
  }
}

/**
 * Themes the Antigravity CLI's status line and native live-reloading color scheme (`v1.6.0+`).
 * Uses host-level `ifVersion` CAS checks on `themes/themmey.json` and `settings.json`, skips
 * `settings.json` edits during try-on previews (`updateSettings = false`), guards `colorScheme`
 * on `agy >= 1.6.0`, and preserves custom statusLine commands, `adaptive` mode, and custom themes.
 */
async function syncAgy(
  $: EngineInterface,
  root: string,
  theme: Theme,
  made: Set<string> | undefined,
  updateSettings = true,
): Promise<string[]> {
  const agyDir = `${root}/.gemini/antigravity-cli`
  const settings = `${agyDir}/settings.json`
  const readVer = async (path: string): Promise<number | undefined> => {
    try {
      const st = await $.fs.stat(path)
      return st && typeof st.version === 'number' ? st.version : undefined
    } catch (err) {
      if (err instanceof TypeError && /\bis not a function\b/i.test(err.message)) return undefined
      if (/ENOENT|not found|no such/i.test(String(err))) return 0
      return undefined
    }
  }
  try {
    const text = await readOr($, settings)
    if (text === undefined) return []
    const dir = `${root}/.claude/themmey`
    const notes: string[] = []
    const statusLineCmd = `node "${dir}/agy-statusline.mjs"`
    const script = await readOr($, `${$.plugin.root.replace(/\\/g, '/')}/agy-statusline/statusline.mjs`)
    let statusLineReady = false
    let statusLineSkippedNote: string | undefined
    if (script !== undefined) {
      try {
        if ((await readOr($, `${dir}/agy-statusline.mjs`)) !== script) await $.fs.write(`${dir}/agy-statusline.mjs`, script)
        // The colors file sits beside the script.
        const colors = JSON.stringify(toAgyColors(theme), null, 2) + '\n'
        if ((await readOr($, `${dir}/agy-colors.json`)) !== colors) await $.fs.write(`${dir}/agy-colors.json`, colors)
        statusLineReady = true
      } catch (err) {
        statusLineSkippedNote = `agy status line skipped (${String(err).slice(0, 80)})`
      }
    }

    // Native agy CLI (v1.6.0+) live-reloading color theme: write themes/themmey.json before setting colorScheme.
    // Isolate publish failures here so an error writing themes/themmey.json never blocks statusLine setup.
    const themePath = `${agyDir}/themes/${AGY_THEME_NAME}.json`
    const nextTheme = formatAgyTheme(theme, AGY_THEME_NAME)
    let themeReady = false
    let themeNote = 'agy theme'
    try {
      const themeExists = await $.fs.exists(themePath)
      const themeVer = await readVer(themePath)
      const oldTheme = await readOr($, themePath)
      if (themeExists && oldTheme === undefined) {
        themeNote = 'agy theme skipped (themmey.json unreadable)'
      } else if (oldTheme !== undefined && !isThemmeyAgyTheme(oldTheme)) {
        themeNote = 'agy theme skipped (custom themmey.json)'
      } else if (oldTheme === nextTheme) {
        themeReady = true
      } else if (oldTheme !== undefined) {
        if (themeVer === undefined || themeVer <= 0) {
          themeNote = 'agy theme (themmey.json version unavailable, skipped overwrite)'
        } else {
          await backup($, root, 'agyTheme', `${AGY_THEME_NAME}.json`, oldTheme, made, themePath)
          const wr = await $.fs.write(themePath, nextTheme, { ifVersion: themeVer })
          if (wr && typeof wr === 'object' && 'isSet' in wr && wr.isSet === false) {
            themeNote = 'agy theme skipped (themmey.json changed concurrently)'
          } else {
            themeReady = true
          }
        }
      } else {
        const wr = await $.fs.write(themePath, nextTheme, { ifVersion: 0 })
        if (wr && typeof wr === 'object' && 'isSet' in wr && wr.isSet === false) {
          themeNote = 'agy theme skipped (themmey.json created concurrently)'
        } else {
          themeReady = true
        }
      }
    } catch (err) {
      themeNote = `agy theme skipped (${String(err).slice(0, 80)})`
    }

    if (!updateSettings) {
      if (statusLineReady) notes.push('agy status line colors')
      else if (statusLineSkippedNote) notes.push(statusLineSkippedNote)
      notes.push(themeNote)
      return notes
    }

    const checkThemeOwned = async (): Promise<boolean> => {
      const exists = await $.fs.exists(themePath)
      const current = await readOr($, themePath)
      if (!exists || current === undefined) return false
      return current === nextTheme && isThemmeyAgyTheme(current)
    }

    const revertSettings = async (prior: string, newVersion: number | undefined): Promise<boolean> => {
      try {
        if (typeof newVersion !== 'number' || newVersion <= 0) return false
        const wr = await $.fs.write(settings, prior, { ifVersion: newVersion })
        return wr?.isSet !== false
      } catch {
        return false
      }
    }

    let statusLineUpdated = false
    let supportsCustomCache: AgyThemeSupport | undefined
    let schemeBlockedReason: 'unsupported' | 'unknown' | undefined
    let settingsDone = false
    let settingsOutcome: string | undefined

    for (let attempt = 0; attempt < 2; attempt++) {
      const ver = await readVer(settings)
      const fresh = await readOr($, settings)
      if (fresh === undefined) {
        settingsOutcome = (await $.fs.exists(settings)) ? 'agy settings unreadable, skipped edit' : undefined
        settingsDone = true
        break
      }
      let nextSettings = fresh
      let changedStatusLine = false
      let changedScheme = false

      if (statusLineReady) {
        const withStatusLine = updateAgySettings(nextSettings, statusLineCmd)
        if (withStatusLine !== undefined) {
          nextSettings = withStatusLine
          changedStatusLine = true
        }
      }
      const settingsWithoutScheme = nextSettings
      if (themeReady) {
        const withScheme = updateAgyColorScheme(nextSettings, AGY_THEME_NAME)
        if (withScheme !== undefined) {
          if (supportsCustomCache === undefined) supportsCustomCache = await agySupportsCustomThemes($, root)
          if (supportsCustomCache === 'supported') {
            if (!(await checkThemeOwned())) {
              themeReady = false
              themeNote = 'agy theme skipped (themmey.json changed concurrently)'
            } else {
              nextSettings = withScheme
              changedScheme = true
            }
          } else {
            schemeBlockedReason = supportsCustomCache
          }
        }
      }

      if (nextSettings === fresh) {
        settingsDone = true
        break
      }
      if (ver === undefined || ver <= 0) {
        settingsOutcome = 'agy settings version unavailable, skipped edit'
        settingsDone = true
        break
      }
      if (changedScheme && !(await checkThemeOwned())) {
        themeReady = false
        themeNote = 'agy theme skipped (themmey.json changed concurrently)'
        continue
      }
      await backup($, root, 'agySettings', attempt === 0 ? 'settings.json' : 'settings.retry.json', fresh, attempt === 0 ? made : undefined, settings)
      const wr = await $.fs.write(settings, nextSettings, { ifVersion: ver })
      if (wr && typeof wr === 'object' && 'isSet' in wr && wr.isSet === false) continue
      if (changedScheme && !(await checkThemeOwned())) {
        const newVersion = typeof wr?.version === 'number' ? wr.version : undefined
        // Revert only the conflicting colorScheme change while preserving any independent statusLine repair.
        const reverted = await revertSettings(settingsWithoutScheme, newVersion)
        if (changedStatusLine) statusLineUpdated = true
        themeReady = false
        themeNote = reverted
          ? 'agy theme skipped (custom themmey.json created concurrently)'
          : 'agy theme (custom themmey.json conflicted, settings rollback failed)'
        settingsDone = true
        break
      }
      if (changedStatusLine) statusLineUpdated = true
      settingsDone = true
      break
    }

    if (statusLineReady) notes.push(statusLineUpdated ? 'agy status line' : 'agy status line colors')
    else if (statusLineSkippedNote) notes.push(statusLineSkippedNote)
    if (!settingsDone) {
      notes.push('agy settings changed concurrently, kept user edit')
    } else if (settingsOutcome) {
      notes.push(settingsOutcome)
    }
    if (schemeBlockedReason === 'unsupported' && themeReady) {
      notes.push('agy theme file (upgrade agy to 1.6+ for colorScheme)')
    } else if (schemeBlockedReason === 'unknown' && themeReady) {
      notes.push('agy theme file (agy version unverified, colorScheme unchanged)')
    } else {
      notes.push(themeNote)
    }
    return notes
  } catch (error) {
    return [`agy status line skipped (${String(error).slice(0, 80)})`]
  }
}

async function agyFollowSettled($: EngineInterface, root: string, theme: Theme): Promise<boolean> {
  const agyDir = `${root}/.gemini/antigravity-cli`
  const settingsPath = `${agyDir}/settings.json`
  const settingsText = await readOr($, settingsPath)
  if (settingsText === undefined) return true

  const readVer = async (path: string): Promise<number | undefined> => {
    try {
      const st = await $.fs.stat(path)
      return st && typeof st.version === 'number' ? st.version : undefined
    } catch {
      return undefined
    }
  }

  const dir = `${root}/.claude/themmey`
  const bundledScript = await readOr($, `${$.plugin.root.replace(/\\/g, '/')}/agy-statusline/statusline.mjs`)
  if (bundledScript !== undefined) {
    if ((await readOr($, `${dir}/agy-statusline.mjs`)) !== bundledScript) return false
    if ((await readOr($, `${dir}/agy-colors.json`)) !== JSON.stringify(toAgyColors(theme), null, 2) + '\n') {
      return false
    }
    if (updateAgySettings(settingsText, `node "${dir}/agy-statusline.mjs"`) !== undefined) {
      if (((await readVer(settingsPath)) ?? 0) > 0) return false
    }
  }

  const themePath = `${agyDir}/themes/${AGY_THEME_NAME}.json`
  const themeExists = await $.fs.exists(themePath)
  const themeText = await readOr($, themePath)
  if (themeExists && themeText === undefined) return true
  if (themeText !== undefined && !isThemmeyAgyTheme(themeText)) return true

  const nextTheme = formatAgyTheme(theme, AGY_THEME_NAME)
  const needsThemeWrite = themeText !== nextTheme
  if (needsThemeWrite) {
    if (themeText !== undefined && ((await readVer(themePath)) ?? 0) <= 0) return true
    return false
  }

  const needsScheme = updateAgyColorScheme(settingsText, AGY_THEME_NAME) !== undefined
  if (!needsScheme) return true
  if (((await readVer(settingsPath)) ?? 0) <= 0) return true
  return (await agySupportsCustomThemes($, root)) !== 'supported'
}

/**
 * Themes DeepSeek Harness (`~/.dsh-tui/themes/themmey.json` + `~/.dsh-tui/theme.json`).
 * Does nothing when `~/.dsh-tui` does not exist. Leaves any custom non-default theme pick untouched.
 */
async function syncDsh($: EngineInterface, root: string, theme: Theme, made: Set<string> | undefined): Promise<string[]> {
  try {
    const dir = `${root}/.dsh-tui`
    if (!(await $.fs.exists(`${dir}/settings.json`)) && !(await $.fs.exists(`${dir}/theme.json`))) return []
    const themePath = `${dir}/themes/${LIVE_SLUG}.json`
    const oldTheme = await readOr($, themePath)
    const content = JSON.stringify(toDshTheme(theme, LIVE_SLUG), null, 2) + '\n'
    if (oldTheme !== content) {
      if (oldTheme !== undefined) await backup($, root, 'dshTheme', `${LIVE_SLUG}.json`, oldTheme, made)
      await $.fs.write(themePath, content)
    }
    const prefPath = `${dir}/theme.json`
    const oldPref = await readOr($, prefPath)
    const nextPref = updateDshThemePref(oldPref, LIVE_SLUG)
    if (nextPref === undefined) return ['dsh theme']
    if (oldPref !== undefined) await backup($, root, 'dshSettings', 'theme.json', oldPref, made)
    await $.fs.write(prefPath, nextPref)
    return ['dsh theme']
  } catch (error) {
    return [`dsh theme skipped (${String(error).slice(0, 80)})`]
  }
}

async function codexHomeDir($: EngineInterface, root: string): Promise<string> {
  const custom = (await $.env.get('CODEX_HOME'))?.trim()
  return custom ? fsPath(custom) : `${root}/.codex`
}

/**
 * Themes Codex CLI (`<codex-home>/themes/themmey.tmTheme` + `config.toml` `[tui].theme = "themmey"`).
 * Does nothing when Codex has no config.toml, refuses to overwrite a non-Themmey `themmey.tmTheme`,
 * uses host-level `ifVersion` checks on both `themmey.tmTheme` and `config.toml` (skipping `config.toml`
 * edits when the host cannot supply a file version; external processes without a shared OS lock remain
 * best-effort with backup), avoids mutating `config.toml` during transient try-on previews or cancel
 * restores (`updateConfig = false`), and leaves pinned static (`themmey-<slug>`) or custom `.tmTheme` picks untouched.
 */
async function syncCodex(
  $: EngineInterface,
  root: string,
  theme: Theme,
  made: Set<string> | undefined,
  updateConfig = true,
): Promise<string[]> {
  try {
    const [custom, defaultExists] = await Promise.all([
      $.env.get('CODEX_HOME'),
      $.fs.exists(`${root}/.codex/config.toml`),
    ])
    const trimmed = custom?.trim()
    if (!trimmed && !defaultExists) return []
    const dir = trimmed ? fsPath(trimmed) : `${root}/.codex`
    const configPath = `${dir}/config.toml`
    const readVersion = async (path: string): Promise<number | undefined> => {
      try {
        const st = await $.fs.stat(path)
        return st && typeof st.version === 'number' ? st.version : undefined
      } catch (err) {
        if (err instanceof TypeError && /\bis not a function\b/i.test(err.message)) return undefined
        if (/ENOENT|not found|no such/i.test(String(err))) return 0
        return undefined
      }
    }
    const text = await readOr($, configPath)
    if (text === undefined) return []
    const themePath = `${dir}/themes/${LIVE_SLUG}.tmTheme`
    const themeVer = await readVersion(themePath)
    const oldTheme = await readOr($, themePath)
    if (oldTheme !== undefined && !isThemmeyCodexTheme(oldTheme)) {
      return ['Codex theme skipped (custom themmey.tmTheme)']
    }
    const content = toCodexTheme(theme)
    if (oldTheme !== content) {
      if (oldTheme !== undefined) {
        if (themeVer === undefined || themeVer <= 0) {
          return ['Codex theme (themmey.tmTheme version unavailable, skipped overwrite)']
        }
        await backup($, root, 'codexTheme', `${LIVE_SLUG}.tmTheme`, oldTheme, made)
        const wr = await $.fs.write(themePath, content, { ifVersion: themeVer })
        if (wr && typeof wr === 'object' && 'isSet' in wr && wr.isSet === false) {
          return ['Codex theme skipped (themmey.tmTheme changed concurrently)']
        }
      } else {
        const wr = await $.fs.write(themePath, content, { ifVersion: 0 })
        if (wr && typeof wr === 'object' && 'isSet' in wr && wr.isSet === false) {
          return ['Codex theme skipped (themmey.tmTheme created concurrently)']
        }
      }
    }
    if (!updateConfig) return ['Codex theme']
    for (let attempt = 0; attempt < 2; attempt++) {
      const ver = await readVersion(configPath)
      if (ver === undefined || ver <= 0) return ['Codex theme (config version unavailable, skipped edit)']
      const fresh = await readOr($, configPath)
      if (fresh === undefined) return ['Codex theme']
      const next = updateCodexConfig(fresh, LIVE_SLUG)
      if (next === undefined) return ['Codex theme']
      await backup($, root, 'codexConfig', attempt === 0 ? 'config.toml' : 'config.retry.toml', fresh, attempt === 0 ? made : undefined, configPath)
      const wr = await $.fs.write(configPath, next, { ifVersion: ver })
      if (!wr || typeof wr !== 'object' || !('isSet' in wr) || wr.isSet !== false) return ['Codex theme']
    }
    return ['Codex theme (config changed concurrently, kept user edit)']
  } catch (error) {
    return [`Codex theme skipped (${String(error).slice(0, 80)})`]
  }
}

async function mcodeDataDir($: EngineInterface, root: string): Promise<string> {
  const override = (await $.env.get('MINIMAX_DATA_DIR'))?.trim() || (await $.env.get('MAVIS_DATA_DIR'))?.trim()
  if (override) return fsPath(override)
  const profile = (await $.env.get('MINIMAX_PROFILE'))?.trim()
  const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i
  if (profile && profile !== 'default' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(profile) &&
    !profile.includes('..') && !profile.endsWith('.') && !reserved.test(profile)) {
    return `${root}/.minimax-${profile}`
  }
  return `${root}/.minimax`
}

async function readMcodeState($: EngineInterface, root: string, theme: Theme) {
  const dir = await mcodeDataDir($, root)
  const settingsPath = `${dir}/tui/tui-settings.json`
  const legacyPath = `${dir}/tui-settings.json`
  if (!(await $.fs.exists(`${dir}/config.yaml`)) && !(await $.fs.exists(settingsPath)) &&
    !(await $.fs.exists(legacyPath))) return undefined

  const readVer = async (path: string): Promise<number | undefined> => {
    try {
      const st = await $.fs.stat(path)
      return typeof st?.version === 'number' ? st.version : undefined
    } catch {
      return undefined
    }
  }
  const readSlot = async (name: string) => {
    const path = `${dir}/tui/themes/${name}`
    const exists = await $.fs.exists(path)
    const version = await readVer(path)
    const old = await readOr($, path)
    return { name, path, exists, version, old }
  }
  const [dark, light, legacy] = await Promise.all([
    readSlot(`${LIVE_SLUG}-dark.json`),
    readSlot(`${LIVE_SLUG}-light.json`),
    readSlot(`${LIVE_SLUG}.json`),
  ])
  const customOwned = [dark, light, legacy].some(
    ({ exists, old }) => (old !== undefined && !isThemmeyMcodeTheme(old)) || (exists && old === undefined),
  )
  const slots = [
    { ...dark, next: formatMcodeTheme(theme, 'dark') },
    { ...light, next: formatMcodeTheme(theme, 'light') },
  ]
  // MCode merges sorted filenames. An existing generated legacy file loads last and can shadow one slot.
  if (!customOwned && legacy.old !== undefined) {
    const { appearance } = JSON.parse(legacy.old)
    slots.push({ ...legacy, next: formatMcodeTheme(theme, appearance) })
  }
  return { dir, slots, customOwned, settingsPath, legacyPath, readVer }
}

async function syncMcode(
  $: EngineInterface, root: string, theme: Theme, made: Set<string> | undefined, updateConfig = true,
): Promise<string[]> {
  try {
    const state = await readMcodeState($, root, theme)
    if (!state) return []
    const { dir, slots, customOwned, settingsPath, legacyPath, readVer } = state
    if (customOwned) return ['MCode theme skipped (custom themmey theme)']
    // Preflight every pending slot before writing any file so a blocked later slot never leaves a mixed palette.
    for (const { name, version, old, next } of slots) {
      if (old === next) continue
      const expected = old === undefined ? 0 : version
      if (expected === undefined || expected < 0 || (old !== undefined && expected === 0)) {
        return [`MCode theme (${name} version unavailable, skipped overwrite)`]
      }
    }
    const writtenSlots: Array<{ path: string; old: string | undefined; newVersion: number | undefined }> = []
    const rollbackSlots = async (): Promise<boolean> => {
      // Best-effort version-guarded rollback of earlier slots written in this call so a later CAS conflict or error never leaves a split palette or deletes an intervening edit.
      let ok = true
      for (const prev of writtenSlots.reverse()) {
        try {
          if (typeof prev.newVersion !== 'number' || prev.newVersion <= 0) {
            ok = false
            continue
          }
          if (prev.old !== undefined) {
            const wr = await $.fs.write(prev.path, prev.old, { ifVersion: prev.newVersion })
            if (wr?.isSet === false) ok = false
          } else {
            const dr = await $.fs.remove(prev.path, { ifVersion: prev.newVersion })
            if (dr?.isDeleted === false) ok = false
          }
        } catch {
          ok = false
        }
      }
      return ok
    }
    for (const { name, path, version, old, next } of slots) {
      if (old === next) continue
      const expected = old === undefined ? 0 : version!
      let result
      try {
        if (old !== undefined) await backup($, root, 'mcodeTheme', name, old, made, path)
        result = await $.fs.write(path, next, { ifVersion: expected })
      } catch (err) {
        const rolledBack = await rollbackSlots()
        if (!rolledBack) return [`MCode theme (${name} write failed, rollback incomplete)`]
        throw err
      }
      if (result?.isSet === false) {
        const rolledBack = await rollbackSlots()
        return [rolledBack
          ? `MCode theme skipped (${name} changed concurrently)`
          : `MCode theme (${name} changed concurrently, rollback incomplete)`]
      }
      writtenSlots.push({ path, old, newVersion: typeof result?.version === 'number' ? result.version : undefined })
    }
    if (!updateConfig) return ['MCode theme']
    const expectedDark = formatMcodeTheme(theme, 'dark')
    const expectedLight = formatMcodeTheme(theme, 'light')
    const checkOwned = async (): Promise<boolean> => {
      const checks = await Promise.all(
        [`${LIVE_SLUG}.json`, `${LIVE_SLUG}-dark.json`, `${LIVE_SLUG}-light.json`].map(async name => {
          const p = `${dir}/tui/themes/${name}`
          const exists = await $.fs.exists(p)
          const text = await readOr($, p)
          if (exists && text === undefined) return true
          if (text === undefined) return name !== `${LIVE_SLUG}.json`
          if (!isThemmeyMcodeTheme(text)) return true
          if (name === `${LIVE_SLUG}-dark.json` && text !== expectedDark) return true
          if (name === `${LIVE_SLUG}-light.json` && text !== expectedLight) return true
          // A late generated legacy themmey.json loads last in MCode and would shadow refreshed slots unless it matches the current theme.
          if (name === `${LIVE_SLUG}.json` && text !== expectedDark && text !== expectedLight) return true
          return false
        }),
      )
      return !checks.some(Boolean)
    }
    const revertSettings = async (fresh: string | undefined, newVersion: number | undefined): Promise<boolean> => {
      try {
        if (typeof newVersion !== 'number' || newVersion <= 0) return false
        if (fresh !== undefined) {
          const wr = await $.fs.write(settingsPath, fresh, { ifVersion: newVersion })
          return wr?.isSet !== false
        }
        const dr = await $.fs.remove(settingsPath, { ifVersion: newVersion })
        return dr?.isDeleted !== false
      } catch {
        return false
      }
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!(await checkOwned())) return ['MCode theme skipped (custom themmey theme created concurrently)']
      const version = await readVer(settingsPath)
      const fresh = await readOr($, settingsPath)
      if (fresh === undefined && (await $.fs.exists(settingsPath))) {
        return ['MCode theme (settings unreadable, skipped edit)']
      }
      let legacyExists = false
      let legacyVerBefore: number | undefined
      let legacyText: string | undefined
      if (fresh === undefined) {
        legacyExists = await $.fs.exists(legacyPath)
        if (legacyExists) {
          legacyVerBefore = await readVer(legacyPath)
          legacyText = await readOr($, legacyPath)
          if (legacyText === undefined) return ['MCode theme (legacy settings unreadable, skipped migration)']
        }
      }
      const next = updateMcodeSettings(fresh ?? legacyText ?? '{}')
      if (next === undefined) return ['MCode theme']
      const expected = fresh === undefined ? 0 : version
      if (expected === undefined || expected < 0 || (fresh !== undefined && expected === 0)) {
        return ['MCode theme (settings version unavailable, skipped edit)']
      }
      if (fresh !== undefined) {
        await backup($, root, 'mcodeSettings', attempt === 0 ? 'tui-settings.json' : 'tui-settings.retry.json', fresh, attempt === 0 ? made : undefined, settingsPath)
      } else {
        const legacyMatches = legacyExists
          ? (await readVer(legacyPath)) === legacyVerBefore && (await readOr($, legacyPath)) === legacyText
          : !(await $.fs.exists(legacyPath))
        if (!legacyMatches) continue
      }
      if (!(await checkOwned())) return ['MCode theme skipped (custom themmey theme created concurrently)']
      const result = await $.fs.write(settingsPath, next, { ifVersion: expected })
      if (result?.isSet === false) continue
      const newVersion = typeof result?.version === 'number' ? result.version : undefined
      if (!(await checkOwned())) {
        if (!(await revertSettings(fresh, newVersion))) {
          return ['MCode theme (custom or stale theme conflicted, rollback failed)']
        }
        return ['MCode theme skipped (custom themmey theme created concurrently)']
      }
      if (fresh === undefined) {
        const legacyStillMatches = legacyExists
          ? (await readVer(legacyPath)) === legacyVerBefore && (await readOr($, legacyPath)) === legacyText
          : !(await $.fs.exists(legacyPath))
        if (!legacyStillMatches) {
          if (!(await revertSettings(fresh, newVersion))) {
            return ['MCode theme (legacy migration conflicted, rollback failed)']
          }
          continue
        }
      }
      return ['MCode theme']
    }
    return ['MCode theme (settings changed concurrently, kept user edit)']
  } catch (error) {
    return [`MCode theme skipped (${String(error).slice(0, 80)})`]
  }
}

async function mcodeFollowSettled($: EngineInterface, root: string, theme: Theme): Promise<boolean> {
  const state = await readMcodeState($, root, theme)
  if (!state || state.customOwned) return true
  // syncMcode preflights all pending slots before writing, so any blocked pending slot stops the whole sync cleanly.
  const pending = state.slots.filter(slot => slot.old !== slot.next)
  if (pending.length > 0) return pending.some(slot => slot.old !== undefined && (slot.version ?? 0) <= 0)
  const version = await state.readVer(state.settingsPath)
  const settings = await readOr($, state.settingsPath)
  if (settings === undefined && (await $.fs.exists(state.settingsPath))) return true
  let legacyText: string | undefined
  if (settings === undefined && (await $.fs.exists(state.legacyPath))) {
    legacyText = await readOr($, state.legacyPath)
    if (legacyText === undefined) return true
  }
  const next = updateMcodeSettings(settings ?? legacyText ?? '{}')
  return next === undefined || (settings !== undefined && (version ?? 0) <= 0)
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
  const codexDir = await codexHomeDir($, root)
  const codexConfigPath = `${codexDir}/config.toml`
  const codexConfigText = await readOr($, codexConfigPath)
  const codexThemePath = `${codexDir}/themes/${LIVE_SLUG}.tmTheme`
  const codexThemeText = codexConfigText !== undefined ? await readOr($, codexThemePath) : undefined
  const accentOk = !mods || (await readOr($, `${root}/.claude/mods/theme-accent.json`)) === JSON.stringify(toAccent(theme), null, 2) + '\n'
  const agyOk = await agyFollowSettled($, root, theme)
  const codexCustomOwned = codexThemeText !== undefined && !isThemmeyCodexTheme(codexThemeText)
  let codexCanWrite = true
  if (codexConfigText !== undefined && !codexCustomOwned) {
    const needsThemeWrite = codexThemeText !== toCodexTheme(theme)
    const needsConfigWrite = updateCodexConfig(codexConfigText, LIVE_SLUG) !== undefined
    if (needsThemeWrite || needsConfigWrite) {
      const readVer = async (path: string): Promise<number | undefined> => {
        try {
          const st = await $.fs.stat(path)
          return st && typeof st.version === 'number' ? st.version : undefined
        } catch {
          return undefined
        }
      }
      const themeBlocked = needsThemeWrite && codexThemeText !== undefined && ((await readVer(codexThemePath)) ?? 0) <= 0
      const configBlocked = needsConfigWrite && ((await readVer(codexConfigPath)) ?? 0) <= 0
      if (themeBlocked || (!needsThemeWrite && configBlocked)) codexCanWrite = false
    }
  }
  const codexOk =
    codexConfigText === undefined ||
    codexCustomOwned ||
    !codexCanWrite ||
    (codexThemeText === toCodexTheme(theme) && updateCodexConfig(codexConfigText, LIVE_SLUG) === undefined)
  const liveOk = oldLive !== undefined ? oldLive === nextLive : mods ? accentOk : (await read($, followed)) === theme.slug
  if (liveOk && accentOk && agyOk && codexOk && await mcodeFollowSettled($, root, theme)) return []
  const notes: string[] = []
  if (oldLive !== nextLive) {
    if (oldLive !== undefined) await backup($, root, 'theme', `${LIVE_SLUG}.json`, oldLive, undefined)
    await $.fs.write(livePath, nextLive)
    notes.push(`theme file ${livePath}`)
  }
  const winFontAtApply = (await $.store.get('windowsFont')) !== false
  const outsideRes = await applyOutside($, root, theme, undefined, true, winFontAtApply)
  notes.push(...outsideRes.notes)
  await update($, outside, () => theme.slug)
  await update($, followed, () => theme.slug)
  await update($, current, () => theme.slug)
  await update($, appliedFont, () => outsideRes.appliedFont)
  return notes
}

export const openPicker = async ($: EngineInterface) => {
  takeKey = e => startKey($, e)
  leaving = false
  const pendingSettle = settling
  const shown = pendingSettle?.slug ?? ((await read($, current)) || (await currentSlug($)))
  await update($, current, was => was || shown)
  // A keep or an undo that still writes: its theme is the one this picker opens on.
  const now = pendingSettle?.slug ?? shown
  const start = findTheme(now) ?? DEFAULT_THEME
  const mine = ++tryOn
  // A picker opened again while a try-on writes cuts it short, and no try-on follows it.
  void queue(async () => {
    if (mine === tryOn) await finishCut($)
  }).catch(() => {})
  clearPickerInv()
  const root = await home($)
  const [openedFont, openedOutside, openedLock, openedRetroRaw, openedLiveRaw] = await Promise.all([
    $.store.get('windowsFont').then(v => v !== false),
    pendingSettle ? Promise.resolve(pendingSettle.outside ?? pendingSettle.slug) : read($, outside),
    $.store.get('retroLock', { isVersioned: true }).catch(() => undefined),
    root ? readOr($, `${root}/.claude/themmey/retro-state.json`) : Promise.resolve(undefined),
    root ? readOr($, `${root}/.claude/themes/${LIVE_SLUG}.json`) : Promise.resolve(undefined),
    root ? resolveFontDirs($, root).then(dirs => getPickerFontInventory($, dirs)).catch(() => undefined) : Promise.resolve(undefined),
  ])
  const openedRetro = root && openedLock?.version !== undefined
    ? {
        retroPath: `${root}/.claude/themmey/retro-state.json`,
        retroRaw: openedRetroRaw,
        livePath: `${root}/.claude/themes/${LIVE_SLUG}.json`,
        liveRaw: openedLiveRaw,
        lockVersion: openedLock.version,
      }
    : undefined
  pick = { opened: now, openedOutside, openedFont, toggledFont: false, backups: new Set(), openedRetro }
  await Promise.all([
    $.state.set(HIGHLIGHT, start.slug), $.state.set(TAB, isOsTheme(start) ? 'os' : start.dark ? 'dark' : 'light'),
    $.state.set(QUERY, ''), $.state.set(SEARCHING, false),
  ])
  syncKeyState(isOsTheme(start) ? 'os' : start.dark ? 'dark' : 'light', false)
  return $.ui.open({ id: PANE, title: 'Themes', focus: true, closeOnEscape: true, columns: 48 })
}

/** Re-applies the terminals' OS theme when a newly installed font belongs to it. Returns the theme label. */
async function reapplyForInstalledFonts($: EngineInterface, root: string, fontIds: readonly string[]): Promise<string | undefined> {
  const installedSlugs = new Set(fontIds.flatMap(id => findBundledFont(id)?.themeSlugs ?? []))
  if (installedSlugs.size === 0) return undefined
  return queue(async () => {
    const activeTheme = findTheme((await read($, current)) || (await currentSlug($)))
    const outsideTheme = findTheme(await read($, outside))
    const winFont = (await $.store.get('windowsFont')) !== false
    if (outsideTheme && isOsTheme(outsideTheme) && winFont && installedSlugs.has(outsideTheme.slug)) {
      const res = await applyOutside($, root, outsideTheme, undefined, true, winFont, undefined, undefined, 'skip')
      if (outsideTheme.slug === activeTheme?.slug) await update($, appliedFont, () => res.appliedFont)
      return outsideTheme.label
    }
    return undefined
  })
}

/** After a Themmey update, installs new bundled fonts and refreshes changed ones without blocking startup. */
async function syncFontsAfterUpdate($: EngineInterface): Promise<void> {
  try {
    const root = await home($)
    const report = await syncBundledFonts($, root)
    if (report.installed.length || report.updated.length) clearPickerInv()
    if (report.installed.length) await reapplyForInstalledFonts($, root, report.installed)
  } catch {
    // Font sync retries on the next session start.
  }
}

/** The work of a key the picker takes; undefined leaves the key to Claude Code. Makes no `$` call itself. */
function keyWorkOf($: EngineInterface, e: UiKeyInput): (() => Promise<void>) | undefined {
  const key = e.key
  if (key === 'tab') {
    const back = !!e.shift
    tabNow = nextTab(tabNow, back)
    return async () => switchTab($, nextTab(await read($, tab), back))
  }
  if (moveKeys.some(move => move === key)) return () => navigate($, key as MoveKey)
  if (key === 'return') {
    leaving = true
    return async () => {
      try {
        const [slug, section, text] = await Promise.all([read($, highlight), read($, tab), read($, query)])
        // Apply what the pane shows: a highlight another session unfavorited falls back to the first card.
        const list = await matches($, section, text)
        const theme = list.find(item => item.slug === slug) ?? list[0]
        if (theme) await keep($, theme)
      } finally {
        leaving = false
      }
    }
  }
  if (key === 'escape') {
    if (searchingNow) {
      searchingNow = false
      return () => changeQuery($, '', false)
    }
    leaving = true
    return () => undo($).finally(() => { leaving = false })
  }
  if (searchingNow) {
    if (key === 'backspace') return async () => changeQuery($, Array.from(await read($, query)).slice(0, -1).join(''))
    if (key === 'space' || (Array.from(key).length === 1 && !/\p{Cc}/u.test(key))) {
      return async () => changeQuery($, (await read($, query)) + (key === 'space' ? ' ' : key))
    }
    return undefined
  }
  if (key === '/') {
    searchingNow = true
    return () => changeQuery($, '')
  }
  if (key === 'f') return () => favorite($)
  if (key === 'r') return () => navigate($, 'random')
  if (key === 't' && tabNow === 'os') return () => toggleWindowsFont($)
  return undefined
}

/** Queues the key's work; false when the key is not the picker's. */
function startKey($: EngineInterface, e: UiKeyInput): boolean {
  const work = keyWorkOf($, e)
  if (work) void queueKey($, work)
  return !!work
}

export async function pickerKey($: EngineInterface, e: UiKeyInput, next: (event: UiKeyInput) => Promise<UiKeyResult>) {
  if (e.ctrl || e.meta) return next(e)
  keyAt = Date.now()
  if (leaving) return {}
  const taken = takeKey ? takeKey(e) : startKey($, e)
  return taken ? {} : next(e)
}

/** The picker takes Tab and the arrows itself, so the ring moves for a click alone; a late key keeps it in place. */
export async function ringMove(e: UiFocusInput, next: (event: UiFocusInput) => Promise<UiFocusResult>) {
  return e.origin.kind === 'person' && Date.now() - keyAt < LATE_KEY_MS ? {} : next(e)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    pendingCursorRestore = undefined
    lastKnownRetro = undefined
    clearPickerInv()
    await update($, current, () => '')
    // Claude Code has read the theme preference before this hook runs (seen in 2.1.302): it draws this one.
    const preference = await currentPreference($)
    const key = typeof preference === 'string' ? preference : ''
    await update($, live, () => key)
    await update($, seen, () => key)
    const atStart = await currentSlug($)
    await update($, followed, was => was || atStart)
    await update($, outside, was => was || atStart)
    const startWinFont = (await $.store.get('windowsFont')) !== false
    const atStartTheme = findTheme(atStart)
    await update($, appliedFont, () => Boolean(atStartTheme && isOsTheme(atStartTheme) && startWinFont))
    fontSyncing = syncFontsAfterUpdate($)
    // Not awaited: the network never holds up a session.
    if (e.isInteractive) void home($).then(root => checkAtStart($, root)).catch(() => {})
    await $.command.register({
      name: COMMAND,
      description: 'Pick a color theme for Claude Code, IDEs, and terminals (↑↓ try on, Enter keep)',
      argumentHint: '[theme name | fonts ... | update]',
    })
    return next(e)
  })

  on('command.run', { command: COMMAND }, async ($, e) => {
    let raw = e.args.trim()
    let tryOnMode = false
    const tryOnMatch = raw.match(/(?:^|\s)--try-on(?=\s|$)/i)
    if (tryOnMatch) {
      tryOnMode = true
      raw = raw.replace(tryOnMatch[0]!, ' ').trim()
    }
    let restoreMode = false
    const restoreMatch = raw.match(/(?:^|\s)--restore(?=\s|$)/i)
    if (restoreMatch) {
      restoreMode = true
      raw = raw.replace(restoreMatch[0]!, ' ').trim()
    }
    let fontFlag: boolean | undefined
    const fontMatch = raw.match(/(?:^|\s)(--no-font|--font(?:=(on|off)|\s+(on|off))?)(?=\s|$)/i)
    if (fontMatch) {
      const full = fontMatch[1]!.toLowerCase()
      const mode = (fontMatch[2] ?? fontMatch[3] ?? '').toLowerCase()
      fontFlag = full === '--no-font' || mode === 'off' ? false : true
      raw = raw.replace(fontMatch[0]!, ' ').trim()
    }
    const query = raw
    const tokens = query.split(/\s+/).filter(Boolean)
    if (tokens[0]?.toLowerCase() === 'update') return runUpdate($, await home($), (tokens[1] ?? '').toLowerCase())
    if (tokens[0]?.toLowerCase() === 'render') {
      const arg = tokens[1]?.trim()
      const currentMode = normalizeHerdrRenderMode(await $.store.get('herdrRender')) ?? 'auto'
      if (!arg) {
        return { text: `Herdr render: ${currentMode} (options: ${HERDR_RENDER_MODES.join(', ')}). Works across OS and non-OS themes.` }
      }
      const nextMode = normalizeHerdrRenderMode(arg)
      if (!nextMode) {
        return { text: `Unknown render mode "${arg}". Use: ${HERDR_RENDER_MODES.join(', ')}.`, exitCode: 1 }
      }
      const activeSlug = (await read($, current)) || (await currentSlug($))
      const activeTheme = findTheme(activeSlug) ?? DEFAULT_THEME
      const root = await home($)
      if (root) {
        const local = fsPath((await $.env.get('LOCALAPPDATA')) || '')
        const appData = fsPath((await $.env.get('APPDATA')) || '')
        const xdgConfig = fsPath((await $.env.get('XDG_CONFIG_HOME')) || `${root}/.config`)
        const xdgData = fsPath((await $.env.get('XDG_DATA_HOME')) || `${root}/.local/share`)
        const appSupport = `${root}/Library/Application Support`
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
        let shimInstalled = Boolean(local && (await $.fs.exists(`${local}/Programs/herdr-app/dwrite.dll`)))
        if (!shimInstalled && (local || appData)) {
          const pathEnv = (await $.env.get('PATH')) || (await $.env.get('Path')) || ''
          for (const rawDir of pathEnv.split(';')) {
            const binDir = fsPath(rawDir.trim().replace(/^"|"$/g, ''))
            if (binDir && (await $.fs.exists(`${binDir}/herdr-app.exe`)) && (await $.fs.exists(`${binDir}/dwrite.dll`))) {
              shimInstalled = true
              break
            }
          }
        }
        const winFont = (await $.store.get('windowsFont')) !== false
        const wantRetroFont =
          nextMode === 'auto' && isOsTheme(activeTheme) && winFont
            ? await detectRetroFont($, activeTheme, { root, local, appData, xdgData, appSupport }, false)
            : undefined
        const retroPath = `${root}/.claude/themmey/retro-state.json`
        try {
          await queue(async () => {
            await withRetroState($, retroPath, async ({ state, save, assertHeld, readProtected, fencedWrite }) => {
              for (const dir of herdrDirs) {
                if (!(await $.fs.exists(dir))) continue
                const settingsPath = `${dir}/settings.json`
                const renderPath = `${dir}/render.json`
                const oldRender = await readProtected(renderPath, async () =>
                  (await $.fs.exists(renderPath)) ? $.fs.read(renderPath) : undefined,
                )
                const prev = state.herdr?.[settingsPath]
                if (shimInstalled || oldRender !== undefined || prev?.antialiasingMode || prev?.renderFont) {
                  const renderWant = herdrRenderTarget(activeTheme, wantRetroFont, shimInstalled, nextMode)
                  const res = updateHerdrRender(oldRender, renderWant, prev, Boolean(prev?.font?.userOwned), true)
                  const { antialiasingMode: _prevAa, renderFont: _prevRf, ...restPrev } = prev ?? {}
                  const nextSlot: HerdrRetroState = {
                    ...restPrev,
                    ...(res.antialiasingMode ? { antialiasingMode: res.antialiasingMode } : {}),
                    ...(res.renderFont ? { renderFont: res.renderFont } : {}),
                  }
                  const finalSlot = Object.keys(nextSlot).length ? nextSlot : undefined
                  const saveHerdrSlot = async (slot: HerdrRetroState | undefined) => {
                    if (JSON.stringify(state.herdr?.[settingsPath]) === JSON.stringify(slot)) return
                    const herdr = { ...state.herdr }
                    if (slot) herdr[settingsPath] = slot
                    else delete herdr[settingsPath]
                    if (Object.keys(herdr).length) state.herdr = herdr
                    else delete state.herdr
                    await save(state)
                  }
                  await saveHerdrSlot(mergeRestoring(prev, finalSlot))
                  if (res.text !== undefined && res.text !== oldRender) {
                    await assertHeld()
                    const wrote = await fencedWrite(renderPath, res.text, {
                      hadBaseline: true,
                      baselineText: oldRender,
                      absentText: DEFAULT_HERDR_RENDER,
                    })
                    if (!wrote) throw new Error('Herdr render write was interrupted')
                  }
                  await saveHerdrSlot(finalSlot)
                }

                // Mirror to Herdr Settings > Look > Layout > Text render for layouts declaring options.text_render.
                const layoutsDir = `${dir}/layouts`
                if (await $.fs.exists(layoutsDir)) {
                  const entries = await $.fs.list(layoutsDir).catch(() => [])
                  const renderLayouts: string[] = []
                  for (const entry of entries) {
                    const name = typeof entry === 'string' ? entry : entry.name
                    if (!name.endsWith('.json')) continue
                    try {
                      const rawLayout = await $.fs.read(`${layoutsDir}/${name}`)
                      const parsed = JSON.parse(rawLayout)
                      if (parsed?.options?.text_render) renderLayouts.push(name.slice(0, -'.json'.length))
                    } catch {}
                  }
                  if (renderLayouts.length) {
                    const oldSettings = await readProtected(settingsPath, async () =>
                      (await $.fs.exists(settingsPath)) ? $.fs.read(settingsPath) : undefined,
                    )
                    let obj: Record<string, unknown> | null = null
                    try {
                      const parsed = oldSettings?.trim() ? JSON.parse(oldSettings) : {}
                      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) obj = parsed as Record<string, unknown>
                    } catch {}
                    if (obj) {
                      const prevLayouts = obj.layouts && typeof obj.layouts === 'object' && !Array.isArray(obj.layouts)
                        ? { ...(obj.layouts as Record<string, unknown>) }
                        : {}
                      let changed = false
                      for (const layoutName of renderLayouts) {
                        const prevEntry = prevLayouts[layoutName] && typeof prevLayouts[layoutName] === 'object' && !Array.isArray(prevLayouts[layoutName])
                          ? { ...(prevLayouts[layoutName] as Record<string, unknown>) }
                          : {}
                        if (prevEntry.text_render !== nextMode) {
                          prevEntry.text_render = nextMode
                          prevLayouts[layoutName] = prevEntry
                          changed = true
                        }
                      }
                      if (changed) {
                        const formatted = JSON.stringify({ ...obj, layouts: prevLayouts }, null, 2) + '\n'
                        const nextSettings = oldSettings?.includes('\r\n') ? formatted.replace(/\n/g, '\r\n') : formatted
                        await assertHeld()
                        const wroteSettings = await fencedWrite(settingsPath, nextSettings, {
                          hadBaseline: true,
                          baselineText: oldSettings,
                          absentText: '{}\n',
                        })
                        if (!wroteSettings) throw new Error('Herdr settings write was interrupted')
                      }
                    }
                  }
                }
              }
            })
          })
        } catch (err) {
          return { text: `Could not update Herdr render mode: ${String(err)}`, exitCode: 1 }
        }
        await setHerdrRender($, nextMode)
        return { text: `Herdr render set to ${nextMode} (applied to ${activeTheme.label}).` }
      }
      await setHerdrRender($, nextMode)
      return { text: `Herdr render set to ${nextMode}.` }
    }
    if (tokens[0]?.toLowerCase() === 'fonts') {
      const sub = (tokens[1] ?? 'status').toLowerCase()
      const target = tokens.slice(2).join(' ').trim()
      if (sub === 'reset') {
        await setFontPromptDontAsk($, false)
        await setWindowsFont($, true)
        clearPickerInv()
        invalidateFontInventoryCache()
        return { text: 'Retro font settings reset: retro fonts on (default), install prompt enabled.' }
      }
      const root = await home($)
      if (!root) return { text: `Could not run fonts ${sub}: ${NO_HOME}`, exitCode: 1 }
      if (sub === 'status') {
        const summary = await getFontStatusSummary($, root, true)
        const lines = [
          `Retro fonts: ${summary.windowsFont ? 'on' : 'off'} · Prompt don't ask: ${summary.fontPromptDontAsk ? 'yes' : 'no'} · Platform: ${summary.platform} · Managed: ${summary.manifestCount}`,
          '',
          'Bundled pack:',
          ...summary.bundled.map(b => {
            const detail = b.installedFace ? `${b.status} (${b.installedFace})` : b.status
            const managed = b.themmeyManaged ? ' [managed]' : ''
            return `- ${b.displayName} [${b.id}]: ${detail}${managed}`
          }),
          '',
          'OS themes:',
          ...summary.themes.map(t => {
            const detail = t.status === 'missing'
              ? `missing -> ${t.targetFont} (fallback: ${t.activeFallback.face})`
              : `${t.status} (${t.installedFace ?? t.targetFont})`
            return `- ${t.slug} (${t.os}): ${detail}`
          }),
        ]
        return { text: lines.join('\n') }
      }
      if (sub === 'install') {
        let fontIds: string[]
        if (!target || target.toLowerCase() === 'all') {
          fontIds = BUNDLED_FONTS.map(f => f.id)
        } else {
          let font = findBundledFont(target)
          if (!font) {
            const maybeTheme = findTheme(target)
            if (maybeTheme) {
              if (!isOsTheme(maybeTheme)) {
                return { text: `Theme "${maybeTheme.label}" is not an OS theme.`, exitCode: 1 }
              }
              font = findBundledFont(maybeTheme.slug)
            }
          }
          if (!font) {
            return { text: `Unknown font or OS theme "${target}". Run /${COMMAND} fonts status to see available fonts.`, exitCode: 1 }
          }
          fontIds = [font.id]
        }
        try {
          let report
          try {
            clearPickerInv()
            report = await installFonts($, root, fontIds)
          } finally {
            clearPickerInv()
          }
          let reapplied = ''
          try {
            const label = await reapplyForInstalledFonts($, root, report.installed)
            if (label) reapplied = `; re-applied ${label}`
          } catch (err) {
            reapplied = `; re-apply failed (${String(err).slice(0, 80)})`
          }
          const parts: string[] = []
          if (report.installed.length) parts.push(`installed ${report.installed.length} (${report.installed.join(', ')})`)
          if (report.skippedExisting.length) parts.push(`already present ${report.skippedExisting.length} (${report.skippedExisting.join(', ')})`)
          if (report.warnings.length) parts.push(`warnings: ${report.warnings.join('; ')}`)
          if (report.failed.length) parts.push(`failed: ${report.failed.map(f => `${f.id}: ${f.error}`).join('; ')}`)
          const text = `Retro fonts (${report.platform}): ${parts.join('; ') || 'nothing to do'}${reapplied}`
          return report.ok ? { text } : { text, exitCode: 1 }
        } catch (err) {
          return { text: `Could not install fonts: ${String(err)}`, exitCode: 1 }
        }
      }
      if (sub === 'sync') {
        try {
          await fontSyncing
          clearPickerInv()
          const report = await syncBundledFonts($, root)
          clearPickerInv()
          let reapplied = ''
          try {
            const label = await reapplyForInstalledFonts($, root, report.installed)
            if (label) reapplied = `; re-applied ${label}`
          } catch (err) {
            reapplied = `; re-apply failed (${String(err).slice(0, 80)})`
          }
          const parts: string[] = []
          if (!report.optedIn) parts.push('no Themmey fonts installed yet, nothing to sync')
          if (report.installed.length) parts.push(`installed ${report.installed.length} (${report.installed.join(', ')})`)
          if (report.updated.length) parts.push(`updated ${report.updated.length} (${report.updated.join(', ')})`)
          if (report.failed.length) parts.push(`failed: ${report.failed.map(f => `${f.id}: ${f.error}`).join('; ')}`)
          const text = `Retro fonts sync: ${parts.join('; ') || 'up to date'}${reapplied}`
          return report.ok ? { text } : { text, exitCode: 1 }
        } catch (err) {
          return { text: `Could not sync fonts: ${String(err)}`, exitCode: 1 }
        }
      }
      if (sub === 'uninstall') {
        try {
          let report
          try {
            clearPickerInv()
            report = await uninstallFonts($, root)
          } finally {
            clearPickerInv()
          }
          let reapplied = ''
          if (report.removed.length > 0 || report.retained.length > 0) {
            try {
              const label = await queue(async () => {
                const activeTheme = findTheme((await read($, current)) || (await currentSlug($)))
                const outsideTheme = findTheme(await read($, outside))
                const winFont = (await $.store.get('windowsFont')) !== false
                if (outsideTheme && isOsTheme(outsideTheme)) {
                  const res = await applyOutside($, root, outsideTheme, undefined, true, winFont, undefined, undefined, 'skip')
                  if (outsideTheme.slug === activeTheme?.slug) await update($, appliedFont, () => res.appliedFont)
                  return outsideTheme.label
                }
                return undefined
              })
              if (label) reapplied = `; re-applied ${label} with fallback`
            } catch (err) {
              reapplied = `; re-apply failed (${String(err).slice(0, 80)})`
            }
          }
          const parts: string[] = []
          if (report.removed.length) parts.push(`removed ${report.removed.length} (${report.removed.join(', ')})`)
          else if (!report.retained.length) parts.push('no Themmey-managed fonts installed')
          if (report.retained.length) parts.push(`retained ${report.retained.length} (${report.retained.map(r => `${r.id}: ${r.reason}`).join('; ')})`)
          if (report.warnings.length) parts.push(`warnings: ${report.warnings.join('; ')}`)
          const text = `Retro fonts uninstall (${report.platform}): ${parts.join('; ')}${reapplied}`
          return report.ok ? { text } : { text, exitCode: 1 }
        } catch (err) {
          try {
            await queue(async () => {
              const activeTheme = findTheme((await read($, current)) || (await currentSlug($)))
              const outsideTheme = findTheme(await read($, outside))
              const winFont = (await $.store.get('windowsFont')) !== false
              if (outsideTheme && isOsTheme(outsideTheme)) {
                const res = await applyOutside($, root, outsideTheme, undefined, true, winFont, undefined, undefined, 'skip')
                if (outsideTheme.slug === activeTheme?.slug) await update($, appliedFont, () => res.appliedFont)
              }
            })
          } catch {}
          return { text: `Could not uninstall fonts: ${String(err)}`, exitCode: 1 }
        }
      }
      return { text: `Unknown fonts subcommand "${sub}". Use /${COMMAND} fonts [status | install [slug|all] | sync | uninstall | reset].`, exitCode: 1 }
    }
    const codexMode: CodexSyncMode = restoreMode ? 'agy-only' : tryOnMode ? 'theme-only' : 'full'
    if (query) {
      const theme = findTheme(query)
      if (!theme) return { text: `No theme matches "${query}". Run /${COMMAND} to browse.`, exitCode: 1 }
      if (fontFlag !== undefined) await setWindowsFont($, fontFlag)
      try {
        // After a pick that still writes, and in place of a try-on that still waits: every app ends on this theme.
        tryOn++
        const notes = await queue(() => apply($, theme, tryOnMode, undefined, !tryOnMode, theme, tryOnMode, codexMode))
        return { text: `Theme: ${theme.label} (${notes.join('; ')})` }
      } catch (error) {
        return { text: `Could not apply ${theme.label}: ${String(error)}`, exitCode: 1 }
      }
    }
    if (fontFlag !== undefined) {
      await setWindowsFont($, fontFlag)
      const activeTheme = findTheme((await read($, current)) || (await currentSlug($)))
      if (activeTheme && isOsTheme(activeTheme)) {
        try {
          tryOn++
          // Font-only toggles/previews do not affect Codex .tmTheme or MCode JSON, so skip Codex/MCode sync.
          const notes = await queue(() => apply($, activeTheme, tryOnMode, undefined, !tryOnMode, activeTheme, true, 'skip'))
          return { text: `Retro font: ${fontFlag ? 'on' : 'off'} (${activeTheme.label}; ${notes.join('; ')})` }
        } catch (error) {
          return { text: `Could not update font on ${activeTheme.label}: ${String(error)}`, exitCode: 1 }
        }
      }
      return { text: `Retro font: ${fontFlag ? 'on' : 'off'}` }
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

  on('ui.focus', { requestId: PANE }, (_$, e, next) => ringMove(e, next))

  on('ui.scroll', { requestId: PANE }, async ($, e, next) => {
    if (e.origin.kind !== 'person' || !e.by) return next(e)
    const move = e.by > 0 ? 'down' : 'up'
    await runKey($, () => navigate($, move))
    return {}
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input } = $.ui.resolve(e)
    const [section, text, active, slug, chosen, stored, winFontRaw] = await Promise.all([
      read($, tab), read($, query), read($, searching), read($, highlight), read($, current), $.store.get('favorites'), $.store.get('windowsFont'),
    ])
    syncKeyState(section, active)
    const windowsFont = winFontRaw !== false
    const favorites = storedSlugs(stored)
    const list = themesIn(LIST, section, favorites, text)
    const index = Math.max(0, list.findIndex(theme => theme.slug === slug))
    const theme = list[index]
    const c = (theme ?? DEFAULT_THEME).colors
    const width = e.props.bodyColumns
    const height = e.props.scroll.bodyRows
    if (e.surface === 'terminal') terminalSize = { width, height }
    const missingFontBadge = await missingFontBadgeFor($, theme, windowsFont, false)
    const extraPreviewRows = missingFontBadge ? 1 : 0
    const { columns, cardWidth, visibleRows, preview, footer, hints } = galleryLayout(width, height, active, section, windowsFont, extraPreviewRows)
    const osTag = theme ? themeOs(theme) : undefined
    const prompt = preview && osTag === 'windows'
      ? (theme!.slug === 'powershell' ? 'PS C:\\WINDOWS> ' : 'C:\\WINDOWS> ')
      : preview && osTag === 'mac'
        ? '~ % '
        : preview && osTag === 'linux'
          ? '~/projects $ '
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
    const renderCard = (item: Theme) => {
      const selected = item === theme
      const label = cardLabel(item, Math.max(3, cardWidth - 2 - (chips ? chips + 1 : 0)), item.slug === chosen, favorites.includes(item.slug))
      return <Button key={`card-${item.slug}`} label={label.trimEnd()} plain onPress={() => (leaving ? undefined : applyCard($, item))}>
        <Text bold={selected} color={selected ? c.accent : c.fg}>{(selected ? '> ' : '  ') + label + (chips ? ' ' : '')}</Text>
        {chips ? SWATCHES.map(color => <Text color={item.colors[color]}>{'▇'.repeat(chip)}</Text>) : null}
      </Button>
    }
    return (
      <Box flexDirection="column">
        {preview && theme && <Box flexDirection="column">
          <Text color={c.accent} bold wrap="truncate-end">{`${theme.label}${osTag ? ` · ${osTag}` : ''} · ${theme.dark ? 'dark' : 'light'}${theme.slug === chosen ? ' · current' : ''}`}</Text>
          {missingFontBadge && <Text key="missing-font" color={c.yellow} wrap="truncate-end">{missingFontBadge}</Text>}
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
            const name = item === 'favorites' ? '♥' : item.toUpperCase()
            const label = name + ' ' + count
            return <Button key={`tab-${item}`} plain label={label} onPress={() => { tabNow = item; return runKey($, () => switchTab($, item)) }}>
              <Text bold={item === section} inverse={item === section} color={item === section ? c.accent : c.muted}>{` ${label} `}</Text>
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
        {section === 'os'
          ? osDisplayRows(list, index, visibleRows).map(row =>
              row.kind === 'header'
                ? <Text key={`os-${row.os}`} bold color={c.muted} wrap="truncate-end">{`── ${row.title} (${row.count})`}</Text>
                : renderCard(row.theme),
            )
          : cardRows(list, index, columns, visibleRows).flat().map(renderCard)}
        <Box flexDirection="row" gap={1}>
          <Button key="random" plain label={footer[0]} onPress={() => runKey($, () => navigate($, 'random'))} />
          <Button key="favorite" plain label={footer[1]} onPress={() => runKey($, () => favorite($))} />
          <Button key="search" plain label={footer[2]} onPress={() => { searchingNow = !active; return runKey($, () => changeQuery($, '', !active)) }} />
          {footer[3] && <Button key="font" plain label={footer[3]} onPress={() => runKey($, () => toggleWindowsFont($))} />}
        </Box>
        {hints.map(line => <Text color={c.muted} wrap="truncate-end">{line}</Text>)}
      </Box>
    )
  })

  // Capital label or heading words (FYI:, WAITS ON YOU) and bold paragraph lead-ins (**Verification:**)
  // that open a paragraph: bold in the theme's Claude color (or semantic status tone for STE status leads).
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
          ? Box({ position: 'absolute', top, left, children: [Text({ color: piece.labelTone ?? 'claude', weight: 'bold', ...(INVERSE_LABELS.has(piece.label.replace(/:$/, '')) ? { inverse: true } : {}), children: [piece.label] })] })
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
