import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const PI_ROOT = join(process.env.APPDATA || '', 'npm', 'node_modules', '@earendil-works', 'pi-coding-agent')
const PI_INDEX = join(PI_ROOT, 'dist', 'index.js')
const PI_TUI = join(PI_ROOT, 'node_modules', '@earendil-works', 'pi-tui', 'dist', 'index.js')
const PI_JITI = join(PI_ROOT, 'node_modules', 'jiti', 'lib', 'jiti.mjs')
const PI_THEME_MOD = join(PI_ROOT, 'dist', 'modes', 'interactive', 'theme', 'theme.js')
const REPO_EXT = fileURLToPath(new URL('./themmey.ts', import.meta.url))
const HAS_PI = existsSync(PI_INDEX) && existsSync(PI_TUI) && existsSync(PI_JITI)

// Minimal @earendil-works/pi-tui shim so unit tests run cleanly on CI runners without global Pi.
const PI_TUI_STUB_SOURCE = `
const ANSI_RE = /\\x1b\\[[0-9;]*m/g;
export function visibleWidth(s) { return [...String(s).replace(ANSI_RE, '')].length; }
export function truncateToWidth(s, w) {
  if (visibleWidth(s) <= w) return s;
  const plain = String(s).replace(ANSI_RE, '');
  if (w <= 3) return plain.slice(0, Math.max(0, w));
  return plain.slice(0, w - 3) + '...';
}
export function fuzzyFilter(items, query, keyFn) {
  const q = query.toLowerCase();
  return items.filter((item) => {
    const hay = keyFn(item).toLowerCase();
    let j = 0;
    for (let i = 0; i < hay.length && j < q.length; i++) if (hay[i] === q[j]) j++;
    return j === q.length;
  });
}
export function matchesKey(data, key) {
  const map = { tab: '\\t', 'shift+tab': '\\x1b[Z', left: '\\x1b[D', right: '\\x1b[C', up: '\\x1b[A', down: '\\x1b[B', enter: '\\r', escape: '\\x1b', 'ctrl+r': '\\x12', 'ctrl+f': '\\x06' };
  return data === map[key];
}
export function getKeybindings() { return { matches: () => false }; }
export function getSelectPageIndex() { return undefined; }
export class Input {
  constructor() { this.value = ''; this.focused = false; }
  getValue() { return this.value; }
  setValue(v) { this.value = v; }
  handleInput(d) { if (d === '\\x7f') this.value = this.value.slice(0, -1); else if (d.length === 1 && d >= ' ') this.value += d; }
  render(w) { return [truncateToWidth('> ' + this.value, w)]; }
  invalidate() {}
}
`

let cachedExtMod
let cachedTuiMod

async function loadModules() {
  if (cachedExtMod) return { mod: cachedExtMod, tuiMod: cachedTuiMod }
  if (HAS_PI) {
    const { createJiti } = await import(pathToFileURL(PI_JITI).href)
    const jiti = createJiti(pathToFileURL(REPO_EXT).href, {
      alias: {
        '@earendil-works/pi-coding-agent': PI_INDEX,
        '@earendil-works/pi-tui': PI_TUI,
      },
    })
    cachedExtMod = await jiti.import(REPO_EXT)
    cachedTuiMod = await import(pathToFileURL(PI_TUI).href)
    return { mod: cachedExtMod, tuiMod: cachedTuiMod }
  }

  const stubUrl = 'data:text/javascript,' + encodeURIComponent(PI_TUI_STUB_SOURCE)
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === '@earendil-works/pi-tui') return { url: stubUrl, shortCircuit: true }
      if (specifier === '@earendil-works/pi-coding-agent') return { url: 'data:text/javascript,export {}', shortCircuit: true }
      return next(specifier, context)
    },
  })
  try {
    cachedExtMod = await import(pathToFileURL(REPO_EXT).href)
    cachedTuiMod = await import(stubUrl)
  } finally {
    hook.deregister()
  }
  return { mod: cachedExtMod, tuiMod: cachedTuiMod }
}

