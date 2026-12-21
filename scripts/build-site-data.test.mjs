import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { buildSiteData, readThemes, siteDataIsCurrent } from './build-site-data.mjs'

test('docs/data.js is in step with hooks/themes.ts', () => {
  assert.ok(siteDataIsCurrent(), 'run: node scripts/build-site-data.mjs')
})

test('the site data holds each theme one time and a dark and a light default that exist', () => {
  const themes = readThemes()
  assert.equal(themes.length, 200)
  assert.equal(new Set(themes.map((theme) => theme.slug)).size, themes.length)
  const osThemes = themes.filter((theme) => theme.os !== undefined)
  assert.equal(osThemes.length, 33)
  assert.equal(osThemes.filter((theme) => theme.os === 'windows').length, 15)
  assert.equal(osThemes.filter((theme) => theme.os === 'mac').length, 10)
  assert.equal(osThemes.filter((theme) => theme.os === 'linux').length, 8)
  for (const theme of themes) {
    if (theme.windows) assert.equal(theme.os, 'windows')
    if (theme.os !== undefined) assert.ok(['windows', 'mac', 'linux'].includes(theme.os))
  }
  const data = JSON.parse(buildSiteData().split('window.CUTE = ')[1])
  assert.equal(data.themes.length, themes.length)
  assert.equal(data.themes.filter((theme) => theme.os === 'windows').length, 15)
  assert.equal(data.themes.filter((theme) => theme.os === 'mac').length, 10)
  assert.equal(data.themes.filter((theme) => theme.os === 'linux').length, 8)
  assert.ok(themes.some((theme) => theme.slug === data.site.defaultDark && theme.dark))
  assert.ok(themes.some((theme) => theme.slug === data.site.defaultLight && !theme.dark))
  assert.match(data.site.tagline, new RegExp(`^${themes.length} `))
  const plugin = JSON.parse(readFileSync(new URL('../.claude-plugin/plugin.json', import.meta.url), 'utf8'))
  assert.equal(data.site.release.version, `v${plugin.version}`)
  assert.ok(data.site.release.summary.length > 0)
  assert.equal(data.site.release.url, `${plugin.repository.replace(/\/+$/, '')}/releases/tag/v${plugin.version}`)
})

test('docs/styles.css lets retro-font era line-height apply to .term-line children', () => {
  const css = readFileSync(new URL('../docs/styles.css', import.meta.url), 'utf8')
  const retroTermLineMatch = css.match(
    /html\[data-win-font="true"\]\s*\.theme-card\.is-windows\s*\.term-line\s*,\s*html\[data-win-font="true"\]\s*\.theme-card\.is-os\s*\.term-line\s*\{([^}]*)\}/,
  )
  assert.ok(retroTermLineMatch, 'docs/styles.css must override fixed .term-line height/line-height under html[data-win-font="true"]')
  const body = retroTermLineMatch[1]
  assert.match(body, /\bheight\s*:\s*auto\b/)
  assert.match(body, /\bline-height\s*:\s*inherit\b/)

  const themes = readThemes()
  const osSlugs = themes.filter((theme) => theme.os !== undefined).map((theme) => theme.slug)
  assert.equal(osSlugs.length, 33)
  for (const slug of osSlugs) {
    assert.match(
      css,
      new RegExp(`html\\[data-win-font="true"\\][^}]*\\[data-(?:os|win)-slug="${slug}"\\][^}]*\\.term-body[^}]*\\{[^}]*line-height\\s*:`),
      `${slug} must have an era-matched retro line-height rule in docs/styles.css`,
    )
  }
})

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const FONTS_DIR = join(ROOT, 'docs', 'fonts')

const BUNDLED_FONT_FILES = [
  'FSEX302.ttf',
  'PxPlus_IBM_VGA_9x16.ttf',
  'PxPlus_IBM_VGA8.ttf',
  'PxPlus_IBM_MDA.ttf',
  'LiberationMono-Regular.ttf',
  'Inconsolata-Regular.ttf',
  'CascadiaMono.ttf',
  'PrintChar21.ttf',
  'ProFontWindows.ttf',
  'AnonymousPro-Regular.ttf',
  'MesloLGS-Regular.ttf',
  'Fixed6x13-Regular.ttf',
  'DejaVuSansMono.ttf',
  'Glass_TTY_VT220.ttf',
  '3270-Regular.ttf',
  'topaz_unicode_ks13_regular.ttf',
  'PetMe64.ttf',
  'bedstead.otf',
  'AtariST8x16.ttf',
]

