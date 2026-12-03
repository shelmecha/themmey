import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

// Glyph allowlist for Windows (Cascadia Mono), Linux (DejaVu Sans Mono), and macOS
// (Menlo / Meslo LG lineage). The picker does not require a Nerd Font.
const ICONS = new Set([...'·…←↑→↓◆◇●○♥♦▇█▏─│•'])
const DRAWN = ['hooks/register.tsx', 'hooks/gallery.ts', 'hooks/theme.ts', 'hooks/labels.ts']

test('the picker uses the Windows, Linux, and macOS terminal glyph allowlist', () => {
  const sources = readdirSync(new URL('../hooks/', import.meta.url))
    .filter(file => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && file !== 'themes.ts')
    .map(file => `hooks/${file}`)
  assert.deepEqual([...DRAWN].sort(), sources.sort())
  for (const file of DRAWN) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
    const code = source.split('\n').filter(line => !/^\s*(\/\/|\*|\/\*)/.test(line)).join('\n')
    const strange = [...new Set([...code].filter(ch => ch.codePointAt(0) > 127 && !ICONS.has(ch)))]
    assert.deepEqual(strange, [], `${file} draws glyphs outside the default fonts`)
  }
})
