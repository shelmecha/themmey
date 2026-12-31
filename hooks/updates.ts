// Tells the person about a newer Themmey, and installs it on `/themmey update`.
// Claude Code updates third-party plugins by itself only when the person turns that on for the marketplace, and a
// plugin cannot turn it on. So Themmey looks at its own version once a day, says so, and leaves the choice to them.
import type { EngineInterface } from 'claude-code'

const LATEST_URL = 'https://raw.githubusercontent.com/shelmecha/themmey/main/.claude-plugin/plugin.json'
const CHANGES_URL = 'https://github.com/shelmecha/themmey/releases'
// A little under a day, so a check at 9:00 is not skipped at 8:55 the next morning.
const CHECK_MS = 20 * 60 * 60 * 1000
const RETRY_MS = 10 * 60 * 1000
const VERSION = /^\d+\.\d+\.\d+$/
const AUTO_UPDATE_HINT = 'To get updates by themselves: /plugin > Marketplaces > themmey > Turn on auto-update.'

const slashes = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '')

/** Whether version `a` is newer than `b`. Anything but plain x.y.z is never newer. */
export function isNewer(a: string, b: string): boolean {
  if (!VERSION.test(a) || !VERSION.test(b)) return false
  const [x, y] = [a.split('.').map(Number), b.split('.').map(Number)]
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! > y[i]!
  return false
}

/** The marketplace copy this plugin runs from; undefined for a checkout or a --plugin-dir folder, which Git updates. */
export function installedCopy(root: string): { base: string; id: string; marketplace: string } | undefined {
  const at = /^(.*\/plugins\/cache\/([^/]+)\/([^/]+))\/[^/]+$/.exec(slashes(root))
  return at ? { base: at[1]!, id: `${at[3]}@${at[2]}`, marketplace: at[2]! } : undefined
}

async function versionIn($: EngineInterface, manifest: string): Promise<string> {
  try {
    const { version } = JSON.parse(await $.fs.read(manifest))
    return typeof version === 'string' && VERSION.test(version) ? version : ''
  } catch {
    return ''
  }
}

async function ownVersion($: EngineInterface): Promise<string> {
  return versionIn($, `${slashes($.plugin.root)}/.claude-plugin/plugin.json`)
}

async function latestVersion($: EngineInterface): Promise<string> {
  try {
    const { ok, text } = await $.http.fetch(LATEST_URL, { timeoutMs: 5000 })
    const version = ok ? JSON.parse(text).version : ''
    return typeof version === 'string' && VERSION.test(version) ? version : ''
  } catch {
    return ''
  }
}

/**
 * Brings the Antigravity and Herdr copy to the version in `from`. The person installed that copy once with
 * install.mjs, so a machine without it gets nothing.
 */
async function refreshAgyCopy($: EngineInterface, home: string, from: string): Promise<'none' | 'current' | 'updated' | 'failed'> {
  const copy = `${home}/.gemini/config/plugins/themmey/plugin.json`
  if (!home || !(await $.fs.exists(copy))) return 'none'
  const [has, wants] = [await versionIn($, copy), await versionIn($, `${from}/.claude-plugin/plugin.json`)]
  if (!isNewer(wants, has)) return 'current'
  const herdr = slashes((await $.env.get('HERDR_APP_HOME')) || `${home}/.config/herdr-app`)
  // Someone who installed without the Herdr picker does not get it from an update.
  const skipHerdr = (await $.fs.exists(`${herdr}/mods/themmey`)) ? [] : ['--skip-herdr']
  try {
    const ran = await $.process.run(['node', `${from}/agy-plugin/install.mjs`, ...skipHerdr], { timeoutMs: 60_000 })
    return ran.exitCode === 0 ? 'updated' : 'failed'
  } catch {
    return 'failed'
  }
}

/** At session start: says once a day that a newer version exists, and brings the Antigravity and Herdr copy along. */
export async function checkAtStart($: EngineInterface, home: string): Promise<void> {
  try {
    const own = await ownVersion($)
    if (!installedCopy($.plugin.root) || !own) return
    const now = Date.now()
    const tried = (await $.store.get('agyRefresh')) as { version?: string; at?: number } | undefined
    // Sessions that open together do not run the installer over each other.
    if (tried?.version !== own || now - (tried.at ?? 0) > RETRY_MS) {
      await $.store.set('agyRefresh', { version: own, at: now })
      await refreshAgyCopy($, home, slashes($.plugin.root))
    }
    if ((await $.store.get('updateNotices')) === false) return
    if (await $.env.get('DISABLE_UPDATES')) return
    if (await $.env.get('DISABLE_AUTOUPDATER')) return
    if (await $.env.get('CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC')) return
    const checkedAt = await $.store.get('updateCheckedAt')
    if (typeof checkedAt === 'number' && now - checkedAt < CHECK_MS) return
    await $.store.set('updateCheckedAt', now)
    const latest = await latestVersion($)
    if (isNewer(latest, own)) $.ui.toast(`Themmey ${latest} is out (you have ${own}). Type /themmey update to get it.`)
  } catch {
    // The next session start looks again.
  }
}

/** `/themmey update [on|off]`. */
export async function runUpdate($: EngineInterface, home: string, arg: string): Promise<{ text: string; exitCode?: number }> {
  if (arg === 'on' || arg === 'off') {
    await $.store.set('updateNotices', arg === 'on')
    return { text: arg === 'on' ? 'Themmey tells you when a new version is out.' : 'Themmey no longer tells you about new versions. /themmey update still works.' }
  }
  if (arg) return { text: 'Use /themmey update, /themmey update on or /themmey update off.', exitCode: 1 }
  const copy = installedCopy($.plugin.root)
  if (!copy) return { text: 'This Themmey runs from a folder on your computer. Update it there with git pull.', exitCode: 1 }
  const [own, latest] = [await ownVersion($), await latestVersion($)]
  if (!latest) return { text: 'Could not reach GitHub to look for a new version. Try again later.', exitCode: 1 }
  const fresh = isNewer(latest, own)
  const from = fresh ? `${copy.base}/${latest}` : slashes($.plugin.root)
  if (fresh) {
    const claude = (await $.env.get('CLAUDE_CODE_EXECPATH')) || 'claude'
    try {
      await $.process.run([claude, 'plugin', 'marketplace', 'update', copy.marketplace], { timeoutMs: 120_000 })
      await $.process.run([claude, 'plugin', 'update', copy.id], { timeoutMs: 120_000 })
    } catch {
      // The new folder is the proof, checked next.
    }
    if ((await versionIn($, `${from}/.claude-plugin/plugin.json`)) !== latest) {
      return {
        text: `Themmey ${latest} is out, but the update did not finish. In a terminal, run:\nclaude plugin marketplace update ${copy.marketplace}\nclaude plugin update ${copy.id}`,
        exitCode: 1,
      }
    }
  }
  const agy = await refreshAgyCopy($, home, from)
  const lines = [fresh ? `Themmey ${latest} is installed. Type /reload-plugins to start using it.` : `You have the latest Themmey (${own}).`]
  if (agy === 'updated') lines.push('Your Antigravity copy has it too.')
  if (agy === 'failed') lines.push(`The Antigravity copy did not update. In a terminal, run:\nnode "${from}/agy-plugin/install.mjs"`)
  if (fresh) lines.push(`What changed: ${CHANGES_URL}`, AUTO_UPDATE_HINT)
  return { text: lines.join('\n') }
}