// Licence texts that must ship beside the fonts they cover.
const FONT_LICENSE_FILES = ['PrintChar21.LICENSE.txt', 'PetMe64.LICENSE.txt', 'Bedstead.LICENSE.txt', 'AtariST8x16.LICENSE.txt']

function verifySfnt(buf, fileName) {
  assert.ok(buf.length > 12, `${fileName} must be larger than 12 bytes`)
  const sfntVersion = buf.readUInt32BE(0)
  assert.ok(
    sfntVersion === 0x00010000 || sfntVersion === 0x74727565 || sfntVersion === 0x4f54544f,
    `${fileName} must have a valid TrueType or OpenType SFNT header (got 0x${sfntVersion.toString(16)})`,
  )
  const numTables = buf.readUInt16BE(4)
  assert.ok(numTables > 0 && buf.length >= 12 + numTables * 16, `${fileName} has truncated SFNT directory`)

  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16
    const tag = buf.subarray(rec, rec + 4).toString('ascii')
    const expectedCsum = buf.readUInt32BE(rec + 4)
    const offset = buf.readUInt32BE(rec + 8)
    const length = buf.readUInt32BE(rec + 12)
    assert.ok(offset + length <= buf.length, `${fileName} table ${tag} exceeds file bounds`)

    let sum = 0
    const paddedLen = Math.ceil(length / 4) * 4
    for (let pos = 0; pos < paddedLen; pos += 4) {
      if (tag === 'head' && pos === 8) continue
      let word = 0
      for (let b = 0; b < 4; b++) {
        word = (word << 8) | (pos + b < length ? buf[offset + pos + b] : 0)
      }
      sum = (sum + (word >>> 0)) >>> 0
    }
    assert.equal(sum, expectedCsum, `${fileName} table ${tag} checksum mismatch`)
  }

  let wholeSum = 0
  const wholePadded = Math.ceil(buf.length / 4) * 4
  for (let pos = 0; pos < wholePadded; pos += 4) {
    let word = 0
    for (let b = 0; b < 4; b++) {
      word = (word << 8) | (pos + b < buf.length ? buf[pos + b] : 0)
    }
    wholeSum = (wholeSum + (word >>> 0)) >>> 0
  }
  assert.equal(wholeSum, 0xB1B0AFBA, `${fileName} whole-file SFNT checksum adjustment invalid`)
}

test('docs/fonts/ holds all 19 valid fonts + their licence texts within 1-5 MB and zero duplicates in git', () => {
  const entries = readdirSync(FONTS_DIR)
  const fontEntries = entries.filter((f) => /\.(?:ttf|otf)$/i.test(f)).sort()
  assert.deepEqual(fontEntries, [...BUNDLED_FONT_FILES].sort())
  for (const lic of FONT_LICENSE_FILES) assert.equal(existsSync(join(FONTS_DIR, lic)), true, `docs/fonts/${lic} must ship`)

  let totalBytes = 0
  const hashes = new Set()
  for (const file of BUNDLED_FONT_FILES) {
    const filePath = join(FONTS_DIR, file)
    const st = statSync(filePath)
    totalBytes += st.size
    const buf = readFileSync(filePath)
    verifySfnt(buf, file)
    const sha = createHash('sha256').update(buf).digest('hex')
    assert.equal(hashes.has(sha), false, `duplicate SHA-256 detected for ${file}`)
    hashes.add(sha)
  }

  assert.ok(totalBytes > 1024 * 1024, `docs/fonts/ total bytes (${totalBytes}) must exceed 1 MB`)
  assert.ok(totalBytes <= 5 * 1024 * 1024, `docs/fonts/ total bytes (${totalBytes}) must be <= 5 MB`)

  const gitFiles = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: ROOT,
    encoding: 'utf8',
  })
    .split(/\r?\n/)
    .filter(Boolean)
  const fontBinaries = gitFiles.filter((f) => /\.(?:ttf|otf|woff2?)$/i.test(f))
  assert.deepEqual(
    fontBinaries.map((f) => f.replace(/\\/g, '/')).sort(),
    BUNDLED_FONT_FILES.map((f) => `docs/fonts/${f}`).sort(),
    'repo must have zero duplicate or stray font binaries outside docs/fonts/',
  )
})

