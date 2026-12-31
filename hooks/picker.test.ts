import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { EngineInterface, On, UiKeyInput } from 'claude-code'
import { FLIP_NO, FLIP_QUESTION, FLIP_YES, idle, keysDone, NO_HOME, openPicker, pickerKey, ringMove, TRY_ON_MS } from './register'
import { BUNDLED_FONTS, FONT_PROMPT_OPTIONS, fontManifestPath, invalidateFontInventoryCache } from './fonts'
import { DEFAULT_THEME, formatAgyTheme, formatLegacyAgyTheme, isOsTheme, ordered, parseJsonc, preferenceOf, slugOfLiveTheme, toAgyColors, toCodexTheme, toHerdrColors, toLiveTheme, toOrcaRequest, VSCODE_DARK_SCOPE } from './theme'
import { formatMcodeTheme } from './theme'

const list = ordered()
const fallback = DEFAULT_THEME
const nearby = list[list.indexOf(fallback) + 1]!
const pick = list[list.indexOf(fallback) + 3]!
const ansi = list.find(t => t.dark && t.ansi && !isOsTheme(t))!
const light = list.find(t => !t.dark)!
const scheme = (t: typeof fallback) => `Themmey ${t.label}`
const liveName = (t: typeof fallback) => `${scheme(t)} (picker)`
const themeFile = (t: typeof fallback) => `themmey-${t.slug}.json`
const PANE = 'themmey'
const PLUGIN = 'themmey'
const HOME = 'C:/home'
const SETTINGS = `${HOME}/.claude/settings.json`
const WT = 'C:/local/Packages/Microsoft.WindowsTerminal_8wekyb3d8bbwe/LocalState/settings.json'
const WT_PREVIEW = 'C:/local/Packages/Microsoft.WindowsTerminalPreview_8wekyb3d8bbwe/LocalState/settings.json'

const paneProps = (bodyRows: number) => ({
  title: 'Themmey themes',
  isFocused: true,
  bodyColumns: 46,
  placement: 'dock' as const,
  scroll: { offset: 0, bodyRows },
  view: {},
})

const norm = (path: string) =>
  path
    // On POSIX runners, claude-code/testing resolves Windows-style C:/ or \\ paths relative to cwd.
    .replace(/^\/+(?:[^/\\]+\/)+(?=[A-Za-z]:(?:[\\/]|$)|\\\\)/, '')
    .replace(/\//g, '\\')

/** Paths keyed as the engine hands them (backslashes on Windows), looked up either way. */
class Files extends Map<string, string> {
  constructor(readonly normalize = norm) {
    super()
  }

  override get(path: string) {
    return super.get(this.normalize(path))
  }
  override has(path: string) {
    return super.has(this.normalize(path))
  }
  override delete(path: string) {
    return super.delete(this.normalize(path))
  }
  override set(path: string, text: string) {
    return super.set(this.normalize(path), text)
  }
}

/** A file system in memory and a log of everything the plugin asked the outside world for. */
function world(on: On, env: Record<string, string> = {}, extraExists?: (path: string) => boolean, extraRead?: (path: string) => string | undefined, windows = true, customStore = false) {
  // The Windows test engine prepends the current drive to absolute POSIX paths.
  const normalize = windows ? norm : (path: string) => norm(path).replace(/^[A-Za-z]:(?=\\)/, '')
  const files = new Files(normalize)
  for (const [path, text] of [
    // Another local mod, so ~/.claude/mods exists and the accent file is written.
    [`${HOME}/.claude/mods/other-mod/hooks.json`, '{}'],
    [SETTINGS, JSON.stringify({ env: { A: '1' }, theme: preferenceOf(fallback) }, null, 2)],
    [
      WT,
      JSON.stringify({
        schemes: [{ name: scheme(fallback) }],
        profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback) }] },
      }),
    ],
  ] as const) files.set(path, text)
  const log = {
    toasts: [] as string[], config: [] as unknown[], opened: [] as unknown[], closed: [] as string[], asked: [] as string[], answer: FLIP_YES, fontAnswer: 'Skip this time (use fallback)',
    onAsk: undefined as ((header: string) => void) | undefined,
    onExists: undefined as ((path: string) => Promise<void> | void) | undefined,
    // A slow disk: a write to this path ends only when the test lets it.
    slow: undefined as { path: string; done: Promise<void> } | undefined,
    writeFail: undefined as ((path: string, text: string) => void) | undefined,
    removeFail: undefined as ((path: string) => void) | undefined,
  }
  // Paths the engine keeps closed to a plugin's write.
  const sealed = new Set<string>()
  if (!customStore) mock.store(on)
  mock.env(on, windows ? { USERPROFILE: HOME, LOCALAPPDATA: 'C:/local', ...env } : env)
  // A path exists when it is a file, or a folder that holds one.
  on('fs.exists', async (_$, e) => {
    await log.onExists?.(e.path)
    return {
      value: files.has(e.path) || [...files.keys()].some(k => k.startsWith(`${normalize(e.path)}\\`)) || extraExists?.(e.path) === true,
    }
  })
  on('fs.read', async (_$, e) => {
    const text = files.get(e.path) ?? extraRead?.(e.path)
    if (text === undefined) throw new Error(`ENOENT ${e.path}`)
    return { value: text }
  })
  on('fs.write', async (_$, e) => {
    if (sealed.has(norm(e.path)) || sealed.has(normalize(e.path))) throw new Error('a Claude Code settings file is not for plugins')
    const raw = e as { text?: string; base64?: string; ifVersion?: number }
    const content = typeof raw.text === 'string' ? raw.text : raw.base64 !== undefined ? atob(raw.base64) : ''
    log.writeFail?.(e.path, content)
    if (log.slow && norm(log.slow.path) === norm(e.path)) await log.slow.done
    if (raw.ifVersion === 0) {
      if (files.has(e.path)) return { value: { isSet: false, version: 0 } }
      files.set(e.path, content)
      return { value: { isSet: true, version: 1 } }
    }
    files.set(e.path, content)
    if (raw.ifVersion !== undefined) return { value: { isSet: true, version: raw.ifVersion + 1 } }
    return { value: undefined }
  })
  on('fs.remove', async (_$, e) => {
    log.removeFail?.(e.path)
    if (log.slow && norm(log.slow.path) === norm(e.path)) await log.slow.done
    if (!files.has(e.path)) throw new Error(`ENOENT ${e.path}`)
    files.delete(e.path)
    return { value: undefined }
  })
  // The engine refuses a plugin's theme change: the row changes only through its /theme dialog (seen live 2026-10-05).
  on('config.set', async (_$, e) => {
    log.config.push(e.value)
    return { deny: 'only its dialog changes it' }
  })
  on('ui.toast', async (_$, e) => {
    log.toasts.push(e.text)
    return { value: undefined }
  })
  // The person's answer when a pick would turn the terminals between dark and light, or prompt for a missing retro font.
  on('tool.call', async (_$, e, next) => {
    if (e.tool !== 'AskUserQuestion') return next(e)
    const q = e.questions[0]!
    const question = q.question
    log.asked.push(question)
    log.onAsk?.(q.header ?? '')
    const answer = q.header === 'Retro Font' ? log.fontAnswer : log.answer
    return { result: { questions: e.questions, answers: { [question]: answer } } } as never
  })
  on('ui.open', async (_$, e) => {
    log.opened.push(e)
    return { value: { isPlaced: true as const } }
  })
  on('ui.close', async (_$, e) => {
    log.closed.push(e.id)
    return { value: undefined }
  })
  on('command.register', async (_$, e) => ({ value: { command: e.name } }))
  on('session.start', async (_$, e) => ({ cwd: e.cwd }))
  return { files, log, sealed }
}

const START = { cwd: HOME, surface: 'terminal' as const, isInteractive: true }
const LIVE = 'custom:themmey'
const LIVE_FILE = `${HOME}/.claude/themes/themmey.json`
const RESTART = '. Restart Claude Code one time to see it here.'
const RUN = { command: 'themmey', origin: { kind: 'composer' as const }, presentation: { isFullscreen: true, columns: 160 } }
const person = { kind: 'person' as const }
const pane = { component: 'Pane' as const, requestId: PANE, plugin: PLUGIN }
// The kit's key driver only drives Client elements. Exercise the registered pane
// handler with fresh session atoms and a store that can be shared across worlds.
function keyWorld(
  store = new Map<string, { value: unknown; version: number }>(),
  hooks?: {
    onStateGet?: (key: string) => Promise<void>
    onStoreGet?: (key: string) => Promise<void>
    onRead?: (path: string) => void
    onStat?: (path: string) => void
    onWrite?: (path: string) => void
    onRetroRelease?: () => void
    onList?: (path: string) => Promise<Array<{ name: string; kind: 'file' }>>
  },
  env: Record<string, string | undefined> = { USERPROFILE: HOME, LOCALAPPDATA: 'C:/local' },
) {
  const state = new Map<string, unknown>([['highlight', fallback.slug], ['tab', 'dark']])
  const written = new Map<string, string>()
  const fileVersions = new Map<string, number>()
  const passed: string[] = []
  const closed: string[] = []
  const timers: (() => Promise<void>)[] = []
  let pause: { path: string; done: Promise<void> } | undefined
  const sealed = new Set<string>()
  const readSealed = new Set<string>()
  const storeFail = { retroLockGet: false }
  const host = {
    state: {
      get: async ({ key }: { key: string }) => {
        if (hooks?.onStateGet) await hooks.onStateGet(key)
        return { value: state.get(key), version: 0 }
      },
      set: async ({ key }: { key: string }, value: unknown) => { state.set(key, value); return { isSet: true } },
    },
    store: {
      get: async (key: string, options?: unknown) => {
        if (hooks?.onStoreGet) await hooks.onStoreGet(key)
        if (key === 'retroLock' && storeFail.retroLockGet) throw new Error('retroLock store unavailable')
        return options ? store.get(key) ?? { version: 0 } : store.get(key)?.value
      },
      set: async (key: string, value: unknown, { ifVersion }: { ifVersion: number }) => {
        if ((store.get(key)?.version ?? 0) !== ifVersion) return { isSet: false }
        store.set(key, { value, version: ifVersion + 1 })
        if (key === 'retroLock' && value === null) hooks?.onRetroRelease?.()
        return { isSet: true }
      },
    },
    env: { get: async (key: string) => env[key] },
    fs: {
      list: async (path: string) => (hooks?.onList ? hooks.onList(path) : []),
      exists: async (path: string) => written.has(path),
      read: async (path: string) => {
      hooks?.onRead?.(path)
      if (readSealed.has(norm(path))) throw new Error(`unreadable: ${path}`)
      return written.get(path)
    },
      stat: async (path: string) => {
        if (!written.has(path)) throw new Error(`ENOENT: ${path}`)
        const ver = fileVersions.get(path) ?? 1
        fileVersions.set(path, ver)
        hooks?.onStat?.(path)
        return { version: ver }
      },
      write: async (path: string, text: string, opts?: { ifVersion?: number }) => {
        if (sealed.has(norm(path))) throw new Error(`sealed: ${path}`)
        if (pause && norm(pause.path) === norm(path)) await pause.done
        hooks?.onWrite?.(path)
        if (opts?.ifVersion !== undefined) {
          const curVer = written.has(path) ? (fileVersions.get(path) ?? 1) : 0
          if (curVer !== opts.ifVersion) return { isSet: false, version: curVer }
        }
        const nextVer = (written.has(path) ? (fileVersions.get(path) ?? 1) : 0) + 1
        fileVersions.set(path, nextVer)
        written.set(path, text)
        return { isSet: true, version: nextVer }
      } },
    config: { set: async () => ({}) },
    ui: { invalidate: async () => {}, toast: () => {}, open: async () => ({ isPlaced: true }),
      close: async ({ id }: { id: string }) => { closed.push(id) } },
    clock: { after: (_ms: number, fn: () => Promise<void>) => { timers.push(fn) }, sleep: async () => {} },
  }
  const open = () => openPicker(host as unknown as EngineInterface)
  // The answer to the key alone, as Claude Code waits for it; `key` waits for the key's work too.
  const answer = (key: string, modifiers: Pick<UiKeyInput, 'shift' | 'ctrl' | 'meta'> = {}) =>
    pickerKey(host as unknown as EngineInterface, { ...pane, key, ...modifiers }, async e => { passed.push(e.key); return {} })
  const key = async (key: string, modifiers: Pick<UiKeyInput, 'shift' | 'ctrl' | 'meta'> = {}) => {
    const answered = await answer(key, modifiers)
    await keysDone()
    return answered
  }
  return { key, answer, host, open, state, store, passed, closed, written, fileVersions, timers, sealed, readSealed, storeFail, setPause: (path?: string, done?: Promise<void>) => { pause = path && done ? { path, done } : undefined } }
}
const mount = ($: Engine, bodyRows = 30) =>
  $.ui.mount({ ...pane, surface: 'terminal', props: paneProps(bodyRows) })
const open = async ($: Engine) => {
  await $.session.start(START)
  await $.command.run({ ...RUN, args: '' })
}
// The engine runs its own copy of the plugin: its queue of applies is given time to empty, since idle() sees only this file's copy.
const drained = async () => {
  for (let i = 0; i < 2000; i++) await Promise.resolve()
}
const named = (theme: typeof fallback) => `${theme.label} · ${theme.dark ? 'dark' : 'light'}`

test('the picker pane validates on terminal, previews the highlighted card, and applies the selected theme', async ($, on) => {
  const { files, log } = world(on)
  const clock = mock.clock(on)
  await $.session.start(START)

  // /themmey with no argument opens the focused pane on the current theme.
  const opened = await $.command.run({ ...RUN, args: '' })
  expect(opened.text).toContain('picker opened')
  expect(log.opened[0]).toMatchObject({ id: PANE, focus: true, closeOnEscape: true })

  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', component: 'Pane', requestId: PANE, props: paneProps(30) })
  expect(await ui.find({ type: 'Text', text: `${named(fallback)} · current` })).toBeDefined()
  expect(await ui.find({ type: 'Raster', key: 'swatch' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'tab-dark' })).toMatchObject({ props: { label: 'DARK ' + list.filter(t => t.dark).length } })
  await $.ui.scroll({ ...pane, offset: 1, by: 3, bodyRows: 30, contentRows: 40, pointer: { column: 4, row: 8 }, origin: person })
  expect(await ui.find({ type: 'Text', text: named(list[list.indexOf(fallback) + 1]!) })).toBeDefined()
  await ui.press({ key: 'card-' + pick.slug })
  await clock.advance(1)

  const theme = JSON.parse(files.get(`${HOME}/.claude/themes/${themeFile(pick)}`)!)
  expect(theme.name).toBe(scheme(pick))
  expect(theme.base).toBe('dark-daltonized')
  // The preference names the live file, which holds the same colors under a name of its own.
  expect(log.config).toEqual([LIVE])
  expect(JSON.parse(files.get(SETTINGS)!).theme).toBe(LIVE)
  const liveTheme = JSON.parse(files.get(LIVE_FILE)!)
  expect(liveTheme.name).toBe(liveName(pick))
  expect(liveTheme.overrides).toEqual(theme.overrides)
  expect(liveTheme.base).toBe(theme.base)
  expect(JSON.parse(files.get(SETTINGS)!).env).toEqual({ A: '1' })
  const wt = JSON.parse(files.get(WT)!)
  expect(wt.profiles.list[0].colorScheme).toBe(scheme(pick))
  expect(JSON.parse(files.get(`${HOME}/.claude/mods/theme-accent.json`)!).name).toBe(pick.label)
  // This session started on the default theme's own file: Claude Code shows the live file from its next start.
  expect(log.toasts).toEqual([`Theme: ${pick.label}${RESTART}`])
  expect(log.closed).toEqual([PANE])
  // Backups were taken before settings.json and Windows Terminal were changed.
  expect([...files.keys()].some(k => k.startsWith(norm(`${HOME}/.claude/backups/settings/claude/settings.json.`)))).toBe(true)
  expect([...files.keys()].some(k => k.startsWith(norm(`${HOME}/.claude/backups/settings/windows-terminal/wt-settings.json.`)))).toBe(true)

  await $.command.run({ ...RUN, args: '' })
  expect(await ui.find({ type: 'Text', text: `${named(pick)} · current` })).toBeDefined()
  await ui.unmount()
})

test('a pick sets the status line --theme argument so every session redraws it; no argument, no change', async ($, on) => {
  const { files } = world(on)
  const command = 'node C:/home/.claude/statusline-usage.mjs'
  const settings = (statusLine: string) =>
    JSON.stringify({ env: { A: '1' }, statusLine: { type: 'command', command: statusLine, padding: 0 }, theme: LIVE }, null, 2) + '\n'
  files.set(SETTINGS, settings(`${command} --theme themmey-${fallback.slug}`))
  await $.session.start(START)
  const done = await $.command.run({ ...RUN, args: pick.slug })
  expect(done.text).toContain('status line theme')
  // Only the argument changed: the rest of the file is byte for byte the same.
  expect(files.get(SETTINGS)).toBe(settings(`${command} --theme themmey-${pick.slug}`))
  // The same theme again: settings.json is not written.
  const backups = [...files.keys()].filter(k => k.includes(norm('/backups/settings/claude/'))).length
  await $.command.run({ ...RUN, args: pick.slug })
  expect([...files.keys()].filter(k => k.includes(norm('/backups/settings/claude/'))).length).toBe(backups)

  // A status line without --theme is left alone.
  files.set(SETTINGS, settings(command))
  const other = await $.command.run({ ...RUN, args: nearby.slug })
  expect(other.text).not.toContain('status line')
  expect(files.get(SETTINGS)).toBe(settings(command))
})

test('a fresh home: the tab Windows Terminal profile gets the scheme, and no mods folder is made', async ($, on) => {
  const { files } = world(on, { WT_PROFILE_ID: '{574E775E-4F2A-5B96-AC1E-A2962A402336}' })
  files.delete(norm(`${HOME}/.claude/mods/other-mod/hooks.json`))
  files.delete(norm(SETTINGS))
  files.set(
    WT,
    JSON.stringify({
      defaultProfile: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}',
      profiles: {
        list: [
          { guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', name: 'Windows PowerShell' },
          { guid: '{574e775e-4f2a-5b96-ac1e-a2962a402336}', name: 'PowerShell' },
        ],
      },
    }),
  )
  await $.session.start(START)
  const done = await $.command.run({ ...RUN, args: pick.slug })
  expect(done.text).toContain('Windows Terminal scheme')
  const wt = JSON.parse(files.get(WT)!)
  expect(wt.profiles.list[0].colorScheme).toBeUndefined()
  expect(wt.profiles.list[1].colorScheme).toBe(scheme(pick))
  expect([...files.keys()].some(k => k.includes(norm('/.claude/mods/')))).toBe(false)
  // No settings.json before: one is made that holds only the theme.
  expect(JSON.parse(files.get(SETTINGS)!)).toEqual({ theme: LIVE })
})

test('a short list slides one line at a time and keeps the highlight in view', async ($, on) => {
  world(on)
  mock.clock(on)
  await open($)
  const ui = await mount($, 10)
  expect(await ui.find({ type: 'Box', key: 'mock' })).toBeUndefined()
  await ui.press({ key: 'tab-dark' })
  const wheel = () => $.ui.scroll({ ...pane, offset: 1, by: 1, bodyRows: 10, contentRows: 40, pointer: { column: 4, row: 8 }, origin: person })
  for (let i = 0; i < 7; i++) await wheel()
  expect(await ui.find({ type: 'Button', key: 'card-' + list[7]!.slug })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'card-' + list[0]!.slug })).toBeUndefined()
  await ui.redraw(paneProps(30))
  expect(await ui.find({ type: 'Text', text: named(list[7]!) })).toBeDefined()
  await ui.unmount()
})

test('moving tries each theme on in every app once it rests; Esc puts back the theme the picker opened on', async ($, on) => {
  const { files, log } = world(on)
  const clock = mock.clock(on)
  await open($)
  const ui = await mount($)
  const wheel = () => $.ui.scroll({ ...pane, offset: 1, by: 1, bodyRows: 30, contentRows: 40, pointer: { column: 4, row: 8 }, origin: person })
  const before = files.get(LIVE_FILE)
  await wheel()
  await clock.advance(TRY_ON_MS - 20)
  await wheel()
  // Only the theme the highlight rests on is tried on, quietly, in every app: nothing changes while it moves.
  await clock.advance(TRY_ON_MS - 1)
  expect(files.get(LIVE_FILE)).toBe(before)
  await clock.advance(1)
  const tried = list[list.indexOf(fallback) + 2]!
  expect(TRY_ON_MS).toBeLessThanOrEqual(200)
  expect(JSON.parse(files.get(LIVE_FILE)!).name).toBe(liveName(tried))
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe(scheme(tried))
  expect(log.toasts).toEqual([])
  // One backup per file for the whole pick, not one per try-on.
  await wheel()
  await clock.advance(500)
  expect([...files.keys()].filter(k => k.includes(norm('/backups/settings/windows-terminal/'))).length).toBe(1)
  await ui.unmount()
  // Esc (the test engine has no ui.key: the hook is called directly) puts back the theme the picker opened on.
  const keys = keyWorld()
  keys.state.set('current', fallback.slug)
  await keys.open()
  keys.state.set('current', tried.slug)
  await keys.key('escape')
  expect(keys.closed).toEqual([PANE])
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(JSON.parse(keys.written.get(LIVE_FILE)!).name).toBe(liveName(fallback))
})

test('a picker opened on a theme that is not ours shows a highlight in the pane only; Enter makes the first write', async ($, on) => {
  const { files, log } = world(on)
  // The first run: Claude Code draws one of its own themes, so Esc would have no theme to put back.
  files.set(SETTINGS, JSON.stringify({ env: { A: '1' }, theme: 'dark' }, null, 2))
  const clock = mock.clock(on)
  await $.session.start(START)
  const first = await $.command.run({ ...RUN, args: '' })
  expect(first.text).toContain('↑↓ to preview, Enter to apply, Esc to close.')
  const ui = await mount($)
  const before = [...files]
  await $.ui.scroll({ ...pane, offset: 1, by: 1, bodyRows: 30, contentRows: 40, pointer: { column: 4, row: 8 }, origin: person })
  await clock.advance(500)
  await drained()
  // No file and no setting changed: Esc has nothing to undo.
  expect([...files]).toEqual(before)
  expect(log.config).toEqual([])
  await ui.press({ key: 'card-' + nearby.slug })
  await clock.advance(1)
  await drained()
  expect(JSON.parse(files.get(SETTINGS)!).theme).toBe(LIVE)
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe(scheme(nearby))
  await ui.unmount()
  // The kept theme is one of ours: the next picker tries a highlight on, and its Esc goes back to the kept theme.
  const next = await $.command.run({ ...RUN, args: '' })
  expect(next.text).toContain('↑↓ to try on, Enter to keep, Esc to undo.')
})

test('a highlight that goes back to the theme in use while another try-on still writes puts every app back', async ($, on) => {
  const { files, log } = world(on)
  const clock = mock.clock(on)
  await open($)
  const ui = await mount($)
  const wheel = (by: number) => $.ui.scroll({ ...pane, offset: 1, by, bodyRows: 30, contentRows: 40, pointer: { column: 4, row: 8 }, origin: person })
  let finish = () => {}
  log.slow = { path: WT, done: new Promise(resolve => { finish = resolve }) }
  await wheel(1)
  await clock.advance(TRY_ON_MS)
  // The first try-on waits on Windows Terminal's file; the highlight goes back to the theme the picker opened on.
  expect(JSON.parse(files.get(LIVE_FILE)!).name).toBe(liveName(nearby))
  await wheel(-1)
  await clock.advance(TRY_ON_MS)
  finish()
  await drained()
  expect(JSON.parse(files.get(LIVE_FILE)!).name).toBe(liveName(fallback))
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe(scheme(fallback))
  await ui.unmount()
})

test('/themmey <name> waits for a try-on that still writes, and no try-on runs after it; a failed apply does not stop the next', async ($, on) => {
  const { files, log, sealed } = world(on)
  const clock = mock.clock(on)
  await open($)
  const ui = await mount($)
  const wheel = () => $.ui.scroll({ ...pane, offset: 1, by: 1, bodyRows: 30, contentRows: 40, pointer: { column: 4, row: 8 }, origin: person })
  let finish = () => {}
  log.slow = { path: WT, done: new Promise(resolve => { finish = resolve }) }
  await wheel()
  await clock.advance(TRY_ON_MS)
  // The try-on still writes Windows Terminal's file when the named theme comes: every app ends on the named one.
  const run = $.command.run({ ...RUN, args: pick.slug })
  await clock.advance(1)
  expect(JSON.parse(files.get(LIVE_FILE)!).name).toBe(liveName(nearby))
  finish()
  expect((await run).text).toContain(`Theme: ${pick.label}`)
  expect(JSON.parse(files.get(LIVE_FILE)!).name).toBe(liveName(pick))
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe(scheme(pick))
  // A try-on that still waited for the highlight to rest does not run after the named theme.
  log.slow = undefined
  await wheel()
  const direct = await $.command.run({ ...RUN, args: ansi.slug })
  expect(direct.text).toContain(`Theme: ${ansi.label}`)
  await clock.advance(TRY_ON_MS)
  await drained()
  expect(JSON.parse(files.get(LIVE_FILE)!).name).toBe(liveName(ansi))
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe(scheme(ansi))
  // A named theme that cannot be written answers with the failure, and the next one is applied.
  sealed.add(norm(`${HOME}/.claude/themes/${themeFile(nearby)}`))
  const failed = await $.command.run({ ...RUN, args: nearby.slug })
  expect(failed.exitCode).toBe(1)
  expect(failed.text).toContain(`Could not apply ${nearby.label}`)
  const next = await $.command.run({ ...RUN, args: pick.slug })
  expect(next.text).toContain(`Theme: ${pick.label}`)
  expect(JSON.parse(files.get(LIVE_FILE)!).name).toBe(liveName(pick))
  await ui.unmount()
})

test('a prompt that follows /theme while a try-on still writes makes its own backup', async ($, on) => {
  const { files, log } = world(on)
  on('prompt.submit', async (_$, e) => ({ text: e.text }))
  const clock = mock.clock(on)
  await open($)
  const ui = await mount($)
  const wheel = () => $.ui.scroll({ ...pane, offset: 1, by: 1, bodyRows: 30, contentRows: 40, pointer: { column: 4, row: 8 }, origin: person })
  const copies = () => [...files.keys()].filter(k => k.includes(norm('/backups/settings/windows-terminal/'))).length
  await wheel()
  await clock.advance(TRY_ON_MS)
  await drained()
  expect(copies()).toBe(1)
  // The second try-on waits on the accent file. Its Windows Terminal write is done: one backup for the pick.
  let finish = () => {}
  log.slow = { path: `${HOME}/.claude/mods/theme-accent.json`, done: new Promise(resolve => { finish = resolve }) }
  await wheel()
  await clock.advance(TRY_ON_MS)
  await drained()
  expect(copies()).toBe(1)
  // Claude Code's /theme names another theme. The prompt's write is not the pick's: the file it changes is backed up.
  files.set(SETTINGS, JSON.stringify({ theme: preferenceOf(ansi) }, null, 2))
  const sent = $.prompt.submit(typed('hello'))
  await drained()
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe(scheme(ansi))
  expect(copies()).toBe(2)
  finish()
  await sent
  await drained()
  await ui.unmount()
})

test('a picker opened again before a kept theme is written opens on that theme, and its Esc keeps it', async () => {
  const keys = keyWorld()
  keys.state.set('current', fallback.slug)
  await keys.open()
  keys.state.set('highlight', pick.slug)
  await keys.key('return')
  // The pane is closed and the writes have not started: the picker opens again.
  await keys.open()
  expect(keys.state.get('highlight')).toBe(pick.slug)
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(JSON.parse(keys.written.get(LIVE_FILE)!).name).toBe(liveName(pick))
  await keys.key('escape')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(JSON.parse(keys.written.get(LIVE_FILE)!).name).toBe(liveName(pick))
  // The same after an Esc that still puts the first theme back: the next picker opens on that one.
  await keys.open()
  keys.state.set('highlight', nearby.slug)
  keys.state.set('current', nearby.slug)
  await keys.key('escape')
  await keys.open()
  expect(keys.state.get('highlight')).toBe(pick.slug)
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  await keys.key('escape')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(JSON.parse(keys.written.get(LIVE_FILE)!).name).toBe(liveName(pick))
})

test('the Store and Preview builds of Windows Terminal both get the scheme, each with its own backup', async ($, on) => {
  const { files } = world(on)
  files.set(WT_PREVIEW, files.get(WT)!)
  await $.session.start(START)
  const done = await $.command.run({ ...RUN, args: pick.slug })
  expect(done.text).toContain('Windows Terminal scheme')
  for (const path of [WT, WT_PREVIEW]) expect(JSON.parse(files.get(path)!).profiles.list[0].colorScheme).toBe(scheme(pick))
  expect([...files.keys()].filter(k => k.includes(norm('/backups/settings/windows-terminal/'))).length).toBe(2)
})

test('no home folder: a named theme answers with the reason, and nothing is written', async ($, on) => {
  const { files } = world(on, { USERPROFILE: '' })
  on('prompt.submit', async (_$, e) => ({ text: e.text }))
  const before = [...files.entries()]
  await $.session.start(START)
  const failed = await $.command.run({ ...RUN, args: pick.slug })
  expect(failed.exitCode).toBe(1)
  expect(failed.text).toContain(NO_HOME)
  await $.prompt.submit(typed('hello'))
  expect([...files.entries()]).toEqual(before)
})

test('a click applies the clicked card', async ($, on) => {
  const { files, log } = world(on)
  const clock = mock.clock(on)
  await $.session.start(START)
  await $.command.run({ ...RUN, args: '' })
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', component: 'Pane', requestId: PANE, props: paneProps(30) })
  expect(await ui.find({ type: 'Text', text: named(fallback) + ' · current' })).toBeDefined()
  await ui.press({ key: 'card-' + nearby.slug })
  await clock.advance(1)
  expect(JSON.parse(files.get(SETTINGS)!).theme).toBe(LIVE)
  expect(JSON.parse(files.get(LIVE_FILE)!).name).toBe(liveName(nearby))
  expect(log.toasts).toEqual([`Theme: ${nearby.label}${RESTART}`])
  expect(log.closed).toEqual([PANE])
  await ui.unmount()
})

test('/themmey <name> applies directly; an unknown name fails', async ($, on) => {
  const { files } = world(on)
  await $.session.start(START)
  const ok = await $.command.run({ ...RUN, args: light.slug })
  expect(ok.text).toContain(`Theme: ${light.label}`)
  expect(JSON.parse(files.get(`${HOME}/.claude/themes/${themeFile(light)}`)!).base).toBe('light-daltonized')
  const direct = await $.command.run({ ...RUN, args: ansi.slug })
  expect(direct.text).toContain(`Theme: ${ansi.label}`)
  expect(JSON.parse(files.get(`${HOME}/.claude/themes/${themeFile(ansi)}`)!).name).toBe(scheme(ansi))
  expect(JSON.parse(files.get(LIVE_FILE)!).name).toBe(liveName(ansi))
  expect(JSON.parse(files.get(SETTINGS)!).theme).toBe(LIVE)
  expect(direct.text).toContain('Claude Code changes after a restart')
  const bad = await $.command.run({ ...RUN, args: 'not-a-theme' })
  expect(bad.exitCode).toBe(1)
})

test('each backup goes in its section folder under ~/.claude/backups, with the same file name', async ($, on) => {
  const { files } = world(on)
  const themePath = `${HOME}/.claude/themes/${themeFile(pick)}`
  const oldSettings = files.get(SETTINGS)!
  const oldWt = files.get(WT)!
  files.set(themePath, '{"name":"old entry"}')
  await $.session.start(START)
  await $.command.run({ ...RUN, args: pick.slug })

  const root = norm(`${HOME}/.claude/backups/`)
  const under = (folder: string, name: string) => [...files.keys()].filter(k => k.startsWith(norm(`${root}${folder}/${name}.`)))
  const settingsCopies = under('settings/claude', 'settings.json')
  const wtCopies = under('settings/windows-terminal', 'wt-settings.json')
  const themeCopies = under('themes', themeFile(pick))
  expect(settingsCopies.length).toBe(1)
  expect(wtCopies.length).toBe(1)
  expect(themeCopies.length).toBe(1)
  // Each copy holds the file as it was before the change.
  expect(files.get(settingsCopies[0]!)).toBe(oldSettings)
  expect(files.get(wtCopies[0]!)).toBe(oldWt)
  expect(files.get(themeCopies[0]!)).toBe('{"name":"old entry"}')
  // No backup is left flat in ~/.claude/backups.
  const flat = [...files.keys()].filter(k => k.startsWith(root) && !k.slice(root.length).includes(norm('/')))
  expect(flat).toEqual([])
})

const typed = (text: string) => ({ text, wait: false, origin: { kind: 'composer' as const } })
const accentName = (files: Files) => JSON.parse(files.get(`${HOME}/.claude/mods/theme-accent.json`) ?? '{}').name
const backups = (files: Files) => [...files.keys()].filter(k => k.includes(norm('/.claude/backups/'))).length

test('/theme sets one of our themes: the next prompt brings Windows Terminal and the accent file along', async ($, on) => {
  const { files } = world(on)
  on('prompt.submit', async (_$, e) => ({ text: e.text }))
  await $.session.start(START)
  await $.command.run({ ...RUN, args: pick.slug })
  expect(accentName(files)).toBe(pick.label)

  // Claude Code's /theme writes only settings.json.
  files.set(SETTINGS, JSON.stringify({ env: { A: '1' }, theme: preferenceOf(ansi) }, null, 2))
  await $.prompt.submit(typed('hello'))
  expect(accentName(files)).toBe(ansi.label)
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe(scheme(ansi))
  // settings.json is left as the person set it.
  expect(JSON.parse(files.get(SETTINGS)!).theme).toBe(preferenceOf(ansi))

  // In step: the next prompt writes nothing.
  const before = backups(files)
  await $.prompt.submit(typed('again'))
  expect(backups(files)).toBe(before)

  // A built-in theme is not ours: nothing follows.
  files.set(SETTINGS, JSON.stringify({ theme: 'dark' }, null, 2))
  await $.prompt.submit(typed('dark now'))
  expect(accentName(files)).toBe(ansi.label)
  expect(backups(files)).toBe(before)
})

test('a session that started on the live file shows each pick at once: no restart', async ($, on) => {
  const { files, log } = world(on)
  on('prompt.submit', async (_$, e) => ({ text: e.text }))
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify({ name: liveName(nearby), base: 'dark-daltonized', overrides: {} }))
  await $.session.start(START)

  // The picker opens on the theme the live file holds.
  await $.command.run({ ...RUN, args: '' })
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', component: 'Pane', requestId: PANE, props: paneProps(30) })
  expect(await ui.find({ type: 'Text', text: `${named(nearby)} · current` }), 'live theme is current').toBeDefined()
  await ui.unmount()

  const done = await $.command.run({ ...RUN, args: pick.slug })
  expect(done.text).not.toContain('restart')
  expect(JSON.parse(files.get(LIVE_FILE)!).name).toBe(liveName(pick))
  // settings.json already names the live file: it is not written again.
  expect(files.get(SETTINGS)).toBe(JSON.stringify({ theme: LIVE }, null, 2))
  // The old live file was backed up before it was rewritten.
  expect([...files.keys()].some(k => k.startsWith(norm(`${HOME}/.claude/backups/themes/themmey.json.`)))).toBe(true)
  // Dark to light asks first: other open windows keep their old colors.
  expect(log.asked).toEqual([])
  const lit = await $.command.run({ ...RUN, args: light.slug })
  expect(log.asked).toEqual([FLIP_QUESTION])
  expect(lit.text).toContain('Windows Terminal')
  expect(JSON.parse(files.get(LIVE_FILE)!).base).toBe('light-daltonized')
  expect(log.toasts).toEqual([`Theme: ${pick.label}`, `Theme: ${light.label}`])

  // Another session's picker writes the same preference: nothing changes here.
  await $.prompt.submit(typed('hello'))
  expect(accentName(files)).toBe(light.label)

  // /theme picks a theme's own file: Claude Code draws that file now, so the next pick needs a restart again.
  files.set(SETTINGS, JSON.stringify({ theme: preferenceOf(nearby) }, null, 2))
  await $.prompt.submit(typed('after /theme'))
  expect(accentName(files)).toBe(nearby.label)
  await $.command.run({ ...RUN, args: pick.slug })
  expect(log.toasts[log.toasts.length - 1]).toBe(`Theme: ${pick.label}${RESTART}`)
  expect(JSON.parse(files.get(SETTINGS)!).theme).toBe(LIVE)
})

test('settings.json closed to plugins: the pick names the /theme step and opens /theme; after the selection, picks show at once', async ($, on) => {
  const { files, log, sealed } = world(on)
  const clock = mock.clock(on)
  const ran: string[] = []
  on('prompt.submit', async (_$, e) => ({ text: e.text }))
  // Claude Code refuses a plugin's write to its settings file (seen in 2.1.334).
  sealed.add(norm(SETTINGS))
  on('command.run', { command: 'theme' }, async () => {
    ran.push('theme')
    return { text: '' }
  })
  const before = files.get(SETTINGS)
  await $.session.start(START)

  const select = `Select "${liveName(pick)}" in /theme one time`
  const done = await $.command.run({ ...RUN, args: pick.slug })
  expect(done.text).toContain(`Claude Code: select "${liveName(pick)}" in /theme one time`)
  expect(done.text).not.toContain('restart')
  expect(log.toasts).toEqual([`Theme: ${pick.label}. ${select} to see it here.`])
  // The settings file is as it was; the live file is ready for the selection.
  expect(files.get(SETTINGS)).toBe(before)
  expect(JSON.parse(files.get(LIVE_FILE)!).name).toBe(liveName(pick))
  // The terminals wait: a light terminal under Claude Code's old dark theme would hide the typed text.
  expect(done.text).toContain('terminals wait')
  expect(accentName(files)).not.toBe(pick.label)
  // /theme opens after the pick's own hook has returned, not inside it.
  expect(ran).toEqual([])
  await clock.advance(1000)
  expect(ran).toEqual(['theme'])

  // The person selects the live file in /theme: Claude Code writes the preference and draws the live file.
  files.set(SETTINGS, JSON.stringify({ env: { A: '1' }, theme: LIVE }, null, 2))
  // The terminals follow the waiting theme once the selection is seen.
  await clock.advance(2000)
  expect(accentName(files)).toBe(pick.label)
  await $.prompt.submit(typed('selected'))
  const next = await $.command.run({ ...RUN, args: nearby.slug })
  expect(next.text).not.toContain('in /theme')
  expect(next.text).not.toContain('restart')
  expect(log.toasts[log.toasts.length - 1]).toBe(`Theme: ${nearby.label}`)
  await clock.advance(1000)
  expect(ran).toEqual(['theme'])
})

test('a pick that turns the terminals light can keep them as they are; a pick of the same brightness asks nothing', async ($, on) => {
  const { files, log } = world(on)
  await $.session.start(START)
  await $.command.run({ ...RUN, args: pick.slug })
  expect(log.asked).toEqual([])
  expect(accentName(files)).toBe(pick.label)
  log.answer = FLIP_NO
  const kept = await $.command.run({ ...RUN, args: light.slug })
  expect(log.asked).toEqual([FLIP_QUESTION])
  expect(kept.text).toContain('terminals kept their colors')
  expect(accentName(files)).toBe(pick.label)
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe(scheme(pick))
})

test('Tab cycles in both directions and random stays within its tab', async () => {
  const { key, state } = keyWorld()
  await key('tab')
  expect(state.get('tab')).toBe('light')
  expect(state.get('highlight')).toBe(light.slug)
  for (let i = 0; i < 4; i++) {
    await key('r')
    expect(list.find(t => t.slug === state.get('highlight'))?.dark).toBe(false)
  }
  await key('tab')
  expect(state.get('tab')).toBe('os')
  expect(isOsTheme(list.find(t => t.slug === state.get('highlight'))!)).toBe(true)
  for (let i = 0; i < 4; i++) {
    await key('r')
    expect(isOsTheme(list.find(t => t.slug === state.get('highlight'))!)).toBe(true)
  }
  await key('tab')
  expect(state.get('tab')).toBe('favorites')
  await key('r')
  expect(state.get('highlight')).toBe('')
  await key('tab')
  expect(state.get('tab')).toBe('dark')
  await key('tab', { shift: true })
  expect(state.get('tab')).toBe('favorites')
  await key('tab', { shift: true })
  expect(state.get('tab')).toBe('os')
})

test('f saves favorites across worlds and removes the final favorite', async () => {
  const first = keyWorld()
  await first.key('f')
  expect(first.store.get('favorites')?.value).toEqual([fallback.slug])
  const second = keyWorld(first.store)
  await second.key('tab', { shift: true })
  expect(second.state.get('highlight')).toBe(fallback.slug)
  await second.key('f')
  expect(second.state.get('highlight')).toBe('')
  expect(second.store.get('favorites')?.value).toEqual([])
})

test('search accepts letters and spaces, keeps its query across tabs and passes unclaimed keys onward', async () => {
  const { key, state, closed, passed, timers, written } = keyWorld()
  await key('/')
  for (const ch of 'SAKURA') await key(ch)
  await key('space')
  expect(state.get('query')).toBe('SAKURA ')
  expect(state.get('highlight')).toBe(fallback.slug)
  await key('tab')
  expect(state.get('query')).toBe('SAKURA ')
  await key('f')
  await key('r')
  expect(state.get('query')).toBe('SAKURA fr')
  expect(state.get('highlight')).toBe('')
  await key('return')
  expect(closed).toEqual([])
  await key('backspace')
  expect(state.get('query')).toBe('SAKURA f')
  await key('escape')
  expect(state.get('searching')).toBe(false)
  expect(state.get('query')).toBe('')
  expect(state.get('highlight')).toBe(light.slug)
  expect(passed).toEqual([])
  await key('q')
  await key('f', { ctrl: true })
  await key('/', { meta: true })
  await key('left')
  await key('right')
  expect(passed).toEqual(['q', 'f', '/', 'left', 'right'])
  await key('tab', { shift: true })
  await key('home')
  await key('down')
  await key('down')
  await key('up')
  expect(state.get('highlight')).toBe(list[1]!.slug)
  await key('return')
  expect(closed).toEqual([PANE])
  await timers[timers.length - 1]!()
  await idle()
  expect(JSON.parse(written.get(LIVE_FILE)!).name).toBe(liveName(list[1]!))
})

test('the gallery can be searched, browsed and applied by click on every non-terminal surface', async ($, on) => {
  const { files } = world(on)
  const clock = mock.clock(on)
  files.set(SETTINGS, JSON.stringify({ theme: preferenceOf(light) }))
  await open($)
  for (const surface of ['desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...pane, component: 'Pane', surface, props: paneProps(30) })
    expect(await ui.find({ type: 'Text', text: named(light) + ' · current' })).toBeDefined()
    await ui.press({ key: 'favorite' })
    await ui.press({ key: 'tab-favorites' })
    expect(await ui.find({ type: 'Button', key: 'card-' + light.slug })).toBeDefined()
    await ui.press({ key: 'random' })
    await ui.press({ key: 'search' })
    await ui.input({ key: 'query', text: 'unknown', kind: 'change' })
    expect(await ui.find({ type: 'Text', text: 'No theme matches "unknown"' })).toBeDefined()
    await ui.input({ key: 'query', text: light.slug, kind: 'change' })
    await ui.press({ key: 'card-' + light.slug })
    await clock.advance(1)
    expect(JSON.parse(files.get(LIVE_FILE)!).name).toBe(liveName(light))
    await ui.press({ key: 'favorite' })
    expect(await ui.find({ type: 'Text', text: 'Press f on a theme to add it here.' })).toBeDefined()
    await ui.unmount()
    await $.command.run({ ...RUN, args: '' })
  }
})

// Orca's installer puts its bin folder on PATH: the picker finds orca.exe there.
const ORCA_EXE = 'C:/apps/orca/bin/orca.exe'
const ORCA_PATH = { PATH: 'C:\\Windows\\system32;C:\\apps\\orca\\bin' }
const ORCA_DIR = `${HOME}/orca-sync-override`

test('ORCA_CLI names the Orca CLI when it is not on PATH', async ($, on) => {
  const { files } = world(on, { ORCA_CLI: 'E:\\tools\\orca.exe', THEMMEY_ORCA_SYNC_DIR: ORCA_DIR })
  files.set('E:/tools/orca.exe', '')
  files.set(`${ORCA_DIR}/orca-plugin.json`, '{}')
  const ran: string[] = []
  on('process.run', async (_$, e) => {
    ran.push(e.argv[0]!)
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start(START)
  await $.command.run({ ...RUN, args: ansi.slug })
  expect(ran).toEqual(['E:/tools/orca.exe'])
})

test('an ORCA_CLI that names no file, a PATH folder that cannot be read, and the Path spelling still find Orca', async ($, on) => {
  const away = (path: string) => {
    if (norm(path).startsWith('\\\\away\\')) throw new Error('EACCES')
    return false
  }
  const env = { ORCA_CLI: 'E:\\gone\\orca.exe', Path: '\\\\away\\share\\bin;C:\\apps\\orca\\bin', THEMMEY_ORCA_SYNC_DIR: ORCA_DIR }
  const { files } = world(on, env, away)
  files.set(ORCA_EXE, '')
  files.set(`${ORCA_DIR}/orca-plugin.json`, '{}')
  const ran: string[] = []
  on('process.run', async (_$, e) => {
    ran.push(e.argv[0]!)
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start(START)
  const done = await $.command.run({ ...RUN, args: ansi.slug })
  expect(done.text).toContain('Orca terminal theme')
  expect(ran).toEqual([ORCA_EXE])
})

test('a pick passes the palette through the Orca CLI with a one second limit', async ($, on) => {
  const { files } = world(on, { ...ORCA_PATH, THEMMEY_ORCA_SYNC_DIR: ORCA_DIR })
  files.set(ORCA_EXE, '')
  files.set(`${ORCA_DIR}/orca-plugin.json`, '{}')
  const calls: { argv: readonly string[]; timeoutMs?: number }[] = []
  on('process.run', async (_$, e) => {
    calls.push({ argv: e.argv, timeoutMs: e.init?.timeoutMs })
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start(START)
  const done = await $.command.run({ ...RUN, args: ansi.slug })
  expect(done.text).toContain('Orca terminal theme')
  expect(calls).toHaveLength(1)
  expect(calls[0]!.argv.slice(0, 6)).toEqual([ORCA_EXE, 'plugin', 'dev', 'request', ORCA_DIR, 'apply'])
  expect(JSON.parse(calls[0]!.argv[7]!)).toEqual(toOrcaRequest(ansi))
  expect(calls[0]!.argv.slice(6).filter((_, index) => index !== 1)).toEqual(['--data', '--timeout-ms', '900'])
  expect(calls[0]!.timeoutMs).toBeLessThanOrEqual(1000)
})

test('a try-on does not wait for the Orca CLI, and a theme the highlight left is not sent to Orca', async ($, on) => {
  const { files } = world(on, { ...ORCA_PATH, THEMMEY_ORCA_SYNC_DIR: ORCA_DIR })
  files.set(ORCA_EXE, '')
  files.set(`${ORCA_DIR}/orca-plugin.json`, '{}')
  const clock = mock.clock(on)
  const sent: unknown[] = []
  const answers: (() => void)[] = []
  // Orca's CLI answers only when the test lets it.
  on('process.run', (_$, e) => new Promise(resolve => {
    sent.push(JSON.parse(e.argv[7]!))
    answers.push(() => resolve({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  }))
  await open($)
  const ui = await mount($)
  const wheel = () => $.ui.scroll({ ...pane, offset: 1, by: 1, bodyRows: 30, contentRows: 40, pointer: { column: 4, row: 8 }, origin: person })
  const at = (steps: number) => list[list.indexOf(fallback) + steps]!
  for (const steps of [1, 2, 3]) {
    await wheel()
    await clock.advance(TRY_ON_MS)
    // Each try-on shows in the other apps while Orca's first call still has no answer.
    expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe(scheme(at(steps)))
    expect(sent).toEqual([toOrcaRequest(at(1))])
  }
  // The person keeps the theme while Orca still works: the pick waits for Orca's answer.
  const kept = $.command.run({ ...RUN, args: at(3).slug })
  await clock.advance(1)
  // Orca answers: it gets the theme the highlight rests on, not the one it passed over.
  answers[0]!()
  await clock.advance(1)
  expect(sent).toEqual([toOrcaRequest(at(1)), toOrcaRequest(at(3))])
  answers[1]!()
  // The kept theme is the one the try-on sent: one call serves both.
  expect((await kept).text).toContain('Orca terminal theme')
  expect(sent).toHaveLength(2)
  await ui.unmount()
})

test('a kept theme whose try-on call Orca did not take is sent to Orca again', async ($, on) => {
  const { files } = world(on, { ...ORCA_PATH, THEMMEY_ORCA_SYNC_DIR: ORCA_DIR })
  files.set(ORCA_EXE, '')
  files.set(`${ORCA_DIR}/orca-plugin.json`, '{}')
  const clock = mock.clock(on)
  const sent: unknown[] = []
  const answers: ((exitCode: number) => void)[] = []
  on('process.run', (_$, e) => new Promise(resolve => {
    sent.push(JSON.parse(e.argv[7]!))
    answers.push(exitCode => resolve({ value: { exitCode, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  }))
  await open($)
  const ui = await mount($)
  await $.ui.scroll({ ...pane, offset: 1, by: 1, bodyRows: 30, contentRows: 40, pointer: { column: 4, row: 8 }, origin: person })
  await clock.advance(TRY_ON_MS)
  expect(sent).toEqual([toOrcaRequest(nearby)])
  // The person keeps the theme while its try-on call still runs; Orca then fails that call.
  const kept = $.command.run({ ...RUN, args: nearby.slug })
  await clock.advance(1)
  answers[0]!(1)
  await clock.advance(1)
  expect(sent).toEqual([toOrcaRequest(nearby), toOrcaRequest(nearby)])
  answers[1]!(0)
  expect((await kept).text).toContain('Orca terminal theme')
  await ui.unmount()
})

test('no Orca, or no plugin folder: nothing is run; a failing Orca never stops the pick', async ($, on) => {
  const { files } = world(on, { ...ORCA_PATH, THEMMEY_ORCA_SYNC_DIR: ORCA_DIR })
  let runs = 0
  on('process.run', async () => {
    runs++
    throw new Error('Orca is not running')
  })
  await $.session.start(START)
  const none = await $.command.run({ ...RUN, args: ansi.slug })
  expect(none.text).toContain(`Theme: ${ansi.label}`)
  expect(runs).toBe(0)
  files.set(ORCA_EXE, '')
  await $.command.run({ ...RUN, args: ansi.slug })
  expect(runs).toBe(0)
  files.set(`${ORCA_DIR}/orca-plugin.json`, '{}')
  const failed = await $.command.run({ ...RUN, args: light.slug })
  expect(runs).toBe(1)
  expect(failed.text).toContain(`Theme: ${light.label}`)
})

test('the bundled Orca worker is copied to one folder under ~/.claude, and Orca is asked there', async ($, on) => {
  const stable = `${HOME}/.claude/themmey/orca-sync`
  // The plugin's own folder is wherever this version is installed: the worker's files are read from it.
  const bundled = (path: string) => norm(path).match(/\\orca-sync\\(orca-plugin\.json|src\\worker\.mjs)$/)?.[1]
  const fromPlugin = (path: string) => !norm(path).startsWith(norm(HOME)) && bundled(path) !== undefined
  const { files } = world(on, ORCA_PATH, fromPlugin, path => (fromPlugin(path) ? `bundled ${bundled(path)}` : undefined))
  files.set(ORCA_EXE, '')
  const dirs: string[] = []
  on('process.run', async (_$, event) => {
    dirs.push(event.argv[4]!)
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start(START)
  const done = await $.command.run({ ...RUN, args: ansi.slug })
  expect(done.text).toContain('Orca terminal theme')
  expect(dirs).toEqual([stable])
  expect(files.get(`${stable}/orca-plugin.json`)).toBe('bundled orca-plugin.json')
  expect(files.get(`${stable}/src/worker.mjs`)).toBe('bundled src\\worker.mjs')

  // An edited copy is set back to the bundled text at the next pick; an equal copy is not written again.
  files.set(`${stable}/src/worker.mjs`, 'old')
  let writes = 0
  const set = files.set.bind(files)
  files.set = (path, text) => {
    if (norm(path).startsWith(norm(stable))) writes++
    return set(path, text)
  }
  await $.command.run({ ...RUN, args: light.slug })
  expect(files.get(`${stable}/src/worker.mjs`)).toBe('bundled src\\worker.mjs')
  expect(writes).toBe(1)
  await $.command.run({ ...RUN, args: ansi.slug })
  expect(writes).toBe(1)
  expect(dirs).toHaveLength(3)
})

test('a pick recolors Herdr: theme file and settings.json colors, settings backed up; no Herdr folder, nothing written', async ($, on) => {
  const { files } = world(on)
  const herdr = `${HOME}/.config/herdr-app`
  await $.session.start(START)
  const none = await $.command.run({ ...RUN, args: ansi.slug })
  expect(none.text).not.toContain('Herdr')
  expect([...files.keys()].some(k => k.includes('herdr-app'))).toBe(false)

  const old = JSON.stringify({ zoom: 1, theme: 'atom-one-dark' })
  files.set(`${herdr}/settings.json`, old)
  const done = await $.command.run({ ...RUN, args: pick.label })
  expect(done.text).toContain('Herdr theme')
  expect(done.text).not.toContain('Herdr skipped')
  const bg = pick.colors.bg.toLowerCase()
  const settings = JSON.parse(files.get(`${herdr}/settings.json`)!)
  expect(settings.zoom).toBe(1)
  expect(settings.theme).toBe('themmey')
  expect(settings.colors.background.toLowerCase()).toBe(bg)
  expect(JSON.parse(files.get(`${herdr}/themes/themmey.json`)!).background.toLowerCase()).toBe(bg)
  const copies = [...files.keys()].filter(k => k.startsWith(norm(`${HOME}/.claude/backups/settings/herdr/settings.json.`)))
  expect(copies.length).toBe(1)
  expect(files.get(copies[0]!)).toBe(old)
})

test('a pick recolors the Herdr terminal: config.toml theme tables set, other lines kept, config backed up; no folder, nothing written', async ($, on) => {
  const { files } = world(on, { APPDATA: 'C:/roaming' })
  const dir = 'C:/roaming/herdr'
  const ran: string[][] = []
  on('process.run', async (_$, e) => {
    ran.push([...e.argv])
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start(START)
  const none = await $.command.run({ ...RUN, args: ansi.slug })
  expect(none.text).not.toContain('Herdr terminal')

  const old = 'onboarding = false\n\n[theme]\nname = "catppuccin"\n\n[theme.custom]\naccent = "#000000"\n\n[ui.toast]\ndelivery = "system"\n'
  files.set(`${dir}/config.toml`, old)
  const done = await $.command.run({ ...RUN, args: pick.label })
  expect(done.text).toContain('Herdr terminal theme')
  expect(done.text).not.toContain('next start')
  // The running Herdr server is asked to read the file again, after the write.
  expect(ran.some(a => a.slice(1).join(' ') === 'server reload-config')).toBe(true)
  const toml = files.get(`${dir}/config.toml`)!
  const bg = pick.colors.bg.toLowerCase()
  expect(toml).toContain('onboarding = false')
  expect(toml).toContain('[ui.toast]\ndelivery = "system"')
  expect(toml).toContain('name = "terminal"')
  expect(toml).toContain(`panel_bg = "${bg}"`)
  expect(toml).not.toContain('catppuccin')
  expect(toml).not.toContain('#000000')
  expect(toml.match(/\[theme\]/g)?.length).toBe(1)
  const copies = [...files.keys()].filter(k => k.startsWith(norm(`${HOME}/.claude/backups/settings/herdr-terminal/config.toml.`)))
  expect(copies.length).toBe(1)
  expect(files.get(copies[0]!)).toBe(old)
})

function expectIde(files: Files, path: string) {
  const settings = parseJsonc(files.get(path)!)
  expect(settings['workbench.colorTheme']).toBe('Default Dark Modern')
  expect(settings['workbench.colorCustomizations']).toMatchObject({
    [VSCODE_DARK_SCOPE]: { 'terminal.background': ansi.colors.bg.toLowerCase() },
  })
}

test('a Windows pick updates existing IDE User configs, preserving JSONC and backing up only existing files', async ($, on) => {
  const base = 'C:/roaming'
  const code = `${base}/Code/User/settings.json`
  const cursor = `${base}/Cursor/User/settings.json`
  const installed = `${base}/Antigravity IDE/User`
  const absent = `${base}/Antigravity`
  const broken = `${base}/Windsurf/User/settings.json`
  const { files } = world(on, { APPDATA: base }, path => [installed, absent].map(norm).includes(norm(path)))
  const old = '{\r\n    // keep my comment\r\n    "editor.fontSize": 15,\r\n}\r\n'
  files.set(code, old)
  files.set(cursor, '{}')
  files.set(broken, '{broken')
  files.set(`${base}/alacritty/alacritty.yml`, 'legacy: true')
  await $.session.start(START)
  const done = await $.command.run({ ...RUN, args: ansi.slug })
  for (const path of [code, cursor, `${installed}/settings.json`]) expectIde(files, path)
  expect(files.get(code)).toContain('    // keep my comment\r\n    "editor.fontSize": 15,\r\n')
  expect(files.has(`${absent}/User/settings.json`)).toBe(false)
  expect(files.has(`${base}/VSCodium/User/settings.json`)).toBe(false)
  expect(files.has(`${base}/alacritty/alacritty.toml`)).toBe(false)
  expect(files.get(broken)).toBe('{broken')
  expect(done.text).toContain('VS Code theme')
  expect(done.text).toContain('Antigravity IDE theme')
  expect(done.text).toContain('Windsurf skipped')
  const backups = [...files.keys()].filter(path => path.startsWith(norm(`${HOME}/.claude/backups/settings/vscode/`)))
  expect(backups).toHaveLength(2)
  expect(files.get(backups.find(path => path.includes('code-settings.json.'))!)).toBe(old)
})

const posixStart = (home: string) => ({ ...START, cwd: home })

function recordProcesses(on: On) {
  const ran: string[][] = []
  on('process.run', async (_$, event) => {
    ran.push([...event.argv])
    const exitCode = event.argv[0] === 'pkill' ? 1 : 0
    return { value: { exitCode, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  return ran
}

test('a HOME-only macOS session syncs terminals, IDEs, and Orca and uses a POSIX preview prompt', async ($, on) => {
  const home = '/Users/alice'
  const support = `${home}/Library/Application Support`
  const xdg = `${home}/.config`
  const ghostty = `${support}/com.mitchellh.ghostty`
  const orca = `${home}/orcasync`
  const { files } = world(on, { HOME: home, PATH: '/usr/local/bin:/opt/homebrew/bin', THEMMEY_ORCA_SYNC_DIR: orca }, undefined, undefined, false)
  const ran = recordProcesses(on)
  files.set(`${home}/.claude/settings.json`, JSON.stringify({ theme: preferenceOf(fallback) }))
  files.set(`${ghostty}/config`, '# keep\ntheme = old\n')
  files.set(`${xdg}/ghostty/config`, '# second config\n')
  files.set(`${xdg}/kitty/kitty.conf`, 'font_size 14\n')
  files.set(`${xdg}/alacritty/alacritty.toml`, 'live_config_reload = true\n')
  files.set(`${support}/iTerm2/other`, '')
  files.set(`${home}/.warp/settings.toml`, '[other]\nkeep = true\n')
  for (const ide of ['Code', 'Cursor']) files.set(`${support}/${ide}/User/settings.json`, '{}')
  files.set('/opt/homebrew/bin/orca', '')
  files.set('/Applications/Orca.app/Contents/Resources/bin/orca', '')
  files.set(`${orca}/orca-plugin.json`, '{}')
  await $.session.start(posixStart(home))
  await $.command.run({ ...RUN, args: '' })
  const ui = await mount($)
  expect(await ui.find({ type: 'Text', text: '~/projects $ claude' })).toBeDefined()
  await ui.unmount()
  const done = await $.command.run({ ...RUN, args: ansi.slug })
  const bg = ansi.colors.bg.toLowerCase()
  expect(done.text).toContain('Ghostty theme')
  expect(files.get(`${ghostty}/config`)).toBe('# keep\ntheme = themmey\n')
  expect(files.get(`${ghostty}/themes/themmey`)).toContain(`background = ${bg}`)
  expect(files.get(`${xdg}/ghostty/themes/themmey`)).toContain(`background = ${bg}`)
  expect(files.get(`${xdg}/kitty/kitty.conf`)).toBe('font_size 14\ninclude themmey.conf\n')
  expect(files.get(`${xdg}/kitty/themmey.conf`)).toContain(`background ${bg}`)
  expect(files.get(`${xdg}/alacritty/alacritty.toml`)).toContain(`import = ["${xdg}/alacritty/themmey.toml"]`)
  expect(files.get(`${xdg}/alacritty/themmey.toml`)).toContain(`background = "${bg}"`)
  expect(JSON.parse(files.get(`${support}/iTerm2/DynamicProfiles/themmey.json`)!).Profiles[0].Name).toBe('Themmey')
  expect(files.get(`${home}/.warp/themes/themmey-a.yaml`)).toContain(bg.toUpperCase())
  expect(files.get(`${home}/.warp/settings.toml`)).toContain(`path = "${home}/.warp/themes/themmey-a.yaml"`)
  for (const ide of ['Code', 'Cursor']) expectIde(files, `${support}/${ide}/User/settings.json`)
  // The apps are written together: the two reloads come in either order.
  expect(ran.filter(argv => argv[0] === 'pkill').sort((a, b) => a[3]!.localeCompare(b[3]!))).toEqual([
    ['pkill', '-USR2', '-x', 'ghostty'], ['pkill', '-USR1', '-x', 'kitty'],
  ])
  expect(ran.some(argv => argv[0] === '/opt/homebrew/bin/orca')).toBe(true)
  expect(ran.some(argv => argv[0]?.startsWith('/Applications/'))).toBe(false)
  expect(done.text).toContain('iTerm2 dynamic profile')
  const ghosttyBackups = [...files.keys()].filter(key => key.startsWith(norm(`${home}/.claude/backups/settings/ghostty/`)))
  expect(ghosttyBackups.map(key => files.get(key)).sort()).toEqual(['# keep\ntheme = old\n', '# second config\n'])
})

test('Linux picks honor XDG directories and reload the installed terminals', async ($, on) => {
  const home = '/home/alice'
  const config = `${home}/custom-config`
  const data = `${home}/custom-data`
  const kitty = `${home}/custom-kitty`
  const env = { HOME: home, XDG_CONFIG_HOME: config + '/', XDG_DATA_HOME: data, KITTY_CONFIG_DIRECTORY: kitty }
  const { files } = world(on, env, undefined, undefined, false)
  const ran = recordProcesses(on)
  files.set(`${home}/.claude/settings.json`, JSON.stringify({ theme: preferenceOf(fallback) }))
  files.set(`${data}/warp-terminal/other`, '')
  files.set(`${config}/ghostty/config`, '# existing\n')
  files.set(`${kitty}/kitty.conf`, 'font_size 14\n')
  files.set(`${config}/alacritty/alacritty.toml`, '[general]\n')
  files.set(`${config}/herdr/config.toml`, 'onboarding = false\n')
  files.set(`${config}/herdr-app/settings.json`, '{"zoom":1}')
  files.set(`${home}/.config/herdr-app/settings.json`, '{"zoom":2}')
  for (const ide of ['Code', 'VSCodium']) files.set(`${config}/${ide}/User/settings.json`, '{}')
  await $.session.start(posixStart(home))
  const done = await $.command.run({ ...RUN, args: ansi.slug })
  const bg = ansi.colors.bg.toLowerCase()
  expect(done.text).toContain('Warp theme')
  expect(files.get(`${data}/warp-terminal/themes/themmey-a.yaml`)).toContain(bg.toUpperCase())
  expect(files.get(`${config}/warp-terminal/settings.toml`)).toContain(`path = "${data}/warp-terminal/themes/themmey-a.yaml"`)
  expect(files.get(`${config}/ghostty/themes/themmey`)).toContain(bg)
  expect(files.get(`${kitty}/themmey.conf`)).toContain(bg)
  expect(files.get(`${config}/alacritty/themmey.toml`)).toContain(bg)
  expect(files.get(`${config}/herdr/config.toml`)).toContain(`panel_bg = "${bg}"`)
  expect(ran).toContainEqual(['herdr', 'server', 'reload-config'])
  expect(ran).toContainEqual(['pkill', '-USR2', '-x', 'ghostty'])
  expect(ran).toContainEqual(['pkill', '-USR1', '-x', 'kitty'])
  expect(done.text).toContain('Herdr terminal theme')
  expect(JSON.parse(files.get(`${config}/herdr-app/settings.json`)!).colors.background).toBe(bg)
  expect(JSON.parse(files.get(`${home}/.config/herdr-app/settings.json`)!).colors.background).toBe(bg)
  for (const ide of ['Code', 'VSCodium']) expectIde(files, `${config}/${ide}/User/settings.json`)
  await $.command.run({ ...RUN, args: pick.slug })
  expect(files.get(`${config}/warp-terminal/settings.toml`)).toContain('themmey-b.yaml')
})

test('agy status line and live theme file update on picks, /theme follow, and try-on; a custom statusLine is kept', async ($, on) => {
  const fromPlugin = (path: string) => !norm(path).startsWith(norm(HOME)) && norm(path).endsWith('\\agy-statusline\\statusline.mjs')
  const { files, sealed } = world(on, {}, fromPlugin, path => (fromPlugin(path) ? '// bundled agy statusline\n' : undefined))
  on('fs.stat', async (_$, e) => {
    const content = files.get(e.path)
    if (content === undefined) throw new Error(`ENOENT ${e.path}`)
    return { value: { kind: 'file' as const, size: content.length, mtimeMs: 0, isLink: false, version: 1 } }
  })
  const clock = mock.clock(on)
  on('prompt.submit', async (_$, e) => ({ text: e.text }))
  // Cover machines without ~/.claude/mods as well.
  files.delete(norm(`${HOME}/.claude/mods/other-mod/hooks.json`))
  const agySettings = `${HOME}/.gemini/antigravity-cli/settings.json`
  const agyTheme = `${HOME}/.gemini/antigravity-cli/themes/themmey.json`
  const agyScript = `${HOME}/.claude/themmey/agy-statusline.mjs`
  const agyColors = `${HOME}/.claude/themmey/agy-colors.json`
  const agyExe = `${HOME}/.gemini/bin/agy.exe`
  on('process.run', async (_$, e) => {
    if (norm(e.argv[0]!) === norm(agyExe) && e.argv[1] === '--version') {
      return { value: { exitCode: 0, stdout: '1.6.1\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    return { value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  await $.session.start(START)

  // No agy settings.json yet: nothing written for agy.
  const withoutAgy = await $.command.run({ ...RUN, args: nearby.slug })
  expect(withoutAgy.text).not.toContain('agy')
  expect(files.has(agyColors)).toBe(false)

  // Public agy setup (no statusLine yet): copies script, writes colors and live theme, backs up and updates settings.json.
  files.set(agyExe, 'exe')
  const oldAgy = JSON.stringify({ model: 'm' }, null, 2)
  files.set(agySettings, oldAgy)
  const first = await $.command.run({ ...RUN, args: pick.slug })
  expect(first.text).toContain('agy status line')
  expect(files.get(agyScript)).toBe('// bundled agy statusline\n')
  expect(JSON.parse(files.get(agyColors)!)).toEqual(toAgyColors(pick))
  expect(files.get(agyTheme)).toBe(formatAgyTheme(pick))
  expect(JSON.parse(files.get(LIVE_FILE)!)).toEqual(toLiveTheme(pick))
  expect(JSON.parse(files.get(agySettings)!)).toEqual({
    model: 'm',
    statusLine: { type: 'command', command: `node "${agyScript}"`, enabled: true },
    colorScheme: 'themmey',
  })
  const agyBackups = () => [...files.keys()].filter(k => k.startsWith(norm(`${HOME}/.claude/backups/settings/agy/settings.json.`)))
  expect(agyBackups()).toHaveLength(1)
  expect(files.get(agyBackups()[0]!)).toBe(oldAgy)

  // Custom statusLine (e.g. statusline-doki.exe): statusLine is kept while colorScheme follows Themmey and both color files update.
  const customAgy = JSON.stringify({ statusLine: { type: 'command', command: `${HOME}/.gemini/antigravity-cli/statusline-doki.exe`, enabled: true } }, null, 2)
  files.set(agySettings, customAgy)
  const second = await $.command.run({ ...RUN, args: nearby.slug })
  expect(second.text).toContain('agy status line colors')
  expect(second.text).toContain('agy theme')
  expect(JSON.parse(files.get(agySettings)!)).toEqual({
    statusLine: { type: 'command', command: `${HOME}/.gemini/antigravity-cli/statusline-doki.exe`, enabled: true },
    colorScheme: 'themmey',
  })
  expect(agyBackups()).toHaveLength(2)
  expect(JSON.parse(files.get(agyColors)!)).toEqual(toAgyColors(nearby))
  expect(files.get(agyTheme)).toBe(formatAgyTheme(nearby))
  expect(JSON.parse(files.get(LIVE_FILE)!)).toEqual(toLiveTheme(nearby))

  // /theme follow: rewrites ~/.claude/themes/themmey.json, agy-colors.json, and agy themes/themmey.json, and stays idempotent on later prompts.
  files.set(SETTINGS, JSON.stringify({ theme: preferenceOf(ansi) }, null, 2))
  await $.prompt.submit(typed('follow after /theme'))
  expect(JSON.parse(files.get(LIVE_FILE)!)).toEqual(toLiveTheme(ansi))
  expect(JSON.parse(files.get(agyColors)!)).toEqual(toAgyColors(ansi))
  expect(files.get(agyTheme)).toBe(formatAgyTheme(ansi))
  const before = backups(files)
  await $.prompt.submit(typed('already in step'))
  expect(backups(files)).toBe(before)

  // /theme follow repairs a removed agy status-line script or removed Themmey statusLine entry even with BOM + CRLF settings.
  files.delete(agyScript)
  files.set(agySettings, '\uFEFF{\r\n  "colorScheme": "themmey"\r\n}\r\n')
  await $.prompt.submit(typed('repair missing script and statusLine'))
  expect(files.get(agyScript)).toBe('// bundled agy statusline\n')
  const repairedSettings = files.get(agySettings)!
  expect(repairedSettings.startsWith('\uFEFF')).toBe(true)
  expect(repairedSettings.includes('\r\n')).toBe(true)
  expect(JSON.parse(repairedSettings.slice(1)).statusLine).toEqual({ type: 'command', command: `node "${agyScript}"`, enabled: true })

  // Live try-on: resting on another dark card updates theme files quietly without mutating settings.json.
  files.set(agySettings, customAgy)
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  await $.session.start(START)
  await $.command.run({ ...RUN, args: '' })
  const ui = await mount($)
  await $.ui.scroll({ ...pane, offset: 1, by: 1, bodyRows: 30, contentRows: 40, pointer: { column: 4, row: 8 }, origin: person })
  await clock.advance(500)
  const tried = list[list.indexOf(ansi) + 1]!
  expect(JSON.parse(files.get(LIVE_FILE)!)).toEqual(toLiveTheme(tried))
  expect(JSON.parse(files.get(agyColors)!)).toEqual(toAgyColors(tried))
  expect(files.get(agyTheme)).toBe(formatAgyTheme(tried))
  expect(files.get(agySettings)).toBe(customAgy)
  await ui.unmount()

  // A native theme publish failure must not block statusLine repair in settings.json, while leaving colorScheme unchanged.
  files.set(agySettings, JSON.stringify({ colorScheme: 'dark' }, null, 2))
  files.delete(agyTheme)
  sealed.add(norm(agyTheme))
  const rThemeErr = await $.command.run({ ...RUN, args: pick.slug })
  sealed.delete(norm(agyTheme))
  expect(rThemeErr.text).toContain('agy status line')
  expect(rThemeErr.text).toContain('agy theme skipped')
  expect(JSON.parse(files.get(agySettings)!)).toEqual({
    colorScheme: 'dark',
    statusLine: { type: 'command', command: `node "${agyScript}"`, enabled: true },
  })

  // Symmetrically, a status-line script write failure must not block native theme publication or colorScheme selection.
  files.set(agySettings, JSON.stringify({ colorScheme: 'dark' }, null, 2))
  files.delete(agyScript)
  sealed.add(norm(agyScript))
  const rStatusErr = await $.command.run({ ...RUN, args: nearby.slug })
  sealed.delete(norm(agyScript))
  expect(rStatusErr.text).toContain('agy status line skipped')
  expect(rStatusErr.text).toContain('agy theme')
  expect(files.get(agyTheme)).toBe(formatAgyTheme(nearby))
  expect(JSON.parse(files.get(agySettings)!)).toEqual({ colorScheme: 'themmey' })
})

test('starting on a light theme updates themmey.json and agy-colors.json on light try-on and asks before flipping dark', async ($, on) => {
  const fromPlugin = (path: string) => !norm(path).startsWith(norm(HOME)) && norm(path).endsWith('\\agy-statusline\\statusline.mjs')
  const { files, log } = world(on, {}, fromPlugin, path => (fromPlugin(path) ? '// bundled agy statusline\n' : undefined))
  const clock = mock.clock(on)
  const nextLight = list[list.indexOf(light) + 1]!
  const agyColors = `${HOME}/.claude/themmey/agy-colors.json`
  files.set(`${HOME}/.gemini/antigravity-cli/settings.json`, '{}')
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(light), null, 2) + '\n')

  await $.session.start(START)
  await $.command.run({ ...RUN, args: '' })
  const ui = await mount($)
  await $.ui.scroll({ ...pane, offset: 1, by: 1, bodyRows: 30, contentRows: 40, pointer: { column: 4, row: 8 }, origin: person })
  await clock.advance(500)
  expect(log.asked).toEqual([])
  expect(JSON.parse(files.get(LIVE_FILE)!)).toEqual(toLiveTheme(nextLight))
  expect(JSON.parse(files.get(agyColors)!)).toEqual(toAgyColors(nextLight))
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe(scheme(nextLight))

  await ui.press({ key: 'card-' + nextLight.slug })
  await clock.advance(1)
  expect(log.asked).toEqual([])

  // Flipping from light to dark via direct command asks first.
  await $.command.run({ ...RUN, args: pick.slug })
  expect(log.asked).toEqual([FLIP_QUESTION])
  await ui.unmount()
})

test('previewing a light theme from a dark picker auto-switches live file and terminals, and Esc restores dark', async ($, on) => {
  const { files, log } = world(on)
  const clock = mock.clock(on)
  const herdrSettings = `${HOME}/.config/herdr-app/settings.json`
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(herdrSettings, JSON.stringify({ font: 'JetBrains Mono', appearance: 'dark' }, null, 2))

  await $.session.start(START)
  await $.command.run({ ...RUN, args: '' })
  const ui = await mount($)
  await ui.press({ key: 'tab-light' })
  await clock.advance(TRY_ON_MS)
  await drained()

  expect(log.asked).toEqual([])
  expect(JSON.parse(files.get(LIVE_FILE)!).base).toBe('light-daltonized')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe(scheme(light))
  expect(JSON.parse(files.get(herdrSettings)!).appearance).toBe('light')
  await ui.unmount()

  // Esc restores dark polarity cleanly without asking.
  const keys = keyWorld()
  keys.state.set('current', fallback.slug)
  await keys.open()
  keys.state.set('current', light.slug)
  keys.written.set(`${HOME}/.config/herdr-app`, '')
  keys.written.set(herdrSettings, files.get(herdrSettings)!)
  keys.written.set(WT, files.get(WT)!)
  await keys.key('escape')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(JSON.parse(keys.written.get(LIVE_FILE)!).base).toBe('dark-daltonized')
  expect(JSON.parse(keys.written.get(WT)!).profiles.list[0].colorScheme).toBe(scheme(fallback))
  expect(JSON.parse(keys.written.get(herdrSettings)!).appearance).toBe('dark')
})

/** A picker open on the fallback theme, with Herdr and Windows Terminal installed, and the order of their writes. */
async function tryOnWorld() {
  const order: string[] = []
  const herdrSettings = `${HOME}/.config/herdr-app/settings.json`
  const keys = keyWorld(undefined, {
    onWrite: path => {
      if (norm(path) === norm(herdrSettings)) order.push('herdr')
      if (norm(path) === norm(WT)) order.push('wt')
    },
  })
  keys.state.set('current', fallback.slug)
  keys.state.set('outside', fallback.slug)
  keys.written.set(`${HOME}/.config/herdr-app`, '')
  keys.written.set(herdrSettings, JSON.stringify({ appearance: 'dark' }, null, 2))
  keys.written.set(
    WT,
    JSON.stringify({
      schemes: [{ name: scheme(fallback) }],
      profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback) }] },
    }),
  )
  await keys.open()
  const rest = () => keys.timers[keys.timers.length - 1]!()
  return {
    keys,
    order,
    rest,
    herdr: () => JSON.parse(keys.written.get(herdrSettings)!).colors?.background,
    wt: () => JSON.parse(keys.written.get(WT)!).profiles.list[0].colorScheme,
    /** The highlight rests, and moves on by `next` (or the picker opens again) while Herdr's file is written. */
    cutBy: async (next: string | undefined) => {
      let finish = () => {}
      keys.setPause(herdrSettings, new Promise<void>(resolve => { finish = resolve }))
      const running = rest()
      await drained()
      if (next) await keys.key(next)
      else await keys.open()
      keys.setPause()
      finish()
      await running
      await idle()
    },
  }
}

test('a try-on writes Herdr first; when the highlight moves on, the other apps wait for the next try-on', async () => {
  const w = await tryOnWorld()
  const [first, second] = [list[list.indexOf(fallback) + 1]!, list[list.indexOf(fallback) + 2]!]
  await w.keys.key('down')
  await w.cutBy('down')
  expect(w.herdr()).toBe(toHerdrColors(first).background)
  expect(w.wt()).toBe(scheme(fallback))
  await w.rest()
  await idle()
  expect(w.herdr()).toBe(toHerdrColors(second).background)
  expect(w.wt()).toBe(scheme(second))
  expect(w.order).toEqual(['herdr', 'herdr', 'wt'])
})

test('after a try-on that was cut short, going back to its theme still writes every app', async () => {
  const w = await tryOnWorld()
  const first = list[list.indexOf(fallback) + 1]!
  await w.keys.key('down')
  await w.cutBy('down')
  expect(w.keys.state.get('current')).toBe(first.slug)
  expect(w.wt()).toBe(scheme(fallback))
  await w.keys.key('up')
  await w.rest()
  await idle()
  expect(w.wt()).toBe(scheme(first))
})

test('Esc after a try-on back to the opening theme was cut short still writes every app', async () => {
  const w = await tryOnWorld()
  const first = list[list.indexOf(fallback) + 1]!
  await w.keys.key('down')
  await w.rest()
  await idle()
  expect(w.wt()).toBe(scheme(first))
  await w.keys.key('up')
  await w.cutBy('down')
  expect(w.keys.state.get('current')).toBe(fallback.slug)
  expect(w.wt()).toBe(scheme(first))
  await w.keys.key('escape')
  await w.rest()
  await idle()
  expect(w.herdr()).toBe(toHerdrColors(fallback).background)
  expect(w.wt()).toBe(scheme(fallback))
})

test('a picker opened again while a try-on writes lets every app get its theme', async () => {
  const w = await tryOnWorld()
  const first = list[list.indexOf(fallback) + 1]!
  await w.keys.key('down')
  await w.cutBy(undefined)
  await idle()
  expect(w.herdr()).toBe(toHerdrColors(first).background)
  expect(w.wt()).toBe(scheme(first))
})

test('a search with no match after a cut-short try-on still writes every app with the theme Herdr shows', async () => {
  const w = await tryOnWorld()
  const first = list[list.indexOf(fallback) + 1]!
  await w.keys.key('down')
  await w.cutBy('down')
  expect(w.wt()).toBe(scheme(fallback))
  await w.keys.key('/')
  for (const letter of 'zqxzqx') await w.keys.key(letter)
  expect(w.keys.state.get('highlight')).toBe('')
  // A highlight change with no theme starts no timer of its own: the last one still waits.
  await w.rest()
  await idle()
  expect(w.herdr()).toBe(toHerdrColors(first).background)
  expect(w.wt()).toBe(scheme(first))
})

test('/themmey <light> whose brightness change is declined still finishes the try-on it cut short', async ($, on) => {
  const { files, log } = world(on)
  const clock = mock.clock(on)
  const herdrSettings = `${HOME}/.config/herdr-app/settings.json`
  files.set(herdrSettings, JSON.stringify({ appearance: 'dark' }, null, 2))
  await open($)
  const ui = await mount($)
  let finish = () => {}
  log.slow = { path: herdrSettings, done: new Promise<void>(resolve => { finish = resolve }) }
  await $.ui.scroll({ ...pane, offset: 1, by: 1, bodyRows: 30, contentRows: 40, pointer: { column: 4, row: 8 }, origin: person })
  await clock.advance(TRY_ON_MS)
  await drained()
  log.answer = FLIP_NO
  const run = $.command.run({ ...RUN, args: light.slug })
  await drained()
  log.slow = undefined
  finish()
  expect((await run).text).toContain('terminals kept their colors')
  expect(log.asked).toEqual([FLIP_QUESTION])
  const herdrBg = JSON.parse(files.get(herdrSettings)!).colors.background
  expect(herdrBg).toBe(toHerdrColors(nearby).background)
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe(scheme(nearby))
  await ui.unmount()
})

test('Esc restores the terminals opening theme when it differed from Claude Code', async () => {
  const keys = keyWorld()
  const herdrSettings = `${HOME}/.config/herdr-app/settings.json`
  keys.state.set('current', light.slug)
  keys.state.set('outside', fallback.slug)
  await keys.open()
  const otherLight = list.find(t => !t.dark && t.slug !== light.slug)!
  keys.state.set('current', otherLight.slug)
  keys.state.set('outside', otherLight.slug)
  keys.written.set(`${HOME}/.config/herdr-app`, '')
  keys.written.set(herdrSettings, JSON.stringify({ font: 'JetBrains Mono', appearance: 'light' }, null, 2))
  keys.written.set(
    WT,
    JSON.stringify({
      schemes: [{ name: scheme(otherLight) }],
      profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(otherLight) }] },
    }),
  )
  await keys.key('escape')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(keys.state.get('current')).toBe(light.slug)
  expect(keys.state.get('outside')).toBe(fallback.slug)
  expect(JSON.parse(keys.written.get(LIVE_FILE)!).base).toBe('light-daltonized')
  expect(JSON.parse(keys.written.get(WT)!).profiles.list[0].colorScheme).toBe(scheme(fallback))
  expect(JSON.parse(keys.written.get(herdrSettings)!).appearance).toBe('dark')
})

test('Esc on a picker reopened before a pending undo finishes still restores the original terminal theme', async () => {
  let holdNextCurrentRead: (() => Promise<void>) | undefined
  const keys = keyWorld(undefined, {
    onStateGet: async key => {
      if (key === 'current' && holdNextCurrentRead) {
        const run = holdNextCurrentRead
        holdNextCurrentRead = undefined
        await run()
      }
    },
  })
  keys.state.set('current', light.slug)
  keys.state.set('outside', fallback.slug)
  await keys.open()
  const otherLight = list.find(t => !t.dark && t.slug !== light.slug)!
  keys.state.set('current', otherLight.slug)
  keys.state.set('outside', otherLight.slug)
  await keys.key('escape')
  // Simulate undo completing between openPicker's awaiting current-state read and pick setup.
  holdNextCurrentRead = async () => {
    await keys.timers[keys.timers.length - 1]!()
    await idle()
  }
  await keys.open()
  expect(keys.state.get('outside')).toBe(fallback.slug)
  await keys.key('escape')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(keys.state.get('current')).toBe(light.slug)
  expect(keys.state.get('outside')).toBe(fallback.slug)
})

test('deferred picker keep of a light theme auto-switches terminals once /theme selects LIVE without prompting', async ($, on) => {
  const { files, log, sealed } = world(on)
  const clock = mock.clock(on)
  on('command.run', { command: 'theme' }, async () => ({ text: '' }))
  sealed.add(norm(SETTINGS))
  await $.session.start(START)
  await $.command.run({ ...RUN, args: '' })
  const ui = await mount($)
  await ui.press({ key: 'tab-light' })
  await ui.press({ key: 'card-' + light.slug })
  await clock.advance(1)
  expect(log.asked).toEqual([])
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  await clock.advance(2000)
  expect(log.asked).toEqual([])
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe(scheme(light))
  await ui.unmount()
})

function windowsFontWorld(on: On) {
  const { files, sealed } = world(on)
  const clock = mock.clock(on)
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(WT, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback), cursorShape: 'bar', font: { face: 'JetBrains Mono', size: 9 } }] },
  }))
  return { files, sealed, clock }
}

test('Windows section opens on WINDOWS, defaults retro fonts ON, and toggles cleanly via t or --no-font', async ($, on) => {
  const { files, sealed, clock } = windowsFontWorld(on)
  await $.session.start(START)

  // Apply Command Prompt with default-ON retro fonts: WT gets vintage window chrome, cursor, and Lucida Console.
  const winRun = await $.command.run({ ...RUN, args: 'command-prompt' })
  expect(winRun.text).toContain('Theme: Command Prompt')
  let wt = JSON.parse(files.get(WT)!)
  expect(wt.theme).toBe('Themmey Command Prompt')
  expect(wt.profiles.list[0].cursorShape).toBe('vintage')
  expect(wt.profiles.list[0].font.face).toBe('Lucida Console')
  expect(wt.profiles.list[0].antialiasingMode).toBe('aliased')

  // Opening picker while on Command Prompt opens directly on OS tab with C:\WINDOWS> prompt and font:on.
  await $.command.run({ ...RUN, args: '' })
  const ui = await mount($)
  expect(await ui.find({ type: 'Button', key: 'tab-os' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'C:\\WINDOWS> claude' })).toBeDefined()
  expect((await ui.find({ type: 'Button', key: 'font' }))?.props.label).toBe('t font:on')
  // Clicking the footer font toggle disables retro font and restores JetBrains Mono; clicking again re-enables it.
  await ui.press({ key: 'font' })
  expect((await ui.find({ type: 'Button', key: 'font' }))?.props.label).toBe('t font:off')
  await clock.advance(500)
  await drained()
  wt = JSON.parse(files.get(WT)!)
  expect(wt.profiles.list[0].font.face).toBe('JetBrains Mono')
  expect(wt.profiles.list[0].antialiasingMode).toBeUndefined()
  await ui.press({ key: 'font' })
  expect((await ui.find({ type: 'Button', key: 'font' }))?.props.label).toBe('t font:on')
  await clock.advance(500)
  await drained()
  wt = JSON.parse(files.get(WT)!)
  expect(wt.profiles.list[0].font.face).toBe('Lucida Console')
  expect(wt.profiles.list[0].antialiasingMode).toBe('aliased')
  await ui.unmount()

  // Switching back to a non-Windows theme or --no-font restores original WT chrome, cursor, and font cleanly.
  await $.command.run({ ...RUN, args: `${fallback.slug} --no-font` })
  wt = JSON.parse(files.get(WT)!)
  expect(wt.theme).toBe('dark')
  expect(wt.profiles.list[0].cursorShape).toBe('bar')
  expect(wt.profiles.list[0].font.face).toBe('JetBrains Mono')
  expect(wt.profiles.list[0].antialiasingMode).toBeUndefined()

  // Invalid theme name with --no-font does not mutate windowsFont.
  await $.command.run({ ...RUN, args: '--font' })
  const badFont = await $.command.run({ ...RUN, args: 'nonexistent-theme --no-font' })
  expect(badFont.exitCode).toBe(1)
  await $.command.run({ ...RUN, args: 'command-prompt' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Lucida Console')
  // A failed WT write during restore preserves retro-state.json so retrying restores the original font.
  sealed.add(norm(WT))
  await $.command.run({ ...RUN, args: `${fallback.slug} --no-font` })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Lucida Console')
  sealed.delete(norm(WT))
  await $.command.run({ ...RUN, args: fallback.slug })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('JetBrains Mono')
})

test('Windows retro font changes recover from a blocked journal or terminal write', async ($, on) => {
  const { files, sealed } = windowsFontWorld(on)
  await $.session.start(START)
  // Sealed retro-state.json: applies theme colors without clobbering WT font, and unsealing allows retro font + clean restore.
  const retroStateFile = `${HOME}/.claude/themmey/retro-state.json`
  sealed.add(norm(retroStateFile))
  const degraded = await $.command.run({ ...RUN, args: 'command-prompt --font' })
  expect(degraded.exitCode).toBeUndefined()
  expect(degraded.text).toContain('Theme: Command Prompt')
  let wt = JSON.parse(files.get(WT)!)
  expect(wt.profiles.list[0].colorScheme).toBe('Themmey Command Prompt')
  expect(wt.profiles.list[0].font.face).toBe('JetBrains Mono')
  sealed.delete(norm(retroStateFile))
  await $.command.run({ ...RUN, args: 'command-prompt --font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Lucida Console')
  // Sealing retro-state.json while switching to Campbell keeps Lucida Console in sync on disk so unsealing applies Cascadia Mono.
  sealed.add(norm(retroStateFile))
  await $.command.run({ ...RUN, args: 'campbell --font' })
  wt = JSON.parse(files.get(WT)!)
  expect(wt.profiles.list[0].colorScheme).toBe('Themmey Campbell')
  expect(wt.profiles.list[0].font.face).toBe('Lucida Console')
  sealed.delete(norm(retroStateFile))
  await $.command.run({ ...RUN, args: 'campbell --font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Cascadia Mono')
  // Sealing retro-state.json while restoring keeps WT in sync with disk so unsealing and switching applies Cascadia Mono cleanly.
  sealed.add(norm(retroStateFile))
  await $.command.run({ ...RUN, args: `${fallback.slug} --no-font` })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Cascadia Mono')
  sealed.delete(norm(retroStateFile))
  await $.command.run({ ...RUN, args: 'command-prompt --font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Lucida Console')
  await $.command.run({ ...RUN, args: `${fallback.slug} --no-font` })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('JetBrains Mono')

  // Sealed WT on first command-prompt --font rolls back retro-state.json so retrying after unseal works cleanly.
  sealed.add(norm(WT))
  await $.command.run({ ...RUN, args: 'command-prompt --font' })
  expect(JSON.parse(files.get(retroStateFile)!)).toEqual({})
  sealed.delete(norm(WT))
  await $.command.run({ ...RUN, args: 'command-prompt --font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Lucida Console')
  await $.command.run({ ...RUN, args: `${fallback.slug} --no-font` })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('JetBrains Mono')
})

test('Windows picker handles Esc during a font write, concurrent toggles and a failed font restore', async () => {
  // Toggling t (apply), then t + Esc WHILE the WT write is still in flight, still restores the original WT font.
  const keys = keyWorld()
  keys.store.set('windowsFont', { value: false, version: 1 })
  keys.state.set('current', 'command-prompt')
  keys.state.set('appliedFont', false)
  keys.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  keys.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(list.find(t => t.slug === 'command-prompt')!)))
  keys.written.set(WT, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback), cursorShape: 'bar', font: { face: 'JetBrains Mono', size: 9 } }] },
  }))
  await keys.open()
  expect(keys.state.get('tab')).toBe('os')
  let finishSlow = () => {}
  keys.setPause(WT, new Promise<void>(resolve => { finishSlow = resolve }))
  await keys.key('t')
  expect(keys.store.get('windowsFont')?.value).toBe(true)
  const slowTryOn = keys.timers[keys.timers.length - 1]!()
  for (let i = 0; i < 40; i++) await Promise.resolve()
  // Second t + Esc arrive while the WT write is paused in flight.
  await keys.key('t')
  await keys.key('escape')
  keys.setPause()
  finishSlow()
  await slowTryOn
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(keys.store.get('windowsFont')?.value).toBe(false)
  expect(JSON.parse(keys.written.get(WT)!).profiles.list[0].font.face).toBe('JetBrains Mono')

  // t is ignored outside OS tab, and Esc never reverts another session's windowsFont if t wasn't pressed.
  await keys.open()
  await keys.key('tab')
  expect(keys.state.get('tab')).toBe('favorites')
  await keys.key('t')
  expect(keys.store.get('windowsFont')?.value).toBe(false)
  // Simulate another session toggling windowsFont in the shared store; Esc on this untouched picker leaves it true.
  keys.store.set('windowsFont', { value: true, version: (keys.store.get('windowsFont')?.version ?? 0) + 1 })
  await keys.key('escape')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(keys.store.get('windowsFont')?.value).toBe(true)

  // Picker failed font-off write keeps appliedFont=true so unsealing and Esc restores JetBrains Mono instead of leaving Lucida Console.
  keys.store.set('windowsFont', { value: false, version: (keys.store.get('windowsFont')?.version ?? 0) + 1 })
  keys.state.set('appliedFont', false)
  await keys.open()
  await keys.key('t')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(JSON.parse(keys.written.get(WT)!).profiles.list[0].font.face).toBe('Lucida Console')
  keys.sealed.add(norm(WT))
  await keys.key('t')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(JSON.parse(keys.written.get(WT)!).profiles.list[0].font.face).toBe('Lucida Console')
  expect(keys.state.get('appliedFont')).toBe(true)
  keys.sealed.delete(norm(WT))
  await keys.key('escape')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(keys.store.get('windowsFont')?.value).toBe(false)
  expect(keys.state.get('appliedFont')).toBe(false)
  expect(JSON.parse(keys.written.get(WT)!).profiles.list[0].font.face).toBe('JetBrains Mono')
})

test('Restoring Windows fonts retries partial WT and IDE failures without losing the baseline', async ($, on) => {
  const { files, sealed } = windowsFontWorld(on)
  const retroStateFile = `${HOME}/.claude/themmey/retro-state.json`
  await $.session.start(START)
  // Failed WT font-off write keeps appliedFont=true so after unsealing, a retry/switch restores JetBrains Mono instead of sticking.
  await $.command.run({ ...RUN, args: 'command-prompt --font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Lucida Console')
  sealed.add(norm(WT))
  await $.command.run({ ...RUN, args: `${fallback.slug} --no-font` })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Lucida Console')
  sealed.delete(norm(WT))
  await $.command.run({ ...RUN, args: fallback.slug })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('JetBrains Mono')

  // Mid-restore IDE failure after WT restores preserves IDE restoring slot so retrying after unseal restores IDE font.
  const vsSettings = `${HOME}/.config/Code/User/settings.json`
  files.set(vsSettings, JSON.stringify({ 'editor.fontSize': 14 }, null, 2))
  await $.command.run({ ...RUN, args: 'command-prompt --font' })
  expect(JSON.parse(files.get(vsSettings)!)['terminal.integrated.fontFamily']).toBe('Lucida Console')
  sealed.add(norm(vsSettings))
  await $.command.run({ ...RUN, args: `${fallback.slug} --no-font` })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('JetBrains Mono')
  expect(JSON.parse(files.get(vsSettings)!)['terminal.integrated.fontFamily']).toBe('Lucida Console')
  expect(JSON.parse(files.get(retroStateFile)!).vscode[vsSettings].fontFamily.applied).toBe('Lucida Console')
  sealed.delete(norm(vsSettings))
  await $.command.run({ ...RUN, args: fallback.slug })
  expect(JSON.parse(files.get(vsSettings)!)['terminal.integrated.fontFamily']).toBeUndefined()
  expect(JSON.parse(files.get(retroStateFile)!)).toEqual({})

  // Corrupt WT JSON isolates its error without blocking VS Code theme updates.
  const prevWt = files.get(WT)!
  files.set(WT, '{bad json')
  const partialRun = await $.command.run({ ...RUN, args: nearby.slug })
  expect(partialRun.exitCode).toBeUndefined()
  expect(partialRun.text).toContain('Windows Terminal skipped')
  expect(JSON.parse(files.get(vsSettings)!)['workbench.colorCustomizations']).toBeDefined()
  files.set(WT, prevWt)
  // Partial sub-slot restore (e.g. campbell --no-font keeping WT cursor/theme while removing font) preserves restoring:true on crash before WT write.
  await $.command.run({ ...RUN, args: 'campbell --font' })
  sealed.add(norm(WT))
  await $.command.run({ ...RUN, args: 'campbell --no-font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Cascadia Mono')
  expect(JSON.parse(files.get(retroStateFile)!).wt[WT].profiles['{61c54bbd-c2c6-5271-96e7-009a87ff44bf}'].fontFace.original).toBe('JetBrains Mono')
  sealed.delete(norm(WT))
  await $.command.run({ ...RUN, args: 'campbell --no-font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('JetBrains Mono')
  await $.command.run({ ...RUN, args: fallback.slug })
  expect(JSON.parse(files.get(retroStateFile)!)).toEqual({})
})

test('Windows themes apply era-specific fonts, detect installed retro TTFs, and fall back cleanly on Win10', async ($, on) => {
  const vsSettings = 'C:/roaming/Code/User/settings.json'
  const herdrSettings = `${HOME}/.config/herdr-app/settings.json`
  const warpSettings = 'C:/local/warp/Warp/config/settings.toml'
  const installedFiles = new Set<string>([
    norm('C:/Windows/Fonts/consola.ttf'),
    norm('C:/local/Microsoft/Windows/Fonts/BigBlueTermPlusNerdFontMono-Regular.ttf'),
    norm('C:/local/Microsoft/Windows/Fonts/3270NerdFontMono-Regular.ttf'),
  ])
  const { files } = world(
    on,
    { APPDATA: 'C:/roaming', LOCALAPPDATA: 'C:/local' },
    path => installedFiles.has(norm(path)),
  )
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(WT, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback), cursorShape: 'bar', font: { face: 'JetBrains Mono', size: 10 } }] },
  }))
  files.set(vsSettings, JSON.stringify({ 'editor.fontSize': 14 }, null, 2))
  files.set(herdrSettings, JSON.stringify({ font: 'Geist Mono', ui_font: 'Geist', font_ligatures: true }, null, 2))
  files.set('C:/roaming/warp/Warp/other', '')
  files.set(warpSettings, '[appearance.text]\nfont_name = "Fira Code"\n')
  await $.session.start(START)

  // PowerShell -> Consolas + cleartype
  await $.command.run({ ...RUN, args: 'powershell --font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Consolas')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].antialiasingMode).toBe('cleartype')
  expect(JSON.parse(files.get(vsSettings)!)['terminal.integrated.fontFamily']).toBe('Consolas')
  expect(JSON.parse(files.get(herdrSettings)!)).toMatchObject({ font: 'Consolas', ui_font: 'Consolas' })
  expect(files.get(warpSettings)).toContain('font_name = "Consolas"')

  // Windows 3.1 -> Courier New + aliased
  await $.command.run({ ...RUN, args: 'windows-3-1 --font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Courier New')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].antialiasingMode).toBe('aliased')
  expect(JSON.parse(files.get(vsSettings)!)['terminal.integrated.fontFamily']).toBe('Courier New')
  expect(JSON.parse(files.get(herdrSettings)!)).toMatchObject({ font: 'Courier New', ui_font: 'Courier New' })
  expect(files.get(warpSettings)).toContain('font_name = "Courier New"')

  // MS-DOS & QBasic -> installed BigBlueTermPlus Nerd Font Mono + aliased across WT, Herdr, Warp, and VS Code
  await $.command.run({ ...RUN, args: 'ms-dos --font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('BigBlueTermPlus Nerd Font Mono')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].antialiasingMode).toBe('aliased')
  expect(JSON.parse(files.get(vsSettings)!)['terminal.integrated.fontFamily']).toBe('BigBlueTermPlus Nerd Font Mono')
  expect(JSON.parse(files.get(herdrSettings)!)).toMatchObject({
    font: 'BigBlueTermPlus Nerd Font Mono',
    ui_font: 'Geist',
  })
  expect(files.get(warpSettings)).toContain('font_name = "BigBlueTermPlus Nerd Font Mono"')

  await $.command.run({ ...RUN, args: 'qbasic --font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('BigBlueTermPlus Nerd Font Mono')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].antialiasingMode).toBe('aliased')
  expect(JSON.parse(files.get(herdrSettings)!)).toMatchObject({
    font: 'BigBlueTermPlus Nerd Font Mono',
    ui_font: 'Geist',
  })

  // Phosphor Amber -> installed 3270 Nerd Font Mono + grayscale
  await $.command.run({ ...RUN, args: 'phosphor-amber --font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('3270 Nerd Font Mono')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].antialiasingMode).toBe('grayscale')
  expect(JSON.parse(files.get(vsSettings)!)['terminal.integrated.fontFamily']).toBe('3270 Nerd Font Mono')
  expect(JSON.parse(files.get(herdrSettings)!)).toMatchObject({ font: '3270 Nerd Font Mono', ui_font: '3270 Nerd Font Mono' })

  // Win10 fallback (consola.ttf present without CascadiaMono.ttf) -> WT gets Cascadia Mono, non-WT apps get Consolas
  await $.command.run({ ...RUN, args: 'campbell --font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Cascadia Mono')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].antialiasingMode).toBe('grayscale')
  expect(JSON.parse(files.get(vsSettings)!)['terminal.integrated.fontFamily']).toBe('Consolas')
  expect(JSON.parse(files.get(herdrSettings)!)).toMatchObject({ font: 'Consolas', ui_font: 'Consolas' })
  expect(files.get(warpSettings)).toContain('font_name = "Consolas"')

  // PL-only Win10 (CascadiaMonoPL.ttf present without CascadiaMono.ttf) -> WT gets Cascadia Mono, non-WT apps get Cascadia Mono PL
  installedFiles.add(norm('C:/Windows/Fonts/CascadiaMonoPL.ttf'))
  await $.command.run({ ...RUN, args: 'campbell --font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Cascadia Mono')
  expect(JSON.parse(files.get(vsSettings)!)['terminal.integrated.fontFamily']).toBe('Cascadia Mono PL')
  expect(JSON.parse(files.get(herdrSettings)!)).toMatchObject({ font: 'Cascadia Mono PL', ui_font: 'Cascadia Mono PL' })
  expect(files.get(warpSettings)).toContain('font_name = "Cascadia Mono PL"')
  installedFiles.delete(norm('C:/Windows/Fonts/CascadiaMonoPL.ttf'))

  // MS-DOS -> manual WT edit to Consolas -> QBasic keeps Consolas and drops 'aliased'
  await $.command.run({ ...RUN, args: 'ms-dos --font' })
  const wtCur = JSON.parse(files.get(WT)!)
  expect(wtCur.profiles.list[0].antialiasingMode).toBe('aliased')
  wtCur.profiles.list[0].font.face = 'Consolas'
  files.set(WT, JSON.stringify(wtCur))
  await $.command.run({ ...RUN, args: 'qbasic --font' })
  const wtAfterManual = JSON.parse(files.get(WT)!)
  expect(wtAfterManual.profiles.list[0].font.face).toBe('Consolas')
  expect(wtAfterManual.profiles.list[0].antialiasingMode).toBeUndefined()

  // Disabling retro fonts on the active OS theme restores both Herdr font slots.
  await $.command.run({ ...RUN, args: 'qbasic --no-font' })
  expect(JSON.parse(files.get(herdrSettings)!)).toMatchObject({ font: 'Geist Mono', ui_font: 'Geist', font_ligatures: true })

  // Switching to a non-OS theme clears the remaining retro state.
  await $.command.run({ ...RUN, args: `${fallback.slug} --no-font` })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Consolas')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].antialiasingMode).toBeUndefined()
  expect(JSON.parse(files.get(vsSettings)!)['terminal.integrated.fontFamily']).toBeUndefined()
  expect(JSON.parse(files.get(herdrSettings)!)).toMatchObject({ font: 'Geist Mono', ui_font: 'Geist', font_ligatures: true })
  expect(files.get(warpSettings)).toContain('font_name = "Fira Code"')
  expect(JSON.parse(files.get(`${HOME}/.claude/themmey/retro-state.json`)!)).toEqual({})
})

test('Redirected AppData uses SystemRoot for Windows font detection and honors PL-only without consola.ttf', async ($, on) => {
  const redirWt = 'D:/local/Packages/Microsoft.WindowsTerminal_8wekyb3d8bbwe/LocalState/settings.json'
  const redirVs = 'D:/roaming/Code/User/settings.json'
  const redirInstalled = new Set<string>([norm('C:/Windows/Fonts/consola.ttf')])
  const redir = world(
    on,
    { APPDATA: 'D:/roaming', LOCALAPPDATA: 'D:/local', SystemRoot: 'C:/Windows' },
    path => redirInstalled.has(norm(path)),
  )
  redir.files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  redir.files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  redir.files.set(redirWt, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback), font: { face: 'JetBrains Mono' } }] },
  }))
  redir.files.set(redirVs, JSON.stringify({ 'editor.fontSize': 14 }, null, 2))
  await $.session.start(START)
  await $.command.run({ ...RUN, args: 'campbell --font' })
  expect(JSON.parse(redir.files.get(redirWt)!).profiles.list[0].font.face).toBe('Cascadia Mono')
  expect(JSON.parse(redir.files.get(redirVs)!)['terminal.integrated.fontFamily']).toBe('Consolas')

  // Even when consola.ttf is absent/unreadable, CascadiaMonoPL.ttf is honored for non-WT apps instead of plain Cascadia Mono.
  redirInstalled.clear()
  redirInstalled.add(norm('C:/Windows/Fonts/CascadiaMonoPL.ttf'))
  await $.command.run({ ...RUN, args: 'campbell --font' })
  expect(JSON.parse(redir.files.get(redirWt)!).profiles.list[0].font.face).toBe('Cascadia Mono')
  expect(JSON.parse(redir.files.get(redirVs)!)['terminal.integrated.fontFamily']).toBe('Cascadia Mono PL')
})

test('Linux fc-list discovers nested retro fonts when direct directory probes miss them and retries after failures', async ($, on) => {
  const home = '/home/linus-fonts'
  const xdgConfig = `${home}/.config`
  const xdgData = `${home}/.local/share`
  const linuxWorld = world(on, { HOME: home, XDG_CONFIG_HOME: xdgConfig, XDG_DATA_HOME: xdgData }, undefined, undefined, false)
  const clock = mock.clock(on)
  const fcCalls: string[][] = []
  let fcAttempt = 0
  on('process.run', async (_$, e) => {
    fcCalls.push([...e.argv])
    if (e.argv[0] === 'fc-list') {
      fcAttempt++
      if (fcAttempt === 1) {
        return { value: { exitCode: 1, stdout: '', stderr: 'timeout', isStdoutTruncated: false, isStderrTruncated: false } }
      }
      if (fcAttempt === 2) {
        return { value: { exitCode: 0, stdout: 'DejaVu Sans Mono\n', stderr: '', isStdoutTruncated: true, isStderrTruncated: false } }
      }
      if (fcAttempt === 3) {
        return { value: { exitCode: 0, stdout: 'DejaVu Sans Mono\n', stderr: 'warn', isStdoutTruncated: false, isStderrTruncated: true } }
      }
      if (fcAttempt === 4) {
        return { value: { exitCode: 0, stdout: 'DejaVu Sans Mono\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
      }
      return { value: { exitCode: 0, stdout: 'PxPlus IBM VGA8\nDejaVu Sans Mono\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  linuxWorld.files.set(`${home}/.claude/settings.json`, JSON.stringify({ theme: LIVE }, null, 2))
  linuxWorld.files.set(`${home}/.claude/themes/themmey.json`, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  linuxWorld.files.set(`${xdgConfig}/Code/User/settings.json`, '{}')
  linuxWorld.files.set(`${xdgConfig}/herdr-app/settings.json`, '{"font":"Geist Mono"}')
  linuxWorld.files.set(`${xdgData}/warp-terminal/other`, '')
  linuxWorld.files.set(`${xdgConfig}/warp-terminal/settings.toml`, '[appearance.text]\nfont_name = "Fira Code"\n')
  await $.session.start({ ...START, cwd: home })

  // Non-zero exit and truncated stdout/stderr results fall back to DejaVu Sans Mono without poisoning the cache.
  for (let i = 0; i < 4; i++) {
    await $.command.run({ ...RUN, args: 'ms-dos --font' })
    expect(JSON.parse(linuxWorld.files.get(`${xdgConfig}/Code/User/settings.json`)!)['terminal.integrated.fontFamily']).toBe('DejaVu Sans Mono')
  }

  // Explicit command refresh bypasses the 10s cache immediately (discovering newly installed fonts), while picker try-on reuses the fresh cache.
  await $.command.run({ ...RUN, args: 'ms-dos --font' })
  expect(fcCalls.filter(argv => argv[0] === 'fc-list')).toHaveLength(5)
  expect(JSON.parse(linuxWorld.files.get(`${xdgConfig}/Code/User/settings.json`)!)['terminal.integrated.fontFamily']).toBe('PxPlus IBM VGA8')
  expect(JSON.parse(linuxWorld.files.get(`${xdgConfig}/herdr-app/settings.json`)!).font).toBe('PxPlus IBM VGA8')
  expect(linuxWorld.files.get(`${xdgConfig}/warp-terminal/settings.toml`)).toContain('font_name = "PxPlus IBM VGA8"')

  await $.command.run({ ...RUN, args: '' })
  const ui = await mount($)
  await $.ui.scroll({ ...pane, offset: 1, by: 1, bodyRows: 30, contentRows: 40, pointer: { column: 4, row: 8 }, origin: person })
  await clock.advance(500)
  await drained()
  expect(JSON.parse(linuxWorld.files.get(`${home}/.claude/themes/themmey.json`)!).name).toBe(
    toLiveTheme(list.find(t => t.slug === 'phosphor-amber')!).name,
  )
  expect(fcCalls.filter(argv => argv[0] === 'fc-list')).toHaveLength(5)
  await ui.unmount()
})

test('Herdr dwrite.dll shim syncs render.json and crisp font metrics across Windows themes and skips render.json when absent', async ($, on) => {
  const herdrDir = `${HOME}/.config/herdr-app`
  const herdrSettings = `${herdrDir}/settings.json`
  const herdrRender = `${herdrDir}/render.json`
  const shimDll = 'C:/local/Programs/herdr-app/dwrite.dll'
  const installedFiles = new Set<string>([
    norm('C:/Windows/Fonts/consola.ttf'),
    norm('C:/local/Microsoft/Windows/Fonts/3270NerdFontMono-Regular.ttf'),
    norm(shimDll),
  ])
  const { files, log, sealed } = world(
    on,
    { APPDATA: 'C:/roaming', LOCALAPPDATA: 'C:/local' },
    path => installedFiles.has(norm(path)),
  )
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  const wtWithOrigSpacing = JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: {
      list: [{
        guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}',
        colorScheme: scheme(fallback),
        font: { face: 'JetBrains Mono', size: 10, weight: 'medium', cellHeight: '1.6' },
      }],
    },
  })
  files.set(WT, wtWithOrigSpacing)
  files.set(herdrSettings, JSON.stringify({
    font: 'BitstromWera Nerd Font',
    ui_font: 'Lucida Console',
    font_size: 12,
    font_weight: 200,
    font_weight_bold: 600,
    terminal_line_height: 1.4,
    terminal_cell_width: 1.1,
    font_ligatures: true,
  }, null, 2))
  await $.session.start(START)

  // QBasic --font (Lucida Console fallback, aliased) -> render.json aliased + 13.3333 / 400 / 400 / 1 / 1 in Herdr & 1.0 in WT
  await $.command.run({ ...RUN, args: 'qbasic --font' })
  expect(JSON.parse(files.get(herdrRender)!)).toEqual({ antialiasingMode: 'aliased', font: 'Lucida Console' })
  expect(JSON.parse(files.get(herdrSettings)!)).toMatchObject({
    font: 'Lucida Console',
    ui_font: 'Lucida Console',
    font_size: 13.3333,
    font_weight: 400,
    font_weight_bold: 400,
    terminal_line_height: 1,
    terminal_cell_width: 1,
    font_ligatures: false,
  })
  expect(JSON.parse(files.get(WT)!).profiles.list[0]).toMatchObject({
    font: { face: 'Lucida Console', size: 10, weight: 'normal', cellHeight: '1.0', cellWidth: '1.0ch' },
    intenseTextStyle: 'bright',
    antialiasingMode: 'aliased',
  })

  // Command Prompt --font -> 1.05 line height in Herdr and '1.05' cellHeight in WT
  await $.command.run({ ...RUN, args: 'command-prompt --font' })
  expect(JSON.parse(files.get(herdrSettings)!)).toMatchObject({
    font: 'Lucida Console',
    ui_font: 'Lucida Console',
    font_size: 13.3333,
    terminal_line_height: 1.05,
    terminal_cell_width: 1,
  })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font).toMatchObject({
    face: 'Lucida Console',
    size: 10,
    cellHeight: '1.05',
    cellWidth: '1.0ch',
  })

  // PowerShell --font (Consolas, cleartype) -> render.json cleartype + 1.0 / '1.17' spacing
  await $.command.run({ ...RUN, args: 'powershell --font' })
  expect(JSON.parse(files.get(herdrRender)!)).toEqual({ antialiasingMode: 'cleartype', font: 'Consolas' })
  expect(JSON.parse(files.get(herdrSettings)!)).toMatchObject({
    font: 'Consolas',
    ui_font: 'Consolas',
    font_size: 13.3333,
    font_weight: 400,
    font_weight_bold: 400,
    terminal_line_height: 1,
    terminal_cell_width: 1,
    font_ligatures: false,
  })
  expect(JSON.parse(files.get(WT)!).profiles.list[0]).toMatchObject({
    font: { face: 'Consolas', size: 10, weight: 'normal', cellHeight: '1.17', cellWidth: '1.0ch' },
    intenseTextStyle: 'bright',
    antialiasingMode: 'cleartype',
  })

  // Campbell --font (Cascadia Mono, grayscale) -> 1.03 / '1.2' spacing + 400 bold weight (WT bright-only default) + no intenseTextStyle: 'none'
  await $.command.run({ ...RUN, args: 'campbell --font' })
  expect(JSON.parse(files.get(herdrSettings)!)).toMatchObject({
    font: 'Consolas',
    ui_font: 'Consolas',
    font_size: 13.3333,
    font_weight: 400,
    font_weight_bold: 400,
    terminal_line_height: 1.03,
    terminal_cell_width: 1,
  })
  const campbellWt = JSON.parse(files.get(WT)!).profiles.list[0]
  expect(campbellWt.font).toMatchObject({ face: 'Cascadia Mono', size: 10, weight: 'normal', cellHeight: '1.2', cellWidth: '1.0ch' })
  expect(campbellWt.intenseTextStyle).toBeUndefined()

  // Phosphor Amber --font (3270 Nerd Font Mono, grayscale) -> render.json grayscale, 16px / 12pt, 1.0 / '1.09'
  await $.command.run({ ...RUN, args: 'phosphor-amber --font' })
  expect(JSON.parse(files.get(herdrRender)!)).toEqual({ antialiasingMode: 'grayscale', font: '3270 Nerd Font Mono' })
  expect(JSON.parse(files.get(herdrSettings)!)).toMatchObject({
    font: '3270 Nerd Font Mono',
    ui_font: '3270 Nerd Font Mono',
    font_size: 16,
    font_weight: 400,
    font_weight_bold: 400,
    terminal_line_height: 1,
    terminal_cell_width: 1,
  })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font).toMatchObject({
    face: '3270 Nerd Font Mono',
    size: 12,
    cellHeight: '1.09',
    cellWidth: '1.0ch',
  })

  // Sealed retro-state.json leaves render.json untouched when switching back to --no-font
  const retroStateFile = `${HOME}/.claude/themmey/retro-state.json`
  sealed.add(norm(retroStateFile))
  await $.command.run({ ...RUN, args: `${fallback.slug} --no-font` })
  expect(JSON.parse(files.get(herdrRender)!)).toEqual({ antialiasingMode: 'grayscale', font: '3270 Nerd Font Mono' })
  sealed.delete(norm(retroStateFile))

  // Sealed settings.json after render.json write rolls back render.json cleanly so retro-state and disk stay in sync
  sealed.add(norm(herdrSettings))
  await $.command.run({ ...RUN, args: 'qbasic --font' })
  expect(JSON.parse(files.get(herdrRender)!)).toEqual({ antialiasingMode: 'grayscale', font: '3270 Nerd Font Mono' })
  sealed.delete(norm(herdrSettings))

  // Double-failure: settings.json fails AND render.json rollback write fails -> retro-state retains the written render slots so a later --no-font restores render.json cleanly
  sealed.add(norm(herdrSettings))
  log.writeFail = (p, text) => {
    if (norm(p) === norm(herdrRender) && JSON.parse(text).antialiasingMode === 'grayscale') {
      log.writeFail = undefined
      throw new Error('render rollback sealed')
    }
  }
  await $.command.run({ ...RUN, args: 'qbasic --font' })
  expect(JSON.parse(files.get(herdrRender)!)).toEqual({ antialiasingMode: 'aliased', font: 'Lucida Console' })
  expect(JSON.parse(files.get(retroStateFile)!).herdr[herdrSettings].antialiasingMode.applied).toBe('aliased')
  sealed.delete(norm(herdrSettings))

  // Leaving OS themes releases the font filter and metrics. Only smooth Herdr rendering stays managed.
  await $.command.run({ ...RUN, args: fallback.slug })
  expect(JSON.parse(files.get(herdrRender)!)).toEqual({ antialiasingMode: 'grayscale' })
  expect(JSON.parse(files.get(herdrSettings)!)).toMatchObject({
    font: 'BitstromWera Nerd Font',
    ui_font: 'Lucida Console',
    font_size: 12,
    font_weight: 200,
    font_weight_bold: 600,
    terminal_line_height: 1.4,
    terminal_cell_width: 1.1,
    font_ligatures: true,
  })
  const restoredWt = JSON.parse(files.get(WT)!).profiles.list[0]
  expect(restoredWt.font).toEqual({ face: 'JetBrains Mono', size: 10, weight: 'medium', cellHeight: '1.6' })
  expect(restoredWt.intenseTextStyle).toBeUndefined()
  expect(restoredWt.antialiasingMode).toBeUndefined()
  const smoothState = { herdr: { [herdrSettings]: { antialiasingMode: { hadKey: false, applied: 'grayscale' } } } }
  expect(JSON.parse(files.get(retroStateFile)!)).toEqual(smoothState)

  // Start again without a render file. A failed final save must still allow the next OS theme.
  files.delete(norm(herdrRender))
  files.delete(norm(retroStateFile))
  await $.command.run({ ...RUN, args: 'qbasic --font' })
  expect(JSON.parse(files.get(herdrRender)!)).toEqual({ antialiasingMode: 'aliased', font: 'Lucida Console' })
  let failSecondJournalSave = 0
  log.writeFail = p => {
    if (norm(p) === norm(retroStateFile)) {
      failSecondJournalSave++
      if (failSecondJournalSave === 2) {
        log.writeFail = undefined
        throw new Error('post-restore save failed')
      }
    }
  }
  await $.command.run({ ...RUN, args: `${fallback.slug} --no-font` })
  expect(JSON.parse(files.get(herdrRender)!)).toEqual({ antialiasingMode: 'grayscale' })
  expect(JSON.parse(files.get(retroStateFile)!).herdr[herdrSettings].antialiasingMode).toEqual({
    hadKey: false,
    applied: 'grayscale',
    previousApplied: 'aliased',
  })
  await $.command.run({ ...RUN, args: 'qbasic --font' })
  expect(JSON.parse(files.get(herdrRender)!)).toEqual({ antialiasingMode: 'aliased', font: 'Lucida Console' })
  await $.command.run({ ...RUN, args: `${fallback.slug} --no-font` })
  expect(JSON.parse(files.get(retroStateFile)!)).toEqual(smoothState)

  // Without dwrite.dll or an existing render.json, no render.json is created
  installedFiles.delete(norm(shimDll))
  files.delete(norm(herdrRender))
  await $.command.run({ ...RUN, args: fallback.slug })
  expect(files.has(herdrRender)).toBe(false)
  await $.command.run({ ...RUN, args: 'qbasic --font' })
  expect(files.has(herdrRender)).toBe(false)
})

test('WT Store size takes deterministic precedence over Preview, and HERDR_APP_HOME is synced', async ($, on) => {
  const customHerdr = 'D:/custom-herdr-home'
  const herdrSettings = `${customHerdr}/settings.json`
  const herdrRender = `${customHerdr}/render.json`
  const installedFiles = new Set<string>([norm('C:/local/Programs/herdr-app/dwrite.dll')])
  const { files } = world(
    on,
    { LOCALAPPDATA: 'C:/local', HERDR_APP_HOME: customHerdr },
    path => installedFiles.has(norm(path)),
  )
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(WT, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback), font: { face: 'JetBrains Mono', size: 10 } }] },
  }))
  files.set(WT_PREVIEW, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback), font: { face: 'JetBrains Mono', size: 14 } }] },
  }))
  files.set(herdrSettings, JSON.stringify({ font: 'Geist Mono', font_size: 12 }, null, 2))
  await $.session.start(START)

  await $.command.run({ ...RUN, args: 'qbasic --font' })
  // Store WT size (10 -> 13.3333) wins over Preview WT size (14 -> 18.6667), and HERDR_APP_HOME receives render.json.
  expect(JSON.parse(files.get(herdrSettings)!).font_size).toBe(13.3333)
  expect(JSON.parse(files.get(herdrRender)!)).toEqual({ antialiasingMode: 'aliased', font: 'Lucida Console' })
})

test('exact WT_PROFILE_ID match in Preview beats Store defaultProfile fallback', async ($, on) => {
  const customHerdr = 'D:/custom-herdr-home'
  const herdrSettings = `${customHerdr}/settings.json`
  const previewOnlyGuid = '{aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee}'
  const installedFiles = new Set<string>([norm('C:/local/Programs/herdr-app/dwrite.dll')])
  const { files } = world(
    on,
    { LOCALAPPDATA: 'C:/local', HERDR_APP_HOME: customHerdr, WT_PROFILE_ID: previewOnlyGuid },
    path => installedFiles.has(norm(path)),
  )
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(WT, JSON.stringify({
    theme: 'dark',
    defaultProfile: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback), font: { face: 'JetBrains Mono', size: 10 } }] },
  }))
  files.set(WT_PREVIEW, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: previewOnlyGuid, colorScheme: scheme(fallback), font: { face: 'JetBrains Mono', size: 14 } }] },
  }))
  files.set(herdrSettings, JSON.stringify({ font: 'Geist Mono', font_size: 12 }, null, 2))
  await $.session.start(START)

  await $.command.run({ ...RUN, args: 'qbasic --font' })
  expect(JSON.parse(files.get(herdrSettings)!).font_size).toBe(18.6667)
})

test('mixed post-write and pre-write interruptions across WT and Herdr render.json recover cleanly on retry', async ($, on) => {
  const herdrDir = `${HOME}/.config/herdr-app`
  const herdrSettings = `${herdrDir}/settings.json`
  const herdrRender = `${herdrDir}/render.json`
  const retroStateFile = `${HOME}/.claude/themmey/retro-state.json`
  const installedFiles = new Set<string>([
    norm('C:/local/Microsoft/Windows/Fonts/BigBlueTermPlusNerdFontMono-Regular.ttf'),
    norm('C:/Windows/Fonts/consola.ttf'),
    norm('C:/local/Programs/herdr-app/dwrite.dll'),
  ])
  const { files, log } = world(
    on,
    { APPDATA: 'C:/roaming', LOCALAPPDATA: 'C:/local' },
    path => installedFiles.has(norm(path)),
  )
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(WT, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback), font: { face: 'JetBrains Mono', size: 10 } }] },
  }))
  files.set(herdrSettings, JSON.stringify({ font: 'BitstromWera Nerd Font', font_size: 12 }, null, 2))
  await $.session.start(START)

  await $.command.run({ ...RUN, args: 'qbasic --font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('BigBlueTermPlus Nerd Font Mono')
  expect(JSON.parse(files.get(herdrRender)!)).toEqual({ antialiasingMode: 'aliased', font: 'BigBlueTermPlus Nerd Font Mono' })

  // 1) Command Prompt writes WT + Herdr, then fails postState journal save (#2 retroState write).
  let retroWrites = 0
  log.writeFail = p => {
    if (norm(p) === norm(retroStateFile) && ++retroWrites === 2) throw new Error('postState interrupted')
  }
  await $.command.run({ ...RUN, args: 'command-prompt --font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Lucida Console')
  expect(JSON.parse(files.get(herdrRender)!)).toEqual({ antialiasingMode: 'aliased', font: 'Lucida Console' })

  // 2) PowerShell saves preState (#1 retroState write), then fails app writes AND postState (#2 retroState write) before WT/Herdr are written.
  retroWrites = 0
  log.writeFail = p => {
    const np = norm(p)
    if (np === norm(retroStateFile) && ++retroWrites === 2) throw new Error('rollback save interrupted')
    if (np === norm(WT) || np === norm(herdrRender) || np === norm(herdrSettings)) throw new Error('app write interrupted')
  }
  await $.command.run({ ...RUN, args: 'powershell --font' })
  log.writeFail = undefined
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Lucida Console')
  expect(JSON.parse(files.get(herdrRender)!)).toEqual({ antialiasingMode: 'aliased', font: 'Lucida Console' })

  // 3) Retry PowerShell cleanly, then release all font overrides for a regular palette.
  await $.command.run({ ...RUN, args: 'powershell --font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Consolas')
  expect(JSON.parse(files.get(herdrRender)!)).toEqual({ antialiasingMode: 'cleartype', font: 'Consolas' })
  await $.command.run({ ...RUN, args: `${fallback.slug} --no-font` })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font).toEqual({ face: 'JetBrains Mono', size: 10 })
  expect(JSON.parse(files.get(herdrRender)!)).toEqual({ antialiasingMode: 'grayscale' })
  expect(JSON.parse(files.get(retroStateFile)!)).toEqual({
    herdr: { [herdrSettings]: { antialiasingMode: { hadKey: false, applied: 'grayscale' } } },
  })
})

test('retroLock serializes concurrent session applies and recovers after crashed lock expiry', async ($, on) => {
  const herdrDir = `${HOME}/.config/herdr-app`
  const herdrSettings = `${herdrDir}/settings.json`
  const retroStateFile = `${HOME}/.claude/themmey/retro-state.json`
  const installedFiles = new Set<string>([
    norm('C:/local/Microsoft/Windows/Fonts/BigBlueTermPlusNerdFontMono-Regular.ttf'),
    norm('C:/Windows/Fonts/consola.ttf'),
    norm('C:/local/Programs/herdr-app/dwrite.dll'),
  ])
  const storeMap = new Map<string, { value: unknown; version: number }>()
  let failStoreReads = 0
  on('store.get', async (_$, e) => {
    if (e.key === 'retroLock' && failStoreReads > 0) {
      failStoreReads--
      throw new Error('store read unavailable')
    }
    const held = storeMap.get(e.key)
    return e.isVersioned ? { value: held?.value, version: held?.version ?? 0 } : { value: held?.value }
  })
  on('store.set', async (_$, e) => {
    const cur = storeMap.get(e.key)
    const ver = cur?.version ?? 0
    if (e.ifVersion !== undefined && e.ifVersion !== ver) {
      return { value: { isSet: false, version: ver } }
    }
    storeMap.set(e.key, { value: e.value, version: ver + 1 })
    return { value: { isSet: true, version: ver + 1 } }
  })
  const { files, log } = world(
    on,
    { APPDATA: 'C:/roaming', LOCALAPPDATA: 'C:/local' },
    path => installedFiles.has(norm(path)),
    undefined,
    true,
    true,
  )
  const clock = mock.clock(on)
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(WT, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback), font: { face: 'JetBrains Mono', size: 10 } }] },
  }))
  files.set(herdrSettings, JSON.stringify({ font: 'BitstromWera Nerd Font', font_size: 12 }, null, 2))
  await $.session.start(START)

  // 1) Lease held while WT write is in flight, then released cleanly on completion.
  let finishSlow = () => {}
  log.slow = { path: WT, done: new Promise<void>(resolve => { finishSlow = resolve }) }
  const run1 = $.command.run({ ...RUN, args: 'qbasic --font' })
  await clock.settle()
  expect(storeMap.get('retroLock')?.value).toMatchObject({
    owner: expect.any(String),
    at: expect.any(Number),
  })
  log.slow = undefined
  finishSlow()
  await run1
  expect(storeMap.get('retroLock')?.value).toBeNull()

  // 2) Active foreign retroLock delays reading WT/retro-state until released, avoiding clobbering another session's apply.
  storeMap.set('retroLock', { value: { owner: 'other-session', at: Date.now() }, version: (storeMap.get('retroLock')?.version ?? 0) + 1 })
  const run2 = $.command.run({ ...RUN, args: 'powershell --font' })
  await clock.advance(50)
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('BigBlueTermPlus Nerd Font Mono')

  const otherWt = JSON.parse(files.get(WT)!)
  otherWt.profiles.list[0].colorScheme = scheme(list.find(t => t.slug === 'command-prompt')!)
  otherWt.profiles.list[0].antialiasingMode = 'aliased'
  otherWt.profiles.list[0].intenseTextStyle = 'bright'
  otherWt.profiles.list[0].font = {
    face: 'Lucida Console',
    size: 10,
    weight: 'normal',
    cellHeight: '1.05',
    cellWidth: '1.0ch',
  }
  files.set(WT, JSON.stringify(otherWt))
  const otherRetro = JSON.parse(files.get(retroStateFile)!)
  const wtProf = otherRetro.wt[WT.replace(/\//g, '\\')] ?? otherRetro.wt[WT]
  wtProf.profiles['{61c54bbd-c2c6-5271-96e7-009a87ff44bf}'].fontFace.applied = 'Lucida Console'
  wtProf.profiles['{61c54bbd-c2c6-5271-96e7-009a87ff44bf}'].fontSize.applied = 10
  wtProf.profiles['{61c54bbd-c2c6-5271-96e7-009a87ff44bf}'].cellHeight.applied = '1.05'
  files.set(retroStateFile, JSON.stringify(otherRetro, null, 2) + '\n')
  storeMap.set('retroLock', { value: null, version: (storeMap.get('retroLock')?.version ?? 0) + 1 })

  await clock.advance(25)
  await run2
  const wtProfAfter2Json = JSON.parse(files.get(WT)!).profiles.list[0]
  expect(wtProfAfter2Json.font.face).toBe('Consolas')
  expect(wtProfAfter2Json.font.cellHeight).toBe('1.17')
  expect(wtProfAfter2Json.antialiasingMode).toBe('cleartype')
  const retroAfter2 = JSON.parse(files.get(retroStateFile)!)
  const wtProfAfter2 = (retroAfter2.wt[WT.replace(/\//g, '\\')] ?? retroAfter2.wt[WT]).profiles['{61c54bbd-c2c6-5271-96e7-009a87ff44bf}']
  expect(wtProfAfter2.fontFace).toMatchObject({ hadKey: true, original: 'JetBrains Mono', applied: 'Consolas' })
  expect(wtProfAfter2.fontFace.userOwned).toBeUndefined()
  expect(storeMap.get('retroLock')?.value).toBeNull()

  // 3) Crashed foreign holder expires after TTL so --no-font still restores originals cleanly.
  storeMap.set('retroLock', { value: { owner: 'crashed-session', at: Date.now() }, version: (storeMap.get('retroLock')?.version ?? 0) + 1 })
  const run3 = $.command.run({ ...RUN, args: `${fallback.slug} --no-font` })
  await clock.advance(10_100)
  await run3
  expect(storeMap.get('retroLock')?.value).toBeNull()
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font).toEqual({ face: 'JetBrains Mono', size: 10 })
  expect(JSON.parse(files.get(herdrSettings)!).font).toBe('BitstromWera Nerd Font')
  const smoothState = { herdr: { [herdrSettings]: { antialiasingMode: { hadKey: false, applied: 'grayscale' } } } }
  expect(JSON.parse(files.get(retroStateFile)!)).toEqual(smoothState)

  // 4) Lease-loss fencing: if another holder steals the lock mid-apply, the stale session aborts before writing Herdr or overwriting retro-state.
  const herdrBeforeFencing = files.get(herdrSettings)!
  log.slow = { path: WT, done: new Promise<void>(resolve => { finishSlow = resolve }) }
  const run4 = $.command.run({ ...RUN, args: 'qbasic --font' })
  await clock.settle()
  storeMap.set('retroLock', { value: { owner: 'stealer-session', at: Date.now() }, version: (storeMap.get('retroLock')?.version ?? 0) + 1 })
  log.slow = undefined
  finishSlow()
  const fencedOut = await run4
  expect(fencedOut.text).toContain('retro settings skipped')
  expect(files.get(herdrSettings)).toBe(herdrBeforeFencing)
  // Stale session did not overwrite retro-state with a postState, keeping the preState WT snapshot so --no-font recovers cleanly.
  storeMap.set('retroLock', { value: null, version: (storeMap.get('retroLock')?.version ?? 0) + 1 })
  await $.command.run({ ...RUN, args: `${fallback.slug} --no-font` })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font).toEqual({ face: 'JetBrains Mono', size: 10 })
  expect(JSON.parse(files.get(herdrSettings)!).font).toBe('BitstromWera Nerd Font')
  expect(JSON.parse(files.get(retroStateFile)!)).toEqual(smoothState)

  // 5) Initial store.get failures fail closed instead of dropping locking and bypassing another session's lease.
  storeMap.set('retroLock', { value: { owner: 'active-foreign', at: Date.now() }, version: (storeMap.get('retroLock')?.version ?? 0) + 1 })
  failStoreReads = 3
  const wtBeforeError = files.get(WT)!
  const errP = $.command.run({ ...RUN, args: 'qbasic --font' })
  await clock.advance(100)
  const errOut = await errP
  expect(errOut.text).toContain('retro settings skipped')
  expect(files.get(WT)).toBe(wtBeforeError)
})

test('exact WT_PROFILE_ID omitted font.size defaults to 12pt over Store size, and PATH herdr-app.exe shim triggers render.json', async ($, on) => {
  const herdrDir = `${HOME}/.config/herdr-app`
  const herdrSettings = `${herdrDir}/settings.json`
  const herdrRender = `${herdrDir}/render.json`
  const customBin = 'C:/custom-herdr-bin'
  const installedFiles = new Set<string>([
    norm('C:/Windows/Fonts/CascadiaMono.ttf'),
    norm(`${customBin}/herdr-app.exe`),
    norm(`${customBin}/dwrite.dll`),
  ])
  const { files } = world(
    on,
    {
      APPDATA: 'C:/roaming',
      LOCALAPPDATA: 'C:/local',
      WT_PROFILE_ID: '{22222222-2222-2222-2222-222222222222}',
      PATH: customBin,
    },
    path => installedFiles.has(norm(path)),
  )
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(WT, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback), font: { face: 'JetBrains Mono', size: 10 } }] },
  }))
  files.set(WT_PREVIEW, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{22222222-2222-2222-2222-222222222222}', colorScheme: scheme(fallback), font: { face: 'Fira Code' } }] },
  }))
  files.set(herdrSettings, JSON.stringify({ font: 'BitstromWera Nerd Font', font_size: 13 }, null, 2))
  await $.session.start(START)

  await $.command.run({ ...RUN, args: 'campbell --font' })
  // Exact WT_PROFILE_ID had omitted font.size -> defaults to 12pt (= 16px in Herdr) rather than Store's 10pt (= 13px).
  expect(JSON.parse(files.get(herdrSettings)!).font_size).toBe(16)
  expect(JSON.parse(files.get(herdrRender)!)).toEqual({ antialiasingMode: 'grayscale', font: 'Cascadia Mono' })
})

test('retroLock heals a late stale retro-state.json write after lease expiry', async ($, on) => {
  const herdrDir = `${HOME}/.config/herdr-app`
  const herdrSettings = `${herdrDir}/settings.json`
  const retroStateFile = `${HOME}/.claude/themmey/retro-state.json`
  const installedFiles = new Set<string>([
    norm('C:/local/Microsoft/Windows/Fonts/BigBlueTermPlusNerdFontMono-Regular.ttf'),
    norm('C:/Windows/Fonts/consola.ttf'),
  ])
  const storeMap = new Map<string, { value: unknown; version: number }>()
  const { files, log } = world(
    on,
    { APPDATA: 'C:/roaming', LOCALAPPDATA: 'C:/local' },
    path => installedFiles.has(norm(path)),
    undefined,
    true,
    true,
  )
  on('store.get', async (_$, e) => {
    const held = storeMap.get(e.key)
    return e.isVersioned ? { value: held?.value, version: held?.version ?? 0 } : { value: held?.value }
  })
  on('store.set', async (_$, e) => {
    const cur = storeMap.get(e.key)
    const ver = cur?.version ?? 0
    if (e.ifVersion !== undefined && e.ifVersion !== ver) {
      return { value: { isSet: false, version: ver } }
    }
    storeMap.set(e.key, { value: e.value, version: ver + 1 })
    return { value: { isSet: true, version: ver + 1 } }
  })
  const clock = mock.clock(on)
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(WT, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback), font: { face: 'JetBrains Mono', size: 10 } }] },
  }))
  files.set(herdrSettings, JSON.stringify({ font: 'BitstromWera Nerd Font', font_size: 13 }, null, 2))
  await $.session.start(START)

  // 1) Stalled Session 1 retro-state.json write heals after Session 2 takes over and completes cleanly.
  let releaseStall!: () => void
  log.slow = { path: retroStateFile, done: new Promise<void>(resolve => { releaseStall = resolve }) }
  const staleRun = $.command.run({ ...RUN, args: 'qbasic --font' })
  await clock.settle()

  const s1Cur = storeMap.get('retroLock')!
  const s1Lock = s1Cur.value as { owner: string; at: number; inflights?: Record<string, { id: string; path: string; text: string }> }
  const s1Inf = Object.values(s1Lock.inflights ?? {})[0]
  expect(s1Inf?.path).toBe(retroStateFile)
  expect(s1Inf?.text).toContain('BigBlueTermPlus')

  // Simulate Session 2 expiring Session 1 (leaving Session 1's inflight recorded in evictedByPath) PLUS an already-expired Session 0 writer,
  // committing PowerShell state, and releasing the lock with both outstanding writers A & B registered.
  const session2Retro = JSON.stringify({
    herdr: { [herdrSettings]: { font: { hadKey: true, original: 'BitstromWera Nerd Font', applied: 'Consolas' } } },
  }, null, 2) + '\n'
  const zeroText = JSON.stringify({ herdr: { [herdrSettings]: { font: { hadKey: true, original: 'X', applied: 'Y' } } } }, null, 2) + '\n'
  files.set(retroStateFile, session2Retro)
  storeMap.set('retroLock', {
    value: {
      owner: null,
      at: 0,
      evictedByPath: {
        [retroStateFile]: {
          writers: { 'expired-0': zeroText, [s1Inf!.id]: s1Inf!.text },
          latestText: session2Retro,
          hadLatest: true,
          absentText: '{}\n',
        },
      },
    },
    version: s1Cur.version + 1,
  })

  // Unblock Session 1 (one of the two expired writers): it reconciles disk back to Session 2 while preserving expired-0's tracking entry.
  log.slow = undefined
  releaseStall()
  const staleRes = await staleRun
  expect(staleRes.text).toContain('retro settings skipped')
  expect(files.get(retroStateFile)).toBe(session2Retro)
  const midLock = storeMap.get('retroLock')?.value as { owner: string | null; evictedByPath?: Record<string, { writers: Record<string, string> }> }
  expect(midLock.owner).toBeNull()
  expect(Object.keys(midLock.evictedByPath![retroStateFile]!.writers)).toEqual(['expired-0'])

  // 2) An in-progress WT settings write that stalls past lease expiry heals WT back to the newer session's JSON, omits WT success note, and clears retroLock to null.
  storeMap.set('retroLock', { value: null, version: (storeMap.get('retroLock')?.version ?? 0) + 1 })
  let releaseWtStall!: () => void
  log.slow = { path: WT, done: new Promise<void>(resolve => { releaseWtStall = resolve }) }
  const wtStaleRun = $.command.run({ ...RUN, args: 'command-prompt --font' })
  await clock.settle()

  const wtCur = storeMap.get('retroLock')!
  const wtLock = wtCur.value as { owner: string; at: number; inflights?: Record<string, { id: string; path: string; text: string }> }
  const wtInf = Object.values(wtLock.inflights ?? {})[0]
  expect(wtInf?.path).toBe(WT)
  const newerWt = JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: 'Newer Session', font: { face: 'Consolas', size: 11 } }] },
  })
  files.set(WT, newerWt)
  storeMap.set('retroLock', {
    value: {
      owner: null,
      at: 0,
      evictedByPath: {
        [WT]: {
          writers: { [wtInf!.id]: wtInf!.text },
          latestText: newerWt,
          hadLatest: true,
        },
      },
    },
    version: wtCur.version + 1,
  })
  log.slow = undefined
  releaseWtStall()
  const wtStaleRes = await wtStaleRun
  expect(wtStaleRes.text).toContain('Windows Terminal skipped')
  expect(wtStaleRes.text).not.toContain('Windows Terminal scheme')
  expect(files.get(WT)).toBe(newerWt)
  expect(storeMap.get('retroLock')?.value).toBeNull()

  // 3) Stalling while overwriting an already-active Herdr theme file preserves the prior theme baseline across lease expiry.
  const herdrThemePath = `${herdrDir}/themes/themmey.json`
  const priorTheme = JSON.stringify({ name: 'Prior Theme' })
  files.set(herdrThemePath, priorTheme)
  let releaseHerdrThemeStall!: () => void
  log.slow = { path: herdrThemePath, done: new Promise<void>(resolve => { releaseHerdrThemeStall = resolve }) }
  const herdrStaleRun = $.command.run({ ...RUN, args: 'command-prompt --font' })
  await clock.settle()

  const hCur = storeMap.get('retroLock')!
  const hLock = hCur.value as { inflights?: Record<string, { id: string; path: string; text: string; baselineText?: string; hadBaseline?: boolean }> }
  const hInf = Object.values(hLock.inflights ?? {})[0]
  expect(hInf?.path).toBe(herdrThemePath)
  expect(hInf?.hadBaseline).toBe(true)
  expect(hInf?.baselineText).toBe(priorTheme)
  storeMap.set('retroLock', {
    value: {
      owner: null,
      at: 0,
      evictedByPath: {
        [herdrThemePath]: {
          writers: { [hInf!.id]: hInf!.text },
          latestText: priorTheme,
          hadLatest: true,
          absentText: '{}\n',
        },
      },
    },
    version: hCur.version + 1,
  })
  log.slow = undefined
  releaseHerdrThemeStall()
  const herdrStaleRes = await herdrStaleRun
  expect(herdrStaleRes.text).toContain('Herdr skipped')
  expect(files.get(herdrThemePath)).toBe(priorTheme)
  expect(storeMap.get('retroLock')?.value).toBeNull()

  // 4) Stalling on the second save(postState) inside withRetroState preserves the committed first save(preState) baseline.
  await $.command.run({ ...RUN, args: 'command-prompt --font' })
  const beforeRestoreRetro = files.get(retroStateFile)!
  expect(beforeRestoreRetro).toContain('Lucida Console')
  let retroWrites = 0
  let releaseSecondSave!: () => void
  log.writeFail = path => {
    if (norm(path) === norm(retroStateFile)) {
      retroWrites++
      if (retroWrites === 2) {
        log.slow = { path: retroStateFile, done: new Promise<void>(resolve => { releaseSecondSave = resolve }) }
      }
    }
  }
  const secondStaleRun = $.command.run({ ...RUN, args: 'dracula --no-font' })
  await clock.settle()
  log.writeFail = undefined

  const s4Cur = storeMap.get('retroLock')!
  const s4Lock = s4Cur.value as { inflights?: Record<string, { id: string; path: string; text: string; baselineText?: string; hadBaseline?: boolean }> }
  const s4Inf = Object.values(s4Lock.inflights ?? {})[0]
  expect(s4Inf?.path).toBe(retroStateFile)
  expect(s4Inf?.hadBaseline).toBe(true)
  const committedPreState = files.get(retroStateFile)!
  expect(s4Inf?.baselineText).toBe(committedPreState)
  expect(s4Inf?.baselineText).not.toBe(beforeRestoreRetro)
  storeMap.set('retroLock', {
    value: {
      owner: null,
      at: 0,
      evictedByPath: {
        [retroStateFile]: {
          writers: { [s4Inf!.id]: s4Inf!.text },
          latestText: s4Inf!.baselineText,
          hadLatest: s4Inf!.hadBaseline,
          absentText: '{}\n',
        },
      },
    },
    version: s4Cur.version + 1,
  })
  log.slow = undefined
  releaseSecondSave()
  await secondStaleRun
  expect(files.get(retroStateFile)).toBe(committedPreState)
  expect(storeMap.get('retroLock')?.value).toBeNull()
})

test('OS tab renders Windows, Mac, and Linux sections, platform prompts, and guards tight terminals', async ($, on) => {
  const { files } = world(on)
  const clock = mock.clock(on)
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  await $.session.start(START)
  await $.command.run({ ...RUN, args: '' })
  const ui = await mount($, 50)

  // Switch to OS tab and verify Windows, Mac, and Linux section headers are drawn.
  await ui.press({ key: 'tab-os' })
  await clock.advance(TRY_ON_MS)
  await drained()
  expect(await ui.find({ type: 'Button', key: 'tab-os' })).toMatchObject({ props: { label: 'OS 33' } })
  expect(await ui.find({ type: 'Text', text: '── Windows (15)' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '── Mac (10)' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '── Linux (8)' })).toBeDefined()

  // Tight terminal (visibleRows === 1 -> bodyRows 5 with searching=false & preview=false): keeps highlighted card without headers.
  await ui.redraw(paneProps(5))
  expect(await ui.find({ type: 'Button', key: 'card-campbell' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '── Windows (15)' })).toBeUndefined()
  await ui.unmount()

  // Search within OS tab on desktop surface filters sections cleanly, and previews Mac & Linux prompts/badges.
  const desktop = await $.ui.mount({ ...pane, component: 'Pane', surface: 'desktop', props: paneProps(40) })
  await desktop.press({ key: 'search' })
  await desktop.input({ key: 'query', text: 'aqua', kind: 'change' })
  await clock.advance(TRY_ON_MS)
  await drained()
  expect(await desktop.find({ type: 'Text', text: '── Mac (1)' })).toBeDefined()
  expect(await desktop.find({ type: 'Text', text: '── Windows (15)' })).toBeUndefined()
  expect(await desktop.find({ type: 'Text', text: 'Mac OS X Aqua · mac · light' })).toBeDefined()
  expect(await desktop.find({ type: 'Text', text: '~ % claude' })).toBeDefined()

  await desktop.input({ key: 'query', text: 'ubuntu', kind: 'change' })
  await clock.advance(TRY_ON_MS)
  await drained()
  expect(await desktop.find({ type: 'Text', text: '── Linux (1)' })).toBeDefined()
  expect(await desktop.find({ type: 'Text', text: 'Ubuntu Human · linux · dark' })).toBeDefined()
  expect(await desktop.find({ type: 'Text', text: '~/projects $ claude' })).toBeDefined()

  await desktop.unmount()
})

test('Mac & Linux OS themes sync cursor/font/metrics across Ghostty, Kitty, Alacritty, iTerm2, VS Code, Herdr, and Warp, and restore cleanly', async ($, on) => {
  const home = '/Users/retro'
  const support = `${home}/Library/Application Support`
  const xdgConfig = `${home}/.config`
  const ghosttyXdg = `${xdgConfig}/ghostty`
  const ghosttyApp = `${support}/com.mitchellh.ghostty`
  const kittyDir = `${xdgConfig}/kitty`
  const alacrittyDir = `${xdgConfig}/alacritty`
  const itermProfile = `${support}/iTerm2/DynamicProfiles/themmey.json`
  const vsSettings = `${support}/Code/User/settings.json`
  const herdrSettings = `${xdgConfig}/herdr-app/settings.json`
  const warpSettings = `${home}/.warp/settings.toml`
  const retroStateFile = `${home}/.claude/themmey/retro-state.json`
  const installedFonts = new Set([
    '/System/Library/Fonts/Menlo.ttc',
    '/System/Library/Fonts/Monaco.ttf',
  ])
  const { files, sealed } = world(
    on,
    { HOME: home, XDG_CONFIG_HOME: xdgConfig },
    p => installedFonts.has(p.replace(/\\/g, '/')),
    undefined,
    false,
  )
  const ran = recordProcesses(on)
  files.set(`${home}/.claude/settings.json`, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(`${ghosttyXdg}/config`, '# user ghostty\nfont-family = "JetBrains Mono"\n')
  files.set(`${ghosttyApp}/config`, 'theme = old\n')
  files.set(`${kittyDir}/kitty.conf`, 'font_family JetBrains Mono\ncursor_shape beam\n')
  files.set(`${alacrittyDir}/alacritty.toml`, 'live_config_reload = true\n')
  files.set(`${support}/iTerm2/other`, '')
  files.set(vsSettings, '{\n  "editor.fontSize": 14\n}\n')
  files.set(herdrSettings, JSON.stringify({ font: 'Geist Mono', font_weight: 300, font_weight_bold: 700, terminal_line_height: 1.3 }, null, 2))
  files.set(warpSettings, '[appearance.text]\nfont_name = "Fira Code"\n')

  await $.session.start(posixStart(home))

  // 1) Apply Mac OS X Pro without --font: cursor-only on VS Code & Ghostty, Kitty/Alacritty/iTerm2 get cursor without font, Herdr/Warp untouched.
  await $.command.run({ ...RUN, args: 'mac-os-x-pro --no-font' })
  expect(JSON.parse(files.get(vsSettings)!)).toMatchObject({
    'editor.fontSize': 14,
    'terminal.integrated.cursorStyle': 'block',
    'terminal.integrated.cursorBlinking': false,
  })
  expect(JSON.parse(files.get(vsSettings)!)['terminal.integrated.fontFamily']).toBeUndefined()
  expect(files.get(`${ghosttyXdg}/config`)).toContain('font-family = "JetBrains Mono"')
  expect(files.get(`${ghosttyXdg}/config`)).toContain('cursor-style = block')
  expect(files.get(`${ghosttyXdg}/config`)).toContain('cursor-style-blink = false')
  expect(files.get(`${kittyDir}/themmey.conf`)).toContain('cursor_shape block')
  expect(files.get(`${kittyDir}/themmey.conf`)).toContain('cursor_blink_interval 0')
  expect(files.get(`${kittyDir}/themmey.conf`)).not.toContain('font_family')
  expect(files.get(`${kittyDir}/kitty.conf`)).toMatch(/cursor_shape beam\ninclude themmey\.conf\n$/)
  expect(files.get(`${alacrittyDir}/themmey.toml`)).toContain('shape = "Block"')
  expect(files.get(`${alacrittyDir}/themmey.toml`)).toContain('blinking = "Off"')
  expect(files.get(`${alacrittyDir}/themmey.toml`)).not.toContain('[font.normal]')
  expect(JSON.parse(files.get(itermProfile)!).Profiles[0]).toMatchObject({ 'Cursor Type': 2, 'Blinking Cursor': false })
  expect(JSON.parse(files.get(itermProfile)!).Profiles[0]['Normal Font']).toBeUndefined()
  expect(JSON.parse(files.get(herdrSettings)!).font).toBe('Geist Mono')
  expect(files.get(warpSettings)).toContain('font_name = "Fira Code"')
  // Ghostty reloads once per apply even with two Ghostty config directories.
  expect(ran.filter(a => a[0] === 'pkill' && a[3] === 'ghostty')).toHaveLength(1)

  // Cursor-only slots in retro-state do NOT trigger restoreFailed / appliedFont when switching away with sealed retro-state.
  sealed.add(norm(retroStateFile))
  const degradedApple = await $.command.run({ ...RUN, args: 'apple-ii --font' })
  expect(degradedApple.text).toContain('retro state skipped')
  // Degraded retro-state skips Ghostty & VS Code retro font writes without clobbering user's JetBrains Mono.
  expect(files.get(`${ghosttyXdg}/config`)).toContain('font-family = "JetBrains Mono"')
  expect(JSON.parse(files.get(vsSettings)!)['terminal.integrated.fontFamily']).toBeUndefined()
  sealed.delete(norm(retroStateFile))

  // 2) Toggle retro font on via bare `/themmey --font` on Apple II, then Mac OS X Pro: Menlo + bold 600 + 1.05 line height across all apps.
  await $.command.run({ ...RUN, args: 'mac-os-x-pro --no-font' })
  const toggleOn = await $.command.run({ ...RUN, args: '--font' })
  expect(toggleOn.text).toContain('Retro font: on (Mac OS X Pro')
  expect(JSON.parse(files.get(vsSettings)!)).toMatchObject({
    'terminal.integrated.fontFamily': 'Menlo',
    'terminal.integrated.fontWeight': 'normal',
    'terminal.integrated.fontWeightBold': 'bold',
    'terminal.integrated.lineHeight': 1.05,
    'terminal.integrated.cursorStyle': 'block',
    'terminal.integrated.cursorBlinking': false,
  })
  expect(files.get(`${ghosttyXdg}/config`)).toContain('font-family = "Menlo"')
  expect(files.get(`${ghosttyXdg}/config`)).toContain('adjust-cell-height = 5%')
  expect(files.get(`${kittyDir}/themmey.conf`)).toContain('font_family Menlo')
  expect(files.get(`${kittyDir}/themmey.conf`)).toContain('bold_font auto')
  expect(files.get(`${kittyDir}/themmey.conf`)).toContain('modify_font cell_height 105%')
  expect(files.get(`${alacrittyDir}/themmey.toml`)).toContain('family = "Menlo"')
  expect(files.get(`${alacrittyDir}/themmey.toml`)).not.toContain('[font.bold]')
  expect(JSON.parse(files.get(itermProfile)!).Profiles[0]).toMatchObject({
    'Normal Font': 'Menlo 12',
    'Use Bold Font': true,
    'Vertical Spacing': 1.05,
  })
  expect(JSON.parse(files.get(herdrSettings)!)).toMatchObject({
    font: 'Menlo',
    font_weight: 400,
    font_weight_bold: 700,
    terminal_line_height: 1.05,
  })
  expect(files.get(warpSettings)).toContain('font_name = "Menlo"')

  // 3) Switch to Classic Mac OS (400-weight, blinking block, Monaco): Alacritty suppresses synthetic bold.
  await $.command.run({ ...RUN, args: 'classic-mac-os --font' })
  expect(files.get(`${alacrittyDir}/themmey.toml`)).toContain('[font.bold]\nfamily = "Monaco"\nstyle = "Regular"')
  expect(files.get(`${kittyDir}/themmey.conf`)).toContain('bold_font Monaco')
  expect(files.get(`${kittyDir}/themmey.conf`)).toContain('cursor_blink_interval 0.5')

  // 4) Switch back to a non-OS theme: restores Ghostty, VS Code, Herdr, Warp, Kitty, Alacritty, iTerm2 cleanly.
  await $.command.run({ ...RUN, args: `${fallback.slug} --no-font` })
  expect(files.get(`${ghosttyXdg}/config`)).toBe('# user ghostty\nfont-family = "JetBrains Mono"\ntheme = themmey\n')
  expect(files.get(`${ghosttyApp}/config`)).toBe('theme = themmey\n')
  expect(JSON.parse(files.get(vsSettings)!)).toEqual({
    'editor.fontSize': 14,
    'workbench.colorTheme': 'Default Dark Modern',
    'workbench.colorCustomizations': expect.any(Object),
    'editor.tokenColorCustomizations': expect.any(Object),
  })
  expect(files.get(`${kittyDir}/themmey.conf`)).not.toContain('cursor_shape')
  expect(files.get(`${kittyDir}/themmey.conf`)).not.toContain('font_family')
  expect(files.get(`${alacrittyDir}/themmey.toml`)).not.toContain('[cursor.style]')
  expect(JSON.parse(files.get(itermProfile)!).Profiles[0]['Cursor Type']).toBeUndefined()
  expect(JSON.parse(files.get(herdrSettings)!)).toMatchObject({
    font: 'Geist Mono',
    font_weight: 300,
    font_weight_bold: 700,
    terminal_line_height: 1.3,
  })
  expect(files.get(warpSettings)).toContain('font_name = "Fira Code"')
  expect(JSON.parse(files.get(retroStateFile)!)).toEqual({})
})

test('legacy flat VS Code RetroSlot upgrades cleanly via normalizeVscodeRetroState and picker t + Esc restores prior apps', async ($, on) => {
  const vsSettings = `${HOME}/.config/Code/User/settings.json`
  const retroStateFile = `${HOME}/.claude/themmey/retro-state.json`
  const { files } = world(on)
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(vsSettings, JSON.stringify({ 'editor.fontSize': 14, 'terminal.integrated.fontFamily': 'Lucida Console' }, null, 2))
  // Legacy flat RetroSlot<string> stored by an earlier version before VscodeRetroState object migration.
  files.set(retroStateFile, JSON.stringify({
    vscode: {
      [vsSettings]: { hadKey: true, original: 'JetBrains Mono', applied: 'Lucida Console' },
    },
  }, null, 2))
  await $.session.start(START)

  // Switching to a new OS theme (Windows 95) with --no-font upgrades legacy slot cleanly and restores JetBrains Mono while applying cursorStyle.
  await $.command.run({ ...RUN, args: 'windows-95 --no-font' })
  const afterUpgrade = JSON.parse(files.get(vsSettings)!)
  expect(afterUpgrade['terminal.integrated.fontFamily']).toBe('JetBrains Mono')
  expect(afterUpgrade['terminal.integrated.cursorStyle']).toBe('underline')
  expect(afterUpgrade['terminal.integrated.cursorBlinking']).toBe(true)
  const storedRetro = JSON.parse(files.get(retroStateFile)!)
  expect(storedRetro.vscode[vsSettings].applied).toBeUndefined()
  expect(storedRetro.vscode[vsSettings].hadKey).toBeUndefined()
  expect(storedRetro.vscode[vsSettings].cursorStyle.applied).toBe('underline')

  // Switching to non-OS theme cleans up cursor slots and empties retro-state.json.
  await $.command.run({ ...RUN, args: fallback.slug })
  expect(JSON.parse(files.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBeUndefined()
  expect(JSON.parse(files.get(retroStateFile)!)).toEqual({})

  // Direct /themmey <name> invocation works for new Windows, Mac, and Linux themes.
  for (const [slug, label] of [
    ['windows-xp', 'Windows XP'],
    ['windows-7', 'Windows 7'],
    ['system-7', 'System 7'],
    ['xterm', 'XTerm'],
    ['gnome-tango', 'GNOME Tango'],
  ] as const) {
    const res = await $.command.run({ ...RUN, args: `${slug} --no-font` })
    expect(res.text).toContain(`Theme: ${label}`)
  }

  // Picker t toggle on Linux OS theme + Esc undo restores prior theme, retro font toggle, and WT/VS Code settings.
  const keys = keyWorld()
  keys.store.set('windowsFont', { value: false, version: 1 })
  keys.state.set('current', fallback.slug)
  keys.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  keys.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  keys.written.set(WT, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback), cursorShape: 'bar', font: { face: 'JetBrains Mono', size: 10 } }] },
  }))
  keys.written.set(`${HOME}/.config/Code/User`, '')
  keys.written.set(vsSettings, JSON.stringify({ 'editor.fontSize': 14 }, null, 2))
  await keys.open()
  await keys.key('tab')
  await keys.key('tab')
  expect(keys.state.get('tab')).toBe('os')
  keys.state.set('highlight', 'linux-tty')
  // Cursor-only OS apply (fonts off) + failed cursor-only restore leaves appliedFont === false.
  await keys.key('down')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(keys.state.get('appliedFont')).toBe(false)
  expect(JSON.parse(keys.written.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBe('block')
  keys.sealed.add(norm(vsSettings))
  await keys.key('tab')
  await keys.key('tab')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(keys.state.get('appliedFont')).toBe(false)
  keys.sealed.delete(norm(vsSettings))
  // Reopening on fallback and pressing Esc retries the pending cursor restore now that settings.json is writable.
  await keys.open()
  await keys.key('escape')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(JSON.parse(keys.written.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBeUndefined()
  await keys.open()
  await keys.key('tab')
  await keys.key('tab')
  keys.state.set('highlight', 'linux-tty')
  await keys.key('t')
  expect(keys.store.get('windowsFont')?.value).toBe(true)
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(keys.state.get('appliedFont')).toBe(true)
  expect(JSON.parse(keys.written.get(WT)!).profiles.list[0].font.face).toBe('Lucida Console')
  expect(JSON.parse(keys.written.get(WT)!).profiles.list[0].cursorShape).toBe('vintage')
  expect(JSON.parse(keys.written.get(WT)!).theme).toBe('dark')
  expect(JSON.parse(keys.written.get(vsSettings)!)['terminal.integrated.fontFamily']).toBe('Lucida Console')
  await keys.key('escape')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(keys.store.get('windowsFont')?.value).toBe(false)
  expect(keys.state.get('appliedFont')).toBe(false)
  expect(JSON.parse(keys.written.get(WT)!).profiles.list[0].font.face).toBe('JetBrains Mono')
  expect(JSON.parse(keys.written.get(WT)!).profiles.list[0].cursorShape).toBe('bar')
  expect(JSON.parse(keys.written.get(vsSettings)!)['terminal.integrated.fontFamily']).toBeUndefined()
  expect(JSON.parse(keys.written.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBeUndefined()

  // Cursor-only Ghostty failed restore with fonts off also keeps appliedFont === false.
  const posixHome = '/home/ghost-cursor'
  const ghostConfig = `${posixHome}/.config/ghostty/config`
  const posixKeys = keyWorld(undefined, undefined, { HOME: posixHome })
  posixKeys.store.set('windowsFont', { value: false, version: 1 })
  posixKeys.state.set('current', fallback.slug)
  posixKeys.written.set(`${posixHome}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  posixKeys.written.set(`${posixHome}/.claude/themes/themmey.json`, JSON.stringify(toLiveTheme(fallback)))
  posixKeys.written.set(ghostConfig, 'theme = old\n')
  await posixKeys.open()
  await posixKeys.key('tab')
  await posixKeys.key('tab')
  posixKeys.state.set('highlight', 'mac-os-x-pro')
  await posixKeys.key('down')
  await posixKeys.timers[posixKeys.timers.length - 1]!()
  await idle()
  expect(posixKeys.state.get('appliedFont')).toBe(false)
  expect(posixKeys.written.get(ghostConfig)).toContain('cursor-style = ')
  posixKeys.sealed.add(norm(ghostConfig))
  posixKeys.sealed.add(norm(`C:${ghostConfig}`))
  await posixKeys.key('tab')
  await posixKeys.key('tab')
  await posixKeys.timers[posixKeys.timers.length - 1]!()
  await idle()
  expect(posixKeys.state.get('appliedFont')).toBe(false)
  posixKeys.sealed.delete(norm(ghostConfig))
  posixKeys.sealed.delete(norm(`C:${ghostConfig}`))
  // Reopening on fallback and pressing Esc retries the pending Ghostty cursor restore.
  await posixKeys.open()
  await posixKeys.key('escape')
  await posixKeys.timers[posixKeys.timers.length - 1]!()
  await idle()
  expect(posixKeys.written.get(ghostConfig)).toBe('theme = themmey\n')
  expect(JSON.parse(posixKeys.written.get(`${posixHome}/.claude/themmey/retro-state.json`)!)).toEqual({})
})

test('Esc retries pending cursor restore after VS Code read failure and retroLock failure while keeping appliedFont false', async () => {
  const vsSettings = `${HOME}/.config/Code/User/settings.json`
  const retroStateFile = `${HOME}/.claude/themmey/retro-state.json`
  const keys = keyWorld()
  keys.store.set('windowsFont', { value: false, version: 1 })
  keys.state.set('current', fallback.slug)
  keys.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  keys.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  keys.written.set(`${HOME}/.config/Code/User`, '')
  keys.written.set(vsSettings, JSON.stringify({ 'editor.fontSize': 14, 'terminal.integrated.cursorStyle': 'line' }, null, 2))

  // 1) Read failure during cursor-only restore leaves cursor restore pending without flipping appliedFont.
  await keys.open()
  await keys.key('tab')
  await keys.key('tab')
  keys.state.set('highlight', 'linux-tty')
  await keys.key('down')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(keys.state.get('appliedFont')).toBe(false)
  expect(JSON.parse(keys.written.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBe('block')

  keys.readSealed.add(norm(vsSettings))
  await keys.key('tab')
  await keys.key('tab')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(keys.state.get('appliedFont')).toBe(false)
  expect(JSON.parse(keys.written.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBe('block')

  keys.readSealed.delete(norm(vsSettings))
  await keys.open()
  await keys.key('escape')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(keys.state.get('appliedFont')).toBe(false)
  expect(JSON.parse(keys.written.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBe('line')
  expect(JSON.parse(keys.written.get(retroStateFile)!)).toEqual({})

  // 2) retroLock acquisition failure during cursor-only restore also marks cursor restore pending for Esc retry.
  await keys.open()
  await keys.key('tab')
  await keys.key('tab')
  keys.state.set('highlight', 'linux-tty')
  await keys.key('down')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(keys.state.get('appliedFont')).toBe(false)
  expect(JSON.parse(keys.written.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBe('block')

  keys.storeFail.retroLockGet = true
  await keys.key('tab')
  await keys.key('tab')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(keys.state.get('appliedFont')).toBe(false)
  expect(JSON.parse(keys.written.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBe('block')

  keys.storeFail.retroLockGet = false
  await keys.open()
  await keys.key('escape')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(keys.state.get('appliedFont')).toBe(false)
  expect(JSON.parse(keys.written.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBe('line')
  expect(JSON.parse(keys.written.get(retroStateFile)!)).toEqual({})

  // 3) retro-state.json read failure during cursor-only restore also triggers Esc retry once readable.
  await keys.open()
  await keys.key('tab')
  await keys.key('tab')
  keys.state.set('highlight', 'linux-tty')
  await keys.key('down')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(keys.state.get('appliedFont')).toBe(false)
  expect(JSON.parse(keys.written.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBe('block')

  keys.readSealed.add(norm(retroStateFile))
  const beforeFailedJournalRead = keys.written.get(vsSettings)!
  await keys.key('tab')
  await keys.key('tab')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(keys.state.get('appliedFont')).toBe(false)
  expect(keys.written.get(vsSettings)).toBe(beforeFailedJournalRead)
  expect(JSON.parse(keys.written.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBe('block')

  keys.readSealed.delete(norm(retroStateFile))
  await keys.open()
  await keys.key('escape')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(keys.state.get('appliedFont')).toBe(false)
  expect(JSON.parse(keys.written.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBe('line')
  expect(JSON.parse(keys.written.get(retroStateFile)!)).toEqual({})

  // 4) Pre-existing restoring cursor slot on disk (surviving a session restart where in-memory pendingCursorRestore is undefined) recovers on Esc.
  const coldKeys = keyWorld()
  coldKeys.state.set('current', fallback.slug)
  coldKeys.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  coldKeys.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  coldKeys.written.set(`${HOME}/.config/Code/User`, '')
  coldKeys.written.set(vsSettings, JSON.stringify({ 'editor.fontSize': 14, 'terminal.integrated.cursorStyle': 'block' }, null, 2))
  coldKeys.written.set(retroStateFile, JSON.stringify({
    vscode: {
      [vsSettings]: {
        cursorStyle: { hadKey: true, original: 'line', applied: 'block', restoring: true },
      },
    },
  }))
  await coldKeys.open()
  await coldKeys.key('escape')
  await coldKeys.timers[coldKeys.timers.length - 1]!()
  await idle()
  expect(coldKeys.state.get('appliedFont')).toBe(false)
  expect(JSON.parse(coldKeys.written.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBe('line')
  expect(JSON.parse(coldKeys.written.get(retroStateFile)!)).toEqual({})

  // 5) Two hosts sharing one home: untouched Host 1 on fallback does NOT revert Host 2's newer active OS theme or clear its journal on Esc.
  const osActiveTheme = list.find(t => t.slug === 'ubuntu-human')!
  const activeRetroJson = JSON.stringify({
    vscode: {
      [vsSettings]: {
        cursorStyle: { hadKey: true, original: 'line', applied: 'block' },
      },
    },
  })
  const restoringRetroJson = JSON.stringify({
    vscode: {
      [vsSettings]: {
        cursorStyle: { hadKey: true, original: 'line', applied: 'block', restoring: true },
      },
    },
  })
  const host1Keys = keyWorld()
  host1Keys.state.set('current', fallback.slug)
  host1Keys.state.set('outside', fallback.slug)
  host1Keys.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  host1Keys.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  host1Keys.written.set(`${HOME}/.config/Code/User`, '')
  host1Keys.written.set(vsSettings, JSON.stringify({ 'editor.fontSize': 14, 'terminal.integrated.cursorStyle': 'line' }, null, 2))
  await host1Keys.open()
  // Simulate Host 2 applying ubuntu-human to shared HOME while Host 1's picker stays open untouched.
  host1Keys.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(osActiveTheme)))
  host1Keys.written.set(vsSettings, JSON.stringify({ 'editor.fontSize': 14, 'terminal.integrated.cursorStyle': 'block' }, null, 2))
  host1Keys.written.set(retroStateFile, activeRetroJson)
  await host1Keys.key('escape')
  await host1Keys.timers[host1Keys.timers.length - 1]?.()
  await idle()
  expect(slugOfLiveTheme(host1Keys.written.get(LIVE_FILE))).toBe('ubuntu-human')
  expect(JSON.parse(host1Keys.written.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBe('block')
  expect(host1Keys.written.get(retroStateFile)).toBe(activeRetroJson)

  // 6) OS Claude theme + non-OS terminal restore target (openedOutside) checks terminal target for Esc restoring-cursor recovery.
  const splitKeys = keyWorld()
  splitKeys.state.set('current', 'command-prompt')
  splitKeys.state.set('outside', fallback.slug)
  splitKeys.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  splitKeys.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(list.find(t => t.slug === 'command-prompt')!)))
  splitKeys.written.set(`${HOME}/.config/Code/User`, '')
  splitKeys.written.set(vsSettings, JSON.stringify({ 'editor.fontSize': 14, 'terminal.integrated.cursorStyle': 'block' }, null, 2))
  splitKeys.written.set(retroStateFile, restoringRetroJson)
  await splitKeys.open()
  await splitKeys.key('escape')
  await splitKeys.timers[splitKeys.timers.length - 1]!()
  await idle()
  expect(splitKeys.state.get('appliedFont')).toBe(false)
  expect(JSON.parse(splitKeys.written.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBe('line')
  expect(JSON.parse(splitKeys.written.get(retroStateFile)!)).toEqual({})

  // 7) Stale local pendingCursorRestore from Host 1 is invalidated if Host 2 supersedes with a newer active OS apply on shared store/HOME.
  const sharedStore = new Map<string, { value: unknown; version: number }>()
  const staleHost1 = keyWorld(sharedStore)
  staleHost1.store.set('windowsFont', { value: false, version: 1 })
  staleHost1.state.set('current', fallback.slug)
  staleHost1.state.set('outside', fallback.slug)
  staleHost1.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  staleHost1.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  staleHost1.written.set(`${HOME}/.config/Code/User`, '')
  staleHost1.written.set(vsSettings, JSON.stringify({ 'editor.fontSize': 14, 'terminal.integrated.cursorStyle': 'line' }, null, 2))
  await staleHost1.open()
  await staleHost1.key('tab')
  await staleHost1.key('tab')
  staleHost1.state.set('highlight', 'linux-tty')
  await staleHost1.key('down')
  await staleHost1.timers[staleHost1.timers.length - 1]!()
  await idle()
  staleHost1.sealed.add(norm(vsSettings))
  await staleHost1.key('tab')
  await staleHost1.key('tab')
  await staleHost1.timers[staleHost1.timers.length - 1]!()
  await idle()
  staleHost1.sealed.delete(norm(vsSettings))
  // Now Host 2 supersedes on shared store + shared HOME with command-prompt (active non-restoring cursor slot).
  await staleHost1.open()
  const stalePrevVer = (sharedStore.get('retroLock')?.version ?? 0) + 1
  sharedStore.set('retroLock', { value: null, version: stalePrevVer })
  staleHost1.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(list.find(t => t.slug === 'command-prompt')!)))
  staleHost1.written.set(vsSettings, JSON.stringify({ 'editor.fontSize': 14, 'terminal.integrated.cursorStyle': 'block' }, null, 2))
  staleHost1.written.set(retroStateFile, activeRetroJson)
  await staleHost1.key('escape')
  await staleHost1.timers[staleHost1.timers.length - 1]!()
  await idle()
  expect(slugOfLiveTheme(staleHost1.written.get(LIVE_FILE))).toBe('command-prompt')
  expect(JSON.parse(staleHost1.written.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBe('block')
  expect(staleHost1.written.get(retroStateFile)).toBe(activeRetroJson)

  // 8) Same-slug active journal on shared HOME (Host 1 on command-prompt/fallback, Host 2 active on command-prompt without restoring:true) is untouched on Esc.
  const sameSlugKeys = keyWorld()
  sameSlugKeys.state.set('current', 'command-prompt')
  sameSlugKeys.state.set('outside', fallback.slug)
  sameSlugKeys.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  sameSlugKeys.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(list.find(t => t.slug === 'command-prompt')!)))
  sameSlugKeys.written.set(`${HOME}/.config/Code/User`, '')
  sameSlugKeys.written.set(vsSettings, JSON.stringify({ 'editor.fontSize': 14, 'terminal.integrated.cursorStyle': 'block' }, null, 2))
  sameSlugKeys.written.set(retroStateFile, activeRetroJson)
  await sameSlugKeys.open()
  await sameSlugKeys.key('escape')
  await sameSlugKeys.timers[sameSlugKeys.timers.length - 1]!()
  await idle()
  expect(slugOfLiveTheme(sameSlugKeys.written.get(LIVE_FILE))).toBe('command-prompt')
  expect(JSON.parse(sameSlugKeys.written.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBe('block')
  expect(sameSlugKeys.written.get(retroStateFile)).toBe(activeRetroJson)

  // 9) Unreadable retro-state.json on an untouched picker does NOT trigger apply() on Esc.
  const unreadableKeys = keyWorld()
  unreadableKeys.state.set('current', fallback.slug)
  unreadableKeys.state.set('outside', fallback.slug)
  unreadableKeys.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  unreadableKeys.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  unreadableKeys.written.set(`${HOME}/.config/Code/User`, '')
  unreadableKeys.written.set(vsSettings, JSON.stringify({ 'editor.fontSize': 14, 'terminal.integrated.cursorStyle': 'block' }, null, 2))
  unreadableKeys.written.set(retroStateFile, activeRetroJson)
  unreadableKeys.readSealed.add(norm(retroStateFile))
  const liveBeforeEsc = unreadableKeys.written.get(LIVE_FILE)!
  const vsBeforeEsc = unreadableKeys.written.get(vsSettings)!
  await unreadableKeys.open()
  await unreadableKeys.key('escape')
  await unreadableKeys.timers[unreadableKeys.timers.length - 1]!()
  await idle()
  expect(unreadableKeys.written.get(LIVE_FILE)).toBe(liveBeforeEsc)
  expect(unreadableKeys.written.get(vsSettings)).toBe(vsBeforeEsc)

  // 10) Race between Host A Esc check and lock acquisition: Host B completes command-prompt while Host A pauses before retroLock; Host A performs zero writes.
  const raceStore = new Map<string, { value: unknown; version: number }>()
  let pauseAtEscLock = false
  let releaseRacePause = () => {}
  let pausedAtLock!: Promise<void>
  let markPausedAtLock = () => {}
  pausedAtLock = new Promise<void>(resolve => { markPausedAtLock = resolve })
  const racePauseDone = new Promise<void>(resolve => { releaseRacePause = resolve })
  const raceHostAWrites: string[] = []
  const raceHostA = keyWorld(raceStore, {
    onStoreGet: async key => {
      if (key === 'retroLock' && pauseAtEscLock) {
        pauseAtEscLock = false
        markPausedAtLock()
        await racePauseDone
      }
    },
    onWrite: path => { raceHostAWrites.push(path) },
  })
  raceHostA.state.set('current', fallback.slug)
  raceHostA.state.set('outside', fallback.slug)
  raceHostA.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  raceHostA.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  raceHostA.written.set(`${HOME}/.config/Code/User`, '')
  raceHostA.written.set(vsSettings, JSON.stringify({ 'editor.fontSize': 14, 'terminal.integrated.cursorStyle': 'block' }, null, 2))
  raceHostA.written.set(retroStateFile, restoringRetroJson)
  // Seed evicted stale entry in retroLock so we also verify readProtected does NOT repair retro-state.json before recoveryFence runs!
  raceStore.set('retroLock', {
    value: {
      owner: null,
      at: 0,
      evictedByPath: {
        [retroStateFile]: { writers: { 'old:w1': restoringRetroJson }, latestText: restoringRetroJson, hadLatest: true },
      },
    },
    version: 1,
  })
  await raceHostA.open()
  pauseAtEscLock = true
  await raceHostA.key('escape')
  const hostAEscRun = raceHostA.timers[raceHostA.timers.length - 1]!()
  await pausedAtLock
  // Host B completes command-prompt with active underline cursor on shared store + shared HOME before Host A acquires retroLock.
  const hostBActiveRetro = JSON.stringify({
    vscode: {
      [vsSettings]: {
        cursorStyle: { hadKey: true, original: 'line', applied: 'underline' },
      },
    },
  })
  raceStore.set('retroLock', {
    value: {
      owner: null,
      at: 0,
      evictedByPath: {
        [retroStateFile]: { writers: { 'old:w1': hostBActiveRetro }, latestText: restoringRetroJson, hadLatest: true },
      },
    },
    version: (raceStore.get('retroLock')?.version ?? 0) + 2,
  })
  raceHostA.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(list.find(t => t.slug === 'command-prompt')!)))
  raceHostA.written.set(vsSettings, JSON.stringify({ 'editor.fontSize': 14, 'terminal.integrated.cursorStyle': 'underline' }, null, 2))
  raceHostA.written.set(retroStateFile, hostBActiveRetro)
  releaseRacePause()
  await hostAEscRun
  await idle()
  expect(raceHostAWrites).toEqual([])
  expect(slugOfLiveTheme(raceHostA.written.get(LIVE_FILE))).toBe('command-prompt')
  expect(JSON.parse(raceHostA.written.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBe('underline')
  expect(raceHostA.written.get(retroStateFile)).toBe(hostBActiveRetro)

  // 11) Race between Host A lock release after failed restore and Host A retry snapshot capture: Host B completes right on release; Host A's snapshot keeps Host A's lockVersion and later Esc aborts with zero writes.
  const snapStore = new Map<string, { value: unknown; version: number }>()
  let injectHostBOnRelease = false
  const snapHostAWrites: string[] = []
  const hostBPostSnapRetro = JSON.stringify({
    vscode: {
      [vsSettings]: {
        cursorStyle: { hadKey: true, original: 'line', applied: 'underline' },
      },
    },
  })
  const snapHostA = keyWorld(snapStore, {
    onWrite: path => { snapHostAWrites.push(path) },
    onRetroRelease: () => {
      if (!injectHostBOnRelease) return
      injectHostBOnRelease = false
      snapStore.set('retroLock', { value: null, version: (snapStore.get('retroLock')?.version ?? 0) + 2 })
      snapHostA.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(list.find(t => t.slug === 'command-prompt')!)))
      snapHostA.written.set(vsSettings, JSON.stringify({ 'editor.fontSize': 14, 'terminal.integrated.cursorStyle': 'underline' }, null, 2))
      snapHostA.written.set(retroStateFile, hostBPostSnapRetro)
    },
  })
  snapHostA.state.set('current', fallback.slug)
  snapHostA.state.set('outside', fallback.slug)
  snapHostA.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  snapHostA.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  snapHostA.written.set(`${HOME}/.config/Code/User`, '')
  snapHostA.written.set(vsSettings, JSON.stringify({ 'editor.fontSize': 14, 'terminal.integrated.cursorStyle': 'line' }, null, 2))
  await snapHostA.open()
  await snapHostA.key('tab')
  await snapHostA.key('tab')
  snapHostA.state.set('highlight', 'linux-tty')
  await snapHostA.key('down')
  await snapHostA.timers[snapHostA.timers.length - 1]!()
  await idle()
  snapHostA.sealed.add(norm(vsSettings))
  injectHostBOnRelease = true
  await snapHostA.key('tab')
  await snapHostA.key('tab')
  await snapHostA.timers[snapHostA.timers.length - 1]!()
  await idle()
  snapHostA.sealed.delete(norm(vsSettings))
  // Now Host B owns command-prompt + underline cursor. Unsealed Host A opens on fallback and presses Esc -> aborts cleanly with zero writes!
  snapHostAWrites.length = 0
  await snapHostA.open()
  await snapHostA.key('escape')
  await snapHostA.timers[snapHostA.timers.length - 1]!()
  await idle()
  expect(snapHostAWrites).toEqual([])
  expect(slugOfLiveTheme(snapHostA.written.get(LIVE_FILE))).toBe('command-prompt')
  expect(JSON.parse(snapHostA.written.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBe('underline')
  expect(snapHostA.written.get(retroStateFile)).toBe(hostBPostSnapRetro)

  // 12) Error-path release race: journal read throws under lock and Host B runs right on error-path lock.release(); Host A's later Esc aborts with zero writes.
  const errStore = new Map<string, { value: unknown; version: number }>()
  let injectOnErrorRelease = false
  const errHostAWrites: string[] = []
  const errHostA = keyWorld(errStore, {
    onWrite: path => { errHostAWrites.push(path) },
    onRetroRelease: () => {
      if (!injectOnErrorRelease) return
      injectOnErrorRelease = false
      errStore.set('retroLock', { value: null, version: (errStore.get('retroLock')?.version ?? 0) + 2 })
      errHostA.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(list.find(t => t.slug === 'command-prompt')!)))
      errHostA.written.set(vsSettings, JSON.stringify({ 'editor.fontSize': 14, 'terminal.integrated.cursorStyle': 'underline' }, null, 2))
      errHostA.written.set(retroStateFile, hostBPostSnapRetro)
    },
  })
  errHostA.state.set('current', fallback.slug)
  errHostA.state.set('outside', fallback.slug)
  errHostA.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  errHostA.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  errHostA.written.set(`${HOME}/.config/Code/User`, '')
  errHostA.written.set(vsSettings, JSON.stringify({ 'editor.fontSize': 14, 'terminal.integrated.cursorStyle': 'line' }, null, 2))
  await errHostA.open()
  await errHostA.key('tab')
  await errHostA.key('tab')
  errHostA.state.set('highlight', 'linux-tty')
  await errHostA.key('down')
  await errHostA.timers[errHostA.timers.length - 1]!()
  await idle()
  errHostA.readSealed.add(norm(retroStateFile))
  injectOnErrorRelease = true
  await errHostA.key('tab')
  await errHostA.key('tab')
  await errHostA.timers[errHostA.timers.length - 1]!()
  await idle()
  errHostA.readSealed.delete(norm(retroStateFile))
  errHostAWrites.length = 0
  await errHostA.open()
  await errHostA.key('escape')
  await errHostA.timers[errHostA.timers.length - 1]!()
  await idle()
  expect(errHostAWrites).toEqual([])
  expect(slugOfLiveTheme(errHostA.written.get(LIVE_FILE))).toBe('command-prompt')
  expect(JSON.parse(errHostA.written.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBe('underline')
  expect(errHostA.written.get(retroStateFile)).toBe(hostBPostSnapRetro)

  // 13) Lock-acquisition failure race: after 3 failed retroLock reads, Host B completes command-prompt + underline before Host A's fallback snapshot; Host A's next Esc aborts with zero writes.
  const acqStore = new Map<string, { value: unknown; version: number }>()
  let failReadsLeft = 0
  let injectHostBAfter3Fails = false
  let trackReadsAfterFail = false
  const acqHostAReadsAfterFail: string[] = []
  const acqHostAWrites: string[] = []
  const acqHostA = keyWorld(acqStore, {
    onRead: path => {
      if (trackReadsAfterFail) acqHostAReadsAfterFail.push(path)
    },
    onWrite: path => { acqHostAWrites.push(path) },
    onStoreGet: async key => {
      if (key === 'retroLock' && failReadsLeft > 0) {
        failReadsLeft--
        if (failReadsLeft === 0 && injectHostBAfter3Fails) {
          injectHostBAfter3Fails = false
          trackReadsAfterFail = true
          // Store error threw on 3rd attempt; right after failure and before fallback snapshot, Host B acquires/releases lock and completes command-prompt.
          void Promise.resolve().then(() => {
            acqStore.set('retroLock', { value: null, version: (acqStore.get('retroLock')?.version ?? 0) + 2 })
            acqHostA.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(list.find(t => t.slug === 'command-prompt')!)))
            acqHostA.written.set(vsSettings, JSON.stringify({ 'editor.fontSize': 14, 'terminal.integrated.cursorStyle': 'underline' }, null, 2))
            acqHostA.written.set(retroStateFile, hostBPostSnapRetro)
          })
        }
        throw new Error('retroLock store unavailable')
      }
    },
  })
  acqHostA.store.set('windowsFont', { value: false, version: 1 })
  acqHostA.state.set('current', fallback.slug)
  acqHostA.state.set('outside', fallback.slug)
  acqHostA.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  acqHostA.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  acqHostA.written.set(`${HOME}/.config/Code/User`, '')
  acqHostA.written.set(vsSettings, JSON.stringify({ 'editor.fontSize': 14, 'terminal.integrated.cursorStyle': 'line' }, null, 2))
  await acqHostA.open()
  await acqHostA.key('tab')
  await acqHostA.key('tab')
  acqHostA.state.set('highlight', 'linux-tty')
  await acqHostA.key('down')
  await acqHostA.timers[acqHostA.timers.length - 1]!()
  await idle()
  failReadsLeft = 3
  injectHostBAfter3Fails = true
  await acqHostA.key('tab')
  await acqHostA.key('tab')
  await acqHostA.timers[acqHostA.timers.length - 1]!()
  await idle()
  expect(acqHostAReadsAfterFail.filter(p => norm(p) === norm(retroStateFile))).toEqual([])
  trackReadsAfterFail = false
  acqHostAWrites.length = 0
  await acqHostA.open()
  await acqHostA.key('escape')
  await acqHostA.timers[acqHostA.timers.length - 1]!()
  await idle()
  expect(acqHostAWrites).toEqual([])
  expect(slugOfLiveTheme(acqHostA.written.get(LIVE_FILE))).toBe('command-prompt')
  expect(JSON.parse(acqHostA.written.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBe('underline')
  expect(acqHostA.written.get(retroStateFile)).toBe(hostBPostSnapRetro)

  // 14) Journal-only recovery scopes strictly to slots with restoring:true (and carries that scope across transient read-failure retries), leaving active non-restoring slots in sibling IDEs intact.
  const cursorSettings = `${HOME}/.config/Cursor/User/settings.json`
  const scopedKeys = keyWorld()
  scopedKeys.state.set('current', fallback.slug)
  scopedKeys.state.set('outside', fallback.slug)
  scopedKeys.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  scopedKeys.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  scopedKeys.written.set(`${HOME}/.config/Code/User`, '')
  scopedKeys.written.set(vsSettings, JSON.stringify({ 'editor.fontSize': 14, 'terminal.integrated.cursorStyle': 'block' }, null, 2))
  scopedKeys.written.set(`${HOME}/.config/Cursor/User`, '')
  scopedKeys.written.set(cursorSettings, JSON.stringify({ 'editor.fontSize': 14, 'terminal.integrated.cursorStyle': 'underline' }, null, 2))
  scopedKeys.written.set(retroStateFile, JSON.stringify({
    vscode: {
      [vsSettings]: { cursorStyle: { hadKey: true, original: 'line', applied: 'block', restoring: true } },
      [cursorSettings]: { cursorStyle: { hadKey: true, original: 'line', applied: 'underline' } },
    },
  }))
  scopedKeys.readSealed.add(norm(vsSettings))
  await scopedKeys.open()
  await scopedKeys.key('escape')
  await scopedKeys.timers[scopedKeys.timers.length - 1]!()
  await idle()
  expect(scopedKeys.state.get('appliedFont')).toBe(false)
  expect(JSON.parse(scopedKeys.written.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBe('block')
  expect(JSON.parse(scopedKeys.written.get(cursorSettings)!)['terminal.integrated.cursorStyle']).toBe('underline')

  scopedKeys.readSealed.delete(norm(vsSettings))
  await scopedKeys.open()
  await scopedKeys.key('escape')
  await scopedKeys.timers[scopedKeys.timers.length - 1]!()
  await idle()
  expect(scopedKeys.state.get('appliedFont')).toBe(false)
  expect(JSON.parse(scopedKeys.written.get(vsSettings)!)['terminal.integrated.cursorStyle']).toBe('line')
  expect(JSON.parse(scopedKeys.written.get(cursorSettings)!)['terminal.integrated.cursorStyle']).toBe('underline')
  expect(JSON.parse(scopedKeys.written.get(retroStateFile)!)).toEqual({
    vscode: {
      [cursorSettings]: { cursorStyle: { hadKey: true, original: 'line', applied: 'underline' } },
    },
  })

  // 15) Same-file mixed slots & stale WT defaultProfile: restores ONLY sub-slots with restoring:true across VS Code (preserving JSONC comments and active workbench theme), shared WT profiles (even when defaultProfile is stale and WT_PROFILE_GUID is absent), and Ghostty (preserving active theme, font, blink, and themes/themmey palette).
  const mixedKeys = keyWorld()
  const guid1 = '{11111111-1111-1111-1111-111111111111}'
  const guid2 = '{0caa0dad-35be-5f56-a8ff-afceeeaa6101}'
  mixedKeys.state.set('current', fallback.slug)
  mixedKeys.state.set('outside', fallback.slug)
  mixedKeys.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  mixedKeys.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  mixedKeys.written.set(`${HOME}/.config/Code/User`, '')
  mixedKeys.written.set(vsSettings, [
    '{',
    '  // keep active theme',
    '  "workbench.colorTheme": "Catppuccin Mocha",',
    '  "editor.fontSize": 14,',
    '  "terminal.integrated.cursorStyle": "block",',
    '  "terminal.integrated.cursorBlinking": false',
    '}',
    '',
  ].join('\n'))
  mixedKeys.written.set(WT, JSON.stringify({
    defaultProfile: '{deleted-default-guid}',
    theme: 'Themmey Command Prompt',
    themes: [{ name: 'Themmey Command Prompt', tab: { background: '#0C0C0CFF' } }],
    schemes: [{ name: 'Command Prompt' }],
    profiles: {
      list: [
        { guid: guid1, colorScheme: 'Command Prompt', cursorShape: 'vintage', font: { face: 'Lucida Console', size: 10 } },
        { guid: guid2, colorScheme: 'Command Prompt', cursorShape: 'underline', font: { face: 'JetBrains Mono', size: 10 } },
      ],
    },
  }, null, 4))
  mixedKeys.written.set(retroStateFile, JSON.stringify({
    vscode: {
      [vsSettings]: {
        cursorStyle: { hadKey: true, original: 'line', applied: 'block', restoring: true },
        cursorBlinking: { hadKey: true, original: true, applied: false },
      },
    },
    wt: {
      [WT]: {
        theme: { hadKey: true, original: 'dark', applied: 'Themmey Command Prompt' },
        profiles: {
          [guid1]: {
            cursorShape: { hadKey: true, original: 'bar', applied: 'vintage', restoring: true },
            fontFace: { hadKey: true, original: 'JetBrains Mono', applied: 'Lucida Console' },
          },
          [guid2]: {
            cursorShape: { hadKey: true, original: 'bar', applied: 'underline' },
          },
        },
      },
    },
  }))
  await mixedKeys.open()
  await mixedKeys.key('escape')
  await mixedKeys.timers[mixedKeys.timers.length - 1]!()
  await idle()
  expect(mixedKeys.state.get('appliedFont')).toBe(false)
  const mixedVsText = mixedKeys.written.get(vsSettings)!
  expect(mixedVsText).toContain('// keep active theme')
  const mixedVs = parseJsonc(mixedVsText)
  expect(mixedVs['workbench.colorTheme']).toBe('Catppuccin Mocha')
  expect(mixedVs['workbench.colorCustomizations']).toBeUndefined()
  expect(mixedVs['editor.tokenColorCustomizations']).toBeUndefined()
  expect(mixedVs['terminal.integrated.cursorStyle']).toBe('line')
  expect(mixedVs['terminal.integrated.cursorBlinking']).toBe(false)
  const mixedWt = JSON.parse(mixedKeys.written.get(WT)!)
  expect(mixedWt.defaultProfile).toBe('{deleted-default-guid}')
  expect(mixedWt.theme).toBe('Themmey Command Prompt')
  expect(mixedWt.themes).toHaveLength(1)
  expect(mixedWt.profiles.list[0].cursorShape).toBe('bar')
  expect(mixedWt.profiles.list[0].font.face).toBe('Lucida Console')
  expect(mixedWt.profiles.list[1].cursorShape).toBe('underline')
  expect(JSON.parse(mixedKeys.written.get(retroStateFile)!)).toEqual({
    vscode: {
      [vsSettings]: {
        cursorBlinking: { hadKey: true, original: true, applied: false },
      },
    },
    wt: {
      [WT]: {
        theme: { hadKey: true, original: 'dark', applied: 'Themmey Command Prompt' },
        profiles: {
          [guid1]: {
            fontFace: { hadKey: true, original: 'JetBrains Mono', applied: 'Lucida Console' },
          },
          [guid2]: {
            cursorShape: { hadKey: true, original: 'bar', applied: 'underline' },
          },
        },
      },
    },
  })

  // Ghostty POSIX mixed cursor-only recovery: preserves mixed line endings, trailing whitespace, active theme line, palette file (even with expired retroLock inflight on palette), font-family, and active cursor-style-blink.
  const ghStore = new Map<string, { value: unknown; version: number }>([
    ['retroLock', {
      version: 1,
      value: {
        owner: 'expired-session',
        at: 0,
        inflights: {
          stalePalette: {
            id: 'stalePalette',
            path: `${HOME}/.config/ghostty/themes/themmey`,
            text: '# keep custom ghostty palette\n',
            hadBaseline: true,
            baselineText: '# old palette baseline\n',
            absentText: '',
          },
        },
      },
    }],
  ])
  const ghKeys = keyWorld(ghStore, undefined, { HOME })
  const ghosttyDir = `${HOME}/.config/ghostty`
  const ghosttyCfg = `${ghosttyDir}/config`
  const ghosttyPalette = `${ghosttyDir}/themes/themmey`
  ghKeys.state.set('current', fallback.slug)
  ghKeys.state.set('outside', fallback.slug)
  ghKeys.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  ghKeys.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  ghKeys.written.set(ghosttyCfg, 'theme = my-ghostty\nfont-family = "JetBrains Mono"\r\ncursor-style = block\r\ncursor-style-blink = false  \r\n')
  ghKeys.written.set(ghosttyPalette, '# keep custom ghostty palette\n')
  ghKeys.written.set(retroStateFile, JSON.stringify({
    ghostty: {
      [ghosttyCfg]: {
        fontFamily: { hadKey: true, original: 'Fira Code', applied: 'JetBrains Mono' },
        cursorStyle: { hadKey: true, original: 'bar', applied: 'block', restoring: true },
        cursorStyleBlink: { hadKey: true, original: true, applied: false },
      },
    },
  }))
  await ghKeys.open()
  await ghKeys.key('escape')
  await ghKeys.timers[ghKeys.timers.length - 1]!()
  await idle()
  expect(ghKeys.written.get(ghosttyPalette)).toBe('# keep custom ghostty palette\n')
  expect(ghKeys.written.get(ghosttyCfg)).toBe('theme = my-ghostty\nfont-family = "JetBrains Mono"\r\ncursor-style = bar\r\ncursor-style-blink = false  \r\n')
  expect(JSON.parse(ghKeys.written.get(retroStateFile)!)).toEqual({
    ghostty: {
      [ghosttyCfg]: {
        fontFamily: { hadKey: true, original: 'Fira Code', applied: 'JetBrains Mono' },
        cursorStyleBlink: { hadKey: true, original: true, applied: false },
      },
    },
  })

  // Inline JSONC comment on removed key + concurrent deletion during recovery never recreates deleted configs.
  const inlineKeys = keyWorld()
  inlineKeys.state.set('current', fallback.slug)
  inlineKeys.state.set('outside', fallback.slug)
  inlineKeys.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  inlineKeys.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  inlineKeys.written.set(`${HOME}/.config/Code/User`, '')
  inlineKeys.written.set(vsSettings, '{"workbench.colorTheme":"Catppuccin Mocha","terminal.integrated.cursorStyle":"https://example.com//not-a-comment","terminal.integrated.cursorStyle" /* keep inline */: "block"}')
  inlineKeys.written.set(retroStateFile, JSON.stringify({
    vscode: {
      [vsSettings]: {
        cursorStyle: { hadKey: false, applied: 'block', restoring: true },
      },
    },
  }))
  await inlineKeys.open()
  await inlineKeys.key('escape')
  await inlineKeys.timers[inlineKeys.timers.length - 1]!()
  await idle()
  const inlineVsText = inlineKeys.written.get(vsSettings)!
  expect(inlineVsText).toContain('/* keep inline */')
  expect(parseJsonc(inlineVsText)).toEqual({ 'workbench.colorTheme': 'Catppuccin Mocha' })
  expect(JSON.parse(inlineKeys.written.get(retroStateFile)!)).toEqual({})

  let delWorld!: ReturnType<typeof keyWorld>
  delWorld = keyWorld(undefined, {
    onWrite: p => {
      if (p.includes('/backups/settings/vscode/')) delWorld.written.delete(vsSettings)
      if (p.includes('/backups/settings/ghostty/')) delWorld.written.delete(ghosttyCfg)
    },
  }, { HOME })
  delWorld.state.set('current', fallback.slug)
  delWorld.state.set('outside', fallback.slug)
  delWorld.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  delWorld.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  delWorld.written.set(`${HOME}/.config/Code/User`, '')
  delWorld.written.set(vsSettings, JSON.stringify({ 'workbench.colorTheme': 'user', 'terminal.integrated.cursorStyle': 'block' }))
  delWorld.written.set(ghosttyCfg, 'theme = user\ncursor-style = block\n')
  delWorld.written.set(retroStateFile, JSON.stringify({
    vscode: { [vsSettings]: { cursorStyle: { hadKey: true, original: 'line', applied: 'block', restoring: true } } },
    ghostty: { [ghosttyCfg]: { cursorStyle: { hadKey: true, original: 'bar', applied: 'block', restoring: true } } },
  }))
  await delWorld.open()
  await delWorld.key('escape')
  await delWorld.timers[delWorld.timers.length - 1]!()
  await idle()
  expect(delWorld.written.has(vsSettings)).toBe(false)
  expect(delWorld.written.has(ghosttyCfg)).toBe(false)
  expect(JSON.parse(delWorld.written.get(retroStateFile)!)).toEqual({})

  // Expired '{}' journal clobber in retroLock is healed via lock-resolved baseline on Esc, and deletion during protected-read repair never recreates deleted config.
  const healedJournal = JSON.stringify({
    vscode: { [vsSettings]: { cursorStyle: { hadKey: true, original: 'line', applied: 'block', restoring: true } } },
  })
  const lockHealStore = new Map<string, { value: unknown; version: number }>([
    ['retroLock', {
      version: 1,
      value: {
        owner: 'expired-writer',
        at: 0,
        inflights: {
          clobberRetro: {
            id: 'clobberRetro',
            path: retroStateFile,
            text: '{}',
            hadBaseline: true,
            baselineText: healedJournal,
            absentText: '{}\n',
          },
          staleVs: {
            id: 'staleVs',
            path: vsSettings,
            text: '{"workbench.colorTheme":"stale","terminal.integrated.cursorStyle":"block"}',
            hadBaseline: true,
            baselineText: '{"workbench.colorTheme":"user","terminal.integrated.cursorStyle":"block"}',
          },
        },
      },
    }],
  ])
  const healKeys = keyWorld(lockHealStore, undefined, { HOME })
  healKeys.state.set('current', fallback.slug)
  healKeys.state.set('outside', fallback.slug)
  healKeys.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  healKeys.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  healKeys.written.set(`${HOME}/.config/Code/User`, '')
  healKeys.written.set(vsSettings, '{"workbench.colorTheme":"stale","terminal.integrated.cursorStyle":"block"}')
  healKeys.written.set(retroStateFile, '{}')
  await healKeys.open()
  await healKeys.key('escape')
  await healKeys.timers[healKeys.timers.length - 1]!()
  await idle()
  expect(JSON.parse(healKeys.written.get(vsSettings)!)).toEqual({ 'workbench.colorTheme': 'user', 'terminal.integrated.cursorStyle': 'line' })
  expect(JSON.parse(healKeys.written.get(retroStateFile)!)).toEqual({})

  const repairDelStore = new Map<string, { value: unknown; version: number }>([
    ['retroLock', {
      version: 1,
      value: {
        owner: null,
        at: 0,
        evictedByPath: {
          [vsSettings]: {
            writers: { staleW: '{"workbench.colorTheme":"stale","terminal.integrated.cursorStyle":"block"}' },
            latestText: '{"workbench.colorTheme":"user","terminal.integrated.cursorStyle":"block"}',
            hadLatest: true,
          },
        },
      },
    }],
  ])
  let vsReadSeen = false
  let repairDelWorld!: ReturnType<typeof keyWorld>
  repairDelWorld = keyWorld(repairDelStore, {
    onRead: p => {
      if (p === vsSettings) vsReadSeen = true
    },
    onStoreGet: async k => {
      if (k === 'retroLock' && vsReadSeen) {
        vsReadSeen = false
        repairDelWorld.written.delete(vsSettings)
      }
    },
  }, { HOME })
  repairDelWorld.state.set('current', fallback.slug)
  repairDelWorld.state.set('outside', fallback.slug)
  repairDelWorld.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  repairDelWorld.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  repairDelWorld.written.set(`${HOME}/.config/Code/User`, '')
  repairDelWorld.written.set(vsSettings, '{"workbench.colorTheme":"stale","terminal.integrated.cursorStyle":"block"}')
  repairDelWorld.written.set(retroStateFile, healedJournal)
  await repairDelWorld.open()
  await repairDelWorld.key('escape')
  await repairDelWorld.timers[repairDelWorld.timers.length - 1]!()
  await idle()
  expect(repairDelWorld.written.has(vsSettings)).toBe(false)

  // Deleted journal with expired inflight baseline recovers cursor cleanly on Esc.
  const delJournalStore = new Map<string, { value: unknown; version: number }>([
    ['retroLock', {
      version: 1,
      value: {
        owner: 'expired-del',
        at: 0,
        inflights: {
          delRetro: {
            id: 'delRetro',
            path: retroStateFile,
            text: '{}',
            hadBaseline: true,
            baselineText: healedJournal,
            absentText: '{}\n',
          },
        },
      },
    }],
  ])
  const delJournalKeys = keyWorld(delJournalStore, undefined, { HOME })
  delJournalKeys.state.set('current', fallback.slug)
  delJournalKeys.state.set('outside', fallback.slug)
  delJournalKeys.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  delJournalKeys.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  delJournalKeys.written.set(`${HOME}/.config/Code/User`, '')
  delJournalKeys.written.set(vsSettings, '{"workbench.colorTheme":"user","terminal.integrated.cursorStyle":"block"}')
  await delJournalKeys.open()
  await delJournalKeys.key('escape')
  await delJournalKeys.timers[delJournalKeys.timers.length - 1]!()
  await idle()
  expect(JSON.parse(delJournalKeys.written.get(vsSettings)!)).toEqual({ 'workbench.colorTheme': 'user', 'terminal.integrated.cursorStyle': 'line' })
  expect(JSON.parse(delJournalKeys.written.get(retroStateFile)!)).toEqual({})

  // Lease-loss heal when app config is deleted after evicted write carries onlyIfExists and never recreates the deleted config.
  const leaseDelStore = new Map<string, { value: unknown; version: number }>()
  let leaseEvictArmed = true
  let leaseEvicted = false
  let sawHealRead = false
  let leaseDelWorld!: ReturnType<typeof keyWorld>
  leaseDelWorld = keyWorld(leaseDelStore, {
    onWrite: p => {
      if (p !== vsSettings || !leaseEvictArmed) return
      leaseEvictArmed = false
      leaseEvicted = true
      const cur = leaseDelStore.get('retroLock')!
      const curVal = cur.value as {
        inflights?: Record<string, { id: string; path: string; text: string; baselineText?: string; hadBaseline?: boolean }>
      }
      const inf = Object.values(curVal.inflights ?? {}).find(x => x.path === vsSettings)!
      leaseDelStore.set('retroLock', {
        version: cur.version + 1,
        value: {
          owner: null,
          at: 0,
          evictedByPath: {
            [vsSettings]: {
              writers: { [inf.id]: inf.text },
              latestText: inf.baselineText,
              hadLatest: inf.hadBaseline,
            },
          },
        },
      })
    },
    onRead: p => {
      if (leaseEvicted && p === vsSettings) {
        leaseEvicted = false
        sawHealRead = true
      }
    },
    onStoreGet: async k => {
      if (k === 'retroLock' && sawHealRead) {
        sawHealRead = false
        leaseDelWorld.written.delete(vsSettings)
      }
    },
  }, { HOME })
  leaseDelWorld.state.set('current', fallback.slug)
  leaseDelWorld.state.set('outside', fallback.slug)
  leaseDelWorld.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  leaseDelWorld.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  leaseDelWorld.written.set(`${HOME}/.config/Code/User`, '')
  leaseDelWorld.written.set(vsSettings, '{"workbench.colorTheme":"user","terminal.integrated.cursorStyle":"block"}')
  leaseDelWorld.written.set(retroStateFile, healedJournal)
  await leaseDelWorld.open()
  await leaseDelWorld.key('escape')
  await leaseDelWorld.timers[leaseDelWorld.timers.length - 1]!()
  await idle()
  expect(leaseDelWorld.written.has(vsSettings)).toBe(false)
  const finalLeaseLock = leaseDelStore.get('retroLock')?.value as { evictedByPath?: Record<string, unknown> } | null
  expect(finalLeaseLock?.evictedByPath?.[vsSettings]).toBeUndefined()

  // Deletion AFTER stat/exists check and right before conditional fs.write (during lease-loss repairWrite) triggers ifVersion miss and never recreates the deleted file.
  const statDelStore = new Map<string, { value: unknown; version: number }>()
  let statEvictArmed = true
  let statHealArmed = false
  let statDelWorld!: ReturnType<typeof keyWorld>
  statDelWorld = keyWorld(statDelStore, {
    onWrite: p => {
      if (p !== vsSettings || !statEvictArmed) return
      statEvictArmed = false
      statHealArmed = true
      const cur = statDelStore.get('retroLock')!
      const curVal = cur.value as {
        inflights?: Record<string, { id: string; path: string; text: string; baselineText?: string; hadBaseline?: boolean }>
      }
      const inf = Object.values(curVal.inflights ?? {}).find(x => x.path === vsSettings)!
      statDelStore.set('retroLock', {
        version: cur.version + 1,
        value: {
          owner: null,
          at: 0,
          evictedByPath: {
            [vsSettings]: {
              writers: { [inf.id]: inf.text },
              latestText: inf.baselineText,
              hadLatest: inf.hadBaseline,
            },
          },
        },
      })
    },
    onStat: p => {
      if (statHealArmed && p === vsSettings) {
        statHealArmed = false
        statDelWorld.written.delete(vsSettings)
      }
    },
  }, { HOME })
  statDelWorld.state.set('current', fallback.slug)
  statDelWorld.state.set('outside', fallback.slug)
  statDelWorld.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  statDelWorld.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  statDelWorld.written.set(`${HOME}/.config/Code/User`, '')
  statDelWorld.written.set(vsSettings, '{"workbench.colorTheme":"user","terminal.integrated.cursorStyle":"block"}')
  statDelWorld.written.set(retroStateFile, healedJournal)
  await statDelWorld.open()
  await statDelWorld.key('escape')
  await statDelWorld.timers[statDelWorld.timers.length - 1]!()
  await idle()
  expect(statDelWorld.written.has(vsSettings)).toBe(false)
  const finalStatLock = statDelStore.get('retroLock')?.value as { evictedByPath?: Record<string, unknown> } | null
  expect(finalStatLock?.evictedByPath?.[vsSettings]).toBeUndefined()

  // Non-ENOENT stat error (e.g. EIO) fails closed instead of falling back to an unconditional write, and preserves restoring:true for retry.
  let throwStatEio = true
  let eioWorld!: ReturnType<typeof keyWorld>
  eioWorld = keyWorld(undefined, {
    onStat: p => {
      if (throwStatEio && p === vsSettings) {
        throwStatEio = false
        eioWorld.written.delete(vsSettings)
        throw new Error('EIO: stat failed')
      }
    },
  }, { HOME })
  eioWorld.state.set('current', fallback.slug)
  eioWorld.state.set('outside', fallback.slug)
  eioWorld.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  eioWorld.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  eioWorld.written.set(`${HOME}/.config/Code/User`, '')
  eioWorld.written.set(vsSettings, '{"workbench.colorTheme":"user","terminal.integrated.cursorStyle":"block"}')
  eioWorld.written.set(retroStateFile, healedJournal)
  await eioWorld.open()
  await eioWorld.key('escape')
  await eioWorld.timers[eioWorld.timers.length - 1]!()
  await idle()
  expect(eioWorld.written.has(vsSettings)).toBe(false)
  expect(JSON.parse(eioWorld.written.get(retroStateFile)!)).toEqual(JSON.parse(healedJournal))

  // Concurrent edit between stat and conditional fs.write bumps version (isSet:false while file still exists) -> preserves restoring:true and retries cleanly on next Esc.
  let conflictOnce = true
  let conflictWorld!: ReturnType<typeof keyWorld>
  conflictWorld = keyWorld(undefined, {
    onStat: p => {
      if (conflictOnce && p === vsSettings) {
        conflictOnce = false
        conflictWorld.written.set(vsSettings, '{"workbench.colorTheme":"Concurrent Edit","terminal.integrated.cursorStyle":"block"}')
        conflictWorld.fileVersions.set(vsSettings, (conflictWorld.fileVersions.get(vsSettings) ?? 1) + 1)
      }
    },
  }, { HOME })
  conflictWorld.state.set('current', fallback.slug)
  conflictWorld.state.set('outside', fallback.slug)
  conflictWorld.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  conflictWorld.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  conflictWorld.written.set(`${HOME}/.config/Code/User`, '')
  conflictWorld.written.set(vsSettings, '{"workbench.colorTheme":"user","terminal.integrated.cursorStyle":"block"}')
  conflictWorld.written.set(retroStateFile, healedJournal)
  await conflictWorld.open()
  await conflictWorld.key('escape')
  await conflictWorld.timers[conflictWorld.timers.length - 1]!()
  await idle()
  expect(JSON.parse(conflictWorld.written.get(retroStateFile)!)).toEqual(JSON.parse(healedJournal))
  await conflictWorld.open()
  await conflictWorld.key('escape')
  await conflictWorld.timers[conflictWorld.timers.length - 1]!()
  await idle()
  expect(JSON.parse(conflictWorld.written.get(vsSettings)!)).toEqual({
    'workbench.colorTheme': 'Concurrent Edit',
    'terminal.integrated.cursorStyle': 'line',
  })
  expect(JSON.parse(conflictWorld.written.get(retroStateFile)!)).toEqual({})

  // TypeError('stat provider failed') on an existing stat method fails closed (never falls back to unconditional write).
  let throwStatTypeErr = true
  let typeErrWorld!: ReturnType<typeof keyWorld>
  typeErrWorld = keyWorld(undefined, {
    onStat: p => {
      if (throwStatTypeErr && p === vsSettings) {
        throwStatTypeErr = false
        typeErrWorld.written.delete(vsSettings)
        throw new TypeError('stat provider failed')
      }
    },
  }, { HOME })
  typeErrWorld.state.set('current', fallback.slug)
  typeErrWorld.state.set('outside', fallback.slug)
  typeErrWorld.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  typeErrWorld.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  typeErrWorld.written.set(`${HOME}/.config/Code/User`, '')
  typeErrWorld.written.set(vsSettings, '{"workbench.colorTheme":"user","terminal.integrated.cursorStyle":"block"}')
  typeErrWorld.written.set(retroStateFile, healedJournal)
  await typeErrWorld.open()
  await typeErrWorld.key('escape')
  await typeErrWorld.timers[typeErrWorld.timers.length - 1]!()
  await idle()
  expect(typeErrWorld.written.has(vsSettings)).toBe(false)
  expect(JSON.parse(typeErrWorld.written.get(retroStateFile)!)).toEqual(JSON.parse(healedJournal))

  // Edit during backup (after readAppConfig captured baselineVersion and before fencedWrite): version conflict preserves concurrent edit + restoring:true and retries cleanly on next Esc.
  let backupEditOnce = true
  let backupEditWorld!: ReturnType<typeof keyWorld>
  backupEditWorld = keyWorld(undefined, {
    onWrite: p => {
      if (backupEditOnce && p.includes('/backups/settings/vscode/')) {
        backupEditOnce = false
        backupEditWorld.written.set(vsSettings, '{"workbench.colorTheme":"Edit During Backup","terminal.integrated.cursorStyle":"block"}')
        backupEditWorld.fileVersions.set(vsSettings, (backupEditWorld.fileVersions.get(vsSettings) ?? 1) + 1)
      }
    },
  }, { HOME })
  backupEditWorld.state.set('current', fallback.slug)
  backupEditWorld.state.set('outside', fallback.slug)
  backupEditWorld.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  backupEditWorld.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  backupEditWorld.written.set(`${HOME}/.config/Code/User`, '')
  backupEditWorld.written.set(vsSettings, '{"workbench.colorTheme":"user","terminal.integrated.cursorStyle":"block"}')
  backupEditWorld.written.set(retroStateFile, healedJournal)
  await backupEditWorld.open()
  await backupEditWorld.key('escape')
  await backupEditWorld.timers[backupEditWorld.timers.length - 1]!()
  await idle()
  expect(JSON.parse(backupEditWorld.written.get(vsSettings)!)).toEqual({
    'workbench.colorTheme': 'Edit During Backup',
    'terminal.integrated.cursorStyle': 'block',
  })
  expect(JSON.parse(backupEditWorld.written.get(retroStateFile)!)).toEqual(JSON.parse(healedJournal))
  await backupEditWorld.open()
  await backupEditWorld.key('escape')
  await backupEditWorld.timers[backupEditWorld.timers.length - 1]!()
  await idle()
  expect(JSON.parse(backupEditWorld.written.get(vsSettings)!)).toEqual({
    'workbench.colorTheme': 'Edit During Backup',
    'terminal.integrated.cursorStyle': 'line',
  })
  expect(JSON.parse(backupEditWorld.written.get(retroStateFile)!)).toEqual({})

  // Transient stat error during lease-loss heal propagates instead of falling back to second stat, preserving concurrent edits and healedJournal.
  const healErrStore = new Map<string, { value: unknown; version: number }>()
  let healErrEvictArmed = true
  let healStatErrArmed = false
  let healStatEioFired = false
  let postEioVsReads = 0
  let healErrWorld!: ReturnType<typeof keyWorld>
  healErrWorld = keyWorld(healErrStore, {
    onRead: p => {
      if (healStatEioFired && p === vsSettings) postEioVsReads++
    },
    onWrite: p => {
      if (p !== vsSettings || !healErrEvictArmed) return
      healErrEvictArmed = false
      healStatErrArmed = true
      const cur = healErrStore.get('retroLock')!
      const curVal = cur.value as {
        inflights?: Record<string, { id: string; path: string; text: string; baselineText?: string; hadBaseline?: boolean }>
      }
      const inf = Object.values(curVal.inflights ?? {}).find(x => x.path === vsSettings)!
      healErrStore.set('retroLock', {
        version: cur.version + 1,
        value: {
          owner: null,
          at: 0,
          evictedByPath: {
            [vsSettings]: {
              writers: { [inf.id]: inf.text },
              latestText: inf.baselineText,
              hadLatest: inf.hadBaseline,
            },
          },
        },
      })
    },
    onStat: p => {
      if (healStatErrArmed && p === vsSettings) {
        healStatErrArmed = false
        healStatEioFired = true
        healErrWorld.written.set(vsSettings, '{"workbench.colorTheme":"Concurrent During Heal","terminal.integrated.cursorStyle":"block"}')
        healErrWorld.fileVersions.set(vsSettings, (healErrWorld.fileVersions.get(vsSettings) ?? 1) + 1)
        throw new Error('EIO: transient heal stat failure')
      }
    },
  }, { HOME })
  healErrWorld.state.set('current', fallback.slug)
  healErrWorld.state.set('outside', fallback.slug)
  healErrWorld.written.set(`${HOME}/.claude/settings.json`, JSON.stringify({ theme: LIVE }))
  healErrWorld.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback)))
  healErrWorld.written.set(`${HOME}/.config/Code/User`, '')
  healErrWorld.written.set(vsSettings, '{"workbench.colorTheme":"user","terminal.integrated.cursorStyle":"block"}')
  healErrWorld.written.set(retroStateFile, healedJournal)
  await healErrWorld.open()
  await healErrWorld.key('escape')
  await healErrWorld.timers[healErrWorld.timers.length - 1]!()
  await idle()
  expect(healStatEioFired).toBe(true)
  expect(postEioVsReads).toBe(0)
  expect(JSON.parse(healErrWorld.written.get(vsSettings)!)).toEqual({
    'workbench.colorTheme': 'Concurrent During Heal',
    'terminal.integrated.cursorStyle': 'block',
  })
  expect(JSON.parse(healErrWorld.written.get(retroStateFile)!)).toEqual(JSON.parse(healedJournal))
})

test('Linux fontDirs probes discover DejaVu, Ubuntu Mono, and Terminus directly without fc-list', async ($, on) => {
  const home = '/home/linus-direct'
  const xdgConfig = `${home}/.config`
  const vsSettings = `${xdgConfig}/Code/User/settings.json`
  const installedFiles = new Set([
    '/usr/share/fonts/truetype/ubuntu/UbuntuMono-R.ttf',
    '/usr/share/fonts/truetype/terminus/TerminusTTF.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf',
  ])
  const { files } = world(
    on,
    { HOME: home, XDG_CONFIG_HOME: xdgConfig },
    p => installedFiles.has(p.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')),
    undefined,
    false,
  )
  files.set(`${home}/.claude/settings.json`, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(vsSettings, '{}')
  await $.session.start(posixStart(home))

  await $.command.run({ ...RUN, args: 'ubuntu-human --font' })
  expect(JSON.parse(files.get(vsSettings)!)['terminal.integrated.fontFamily']).toBe('DejaVu Sans Mono')

  await $.command.run({ ...RUN, args: 'linux-tty --font' })
  expect(JSON.parse(files.get(vsSettings)!)['terminal.integrated.fontFamily']).toBe('Terminus (TTF)')

  await $.command.run({ ...RUN, args: 'cde --font' })
  expect(JSON.parse(files.get(vsSettings)!)['terminal.integrated.fontFamily']).toBe('DejaVu Sans Mono')
})

function mockFontInstallerWorld(
  on: On,
  opts: {
    installedFiles?: Set<string>
    preExistingHkcu?: Set<string>
    onProcess?: (argv: readonly string[]) => void
    onStoreGet?: (key: string) => Promise<void> | void
    trackOrdering?: boolean
  } = {},
) {
  invalidateFontInventoryCache()
  const installedFiles = opts.installedFiles ?? new Set<string>()
  const preExistingHkcu = opts.preExistingHkcu ?? new Set<string>()
  const createdHkcu = new Set<string>()
  const lockDirs = new Set<string>()
  const events: string[] = []
  const storeMap = new Map<string, { value: unknown; version: number }>()

  if (opts.trackOrdering || opts.onStoreGet) {
    on('store.get', async (_$, e) => {
      await opts.onStoreGet?.(e.key)
      const held = storeMap.get(e.key)
      return e.isVersioned ? { value: held?.value, version: held?.version ?? 0 } : { value: held?.value }
    })
    on('store.set', async (_$, e) => {
      const cur = storeMap.get(e.key)
      const ver = cur?.version ?? 0
      if (e.ifVersion !== undefined && e.ifVersion !== ver) {
        return { value: { isSet: false, version: ver } }
      }
      if (e.key === 'retroLock' && e.value && typeof e.value === 'object' && 'owner' in e.value && (e.value as { owner?: unknown }).owner) {
        events.push('retroLock:acquire')
      }
      storeMap.set(e.key, { value: e.value, version: ver + 1 })
      return { value: { isSet: true, version: ver + 1 } }
    })
  }

  const { files, log, sealed } = world(
    on,
    { APPDATA: 'C:/roaming', LOCALAPPDATA: 'C:/local', SystemRoot: 'C:/Windows' },
    p => installedFiles.has(norm(p)),
    p => {
      const np = p.replace(/\\/g, '/')
      if (np.includes('/docs/fonts/')) {
        return `TTF_BYTES:${np.split('/').pop()}`
      }
      return undefined
    },
    true,
    Boolean(opts.trackOrdering || opts.onStoreGet),
  )

  if (opts.trackOrdering) {
    log.onAsk = header => {
      events.push(`ask:${header}`)
    }
  }

  on('process.run', async (_$, e) => {
    const argv = e.argv
    opts.onProcess?.(argv)
    if (argv[0] === 'cmd' && argv[1] === '/c' && argv[2] === 'mkdir') {
      const d = norm(argv[3]!)
      if (lockDirs.has(d)) return { value: { exitCode: 1, stdout: '', stderr: 'A subdirectory or file already exists.', isStdoutTruncated: false, isStderrTruncated: false } }
      lockDirs.add(d)
      return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (argv[0] === 'cmd' && argv[1] === '/c' && argv[2] === 'rmdir') {
      lockDirs.delete(norm(argv[3]!))
      return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (argv[0] === 'powershell') {
      const b64 = argv[argv.length - 1]!
      const req = JSON.parse(atob(b64)) as {
        action: string
        items?: Array<{
          id?: string
          registryName?: string
          existingOwnedRegistry?: boolean
          skipAddFontResource?: boolean
        }>
        registryName?: string
        existingOwnedRegistry?: boolean
        ownedRegistry?: boolean
        skipAddFontResource?: boolean
        loadedCount?: number
      }
      const regName = String(req.registryName ?? '')
      if (req.action === 'install-batch') {
        const results = (req.items ?? []).map(item => {
          const itemReg = String(item.registryName ?? '')
          let ownedRegistry = Boolean(item.existingOwnedRegistry)
          if (!preExistingHkcu.has(itemReg) && !createdHkcu.has(itemReg)) {
            createdHkcu.add(itemReg)
            ownedRegistry = true
          }
          return {
            id: String(item.id ?? ''),
            ok: true,
            ownedRegistry,
            added: item.skipAddFontResource ? 0 : 1,
          }
        })
        return {
          value: {
            exitCode: 0,
            stdout: JSON.stringify({ ok: true, results }),
            stderr: '',
            isStdoutTruncated: false,
            isStderrTruncated: false,
          },
        }
      }
      if (req.action === 'install') {
        let ownedRegistry = Boolean(req.existingOwnedRegistry)
        if (!preExistingHkcu.has(regName) && !createdHkcu.has(regName)) {
          createdHkcu.add(regName)
          ownedRegistry = true
        }
        return {
          value: {
            exitCode: 0,
            stdout: JSON.stringify({ ok: true, ownedRegistry, added: req.skipAddFontResource ? 0 : 1 }),
            stderr: '',
            isStdoutTruncated: false,
            isStderrTruncated: false,
          },
        }
      }
      if (req.action === 'uninstall') {
        if (req.ownedRegistry) createdHkcu.delete(regName)
        return {
          value: {
            exitCode: 0,
            stdout: JSON.stringify({ ok: true, remainingLoadedCount: 0, regRemoved: true }),
            stderr: '',
            isStdoutTruncated: false,
            isStderrTruncated: false,
          },
        }
      }
    }
    return { value: { exitCode: 1, stdout: '', stderr: 'unmocked', isStdoutTruncated: false, isStderrTruncated: false } }
  })

  return { files, log, sealed, installedFiles, preExistingHkcu, createdHkcu, events }
}

test('OS picker preview renders Missing font badge, shrinks visibleRows by 1, and triggers zero prompts on navigation', async ($, on) => {
  const installedFiles = new Set<string>([
    norm('C:/local/Microsoft/Windows/Fonts/BigBlueTermPlusNerdFontMono-Regular.ttf'),
  ])
  const { files, log } = mockFontInstallerWorld(on, { installedFiles })
  const clock = mock.clock(on)
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(WT, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback), font: { face: 'JetBrains Mono', size: 10 } }] },
  }))
  await $.session.start(START)

  await $.command.run({ ...RUN, args: '' })
  const ui = await mount($, 30)
  await ui.press({ key: 'tab-os' })
  await clock.advance(TRY_ON_MS)
  await drained()

  // Scroll through OS themes on terminal surface: badge renders, visible card count shrinks by 1, zero prompts.
  expect(await ui.find({ type: 'Text', text: 'Missing font: Cascadia Mono' })).toBeDefined()
  await $.ui.scroll({ ...pane, offset: 1, by: 1, bodyRows: 30, contentRows: 40, pointer: { column: 4, row: 8 }, origin: person })
  await clock.advance(TRY_ON_MS)
  await drained()
  expect(await ui.find({ type: 'Text', text: 'Missing font: DejaVu Sans Mono' })).toBeDefined()
  expect(log.asked).toEqual([])
  const cardsWithBadge = (await ui.findAll({ type: 'Button' })).filter(b => String(b.props.key ?? '').startsWith('card-'))
  await ui.press({ key: 'font' })
  expect(await ui.find({ type: 'Text', text: 'Missing font: DejaVu Sans Mono' })).toBeUndefined()
  const cardsWithoutBadge = (await ui.findAll({ type: 'Button' })).filter(b => String(b.props.key ?? '').startsWith('card-'))
  expect(cardsWithBadge.length + 1).toBe(cardsWithoutBadge.length)
  await ui.press({ key: 'font' })
  await ui.unmount()

  // Search for ms-dos on desktop surface: BigBlueTermPlus NF is a loose lookalike, so status is missing PxPlus IBM VGA 9x16.
  const desktop = await $.ui.mount({ ...pane, component: 'Pane', surface: 'desktop', props: paneProps(30) })
  await desktop.press({ key: 'search' })
  await desktop.input({ key: 'query', text: 'ms-dos', kind: 'change' })
  await clock.advance(TRY_ON_MS)
  await drained()
  expect(await desktop.find({ type: 'Text', text: 'Missing font: PxPlus IBM VGA 9x16' })).toBeDefined()
  expect(log.asked).toEqual([])
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('BigBlueTermPlus Nerd Font Mono')
  await desktop.unmount()
})

test('commit triggers 4-choice Retro Font $.ui.ask across choices, FLIP_QUESTION ordering, retroLock ordering, and select deferral', async ($, on) => {
  const { files, log, sealed, events } = mockFontInstallerWorld(on, { trackOrdering: true })
  const clock = mock.clock(on)
  on('command.run', { command: 'theme' }, async () => ({ text: '' }))
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(WT, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback), font: { face: 'JetBrains Mono', size: 10 } }] },
  }))
  await $.session.start(START)

  // Choice 1 via picker click: installs single font and applies it immediately.
  const msDosOpts = FONT_PROMPT_OPTIONS('PxPlus IBM VGA 9x16', 'MS-DOS')
  log.fontAnswer = msDosOpts[0]
  await $.command.run({ ...RUN, args: '' })
  const ui = await $.ui.mount({ ...pane, component: 'Pane', surface: 'desktop', props: paneProps(30) })
  await ui.press({ key: 'tab-os' })
  await ui.press({ key: 'search' })
  await ui.input({ key: 'query', text: 'ms-dos', kind: 'change' })
  await clock.advance(TRY_ON_MS)
  await drained()
  expect(log.asked).toEqual([])
  await ui.press({ key: 'card-ms-dos' })
  await clock.advance(10)
  await drained()
  expect(log.asked).toHaveLength(1)
  expect(log.asked[0]).toContain('PxPlus IBM VGA 9x16')
  expect(files.has('C:/local/Microsoft/Windows/Fonts/PxPlus_IBM_VGA_9x16.ttf')).toBe(true)
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('PxPlus IBM VGA 9x16')

  await ui.unmount()

  // Enter / submit commit from desktop search input also triggers the 4-choice Retro Font prompt.
  log.asked.length = 0
  log.fontAnswer = 'Skip this time (use fallback)'
  await $.command.run({ ...RUN, args: '' })
  const uiSubmit = await $.ui.mount({ ...pane, component: 'Pane', surface: 'desktop', props: paneProps(30) })
  await uiSubmit.press({ key: 'tab-os' })
  await uiSubmit.press({ key: 'search' })
  await uiSubmit.input({ key: 'query', text: 'phosphor-amber', kind: 'change' })
  await clock.advance(TRY_ON_MS)
  await drained()
  expect(log.asked).toEqual([])
  await uiSubmit.input({ key: 'query', text: 'phosphor-amber', kind: 'submit' })
  await clock.advance(10)
  await drained()
  expect(log.asked).toHaveLength(1)
  expect(log.asked[0]).toContain('PxPlus IBM MDA')
  await uiSubmit.unmount()

  // Choice 3 (Skip): on apple-ii, applies fallback without installing PrintChar21.ttf.
  log.asked.length = 0
  log.fontAnswer = FONT_PROMPT_OPTIONS('Print Char 21', 'Apple II')[2]
  await $.command.run({ ...RUN, args: 'apple-ii' })
  expect(log.asked).toHaveLength(1)
  expect(files.has('C:/local/Microsoft/Windows/Fonts/PrintChar21.ttf')).toBe(false)

  // Bare /themmey --font flag on an already-active OS theme with missing font skips Retro Font prompt.
  log.asked.length = 0
  await $.command.run({ ...RUN, args: '--font' })
  expect(log.asked).toEqual([])

  // Choice 4 (Don't ask again): persists fontPromptDontAsk and suppresses subsequent prompts.
  log.asked.length = 0
  log.fontAnswer = FONT_PROMPT_OPTIONS('Print Char 21', 'Apple II')[3]
  await $.command.run({ ...RUN, args: 'apple-ii' })
  expect(log.asked).toHaveLength(1)
  log.asked.length = 0
  await $.command.run({ ...RUN, args: 'linux-tty' })
  expect(log.asked).toEqual([])

  // Reset prompt flag and verify FLIP_QUESTION ordering on dark -> light (windows-3-1):
  // Declining FLIP_NO after qbasic keeps terminals on dark QBasic and skips Retro Font prompt.
  await $.command.run({ ...RUN, args: 'fonts reset' })
  log.fontAnswer = 'Skip this time (use fallback)'
  await $.command.run({ ...RUN, args: 'qbasic' })
  log.asked.length = 0
  log.answer = FLIP_NO
  const declinedFlip = await $.command.run({ ...RUN, args: 'windows-3-1' })
  expect(declinedFlip.text).toContain('terminals kept their colors')
  expect(log.asked).toEqual([FLIP_QUESTION])
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe('Themmey QBasic')

  // Running /themmey fonts install windows-3-1 after FLIP_NO must NOT silently flip terminals to windows-3-1,
  // while install qbasic + uninstall refreshes the outside terminal (QBasic) font cleanly without changing brightness.
  const noFlipInstall = await $.command.run({ ...RUN, args: 'fonts install windows-3-1' })
  expect(noFlipInstall.exitCode).toBeUndefined()
  expect(noFlipInstall.text).not.toContain('re-applied')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe('Themmey QBasic')
  const outsideInstall = await $.command.run({ ...RUN, args: 'fonts install qbasic' })
  expect(outsideInstall.text).toContain('re-applied QBasic')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe('Themmey QBasic')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('PxPlus IBM VGA 9x16')
  const outsideUninstall = await $.command.run({ ...RUN, args: 'fonts uninstall' })
  expect(outsideUninstall.text).toContain('re-applied QBasic with fallback')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe('Themmey QBasic')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Lucida Console')

  // Bare /themmey --font preserves FLIP_QUESTION confirmation when outside brightness differs from current.
  log.asked.length = 0
  log.answer = FLIP_NO
  await $.command.run({ ...RUN, args: '--font' })
  expect(log.asked).toEqual([FLIP_QUESTION])
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe('Themmey QBasic')

  // Even after --no-font + FLIP_NO (windowsFont === false), fonts uninstall refreshes outside QBasic back to JetBrains Mono without flipping brightness.
  await $.command.run({ ...RUN, args: 'fonts install qbasic' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('PxPlus IBM VGA 9x16')
  log.asked.length = 0
  log.answer = FLIP_NO
  await $.command.run({ ...RUN, args: '--no-font' })
  expect(log.asked).toEqual([FLIP_QUESTION])
  const noFontUninstall = await $.command.run({ ...RUN, args: 'fonts uninstall' })
  expect(noFontUninstall.text).toContain('re-applied QBasic with fallback')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe('Themmey QBasic')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('JetBrains Mono')
  await $.command.run({ ...RUN, args: 'fonts reset' })

  // Accepting FLIP_YES prompts FLIP_QUESTION first, then Retro Font (Choice 2 installs all 12 bundled fonts) BEFORE retroLock.
  events.length = 0
  log.asked.length = 0
  log.answer = FLIP_YES
  log.fontAnswer = FONT_PROMPT_OPTIONS('Fixedsys Excelsior', 'Windows 3.1')[1]
  await $.command.run({ ...RUN, args: 'windows-3-1' })
  expect(log.asked).toHaveLength(2)
  expect(log.asked[0]).toBe(FLIP_QUESTION)
  expect(log.asked[1]).toContain('Fixedsys Excelsior')
  expect(events.indexOf('ask:Terminals')).toBeGreaterThanOrEqual(0)
  expect(events.indexOf('ask:Retro Font')).toBeGreaterThan(events.indexOf('ask:Terminals'))
  expect(events.indexOf('retroLock:acquire')).toBeGreaterThan(events.indexOf('ask:Retro Font'))
  for (const b of BUNDLED_FONTS) {
    expect(files.has(`C:/local/Microsoft/Windows/Fonts/${b.fileName}`)).toBe(true)
  }
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Fixedsys Excelsior')

  // Case B (select === true deferral): clean up fonts, seal SETTINGS, and test flip decline + accept on commit.
  await $.command.run({ ...RUN, args: 'fonts uninstall' })
  await $.command.run({ ...RUN, args: fallback.slug })
  files.set(SETTINGS, JSON.stringify({ env: { A: '1' }, theme: preferenceOf(fallback) }, null, 2))
  sealed.add(norm(SETTINGS))
  await $.session.start(START)

  // Declining FLIP_NO on deferred OS pick leaves pending cleared so /theme LIVE selection does NOT flip terminals.
  log.asked.length = 0
  log.answer = FLIP_NO
  const deferredDeclined = await $.command.run({ ...RUN, args: 'windows-3-1' })
  expect(deferredDeclined.text).toContain('terminals kept their colors')
  expect(log.asked).toEqual([FLIP_QUESTION])
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  await clock.advance(2000)
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe(scheme(fallback))

  // Accepting FLIP_YES + Choice 1 on deferred OS pick prompts both immediately, installs font, and flushPending runs with zero prompts.
  files.set(SETTINGS, JSON.stringify({ env: { A: '1' }, theme: preferenceOf(fallback) }, null, 2))
  await $.session.start(START)
  log.asked.length = 0
  log.answer = FLIP_YES
  log.fontAnswer = FONT_PROMPT_OPTIONS('Fixedsys Excelsior', 'Windows 3.1')[0]
  await $.command.run({ ...RUN, args: 'windows-3-1' })
  expect(log.asked).toHaveLength(2)
  expect(log.asked[0]).toBe(FLIP_QUESTION)
  expect(log.asked[1]).toContain('Fixedsys Excelsior')
  expect(files.has('C:/local/Microsoft/Windows/Fonts/FSEX302.ttf')).toBe(true)
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe(scheme(fallback))

  log.asked.length = 0
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  await clock.advance(2000)
  expect(log.asked).toEqual([])
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe('Themmey Windows 3.1')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Fixedsys Excelsior')
})

test('session start after an update installs new bundled fonts and refreshes changed owned files for opted-in users', async ($, on) => {
  const { files } = mockFontInstallerWorld(on)
  const fontsDir = 'C:/local/Microsoft/Windows/Fonts'
  // Installed font files report their size, so the sync can spot an outdated one.
  on('fs.stat', async (_$, e) => {
    const text = /[\\/]Microsoft[\\/]Windows[\\/]Fonts[\\/]/.test(e.path) ? files.get(e.path) : undefined
    if (text === undefined) throw new TypeError(`stat not mocked for ${e.path}`)
    return { value: { kind: 'file' as const, size: text.length, mtimeMs: 0, isLink: false } }
  })
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  // A 0.8.4 user who installed one Themmey font, now outdated; three fonts were added since.
  const vga8 = `${fontsDir}/PxPlus_IBM_VGA8.ttf`
  files.set(vga8, 'OLD')
  files.set(fontManifestPath(HOME), JSON.stringify({
    version: 1,
    manifestRev: 1,
    fonts: {
      'pxplus-ibm-vga8': {
        id: 'pxplus-ibm-vga8', family: 'PxPlus IBM VGA8', fileName: 'PxPlus_IBM_VGA8.ttf', dstPath: vga8,
        platform: 'windows', ownedFile: true, ownedRegistry: true, registryName: 'PxPlus IBM VGA8 (TrueType)',
        loadedCount: 1, loadedResource: true, installedAt: '2026-12-01T00:00:00.000Z',
      },
    },
  }))
  await $.session.start(START)
  // The sync runs in the background; this command waits for it, then finds nothing new to add.
  const again = await $.command.run({ ...RUN, args: 'fonts sync' })
  expect(again.exitCode).toBeUndefined()
  expect(again.text).toContain('Retro fonts sync:')
  expect(again.text).not.toContain('installed')

  expect(files.get(vga8)).toBe('TTF_BYTES:PxPlus_IBM_VGA8.ttf')
  for (const name of ['Glass_TTY_VT220.ttf', '3270-Regular.ttf', 'topaz_unicode_ks13_regular.ttf', 'PetMe64.ttf', 'bedstead.otf', 'AtariST8x16.ttf']) {
    expect(files.get(`${fontsDir}/${name}`)).toBe(`TTF_BYTES:${name}`)
  }
  // Fonts the user skipped before the update stay skipped.
  expect(files.has(`${fontsDir}/FSEX302.ttf`)).toBe(false)
  const manifest = JSON.parse(files.get(fontManifestPath(HOME))!) as { fonts: Record<string, unknown> }
  expect(Object.keys(manifest.fonts).sort()).toEqual(['atari-st-8x16', 'bedstead', 'glass-tty-vt220', 'ibm-3270', 'pet-me-64', 'pxplus-ibm-vga8', 'topaz-unicode-ks13'])
})

test('font sync leaves users with no Themmey fonts on the install prompt', async ($, on) => {
  const { files } = mockFontInstallerWorld(on)
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  await $.session.start(START)
  const res = await $.command.run({ ...RUN, args: 'fonts sync' })
  expect(res.exitCode).toBeUndefined()
  expect(res.text).toContain('no Themmey fonts installed yet')
  expect([...files.keys()].some(p => /[\\/]Microsoft[\\/]Windows[\\/]Fonts[\\/]/.test(p))).toBe(false)
  expect(files.has(fontManifestPath(HOME))).toBe(false)
})

test('/themmey fonts CLI manages status, single/all install, non-OS errors, uninstall manifest safety, and reset', async ($, on) => {
  const preExistingMda = 'C:/local/Microsoft/Windows/Fonts/PxPlus_IBM_MDA.ttf'
  const installedFiles = new Set<string>([norm('C:/Windows/Fonts/lucon.ttf')])
  const preExistingHkcu = new Set<string>(['PxPlus IBM MDA (TrueType)'])
  const { files, createdHkcu } = mockFontInstallerWorld(on, { installedFiles, preExistingHkcu })
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(WT, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback), font: { face: 'JetBrains Mono', size: 10 } }] },
  }))
  files.set(preExistingMda, 'USER_CUSTOM_MDA')
  await $.session.start(START)

  // Bare /themmey fonts & status
  const bareStatus = await $.command.run({ ...RUN, args: 'fonts' })
  expect(bareStatus.exitCode).toBeUndefined()
  expect(bareStatus.text).toContain('Retro fonts: on')
  expect(bareStatus.text).toContain('command-prompt (windows): native (Lucida Console)')
  expect(bareStatus.text).toContain('ms-dos (windows): missing -> PxPlus IBM VGA 9x16')

  // Non-OS theme error
  const nonOsErr = await $.command.run({ ...RUN, args: 'fonts install dracula' })
  expect(nonOsErr.exitCode).toBe(1)
  expect(nonOsErr.text).toContain('not an OS theme')

  // Single install on OS theme even when native Lucida Console is on disk -> installs DejaVuSansMono.ttf
  const cmdInst = await $.command.run({ ...RUN, args: 'fonts install command-prompt' })
  expect(cmdInst.exitCode).toBeUndefined()
  expect(files.has('C:/local/Microsoft/Windows/Fonts/DejaVuSansMono.ttf')).toBe(true)

  // Install ms-dos while ms-dos is active -> re-applies WT with PxPlus IBM VGA 9x16
  await $.command.run({ ...RUN, args: 'ms-dos' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Lucida Console')
  const dosInst = await $.command.run({ ...RUN, args: 'fonts install ms-dos' })
  expect(dosInst.exitCode).toBeUndefined()
  expect(dosInst.text).toContain('re-applied MS-DOS')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('PxPlus IBM VGA 9x16')

  // Skipped already-present unowned font matching active outside theme must NOT reapply
  await $.command.run({ ...RUN, args: 'phosphor-amber' })
  await $.command.run({ ...RUN, args: 'fonts install phosphor-amber' })
  const mdaSkip = await $.command.run({ ...RUN, args: 'fonts install phosphor-amber' })
  expect(mdaSkip.exitCode).toBeUndefined()
  expect(mdaSkip.text).toContain('already present 1 (pxplus-ibm-mda)')
  expect(mdaSkip.text).not.toContain('re-applied')
  await $.command.run({ ...RUN, args: 'ms-dos' })

  // Install all -> installs remaining bundled fonts without overwriting pre-existing user MDA file
  const allInst = await $.command.run({ ...RUN, args: 'fonts install all' })
  expect(allInst.exitCode).toBeUndefined()
  expect(files.get(preExistingMda)).toBe('USER_CUSTOM_MDA')
  expect(preExistingHkcu.has('PxPlus IBM MDA (TrueType)')).toBe(true)
  expect(createdHkcu.has('PxPlus IBM VGA 9x16 (TrueType)')).toBe(true)

  // Uninstall -> removes only Themmey-owned fonts & HKCU entries, keeps pre-existing MDA, re-applies MS-DOS with fallback
  const uninst = await $.command.run({ ...RUN, args: 'fonts uninstall' })
  expect(uninst.exitCode).toBeUndefined()
  expect(files.has('C:/local/Microsoft/Windows/Fonts/PxPlus_IBM_VGA_9x16.ttf')).toBe(false)
  expect(files.has(fontManifestPath(HOME))).toBe(false)
  expect(files.get(preExistingMda)).toBe('USER_CUSTOM_MDA')
  expect(preExistingHkcu.has('PxPlus IBM MDA (TrueType)')).toBe(true)
  expect(createdHkcu.has('PxPlus IBM VGA 9x16 (TrueType)')).toBe(false)
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Lucida Console')

  // Reset restores windowsFont = true after --no-font
  await $.command.run({ ...RUN, args: '--no-font' })
  const offStatus = await $.command.run({ ...RUN, args: 'fonts status' })
  expect(offStatus.text).toContain('Retro fonts: off')
  const resetRes = await $.command.run({ ...RUN, args: 'fonts reset' })
  expect(resetRes.exitCode).toBeUndefined()
  const onStatus = await $.command.run({ ...RUN, args: 'fonts status' })
  expect(onStatus.text).toContain('Retro fonts: on')
})

test('fonts uninstall manifest failure still refreshes outside terminal and late cold scans cannot poison post-install cache', async ($, on) => {
  const { files, log } = mockFontInstallerWorld(on)
  mock.clock(on)
  let scanStarted!: () => void
  const scanStartedP = new Promise<void>(resolve => { scanStarted = resolve })
  let releaseDelayedScan!: () => void
  let holdNextScan = false
  on('fs.list', async (_$, e) => {
    const entries: Array<{ name: string; kind: 'file' }> = []
    for (const b of BUNDLED_FONTS) {
      if (files.has(`${e.path}/${b.fileName}`)) entries.push({ name: b.fileName, kind: 'file' })
    }
    if (holdNextScan && norm(e.path) === norm('C:/local/Microsoft/Windows/Fonts')) {
      holdNextScan = false
      scanStarted()
      await new Promise<void>(resolve => { releaseDelayedScan = resolve })
      return { value: [] }
    }
    return { value: entries as never }
  })
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(WT, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback), font: { face: 'JetBrains Mono', size: 10 } }] },
  }))
  await $.session.start(START)

  // Fence test: pause an initial fs.list scan while fonts install ms-dos completes, then release empty scan results.
  holdNextScan = true
  const pendingOpen = $.command.run({ ...RUN, args: '' })
  await scanStartedP
  await $.command.run({ ...RUN, args: 'fonts install ms-dos' })
  releaseDelayedScan()
  await pendingOpen
  const ui = await $.ui.mount({ ...pane, component: 'Pane', surface: 'desktop', props: paneProps(30) })
  await ui.press({ key: 'tab-os' })
  await ui.press({ key: 'search' })
  await ui.input({ key: 'query', text: 'ms-dos', kind: 'change' })
  expect(await ui.find({ type: 'Text', text: 'Missing font: PxPlus IBM VGA 9x16' })).toBeUndefined()
  await ui.unmount()

  // Uninstall manifest failure (EACCES) after deleting PxPlus_IBM_VGA_9x16.ttf still refreshes WT off the deleted font.
  await $.command.run({ ...RUN, args: 'ms-dos' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('PxPlus IBM VGA 9x16')
  log.removeFail = p => {
    if (norm(p) === norm(fontManifestPath(HOME))) throw new Error('EACCES removing manifest')
  }
  const failedUninstall = await $.command.run({ ...RUN, args: 'fonts uninstall' })
  expect(failedUninstall.exitCode).toBe(1)
  expect(files.has('C:/local/Microsoft/Windows/Fonts/PxPlus_IBM_VGA_9x16.ttf')).toBe(false)
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Lucida Console')
})

test('arrow navigation, pane render, and quiet try-on share one in-flight scan without blocking on cold cache', async ($, on) => {
  const { files } = mockFontInstallerWorld(on)
  const clock = mock.clock(on)
  let listCalls = 0
  let holdNextScan = false
  let scanStarted!: () => void
  const scanStartedP = new Promise<void>(resolve => { scanStarted = resolve })
  let releaseDelayedScan!: () => void
  on('fs.list', async (_$, e) => {
    if (norm(e.path) === norm('C:/local/Microsoft/Windows/Fonts')) {
      listCalls++
      if (holdNextScan) {
        holdNextScan = false
        scanStarted()
        await new Promise<void>(resolve => { releaseDelayedScan = resolve })
      }
    }
    const entries: Array<{ name: string; kind: 'file' }> = []
    for (const b of BUNDLED_FONTS) {
      if (files.has(`${e.path}/${b.fileName}`)) entries.push({ name: b.fileName, kind: 'file' })
    }
    return { value: entries as never }
  })
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(WT, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback), font: { face: 'JetBrains Mono', size: 10 } }] },
  }))
  await $.session.start(START)
  await $.command.run({ ...RUN, args: '' })
  const termUi = await mount($, 30)
  await termUi.press({ key: 'tab-os' })
  await clock.advance(TRY_ON_MS)
  await drained()

  // 1) Exercise pickerKey (arrow-key hook) directly via keyWorld with a held cold scan:
  // two Down arrow presses + quiet live try-on timer complete immediately on 1 shared scan,
  // updating WT colorScheme BEFORE the held scan is released.
  let kwCalls = 0
  let kwStarted!: () => void
  const kwStartedP = new Promise<void>(resolve => { kwStarted = resolve })
  let kwRelease!: () => void
  const kw = keyWorld(undefined, {
    onList: async path => {
      if (norm(path) === norm('C:/local/Microsoft/Windows/Fonts')) {
        kwCalls++
        if (kwCalls === 1) {
          kwStarted()
          await new Promise<void>(resolve => { kwRelease = resolve })
        }
      }
      return []
    },
  })
  invalidateFontInventoryCache()
  kw.state.set('tab', 'os')
  kw.state.set('highlight', 'campbell')
  kw.state.set('current', 'campbell')
  await kw.key('down')
  await kwStartedP
  await kw.key('down')
  expect(kw.state.get('highlight')).not.toBe('campbell')
  expect(kwCalls).toBe(1)
  kw.written.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  kw.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  kw.written.set(WT, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback), font: { face: 'JetBrains Mono', size: 10 } }] },
  }))
  await kw.timers[kw.timers.length - 1]!()
  await idle()
  expect(kwCalls).toBe(1)
  expect(JSON.parse(kw.written.get(WT)!).profiles.list[0].colorScheme).not.toBe(scheme(fallback))
  kwRelease()
  await idle()

  // 2) Clear picker inventory in the plugin runtime and hold the next cold scan:
  // scroll navigation, cold pane render, and quiet try-on stay unblocked on 1 shared scan.
  const prevScheme = JSON.parse(files.get(WT)!).profiles.list[0].colorScheme
  holdNextScan = true
  listCalls = 0
  await $.command.run({ ...RUN, args: 'fonts reset' })
  await termUi.unmount()
  await $.ui.scroll({ ...pane, offset: 1, by: 1, bodyRows: 30, contentRows: 40, pointer: { column: 4, row: 8 }, origin: person })
  await scanStartedP
  await $.ui.scroll({ ...pane, offset: 2, by: 1, bodyRows: 30, contentRows: 40, pointer: { column: 4, row: 8 }, origin: person })
  expect(listCalls).toBe(1)
  await clock.advance(TRY_ON_MS)
  await drained()
  expect(listCalls).toBe(1)
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).not.toBe(prevScheme)
  const coldUi = await mount($, 30)
  expect(listCalls).toBe(1)
  expect(await coldUi.find({ type: 'Text', text: /^Missing font:/ })).toBeUndefined()
  releaseDelayedScan()
  await drained()
  expect(await coldUi.find({ type: 'Text', text: /^Missing font:/ })).toBeDefined()
  await coldUi.unmount()
})

test('queued fonts install and uninstall reapplies never cancel a newer picker try-on', async ($, on) => {
  const { files, log } = mockFontInstallerWorld(on)
  const clock = mock.clock(on)
  on('fs.list', async (_$, e) => {
    const entries: Array<{ name: string; kind: 'file' }> = []
    for (const b of BUNDLED_FONTS) {
      if (files.has(`${e.path}/${b.fileName}`)) entries.push({ name: b.fileName, kind: 'file' })
    }
    return { value: entries as never }
  })
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(WT, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback), font: { face: 'JetBrains Mono', size: 10 } }] },
  }))
  await $.session.start(START)

  // 1) fonts install ms-dos overlaps with scrolling down to a newer OS theme: WT must finish on the newer theme.
  await $.command.run({ ...RUN, args: 'ms-dos' })
  const msDosScheme = JSON.parse(files.get(WT)!).profiles.list[0].colorScheme
  await $.command.run({ ...RUN, args: '' })
  const ui1 = await mount($, 30)
  let releaseInstall!: () => void
  log.slow = { path: 'C:/local/Microsoft/Windows/Fonts/PxPlus_IBM_VGA8.ttf', done: new Promise<void>(r => { releaseInstall = r }) }
  const instP = $.command.run({ ...RUN, args: 'fonts install ms-dos' })
  await clock.advance(1)
  await $.ui.scroll({ ...pane, offset: 1, by: 1, bodyRows: 30, contentRows: 40, pointer: { column: 4, row: 8 }, origin: person })
  releaseInstall()
  log.slow = undefined
  expect((await instP).exitCode).toBeUndefined()
  await clock.advance(TRY_ON_MS)
  await drained()
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).not.toBe(msDosScheme)
  await ui1.unmount()

  // 2) fonts uninstall overlaps with scrolling down from ms-dos to a newer OS theme: WT must finish on the newer theme.
  await $.command.run({ ...RUN, args: 'ms-dos' })
  await $.command.run({ ...RUN, args: '' })
  const ui2 = await mount($, 30)
  let releaseUninstall!: () => void
  log.slow = { path: 'C:/local/Microsoft/Windows/Fonts/PxPlus_IBM_VGA8.ttf', done: new Promise<void>(r => { releaseUninstall = r }) }
  const uninstP = $.command.run({ ...RUN, args: 'fonts uninstall' })
  await clock.advance(1)
  await $.ui.scroll({ ...pane, offset: 1, by: 1, bodyRows: 30, contentRows: 40, pointer: { column: 4, row: 8 }, origin: person })
  releaseUninstall()
  log.slow = undefined
  expect((await uninstP).exitCode).toBeUndefined()
  await clock.advance(TRY_ON_MS)
  await drained()
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).not.toBe(msDosScheme)
  await ui2.unmount()
})

test('cold font scan completion refreshes the active quiet try-on only while its try-on remains current', async ($, on) => {
  const mdaPath = 'C:/local/Microsoft/Windows/Fonts/PxPlus_IBM_MDA.ttf'
  let pauseNextWinFontGet = false
  let winFontGetPaused!: () => void
  const winFontGetPausedP = new Promise<void>(resolve => { winFontGetPaused = resolve })
  let releaseWinFontGet!: () => void
  let pauseNextCurrentRead = false
  let currentReadPaused!: () => void
  const currentReadPausedP = new Promise<void>(resolve => { currentReadPaused = resolve })
  let releaseCurrentRead!: () => void
  const appliedFontWrites: unknown[] = []
  on('state.get', async (_$, e, next) => {
    if (pauseNextCurrentRead && e.key === 'current' && files.get(WT)?.includes('PxPlus IBM MDA')) {
      pauseNextCurrentRead = false
      currentReadPaused()
      await new Promise<void>(resolve => { releaseCurrentRead = resolve })
    }
    return next(e)
  })
  on('state.set', async (_$, e, next) => {
    if (e.key === 'appliedFont') appliedFontWrites.push(e.value)
    return next(e)
  })
  const { files, log } = mockFontInstallerWorld(on, {
    installedFiles: new Set([mdaPath]),
    onStoreGet: async key => {
      if (pauseNextWinFontGet && key === 'windowsFont') {
        pauseNextWinFontGet = false
        winFontGetPaused()
        await new Promise<void>(resolve => { releaseWinFontGet = resolve })
      }
    },
  })
  files.set(mdaPath, 'TTF_BYTES:PxPlus_IBM_MDA.ttf')
  const clock = mock.clock(on)
  let listCalls = 0
  let holdNextScan = false
  let scanStarted!: () => void
  let scanStartedP = new Promise<void>(resolve => { scanStarted = resolve })
  let releaseDelayedScan!: () => void
  on('fs.list', async (_$, e) => {
    if (norm(e.path) === norm('C:/local/Microsoft/Windows/Fonts')) {
      listCalls++
      if (holdNextScan) {
        holdNextScan = false
        scanStarted()
        await new Promise<void>(resolve => { releaseDelayedScan = resolve })
      }
    }
    const entries: Array<{ name: string; kind: 'file' }> = []
    for (const b of BUNDLED_FONTS) {
      if (files.has(`${e.path}/${b.fileName}`)) entries.push({ name: b.fileName, kind: 'file' })
    }
    return { value: entries as never }
  })
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(WT, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback), font: { face: 'JetBrains Mono', size: 10 } }] },
  }))
  await $.session.start(START)

  // 1) Scroll/search to Phosphor Amber while cold scan is held -> WT initially gets Lucida Console fallback,
  // then upgrades to PxPlus IBM MDA automatically once the held scan completes for the still-current try-on.
  await $.command.run({ ...RUN, args: 'campbell' })
  log.asked.length = 0
  await $.command.run({ ...RUN, args: '' })
  const ui1 = await $.ui.mount({ ...pane, component: 'Pane', surface: 'desktop', props: paneProps(30) })
  await $.command.run({ ...RUN, args: 'fonts reset' })
  listCalls = 0
  holdNextScan = true
  await ui1.press({ key: 'search' })
  await ui1.input({ key: 'query', text: 'phosphor-amber', kind: 'change' })
  await scanStartedP
  await clock.advance(TRY_ON_MS)
  await drained()
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe('Themmey Phosphor Amber')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Lucida Console')
  releaseDelayedScan()
  await drained()
  expect(listCalls).toBe(1)
  expect(log.asked).toEqual([])
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe('Themmey Phosphor Amber')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('PxPlus IBM MDA')
  await ui1.unmount()

  // 1b) Narrowing/broadening search while highlight stays unchanged (phosphor-amber -> phosphor)
  // preserves the pending cold-scan refresh and still upgrades to PxPlus IBM MDA.
  await $.command.run({ ...RUN, args: 'campbell' })
  await $.command.run({ ...RUN, args: '' })
  const ui1b = await $.ui.mount({ ...pane, component: 'Pane', surface: 'desktop', props: paneProps(30) })
  await $.command.run({ ...RUN, args: 'fonts reset' })
  scanStartedP = new Promise<void>(resolve => { scanStarted = resolve })
  holdNextScan = true
  await ui1b.press({ key: 'search' })
  await ui1b.input({ key: 'query', text: 'phosphor-amber', kind: 'change' })
  await scanStartedP
  await clock.advance(TRY_ON_MS)
  await drained()
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Lucida Console')
  await ui1b.input({ key: 'query', text: 'phosphor', kind: 'change' })
  releaseDelayedScan()
  await clock.advance(TRY_ON_MS)
  await drained()
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe('Themmey Phosphor Amber')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('PxPlus IBM MDA')
  await ui1b.unmount()

  // 2) Moving highlight away before the held scan completes suppresses the stale Phosphor Amber reapply.
  await $.command.run({ ...RUN, args: 'campbell' })
  await $.command.run({ ...RUN, args: '' })
  const ui2 = await $.ui.mount({ ...pane, component: 'Pane', surface: 'desktop', props: paneProps(30) })
  await $.command.run({ ...RUN, args: 'fonts reset' })
  scanStartedP = new Promise<void>(resolve => { scanStarted = resolve })
  holdNextScan = true
  await ui2.press({ key: 'search' })
  await ui2.input({ key: 'query', text: 'phosphor-amber', kind: 'change' })
  await scanStartedP
  await clock.advance(TRY_ON_MS)
  await drained()
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Lucida Console')
  await ui2.input({ key: 'query', text: 'ms-dos', kind: 'change' })
  await clock.advance(TRY_ON_MS)
  await drained()
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe('Themmey MS-DOS')
  releaseDelayedScan()
  await drained()
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe('Themmey MS-DOS')
  await ui2.unmount()

  // 3) Superseding the try-on AFTER the queued refresh entered queue(...) and suspended at store.get('windowsFont')
  // still aborts before applyOutside and never writes PxPlus IBM MDA.
  await $.command.run({ ...RUN, args: 'campbell' })
  await $.command.run({ ...RUN, args: '' })
  const ui3 = await $.ui.mount({ ...pane, component: 'Pane', surface: 'desktop', props: paneProps(30) })
  await $.command.run({ ...RUN, args: 'fonts reset' })
  scanStartedP = new Promise<void>(resolve => { scanStarted = resolve })
  holdNextScan = true
  await ui3.press({ key: 'search' })
  await ui3.input({ key: 'query', text: 'phosphor-amber', kind: 'change' })
  await scanStartedP
  await clock.advance(TRY_ON_MS)
  await drained()
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Lucida Console')
  pauseNextWinFontGet = true
  releaseDelayedScan()
  await winFontGetPausedP
  await ui3.input({ key: 'query', text: 'ms-dos', kind: 'change' })
  releaseWinFontGet()
  await drained()
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe('Themmey Phosphor Amber')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Lucida Console')
  await clock.advance(TRY_ON_MS)
  await drained()
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).toBe('Themmey MS-DOS')
  await ui3.unmount()

  // 4) Superseding the try-on AFTER applyOutside finished inside queue(...) while paused at read($, current)
  // suppresses the stale appliedFont write.
  await $.command.run({ ...RUN, args: 'campbell' })
  await $.command.run({ ...RUN, args: '' })
  const ui4 = await $.ui.mount({ ...pane, component: 'Pane', surface: 'desktop', props: paneProps(30) })
  await $.command.run({ ...RUN, args: 'fonts reset' })
  scanStartedP = new Promise<void>(resolve => { scanStarted = resolve })
  holdNextScan = true
  await ui4.press({ key: 'search' })
  await ui4.input({ key: 'query', text: 'phosphor-amber', kind: 'change' })
  await scanStartedP
  await clock.advance(TRY_ON_MS)
  await drained()
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Lucida Console')
  pauseNextCurrentRead = true
  releaseDelayedScan()
  await currentReadPausedP
  appliedFontWrites.length = 0
  await ui4.input({ key: 'query', text: '', kind: 'change' })
  await ui4.press({ key: 'tab-dark' })
  releaseCurrentRead()
  await drained()
  expect(appliedFontWrites).toEqual([])
  await clock.advance(TRY_ON_MS)
  await drained()
  expect(JSON.parse(files.get(WT)!).profiles.list[0].colorScheme).not.toBe('Themmey Phosphor Amber')
  expect(appliedFontWrites).toEqual([false])
  await ui4.unmount()
})

test('cold scan completing mid-lookup during quiet try-on uses resolved font without falling back', async ($, on) => {
  invalidateFontInventoryCache()
  const macHome = '/Users/macprobe'
  const vsSettings = `${macHome}/Library/Application Support/Code/User/settings.json`
  const mdaPath = `${macHome}/Library/Fonts/PxPlus_IBM_MDA.ttf`
  const { files, log } = world(on, { HOME: macHome }, undefined, undefined, false)
  const clock = mock.clock(on)
  let listCalls = 0
  let holdNextScan = false
  let scanStarted!: () => void
  const scanStartedP = new Promise<void>(resolve => { scanStarted = resolve })
  let releaseDelayedScan!: () => void
  on('fs.list', async (_$, e) => {
    if (e.path.replace(/\\/g, '/').endsWith('/Users/macprobe/Library/Fonts')) {
      listCalls++
      if (holdNextScan) {
        holdNextScan = false
        scanStarted()
        await new Promise<void>(resolve => { releaseDelayedScan = resolve })
      }
    }
    const entries: Array<{ name: string; kind: 'file' }> = []
    for (const b of BUNDLED_FONTS) {
      if (files.has(`${e.path}/${b.fileName}`)) entries.push({ name: b.fileName, kind: 'file' })
    }
    return { value: entries as never }
  })
  files.set(`${macHome}/.claude/settings.json`, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(`${macHome}/.claude/themes/themmey.json`, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(`${macHome}/Library/Application Support/.keep`, '')
  files.set(mdaPath, 'TTF_BYTES:PxPlus_IBM_MDA.ttf')
  files.set(vsSettings, JSON.stringify({ 'workbench.colorTheme': 'Default', 'terminal.integrated.fontFamily': 'JetBrains Mono' }, null, 2))
  await $.session.start({ cwd: macHome, surface: 'terminal', isInteractive: true })
  await $.command.run({ ...RUN, args: '' })
  const ui = await $.ui.mount({ ...pane, component: 'Pane', surface: 'desktop', props: paneProps(30) })
  await $.command.run({ ...RUN, args: 'fonts reset' })
  listCalls = 0
  holdNextScan = true
  await ui.press({ key: 'tab-os' })
  await ui.press({ key: 'search' })
  await ui.input({ key: 'query', text: 'phosphor-amber', kind: 'change' })
  await scanStartedP
  log.onExists = async p => {
    if (p.replace(/\\/g, '/').endsWith('/Users/macprobe/Library/Application Support')) {
      log.onExists = undefined
      releaseDelayedScan()
      await Promise.resolve()
      await Promise.resolve()
    }
  }
  await clock.advance(TRY_ON_MS)
  await drained()
  expect(listCalls).toBe(1)
  expect(JSON.parse(files.get(vsSettings)!)['terminal.integrated.fontFamily']).toBe('PxPlus IBM MDA')
  await ui.unmount()
})

test('Orca offline SQLite sync, running deferral, DirectWrite render.json, and non-clobbering rollback', async ($, on) => {
  const orcaAppDir = 'E:/Portable/Orca'
  const orcaCliExe = `${orcaAppDir}/resources/bin/orca.exe`
  const fakeStandaloneShim = 'C:/fake-orca-shims/orca.exe'
  const notionDir = 'C:/Apps/Notion'
  const orcaRender = `${orcaAppDir}/render.json`
  const orcaData = 'C:/roaming/orca'
  const orcaIndex = `${orcaData}/orca-profile-index.json`
  const orcaDbPath = `${orcaData}/profiles/local-default/profile-state.db`
  const retroStateFile = `${HOME}/.claude/themmey/retro-state.json`
  const installedFiles = new Set<string>([
    norm('C:/local/Microsoft/Windows/Fonts/BigBlueTermPlusNerdFontMono-Regular.ttf'),
    norm('C:/Windows/Fonts/CascadiaMono.ttf'),
    norm(`${notionDir}/Notion.exe`),
    norm(`${notionDir}/resources/app.asar`),
    norm(fakeStandaloneShim),
    norm(`${orcaAppDir}/Orca.exe`),
    norm(`${orcaAppDir}/resources/app.asar`),
    norm(`${orcaAppDir}/dwrite.dll`),
    norm(orcaCliExe),
  ])
  const bundledSync = (path: string) =>
    norm(path).endsWith(norm('/orca-settings/sync-orca.mjs')) ||
    norm(path).endsWith(norm('/orca-sync/orca-plugin.json')) ||
    norm(path).endsWith(norm('/orca-sync/src/worker.mjs'))
  const { files } = world(
    on,
    {
      APPDATA: 'C:/roaming',
      LOCALAPPDATA: 'C:/local',
      PATH: `${notionDir};C:/fake-orca-shims;${orcaAppDir}/resources/bin`,
      ORCA_USER_DATA: orcaData,
    },
    path => installedFiles.has(norm(path)) || (!norm(path).startsWith(norm(HOME)) && bundledSync(path)),
    path => (!norm(path).startsWith(norm(HOME)) && bundledSync(path) ? `// bundled ${path}` : undefined),
  )
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(WT, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback), font: { face: 'JetBrains Mono', size: 9 } }] },
  }))
  files.set(orcaIndex, JSON.stringify({ schemaVersion: 1, activeProfileId: 'local-default', profiles: [{ id: 'local-default' }] }))

  let orcaRunning = false
  let busyOnWriteRace = false
  let revConflictOnWrite = false
  let flipRunningOnCommit = false
  let startAfterSqlCommit = false
  let failRead = false
  let badStatus: 'none' | 'exit1' | 'malformed' = 'none'
  let orcaRev = 100
  let orcaSettings: Record<string, unknown> = {
    theme: 'dark',
    terminalFontFamily: 'JetBrains Mono NL',
    terminalFontSize: 14,
    terminalFontWeight: 400,
    terminalFontWeightBold: 900,
    terminalLineHeight: 1,
    terminalLigatures: 'auto',
    terminalCursorStyle: 'block',
  }
  let orcaAppearance: string | undefined
  const liveRpcCalls: string[] = []
  const sqliteWrites: number[] = []

  on('process.run', async (_$, event) => {
    const argv = event.argv
    if (argv[0] === 'node' && norm(argv[1]!).endsWith(norm('/.claude/themmey/sync-orca.mjs'))) {
      if (argv.includes('--read')) {
        if (failRead) {
          return {
            value: {
              exitCode: 0,
              stdout: JSON.stringify({ ok: false, reason: 'invalid-profile-index' }),
              stderr: '',
              isStdoutTruncated: false,
              isStderrTruncated: false,
            },
          }
        }
        return {
          value: {
            exitCode: 0,
            stdout: JSON.stringify({
              ok: true,
              busy: orcaRunning,
              profileId: 'local-default',
              dbPath: orcaDbPath,
              revision: orcaRev,
              docRevision: orcaRev,
              settingsJson: JSON.stringify(orcaSettings),
              ...(orcaAppearance !== undefined ? { appearanceJson: orcaAppearance } : {}),
            }),
            stderr: '',
            isStdoutTruncated: false,
            isStderrTruncated: false,
          },
        }
      }
      if (argv.includes('--write')) {
        const pfIdx = argv.indexOf('--payload-file')
        const req = JSON.parse(files.get(argv[pfIdx + 1]!)!) as {
          expectedRevision: number
          settingsJson: string
          appearanceJson?: string
        }
        if (orcaRunning || busyOnWriteRace || revConflictOnWrite || req.expectedRevision !== orcaRev) {
          return {
            value: {
              exitCode: 0,
              stdout: JSON.stringify({
                ok: false,
                reason: orcaRunning || busyOnWriteRace ? 'busy' : 'revision-conflict',
              }),
              stderr: '',
              isStdoutTruncated: false,
              isStderrTruncated: false,
            },
          }
        }
        orcaSettings = JSON.parse(req.settingsJson) as Record<string, unknown>
        orcaAppearance = req.appearanceJson
        orcaRev++
        sqliteWrites.push(orcaRev)
        if (flipRunningOnCommit) startAfterSqlCommit = true
        return {
          value: {
            exitCode: 0,
            stdout: JSON.stringify({ ok: true, revision: orcaRev }),
            stderr: '',
            isStdoutTruncated: false,
            isStderrTruncated: false,
          },
        }
      }
    }
    if (norm(argv[0]!) === norm(orcaCliExe) && argv[1] === 'status') {
      if (badStatus === 'exit1') {
        return { value: { exitCode: 1, stdout: '', stderr: 'status error', isStdoutTruncated: false, isStderrTruncated: false } }
      }
      if (badStatus === 'malformed') {
        return { value: { exitCode: 0, stdout: '{}', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
      }
      const runningNow = orcaRunning || startAfterSqlCommit
      return {
        value: {
          exitCode: 0,
          stdout: JSON.stringify({ id: 'local-status', ok: true, result: { app: { running: runningNow } } }),
          stderr: '',
          isStdoutTruncated: false,
          isStderrTruncated: false,
        },
      }
    }
    if ((norm(argv[0]!) === norm(orcaCliExe) || norm(argv[0]!) === norm(fakeStandaloneShim)) && argv[1] === 'plugin') {
      liveRpcCalls.push(JSON.parse(argv[7]!).name)
      return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    return { value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })

  await $.session.start(START)

  // 1) Stopped Orca + QBasic with v0.7.0's default retro fonts: writes SQLite offline, creates Orca render.json, skips redundant live plugin dev request.
  const out1 = await $.command.run({ ...RUN, args: 'qbasic' })
  expect(out1.text).toContain('Orca terminal theme')
  expect(sqliteWrites).toHaveLength(1)
  expect(liveRpcCalls).toEqual([])
  expect(orcaSettings).toMatchObject({
    terminalFontFamily: 'BigBlueTermPlus Nerd Font Mono',
    terminalFontSize: 12,
    terminalFontWeight: 400,
    terminalFontWeightBold: 400,
    terminalLineHeight: 1,
    terminalLigatures: 'off',
    terminalCursorStyle: 'underline',
    codeFontSmoothing: 'native',
  })
  expect(JSON.parse(orcaAppearance!).dark).toBeDefined()
  expect(JSON.parse(files.get(orcaRender)!)).toEqual({ antialiasingMode: 'aliased', font: 'BigBlueTermPlus Nerd Font Mono' })

  // 2) Running Orca + Campbell --font: live RPC updates colors while SQLite and render.json stay in lockstep until Orca closes.
  orcaRunning = true
  const out2 = await $.command.run({ ...RUN, args: 'campbell --font' })
  expect(out2.text).toContain('Orca font/spacing queued for when Orca is closed')
  expect(sqliteWrites).toHaveLength(1)
  expect(liveRpcCalls).toEqual(['Campbell'])
  expect(orcaSettings.terminalFontFamily).toBe('BigBlueTermPlus Nerd Font Mono')
  expect(JSON.parse(files.get(orcaRender)!)).toEqual({ antialiasingMode: 'aliased', font: 'BigBlueTermPlus Nerd Font Mono' })
  const retroMid = JSON.parse(files.get(retroStateFile)!)
  const midOrcaSlot = retroMid.orca[norm(orcaDbPath)] ?? retroMid.orca[orcaDbPath]
  expect(midOrcaSlot.terminalFontFamily.original).toBe('JetBrains Mono NL')

  // 3) Stopped Orca + non-OS --no-font: restores Orca SQLite originals and resets render.json to cleartype.
  orcaRunning = false
  await $.command.run({ ...RUN, args: `${fallback.slug} --no-font` })
  expect(sqliteWrites).toHaveLength(2)
  expect(orcaSettings).toMatchObject({
    terminalFontFamily: 'JetBrains Mono NL',
    terminalFontSize: 14,
    terminalFontWeightBold: 900,
    terminalLineHeight: 1,
    terminalLigatures: 'auto',
    terminalCursorStyle: 'block',
  })
  expect(Object.hasOwn(orcaSettings, 'codeFontSmoothing')).toBe(false)
  expect(JSON.parse(files.get(orcaRender)!)).toEqual({ antialiasingMode: 'cleartype' })
  const retroEnd = JSON.parse(files.get(retroStateFile)!)
  expect(retroEnd.orca).toBeUndefined()
  expect(retroEnd.orcaRender).toBeUndefined()

  // 4) Startup race: Orca starts between --read (busy:false) and --write (busy:true); render.json stays cleartype and live RPC runs.
  busyOnWriteRace = true
  const outRace = await $.command.run({ ...RUN, args: 'qbasic --font' })
  busyOnWriteRace = false
  expect(outRace.text).toContain('Orca font/spacing queued for when Orca is closed')
  expect(liveRpcCalls).toEqual(['Campbell', 'QBasic'])
  expect(JSON.parse(files.get(orcaRender)!)).toEqual({ antialiasingMode: 'cleartype' })
  expect(JSON.parse(files.get(retroStateFile)!).orcaRender).toBeUndefined()

  // 5) Revision-conflict on --write also blocks render.json so SQLite and DirectWrite never split.
  revConflictOnWrite = true
  const outConflict = await $.command.run({ ...RUN, args: 'qbasic --font' })
  revConflictOnWrite = false
  expect(outConflict.text).toContain('Orca skipped (revision-conflict)')
  expect(JSON.parse(files.get(orcaRender)!)).toEqual({ antialiasingMode: 'cleartype' })
  expect(JSON.parse(files.get(retroStateFile)!).orcaRender).toBeUndefined()

  // 6) Post-commit startup race: SQLite commits cleanly, then Orca starts before render.json write; render.json aborts!
  flipRunningOnCommit = true
  startAfterSqlCommit = false
  await $.command.run({ ...RUN, args: 'qbasic --font' })
  flipRunningOnCommit = false
  startAfterSqlCommit = false
  expect(sqliteWrites).toHaveLength(3)
  expect(JSON.parse(files.get(orcaRender)!)).toEqual({ antialiasingMode: 'cleartype' })
  expect(JSON.parse(files.get(retroStateFile)!).orcaRender).toBeUndefined()

  // 7) Failed offline --read blocks render.json even when status reports stopped.
  failRead = true
  await $.command.run({ ...RUN, args: 'qbasic --font' })
  failRead = false
  expect(sqliteWrites).toHaveLength(3)
  expect(JSON.parse(files.get(orcaRender)!)).toEqual({ antialiasingMode: 'cleartype' })
  expect(JSON.parse(files.get(retroStateFile)!).orcaRender).toBeUndefined()

  // 8) Failing or malformed orca status --json blocks both offline SQLite and render.json writes.
  for (const mode of ['exit1', 'malformed'] as const) {
    badStatus = mode
    const outUnknown = await $.command.run({ ...RUN, args: 'qbasic --font' })
    badStatus = 'none'
    expect(outUnknown.text).toContain('Orca skipped (status unavailable)')
    expect(sqliteWrites).toHaveLength(3)
    expect(JSON.parse(files.get(orcaRender)!)).toEqual({ antialiasingMode: 'cleartype' })
    expect(JSON.parse(files.get(retroStateFile)!).orcaRender).toBeUndefined()
  }
})

test('invalid ORCA_APP_DIR override without Orca resources is ignored and never writes render.json', async ($, on) => {
  const notionDir = 'C:/Apps/Notion'
  const installedFiles = new Set<string>([
    norm('C:/local/Microsoft/Windows/Fonts/BigBlueTermPlusNerdFontMono-Regular.ttf'),
    norm(`${notionDir}/Notion.exe`),
    norm(`${notionDir}/resources/app.asar`),
    norm('C:/fake-orca-shims/orca.exe'),
  ])
  const { files } = world(
    on,
    {
      APPDATA: 'C:/roaming',
      LOCALAPPDATA: 'C:/local',
      ORCA_APP_DIR: notionDir,
      PATH: 'C:/fake-orca-shims',
    },
    path => installedFiles.has(norm(path)),
  )
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  await $.session.start(START)
  await $.command.run({ ...RUN, args: 'qbasic --font' })
  expect(files.has(`${notionDir}/render.json`)).toBe(false)
})

test('missing Orca profile DB leaves render.json untouched and ORCA_USER_DATA_PATH overrides APPDATA', async ($, on) => {
  const orcaAppDir = 'E:/Portable/Orca'
  const customData = 'D:/CustomOrcaData'
  const installedFiles = new Set<string>([
    norm('C:/local/Microsoft/Windows/Fonts/BigBlueTermPlusNerdFontMono-Regular.ttf'),
    norm(`${orcaAppDir}/Orca.exe`),
    norm(`${orcaAppDir}/resources/app.asar`),
    norm(`${orcaAppDir}/resources/bin/orca.exe`),
    norm(`${orcaAppDir}/dwrite.dll`),
  ])
  const bundledSync = (path: string) => norm(path).endsWith(norm('/orca-settings/sync-orca.mjs'))
  const { files } = world(
    on,
    {
      APPDATA: 'C:/roaming',
      LOCALAPPDATA: 'C:/local',
      ORCA_USER_DATA_PATH: customData,
      PATH: `${orcaAppDir}/resources/bin`,
    },
    path => installedFiles.has(norm(path)) || (!norm(path).startsWith(norm(HOME)) && bundledSync(path)),
    path => (!norm(path).startsWith(norm(HOME)) && bundledSync(path) ? '// bundled sync-orca\n' : undefined),
  )
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(`${orcaAppDir}/render.json`, JSON.stringify({ antialiasingMode: 'cleartype' }))
  const seenUserData: string[] = []
  on('process.run', async (_$, event) => {
    if (norm(event.argv[0]!) === norm(`${orcaAppDir}/resources/bin/orca.exe`) && event.argv[1] === 'status') {
      return { value: { exitCode: 0, stdout: JSON.stringify({ id: 'local-status', ok: true, result: { app: { running: false } } }), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    const idx = event.argv.indexOf('--user-data')
    if (idx >= 0) seenUserData.push(event.argv[idx + 1]!)
    return { value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  // Because no profile DB exists under customData, render.json must NOT be touched even when status reports stopped.
  await $.session.start(START)
  await $.command.run({ ...RUN, args: 'qbasic --font' })
  expect(JSON.parse(files.get(`${orcaAppDir}/render.json`)!)).toEqual({ antialiasingMode: 'cleartype' })

  // When a DB exists under ORCA_USER_DATA_PATH, sync-orca.mjs is invoked against customData rather than APPDATA/orca.
  files.set(`${customData}/orca-profile-index.json`, JSON.stringify({ schemaVersion: 1, activeProfileId: 'local-default', profiles: [{ id: 'local-default' }] }))
  await $.command.run({ ...RUN, args: 'qbasic --font' })
  expect(seenUserData).toEqual([customData])
})

test('fonts install mirrors bundled fonts into Herdr fonts/ for live terminal loading and uninstall removes owned copies', async ($, on) => {
  const { files } = mockFontInstallerWorld(on)
  const herdrDir = `${HOME}/.config/herdr-app`
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(`${herdrDir}/settings.json`, JSON.stringify({ font: 'JetBrains Mono', ui_font: 'Geist' }, null, 2))
  // Simulate a font already provided by the Themmey Herdr mod (should not be duplicated) and a pre-existing user font (must not be clobbered or deleted).
  files.set(`${herdrDir}/mods/themmey/fonts/Glass_TTY_VT220.ttf`, 'MOD_VT220')
  files.set(`${herdrDir}/fonts/3270-Regular.ttf`, 'USER_3270')
  await $.session.start(START)

  const instAmiga = await $.command.run({ ...RUN, args: 'fonts install amiga-workbench' })
  expect(instAmiga.exitCode).toBeUndefined()
  expect(files.get(`${herdrDir}/fonts/topaz_unicode_ks13_regular.ttf`)).toBe('TTF_BYTES:topaz_unicode_ks13_regular.ttf')

  const instVt = await $.command.run({ ...RUN, args: 'fonts install dec-vt220' })
  expect(instVt.exitCode).toBeUndefined()
  expect(files.has(`${herdrDir}/fonts/Glass_TTY_VT220.ttf`)).toBe(false)

  const inst3270 = await $.command.run({ ...RUN, args: 'fonts install ibm-3270' })
  expect(inst3270.exitCode).toBeUndefined()
  expect(files.get(`${herdrDir}/fonts/3270-Regular.ttf`)).toBe('USER_3270')

  const uninst = await $.command.run({ ...RUN, args: 'fonts uninstall' })
  expect(uninst.exitCode).toBeUndefined()
  expect(files.has(`${herdrDir}/fonts/topaz_unicode_ks13_regular.ttf`)).toBe(false)
  expect(files.get(`${herdrDir}/fonts/3270-Regular.ttf`)).toBe('USER_3270')
})

test('follow skips repeated applies when stale Codex theme has no version even if config.toml is versioned, and converges when theme is absent and config is versionless', async ($, on) => {
  const { files, log } = world(on)
  on('prompt.submit', async (_$, e) => ({ text: e.text }))
  const codexConfig = `${HOME}/.codex/config.toml`
  const codexTheme = `${HOME}/.codex/themes/themmey.tmTheme`
  const initialConfig = 'model = "gpt-6.3-astra"\n\n[tui]\ntheme = "catppuccin-mocha"\n'
  const versions = new Map<string, number | undefined>([
    [norm(codexConfig), 1],
    [norm(codexTheme), undefined],
  ])
  let statCalls = 0
  on('fs.stat', async (_$, e) => {
    statCalls++
    const key = norm(e.path)
    const text = files.get(e.path)
    if (text === undefined) throw new Error(`ENOENT ${e.path}`)
    const version = versions.get(key)
    return { value: { kind: 'file' as const, size: text.length, mtimeMs: 0, isLink: false, ...(version !== undefined ? { version } : {}) } }
  })
  files.set(SETTINGS, JSON.stringify({ theme: preferenceOf(fallback) }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  await $.session.start(START)
  // Align live accent file first by syncing once without Codex present.
  await $.prompt.submit(typed('prime accent'))

  // Case 1: existing stale generated themmey.tmTheme has no version, config.toml has version 1 and needs update.
  // Because syncCodex returns early on versionless stale theme before touching config.toml, follow() must not loop.
  files.set(codexConfig, initialConfig)
  files.set(codexTheme, toCodexTheme(nearby))
  const writes: string[] = []
  log.writeFail = path => { writes.push(norm(path)) }
  statCalls = 0
  await $.prompt.submit(typed('mixed version prompt 1'))
  await $.prompt.submit(typed('mixed version prompt 2'))
  expect(writes).toEqual([])
  expect(files.get(codexConfig)).toBe(initialConfig)
  expect(files.get(codexTheme)).toBe(toCodexTheme(nearby))
  expect(statCalls).toBeLessThanOrEqual(4)

  // Case 2: absent themmey.tmTheme + versionless config.toml -> creates themmey.tmTheme once via { ifVersion: 0 }, then settles on prompt 2.
  files.delete(codexTheme)
  versions.set(norm(codexConfig), undefined)
  writes.length = 0
  statCalls = 0
  await $.prompt.submit(typed('absent theme prompt 1'))
  expect(files.get(codexTheme)).toBe(toCodexTheme(fallback))
  expect(files.get(codexConfig)).toBe(initialConfig)
  expect(writes.filter(p => p === norm(codexTheme))).toHaveLength(1)
  expect(writes.filter(p => p === norm(codexConfig))).toHaveLength(0)

  writes.length = 0
  statCalls = 0
  await $.prompt.submit(typed('absent theme prompt 2'))
  expect(writes).toEqual([])
  expect(statCalls).toBe(1)
})

test('MCode follow converges when a theme slot or settings lacks a host version', async ($, on) => {
  const { files, log } = world(on)
  on('prompt.submit', async (_$, e) => ({ text: e.text }))
  const dir = `${HOME}/.minimax/tui`
  const settings = `${dir}/tui-settings.json`
  const dark = `${dir}/themes/themmey-dark.json`
  const light = `${dir}/themes/themmey-light.json`
  const initial = '{"theme":"minimax/light"}'
  let settingsVersion: number | undefined = 1
  on('fs.stat', async (_$, e) => {
    const content = files.get(e.path)
    if (content === undefined) throw new Error(`ENOENT ${e.path}`)
    const version = norm(e.path) === norm(settings) ? settingsVersion : undefined
    return { value: { kind: 'file' as const, size: content.length, mtimeMs: 0, isLink: false, version } }
  })
  files.set(SETTINGS, JSON.stringify({ theme: preferenceOf(fallback) }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  await $.session.start(START)
  await $.prompt.submit(typed('prime accent'))
  files.set(settings, initial)
  files.set(dark, formatMcodeTheme(nearby, 'dark'))
  const writes: string[] = []
  log.writeFail = path => { writes.push(norm(path)) }
  await $.prompt.submit(typed('versionless stale dark'))
  await $.prompt.submit(typed('still blocked on dark'))
  expect(writes).toEqual([])
  expect(files.get(dark)).toBe(formatMcodeTheme(nearby, 'dark'))

  // Mixed-slot preflight: missing dark + stale versionless light must NOT partially write dark and leave a mixed palette.
  files.delete(dark)
  files.set(light, formatMcodeTheme(nearby, 'light'))
  writes.length = 0
  await $.prompt.submit(typed('mixed missing dark + versionless light'))
  await $.prompt.submit(typed('mixed still settled'))
  expect(writes).toEqual([])
  expect(files.has(dark)).toBe(false)
  expect(files.get(light)).toBe(formatMcodeTheme(nearby, 'light'))
  expect(files.get(settings)).toBe(initial)

  files.delete(light)
  settingsVersion = undefined
  await $.prompt.submit(typed('create both absent slots'))
  expect(files.get(dark)).toBe(formatMcodeTheme(fallback, 'dark'))
  expect(files.get(light)).toBe(formatMcodeTheme(fallback, 'light'))
  expect(files.get(settings)).toBe(initial)
  expect(writes.filter(p => p === norm(dark))).toHaveLength(1)
  expect(writes.filter(p => p === norm(light))).toHaveLength(1)
  writes.length = 0
  await $.prompt.submit(typed('settled with versionless settings'))
  expect(writes).toEqual([])
})

test('MCode sync guards concurrent legacy ownership, legacy settings race, and retry backups', async ($, on) => {
  const dir = `${HOME}/.minimax`
  const settings = `${dir}/tui/tui-settings.json`
  const legacySettings = `${dir}/tui-settings.json`
  const dark = `${dir}/tui/themes/themmey-dark.json`
  const light = `${dir}/tui/themes/themmey-light.json`
  const legacyTheme = `${dir}/tui/themes/themmey.json`
  const versions = new Map<string, number>([[norm(settings), 1], [norm(legacySettings), 1]])
  let failFirstSettingsCas = false
  let failLightSlotCas = false
  let throwLightSlotWrite = false
  let mutateDarkBeforeRollbackRemove = false
  let throwOnSettingsRemove = false
  let throwOnSettingsRevertWrite = false
  let injectLegacyCustomOnDarkWrite = false
  let injectLegacyStaleGeneratedOnDarkWrite = false
  let injectDarkStaleGeneratedOnLightWrite = false
  let injectCustomOnSettingsWrite: string | undefined
  let injectLateLegacyOnSettingsWrite = false
  let failLegacyRead = false
  let mutateLegacySettingsOnRead = false
  let legacyReadCount = 0
  let filesRef!: Files

  const wrappedOn = ((event: string, ...rest: unknown[]) => {
    const handler = rest.at(-1) as (engine: EngineInterface, payload: any) => Promise<any>
    if (event === 'fs.read') {
      return (on as any)(event, ...rest.slice(0, -1), async (eng: EngineInterface, e: { path: string }) => {
        if (failLegacyRead && norm(e.path) === norm(legacySettings)) {
          throw new Error('EBUSY sharing violation')
        }
        const res = await handler(eng, e)
        if (mutateLegacySettingsOnRead && norm(e.path) === norm(legacySettings)) {
          legacyReadCount++
          if (legacyReadCount === 1) {
            filesRef.set(legacySettings, '{"theme":"my-custom","tuiMode":"fullscreen"}')
            versions.set(norm(legacySettings), 2)
          }
        }
        return res
      })
    }
    if (event === 'fs.remove') {
      return (on as any)(event, ...rest.slice(0, -1), async (eng: EngineInterface, e: { path: string; ifVersion?: number }) => {
        if (throwOnSettingsRemove && norm(e.path) === norm(settings)) {
          throw new Error('EBUSY remove failed')
        }
        if (mutateDarkBeforeRollbackRemove && norm(e.path) === norm(dark)) {
          mutateDarkBeforeRollbackRemove = false
          filesRef.set(dark, '{"name":"themmey","custom":"user-edit"}')
          versions.set(norm(dark), (versions.get(norm(dark)) ?? 1) + 1)
        }
        if (e.ifVersion !== undefined) {
          const curVer = versions.get(norm(e.path))
          if (!filesRef.has(e.path) || curVer !== e.ifVersion) {
            return { value: { isDeleted: false } }
          }
        }
        await handler(eng, e)
        versions.delete(norm(e.path))
        return { value: { isDeleted: true } }
      })
    }
    if (event === 'fs.write') {
      return (on as any)(event, ...rest.slice(0, -1), async (eng: EngineInterface, e: { path: string; text?: string; ifVersion?: number }) => {
        if (injectLegacyCustomOnDarkWrite && norm(e.path) === norm(dark)) {
          filesRef.set(legacyTheme, '{"name":"themmey","custom":true}')
        }
        if (injectLegacyStaleGeneratedOnDarkWrite && norm(e.path) === norm(dark)) {
          filesRef.set(legacyTheme, formatMcodeTheme(fallback, 'dark'))
          versions.set(norm(legacyTheme), 1)
        }
        if (injectDarkStaleGeneratedOnLightWrite && norm(e.path) === norm(light)) {
          filesRef.set(dark, formatMcodeTheme(fallback, 'dark'))
          versions.set(norm(dark), (versions.get(norm(dark)) ?? 1) + 1)
        }
        if (throwOnSettingsRevertWrite && norm(e.path) === norm(settings) && e.text === '{"theme":"minimax/light","tuiMode":"fullscreen"}') {
          throwOnSettingsRevertWrite = false
          throw new Error('EBUSY revert write failed')
        }
        if (throwLightSlotWrite && norm(e.path) === norm(light)) {
          throwLightSlotWrite = false
          throw new Error('EBUSY sharing violation')
        }
        if (failLightSlotCas && norm(e.path) === norm(light)) {
          failLightSlotCas = false
          return { value: { isSet: false, version: (versions.get(norm(light)) ?? 1) + 1 } }
        }
        if (failFirstSettingsCas && norm(e.path) === norm(settings)) {
          failFirstSettingsCas = false
          filesRef.set(settings, '{"theme":"minimax/dark","tuiMode":"regular"}')
          versions.set(norm(settings), 2)
          return { value: { isSet: false, version: 2 } }
        }
        if (e.ifVersion !== undefined && e.ifVersion > 0) {
          const curVer = versions.get(norm(e.path)) ?? 1
          if (!filesRef.has(e.path) || curVer !== e.ifVersion) {
            return { value: { isSet: false, version: curVer } }
          }
        }
        const res = await handler(eng, e)
        if (res?.value?.isSet === false) return res
        const nextVer = (versions.get(norm(e.path)) ?? 0) + 1
        versions.set(norm(e.path), nextVer)
        if (injectCustomOnSettingsWrite && norm(e.path) === norm(settings)) {
          const target = injectCustomOnSettingsWrite
          injectCustomOnSettingsWrite = undefined
          filesRef.set(target, '{"name":"themmey","custom":true}')
        }
        if (injectLateLegacyOnSettingsWrite && norm(e.path) === norm(settings)) {
          injectLateLegacyOnSettingsWrite = false
          filesRef.set(legacySettings, '{"theme":"my-custom","tuiMode":"fullscreen"}')
          versions.set(norm(legacySettings), 1)
        }
        if (e.ifVersion !== undefined) return { value: { isSet: true, version: nextVer } }
        return res
      })
    }
    return (on as any)(event, ...rest)
  }) as On

  const { files } = world(wrappedOn)
  filesRef = files
  on('fs.stat', async (_$, e) => {
    const content = files.get(e.path)
    if (content === undefined) throw new Error(`ENOENT ${e.path}`)
    return { value: { kind: 'file' as const, size: content.length, mtimeMs: 0, isLink: false, version: versions.get(norm(e.path)) ?? 1 } }
  })
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  await $.session.start(START)

  // 1. Concurrent custom themmey.json injected during dark write must stop tui-settings.json from switching to "themmey".
  files.set(settings, '{"theme":"minimax/light","tuiMode":"fullscreen"}')
  injectLegacyCustomOnDarkWrite = true
  const r1 = await $.command.run({ ...RUN, args: nearby.slug })
  injectLegacyCustomOnDarkWrite = false
  expect(r1.text).toContain('custom themmey theme created concurrently')
  expect(files.get(settings)).toBe('{"theme":"minimax/light","tuiMode":"fullscreen"}')
  files.delete(legacyTheme)

  // 2. Concurrent tui-settings.json edit during first CAS attempt must back up BOTH the initial and retry-replaced versions.
  files.set(settings, '{"theme":"minimax/light","tuiMode":"fullscreen"}')
  failFirstSettingsCas = true
  const r2 = await $.command.run({ ...RUN, args: pick.slug })
  expect(r2.text).toMatch(/MCode theme(?=[;)])/)
  expect(JSON.parse(files.get(settings)!)).toEqual({ theme: 'themmey', tuiMode: 'regular' })
  const mcodeBackups = [...files.keys()].filter(k => k.includes('\\backups\\settings\\mcode\\tui-settings.'))
  const backupBodies = mcodeBackups.map(k => files.get(k))
  expect(backupBodies).toContain('{"theme":"minimax/light","tuiMode":"fullscreen"}')
  expect(backupBodies).toContain('{"theme":"minimax/dark","tuiMode":"regular"}')

  // 3. Concurrent legacy tui-settings.json edit to custom theme during migration must not create modern settings from stale data.
  files.delete(settings)
  files.set(legacySettings, '{"theme":"minimax/light","tuiMode":"fullscreen"}')
  versions.set(norm(legacySettings), 1)
  mutateLegacySettingsOnRead = true
  legacyReadCount = 0
  await $.command.run({ ...RUN, args: nearby.slug })
  mutateLegacySettingsOnRead = false
  expect(files.has(settings)).toBe(false)

  // 4. Later-slot CAS failure rolls back earlier written dark slot so MCode never ends on a split palette.
  files.set(settings, '{"theme":"themmey","tuiMode":"fullscreen"}')
  files.set(dark, formatMcodeTheme(pick, 'dark'))
  files.set(light, formatMcodeTheme(pick, 'light'))
  failLightSlotCas = true
  await $.command.run({ ...RUN, args: nearby.slug })
  expect(files.get(dark)).toBe(formatMcodeTheme(pick, 'dark'))
  expect(files.get(light)).toBe(formatMcodeTheme(pick, 'light'))

  // 5. Custom theme created at exact settings write boundary reverts tui-settings.json for all 3 theme filenames.
  for (const target of [legacyTheme, dark, light]) {
    files.delete(legacyTheme)
    files.set(dark, formatMcodeTheme(pick, 'dark'))
    files.set(light, formatMcodeTheme(pick, 'light'))
    files.set(settings, '{"theme":"minimax/light","tuiMode":"fullscreen"}')
    injectCustomOnSettingsWrite = target
    await $.command.run({ ...RUN, args: nearby.slug })
    expect(files.get(settings)).toBe('{"theme":"minimax/light","tuiMode":"fullscreen"}')
  }
  files.delete(legacyTheme)
  files.set(dark, formatMcodeTheme(pick, 'dark'))
  files.set(light, formatMcodeTheme(pick, 'light'))

  // 6. Unreadable existing legacy tui-settings.json (sharing violation) skips migration instead of synthesizing {}.
  files.delete(settings)
  files.set(legacySettings, '{"theme":"my-custom","tuiMode":"fullscreen"}')
  failLegacyRead = true
  await $.command.run({ ...RUN, args: nearby.slug })
  failLegacyRead = false
  expect(files.has(settings)).toBe(false)

  // 7. Late-created legacy tui-settings.json appearing at settings write boundary reverts and respects custom choice.
  files.delete(settings)
  files.delete(legacySettings)
  files.set(`${dir}/config.yaml`, 'logLevel: info\n')
  injectLateLegacyOnSettingsWrite = true
  await $.command.run({ ...RUN, args: pick.slug })
  expect(files.has(settings)).toBe(false)

  // 8. Thrown error (EBUSY) on later light-slot write rolls back earlier dark slot cleanly.
  files.set(settings, '{"theme":"themmey","tuiMode":"fullscreen"}')
  files.set(dark, formatMcodeTheme(pick, 'dark'))
  files.set(light, formatMcodeTheme(pick, 'light'))
  versions.set(norm(dark), 1)
  versions.set(norm(light), 1)
  throwLightSlotWrite = true
  await $.command.run({ ...RUN, args: nearby.slug })
  expect(files.get(dark)).toBe(formatMcodeTheme(pick, 'dark'))
  expect(files.get(light)).toBe(formatMcodeTheme(pick, 'light'))

  // 9. Version-guarded rollback removal of newly created dark slot preserves an intervening user edit and surfaces incomplete rollback.
  files.delete(dark)
  files.set(light, formatMcodeTheme(pick, 'light'))
  versions.delete(norm(dark))
  versions.set(norm(light), 1)
  failLightSlotCas = true
  mutateDarkBeforeRollbackRemove = true
  const r9 = await $.command.run({ ...RUN, args: nearby.slug })
  expect(files.get(dark)).toBe('{"name":"themmey","custom":"user-edit"}')
  expect(r9.text).toContain('rollback incomplete')

  // 10. Failed migration rollback (remove throws) aborts with conflict note instead of retrying and reporting success.
  files.delete(settings)
  files.delete(legacySettings)
  files.set(dark, formatMcodeTheme(pick, 'dark'))
  files.set(light, formatMcodeTheme(pick, 'light'))
  versions.set(norm(dark), 1)
  versions.set(norm(light), 1)
  injectLateLegacyOnSettingsWrite = true
  throwOnSettingsRemove = true
  const r10 = await $.command.run({ ...RUN, args: pick.slug })
  throwOnSettingsRemove = false
  expect(r10.text).toContain('legacy migration conflicted, rollback failed')

  // 11. Late older generated legacy themmey.json injected during dark write aborts tui-settings.json switch (no shadowing).
  files.delete(legacyTheme)
  files.set(settings, '{"theme":"minimax/light","tuiMode":"fullscreen"}')
  versions.set(norm(settings), 1)
  files.set(dark, formatMcodeTheme(pick, 'dark'))
  files.set(light, formatMcodeTheme(pick, 'light'))
  versions.set(norm(dark), 1)
  versions.set(norm(light), 1)
  injectLegacyStaleGeneratedOnDarkWrite = true
  await $.command.run({ ...RUN, args: nearby.slug })
  injectLegacyStaleGeneratedOnDarkWrite = false
  expect(files.get(settings)).toBe('{"theme":"minimax/light","tuiMode":"fullscreen"}')
  files.delete(legacyTheme)

  // 12. Modern slot diverged to another valid generated palette during light write aborts settings switch.
  files.set(settings, '{"theme":"minimax/light","tuiMode":"fullscreen"}')
  versions.set(norm(settings), 1)
  files.set(dark, formatMcodeTheme(pick, 'dark'))
  files.set(light, formatMcodeTheme(pick, 'light'))
  versions.set(norm(dark), 1)
  versions.set(norm(light), 1)
  injectDarkStaleGeneratedOnLightWrite = true
  await $.command.run({ ...RUN, args: nearby.slug })
  injectDarkStaleGeneratedOnLightWrite = false
  expect(files.get(settings)).toBe('{"theme":"minimax/light","tuiMode":"fullscreen"}')

  // 13. Failed post-write ownership rollback surfaces rollback failure instead of claiming skipped.
  files.set(settings, '{"theme":"minimax/light","tuiMode":"fullscreen"}')
  versions.set(norm(settings), 1)
  files.set(dark, formatMcodeTheme(pick, 'dark'))
  files.set(light, formatMcodeTheme(pick, 'light'))
  versions.set(norm(dark), 1)
  versions.set(norm(light), 1)
  injectCustomOnSettingsWrite = legacyTheme
  throwOnSettingsRevertWrite = true
  const r13 = await $.command.run({ ...RUN, args: nearby.slug })
  throwOnSettingsRevertWrite = false
  expect(r13.text).toContain('custom or stale theme conflicted, rollback failed')
  files.delete(legacyTheme)
})

test('native Claude picker font toggle and Esc font-only cancel skip Codex and MCode sync', async () => {
  const keys = keyWorld()
  const cmd = list.find(t => t.slug === 'command-prompt')!
  const codexConfig = `${HOME}/.codex/config.toml`
  const codexTheme = `${HOME}/.codex/themes/themmey.tmTheme`
  const mcodeSettings = `${HOME}/.minimax/tui/tui-settings.json`
  const mcodeDark = `${HOME}/.minimax/tui/themes/themmey-dark.json`
  const mcodeLight = `${HOME}/.minimax/tui/themes/themmey-light.json`
  keys.store.set('windowsFont', { value: false, version: 1 })
  keys.state.set('current', cmd.slug)
  keys.state.set('outside', cmd.slug)
  keys.state.set('appliedFont', false)
  keys.written.set(SETTINGS, JSON.stringify({ theme: LIVE }))
  keys.written.set(LIVE_FILE, JSON.stringify(toLiveTheme(cmd)))
  keys.written.set(WT, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(cmd) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(cmd), cursorShape: 'bar', font: { face: 'JetBrains Mono', size: 9 } }] },
  }))
  keys.written.set(codexConfig, '[tui]\ntheme = "catppuccin-mocha"\n')
  keys.written.set(mcodeSettings, '{"theme":"minimax/light","tuiMode":"fullscreen"}')
  await keys.open()
  await keys.key('t')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(JSON.parse(keys.written.get(WT)!).profiles.list[0].font.face).toBe('Lucida Console')
  expect(keys.written.has(codexTheme)).toBe(false)
  expect(keys.written.has(mcodeDark)).toBe(false)
  expect(keys.written.has(mcodeLight)).toBe(false)
  // Canceling the font-only toggle with Esc restores WT font without writing Codex, MCode, or agy files.
  const agySettings = `${HOME}/.gemini/antigravity-cli/settings.json`
  const agyTheme = `${HOME}/.gemini/antigravity-cli/themes/themmey.json`
  keys.written.set(agySettings, '{"colorScheme":"terminal"}')
  await keys.key('escape')
  await keys.timers[keys.timers.length - 1]!()
  await idle()
  expect(JSON.parse(keys.written.get(WT)!).profiles.list[0].font.face).toBe('JetBrains Mono')
  expect(keys.written.has(codexTheme)).toBe(false)
  expect(keys.written.has(mcodeDark)).toBe(false)
  expect(keys.written.has(mcodeLight)).toBe(false)
  expect(keys.written.has(agyTheme)).toBe(false)
  expect(keys.written.get(codexConfig)).toBe('[tui]\ntheme = "catppuccin-mocha"\n')
  expect(keys.written.get(mcodeSettings)).toBe('{"theme":"minimax/light","tuiMode":"fullscreen"}')
  expect(keys.written.get(agySettings)).toBe('{"colorScheme":"terminal"}')
})

test('agy sync guards <1.6.0 versions, upgrades legacy v1 themmey.json, preserves custom themes, and handles CAS races', async ($, on) => {
  const agyExe = 'C:/bin/agy.exe'
  const pathAgy = `${HOME}/.gemini/bin/agy.exe`
  const agySettings = `${HOME}/.gemini/antigravity-cli/settings.json`
  const agyTheme = `${HOME}/.gemini/antigravity-cli/themes/themmey.json`
  const versions = new Map<string, number>([[norm(agySettings), 1]])
  let agyVerOutput = '1.5.30\n'
  let failFirstSettingsCas = false
  let injectCustomOnSettingsWrite = false
  let filesRef!: Files

  const wrappedOn = ((event: string, ...rest: unknown[]) => {
    const handler = rest.at(-1) as (engine: EngineInterface, payload: any) => Promise<any>
    if (event === 'fs.write') {
      return (on as any)(event, ...rest.slice(0, -1), async (eng: EngineInterface, e: { path: string; text?: string; ifVersion?: number }) => {
        if (failFirstSettingsCas && norm(e.path) === norm(agySettings)) {
          failFirstSettingsCas = false
          filesRef.set(agySettings, '{"colorScheme":"terminal","model":"new-model"}')
          versions.set(norm(agySettings), 2)
          return { value: { isSet: false, version: 2 } }
        }
        if (e.ifVersion !== undefined && e.ifVersion > 0) {
          const curVer = versions.get(norm(e.path)) ?? 1
          if (!filesRef.has(e.path) || curVer !== e.ifVersion) {
            return { value: { isSet: false, version: curVer } }
          }
        }
        const res = await handler(eng, e)
        if (res?.value?.isSet === false) return res
        const nextVer = (versions.get(norm(e.path)) ?? 0) + 1
        versions.set(norm(e.path), nextVer)
        if (injectCustomOnSettingsWrite && norm(e.path) === norm(agySettings)) {
          injectCustomOnSettingsWrite = false
          filesRef.set(agyTheme, '{"name":"themmey","custom":true}')
          versions.set(norm(agyTheme), (versions.get(norm(agyTheme)) ?? 1) + 1)
        }
        if (e.ifVersion !== undefined) return { value: { isSet: true, version: nextVer } }
        return res
      })
    }
    return (on as any)(event, ...rest)
  }) as On

  const fromPlugin = (path: string) => !norm(path).startsWith(norm(HOME)) && norm(path).endsWith('\\agy-statusline\\statusline.mjs')
  const { files } = world(wrappedOn, { AGY_CLI: agyExe }, fromPlugin, path => (fromPlugin(path) ? '// bundled agy statusline\n' : undefined))
  const agyScript = `${HOME}/.claude/themmey/agy-statusline.mjs`
  filesRef = files
  files.set(agyExe, 'exe')
  on('fs.stat', async (_$, e) => {
    const content = files.get(e.path)
    if (content === undefined) throw new Error(`ENOENT ${e.path}`)
    return { value: { kind: 'file' as const, size: content.length, mtimeMs: 0, isLink: false, version: versions.get(norm(e.path)) ?? 1 } }
  })
  on('process.run', async (_$, e) => {
    if (norm(e.argv[0]!) === norm(agyExe) && e.argv[1] === '--version') {
      return { value: { exitCode: 0, stdout: agyVerOutput, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (norm(e.argv[0]!) === norm(pathAgy) && e.argv[1] === '--version') {
      return { value: { exitCode: 0, stdout: '1.5.18\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    return { value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('prompt.submit', async (_$, e) => ({ text: e.text }))
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(agySettings, '{"colorScheme":"terminal"}')
  await $.session.start(START)

  // 1. agy 1.5.30: writes themes/themmey.json safely, refuses to set colorScheme: "themmey", repairs statusLine, and follow() stays settled.
  const rOld = await $.command.run({ ...RUN, args: nearby.slug })
  expect(rOld.text).toContain('upgrade agy to 1.6+')
  expect(files.get(agyTheme)).toBe(formatAgyTheme(nearby))
  expect(JSON.parse(files.get(agySettings)!)).toEqual({
    colorScheme: 'terminal',
    statusLine: { type: 'command', command: `node "${agyScript}"`, enabled: true },
  })
  files.set(SETTINGS, JSON.stringify({ theme: preferenceOf(nearby) }, null, 2))
  const beforeFollow = backups(files)
  await $.prompt.submit(typed('settled on 1.5.30'))
  expect(backups(files)).toBe(beforeFollow)
  expect(JSON.parse(files.get(agySettings)!).colorScheme).toBe('terminal')

  // 2. Upgrading agy to 1.6.1 immediately enables colorScheme: "themmey", and legacy v1 themmey.json upgrades seamlessly.
  agyVerOutput = '1.6.1\n'
  files.set(agyTheme, formatLegacyAgyTheme(nearby))
  versions.set(norm(agyTheme), 2)
  const rNew = await $.command.run({ ...RUN, args: pick.slug })
  expect(rNew.text).toContain('agy theme')
  expect(files.get(agyTheme)).toBe(formatAgyTheme(pick))
  expect(JSON.parse(files.get(agySettings)!).colorScheme).toBe('themmey')

  // 3. Hand-edited custom themmey.json is protected and stops settings.json from switching to "themmey".
  const customBody = '{"name":"themmey","paintScreen":true,"colors":{"bg":"#111111"}}\n'
  files.set(agyTheme, customBody)
  versions.set(norm(agyTheme), 3)
  files.set(agySettings, JSON.stringify({ colorScheme: 'terminal', statusLine: { type: 'command', command: `node "${agyScript}"`, enabled: true } }))
  versions.set(norm(agySettings), 3)
  const rCustom = await $.command.run({ ...RUN, args: nearby.slug })
  expect(rCustom.text).toContain('custom themmey.json')
  expect(files.get(agyTheme)).toBe(customBody)
  expect(JSON.parse(files.get(agySettings)!).colorScheme).toBe('terminal')

  // 4. Concurrent settings.json edit triggers CAS retry, preserves user edit ("model": "new-model"), and saves retry backup.
  files.set(agyTheme, formatAgyTheme(nearby))
  versions.set(norm(agyTheme), 4)
  files.set(agySettings, '{"colorScheme":"terminal","model":"old-model"}')
  versions.set(norm(agySettings), 1)
  failFirstSettingsCas = true
  await $.command.run({ ...RUN, args: pick.slug })
  expect(JSON.parse(files.get(agySettings)!)).toEqual({
    colorScheme: 'themmey',
    model: 'new-model',
    statusLine: { type: 'command', command: `node "${agyScript}"`, enabled: true },
  })
  const agyBakBodies = [...files.keys()]
    .filter(k => k.includes('\\backups\\settings\\agy\\settings.'))
    .map(k => files.get(k))
  expect(agyBakBodies).toContain('{"colorScheme":"terminal","model":"old-model"}')
  expect(agyBakBodies).toContain('{"colorScheme":"terminal","model":"new-model"}')

  // 5. Custom themmey.json injected across the settings.json write boundary reverts ONLY colorScheme while preserving the repaired statusLine.
  files.set(agyTheme, formatAgyTheme(pick))
  versions.set(norm(agyTheme), 5)
  files.set(agySettings, '{"colorScheme":"terminal"}')
  versions.set(norm(agySettings), 5)
  injectCustomOnSettingsWrite = true
  const rRace = await $.command.run({ ...RUN, args: nearby.slug })
  expect(rRace.text).toContain('custom themmey.json created concurrently')
  expect(JSON.parse(files.get(agySettings)!)).toEqual({
    colorScheme: 'terminal',
    statusLine: { type: 'command', command: `node "${agyScript}"`, enabled: true },
  })

  // 6. Unverifiable version (no discoverable agy executable, even if agy.version.json claims 1.6.1) fails closed on colorScheme while still updating themes/themmey.json and statusLine.
  files.delete(agyExe)
  files.set(`${HOME}/.gemini/bin/agy.version.json`, JSON.stringify({ version: '1.6.1' }))
  files.set(agyTheme, formatAgyTheme(pick))
  versions.set(norm(agyTheme), 6)
  files.set(agySettings, '{"colorScheme":"terminal"}')
  versions.set(norm(agySettings), 6)
  const rUnknown = await $.command.run({ ...RUN, args: nearby.slug })
  expect(rUnknown.text).toContain('agy version unverified, colorScheme unchanged')
  expect(files.get(agyTheme)).toBe(formatAgyTheme(nearby))
  expect(JSON.parse(files.get(agySettings)!)).toEqual({
    colorScheme: 'terminal',
    statusLine: { type: 'command', command: `node "${agyScript}"`, enabled: true },
  })

  // 7. Missing AGY_CLI override falls through to PATH / ~/.gemini/bin discovery (does not bypass an outdated fallback binary).
  files.set(pathAgy, 'old-exe')
  const rFallback = await $.command.run({ ...RUN, args: pick.slug })
  expect(rFallback.text).toContain('upgrade agy to 1.6+')
  expect(JSON.parse(files.get(agySettings)!).colorScheme).toBe('terminal')
})

test('a picker key is answered before any engine call, so a busy try-on cannot leave the arrows dead', async () => {
  const picker = keyWorld()
  picker.state.set('current', fallback.slug)
  await picker.open()
  const start = picker.state.get('highlight')

  // Every engine call hangs, as while the module is busy: the answer comes all the same.
  let release = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  const get = picker.host.state.get
  picker.host.state.get = (async (...args: Parameters<typeof get>) => { await held; return get(...args) }) as typeof get
  expect(await picker.answer('down')).toEqual({})
  expect(await picker.answer('down')).toEqual({})
  expect(await picker.answer('up')).toEqual({})
  expect(picker.passed).toEqual([])
  expect(picker.state.get('highlight')).toBe(start)

  // The keys then do their work in the order they were pressed.
  release()
  await keysDone()
  expect(picker.state.get('highlight')).toBe(list[list.findIndex(t => t.slug === start) + 1]!.slug)
  await picker.key('escape')
  await picker.timers[picker.timers.length - 1]!()
  await idle()
})

test('keys pressed right after / go to the search, and keys right after Enter start no try-on', async () => {
  const picker = keyWorld()
  picker.state.set('current', fallback.slug)
  await picker.open()
  await Promise.all(['/', 'n', 'o', 'r', 'd'].map(key => picker.answer(key)))
  await keysDone()
  expect(picker.passed).toEqual([])
  expect(picker.state.get('query')).toBe('nord')
  expect(picker.state.get('highlight')).toBe('nord')

  await Promise.all(['return', 'down', 'down'].map(key => picker.answer(key)))
  await keysDone()
  expect(picker.closed).toEqual([PANE])
  expect(picker.state.get('highlight')).toBe('nord')
  await picker.timers[picker.timers.length - 1]!()
  await idle()
  expect(picker.state.get('current')).toBe('nord')
})

test('a late key keeps working through the engine that opened the pane, and does not move the focus ring', async () => {
  const picker = keyWorld()
  picker.state.set('current', fallback.slug)
  await picker.open()
  const start = picker.state.get('highlight')
  // Claude Code ends the `$` of a key it stopped waiting for.
  const ended = new Proxy({}, { get: () => { throw new Error('The operation was aborted.') } }) as EngineInterface
  await pickerKey(ended, { ...pane, key: 'down' }, async () => ({}))
  await keysDone()
  expect(picker.state.get('highlight')).toBe(list[list.findIndex(t => t.slug === start) + 1]!.slug)

  const moved: string[] = []
  const move = (kind: 'person' | 'plugin') =>
    ringMove({ component: 'Pane', requestId: PANE, element: 'tab-dark', origin: kind === 'person' ? { kind } : { kind, name: PLUGIN } }, async e => { moved.push(e.origin.kind); return {} })
  await picker.answer('down')
  await move('person')
  expect(moved).toEqual([])
  await move('plugin')
  expect(moved).toEqual(['plugin'])
  await keysDone()
  await picker.key('escape')
  await picker.timers[picker.timers.length - 1]!()
  await idle()
})