const sampleThemes = [
  { slug: 'campbell', label: 'Campbell', dark: true, os: 'windows', swatch: { bg: '#0C0C0C', accent: '#61D6D6', success: '#16C60C', warning: '#F9F1A5', error: '#E74856' } },
  { slug: 'dracula', label: 'Dracula', dark: true, os: null, swatch: { bg: '#282A36', accent: '#BD93F9', success: '#50FA7B', warning: '#F1FA8C', error: '#FF5555' } },
  { slug: 'amoled', label: 'AMOLED', dark: true, os: null, swatch: { bg: '#000000', accent: '#58A6FF', success: '#3FB950', warning: '#D29922', error: '#F85149' } },
  { slug: 'sakura-sky', label: 'Sakura Sky', dark: false, os: null, swatch: { bg: '#FFF5F7', accent: '#D63384', success: '#198754', warning: '#B45309', error: '#DC3545' } },
  { slug: 'windows-98', label: 'Windows 98', dark: true, os: 'windows', swatch: { bg: '#000080', accent: '#00FFFF', success: '#00FF00', warning: '#FFFF00', error: '#FF0000' } },
  { slug: 'classic-mac-os', label: 'Classic Mac OS', dark: false, os: 'mac', swatch: { bg: '#EEEEEE', accent: '#333399', success: '#006600', warning: '#996600', error: '#CC0000' } },
  { slug: 'gnome-tango', label: 'GNOME Tango', dark: true, os: 'linux', swatch: { bg: '#2E3436', accent: '#729FCF', success: '#8AE234', warning: '#FCE94F', error: '#EF2929' } },
]

const plainTheme = {
  fg: (_color, text) => `\x1b[37m${text}\x1b[39m`,
  bg: (_color, text) => `\x1b[48;5;237m${text}\x1b[49m`,
}
const fakeTui = { requestRender() {} }

test('ThemmeyPicker supports tabs, live preview, Ctrl+R random, Ctrl+F favorite + async race guard, search, and Enter/Esc', async () => {
  const { mod } = await loadModules()
  const previewed = []
  let doneResult = Symbol('unset')

  const resolvers = []
  const picker = new mod.ThemmeyPicker(
    fakeTui,
    plainTheme,
    sampleThemes,
    'campbell',
    ['amoled'],
    undefined,
    (slug) => previewed.push(slug),
    (slug) => new Promise((resolve) => resolvers.push({ slug, resolve })),
    (res) => { doneResult = res },
  )

  assert.equal(picker.getActiveTab(), 'all')
  assert.equal(picker.getSelectedItem()?.slug, 'campbell')
  assert.equal(picker.getFiltered('dark').length, 5)
  assert.equal(picker.getFiltered('light').length, 2)
  assert.equal(picker.getFiltered('os').length, 4)
  assert.equal(picker.getFiltered('favorites').length, 1)

  // Down arrow triggers live preview immediately
  picker.handleInput('\x1b[B')
  assert.equal(picker.getSelectedItem()?.slug, 'amoled')
  assert.equal(previewed.at(-1), 'amoled')

  // Tab cycles to Dark -> Light -> OS -> Fav -> All
  picker.handleInput('\t')
  assert.equal(picker.getActiveTab(), 'dark')
  picker.handleInput('\t')
  assert.equal(picker.getActiveTab(), 'light')
  assert.equal(picker.getFiltered('light').every((t) => !t.dark), true)
  picker.handleInput('\t')
  assert.equal(picker.getActiveTab(), 'os')
  assert.equal(picker.getFiltered('os').every((t) => Boolean(t.os)), true)
  picker.handleInput('\t')
  assert.equal(picker.getActiveTab(), 'favorites')
  assert.equal(picker.getSelectedItem()?.slug, 'amoled')

  // Return to All, search "drac", rapid double Ctrl+F race -> stale first promise must not overwrite second
  picker.handleInput('\t')
  assert.equal(picker.getActiveTab(), 'all')
  for (const ch of 'drac') picker.handleInput(ch)
  assert.equal(picker.getSelectedItem()?.slug, 'dracula')
  assert.equal(previewed.at(-1), 'dracula')

  picker.handleInput('\x06') // seq 1: add dracula
  picker.handleInput('\x06') // seq 2: remove dracula
  assert.equal(resolvers.length, 2)
  // Resolve seq 2 first (authoritative), then seq 1 late (stale)
  resolvers[1].resolve(['amoled'])
  await new Promise((r) => setTimeout(r, 0))
  resolvers[0].resolve(['amoled', 'dracula'])
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(picker.getFiltered('favorites').length, 0, 'stale favorite response must not clobber newer toggle')

  // Failed favorite toggle rolls back optimistic state cleanly
  picker.handleInput('\x06') // seq 3: add dracula optimistically
  assert.equal(picker.getFiltered('favorites').length, 1)
  resolvers[2].resolve(undefined)
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(picker.getFiltered('favorites').length, 0, 'failed favorite toggle must roll back')

  picker.handleInput('\r')
  assert.deepEqual(doneResult, { slug: 'dracula', label: 'Dracula' })
})

