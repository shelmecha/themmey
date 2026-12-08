import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { EngineInterface, On, UiKeyInput } from 'claude-code'
import { FLIP_NO, FLIP_QUESTION, FLIP_YES, idle, NO_HOME, openPicker, pickerKey, TRY_ON_MS } from './register'
import { DEFAULT_THEME, ordered, parseJsonc, preferenceOf, toAgyColors, toLiveTheme, toOrcaRequest, VSCODE_DARK_SCOPE } from './theme'

const list = ordered()
const fallback = DEFAULT_THEME
const nearby = list[list.indexOf(fallback) + 1]!
const pick = list[list.indexOf(fallback) + 3]!
const ansi = list.find(t => t.dark && t.ansi)!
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
    toasts: [] as string[], config: [] as unknown[], opened: [] as unknown[], closed: [] as string[], asked: [] as string[], answer: FLIP_YES,
    // A slow disk: a write to this path ends only when the test lets it.
    slow: undefined as { path: string; done: Promise<void> } | undefined,
    writeFail: undefined as ((path: string, text: string) => void) | undefined,
  }
  // Paths the engine keeps closed to a plugin's write.
  const sealed = new Set<string>()
  if (!customStore) mock.store(on)
  mock.env(on, windows ? { USERPROFILE: HOME, LOCALAPPDATA: 'C:/local', ...env } : env)
  // A path exists when it is a file, or a folder that holds one.
  on('fs.exists', async (_$, e) => ({
    value: files.has(e.path) || [...files.keys()].some(k => k.startsWith(`${normalize(e.path)}\\`)) || extraExists?.(e.path) === true,
  }))
  on('fs.read', async (_$, e) => {
    const text = files.get(e.path) ?? extraRead?.(e.path)
    if (text === undefined) throw new Error(`ENOENT ${e.path}`)
    return { value: text }
  })
  on('fs.write', async (_$, e) => {
    if (sealed.has(norm(e.path))) throw new Error('a Claude Code settings file is not for plugins')
    log.writeFail?.(e.path, e.text)
    if (log.slow && norm(log.slow.path) === norm(e.path)) await log.slow.done
    if ((e as { ifVersion?: number }).ifVersion === 0) {
      if (files.has(e.path)) return { value: { isSet: false, version: 0 } }
      files.set(e.path, e.text)
      return { value: { isSet: true, version: 1 } }
    }
    files.set(e.path, e.text)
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
  // The person's answer when a pick would turn the terminals between dark and light.
  on('tool.call', async (_$, e, next) => {
    if (e.tool !== 'AskUserQuestion') return next(e)
    const question = e.questions[0]!.question
    log.asked.push(question)
    return { result: { questions: e.questions, answers: { [question]: log.answer } } } as never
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
function keyWorld(store = new Map<string, { value: unknown; version: number }>()) {
  const state = new Map<string, unknown>([['highlight', fallback.slug], ['tab', 'dark']])
  const written = new Map<string, string>()
  const passed: string[] = []
  const closed: string[] = []
  const timers: (() => Promise<void>)[] = []
  let pause: { path: string; done: Promise<void> } | undefined
  const sealed = new Set<string>()
  const host = {
    state: {
      get: async ({ key }: { key: string }) => ({ value: state.get(key), version: 0 }),
      set: async ({ key }: { key: string }, value: unknown) => { state.set(key, value); return { isSet: true } },
    },
    store: {
      get: async (key: string, options?: unknown) =>
        options ? store.get(key) ?? { version: 0 } : store.get(key)?.value,
      set: async (key: string, value: unknown, { ifVersion }: { ifVersion: number }) => {
        if ((store.get(key)?.version ?? 0) !== ifVersion) return { isSet: false }
        store.set(key, { value, version: ifVersion + 1 })
        return { isSet: true }
      },
    },
    env: { get: async (key: string) => key === 'USERPROFILE' ? HOME : key === 'LOCALAPPDATA' ? 'C:/local' : undefined },
    fs: { exists: async (path: string) => written.has(path), read: async (path: string) => written.get(path),
      write: async (path: string, text: string) => {
        if (sealed.has(norm(path))) throw new Error(`sealed: ${path}`)
        if (pause && norm(pause.path) === norm(path)) await pause.done
        written.set(path, text)
      } },
    config: { set: async () => ({}) },
    ui: { invalidate: async () => {}, toast: () => {}, open: async () => ({ isPlaced: true }),
      close: async ({ id }: { id: string }) => { closed.push(id) } },
    clock: { after: (_ms: number, fn: () => Promise<void>) => { timers.push(fn) } },
  }
  const open = () => openPicker(host as unknown as EngineInterface)
  const key = (key: string, modifiers: Pick<UiKeyInput, 'shift' | 'ctrl' | 'meta'> = {}) =>
    pickerKey(host as unknown as EngineInterface, { ...pane, key, ...modifiers }, async e => { passed.push(e.key); return {} })
  return { key, open, state, store, passed, closed, written, timers, sealed, setPause: (path?: string, done?: Promise<void>) => { pause = path && done ? { path, done } : undefined } }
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
  await clock.advance(100)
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
  expect(state.get('tab')).toBe('windows')
  expect(list.find(t => t.slug === state.get('highlight'))?.windows).toBe(true)
  for (let i = 0; i < 4; i++) {
    await key('r')
    expect(list.find(t => t.slug === state.get('highlight'))?.windows).toBe(true)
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
  expect(state.get('tab')).toBe('windows')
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
  const { files } = world(on, {}, fromPlugin, path => (fromPlugin(path) ? '// bundled agy statusline\n' : undefined))
  const clock = mock.clock(on)
  on('prompt.submit', async (_$, e) => ({ text: e.text }))
  // Cover machines without ~/.claude/mods as well.
  files.delete(norm(`${HOME}/.claude/mods/other-mod/hooks.json`))
  const agySettings = `${HOME}/.gemini/antigravity-cli/settings.json`
  const agyScript = `${HOME}/.claude/themmey/agy-statusline.mjs`
  const agyColors = `${HOME}/.claude/themmey/agy-colors.json`
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  await $.session.start(START)

  // No agy settings.json yet: nothing written for agy.
  const withoutAgy = await $.command.run({ ...RUN, args: nearby.slug })
  expect(withoutAgy.text).not.toContain('agy')
  expect(files.has(agyColors)).toBe(false)

  // Public agy setup (no statusLine yet): copies script, writes colors and live theme, backs up and updates settings.json.
  const oldAgy = JSON.stringify({ model: 'm' }, null, 2)
  files.set(agySettings, oldAgy)
  const first = await $.command.run({ ...RUN, args: pick.slug })
  expect(first.text).toContain('agy status line')
  expect(files.get(agyScript)).toBe('// bundled agy statusline\n')
  expect(JSON.parse(files.get(agyColors)!)).toEqual(toAgyColors(pick))
  expect(JSON.parse(files.get(LIVE_FILE)!)).toEqual(toLiveTheme(pick))
  expect(JSON.parse(files.get(agySettings)!)).toEqual({
    model: 'm',
    statusLine: { type: 'command', command: `node "${agyScript}"`, enabled: true },
  })
  const agyBackups = () => [...files.keys()].filter(k => k.startsWith(norm(`${HOME}/.claude/backups/settings/agy/settings.json.`)))
  expect(agyBackups()).toHaveLength(1)
  expect(files.get(agyBackups()[0]!)).toBe(oldAgy)

  // Custom statusLine (e.g. statusline-doki.exe): settings.json is untouched while both color files still update.
  const customAgy = JSON.stringify({ statusLine: { type: 'command', command: `${HOME}/.gemini/antigravity-cli/statusline-doki.exe`, enabled: true } }, null, 2)
  files.set(agySettings, customAgy)
  const second = await $.command.run({ ...RUN, args: nearby.slug })
  expect(second.text).toContain('agy status line colors')
  expect(files.get(agySettings)).toBe(customAgy)
  expect(agyBackups()).toHaveLength(1)
  expect(JSON.parse(files.get(agyColors)!)).toEqual(toAgyColors(nearby))
  expect(JSON.parse(files.get(LIVE_FILE)!)).toEqual(toLiveTheme(nearby))

  // /theme follow: rewrites both ~/.claude/themes/themmey.json and agy-colors.json, and stays idempotent on later prompts.
  files.set(SETTINGS, JSON.stringify({ theme: preferenceOf(ansi) }, null, 2))
  await $.prompt.submit(typed('follow after /theme'))
  expect(JSON.parse(files.get(LIVE_FILE)!)).toEqual(toLiveTheme(ansi))
  expect(JSON.parse(files.get(agyColors)!)).toEqual(toAgyColors(ansi))
  const before = backups(files)
  await $.prompt.submit(typed('already in step'))
  expect(backups(files)).toBe(before)

  // Live try-on: resting on another dark card rewrites both themmey.json and agy-colors.json quietly.
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  await $.session.start(START)
  await $.command.run({ ...RUN, args: '' })
  const ui = await mount($)
  await $.ui.scroll({ ...pane, offset: 1, by: 1, bodyRows: 30, contentRows: 40, pointer: { column: 4, row: 8 }, origin: person })
  await clock.advance(500)
  const tried = list[list.indexOf(ansi) + 1]!
  expect(JSON.parse(files.get(LIVE_FILE)!)).toEqual(toLiveTheme(tried))
  expect(JSON.parse(files.get(agyColors)!)).toEqual(toAgyColors(tried))
  await ui.unmount()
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

  // Flipping from light to dark asks first.
  await $.command.run({ ...RUN, args: pick.slug })
  expect(log.asked).toEqual([FLIP_QUESTION])
  await ui.unmount()
})

test('Windows section opens on WINDOWS, uses retro prompt/chrome, and keeps fonts off until toggled via t or --font', async ($, on) => {
  const { files, sealed } = world(on)
  const clock = mock.clock(on)
  files.set(SETTINGS, JSON.stringify({ theme: LIVE }, null, 2))
  files.set(LIVE_FILE, JSON.stringify(toLiveTheme(fallback), null, 2) + '\n')
  files.set(WT, JSON.stringify({
    theme: 'dark',
    schemes: [{ name: scheme(fallback) }],
    profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', colorScheme: scheme(fallback), cursorShape: 'bar', font: { face: 'JetBrains Mono', size: 9 } }] },
  }))
  await $.session.start(START)

  // Apply Command Prompt without --font: WT gets vintage window chrome + cursor, user's font stays untouched.
  const winRun = await $.command.run({ ...RUN, args: 'command-prompt' })
  expect(winRun.text).toContain('Theme: Command Prompt')
  let wt = JSON.parse(files.get(WT)!)
  expect(wt.theme).toBe('Themmey Command Prompt')
  expect(wt.profiles.list[0].cursorShape).toBe('vintage')
  expect(wt.profiles.list[0].font.face).toBe('JetBrains Mono')

  // Opening picker while on Command Prompt opens directly on WINDOWS tab with C:\WINDOWS> prompt and font:off.
  await $.command.run({ ...RUN, args: '' })
  const ui = await mount($)
  expect(await ui.find({ type: 'Button', key: 'tab-windows' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'C:\\WINDOWS> claude' })).toBeDefined()
  expect((await ui.find({ type: 'Button', key: 'font' }))?.props.label).toBe('t font:off')
  // Clicking the footer font toggle enables optional retro font and schedules live try-on on Windows themes.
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

  // Sealed retro-state.json: applies theme colors without clobbering WT font, and unsealing allows retro font + clean restore.
  const retroStateFile = `${HOME}/.claude/themmey/retro-state.json`
  sealed.add(norm(retroStateFile))
  const degraded = await $.command.run({ ...RUN, args: 'command-prompt --font' })
  expect(degraded.exitCode).toBeUndefined()
  expect(degraded.text).toContain('Theme: Command Prompt')
  wt = JSON.parse(files.get(WT)!)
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

  // Toggling t (apply), then t + Esc WHILE the WT write is still in flight, still restores the original WT font.
  const keys = keyWorld()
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
  expect(keys.state.get('tab')).toBe('windows')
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

  // t is ignored outside WINDOWS tab, and Esc never reverts another session's windowsFont if t wasn't pressed.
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
  expect(JSON.parse(files.get(retroStateFile)!).vscode[vsSettings].applied).toBe('Lucida Console')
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
  expect(JSON.parse(files.get(herdrSettings)!).font).toBe('Consolas')
  expect(files.get(warpSettings)).toContain('font_name = "Consolas"')

  // Windows 3.1 -> Courier New + aliased
  await $.command.run({ ...RUN, args: 'windows-3-1 --font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Courier New')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].antialiasingMode).toBe('aliased')
  expect(JSON.parse(files.get(vsSettings)!)['terminal.integrated.fontFamily']).toBe('Courier New')
  expect(JSON.parse(files.get(herdrSettings)!).font).toBe('Courier New')
  expect(files.get(warpSettings)).toContain('font_name = "Courier New"')

  // MS-DOS & QBasic -> installed BigBlueTermPlus Nerd Font Mono + aliased across WT, Herdr, Warp, and VS Code
  await $.command.run({ ...RUN, args: 'ms-dos --font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('BigBlueTermPlus Nerd Font Mono')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].antialiasingMode).toBe('aliased')
  expect(JSON.parse(files.get(vsSettings)!)['terminal.integrated.fontFamily']).toBe('BigBlueTermPlus Nerd Font Mono')
  expect(JSON.parse(files.get(herdrSettings)!).font).toBe('BigBlueTermPlus Nerd Font Mono')
  expect(files.get(warpSettings)).toContain('font_name = "BigBlueTermPlus Nerd Font Mono"')

  await $.command.run({ ...RUN, args: 'qbasic --font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('BigBlueTermPlus Nerd Font Mono')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].antialiasingMode).toBe('aliased')

  // Phosphor Amber -> installed 3270 Nerd Font Mono + grayscale
  await $.command.run({ ...RUN, args: 'phosphor-amber --font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('3270 Nerd Font Mono')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].antialiasingMode).toBe('grayscale')
  expect(JSON.parse(files.get(vsSettings)!)['terminal.integrated.fontFamily']).toBe('3270 Nerd Font Mono')

  // Win10 fallback (consola.ttf present without CascadiaMono.ttf) -> WT gets Cascadia Mono, non-WT apps get Consolas
  await $.command.run({ ...RUN, args: 'campbell --font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Cascadia Mono')
  expect(JSON.parse(files.get(WT)!).profiles.list[0].antialiasingMode).toBe('cleartype')
  expect(JSON.parse(files.get(vsSettings)!)['terminal.integrated.fontFamily']).toBe('Consolas')
  expect(JSON.parse(files.get(herdrSettings)!).font).toBe('Consolas')
  expect(files.get(warpSettings)).toContain('font_name = "Consolas"')

  // PL-only Win10 (CascadiaMonoPL.ttf present without CascadiaMono.ttf) -> WT gets Cascadia Mono, non-WT apps get Cascadia Mono PL
  installedFiles.add(norm('C:/Windows/Fonts/CascadiaMonoPL.ttf'))
  await $.command.run({ ...RUN, args: 'campbell --font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Cascadia Mono')
  expect(JSON.parse(files.get(vsSettings)!)['terminal.integrated.fontFamily']).toBe('Cascadia Mono PL')
  expect(JSON.parse(files.get(herdrSettings)!).font).toBe('Cascadia Mono PL')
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

  // Switching back to a non-Windows theme restores all original fonts and clears retro-state.json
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
    intenseTextStyle: 'none',
    antialiasingMode: 'aliased',
  })

  // Command Prompt --font -> 1.05 line height in Herdr and '1.05' cellHeight in WT
  await $.command.run({ ...RUN, args: 'command-prompt --font' })
  expect(JSON.parse(files.get(herdrSettings)!)).toMatchObject({
    font: 'Lucida Console',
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
    font_size: 13.3333,
    font_weight: 400,
    font_weight_bold: 400,
    terminal_line_height: 1,
    terminal_cell_width: 1,
    font_ligatures: false,
  })
  expect(JSON.parse(files.get(WT)!).profiles.list[0]).toMatchObject({
    font: { face: 'Consolas', size: 10, weight: 'normal', cellHeight: '1.17', cellWidth: '1.0ch' },
    intenseTextStyle: 'none',
    antialiasingMode: 'cleartype',
  })

  // Campbell --font (Cascadia Mono, cleartype) -> 1.03 / '1.2' spacing + 600 bold weight + no intenseTextStyle: 'none'
  await $.command.run({ ...RUN, args: 'campbell --font' })
  expect(JSON.parse(files.get(herdrSettings)!)).toMatchObject({
    font: 'Consolas',
    font_size: 13.3333,
    font_weight: 400,
    font_weight_bold: 600,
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

  // Non-Windows theme restores render.json to cleartype (without font) and restores all settings.json and WT slots
  await $.command.run({ ...RUN, args: `${fallback.slug} --no-font` })
  expect(JSON.parse(files.get(herdrRender)!)).toEqual({ antialiasingMode: 'cleartype' })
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
  expect(JSON.parse(files.get(retroStateFile)!)).toEqual({})

  // Crash-recovery with absent render.json (!hadKey): if retro-state.json fails on final post-restore save after --no-font wrote cleartype, next qbasic --font recovers aliased cleanly.
  files.delete(norm(herdrRender))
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
  expect(JSON.parse(files.get(herdrRender)!)).toEqual({ antialiasingMode: 'cleartype' })
  expect(JSON.parse(files.get(retroStateFile)!).herdr[herdrSettings].antialiasingMode).toEqual({
    hadKey: false,
    applied: 'aliased',
    restoring: true,
  })
  await $.command.run({ ...RUN, args: 'qbasic --font' })
  expect(JSON.parse(files.get(herdrRender)!)).toEqual({ antialiasingMode: 'aliased', font: 'Lucida Console' })
  await $.command.run({ ...RUN, args: `${fallback.slug} --no-font` })
  expect(JSON.parse(files.get(retroStateFile)!)).toEqual({})

  // Without dwrite.dll or an existing render.json, no render.json is created
  installedFiles.delete(norm(shimDll))
  files.delete(norm(herdrRender))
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

  // 3) Retry PowerShell applies Consolas/cleartype cleanly without marking Lucida Console userOwned, then --no-font restores all originals.
  await $.command.run({ ...RUN, args: 'powershell --font' })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font.face).toBe('Consolas')
  expect(JSON.parse(files.get(herdrRender)!)).toEqual({ antialiasingMode: 'cleartype', font: 'Consolas' })
  await $.command.run({ ...RUN, args: `${fallback.slug} --no-font` })
  expect(JSON.parse(files.get(WT)!).profiles.list[0].font).toEqual({ face: 'JetBrains Mono', size: 10 })
  expect(JSON.parse(files.get(herdrRender)!)).toEqual({ antialiasingMode: 'cleartype' })
  expect(JSON.parse(files.get(retroStateFile)!)).toEqual({})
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
  otherWt.profiles.list[0].intenseTextStyle = 'none'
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
  expect(JSON.parse(files.get(retroStateFile)!)).toEqual({})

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
  expect(JSON.parse(files.get(retroStateFile)!)).toEqual({})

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
  expect(JSON.parse(files.get(herdrRender)!)).toEqual({ antialiasingMode: 'cleartype', font: 'Cascadia Mono' })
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

  // 1) Stopped Orca + QBasic --font: writes SQLite offline, creates Orca render.json, skips redundant live plugin dev request.
  const out1 = await $.command.run({ ...RUN, args: 'qbasic --font' })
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
    terminalCursorStyle: 'block',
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

  // 3) Stopped Orca + non-Windows --no-font: restores Orca SQLite originals and resets render.json to cleartype.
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
