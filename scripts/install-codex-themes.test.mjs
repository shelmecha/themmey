import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { readThemes } from './build-site-data.mjs'
import { installCodexThemes, toTmTheme } from './install-codex-themes.mjs'

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'themmey-codex-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  return { home, dir: join(home, 'themes') }
}

test('every palette has a matching TextMate theme and repeat installs do nothing', t => {
  const { home, dir } = fixture(t)
  const themes = readThemes()
  assert.equal(themes.length, 201)
  assert.throws(() => installCodexThemes(home, true), /Missing 201/)
  assert.ok(!existsSync(dir))
  assert.equal(installCodexThemes(home).added, themes.length)
  assert.equal(readdirSync(dir).length, themes.length)
  for (const theme of themes) {
    const data = readFileSync(join(dir, `themmey-${theme.slug}.tmTheme`), 'utf8')
    assert.equal(data, toTmTheme(theme))
    assert.ok(data.includes(`<key>background</key><string>${theme.colors.bg.toUpperCase()}</string>`))
    assert.match(data, /<key>scope<\/key><string>entity.name.function/)
    assert.match(data, /<key>scope<\/key><string>constant.language/)
    assert.match(data, /<key>scope<\/key><string>markup\.heading/)
    assert.match(data, /<key>scope<\/key><string>markup\.bold/)
    assert.match(data, /<key>scope<\/key><string>markup\.underline\.link/)
    assert.match(data, /<key>scope<\/key><string>markup\.inserted/)
    assert.match(data, /<key>scope<\/key><string>markup\.deleted/)
    assert.doesNotMatch(data, /undefined|NaN/)
  }
  assert.equal(installCodexThemes(home).added, 0)
  assert.equal(installCodexThemes(home, true).count, themes.length)
  assert.match(toTmTheme({ ...themes[0], label: 'A & <B>' }), /Themmey A &amp; &lt;B&gt;/)
})

test('a conflicting custom theme stops the whole install before any writes', t => {
  const { home, dir } = fixture(t)
  mkdirSync(dir)
  const name = 'themmey-sakura-fog.tmTheme'
  writeFileSync(join(dir, name), 'my own syntax colors')
  for (const check of [true, false]) assert.throws(() => installCodexThemes(home, check), /Refusing to overwrite/)
  assert.deepEqual(readdirSync(dir), [name])
  assert.equal(readFileSync(join(dir, name), 'utf8'), 'my own syntax colors')
})

test('unmodified v0.11.0 legacy themes are flagged by --check and upgraded cleanly in place', async t => {
  const { home, dir } = fixture(t)
  const { registerHooks } = await import('node:module')
  const src = new URL('../hooks/theme.ts', import.meta.url)
  const hook = registerHooks({
    resolve(specifier, context, next) {
      return next(context.parentURL === src.href && specifier === './themes' ? './themes.ts' : specifier, context)
    },
  })
  const { THEMES, toLegacyCodexTheme } = await import(src.href).finally(() => hook.deregister())
  mkdirSync(dir)
  for (const theme of THEMES) {
    writeFileSync(join(dir, `themmey-${theme.slug}.tmTheme`), toLegacyCodexTheme(theme))
  }
  assert.throws(() => installCodexThemes(home, true), /Outdated 201 Codex themes/)
  const upgraded = installCodexThemes(home, false)
  assert.equal(upgraded.added, 0)
  assert.equal(upgraded.updated, THEMES.length)
  assert.equal(installCodexThemes(home, true).count, THEMES.length)
})

test('CLI honors CODEX_HOME and preserves preferences and unrelated files', t => {
  const { home, dir } = fixture(t)
  const script = fileURLToPath(new URL('./install-codex-themes.mjs', import.meta.url))
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { env: { ...process.env, CODEX_HOME: home } })
  const config = '[tui]\ntheme = "catppuccin-mocha"\n'
  writeFileSync(join(home, 'config.toml'), config)
  mkdirSync(dir)
  writeFileSync(join(dir, 'mine.tmTheme'), 'unchanged')
  assert.equal(run('--invalid').status, 1)
  assert.equal(run('--check').status, 1)
  assert.equal(run().status, 0)
  assert.equal(run('--check').status, 0)
  assert.equal(readFileSync(join(home, 'config.toml'), 'utf8'), config)
  assert.equal(readFileSync(join(dir, 'mine.tmTheme'), 'utf8'), 'unchanged')
})
