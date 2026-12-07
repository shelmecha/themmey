import assert from 'node:assert/strict'
import { test } from 'node:test'
import activate from './worker.mjs'

const terminal = {
  background: '#222222', foreground: '#eeeeee', cursor: '#abcdef', selectionBackground: '#333333',
  black: '#000000', red: '#ff0000', green: '#00ff00', yellow: '#ffff00',
  blue: '#0000ff', magenta: '#ff00ff', cyan: '#00ffff', white: '#eeeeee',
  brightBlack: '#555555', brightRed: '#ff1111', brightGreen: '#11ff11', brightYellow: '#ffff11',
  brightBlue: '#1111ff', brightMagenta: '#ff11ff', brightCyan: '#11ffff', brightWhite: '#ffffff',
}
const name = 'Test palette'

function worker() {
  const calls = []
  let apply
  activate({
    panels: { handle(method, handler) { assert.equal(method, 'apply'); apply = handler } },
    host: {
      async call(method, data) {
        calls.push([method, data])
        if (method === 'appearance.read') return { revision: 42 }
        return { mode: JSON.parse(data.terminal).mode, themeId: 'runtime' }
      },
    },
  })
  return { calls, apply }
}

test('applies both modes using the current revision and returns the theme selected by the host', async () => {
  for (const mode of ['dark', 'light']) {
    const { calls, apply } = worker()
    assert.deepEqual(await apply({ name, mode, terminal }), { applied: name, mode, themeId: 'runtime' })
    assert.equal(calls.length, 2)
    assert.deepEqual(calls[0], ['appearance.read', {}])
    const [method, data] = calls[1]
    assert.equal(method, 'appearance.apply')
    assert.equal(data.expectedRevision, 42)
    assert.deepEqual(JSON.parse(data.app), {
      schemaVersion: 1, base: mode,
      tokens: { '--background': terminal.background, '--foreground': terminal.foreground },
    })
    assert.deepEqual(JSON.parse(data.terminal), { schemaVersion: 1, mode, terminal })
  }
})

test('forwards optional Windows chrome tokens when provided and rejects invalid tokens', async () => {
  const { calls, apply } = worker()
  const tokens = { '--background': '#000080', '--foreground': '#ffffff', '--sidebar': '#c0c0c0' }
  await apply({ name, mode: 'dark', terminal, tokens })
  const [, data] = calls[1]
  assert.deepEqual(JSON.parse(data.app), { schemaVersion: 1, base: 'dark', tokens })
  // Partial overrides preserve required --background and --foreground from terminal.
  const partial = worker()
  await partial.apply({ name, mode: 'dark', terminal, tokens: { '--sidebar': '#123456' } })
  assert.deepEqual(JSON.parse(partial.calls[1][1].app).tokens, {
    '--background': terminal.background,
    '--foreground': terminal.foreground,
    '--sidebar': '#123456',
  })
  for (const badTokens of [{}, { background: '#000000' }, { '--background': '#GGGGGG' }, 'bad']) {
    await assert.rejects(apply({ name, mode: 'dark', terminal, tokens: badTokens }), { code: 'invalid_params' })
  }
})

test('rejects invalid requests before calling the host', async () => {
  const { calls, apply } = worker()
  const valid = { name, mode: 'dark', terminal }
  for (const input of [
    undefined, {}, { ...valid, name: '' }, { ...valid, mode: 'auto' }, { ...valid, terminal: null },
    { ...valid, terminal: { ...terminal, extra: '#000000' } },
  ]) {
    await assert.rejects(apply(input), { code: 'invalid_params' })
  }
  for (const key of Object.keys(terminal)) {
    const missing = { ...terminal }
    delete missing[key]
    await assert.rejects(apply({ ...valid, terminal: missing }), { code: 'invalid_params' })
    await assert.rejects(apply({ ...valid, terminal: { ...terminal, [key]: '#ABCDEF' } }), { code: 'invalid_params' })
  }
  assert.deepEqual(calls, [])
})
