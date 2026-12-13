#!/usr/bin/env node
// Node 22.18+. Install syntax palettes only. Codex owns the user's active theme.
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// The Claude plugin resolves extensionless TypeScript imports. Scope that
// behavior to the one dependency needed by the shared palette converters.
const source = new URL('../hooks/theme.ts', import.meta.url)
const hook = registerHooks({
  resolve(specifier, context, next) {
    return next(context.parentURL === source.href && specifier === './themes' ? './themes.ts' : specifier, context)
  },
})
const { THEMES, toVscodeTokenColors, toWtScheme } = await import(source.href).finally(() => hook.deregister())

function xml(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function fields(values) {
  return Object.entries(values).map(([key, value]) => `<key>${key}</key><string>${xml(value)}</string>`).join('')
}

export function toTmTheme(theme) {
  const t = toVscodeTokenColors(theme)
  const { name, background, foreground, cursorColor, selectionBackground } = toWtScheme(theme)
  const base = fields({ background, foreground, caret: cursorColor, selection: selectionBackground })
  const rules = [
    ['comment, punctuation.definition.comment', t.comments],
    ['string, markup.inserted', t.strings],
    ['keyword, storage, keyword.operator', t.keywords],
    ['entity.name.function, support.function, variable.function', t.functions],
    ['entity.name.type, entity.name.class, support.type, support.class', t.types],
    ['constant, constant.numeric', t.numbers],
    ['variable', t.variables],
    ...t.textMateRules.map(({ scope, settings }) => [
      (scope.includes('invalid') ? [...scope, 'markup.deleted'] : scope).join(', '), settings.foreground,
    ]),
  ]
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0"><dict>',
    fields({ name }),
    '<key>settings</key><array>',
    `<dict><key>settings</key><dict>${base}</dict></dict>`,
    ...rules.map(([scope, foreground]) =>
      `<dict>${fields({ scope })}<key>settings</key><dict>${fields({ foreground })}</dict></dict>`),
    '</array></dict></plist>',
    '',
  ].join('\n')
}

export function installCodexThemes(home, check = false) {
  const dir = join(home, 'themes')
  const pending = new Map()
  const conflicts = []
  const seen = new Set()
  for (const theme of THEMES) {
    const { slug } = theme
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || seen.has(slug)) throw new Error(`Invalid or duplicate slug: ${slug}`)
    seen.add(slug)
    const file = join(dir, `themmey-${slug}.tmTheme`)
    const data = toTmTheme(theme)
    const stat = lstatSync(file, { throwIfNoEntry: false })
    if (!stat) pending.set(file, data)
    else if (!stat.isFile() || readFileSync(file, 'utf8') !== data) conflicts.push(file)
  }
  // Preflight the entire set. Even a concurrent install cannot clobber user files.
  if (conflicts.length) throw new Error(`Refusing to overwrite differing themes: ${conflicts.join(', ')}`)
  if (check && pending.size) throw new Error(`Missing ${pending.size} Codex themes in ${dir}`)
  if (pending.size) mkdirSync(dir, { recursive: true })
  for (const [file, data] of pending) writeFileSync(file, data, { flag: 'wx' })
  return { count: seen.size, added: pending.size, dir }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2)
    if (args.length && (args.length !== 1 || args[0] !== '--check')) throw new Error('Usage: node scripts/install-codex-themes.mjs [--check]')
    const { count, added, dir } = installCodexThemes(process.env.CODEX_HOME || join(homedir(), '.codex'), args.includes('--check'))
    console.log(`Themmey: ${count} Codex themes in ${dir} (${added} added). Open /theme to choose one.`)
  } catch (err) {
    console.error(err.message)
    process.exitCode = 1
  }
}
