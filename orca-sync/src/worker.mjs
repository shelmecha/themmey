const COLORS = [
  'background', 'foreground', 'cursor', 'selectionBackground',
  'black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white',
  'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite',
]

function validTokens(tokens) {
  if (tokens === undefined) return undefined
  if (!tokens || typeof tokens !== 'object' || Array.isArray(tokens)) return null
  const entries = Object.entries(tokens)
  if (!entries.length) return null
  for (const [key, value] of entries) {
    if (!key.startsWith('--') || typeof value !== 'string' || !/^#[0-9a-f]{6}$/.test(value)) return null
  }
  return tokens
}

export default function activate(orca) {
  orca.panels.handle('apply', async input => {
    const { name, mode, terminal, tokens } = input ?? {}
    const checkedTokens = validTokens(tokens)
    if (
      typeof name !== 'string' || !name.trim() || (mode !== 'dark' && mode !== 'light') ||
      !terminal || typeof terminal !== 'object' || Object.keys(terminal).length !== COLORS.length ||
      !COLORS.every(key => Object.hasOwn(terminal, key) && typeof terminal[key] === 'string' && /^#[0-9a-f]{6}$/.test(terminal[key])) ||
      checkedTokens === null
    ) {
      throw Object.assign(new Error('Expected a theme name, appearance mode, and 20 lowercase hex colors'), { code: 'invalid_params' })
    }

    const { revision } = await orca.host.call('appearance.read', {})
    const done = await orca.host.call('appearance.apply', {
      expectedRevision: revision,
      app: JSON.stringify({
        schemaVersion: 1,
        base: mode,
        tokens: { '--background': terminal.background, '--foreground': terminal.foreground, ...(checkedTokens ?? {}) },
      }),
      terminal: JSON.stringify({ schemaVersion: 1, mode, terminal }),
    })
    return { applied: name, mode: done.mode, themeId: done.themeId }
  })
}
