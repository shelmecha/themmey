import { expect, test } from 'claude-code/testing'
import { checkAtStart, installedCopy, isNewer, runUpdate } from './updates'

const HOME = 'C:/Users/me'
const BASE = `${HOME}/.claude/plugins/cache/themmey/themmey`
const AGY = `${HOME}/.gemini/config/plugins/themmey/plugin.json`
const manifest = (version: string) => JSON.stringify({ version })

function fake(opts: { root?: string; latest?: string; agy?: string; herdr?: boolean; env?: Record<string, string>; broken?: boolean } = {}) {
  const root = opts.root ?? `${BASE}/0.18.0`
  const files = new Map([[`${root}/.claude-plugin/plugin.json`, manifest('0.18.0')]])
  if (opts.agy) files.set(AGY, manifest(opts.agy))
  const store = new Map<string, unknown>()
  const log = { toasts: [] as string[], fetched: 0, ran: [] as string[][] }
  const engine = {
    plugin: { name: 'themmey', root: root.replace(/\//g, '\\') },
    fs: {
      read: async (p: string) => {
        if (!files.has(p)) throw new Error('ENOENT')
        return files.get(p)!
      },
      exists: async (p: string) => files.has(p) || (opts.herdr === true && p.endsWith('/herdr-app/mods/themmey')),
    },
    env: { get: async (name: string) => opts.env?.[name] },
    store: { get: async (k: string) => store.get(k), set: async (k: string, v: unknown) => void store.set(k, v) },
    ui: { toast: (text: string) => void log.toasts.push(text) },
    http: {
      fetch: async () => {
        log.fetched++
        if (opts.latest === undefined) throw new Error('offline')
        return { ok: true, status: 200, headers: {}, text: manifest(opts.latest) }
      },
    },
    process: {
      run: async (argv: string[]) => {
        log.ran.push(argv)
        if (argv[2] === 'update' && !opts.broken) files.set(`${BASE}/${opts.latest}/.claude-plugin/plugin.json`, manifest(opts.latest!))
        return { exitCode: 0, stdout: '', stderr: '' }
      },
    },
  }
  return { engine: engine as never, log }
}

test('versions compare as numbers, and only an installed copy is updated', async () => {
  expect(isNewer('0.18.0', '0.17.2')).toBe(true)
  expect(isNewer('0.9.0', '0.18.0')).toBe(false)
  expect(isNewer('0.18.0', '0.18.0')).toBe(false)
  expect(isNewer('1.0.0-beta', '0.18.0')).toBe(false)
  expect(installedCopy(`${BASE}/0.18.0`)?.id).toBe('themmey@themmey')
  expect(installedCopy('C:/code/themmey')).toBe(undefined)
})

test('a newer version is announced once a day, and nothing is installed unasked', async () => {
  const w = fake({ latest: '0.19.0' })
  await checkAtStart(w.engine, HOME)
  await checkAtStart(w.engine, HOME)
  expect(w.log.toasts).toEqual(['Themmey 0.19.0 is out (you have 0.18.0). Type /themmey update to get it.'])
  expect(w.log.fetched).toBe(1)
  expect(w.log.ran).toEqual([])
})

test('no check when turned off, blocked by an environment setting or run from a folder; silent when offline or current', async () => {
  const off = fake({ latest: '0.19.0' })
  await runUpdate(off.engine, HOME, 'off')
  const blocked = fake({ latest: '0.19.0', env: { DISABLE_AUTOUPDATER: '1' } })
  const folder = fake({ latest: '0.19.0', root: 'C:/code/themmey' })
  for (const w of [off, blocked, folder]) {
    await checkAtStart(w.engine, HOME)
    expect(w.log.fetched).toBe(0)
  }
  for (const w of [fake(), fake({ latest: '0.18.0' })]) {
    await checkAtStart(w.engine, HOME)
    expect(w.log.fetched).toBe(1)
    expect(w.log.toasts).toEqual([])
  }
})

test('/themmey update installs the new version and brings the Antigravity and Herdr copy along', async () => {
  const w = fake({ latest: '0.19.0', agy: '0.18.0', herdr: true })
  const said = await runUpdate(w.engine, HOME, '')
  expect(w.log.ran).toEqual([
    ['claude', 'plugin', 'marketplace', 'update', 'themmey'],
    ['claude', 'plugin', 'update', 'themmey@themmey'],
    ['node', `${BASE}/0.19.0/agy-plugin/install.mjs`],
  ])
  expect(said.text).toContain('Themmey 0.19.0 is installed')
  expect(said.text).toContain('Your Antigravity copy has it too.')
})

test('/themmey update says when it did not work, and does nothing when current', async () => {
  const broken = await runUpdate(fake({ latest: '0.19.0', broken: true }).engine, HOME, '')
  expect(broken.exitCode).toBe(1)
  expect(broken.text).toContain('claude plugin update themmey@themmey')
  expect((await runUpdate(fake().engine, HOME, '')).exitCode).toBe(1)
  const current = fake({ latest: '0.18.0' })
  expect((await runUpdate(current.engine, HOME, '')).text).toBe('You have the latest Themmey (0.18.0).')
  expect(current.log.ran).toEqual([])
})

test('an older Antigravity copy follows at session start, without adding Herdr to it', async () => {
  const w = fake({ latest: '0.18.0', agy: '0.17.2' })
  await checkAtStart(w.engine, HOME)
  await checkAtStart(w.engine, HOME)
  expect(w.log.ran).toEqual([['node', `${BASE}/0.18.0/agy-plugin/install.mjs`, '--skip-herdr']])
})