test('CREDITS.md, PrintChar21.LICENSE.txt, and docs/index.html document all bundled fonts and licenses', () => {
  const credits = readFileSync(join(ROOT, 'CREDITS.md'), 'utf8')
  for (const file of BUNDLED_FONT_FILES) {
    assert.ok(credits.includes(file), `CREDITS.md must document ${file}`)
    const sha = createHash('sha256').update(readFileSync(join(FONTS_DIR, file))).digest('hex')
    assert.ok(credits.includes(sha), `CREDITS.md must include SHA-256 for ${file}`)
  }

  const printCharLic = readFileSync(join(FONTS_DIR, 'PrintChar21.LICENSE.txt'), 'utf8')
  assert.match(printCharLic, /KREATIVE SOFTWARE RELAY FONTS FREE USE LICENSE/)
  assert.match(printCharLic, /version 1\.2f/)
  assert.match(printCharLic, /Kreative Korporation|Kreative Software/)
  assert.match(credits, /KREATIVE SOFTWARE RELAY FONTS FREE USE LICENSE/)
  assert.match(credits, /version 1\.2f/)
  assert.match(readFileSync(join(FONTS_DIR, 'PetMe64.LICENSE.txt'), 'utf8'), /KREATIVE SOFTWARE RELAY FONTS FREE USE LICENSE/)
  assert.match(readFileSync(join(FONTS_DIR, 'Bedstead.LICENSE.txt'), 'utf8'), /CC0 1\.0 Universal/)
  assert.match(readFileSync(join(FONTS_DIR, 'AtariST8x16.LICENSE.txt'), 'utf8'), /Copyright 2015 ntwk[\s\S]*Redistribution and use in source and binary forms/)

  const html = readFileSync(join(ROOT, 'docs', 'index.html'), 'utf8')
  assert.match(html, /href="[^"]*\/blob\/main\/CREDITS\.md"/)
  assert.match(html, /href="\.\/fonts\/PrintChar21\.LICENSE\.txt"/)
})