test('ThemmeyPicker optical geometry: zero vertical shift across all tabs, search, empty state, and widths', async () => {
  const { mod, tuiMod } = await loadModules()

  const picker = new mod.ThemmeyPicker(
    fakeTui,
    plainTheme,
    sampleThemes,
    'campbell',
    ['amoled'],
    undefined,
    () => {},
    async () => undefined,
    () => {},
  )

  for (const width of [24, 32, 48, 53, 54, 60, 72, 90, 120]) {
    const heights = []
    for (let i = 0; i < mod.THEME_TABS.length; i++) {
      const lines = picker.render(width)
      heights.push(lines.length)
      for (const line of lines) {
        assert.ok(
          tuiMod.visibleWidth(line) <= width,
          `Overflow at width ${width}: got ${tuiMod.visibleWidth(line)} in ${JSON.stringify(line)}`,
        )
      }
      picker.handleInput('\t')
    }
    assert.equal(new Set(heights).size, 1, `Height shifted across tabs at width ${width}: ${heights}`)

    for (const ch of 'zzzznomatch') picker.handleInput(ch)
    const emptyLines = picker.render(width)
    assert.equal(emptyLines.length, heights[0], `Empty state shifted height at width ${width}`)
    for (const line of emptyLines) {
      assert.ok(tuiMod.visibleWidth(line) <= width, `Empty overflow at width ${width}`)
    }
    for (let i = 0; i < 'zzzznomatch'.length; i++) picker.handleInput('\x7f')
  }
  assert.equal(picker.capturesViewportInput, true)
})

