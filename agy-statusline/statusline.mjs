// Themmey's status line for the Antigravity CLI (agy). agy runs it on every redraw and passes session JSON on stdin.
// Left: mode, agent state, model, context, tasks. Right: the conversation title (set with /rename).
// Colors come from agy-colors.json next to this file, which Themmey rewrites on every pick.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

process.stdout.on('error', () => process.exit(0))
process.stdin.on('error', () => {})

const FALLBACK = { claude: '#ff79c6', autoAccept: '#bd93f9', planMode: '#8be9fd', warning: '#f1fa8c', inactive: '#8a8fb0', text: '#f8f8f2' }

const dir = dirname(fileURLToPath(import.meta.url))

function colors() {
  try {
    const found = JSON.parse(readFileSync(join(dir, 'agy-colors.json'), 'utf8'))
    if (found && typeof found === 'object') return { ...FALLBACK, ...found }
  } catch {}
  return FALLBACK
}

function sessionColor(cid) {
  if (!cid) return ''
  try {
    const found = JSON.parse(readFileSync(join(dir, 'agy-session-colors.json'), 'utf8'))
    const hex = found?.[cid]
    if (typeof hex === 'string' && /^#?[0-9a-f]{6}$/i.test(hex)) return hex.startsWith('#') ? hex : `#${hex}`
  } catch {}
  return ''
}

const luminance = hex => {
  const n = parseInt(hex.replace(/^#/, ''), 16)
  const chan = v => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * chan((n >> 16) & 255) + 0.7152 * chan((n >> 8) & 255) + 0.0722 * chan(n & 255)
}

function readableSessionColor(hex, textHex) {
  const clean = hex.startsWith('#') ? hex : `#${hex}`
  const isLightTheme = /^#[0-9a-f]{6}$/i.test(textHex) && luminance(textHex) < 0.35
  const lum = luminance(clean)
  if (!isLightTheme && lum >= 0.22) return clean
  if (isLightTheme && lum <= 0.28) return clean
  const target = isLightTheme ? 0x22 : 0xf0
  const n = parseInt(clean.slice(1), 16)
  const mix = v => Math.round(v + (target - v) * 0.45).toString(16).padStart(2, '0')
  return `#${mix((n >> 16) & 255)}${mix((n >> 8) & 255)}${mix(n & 255)}`
}

const fg = (hex, s) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '')
  if (!m) return s
  const n = parseInt(m[1], 16)
  return `\x1b[38;2;${(n >> 16) & 255};${(n >> 8) & 255};${n & 255}m${s}\x1b[0m`
}

let raw = ''
try {
  for await (const chunk of process.stdin) raw += chunk
} catch {}
let st = {}
try {
  const parsed = JSON.parse(raw)
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) st = parsed
} catch {}

const c = colors()
const cid = typeof st.conversation_id === 'string' && st.conversation_id ? st.conversation_id : typeof st.session_id === 'string' ? st.session_id : ''
const customHex = sessionColor(cid)
if (customHex) c.claude = readableSessionColor(customHex, c.text)
const left = [] // [plain, colored]
const add = (plain, hex) => left.push([plain, fg(hex, plain)])

if (st.cycle_mode) {
  const modeColor = st.cycle_mode === 'plan' ? c.planMode : st.cycle_mode === 'auto' ? c.warning : c.autoAccept
  add(`\u00bb ${st.cycle_mode} mode on`, modeColor)
  add(' (shift+tab to cycle)', c.inactive)
}
if (st.agent_state && st.agent_state !== 'idle') add(`${left.length ? ' · ' : ''}${st.agent_state}`, c.claude)
if (st.model?.display_name) add(`${left.length ? ' · ' : ''}${st.model.display_name}`, c.inactive)
const used = st.context_window?.used_percentage
if (typeof used === 'number' && Number.isFinite(used)) add(` · ctx ${Math.round(used)}%`, c.inactive)
if (st.task_count) add(` · ${st.task_count} task${st.task_count > 1 ? 's' : ''}`, c.inactive)

if (customHex) {
  const dot = fg(c.claude, '●')
  if (left.length) left.unshift(['● ', `${dot} `])
  else left.push(['●', dot])
}

const leftPlain = left.map(p => p[0]).join('')
const leftColored = left.map(p => p[1]).join('')
const name = typeof st.conversation_title === 'string' ? st.conversation_title : ''
const width = Number(st.terminal_width) || 0

let out = leftColored
if (name) {
  const gap = width - [...leftPlain].length - [...name].length - 1
  out = leftColored + (gap > 1 ? ' '.repeat(gap) : '  ') + fg(c.claude, name)
}
process.stdout.write(out + '\n')