test('docs/styles.css defines all 19 @font-face rules and era-specific OS stacks, and docs/app.js defaults retro fonts ON', () => {
  const css = readFileSync(join(ROOT, 'docs', 'styles.css'), 'utf8')
  for (const file of BUNDLED_FONT_FILES) {
    const escaped = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    assert.match(
      css,
      new RegExp(`@font-face\\s*\\{[^}]*local\\([^)]+\\)[^;]*url\\("\\.\/fonts\/${escaped}"\\)[^}]*font-display:\\s*swap`),
      `docs/styles.css must declare @font-face for ./fonts/${file} with local(...) first and font-display: swap`,
    )
  }

  assert.match(css, /\[data-win-slug="ms-dos"\]\s*\.term-body[^{]*\{[^}]*font-family:\s*"PxPlus IBM VGA 9x16"/)
  assert.match(css, /\[data-os-slug="apple-ii"\]\s*\.term-body\s*\{[^}]*font-family:\s*"Print Char 21"/)
  assert.match(css, /\[data-os-slug="linux-tty"\]\s*\.term-body[^{]*\{[^}]*font-family:\s*"PxPlus IBM VGA8"/)
  assert.match(css, /\[data-os-slug="xterm"\]\s*\.term-body[^{]*\{[^}]*font-family:\s*"Fixed 6x13"/)
  assert.match(css, /\[data-os-slug="cde"\]\s*\.term-body[^{]*\{[^}]*font-family:\s*"Lucida Sans Typewriter",\s*"Liberation Mono"/)
  assert.match(css, /\[data-os-slug="classic-mac-os"\]\s*\.term-body[^}]*\{[^}]*font-family:\s*Monaco,\s*"ProFont"/)
  assert.match(css, /\[data-os-slug="mac-os-x-aqua"\]\s*\.term-body[^}]*\{[^}]*font-family:\s*Monaco,\s*"Anonymous Pro"/)
  assert.match(css, /\[data-os-slug="mac-os-x-pro"\]\s*\.term-body[^}]*\{[^}]*font-family:\s*Menlo,\s*"Meslo LG S"/)
  assert.match(css, /\[data-win-slug="command-prompt"\]\s*\.term-body[^}]*\{[^}]*font-family:\s*"Lucida Console",\s*"DejaVu Sans Mono"/)
  assert.match(css, /\[data-win-slug="powershell"\]\s*\.term-body[^}]*\{[^}]*font-family:\s*Consolas,\s*"Inconsolata"/)
  assert.match(css, /\[data-os-slug="ubuntu-human"\]\s*\.term-body[^{]*\{[^}]*font-family:\s*"DejaVu Sans Mono"/)
  assert.match(css, /\[data-win-slug="phosphor-amber"\]\s*\.term-body\s*\{[^}]*font-family:[^;]*?"PxPlus IBM MDA"[^;]*?"VT323"/)
  assert.match(css, /\[data-win-slug="ibm-3270"\]\s*\.term-body[^{]*\{[^}]*font-family:\s*"IBM 3270"/)
  assert.match(css, /\[data-os-slug="dec-vt220"\]\s*\.term-body[^{]*\{[^}]*font-family:\s*"Glass TTY VT220"/)
  assert.match(css, /\[data-os-slug="amiga-workbench"\]\s*\.term-body[^{]*\{[^}]*font-family:\s*"Topaz Unicode KS13"/)
  assert.match(css, /\[data-win-slug="phosphor-green"\]\s*\.term-body[^{]*\{[^}]*font-family:\s*"PxPlus IBM MDA"/)
  assert.match(css, /\[data-os-slug="commodore-64"\]\s*\.term-body[^{]*\{[^}]*font-family:\s*"Pet Me 64"/)
  assert.match(css, /\[data-os-slug="bbc-micro"\]\s*\.term-body[^{]*\{[^}]*font-family:\s*"Bedstead"/)
  assert.match(css, /\[data-os-slug="atari-st"\]\s*\.term-body[^{]*\{[^}]*font-family:\s*"Atari ST 8x16"/)

  const appJs = readFileSync(join(ROOT, 'docs', 'app.js'), 'utf8')
  assert.match(appJs, /localStorage\.getItem\(WIN_FONT_STORAGE_KEY\)\s*!==\s*"0"/)
})

test('OS theme contract: every OS theme has THEME_FONT_TARGETS, retroFontOf case, docs/styles.css era font rule, and DirectWrite bitmap grid sync', () => {
  const themes = readThemes()
  const osThemes = themes.filter((t) => t.os || t.windows)
  const themeTs = readFileSync(join(ROOT, 'hooks', 'theme.ts'), 'utf8')
  const fontsTs = readFileSync(join(ROOT, 'hooks', 'fonts.ts'), 'utf8')
  const css = readFileSync(join(ROOT, 'docs', 'styles.css'), 'utf8')
  const libRs = readFileSync(join(ROOT, 'herdr-render', 'src', 'lib.rs'), 'utf8')

  for (const t of osThemes) {
    const os = t.os ?? (t.windows ? 'windows' : undefined)
    assert.ok(os === 'windows' || os === 'mac' || os === 'linux', `${t.slug} must declare valid os`)
    assert.equal(Boolean(t.windows), os === 'windows', `${t.slug} windows flag must match os === 'windows'`)
    assert.match(
      fontsTs,
      new RegExp(`'${t.slug}':\\s*\\{`),
      `hooks/fonts.ts THEME_FONT_TARGETS missing '${t.slug}'`,
    )
    assert.match(
      themeTs,
      new RegExp(`case\\s+'${t.slug}':`),
      `hooks/theme.ts missing explicit case '${t.slug}': in retroFontOf / probes`,
    )
    assert.match(
      css,
      new RegExp(`\\[data-(?:win|os)-slug="${t.slug}"\\][^\\{]*\\.term-body`),
      `docs/styles.css missing era .term-body font rule for '${t.slug}'`,
    )
  }

  // Every fixed-grid bitmap font in hooks/theme.ts HERDR_*PX_FACES must be handled by herdr-render/src/lib.rs.
  const bitmapSetRe = /const\s+HERDR_(\d+)PX_FACES\s*=\s*new\s+Set\(\[([\s\S]*?)\]\)/g
  const rsBodyMatch = libRs.match(/fn\s+bitmap_grid_base_px_lower[\s\S]*?^\}/m)
  assert.ok(rsBodyMatch, 'herdr-render/src/lib.rs missing bitmap_grid_base_px_lower')
  const rsBody = rsBodyMatch[0].toLowerCase()
  let m
  while ((m = bitmapSetRe.exec(themeTs)) !== null) {
    const px = m[1]
    const faces = [...m[2].matchAll(/'([^']+)'/g)].map((x) => x[1].toLowerCase())
    for (const face of faces) {
      // Vector grayscale CRT faces (not 1-bit pixel grids) intentionally omit DirectWrite bitmap grid snapping.
      if (face === '3270 nerd font mono' || face === 'ibm 3270') continue
      if (face.startsWith('terminus')) {
        assert.match(libRs, /lower\.starts_with\("terminus"\)/, `lib.rs missing Terminus strike rule for ${face}`)
        continue
      }
      const covered =
        (face.startsWith('bigblueterm') && rsBody.includes('"bigblueterm"')) ||
        (face.startsWith('profont') && rsBody.includes('"profont"')) ||
        ((face === 'fixed 6x13' || face.startsWith('fixed6x13')) && rsBody.includes('"fixed 6x13"')) ||
        (face.includes('ibm mda') && rsBody.includes('"ibm mda"')) ||
        (face === 'atari st 8x16' && rsBody.includes('"atari st 8x16"')) ||
        (face.startsWith('gohufont') && rsBody.includes('"gohufont"')) ||
        (face === 'glass tty vt220' && rsBody.includes('"glass tty vt220"')) ||
        (face === 'print char 21' && rsBody.includes('"print char 21"')) ||
        (face === 'pet me 64' && rsBody.includes('"pet me 64"')) ||
        (face === 'c64 pro mono' && rsBody.includes('"c64 pro mono"')) ||
        (face === 'topaz unicode ks13' && rsBody.includes('"topaz unicode ks13"')) ||
        (face.includes('ibm vga') && rsBody.includes('"ibm vga"')) ||
        (face.includes('perfect dos vga') && rsBody.includes('"perfect dos vga"')) ||
        (face.startsWith('fixedsys excelsior') && rsBody.includes('"fixedsys excelsior"')) ||
        (face === 'vt323' && rsBody.includes('"vt323"'))
      assert.ok(
        covered,
        `Fixed-grid ${px}px face "${face}" in hooks/theme.ts must have a matching grid rule in herdr-render/src/lib.rs`,
      )
      const base = rustGridPx(libRs, face)
      assert.ok(base > 0 && Number(px) % base === 0, `lib.rs grid ${base}px for "${face}" must divide its hooks/theme.ts HERDR_${px}PX_FACES size`)
    }
  }
})

// First lib.rs bitmap_grid_base_px_lower branch whose predicates match the lower-cased family, as a pixel size.
function rustGridPx(libRs, face) {
  const body = libRs.match(/fn\s+bitmap_grid_base_px_lower[\s\S]*?^\}/m)[0]
  for (const branch of body.matchAll(/if\s+([\s\S]*?)\{[^}]*?Some\(([\d.]+)\)/g)) {
    const preds = [...branch[1].matchAll(/lower(?:\.(starts_with|contains)\("([^"]+)"\)|\s*==\s*"([^"]+)")/g)]
    const hit = preds.some(([, fn, arg, eq]) =>
      fn === 'starts_with' ? face.startsWith(arg) : fn === 'contains' ? face.includes(arg) : face === eq)
    if (hit) return Number(branch[2])
  }
  return undefined
}
