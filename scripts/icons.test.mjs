import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

// Every glyph the plugin draws must be in the default terminal fonts of Windows (Cascadia Mono) and the Mac (Menlo):
// no Nerd Font or other icon font. Checked against Cascadia Mono's character map on 2026-12-03.
const ICONS = new Set([...'·…←↑→↓◆◇●○♥♦▇█▏─│•'])
const DRAWN = ['hooks/register.tsx', 'hooks/gallery.ts', 'hooks/theme.ts']

test('the picker draws only glyphs every default Windows and Mac terminal font has', () => {
  for (const file of DRAWN) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
    const code = source.split('\n').filter(line => !/^\s*(\/\/|\*|\/\*)/.test(line)).join('\n')
    const strange = [...new Set([...code].filter(ch => ch.codePointAt(0) > 127 && !ICONS.has(ch)))]
    assert.deepEqual(strange, [], `${file} draws glyphs outside the default fonts`)
  }
})