test('ensurePiSettingsUsesLiveThemmey upgrades unset/builtin/themmey-* to themmey and preserves custom themes', async () => {
  const { mod } = await loadModules()
  const dir = mkdtempSync(join(tmpdir(), 'themmey-pi-ext-'))
  try {
    const file = join(dir, 'settings.json')
    const env = { PI_CODING_AGENT_DIR: dir }

    writeFileSync(file, '\uFEFF' + JSON.stringify({ defaultProvider: 'nanogpt', theme: 'themmey-sakura-fog' }, null, 2))
    assert.equal(mod.ensurePiSettingsUsesLiveThemmey(env), true)
    const updated = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(updated.theme, 'themmey')
    assert.equal(updated.defaultProvider, 'nanogpt')

    writeFileSync(file, JSON.stringify({ theme: 'my-handcrafted-theme' }, null, 2))
    assert.equal(mod.ensurePiSettingsUsesLiveThemmey(env), false)
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).theme, 'my-handcrafted-theme')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('activateLivePiTheme uses single themmey switch, rewrites when pre-existing, and falls back on error', async () => {
  const { mod } = await loadModules()
  const dir = mkdtempSync(join(tmpdir(), 'themmey-pi-live-'))
  try {
    mkdirSync(join(dir, 'themes'), { recursive: true })
    const themeFile = join(dir, 'themes', 'themmey.json')
    writeFileSync(themeFile, '{"name":"themmey","appearance":"dark","colors":{}}\n')

    const calls = []
    const okRes = mod.activateLivePiTheme(
      (name) => {
        calls.push(name)
        return { success: true }
      },
      'dracula',
      true,
      { PI_CODING_AGENT_DIR: dir },
    )
    assert.equal(okRes.ok, true)
    assert.equal(okRes.note, '')
    assert.deepEqual(calls, ['themmey'])

    // If setTheme("themmey") fails, fall back to static themmey-<slug> instead of leaving system theme
    const fbCalls = []
    const failRes = mod.activateLivePiTheme(
      (name) => {
        fbCalls.push(name)
        return name === 'themmey' ? { success: false, error: 'not registered' } : { success: true }
      },
      'dracula',
      false,
      { PI_CODING_AGENT_DIR: dir },
    )
    assert.equal(failRes.ok, false)
    assert.deepEqual(fbCalls, ['themmey', 'themmey-dracula'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('formatCliOutput filters Node ExperimentalWarning from stderr cleanly', async () => {
  const { mod } = await loadModules()
  const noisyErr = '(node:1234) ExperimentalWarning: stripTypeScriptTypes is an experimental feature\n(Use `node --trace-warnings ...`)'
  assert.equal(mod.formatCliOutput({ code: 0, stdout: 'Favorited Dracula', stderr: noisyErr }), 'Favorited Dracula')
  assert.equal(mod.formatCliOutput({ code: 1, stdout: '', stderr: noisyErr + '\nReal error' }), 'Real error')
})

test('Pi DefaultResourceLoader loads installed themmey.ts and themes/themmey.json with zero errors', { skip: !HAS_PI }, async () => {
  const piMod = await import(pathToFileURL(PI_INDEX).href)
  const loader = new piMod.DefaultResourceLoader({
    cwd: process.cwd(),
    agentDir: join(process.env.USERPROFILE || '', '.pi', 'agent'),
  })
  await loader.reload()
  const { extensions, errors } = loader.getExtensions()
  assert.deepEqual(errors, [], `Extension load errors: ${JSON.stringify(errors)}`)
  const ext = extensions.find((e) => e.path.replace(/\\/g, '/').endsWith('/extensions/themmey.ts'))
  assert.ok(ext, 'themmey.ts must be discovered')
  assert.ok(ext.commands.has('themmey'), 'themmey.ts must register /themmey command')

  const { themes, diagnostics } = loader.getThemes()
  assert.deepEqual(diagnostics, [], `Theme diagnostics: ${JSON.stringify(diagnostics)}`)
  assert.ok(themes.some((t) => t.name === 'themmey'), 'live themes/themmey.json must be loaded by Pi')
})

test('Pi real theme.js watcher refreshes cached themmey theme on activateLivePiTheme', { skip: !HAS_PI || !existsSync(PI_THEME_MOD) }, async () => {
  const { mod } = await loadModules()
  const themeMod = await import(pathToFileURL(PI_THEME_MOD).href)
  const dir = mkdtempSync(join(tmpdir(), 'themmey-pi-watch-'))
  const prevDir = process.env.PI_CODING_AGENT_DIR
  process.env.PI_CODING_AGENT_DIR = dir
  try {
    mkdirSync(join(dir, 'themes'), { recursive: true })
    const themeFile = join(dir, 'themes', 'themmey.json')
    const campbellPath = join(process.env.USERPROFILE || '', '.pi', 'agent', 'themes', 'themmey-campbell.json')
    const draculaPath = join(process.env.USERPROFILE || '', '.pi', 'agent', 'themes', 'themmey-dracula.json')
    const campbellJson = JSON.parse(readFileSync(campbellPath, 'utf8'))
    campbellJson.name = 'themmey'
    const draculaJson = JSON.parse(readFileSync(draculaPath, 'utf8'))
    draculaJson.name = 'themmey'

    // Startup loads Campbell into registeredThemes["themmey"]
    writeFileSync(themeFile, JSON.stringify(campbellJson, null, 2) + '\n')
    const initial = themeMod.loadThemeFromPath(themeFile)
    themeMod.setRegisteredThemes([initial])
    themeMod.initTheme('themmey', true)

    // Now CLI rewrites themmey.json to Dracula while Pi holds cached Campbell
    writeFileSync(themeFile, JSON.stringify(draculaJson, null, 2) + '\n')
    let reloaded = false
    themeMod.onThemeChange(() => { reloaded = true })

    const res = mod.activateLivePiTheme((name) => themeMod.setTheme(name, true), 'dracula', true, { PI_CODING_AGENT_DIR: dir })
    assert.equal(res.ok, true)

    // Wait for Pi's 100ms fs.watch debounce to fire and refresh registeredThemes["themmey"]
    await new Promise((r) => setTimeout(r, 350))
    assert.equal(reloaded, true)
    const freshAccent = themeMod.getThemeByName('themmey')?.getFgAnsi?.('accent')
    const expectedAccent = themeMod.loadThemeFromPath(draculaPath).getFgAnsi?.('accent')
    assert.equal(freshAccent, expectedAccent, 'Pi watcher must refresh cached registeredThemes["themmey"] to Dracula')
  } finally {
    themeMod.stopThemeWatcher?.()
    if (prevDir === undefined) delete process.env.PI_CODING_AGENT_DIR
    else process.env.PI_CODING_AGENT_DIR = prevDir
    rmSync(dir, { recursive: true, force: true })
  }
})
