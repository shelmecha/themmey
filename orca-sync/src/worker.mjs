const COLORS = [
  'background', 'foreground', 'cursor', 'selectionBackground',
  'black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white',
  'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite',
]

export default function activate(orca) {
  orca.panels.handle('apply', async input => {
    const { name, mode, terminal } = input ?? {}
    if (
      typeof name !== 'string' || !name.trim() || (mode !== 'dark' && mode !== 'light') ||
      !terminal || typeof terminal !== 'object' || Object.keys(terminal).length !== COLORS.length ||
      !COLORS.every(key => Object.hasOwn(terminal, key) && typeof terminal[key] === 'string' && /^#[0-9a-f]{6}$/.test(terminal[key]))
    ) {
      throw Object.assign(new Error('Expected a theme name, appearance mode, and 20 lowercase hex colors'), { code: 'invalid_params' })
    }

    const { revision } = await orca.host.call('appearance.read', {})
    const done = await orca.host.call('appearance.apply', {
      expectedRevision: revision,
      app: JSON.stringify({
        schemaVersion: 1,
        base: mode,
        tokens: { '--background': terminal.background, '--foreground': terminal.foreground },
      }),
      terminal: JSON.stringify({ schemaVersion: 1, mode, terminal }),
    })
    return { applied: name, mode: done.mode, themeId: done.themeId }
  })
}
