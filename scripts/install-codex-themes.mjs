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
const { THEMES, toCodexTheme, toLegacyCodexTheme } = await import(source.href).finally(() => hook.deregister())

export function toTmTheme(theme) {
  return toCodexTheme(theme)
}

export function installCodexThemes(home, check = false) {
  const dir = join(home, 'themes')
  const pending = new Map()
  const upgrades = new Map()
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
    else if (!stat.isFile()) conflicts.push(file)
    else {
      const existing = readFileSync(file, 'utf8')
      if (existing === data) continue
      const legacy = toLegacyCodexTheme(theme)
      if (existing === legacy) upgrades.set(file, { data, legacy })
      else conflicts.push(file)
    }
  }
  // Preflight the entire set before writing. New files use exclusive create (`wx`), and legacy
  // upgrades re-verify content immediately before write (best-effort against external editors).
  if (conflicts.length) throw new Error(`Refusing to overwrite differing themes: ${conflicts.join(', ')}`)
  if (check && (pending.size || upgrades.size)) {
    const parts = []
    if (pending.size) parts.push(`Missing ${pending.size}`)
    if (upgrades.size) parts.push(`Outdated ${upgrades.size}`)
    throw new Error(`${parts.join(' and ')} Codex themes in ${dir}`)
  }
  if (pending.size) mkdirSync(dir, { recursive: true })
  for (const [file, data] of pending) writeFileSync(file, data, { flag: 'wx' })
  for (const [file, { data, legacy }] of upgrades) {
    // Re-check immediately before write to detect edits visible prior to replacement.
    if (readFileSync(file, 'utf8') !== legacy) throw new Error(`Refusing to overwrite differing themes: ${file}`)
    writeFileSync(file, data, 'utf8')
  }
  return { count: seen.size, added: pending.size, updated: upgrades.size, dir }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2)
    if (args.length && (args.length !== 1 || args[0] !== '--check')) throw new Error('Usage: node scripts/install-codex-themes.mjs [--check]')
    const { count, added, updated, dir } = installCodexThemes(process.env.CODEX_HOME || join(homedir(), '.codex'), args.includes('--check'))
    const detail = updated ? `${added} added, ${updated} upgraded` : `${added} added`
    console.log(`Themmey: ${count} Codex themes in ${dir} (${detail}). Open /theme to choose one.`)
  } catch (err) {
    console.error(err.message)
    process.exitCode = 1
  }
}
