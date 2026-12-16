#!/usr/bin/env node
// Node 22.18+. Install all 200 Themmey themes for Pi coding agent (~/.pi/agent/themes).
// Optionally pass --extension to also install the `/themmey` Pi command extension (~/.pi/agent/extensions/themmey.ts).
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(HERE, '..')

// The Claude plugin resolves extensionless TypeScript imports. Scope that
// behavior to the one dependency needed by the shared palette converters.
const source = new URL('../hooks/theme.ts', import.meta.url)
const hook = registerHooks({
  resolve(specifier, context, next) {
    return next(context.parentURL === source.href && specifier === './themes' ? './themes.ts' : specifier, context)
  },
})
const { THEMES, toPiTheme } = await import(source.href).finally(() => hook.deregister())

export function toPiThemeJson(theme, name = `themmey-${theme.slug}`) {
  return JSON.stringify(toPiTheme(theme, name), null, 2) + '\n'
}

function buildExtensionSource(repoRoot = REPO_ROOT) {
  const src = readFileSync(join(repoRoot, 'pi-extension', 'themmey.ts'), 'utf8')
  const cliPath = join(repoRoot, 'agy-plugin', 'themmey-cli.mjs')
  return src.replace('const INSTALLED_THEMMEY_CLI = "";', () => `const INSTALLED_THEMMEY_CLI = ${JSON.stringify(cliPath)};`)
}

export function installPiThemes(agentDir, { check = false, extension = false } = {}) {
  const dir = join(agentDir, 'themes')
  const pending = new Map()
  const conflicts = []
  const seen = new Set()

  for (const theme of THEMES) {
    const { slug } = theme
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || seen.has(slug)) throw new Error(`Invalid or duplicate slug: ${slug}`)
    seen.add(slug)
    const name = `themmey-${slug}`
    const file = join(dir, `${name}.json`)
    const data = toPiThemeJson(theme, name)
    const stat = lstatSync(file, { throwIfNoEntry: false })
    if (!stat) pending.set(file, data)
    else if (!stat.isFile() || readFileSync(file, 'utf8') !== data) conflicts.push(file)
  }

  let extFile
  let extPending = false
  let extData = ''
  if (extension) {
    extFile = join(agentDir, 'extensions', 'themmey.ts')
    extData = buildExtensionSource(REPO_ROOT)
    const stat = lstatSync(extFile, { throwIfNoEntry: false })
    if (!stat) extPending = true
    else if (!stat.isFile() || readFileSync(extFile, 'utf8') !== extData) conflicts.push(extFile)
  }

  // Preflight the entire set. Even a concurrent install cannot clobber user files.
  if (conflicts.length) throw new Error(`Refusing to overwrite differing Pi files: ${conflicts.join(', ')}`)
  if (check && (pending.size || extPending)) {
    const parts = []
    if (pending.size) parts.push(`${pending.size} Pi themes in ${dir}`)
    if (extPending) parts.push(`Pi extension ${extFile}`)
    throw new Error(`Missing ${parts.join(' and ')}`)
  }
  if (pending.size) mkdirSync(dir, { recursive: true })
  for (const [file, data] of pending) writeFileSync(file, data, { flag: 'wx' })
  if (extPending && extFile) {
    mkdirSync(dirname(extFile), { recursive: true })
    writeFileSync(extFile, extData, { flag: 'wx' })
  }
  return { count: seen.size, added: pending.size, dir, extensionInstalled: extension ? true : false, extensionAdded: extPending }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2)
    const allowed = new Set(['--check', '--extension'])
    if (args.some(a => !allowed.has(a))) throw new Error('Usage: node scripts/install-pi-themes.mjs [--check] [--extension]')
    const check = args.includes('--check')
    const extension = args.includes('--extension')
    const agentDir = process.env.PI_CODING_AGENT_DIR || join(homedir(), '.pi', 'agent')
    const res = installPiThemes(agentDir, { check, extension })
    const extNote = extension ? ` + /themmey extension (${res.extensionAdded ? 'added' : 'up to date'})` : ''
    console.log(`Themmey: ${res.count} Pi themes in ${res.dir} (${res.added} added)${extNote}. Open /settings -> Theme or run /reload.`)
  } catch (err) {
    console.error(err.message)
    process.exitCode = 1
  }
}
