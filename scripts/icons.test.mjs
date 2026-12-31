import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

// Glyph allowlist for Windows (Cascadia Mono / Lucida Console / Consolas), Linux (DejaVu Sans Mono),
// and macOS (Menlo / Meslo LG lineage). None of these require a Nerd Font download.
const ICONS = new Set([...'·…←↑→↓◆◇●○♥♦▇█▏─│•»'])
const WEB_ICONS = new Set([...ICONS, ...'□×—'])
const DRAWN = ['hooks/register.tsx', 'hooks/gallery.ts', 'hooks/theme.ts', 'hooks/fonts.ts', 'hooks/labels.ts', 'hooks/updates.ts']
const PUA_RE = /[\uE000-\uF8FF]|[\u{F0000}-\u{10FFFF}]|\\u(?:[eE][0-9a-fA-F]{3}|[fF][0-8][0-9a-fA-F]{2}|\{(?:[eE][0-9a-fA-F]{3}|[fF][0-8][0-9a-fA-F]{2}|[fF][0-9a-fA-F]{4}|10[0-9a-fA-F]{4})\})/gu

test('the picker, statusline, and web gallery avoid Nerd Font PUA glyphs and unsupported icons', () => {
  const sources = readdirSync(new URL('../hooks/', import.meta.url))
    .filter(file => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && file !== 'themes.ts')
    .map(file => `hooks/${file}`)
  assert.deepEqual([...DRAWN].sort(), sources.sort())
  for (const file of [...DRAWN, 'agy-statusline/statusline.mjs', 'orca-sync/src/worker.mjs']) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
    const code = source.split('\n').filter(line => !/^\s*(\/\/|\*|\/\*)/.test(line)).join('\n')
    const strange = [...new Set([...code].filter(ch => ch.codePointAt(0) > 127 && !ICONS.has(ch)))]
    assert.deepEqual(strange, [], `${file} draws glyphs outside the default fonts`)
    assert.deepEqual(code.match(PUA_RE) ?? [], [], `${file} must not depend on Nerd Font PUA glyphs`)
  }
  for (const file of ['docs/app.js', 'docs/index.html', 'docs/styles.css']) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
    const code = source.split('\n').filter(line => !/^\s*(\/\/|\*|\/\*)/.test(line)).join('\n')
    if (file !== 'docs/styles.css') {
      const strange = [...new Set([...code].filter(ch => ch.codePointAt(0) > 127 && !WEB_ICONS.has(ch)))]
      assert.deepEqual(strange, [], `${file} draws glyphs outside the web allowlist`)
    }
    assert.deepEqual(code.match(PUA_RE) ?? [], [], `${file} must not depend on Nerd Font PUA glyphs`)
  }
})
