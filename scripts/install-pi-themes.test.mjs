import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readThemes } from './build-site-data.mjs'
import { installPiThemes, toPiThemeJson } from './install-pi-themes.mjs'

const EXPECTED_COLOR_KEYS = [
  'accent', 'border', 'borderAccent', 'borderMuted', 'success', 'error', 'warning', 'muted', 'dim', 'text',
  'thinkingText', 'scrollbarTrack', 'scrollbarThumb', 'selectedBg', 'searchMatchBg', 'searchMatchText',
  'userMessageBg', 'userMessageText', 'customMessageBg', 'customMessageText', 'customMessageLabel',
  'toolPendingBg', 'toolSuccessBg', 'toolErrorBg', 'toolTitle', 'toolOutput',
  'mdHeading', 'mdLink', 'mdLinkUrl', 'mdCode', 'mdCodeBlock', 'mdCodeBlockBorder', 'mdQuote', 'mdQuoteBorder', 'mdHr', 'mdListBullet',
  'toolDiffAdded', 'toolDiffRemoved', 'toolDiffContext',
  'syntaxComment', 'syntaxKeyword', 'syntaxFunction', 'syntaxVariable', 'syntaxString', 'syntaxNumber', 'syntaxType', 'syntaxOperator', 'syntaxPunctuation',
  'thinkingOff', 'thinkingMinimal', 'thinkingLow', 'thinkingMedium', 'thinkingHigh', 'thinkingXhigh', 'thinkingMax', 'bashMode',
].sort()

const HEX = /^#[0-9a-f]{6}$/i

function fixture(t) {
  const agentDir = mkdtempSync(join(tmpdir(), 'themmey-pi-'))
  t.after(() => rmSync(agentDir, { recursive: true, force: true }))
  return { agentDir, dir: join(agentDir, 'themes') }
}

test('every palette has a strict Pi theme JSON and repeat installs do nothing', async t => {
  const { agentDir, dir } = fixture(t)
  const themes = readThemes()
  assert.equal(themes.length, 200)
  assert.throws(() => installPiThemes(agentDir, { check: true }), /Missing 200/)
  assert.ok(!existsSync(dir))
  assert.equal(installPiThemes(agentDir).added, themes.length)
  assert.equal(readdirSync(dir).length, themes.length)

  // If Pi is installed globally on this machine, also run Pi's real TypeBox schema validator on all 200 themes.
  const piSchemaPath = join(
    process.env.APPDATA || '',
    'npm', 'node_modules', '@earendil-works', 'pi-coding-agent', 'dist', 'modes', 'interactive', 'theme', 'theme-schema.js',
  )
  const validateThemeJson = existsSync(piSchemaPath)
    ? (await import(pathToFileURL(piSchemaPath).href)).validateThemeJson
    : null

  for (const theme of themes) {
    const file = join(dir, `themmey-${theme.slug}.json`)
    const raw = readFileSync(file, 'utf8')
    assert.equal(raw, toPiThemeJson(theme))
    assert.doesNotMatch(raw, /undefined|NaN/)
    const parsed = JSON.parse(raw)
    assert.deepEqual(Object.keys(parsed).sort(), ['$schema', 'appearance', 'colors', 'export', 'name'])
    assert.equal(parsed.name, `themmey-${theme.slug}`)
    assert.ok(!parsed.name.includes('/'))
    assert.equal(parsed.appearance, theme.dark ? 'dark' : 'light')
    assert.deepEqual(Object.keys(parsed.colors).sort(), EXPECTED_COLOR_KEYS)
    for (const [k, v] of Object.entries(parsed.colors)) {
      assert.match(v, HEX, `${theme.slug}.colors.${k} must be #rrggbb hex, got ${v}`)
    }
    assert.deepEqual(Object.keys(parsed.export).sort(), ['cardBg', 'infoBg', 'pageBg'])
    for (const [k, v] of Object.entries(parsed.export)) {
      assert.match(v, HEX, `${theme.slug}.export.${k} must be #rrggbb hex, got ${v}`)
    }
    if (validateThemeJson) validateThemeJson(parsed.name, parsed)
  }

  assert.equal(installPiThemes(agentDir).added, 0)
  assert.equal(installPiThemes(agentDir, { check: true }).count, themes.length)
})

test('a conflicting custom theme stops the whole install before any writes', t => {
  const { agentDir, dir } = fixture(t)
  mkdirSync(dir)
  const name = 'themmey-sakura-fog.json'
  writeFileSync(join(dir, name), '{"name":"custom"}\n')
  for (const check of [true, false]) {
    assert.throws(() => installPiThemes(agentDir, { check }), /Refusing to overwrite/)
  }
  assert.deepEqual(readdirSync(dir), [name])
  assert.equal(readFileSync(join(dir, name), 'utf8'), '{"name":"custom"}\n')
})

test('CLI honors PI_CODING_AGENT_DIR, preserves settings.json, and installs --extension cleanly', t => {
  const { agentDir, dir } = fixture(t)
  const script = fileURLToPath(new URL('./install-pi-themes.mjs', import.meta.url))
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { env: { ...process.env, PI_CODING_AGENT_DIR: agentDir } })
  const settings = '{\n  "defaultProvider": "nanogpt",\n  "theme": "dark"\n}\n'
  writeFileSync(join(agentDir, 'settings.json'), settings)
  mkdirSync(dir)
  writeFileSync(join(dir, 'mine.json'), '{"name":"mine"}\n')

  assert.equal(run('--invalid').status, 1)
  assert.equal(run('--check').status, 1)
  assert.equal(run('--extension').status, 0)
  assert.equal(run('--check', '--extension').status, 0)
  assert.equal(readFileSync(join(agentDir, 'settings.json'), 'utf8'), settings)
  assert.equal(readFileSync(join(dir, 'mine.json'), 'utf8'), '{"name":"mine"}\n')
  assert.ok(existsSync(join(agentDir, 'extensions', 'themmey.ts')))
  const extText = readFileSync(join(agentDir, 'extensions', 'themmey.ts'), 'utf8')
  assert.match(extText, /themmey-cli\.mjs/)
})
