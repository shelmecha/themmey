import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { readThemes } from '../scripts/build-site-data.mjs';
import { extractThemmeyCommand, handlePreInvocation, unwrapAgyUserPrompt } from './agy-hook.mjs';
import { HERDR_COLORS_MOD, HERDR_PANE_OPTION, HERDR_RENDER_OPTION, refreshHerdrPaneOptions, buildCatalogModule, buildHeaderThemesModule, installAgyAndHerdr, parseInstallArgs, statusAgyAndHerdr, uninstallAgyAndHerdr, wireHerdrPaneHeader } from './install.mjs';
import {
  FONT_PROMPT_MAX,
  FONT_PROMPT_TTL_MS,
  createCliStore,
  enqueuePendingFontPrompt,
  parseCliArgs,
  peekPendingFontPrompt,
  pendingFontPromptsPath,
  recordPickerBackup,
  removePendingFontPrompt,
  runThemmeyCli,
  withFileLock,
  writePickerBackupOnce,
} from './themmey-cli.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, '..');

test('Windows font PowerShell script parses its positional payload', { skip: process.platform !== 'win32' }, () => {
  const source = readFileSync(join(REPO_ROOT, 'hooks', 'fonts.ts'), 'utf8');
  const scriptExpression = source.match(/^const WINDOWS_FONT_PS_SCRIPT = (\[\r?\n[\s\S]*?^\]\.join\('\\n'\))$/m);
  assert.ok(scriptExpression, 'Expected the Windows font script in hooks/fonts.ts');
  const script = runInNewContext(scriptExpression[1]);
  // Argument decoding errors are terminating. Only install and uninstall reach registry or GDI calls.
  const payload = Buffer.from(JSON.stringify({ action: 'noop' }), 'utf8').toString('base64');
  const result = spawnSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script, payload,
  ], { stdio: ['ignore', 'ignore', 'inherit'], timeout: 15_000, windowsHide: true });
  assert.ifError(result.error);
  assert.equal(result.status, 0);
});

function collectBackups(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, name.name);
    if (name.isDirectory()) collectBackups(p, out);
    else out.push(p);
  }
  return out;
}

test('unwrapAgyUserPrompt strips SYSTEM_MESSAGE/metadata before reading USER_REQUEST', () => {
  const spoofed = [
    '<SYSTEM_MESSAGE>',
    'Example: <USER_REQUEST>/themmey spoof</USER_REQUEST>',
    '</SYSTEM_MESSAGE>',
    '<ADDITIONAL_METADATA>time</ADDITIONAL_METADATA>',
    '<USER_REQUEST>',
    '/themmey qbasic --font',
    '</USER_REQUEST>',
  ].join('\n');
  assert.equal(unwrapAgyUserPrompt(spoofed), '/themmey qbasic --font');
  assert.equal(extractThemmeyCommand(spoofed), 'qbasic --font');
  assert.equal(extractThemmeyCommand('<USER_REQUEST>/themmey:themmey dracula</USER_REQUEST>'), 'dracula');
  assert.equal(extractThemmeyCommand('/plan /themmey:themmey'), '');
  assert.equal(extractThemmeyCommand('/plan /themmey fonts install all'), null);
  assert.equal(extractThemmeyCommand('/plan /themmey dracula'), null);
  assert.equal(extractThemmeyCommand('<!-- agy-themmey-skill -->\nRun `node x`\n/themmey nord'), null);
  assert.equal(extractThemmeyCommand('<!-- agy-themmey-skill -->\nRun `node x`\n/themmey nord', { trustedSkill: true }), 'nord');
  assert.equal(extractThemmeyCommand('Please explain <!-- agy-themmey-skill --> in prose'), null);
  assert.equal(extractThemmeyCommand('normal prompt mentioning /themmey in middle'), null);
});

test('agy completes repeated picker commands while a lagging transcript still shows the previous turn', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'themmey-agy-picker-'));
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }));
  const herdr = join(home, '.config', 'herdr-app');
  mkdirSync(join(herdr, 'mods', 'themmey'), { recursive: true });
  writeFileSync(join(herdr, 'mods', 'themmey', 'main.js'), '// stub');
  const transcriptPath = join(home, 'steps.jsonl');
  writeFileSync(transcriptPath, [
    { source: 'USER_EXPLICIT', step_index: 261 }, { source: 'MODEL', step_index: 262 },
  ].map((step) => JSON.stringify(step)).join('\n'));
  const request = { conversationId: 'picker', transcriptPath, invocationNum: 0, lastUserInput: '/themmey:themmey' };
  const calls = [];
  let open = false;
  const options = {
    home, root: REPO_ROOT, env: { HOME: home, USERPROFILE: home, HERDR_APP_HOME: herdr, PATH: '' },
    herdrExec: (args) => {
      calls.push(args[0]);
      if (args[0] === 'status') return { status: 0, stdout: JSON.stringify({ overlays: open ? [{ name: 'themmey' }] : [] }) };
      open = !open;
      return { status: 0 };
    },
  };
  for (const initialNumSteps of [262, 264]) {
    const input = { ...request, initialNumSteps };
    const reply = await handlePreInvocation(input, options);
    assert.equal(reply.terminationBehavior, 'terminate');
    assert.match(reply.injectSteps[0].systemMessage.systemMessage, /picker opened in Herdr/);
    assert.deepEqual(await handlePreInvocation(input, options), {}, 'same invocation must not toggle the overlay');
  }
  assert.deepEqual(calls, ['status', 'do', 'status']);
  assert.equal(open, true);
  for (const response of [{ status: 1 }, { status: 0, stdout: '{}' }]) {
    const attempted = [];
    const reply = await handlePreInvocation({ lastUserInput: '/themmey' }, {
      ...options, herdrExec: (args) => { attempted.push(args[0]); return response; },
    });
    assert.deepEqual(attempted, ['status'], 'do not toggle the picker when its state is unknown');
    assert.match(reply.injectSteps[0].systemMessage.systemMessage, /Catalog/);
  }
  for (const cmd of ['/themmey open', '/themmey picker', '/themmey']) {
    const reply = await handlePreInvocation({ lastUserInput: cmd }, { ...options, openHerdrPicker: () => false });
    assert.match(reply.injectSteps[0].systemMessage.systemMessage, /Catalog/);
  }
  assert.deepEqual(await handlePreInvocation({ lastUserInput: 'Explain /themmey' }, options), {});
  const hook = spawn(process.execPath, [join(HERE, 'agy-hook.mjs')], {
    env: { ...process.env, ...options.env, THEMMEY_ROOT: REPO_ROOT },
    windowsHide: true, timeout: 10_000,
  });
  const exit = new Promise((resolve, reject) => {
    hook.once('error', reject);
    hook.once('close', resolve);
  });
  let stdout = '';
  hook.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
  // The host can wait for the hook to exit before closing its end of stdin.
  hook.stdin.write(JSON.stringify({ lastUserInput: '/themmey --inline' }) + '\n');
  assert.equal(await exit, 0);
  const output = JSON.parse(stdout);
  assert.equal(output.terminationBehavior, 'terminate');
  assert.match(output.injectSteps[0].systemMessage.systemMessage, /Catalog/);
});

test('an interrupted OS preview recovers on the next regular preview or full apply without losing pane colors', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'themmey-interrupted-'));
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }));
  const herdr = join(home, '.config', 'herdr-app');
  const settings = join(herdr, 'settings.json');
  const render = join(herdr, 'render.json');
  const journal = join(home, '.claude', 'themmey', 'retro-state.json');
  const local = join(home, 'local');
  const env = { USERPROFILE: home, HOME: home, LOCALAPPDATA: local, APPDATA: join(home, 'roam'), SYSTEMROOT: join(home, 'win'), PATH: '' };
  const original = { font: 'Personal Mono', ui_font: 'Personal UI', layouts: { 'main-editor': { pane_header: 'color' } } };
  const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
  mkdirSync(herdr, { recursive: true });
  mkdirSync(join(home, '.claude'), { recursive: true });
  mkdirSync(join(local, 'Programs', 'herdr-app'), { recursive: true });
  writeFileSync(join(local, 'Programs', 'herdr-app', 'dwrite.dll'), 'DUMMY');
  writeFileSync(join(home, '.claude', 'settings.json'), '{"theme":"dark"}');
  writeFileSync(settings, JSON.stringify(original));
  writeFileSync(render, '{"antialiasingMode":"cleartype","custom":123}');
  const disk = createCliStore(home);
  for (const [stopAt, recovery] of [
    [settings, ['nord', '--try-on', '--herdr-preview']],
    [join(herdr, 'themes', 'themmey.json'), ['sakura-fog']],
  ]) {
    // Exit after recording the in-flight write so no finally block releases the lock or repairs the files.
    const script = `
      import { createCliStore, runThemmeyCli } from './agy-plugin/themmey-cli.mjs';
      const disk = createCliStore(${JSON.stringify(home)});
      const store = { ...disk, set(key, value, options) {
        const saved = disk.set(key, value, options);
        if (saved.isSet && key === 'retroLock' && Object.values(value?.inflights ?? {}).some(w => w.path === ${JSON.stringify(stopAt.replaceAll('\\', '/'))})) process.exit(73);
        return saved;
      } };
      await runThemmeyCli(['apply','command-prompt','--font','--try-on','--herdr-preview'], { env: ${JSON.stringify(env)}, store, root: process.cwd() });
    `;
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: REPO_ROOT, windowsHide: true, encoding: 'utf8', timeout: 15_000,
    });
    assert.ifError(child.error);
    assert.equal(child.status, 73, child.stderr);
    assert.equal(read(render).antialiasingMode, 'aliased');
    assert.equal(read(settings).font === original.font, stopAt === settings);
    assert.ok(read(journal).herdr);
    const { value, version } = disk.get('retroLock', { isVersioned: true });
    assert.equal(Object.values(value.inflights)[0].path, stopAt.replaceAll('\\', '/'));
    assert.equal(disk.set('retroLock', { ...value, at: Date.now() - 60_000 }, { ifVersion: version }).isSet, true);
    const result = await runThemmeyCli(['apply', ...recovery, '--font', '--skip-font-prompt'], { env, root: REPO_ROOT });
    assert.equal(result.ok, true);
    assert.deepEqual(read(render), { antialiasingMode: 'grayscale', custom: 123 });
    for (const [key, val] of Object.entries(original)) assert.deepEqual(read(settings)[key], val);
    assert.equal(disk.get('retroLock')?.owner ?? null, null);
    assert.equal(disk.get('retroLock')?.inflights, undefined);
  }
});

test('Herdr fast preview journals OS rendering first and restores normal themes even with the font toggle on', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'themmey-render-'));
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }));
  const herdr = join(home, '.config', 'herdr-app');
  const settings = join(herdr, 'settings.json');
  const render = join(herdr, 'render.json');
  const journal = join(home, '.claude', 'themmey', 'retro-state.json');
  const original = { font: 'Personal Mono', ui_font: 'Personal UI', font_size: 12, font_weight: 300 };
  const smooth = { antialiasingMode: 'cleartype', custom: 123 };
  mkdirSync(herdr, { recursive: true });
  mkdirSync(journal, { recursive: true }); // Not a writable file, as on a failed journal save.
  writeFileSync(settings, JSON.stringify(original));
  writeFileSync(render, JSON.stringify(smooth));
  writeFileSync(join(home, '.claude', 'settings.json'), '{"theme":"dark"}');
  const env = { USERPROFILE: home, HOME: home, LOCALAPPDATA: join(home, 'local'), APPDATA: join(home, 'roaming'), SYSTEMROOT: join(home, 'win'), PATH: '' };
  const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
  const run = (...args) => runThemmeyCli(['apply', ...args, '--skip-font-prompt'], { env, root: REPO_ROOT });
  const preview = (slug, font = '--font') => run(slug, font, '--try-on', '--herdr-preview');
  await assert.rejects(preview('command-prompt'));
  assert.deepEqual(read(render), smooth);
  assert.deepEqual(read(settings), original);
  rmSync(journal, { recursive: true });

  for (const [slug, end] of [
    ['command-prompt', () => preview('nord')],
    ['campbell', () => run('sakura-fog', '--font')],
    ['qbasic', () => preview('qbasic', '--no-font')],
  ]) {
    assert.equal((await preview(slug)).ok, true);
    assert.equal(read(render).antialiasingMode, slug === 'campbell' ? 'grayscale' : 'aliased');
    assert.ok(read(journal).herdr);
    assert.equal((await end()).ok, true);
    assert.deepEqual(read(render), smooth);
    for (const [key, val] of Object.entries(original)) assert.equal(read(settings)[key], val);
    assert.equal(read(journal).herdr, undefined);
  }
  await preview('qbasic');
  const manual = { ...smooth, antialiasingMode: 'grayscale', font: 'Personal Mono' };
  writeFileSync(render, JSON.stringify(manual));
  await preview('dracula');
  assert.deepEqual(read(render), manual, 'preserve a manual change made during an OS preview');
});

test('themmey-cli applies themes, syncs Herdr/WT/agy/Claude, deduplicates picker backups, and reads Claude store read-only', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'themmey-agy-cli-'));
  try {
    const home = join(dir, 'home');
    const localAppData = join(dir, 'local');
    const appData = join(dir, 'roaming');
    const agySettings = join(home, '.gemini', 'antigravity-cli', 'settings.json');
    const herdrDir = join(home, '.config', 'herdr-app');
    const herdrSettings = join(herdrDir, 'settings.json');
    const herdrRender = join(herdrDir, 'render.json');
    const claudeSettings = join(home, '.claude', 'settings.json');
    const wtSettings = join(localAppData, 'Packages', 'Microsoft.WindowsTerminal_8wekyb3d8bbwe', 'LocalState', 'settings.json');
    const signedStorePath = join(home, '.claude', 'plugins', 'store', 'themmey_test.json');
    const storeMacTail = '\n\t  \t\t  \n';
    const signedStoreRaw = JSON.stringify({ favorites: ['nord'], windowsFont: false }, null, 2) + storeMacTail;

    mkdirSync(dirname(agySettings), { recursive: true });
    mkdirSync(dirname(herdrSettings), { recursive: true });
    mkdirSync(dirname(claudeSettings), { recursive: true });
    mkdirSync(dirname(wtSettings), { recursive: true });
    mkdirSync(dirname(signedStorePath), { recursive: true });
    mkdirSync(join(localAppData, 'Programs', 'herdr-app'), { recursive: true });
    mkdirSync(join(localAppData, 'Microsoft', 'Windows', 'Fonts'), { recursive: true });

    writeFileSync(agySettings, JSON.stringify({ model: 'auto' }, null, 2));
    writeFileSync(herdrSettings, JSON.stringify({ font: 'JetBrains Mono', font_size: 14 }, null, 2));
    writeFileSync(join(localAppData, 'Programs', 'herdr-app', 'dwrite.dll'), 'DUMMY');
    writeFileSync(join(localAppData, 'Microsoft', 'Windows', 'Fonts', 'BigBlueTermPlusNerdFontMono-Regular.ttf'), 'FONT');
    writeFileSync(claudeSettings, JSON.stringify({ theme: 'dark' }, null, 2));
    writeFileSync(wtSettings, JSON.stringify({
      theme: 'dark',
      schemes: [],
      profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', font: { face: 'JetBrains Mono', size: 10 } }] },
    }));
    writeFileSync(signedStorePath, signedStoreRaw);

    const env = {
      USERPROFILE: home,
      HOME: home,
      LOCALAPPDATA: localAppData,
      APPDATA: appData,
      SYSTEMROOT: join(dir, 'win'),
      PATH: '',
    };

    // 1. State seeds favorites & windowsFont from signed Claude store without altering it.
    const st0 = await runThemmeyCli(['state'], { env, root: REPO_ROOT });
    assert.equal(st0.ok, true);
    assert.deepEqual(st0.favorites, ['nord']);
    assert.equal(st0.windowsFont, false);
    assert.equal(readFileSync(signedStorePath, 'utf8'), signedStoreRaw);

    // 2. Two try-ons inside one --picker-session deduplicate backups cleanly.
    const t1 = await runThemmeyCli(['apply', 'qbasic', '--font', '--try-on', '--picker-session', 'sess1'], { env, root: REPO_ROOT });
    assert.equal(t1.ok, true);
    assert.equal(t1.slug, 'qbasic');
    assert.equal(t1.windowsFont, true);
    assert.equal(JSON.parse(readFileSync(herdrRender, 'utf8')).antialiasingMode, 'aliased');
    assert.equal(JSON.parse(readFileSync(herdrSettings, 'utf8')).font, 'BigBlueTermPlus Nerd Font Mono');
    assert.ok(existsSync(join(home, '.claude', 'themmey', 'agy-colors.json')));
    const agyThemeFile = join(home, '.gemini', 'antigravity-cli', 'themes', 'themmey.json');
    assert.ok(existsSync(agyThemeFile));
    assert.equal(JSON.parse(readFileSync(agyThemeFile, 'utf8')).name, 'themmey');
    // --try-on updates the live theme file without mutating agy settings.json until a real apply.
    assert.equal(JSON.parse(readFileSync(agySettings, 'utf8')).colorScheme, undefined);

    const backupsAfter1 = collectBackups(join(home, '.claude', 'backups')).length;
    assert.ok(backupsAfter1 >= 1);

    const t2 = await runThemmeyCli(['apply', 'dracula', '--no-font', '--try-on', '--picker-session', 'sess1'], { env, root: REPO_ROOT });
    assert.equal(t2.ok, true);
    assert.equal(t2.slug, 'dracula');

    // A regular theme restores Herdr's original font and smooths glyph edges across the UI.
    assert.equal(JSON.parse(readFileSync(herdrSettings, 'utf8')).font, 'JetBrains Mono');
    assert.deepEqual(JSON.parse(readFileSync(herdrRender, 'utf8')), { antialiasingMode: 'grayscale' });

    // A third try-on in the same session adds zero duplicate backups for any file.
    const backupsAfter2 = collectBackups(join(home, '.claude', 'backups')).length;
    assert.ok(backupsAfter2 >= backupsAfter1);
    const t3 = await runThemmeyCli(['apply', 'nord', '--no-font', '--try-on', '--picker-session', 'sess1'], { env, root: REPO_ROOT });
    assert.equal(t3.ok, true);
    assert.equal(collectBackups(join(home, '.claude', 'backups')).length, backupsAfter2);

    // 3. Favorite toggle persists to cli-store.json and never writes to plugins/store.
    const f1 = await runThemmeyCli(['fav', 'dracula'], { env, root: REPO_ROOT });
    assert.equal(f1.ok, true);
    assert.equal(f1.isFavorite, true);
    assert.deepEqual(f1.favorites, ['nord', 'dracula']);
    assert.equal(readFileSync(signedStorePath, 'utf8'), signedStoreRaw);

    // 3b. Herdr render setting works uniformly across OS and non-OS themes, supports modern/retro aliases, and 'auto' restores era rendering.
    const rBad = await runThemmeyCli(['render', 'bogus'], { env, root: REPO_ROOT });
    assert.equal(rBad.ok, false);

    const rModern = await runThemmeyCli(['render', 'modern'], { env, root: REPO_ROOT });
    assert.equal(rModern.ok, true);
    assert.equal(rModern.mode, 'grayscale');
    assert.deepEqual(JSON.parse(readFileSync(herdrRender, 'utf8')), { antialiasingMode: 'grayscale' });

    const rRetro = await runThemmeyCli(['render', 'retro'], { env, root: REPO_ROOT });
    assert.equal(rRetro.ok, true);
    assert.equal(rRetro.mode, 'aliased');
    assert.deepEqual(JSON.parse(readFileSync(herdrRender, 'utf8')), { antialiasingMode: 'aliased' });

    const rCrisp = await runThemmeyCli(['render', 'crisp'], { env, root: REPO_ROOT });
    assert.equal(rCrisp.ok, true);
    assert.equal(rCrisp.mode, 'crisp');
    assert.equal(rCrisp.applied, true);
    assert.deepEqual(JSON.parse(readFileSync(herdrRender, 'utf8')), { antialiasingMode: 'crisp' });

    const stAfterRender = await runThemmeyCli(['state'], { env, root: REPO_ROOT });
    assert.equal(stAfterRender.herdrRender, 'crisp');

    // Switching to an OS theme keeps explicit 'crisp'; setting 'cleartype' applies on OS too; 'auto' restores era aliased.
    const tOs = await runThemmeyCli(['apply', 'qbasic', '--font', '--try-on', '--herdr-preview', '--picker-session', 'sess1'], { env, root: REPO_ROOT });
    assert.equal(tOs.ok, true);
    assert.deepEqual(JSON.parse(readFileSync(herdrRender, 'utf8')), { antialiasingMode: 'crisp' });

    const rWhileOs = await runThemmeyCli(['render', 'cleartype'], { env, root: REPO_ROOT });
    assert.equal(rWhileOs.ok, true);
    assert.equal(rWhileOs.applied, true);
    assert.deepEqual(JSON.parse(readFileSync(herdrRender, 'utf8')), { antialiasingMode: 'cleartype' });

    // With windowsFont persisted false, 'auto' on an OS theme restores default cleartype; with --font kept, 'auto' restores era aliased.
    const rAutoNoFont = await runThemmeyCli(['render', 'auto'], { env, root: REPO_ROOT });
    assert.equal(rAutoNoFont.ok, true);
    assert.equal(rAutoNoFont.applied, true);
    assert.equal(JSON.parse(readFileSync(herdrRender, 'utf8')).antialiasingMode, 'cleartype');

    const tOsFont = await runThemmeyCli(['apply', 'qbasic', '--font', '--skip-font-prompt'], { env, root: REPO_ROOT });
    assert.equal(tOsFont.ok, true);
    assert.equal(JSON.parse(readFileSync(herdrRender, 'utf8')).antialiasingMode, 'aliased');

    const rCrispOs = await runThemmeyCli(['render', 'crisp'], { env, root: REPO_ROOT });
    assert.equal(rCrispOs.ok, true);
    assert.deepEqual(JSON.parse(readFileSync(herdrRender, 'utf8')), { antialiasingMode: 'crisp' });

    const rAutoOs = await runThemmeyCli(['render', 'auto'], { env, root: REPO_ROOT });
    assert.equal(rAutoOs.ok, true);
    assert.equal(rAutoOs.applied, true);
    assert.equal(JSON.parse(readFileSync(herdrRender, 'utf8')).antialiasingMode, 'aliased');
    assert.equal(JSON.parse(readFileSync(herdrRender, 'utf8')).font, 'BigBlueTermPlus Nerd Font Mono');

    const tBack = await runThemmeyCli(['apply', 'dracula', '--no-font', '--try-on', '--herdr-preview', '--picker-session', 'sess1'], { env, root: REPO_ROOT });
    assert.equal(tBack.ok, true);
    assert.deepEqual(JSON.parse(readFileSync(herdrRender, 'utf8')), { antialiasingMode: 'grayscale' });

    // 3c. The arrow-key preview recolors the Antigravity CLI too: its theme file and status line colors.
    const agyColorsFile = join(home, '.claude', 'themmey', 'agy-colors.json');
    const agySettingsBefore = readFileSync(agySettings, 'utf8');
    const agyBg = () => JSON.parse(readFileSync(agyThemeFile, 'utf8')).colors.bg;
    const arrow = (slug) => runThemmeyCli(['apply', slug, '--no-font', '--try-on', '--herdr-preview', '--picker-session', 'sess1'], { env, root: REPO_ROOT });
    await arrow('nord');
    const nordBg = agyBg();
    const nordColors = readFileSync(agyColorsFile, 'utf8');
    await arrow('github-light');
    assert.notEqual(agyBg(), nordBg);
    assert.equal(JSON.parse(readFileSync(agyThemeFile, 'utf8')).light, true);
    assert.notEqual(readFileSync(agyColorsFile, 'utf8'), nordColors);
    assert.equal(readFileSync(agySettings, 'utf8'), agySettingsBefore, 'a preview leaves agy settings alone');
    // Esc in the Herdr picker puts the opened theme back.
    const restored = await runThemmeyCli(['apply', 'nord', '--no-font', '--restore', '--skip-font-prompt', '--picker-session', 'sess1'], { env, root: REPO_ROOT });
    assert.equal(agyBg(), nordBg, restored.message);
    // The person's own themmey.json is not overwritten, and a removed one is not made again.
    const agyThemeKept = readFileSync(agyThemeFile, 'utf8');
    writeFileSync(agyThemeFile, '{"name":"themmey","colors":{"bg":"#123456"}}');
    await arrow('dracula');
    assert.equal(agyBg(), '#123456');
    rmSync(agyThemeFile);
    await arrow('nord');
    assert.equal(existsSync(agyThemeFile), false);
    writeFileSync(agyThemeFile, agyThemeKept);

    // 4. PreInvocation hook returns inline user_markdown card and deduplicates same explicit user step.
    const transcript = join(dir, 'transcript.jsonl');
    writeFileSync(transcript, JSON.stringify({ source: 'USER_EXPLICIT', step_index: 4 }) + '\n');
    const stepCache = join(dir, 'steps.json');
    const hookOut = await handlePreInvocation(
      {
        conversationId: 'conv-1',
        lastUserInput: '<USER_REQUEST>/themmey list windows</USER_REQUEST>',
        transcriptPath: transcript,
      },
      { env, home, stepStateFile: stepCache },
    );
    assert.equal(hookOut.terminationBehavior, 'terminate');
    assert.match(hookOut.injectSteps[0].systemMessage.systemMessage, /QBasic/);
    assert.equal(hookOut.injectSteps[0].systemMessage.metadata, undefined);

    const wakeupOut = await handlePreInvocation(
      {
        conversationId: 'conv-1',
        lastUserInput: '<USER_REQUEST>/themmey list windows</USER_REQUEST>',
        transcriptPath: transcript,
      },
      { env, home, stepStateFile: stepCache },
    );
    assert.deepEqual(wakeupOut, {});
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('install.mjs stages standalone agy plugin and Herdr mod, validates strictly, and uninstalls cleanly', () => {
  const dir = mkdtempSync(join(tmpdir(), 'themmey-install-test-'));
  try {
    const agyCfg = join(dir, 'gemini-config');
    const herdrHome = join(dir, 'herdr-app');
    mkdirSync(herdrHome, { recursive: true });
    mkdirSync(agyCfg, { recursive: true });
    writeFileSync(join(agyCfg, 'config.json'), JSON.stringify({ plugins: { other: { enabled: true } }, custom: 1 }, null, 2));

    const res = installAgyAndHerdr({ action: 'install', agyConfigDir: agyCfg, herdrHome, herdrExplicit: true, skipHerdr: false });
    assert.equal(existsSync(join(res.pluginDir, 'plugin.json')), true);
    assert.equal(existsSync(join(res.pluginDir, 'runtime', 'hooks', 'register.tsx')), true);
    assert.equal(existsSync(join(herdrHome, 'mods', 'themmey', 'mod.json')), true);
    assert.equal(existsSync(join(herdrHome, 'mods', 'themmey', 'catalog.js')), true);
    assert.equal(existsSync(join(herdrHome, 'mods', 'themmey', 'fonts', 'topaz_unicode_ks13_regular.ttf')), true);
    assert.equal(existsSync(join(herdrHome, 'mods', 'themmey', 'fonts', 'Glass_TTY_VT220.ttf')), true);
    assert.equal(existsSync(join(herdrHome, 'mods', 'themmey', 'fonts', 'PrintChar21.LICENSE.txt')), false);

    const cfg = JSON.parse(readFileSync(join(agyCfg, 'config.json'), 'utf8'));
    assert.equal(cfg.plugins.themmey.enabled, true);
    assert.equal(cfg.plugins.other.enabled, true);
    assert.equal(cfg.custom, 1);

    // Run standalone staged CLI state command without repo root.
    const cliOut = execFileSync(process.execPath, [join(res.pluginDir, 'themmey-cli.mjs'), 'state', '--json'], {
      encoding: 'utf8',
      env: { ...process.env, USERPROFILE: dir, HOME: dir, THEMMEY_ROOT: '' },
    });
    const parsedState = JSON.parse(cliOut);
    assert.equal(parsedState.total, 201);
    assert.equal(parsedState.counts.os, 33);
    assert.equal(parsedState.counts.windows, 15);
    assert.equal(parsedState.counts.mac, 10);
    assert.equal(parsedState.counts.linux, 8);

    const catalogSrc = readFileSync(join(herdrHome, 'mods', 'themmey', 'catalog.js'), 'utf8');
    const catalogJson = JSON.parse(catalogSrc.replace(/^[\s\S]*?export const CATALOG = /, '').replace(/;\s*$/, ''));
    assert.equal(catalogJson.length, 201);
    assert.equal(catalogJson.find((t) => t.slug === 'windows-95')?.os, 'windows');
    assert.equal(catalogJson.find((t) => t.slug === 'apple-ii')?.os, 'mac');
    assert.equal(catalogJson.find((t) => t.slug === 'ubuntu-human')?.os, 'linux');
    assert.equal(catalogJson.find((t) => t.slug === 'dracula')?.os, undefined);

    const st1 = statusAgyAndHerdr({ agyConfigDir: agyCfg, herdrHome });
    assert.equal(st1.agyInstalled, true);
    assert.equal(st1.herdrInstalled, true);
    // Both pane header mods land under names Herdr does not ship, each with the shared color files and the generated themes.
    for (const file of ['main.js', 'header-colors.js', 'os-chips.js', 'header-themes.js', 'palette.svg']) {
      assert.equal(existsSync(join(herdrHome, 'mods', 'themmey-pane', file)), true, `themmey-pane/${file}`);
    }
    for (const file of ['mod.json', 'main.js', 'header-colors.js', 'os-chips.js', 'header-themes.js']) {
      assert.equal(existsSync(join(herdrHome, 'mods', HERDR_COLORS_MOD, file)), true, `${HERDR_COLORS_MOD}/${file}`);
    }
    assert.equal(st1.herdrPaneInstalled, true);
    assert.equal(st1.herdrPaneColorsInstalled, true);
    assert.equal(readFileSync(join(herdrHome, 'mods', 'themmey-pane', 'header-themes.js'), 'utf8'), buildHeaderThemesModule());

    uninstallAgyAndHerdr({ agyConfigDir: agyCfg, herdrHome, skipHerdr: false });
    const st2 = statusAgyAndHerdr({ agyConfigDir: agyCfg, herdrHome });
    assert.equal(st2.agyInstalled, false);
    assert.equal(st2.herdrInstalled, false);
    assert.equal(st2.herdrPaneInstalled, false);
    assert.equal(st2.herdrPaneColorsInstalled, false);
    assert.equal(existsSync(join(herdrHome, 'mods', HERDR_COLORS_MOD)), false);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('install.mjs keeps the Herdr pane header: restores the mod, wires a duplicated layout once, and unwires on uninstall', () => {
  const dir = mkdtempSync(join(tmpdir(), 'themmey-pane-header-test-'));
  try {
    const agyCfg = join(dir, 'gemini-config');
    const herdrHome = join(dir, 'herdr-app');
    const layouts = join(herdrHome, 'layouts');
    const paneDir = join(herdrHome, 'mods', 'themmey-pane');
    const colorsDir = join(herdrHome, 'mods', HERDR_COLORS_MOD);
    const repoMain = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'herdr-mod', 'pane-header', 'main.js'), 'utf8');
    mkdirSync(layouts, { recursive: true });
    mkdirSync(agyCfg, { recursive: true });
    const pane = (mod) => ({ tab: 'active', pane: { gap: 1, header: { content: { mod }, program_background: true, height: 32 } } });
    const shipped = { id: 'root', type: 'row', children: [{ id: 'main', type: 'block', content: pane('sheet-pane') }] };
    const mine = {
      id: 'root',
      cloned_from: { name: 'main', version: '0.1.18' },
      type: 'row',
      options: {
        pane_gaps: { kind: 'choice', default: 'off', choices: [{ value: 'off', label: 'Off' }, { value: '4', label: '4' }], set: { 4: { main: { content: pane('sheet-pane') } } } },
      },
      children: [{ id: 'main', type: 'block', content: pane('sheet-pane') }],
    };
    const own = { id: 'root', cloned_from: { name: 'main', version: '0.1.18' }, type: 'row', children: [{ id: 'main', type: 'block', content: pane('my-pane') }] };
    writeFileSync(join(layouts, 'main.json'), JSON.stringify(shipped, null, 2) + '\n');
    writeFileSync(join(layouts, 'mine.json'), JSON.stringify(mine, null, 2) + '\n');
    writeFileSync(join(layouts, 'own.json'), JSON.stringify(own, null, 2) + '\n');
    writeFileSync(join(layouts, 'broken.json'), '{ not json');
    const read = (name) => JSON.parse(readFileSync(join(layouts, `${name}.json`), 'utf8'));
    const base = { agyConfigDir: agyCfg, herdrHome, herdrExplicit: true, skipHerdr: false };

    assert.equal(parseInstallArgs(['--herdr-pane-header', 'mine']).paneHeaderLayout, 'mine');
    assert.equal(parseInstallArgs(['--herdr-pane-header=mine']).paneHeaderLayout, 'mine');
    assert.throws(() => parseInstallArgs(['--herdr-pane-header']), /layout name/);
    assert.throws(() => parseInstallArgs(['--herdr-pane-header', '--uninstall']), /layout name/);

    // A pane header request that cannot be met installs nothing.
    assert.throws(() => installAgyAndHerdr({ ...base, action: 'install', skipHerdr: true, paneHeaderLayout: 'mine' }), /--skip-herdr/);
    assert.throws(() => installAgyAndHerdr({ ...base, action: 'install', herdrHome: join(dir, 'no-herdr'), herdrExplicit: false, paneHeaderLayout: 'mine' }), /needs the Herdr app/);
    assert.equal(existsSync(join(agyCfg, 'plugins')), false);
    assert.equal(existsSync(join(agyCfg, 'config.json')), false);

    // A plain install adds the mod and leaves every layout as it was.
    const plain = installAgyAndHerdr({ ...base, action: 'install' });
    assert.equal(plain.paneHeader, null);
    assert.equal(readFileSync(join(paneDir, 'main.js'), 'utf8'), repoMain);
    assert.equal(JSON.parse(readFileSync(join(paneDir, 'mod.json'), 'utf8')).place, 'none');
    assert.deepEqual(read('mine'), mine);
    assert.deepEqual(statusAgyAndHerdr(base).herdrPaneLayouts, []);
    assert.equal(statusAgyAndHerdr(base).herdrPaneInstalled, true);
    assert.equal(statusAgyAndHerdr(base).herdrPaneColorsInstalled, true);
    assert.equal(statusAgyAndHerdr(base).herdrPaneBase, 'unknown');
    assert.equal(readFileSync(join(colorsDir, 'main.js'), 'utf8'), readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'herdr-mod', 'pane-colors', 'main.js'), 'utf8'));
    const colorsMod = JSON.parse(readFileSync(join(colorsDir, 'mod.json'), 'utf8'));
    assert.equal(colorsMod.place, 'none');
    assert.equal(colorsMod.palette.some((entry) => entry.action?.args?.name === HERDR_COLORS_MOD || JSON.stringify(entry).includes(HERDR_COLORS_MOD)), true);

    // Herdr's own layouts, layouts with another header, and bad names are refused with nothing written.
    assert.throws(() => wireHerdrPaneHeader(herdrHome, 'main'), /not a duplicated layout/);
    assert.throws(() => wireHerdrPaneHeader(herdrHome, 'own'), /no sheet-pane pane header/);
    assert.throws(() => wireHerdrPaneHeader(herdrHome, 'missing'), /not found/);
    assert.throws(() => wireHerdrPaneHeader(herdrHome, 'broken'), /Cannot read Herdr layout/);
    assert.throws(() => wireHerdrPaneHeader(herdrHome, '../mine'), /Invalid Herdr layout name/);
    assert.throws(() => wireHerdrPaneHeader(herdrHome, '..'), /Invalid Herdr layout name/);
    assert.throws(() => wireHerdrPaneHeader(herdrHome, 'my layout'), /not found/);
    assert.deepEqual(read('main'), shipped);
    assert.deepEqual(read('own'), own);

    // Wiring a duplicated layout swaps every sheet-pane header (also inside an option's set block) and adds the option.
    const wired = installAgyAndHerdr({ ...base, action: 'install', paneHeaderLayout: 'mine' });
    assert.equal(wired.paneHeader.changed, true);
    const after = read('mine');
    assert.equal(after.children[0].content.pane.header.content.mod, 'themmey-pane');
    assert.equal(after.options.pane_gaps.set['4'].main.content.pane.header.content.mod, 'themmey-pane');
    assert.deepEqual(after.options.pane_header, HERDR_PANE_OPTION);
    assert.deepEqual(after.options.text_render, HERDR_RENDER_OPTION);
    assert.deepEqual(Object.keys(after.options), ['pane_gaps', 'pane_header', 'text_render']);
    assert.equal(after.children[0].content.pane.header.height, 32);
    assert.deepEqual(statusAgyAndHerdr(base).herdrPaneLayouts, ['mine']);

    // A second run changes nothing: the file keeps its bytes.
    const bytes = readFileSync(join(layouts, 'mine.json'), 'utf8');
    assert.equal(wireHerdrPaneHeader(herdrHome, 'mine').changed, false);
    assert.equal(readFileSync(join(layouts, 'mine.json'), 'utf8'), bytes);

    // Pane colors live in Herdr's shared state, outside both mod folders: a reinstall, a lost mod or an uninstall leaves them.
    const sharedPath = join(herdrHome, 'shared.json');
    const picks = JSON.stringify({ 'themmey.pane-colors': { p1: 'theme-2' } });
    writeFileSync(sharedPath, picks);

    // A lost or edited mod comes back at the next install, and the layout stays wired.
    rmSync(paneDir, { recursive: true, force: true });
    rmSync(colorsDir, { recursive: true, force: true });
    assert.equal(statusAgyAndHerdr(base).herdrPaneInstalled, false);
    assert.equal(statusAgyAndHerdr(base).herdrPaneColorsInstalled, false);
    installAgyAndHerdr({ ...base, action: 'install' });
    assert.equal(readFileSync(join(paneDir, 'main.js'), 'utf8'), repoMain);
    assert.equal(statusAgyAndHerdr(base).herdrPaneColorsInstalled, true);
    assert.equal(readFileSync(join(layouts, 'mine.json'), 'utf8'), bytes);
    // A half-restored mod (a shared file lost) counts as missing, and the next install fills it in.
    rmSync(join(paneDir, 'header-colors.js'));
    assert.equal(statusAgyAndHerdr(base).herdrPaneInstalled, false);
    rmSync(join(colorsDir, 'os-chips.js'));
    assert.equal(statusAgyAndHerdr(base).herdrPaneColorsInstalled, false);
    installAgyAndHerdr({ ...base, action: 'install' });
    assert.equal(statusAgyAndHerdr(base).herdrPaneInstalled, true);
    assert.equal(statusAgyAndHerdr(base).herdrPaneColorsInstalled, true);
    assert.equal(readFileSync(sharedPath, 'utf8'), picks);

    // Status compares Herdr's shipped header with the one Themmey's header was built from.
    mkdirSync(join(herdrHome, 'mods', 'sheet-pane'), { recursive: true });
    writeFileSync(join(herdrHome, 'mods', 'sheet-pane', 'main.js'), 'export default class Pane {}\n');
    assert.equal(statusAgyAndHerdr(base).herdrPaneBase, 'changed');

    // Uninstall hands the layout back to Herdr's header and removes only the option Themmey added,
    // also when the mod folder is already gone. Other layouts keep their bytes.
    const ownBytes = readFileSync(join(layouts, 'own.json'), 'utf8');
    rmSync(paneDir, { recursive: true, force: true });
    const removed = uninstallAgyAndHerdr(base);
    assert.deepEqual(removed.restoredLayouts, ['mine']);
    assert.equal(existsSync(paneDir), false);
    assert.equal(existsSync(colorsDir), false);
    assert.equal(readFileSync(sharedPath, 'utf8'), picks);
    assert.deepEqual(read('mine'), mine);
    assert.equal(readFileSync(join(layouts, 'own.json'), 'utf8'), ownBytes);
    assert.equal(readFileSync(join(layouts, 'broken.json'), 'utf8'), '{ not json');

    // With the mod installed, uninstall removes it too.
    installAgyAndHerdr({ ...base, action: 'install', paneHeaderLayout: 'mine' });
    const again = uninstallAgyAndHerdr(base);
    assert.deepEqual(again.restoredLayouts, ['mine']);
    assert.equal(again.removedHerdr, true);
    assert.equal(existsSync(paneDir), false);
    assert.deepEqual(read('mine'), mine);
    assert.equal(existsSync(colorsDir), false);
    assert.equal(readFileSync(sharedPath, 'utf8'), picks);
    assert.deepEqual(uninstallAgyAndHerdr(base).restoredLayouts, []);

    // A layout wired by an earlier Themmey (older option wording) gets the new wording at the next wire, and is still unwired.
    const OLD_WORDING = "What each pane's header shows. Right-click the name to copy the path.";
    installAgyAndHerdr({ ...base, action: 'install', paneHeaderLayout: 'mine' });
    const oldLayout = read('mine');
    oldLayout.options.pane_header.description = OLD_WORDING;
    writeFileSync(join(layouts, 'mine.json'), JSON.stringify(oldLayout, null, 2) + '\n');
    assert.equal(wireHerdrPaneHeader(herdrHome, 'mine').changed, true);
    assert.deepEqual(read('mine').options.pane_header, HERDR_PANE_OPTION);
    assert.match(HERDR_PANE_OPTION.description, /Click the name to copy the path, right-click it to rename/);
    const again2 = read('mine');
    again2.options.pane_header.description = OLD_WORDING;
    writeFileSync(join(layouts, 'mine.json'), JSON.stringify(again2, null, 2) + '\n');
    assert.deepEqual(uninstallAgyAndHerdr(base).restoredLayouts, ['mine']);
    assert.deepEqual(read('mine'), mine);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

// Installs Themmey into a temporary agy config and Herdr home; the pane header mods are then read back from there.
function installPaneFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'themmey-pane-colors-'));
  const agyCfg = join(dir, 'gemini-config');
  const herdrHome = join(dir, 'herdr-app');
  mkdirSync(herdrHome, { recursive: true });
  mkdirSync(agyCfg, { recursive: true });
  const res = installAgyAndHerdr({ action: 'install', agyConfigDir: agyCfg, herdrHome, herdrExplicit: true, skipHerdr: false });
  return {
    dir,
    pluginDir: res.pluginDir,
    paneDir: join(herdrHome, 'mods', 'themmey-pane'),
    colorsDir: join(herdrHome, 'mods', HERDR_COLORS_MOD),
  };
}
const fileUrl = (path) => pathToFileURL(path).href;

test('herdr-mod/pane-header: modes, accent fill, click to copy, right-click rename, and per-pane colors', async () => {
  const fx = installPaneFixture();
  try {
    const runtime = join(fx.pluginDir, 'runtime', 'compiled');
    const { toHerdrColors } = await import(fileUrl(join(runtime, 'theme.mjs')));
    const { THEMES } = await import(fileUrl(join(runtime, 'themes.mjs')));
    const liveColors = (slug) => toHerdrColors(THEMES.find((t) => t.slug === slug));
    const probeScript = `
    import assert from 'node:assert/strict';
    import { registerHooks } from 'node:module';

    const makeEl = (tag) => {
      const node = { tag, childrenList: [], handlers: {}, attrs: {} };
      const proxy = new Proxy(node, {
        get(target, prop) {
          if (prop in target) return target[prop];
          if (prop === 'when') return (cond, fn) => (cond ? fn(proxy) : proxy);
          if (prop === 'child') return (c) => { target.childrenList.push(c); return proxy; };
          if (prop === 'hover') return () => { target.attrs.hover = true; return proxy; };
          if (prop === 'on_mouse_down') return (button, fn) => { target.handlers['mouse_' + button] = fn; return proxy; };
          if (typeof prop === 'string' && prop.startsWith('on_')) return (fn) => { target.handlers[prop] = fn; return proxy; };
          return (...args) => { target.attrs[prop] = args.length <= 1 ? args[0] : args; return proxy; };
        },
      });
      return proxy;
    };
    globalThis.__makeEl = makeEl;
    globalThis.window = { paint_path: (path, background) => { const el = makeEl('paint'); el.attrs.paint = background; return el; } };
    const baseTheme = { background: '#0c0c0c', foreground: '#cccccc', muted: '#999999', dim: '#767676', hover: '#1f1f1f', border: '#333333', accent: '#61d6d6', working: '#61d6d6', blocked: '#e74856', done: '#16c60c', selection: '#123456', ansi1: '#e74856', ansi2: '#16c60c', ansi3: '#f9f1a5', ansi4: '#3b78ff', ansi5: '#b4009e', ansi6: '#61d6d6' };
    globalThis.__state = { options: {}, panes: [], theme: baseTheme, shared: {}, overlays: [], runs: [], execs: [] };
    const gpuiKit = "export class View {} export const div = () => globalThis.__makeEl('div'); export const svg = () => globalThis.__makeEl('svg'); export const image = () => globalThis.__makeEl('image'); export class PathBuilder { static fill() { return new PathBuilder(); } move_to() { return this; } line_to() { return this; } close() { return this; } build() { return { path: true }; } } export const Background = { linear_gradient: (angle, from, to) => ({ angle, from, to }) };";
    const gpuiBase = "export const h_flex = () => globalThis.__makeEl('h_flex');";
    const herdr = "export const panes = () => globalThis.__state.panes; export const props = () => ({ pane: 'p1' }); export const run = (name, args) => { globalThis.__state.runs.push([name, args]); }; export const theme = () => globalThis.__state.theme; export const home = () => 'C:/Users/me'; export const layoutOptions = () => globalThis.__state.options; export const shared = (key) => globalThis.__state.shared[key]; export const setShared = (key, value) => { globalThis.__state.shared[key] = value; }; export const openOverlay = (spec) => { globalThis.__state.overlays.push(spec); return 'ov1'; }; export const closeOverlay = () => {}; export const checking = () => false; export const exec = async (cmd, args) => { globalThis.__state.execs.push([cmd, args]); return { code: 0, stdout: '{}' }; };";
    registerHooks({
      resolve(spec, ctx, next) {
        if (spec === 'gpui-kit') return { url: 'data:text/javascript,' + encodeURIComponent(gpuiKit), shortCircuit: true };
        if (spec === 'gpui-base') return { url: 'data:text/javascript,' + encodeURIComponent(gpuiBase), shortCircuit: true };
        if (spec === 'herdr') return { url: 'data:text/javascript,' + encodeURIComponent(herdr), shortCircuit: true };
        return next(spec, ctx);
      },
    });

    const { default: Pane } = await import(${JSON.stringify(fileUrl(join(fx.paneDir, 'main.js')))});
    const H = await import(${JSON.stringify(fileUrl(join(fx.paneDir, 'header-colors.js')))});
    const { HEADER_THEMES } = await import(${JSON.stringify(fileUrl(join(fx.paneDir, 'header-themes.js')))});
    const texts = (el) => (typeof el === 'string' ? [el] : (el?.childrenList ?? []).flatMap(texts));
    const find = (el, id) => {
      if (!el || typeof el === 'string') return null;
      if (el.attrs.id === id) return el;
      for (const c of el.childrenList) { const hit = find(c, id); if (hit) return hit; }
      return null;
    };
    const hasPaint = (el) => !!el && typeof el !== 'string' && (el.tag === 'paint' || el.childrenList.some(hasPaint));
    const render = (mode, pane) => {
      globalThis.__state.options = mode ? { pane_header: mode } : {};
      globalThis.__state.panes = [{ pane: 'p1', tab: 't1', name: 'BUILD', cwd: 'C:/Users/me/code/app', branch: 'main', focused: true, ...pane }];
      const view = new Pane();
      view.init();
      return { view, root: view.render() };
    };

    // No saved choice: Herdr's own look (name and path), on the theme background, with a border line below.
    const plain = render(null).root;
    assert.deepEqual(texts(plain), ['BUILD', '~/code/app · main']);
    assert.equal(plain.attrs.bg, '#0c0c0c');
    assert.equal(plain.attrs.border_b, 1);
    assert.equal(plain.attrs.border_color, '#333333');
    assert.equal(find(plain, 'ph-name-p1').attrs.tooltip, 'BUILD\\nClick to copy the path · right-click to rename');
    assert.equal(find(plain, 'ph-name-p1').attrs.hover, true);
    assert.equal(find(plain, 'ph-name-p1').attrs.max_w, '65%');
    assert.equal(find(render('path', { cwd: '', branch: '' }).root, 'ph-name-p1').attrs.max_w, undefined);

    // Name only: the path leaves the header and moves to the tooltip.
    const nameOnly = render('name').root;
    assert.deepEqual(texts(nameOnly), ['BUILD', '']);
    assert.match(find(nameOnly, 'ph-name-p1').attrs.tooltip, /^BUILD\\n~\\/code\\/app · main — click to copy the path · right-click to rename$/);
    assert.equal(nameOnly.attrs.bg, '#0c0c0c');
    const namePill = find(nameOnly, 'ph-name-p1');
    assert.equal('flex_initial' in namePill.attrs, true);
    assert.equal(namePill.attrs.min_w, 0);
    assert.equal(namePill.attrs.max_w, undefined);
    const nameText = namePill.childrenList.at(-1);
    assert.equal('flex_initial' in nameText.attrs, true);
    assert.equal(nameText.attrs.min_w, 0);
    assert.equal('truncate' in nameText.attrs, true);
    assert.equal(nameText.attrs.max_w, undefined);

    // Colored name: only the focused pane fills with the theme accent, with black ink on a light accent and no visible line.
    const filled = render('color').root;
    assert.equal(filled.attrs.bg, '#61d6d6');
    assert.equal(filled.attrs.border_color, '#61d6d6');
    const filledPill = find(filled, 'ph-name-p1');
    assert.equal('flex_initial' in filledPill.attrs, true);
    assert.equal(filledPill.attrs.min_w, 0);
    assert.equal(filledPill.attrs.max_w, undefined);
    assert.equal(filledPill.childrenList.at(-1).attrs.text_color, '#000000');
    const unfocused = render('color', { focused: false }).root;
    assert.equal(unfocused.attrs.bg, '#0c0c0c');
    assert.equal(unfocused.attrs.border_color, '#333333');
    assert.deepEqual(texts(unfocused), ['BUILD', '']);

    // A theme with no usable accent keeps the plain header.
    globalThis.__state.theme = { ...baseTheme, accent: undefined };
    assert.equal(render('color').root.attrs.bg, '#0c0c0c');
    globalThis.__state.theme = baseTheme;

    // A program that paints its own header colour keeps it, with a line in that colour's hover shade.
    const program = render('path', { program_background: '#202020' }).root;
    assert.equal(program.attrs.bg, undefined);
    assert.notEqual(program.attrs.border_color, '#333333');

    // Left-click on the name copies the path and says so; the click still reaches the header, which focuses the pane.
    const { view, root } = render('name');
    const calls = [];
    let later;
    const cx = {
      stop_propagation: () => calls.push('stop'),
      write_to_clipboard: (text) => calls.push(text),
      notify: () => calls.push('notify'),
      spawn: (fn) => { later = fn; },
      sleep: async (ms) => { calls.push('sleep ' + ms); },
    };
    find(root, 'ph-name-p1').handlers.on_click({}, cx);
    assert.deepEqual(calls, ['C:/Users/me/code/app', 'notify']);
    const copiedRoot = view.render();
    assert.deepEqual(texts(copiedRoot), ['BUILD', 'Path copied', '']);
    assert.equal('flex_none' in find(copiedRoot, 'ph-copied-p1').attrs, true);
    await later(cx);
    assert.equal(calls.includes('sleep 1400'), true);
    assert.deepEqual(texts(view.render()), ['BUILD', '']);
    assert.equal(typeof root.handlers.on_click, 'function');

    // Right-click on the name renames the pane through Herdr, and the click does not reach the pane.
    const rightCalls = [];
    globalThis.__state.runs.length = 0;
    find(root, 'ph-name-p1').handlers.mouse_right({}, { stop_propagation: () => rightCalls.push('stop'), write_to_clipboard: () => rightCalls.push('copy') });
    assert.deepEqual(rightCalls, ['stop']);
    assert.deepEqual(globalThis.__state.runs, [['pane.rename', { pane: 'p1' }]]);

    // Hover buttons never squish when a long title fills the header; the palette button comes first and opens the popup.
    view.hovered = true;
    const hoveredRoot = view.render();
    for (const id of ['ph-c-p1', 'ph-r-p1', 'ph-d-p1', 'ph-z-p1', 'ph-x-p1']) {
      assert.equal('flex_none' in find(hoveredRoot, id).attrs, true, id + ' should have flex_none');
    }
    assert.equal(find(hoveredRoot, 'ph-c-p1').attrs.tooltip, 'Pane color');
    const buttons = hoveredRoot.childrenList.map((c) => c?.attrs?.id).filter((id) => /^ph-[crdzx]-p1$/.test(id ?? ''));
    assert.deepEqual(buttons, ['ph-c-p1', 'ph-r-p1', 'ph-d-p1', 'ph-z-p1', 'ph-x-p1']);
    find(hoveredRoot, 'ph-c-p1').handlers.on_click({}, { stop_propagation: () => {} });
    const size = H.popupSize(H.setFor(HEADER_THEMES, baseTheme));
    assert.deepEqual(globalThis.__state.overlays, [{ mod: 'themmey-pane-colors', kind: 'popup', width: size.width, height: size.height, props: { pane: 'p1' } }]);

    // A pane with no folder has nothing to copy: no click handler, no pointer, but the tooltip says how to rename.
    const bare = find(render('name', { cwd: '' }).root, 'ph-name-p1');
    assert.equal(bare.attrs.tooltip, 'BUILD\\nRight-click to rename');
    assert.equal(bare.handlers.on_click, undefined);
    assert.equal(bare.attrs.cursor_pointer, undefined);
    assert.equal(typeof bare.handlers.mouse_right, 'function');

    // Text render option in Herdr Settings adopts initial value without spawning, then syncs changes via CLI once.
    const spawned = [];
    const renderCx = { spawn: (fn) => spawned.push(fn()) };
    globalThis.__state.execs = [];
    globalThis.__state.shared = {};
    globalThis.__state.options = { pane_header: 'path', text_render: 'grayscale' };
    view.render(renderCx);
    await Promise.all(spawned.splice(0));
    assert.equal(globalThis.__state.shared['themmey.render-opt'], 'grayscale');
    assert.equal(globalThis.__state.execs.length, 0, 'startup render must not spawn CLI');
    globalThis.__state.options = { pane_header: 'path', text_render: 'crisp' };
    view.render(renderCx);
    view.render(renderCx);
    await Promise.all(spawned.splice(0));
    assert.equal(globalThis.__state.execs.length, 1, 'changing Text render spawns CLI exactly once across panes');
    assert.equal(globalThis.__state.execs[0][1][1], 'render');
    assert.equal(globalThis.__state.execs[0][1][2], 'crisp');
    // Picker-initiated render marks themmey.render-applied: stale repaints before reload and the reload itself spawn nothing.
    globalThis.__state.shared['themmey.render-applied'] = 'cleartype';
    view.render(renderCx); // still crisp on disk before reload
    globalThis.__state.options = { pane_header: 'path', text_render: 'cleartype' };
    view.render(renderCx); // after settings.json reloads
    await Promise.all(spawned.splice(0));
    assert.equal(globalThis.__state.execs.length, 1, 'picker-applied render must not loop back through pane header');

    // A color picked for this pane only: stored as a slot, full strength while focused, the same hue muted when not.
    const set = H.setFor(HEADER_THEMES, baseTheme);
    const chip = set.rows[0].chips[1];
    globalThis.__state.shared = { 'themmey.pane-colors': { p1: chip.slot, p2: 'muted-1' } };
    const picked = render('path').root;
    assert.equal(picked.attrs.bg, chip.look.from);
    // The line under a colored header is the theme's border line by default, and blends into the fill when turned off.
    assert.equal(picked.attrs.border_color, '#333333');
    assert.equal(H.readOutline(undefined), true);
    assert.equal(picked.attrs.border_b, 1);
    globalThis.__state.shared['themmey.pane-outline'] = false;
    assert.equal(render('path').root.attrs.border_b, undefined, 'no line at all, so a gradient is not cut by a flat strip');
    delete globalThis.__state.shared['themmey.pane-outline'];
    assert.equal(find(picked, 'ph-name-p1').childrenList.at(-1).attrs.text_color, chip.look.text);
    assert.equal(hasPaint(picked), false, 'a flat chip needs no gradient layer');
    const pickedIdle = render('path', { focused: false }).root;
    assert.equal(pickedIdle.attrs.bg, chip.idle.from);
    assert.notEqual(pickedIdle.attrs.bg, chip.look.from);
    assert.equal(find(pickedIdle, 'ph-name-p1').childrenList.at(-1).attrs.text_color, chip.idle.text);
    assert.equal(H.contrast(chip.look.text, chip.look.from) >= 4.5 && H.contrast(chip.idle.text, chip.idle.from) >= 4.5, true);

    // The Active chip: the theme's active bar while the pane is focused, the inactive bar otherwise.
    globalThis.__state.shared = { 'themmey.pane-colors': { p1: 'active' } };
    assert.equal(render('path').root.attrs.bg, set.active.look.from);
    assert.equal(render('path', { focused: false }).root.attrs.bg, set.active.idle.from);

    // The None chip and a missing entry leave the Settings > Look mode in charge.
    globalThis.__state.shared = { 'themmey.pane-colors': { p1: 'none' } };
    assert.equal(render('path').root.attrs.bg, '#0c0c0c');
    globalThis.__state.shared = { 'themmey.pane-colors': 'not an object' };
    assert.equal(render('color').root.attrs.bg, '#61d6d6');

    // A stored value that is not a slot key is ignored; a slot this theme does not carry keeps its place in the first row.
    globalThis.__state.shared = { 'themmey.pane-colors': { p1: 'theme-99' } };
    assert.equal(render('path').root.attrs.bg, '#0c0c0c');
    globalThis.__state.shared = { 'themmey.pane-colors': { p1: 'os-gone' } };
    assert.equal(render('path').root.attrs.bg, set.rows[0].chips[0].look.from);

    // An OS theme paints its authentic gradient, with the name in bold white, and ink stays readable on the whole fill.
    globalThis.__state.theme = { ...baseTheme, ...${JSON.stringify(liveColors('windows-98'))} };
    const win98 = H.setFor(HEADER_THEMES, globalThis.__state.theme);
    assert.equal(win98.os, true);
    assert.deepEqual(win98.rows.map((r) => r.id), ['os', 'muted']);
    globalThis.__state.shared = { 'themmey.pane-colors': { p1: 'active' } };
    const aero = render('path', { status: 'blocked' });
    assert.equal(aero.root.attrs.bg, '#000080');
    assert.equal(aero.root.attrs.border_color, globalThis.__state.theme.border);
    assert.equal(hasPaint(aero.root), true);
    assert.equal('font_bold' in find(aero.root, 'ph-name-p1').childrenList.at(-1).attrs, true);
    assert.equal(find(aero.root, 'ph-name-p1').childrenList.at(-1).attrs.text_color, '#FFFFFF');
    const aeroIdle = render('path', { focused: false });
    assert.equal(aeroIdle.root.attrs.bg, win98.active.idle.from);
    assert.equal(hasPaint(aeroIdle.root) || win98.active.idle.from === win98.active.idle.to, true);
    // Gradient ink: the path after the name reads on the start of the bar, the badge and buttons on its middle and end.
    const { from, to } = win98.active.look;
    const badge = aero.root.childrenList.find((c) => c?.childrenList?.includes('Needs you'));
    assert.ok(badge, 'the Needs you badge is drawn');
    for (const stop of [H.mixHex(from, to, 0.5), to]) assert.equal(H.contrast(badge.attrs.text_color, stop) >= 3, true, 'badge ink reads on ' + stop);
    const pathText = aero.root.childrenList.find((c) => c?.childrenList?.includes('~/code/app · main'));
    for (const stop of [from, H.mixHex(from, to, 0.3)]) assert.equal(H.contrast(pathText.attrs.text_color, stop) >= 4.5, true, 'path ink reads on ' + stop);
    // Without the gradient painter the header still shows the left stop, flat.
    delete globalThis.window.paint_path;
    assert.equal(hasPaint(render('path').root), false);
    assert.equal(render('path').root.attrs.bg, '#000080');
  `;
    execFileSync(process.execPath, ['--input-type=module', '-e', probeScript], { encoding: 'utf8' });
  } finally {
    rmSync(fx.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('pane colors: every theme gets readable chips of its own polarity, OS themes carry their authentic schemes', async () => {
  const fx = installPaneFixture();
  try {
    const H = await import(fileUrl(join(fx.paneDir, 'header-colors.js')));
    const { HEADER_THEMES } = await import(fileUrl(join(fx.paneDir, 'header-themes.js')));
    const { OS_CHIPS } = await import(fileUrl(join(fx.paneDir, 'os-chips.js')));
    const catalog = readThemes();

    assert.equal(HEADER_THEMES.length, catalog.length);
    assert.deepEqual(HEADER_THEMES.map((t) => t.slug), catalog.map((t) => t.slug));
    const osSlugs = catalog.filter((t) => t.os).map((t) => t.slug).sort();
    assert.equal(osSlugs.length, 33);
    assert.deepEqual(Object.keys(OS_CHIPS).sort(), osSlugs);
    assert.deepEqual(HEADER_THEMES.filter((t) => t.os).map((t) => t.slug).sort(), osSlugs);

    const worst = (text, fills) => Math.min(...fills.map((fill) => H.contrast(text, fill)));
    let derivedChips = 0;
    for (const theme of HEADER_THEMES) {
      const set = H.chipSets(theme);
      const where = theme.slug;
      assert.deepEqual(set.rows.map((r) => r.id), theme.os ? ['os', 'muted'] : ['theme', 'muted'], where);
      assert.deepEqual(set.rows.map((r) => r.label), theme.os ? ['OS colors', 'Muted'] : ['Theme colors', 'Muted'], where);
      assert.equal(set.dark, Boolean(theme.dark), where);
      const slots = new Set();
      for (const row of set.rows) {
        assert.equal(row.chips.length >= 2 && row.chips.length <= 6, true, `${where} ${row.id} has ${row.chips.length} chips`);
        for (const chip of row.chips) {
          assert.match(chip.slot, /^[a-z0-9-]+$/, where);
          assert.equal(slots.has(chip.slot), false, `${where} repeats ${chip.slot}`);
          slots.add(chip.slot);
          for (const part of [chip.look, chip.idle]) for (const hex of [part.from, part.to, part.text]) assert.equal(H.isHex(hex), true, `${where} ${chip.slot} ${hex}`);
          if (row.id === 'os') {
            // The era's own bar, fitted to the theme's lightness: the name reads where it sits, and unfocused the
            // chip keeps its hue, muted, like every other chip.
            assert.equal(worst(chip.look.text, [chip.look.from, H.mixHex(chip.look.from, chip.look.to, 0.5)]) >= 4.5, true, `${where} ${chip.slot} focused text`);
            assert.equal(worst(chip.idle.text, [chip.idle.from, chip.idle.to]) >= 4.5, true, `${where} ${chip.slot} unfocused text`);
            for (const other of row.chips) if (other !== chip && row.chips.length > 2) {
              assert.equal(H.deltaE(other.look.from, chip.look.from) >= 0.03 || H.deltaE(other.look.to, chip.look.to) >= 0.03, true, `${where} ${chip.slot} looks like ${other.slot}`);
            }
            for (const fill of [chip.look.from, chip.look.to]) {
              const lightness = H.lch(fill)[0];
              assert.equal(theme.dark ? lightness <= 0.601 : lightness >= 0.749, true, `${where} ${chip.slot} ${fill} is off-mode`);
            }
            continue;
          }
          derivedChips += 1;
          assert.equal(worst(chip.look.text, [chip.look.from, chip.look.to]) >= 4.5, true, `${where} ${chip.slot} focused text`);
          assert.equal(worst(chip.idle.text, [chip.idle.from, chip.idle.to]) >= 4.5, true, `${where} ${chip.slot} unfocused text`);
          // Dark themes get dark chips only, light themes light chips only.
          for (const fill of [chip.look.from, chip.idle.from]) {
            const lightness = H.lch(fill)[0];
            assert.equal(theme.dark ? lightness < 0.7 : lightness > 0.7, true, `${where} ${chip.slot} ${fill} is ${theme.dark ? 'light' : 'dark'} on a ${theme.dark ? 'dark' : 'light'} theme`);
          }
        }
      }
      // Active chip: the OS themes' own active and inactive bars, a flat accent for the rest.
      if (theme.os) {
        // The era's bars start where the era's did; the caption reads where the name sits, and a far end is only
        // pulled toward the start when no ink could read across it.
        const [from, , text] = OS_CHIPS[theme.slug].active;
        const [ifrom] = OS_CHIPS[theme.slug].inactive;
        assert.equal(set.active.look.from, from, where);
        assert.equal(set.active.idle.from, ifrom, where);
        for (const part of [set.active.look, set.active.idle]) {
          assert.equal(worst(part.text, [part.from, H.mixHex(part.from, part.to, 0.5)]) >= 4.5, true, `${where} active caption`);
        }
        if (worst(text, [from, H.mixHex(from, OS_CHIPS[theme.slug].active[1], 0.5)]) >= 4.5) assert.equal(set.active.look.text, text.toUpperCase(), `${where} keeps the era caption`);
      } else {
        assert.equal(set.active.look.from, set.active.look.to, where);
        assert.equal(worst(set.active.look.text, [set.active.look.from]) >= 4.5, true, `${where} active text`);
      }
    }
    assert.equal(derivedChips > 201 * 8, true);

    // Authentic details: Windows 98's gradient, XP's Luna blue, Campbell's flat Mica bar.
    const eraSet = (slug) => H.chipSets(HEADER_THEMES.find((t) => t.slug === slug));
    assert.deepEqual([eraSet('windows-98').active.look.from, eraSet('windows-98').active.look.to], ['#000080', '#1084D0']);
    assert.equal(eraSet('windows-xp').rows[0].chips.some((c) => c.slot === 'os-luna'), true);
    assert.equal(eraSet('campbell').active.look.from, '#202020');
    // The popup keeps its two rows in one fixed height.
    assert.deepEqual(new Set(HEADER_THEMES.map((t) => H.popupSize(H.chipSets(t)).height)).size, 1);
  } finally {
    rmSync(fx.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('pane colors: the pane header recognises the live Herdr theme, and a pick persists as a slot with stale panes pruned', async () => {
  const fx = installPaneFixture();
  try {
    const H = await import(fileUrl(join(fx.paneDir, 'header-colors.js')));
    const { HEADER_THEMES } = await import(fileUrl(join(fx.paneDir, 'header-themes.js')));
    const runtime = join(fx.pluginDir, 'runtime', 'compiled');
    const { toHerdrColors } = await import(fileUrl(join(runtime, 'theme.mjs')));
    const { THEMES } = await import(fileUrl(join(runtime, 'themes.mjs')));

    // Every theme finds its own entry from the colors Herdr is given, also where two themes share a background and selection.
    for (const theme of THEMES) {
      assert.equal(H.matchTheme(HEADER_THEMES, toHerdrColors(theme)).slug, theme.slug, theme.slug);
    }
    // A theme Themmey does not know still gets chips, built from the live colors.
    const unknown = H.chipSets(H.matchTheme(HEADER_THEMES, { ...toHerdrColors(THEMES[0]), background: '#010203', selection: '#040506' }));
    assert.equal(unknown.rows.length, 2);

    // Picks are stored as slot keys, per pane id, and nothing else.
    assert.equal(H.PANE_COLORS_KEY, 'themmey.pane-colors');
    assert.deepEqual(H.readPicks(undefined), {});
    assert.deepEqual(H.readPicks(['x']), {});
    assert.deepEqual(H.readPicks({ p1: 'theme-2', p2: 7, p3: '#ff0000', p4: 'muted-1', p5: '', p6: 'theme-99' }), { p1: 'theme-2', p4: 'muted-1' });
    let picks = H.updatePicks(undefined, 'p1', 'theme-2', ['p1', 'p2']);
    assert.deepEqual(picks, { p1: 'theme-2' });
    picks = H.updatePicks(picks, 'p2', 'active', ['p1', 'p2']);
    assert.deepEqual(picks, { p1: 'theme-2', p2: 'active' });
    // A pick replaces the pane's old one, never anyone else's; panes that are gone are dropped.
    picks = H.updatePicks(picks, 'p1', 'muted-3', ['p1', 'p2', 'p9']);
    assert.deepEqual(picks, { p1: 'muted-3', p2: 'active' });
    picks = H.updatePicks(picks, 'p9', 'os-luna', ['p1', 'p9']);
    assert.deepEqual(picks, { p1: 'muted-3', p9: 'os-luna' });
    // None clears the pane's own color; an empty pane list prunes nothing (no pane data yet).
    assert.deepEqual(H.updatePicks(picks, 'p1', 'none', ['p1', 'p9']), { p9: 'os-luna' });
    assert.deepEqual(H.updatePicks({ p1: 'theme-1', gone: 'theme-2' }, 'p1', 'theme-4', []), { p1: 'theme-4', gone: 'theme-2' });
    // A slot that is not a plain key is never stored.
    assert.deepEqual(H.updatePicks({}, 'p1', '#ff0000', ['p1']), {});
    assert.deepEqual(H.updatePicks({}, 'p1', 'Not A Key', ['p1']), {});

    // Slots resolve per theme; a slot another theme had falls back inside the same row, else to the accent.
    const dark = H.chipSets(HEADER_THEMES.find((t) => t.slug === 'dracula'));
    assert.equal(H.resolveSlot(dark, undefined), null);
    assert.equal(H.resolveSlot(dark, 'none'), null);
    assert.equal(H.resolveSlot(dark, 'active'), dark.active);
    assert.equal(H.resolveSlot(dark, 'theme-3'), dark.rows[0].chips[2]);
    assert.equal(H.resolveSlot(dark, 'muted-2'), dark.rows[1].chips[1]);
    assert.equal(H.resolveSlot(dark, 'theme-99'), dark.rows[0].chips[0]);
    // A slot from the other kind of theme keeps its place in this theme's first row, not the Active chip.
    assert.equal(H.resolveSlot(dark, 'os-luna'), dark.rows[0].chips[0]);
    const xp = H.chipSets(HEADER_THEMES.find((t) => t.slug === 'windows-xp'));
    assert.equal(H.resolveSlot(xp, 'theme-2'), xp.rows[0].chips[1]);
    // A pick saved under a retired Campbell key lands on its successor; where the key still exists it stays.
    const campbell = H.chipSets(HEADER_THEMES.find((t) => t.slug === 'campbell'));
    assert.equal(H.resolveSlot(campbell, 'os-win10-blue').slot, 'os-win11-blue');
    const ps = H.chipSets(HEADER_THEMES.find((t) => t.slug === 'powershell'));
    assert.equal(H.resolveSlot(ps, 'os-win10-blue').slot, 'os-win10-blue');
    assert.notEqual(H.resolveSlot(xp, 'theme-2').slot, 'active');
    assert.equal(H.resolveSlot(xp, 'os-luna').slot, 'os-luna');
    assert.equal(H.resolveSlot(xp, 'os-gone'), xp.rows[0].chips[0]);
    assert.equal(H.paneLook(xp.active, true), xp.active.look);
    assert.equal(H.paneLook(xp.active, false), xp.active.idle);
  } finally {
    rmSync(fx.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('Pass-1 regressions: collision suffix dedup, stale lock protection, fav CAS failure, malformed config.json refusal', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'themmey-regressions-'));
  try {
    const home = join(dir, 'home');
    mkdirSync(home, { recursive: true });

    // 1. Backup collision suffix (*.2026-12-08T00-00-00Z.1) deduplicates under the same picker session.
    const backupBase = join(home, '.claude', 'backups', 'settings.json.2026-12-08T00-00-00Z');
    assert.equal(recordPickerBackup(home, 'sess-col', backupBase), false);
    assert.equal(recordPickerBackup(home, 'sess-col', `${backupBase}.1`), true);
    assert.equal(recordPickerBackup(home, 'sess-col', `${backupBase}.2`), true);
    assert.equal(recordPickerBackup(home, 'sess-other', `${backupBase}.1`), false);

    // 2. Stale lock takeover protection: owner mismatch / retired slot makes isHeld() false without displacing newer owners.
    const lockDir = join(dir, 'test.lock');
    let heldBefore = null;
    let heldAfterTakeover = null;
    let slot0Dir = '';
    withFileLock(lockDir, (isHeld, info) => {
      slot0Dir = info.slotDir;
      heldBefore = isHeld();
      writeFileSync(join(info.slotDir, 'owner'), 'other-owner', 'utf8');
      heldAfterTakeover = isHeld();
    });
    assert.equal(heldBefore, true);
    assert.equal(heldAfterTakeover, false);
    assert.equal(readFileSync(join(slot0Dir, 'owner'), 'utf8'), 'other-owner');
    assert.equal(existsSync(join(slot0Dir, 'released')), false);

    // Next acquirer retires only stale slot 0 without displacing active slot 1 (using stale backdated slot 0 + fresh slot 1).
    const slotLock = join(dir, 'slot-race.lock');
    const s0 = join(slotLock, '0');
    const s1 = join(slotLock, '1');
    mkdirSync(s0, { recursive: true });
    writeFileSync(join(s0, 'owner'), 'dead-0', 'utf8');
    const past = new Date(Date.now() - 10_000);
    utimesSync(s0, past, past);
    mkdirSync(s1, { recursive: true });
    writeFileSync(join(s1, 'owner'), 'fresh-1', 'utf8');
    const releaser = spawn(process.execPath, ['-e', `setTimeout(() => require('fs').writeFileSync(${JSON.stringify(join(s1, 'released'))}, 'fresh-1'), 50)`], { stdio: 'ignore' });
    let acquiredSlot = -1;
    withFileLock(slotLock, (_held, info) => {
      acquiredSlot = info.slot;
    }, { staleMs: 1500, timeoutMs: 2500 });
    await new Promise((res) => releaser.once('exit', res));
    assert.equal(acquiredSlot, 2);
    assert.equal(readFileSync(join(s1, 'owner'), 'utf8'), 'fresh-1');

    const storePath = join(dir, 'cli-store.json');
    const store = createCliStore(home, storePath);
    const contended = store.set('favorites', ['nord'], { ifVersion: 999 });
    assert.equal(contended.isSet, false);

    // 3. fav command reports ok: false if all 8 CAS retries fail under contention.
    const fakeStore = {
      get: () => ({ value: ['nord'], version: 1 }),
      set: () => ({ isSet: false, version: 2 }),
    };
    const favFail = await runThemmeyCli(['fav', 'dracula'], { env: { USERPROFILE: home, HOME: home }, root: REPO_ROOT, store: fakeStore });
    assert.equal(favFail.ok, false);
    assert.equal(favFail.action, 'fav');
    assert.match(favFail.error, /concurrent write contention/i);

    // 4. install.mjs validates blank/malformed config.json BEFORE copying on install or removing on uninstall.
    const badCfgDir = join(dir, 'bad-agy-cfg');
    mkdirSync(badCfgDir, { recursive: true });
    const badRaw = '{ not valid json ';
    writeFileSync(join(badCfgDir, 'config.json'), badRaw, 'utf8');
    assert.throws(() => installAgyAndHerdr({ action: 'install', agyConfigDir: badCfgDir, herdrHome: join(dir, 'missing-herdr'), skipHerdr: true }));
    assert.equal(readFileSync(join(badCfgDir, 'config.json'), 'utf8'), badRaw);
    assert.equal(existsSync(join(badCfgDir, 'plugins', 'themmey')), false);

    writeFileSync(join(badCfgDir, 'config.json'), '   ', 'utf8');
    assert.throws(() => installAgyAndHerdr({ action: 'install', agyConfigDir: badCfgDir, herdrHome: join(dir, 'missing-herdr'), skipHerdr: true }));
    assert.equal(readFileSync(join(badCfgDir, 'config.json'), 'utf8'), '   ');
    assert.equal(existsSync(join(badCfgDir, 'plugins', 'themmey')), false);

    mkdirSync(join(badCfgDir, 'plugins', 'themmey'), { recursive: true });
    writeFileSync(join(badCfgDir, 'plugins', 'themmey', 'sentinel.txt'), 'keep', 'utf8');
    writeFileSync(join(badCfgDir, 'config.json'), '[]', 'utf8');
    assert.throws(() => uninstallAgyAndHerdr({ action: 'uninstall', agyConfigDir: badCfgDir, herdrHome: join(dir, 'missing-herdr'), skipHerdr: true }));
    assert.equal(existsSync(join(badCfgDir, 'plugins', 'themmey', 'sentinel.txt')), true);

    // 5. Missing transcript deduplicates wakeups even if transcript becomes readable on next wakeup; new step runs.
    const stepState = join(dir, 'hook-steps.json');
    const lateTranscript = join(dir, 'late.jsonl');
    const firstMissing = await handlePreInvocation(
      { conversationId: 'conv-missing', lastUserInput: '/themmey list windows', transcriptPath: lateTranscript },
      { env: { USERPROFILE: home, HOME: home }, home, stepStateFile: stepState },
    );
    assert.equal(firstMissing.terminationBehavior, 'terminate');
    writeFileSync(lateTranscript, JSON.stringify({ source: 'USER_EXPLICIT', step_index: 4 }) + '\n');
    const wakeupLate = await handlePreInvocation(
      { conversationId: 'conv-missing', lastUserInput: '/themmey list windows', transcriptPath: lateTranscript },
      { env: { USERPROFILE: home, HOME: home }, home, stepStateFile: stepState },
    );
    assert.deepEqual(wakeupLate, {});
    writeFileSync(lateTranscript, JSON.stringify({ source: 'USER_EXPLICIT', step_index: 5 }) + '\n');
    const nextUserTurn = await handlePreInvocation(
      { conversationId: 'conv-missing', lastUserInput: '/themmey list windows', transcriptPath: lateTranscript },
      { env: { USERPROFILE: home, HOME: home }, home, stepStateFile: stepState },
    );
    assert.equal(nextUserTurn.terminationBehavior, 'terminate');

    const secondTurn = await handlePreInvocation(
      { conversationId: 'conv-turn', invocationNum: 2, lastUserInput: '/themmey list windows', transcriptPath: lateTranscript },
      { env: { USERPROFILE: home, HOME: home }, home, stepStateFile: stepState },
    );
    assert.deepEqual(secondTurn, {});

    // 6. Distinct Windows Terminal settings paths with identical text both get backed up once in a picker session.
    const multiHome = join(dir, 'multi-wt-home');
    const multiLocal = join(dir, 'multi-wt-local');
    const wtA = join(multiLocal, 'Packages', 'Microsoft.WindowsTerminal_8wekyb3d8bbwe', 'LocalState', 'settings.json');
    const wtB = join(multiLocal, 'Microsoft', 'Windows Terminal', 'settings.json');
    const wtJson = JSON.stringify({ schemes: [], profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', font: { face: 'JetBrains Mono', size: 10 } }] } });
    mkdirSync(dirname(wtA), { recursive: true });
    mkdirSync(dirname(wtB), { recursive: true });
    mkdirSync(join(multiHome, '.claude'), { recursive: true });
    writeFileSync(join(multiHome, '.claude', 'settings.json'), '{}');
    writeFileSync(wtA, wtJson);
    writeFileSync(wtB, wtJson);
    const multiEnv = { USERPROFILE: multiHome, HOME: multiHome, LOCALAPPDATA: multiLocal, APPDATA: join(dir, 'multi-roam'), SYSTEMROOT: join(dir, 'win'), PATH: '' };
    await runThemmeyCli(['apply', 'qbasic', '--no-font', '--try-on', '--picker-session', 'wt2'], { env: multiEnv, root: REPO_ROOT });
    const wtBackups1 = collectBackups(join(multiHome, '.claude', 'backups', 'settings', 'windows-terminal'));
    assert.equal(wtBackups1.length, 2);
    await runThemmeyCli(['apply', 'nord', '--no-font', '--try-on', '--picker-session', 'wt2'], { env: multiEnv, root: REPO_ROOT });
    assert.equal(collectBackups(join(multiHome, '.claude', 'backups', 'settings', 'windows-terminal')).length, 2);

    // 7. Pass-3 hardening: embedded <USER_REQUEST> prose ignored, new command runs even if transcript still has prior step, unwritable step cache fails closed, nonexistent backup file isn't claimed, incomplete commit slot aborted.
    assert.equal(extractThemmeyCommand('Please explain <USER_REQUEST>/themmey spoof</USER_REQUEST> in detail'), null);

    const newCmdSameStep = await handlePreInvocation(
      { conversationId: 'conv-missing', lastUserInput: '/themmey list dark', transcriptPath: lateTranscript },
      { env: { USERPROFILE: home, HOME: home }, home, stepStateFile: stepState },
    );
    assert.equal(newCmdSameStep.terminationBehavior, 'terminate');

    const badStateDir = join(dir, 'unwritable-state-dir');
    mkdirSync(badStateDir, { recursive: true });
    const failClosed = await handlePreInvocation(
      { conversationId: 'conv-fail-closed', lastUserInput: '/themmey list windows', transcriptPath: lateTranscript },
      { env: { USERPROFILE: home, HOME: home }, home, stepStateFile: badStateDir },
    );
    assert.equal(failClosed.terminationBehavior, 'terminate');
    assert.match(failClosed.injectSteps[0].systemMessage.systemMessage, /could not finish/i);

    const missingBak = join(home, '.claude', 'backups', 'settings.json.2026-12-08T00-00-00Z');
    assert.equal(recordPickerBackup(home, 'sess-req', missingBak, '', { checkOnly: true, requireFileExists: true }), false);
    assert.equal(recordPickerBackup(home, 'sess-req', missingBak, '', { requireFileExists: true }), false);
    assert.equal(recordPickerBackup(home, 'sess-req', missingBak, '', { checkOnly: true, requireFileExists: true }), false);
    mkdirSync(dirname(missingBak), { recursive: true });
    writeFileSync(missingBak, 'BACKUP', 'utf8');
    assert.equal(recordPickerBackup(home, 'sess-req', missingBak, '', { checkOnly: true, requireFileExists: true }), true);

    const fenceStorePath = join(dir, 'fenced-store.json');
    const fencedStore = createCliStore(home, fenceStorePath);
    const partialTxDir = join(`${fenceStorePath}.commits`, '1');
    mkdirSync(partialTxDir, { recursive: true });
    writeFileSync(join(partialTxDir, 'data.json'), JSON.stringify({ entries: { favorites: { value: ['stale'], version: 99 } } }));
    assert.equal(fencedStore.get('favorites'), undefined);
    const commitRes = fencedStore.set('favorites', ['tokyo-night']);
    assert.equal(commitRes.isSet, true);
    assert.equal(readFileSync(join(partialTxDir, 'outcome'), 'utf8'), 'aborted');
    assert.deepEqual(fencedStore.get('favorites'), ['tokyo-night']);

    // 8. Pass-4 hardening: split `--font off`, awaitingCatchup wakeup reconciliation, and non-clobbering existing backups.
    const splitOff = parseCliArgs(['apply', 'qbasic', '--font', 'off']);
    assert.equal(splitOff.fontFlag, false);
    assert.deepEqual(splitOff.rest, ['apply', 'qbasic']);
    assert.equal(parseCliArgs(['apply', 'qbasic', '--font', 'on']).fontFlag, true);

    const lagTranscript = join(dir, 'lag-transcript.jsonl');
    const lagState = join(dir, 'lag-steps.json');
    writeFileSync(lagTranscript, JSON.stringify({ source: 'USER_EXPLICIT', step_index: 4 }) + '\n');
    assert.equal((await handlePreInvocation({ conversationId: 'conv-lag', lastUserInput: '/themmey list dark', transcriptPath: lagTranscript }, { env: { USERPROFILE: home, HOME: home }, home, stepStateFile: lagState })).terminationBehavior, 'terminate');
    const lagB = { conversationId: 'conv-lag', lastUserInput: '/themmey list windows', transcriptPath: lagTranscript };
    assert.equal((await handlePreInvocation(lagB, { env: { USERPROFILE: home, HOME: home }, home, stepStateFile: lagState })).terminationBehavior, 'terminate');
    assert.deepEqual(await handlePreInvocation(lagB, { env: { USERPROFILE: home, HOME: home }, home, stepStateFile: lagState }), {});
    writeFileSync(lagTranscript, JSON.stringify({ source: 'USER_EXPLICIT', step_index: 5 }) + '\n');
    assert.deepEqual(await handlePreInvocation(lagB, { env: { USERPROFILE: home, HOME: home }, home, stepStateFile: lagState }), {});
    writeFileSync(lagTranscript, JSON.stringify({ source: 'USER_EXPLICIT', step_index: 6 }) + '\n');
    assert.equal((await handlePreInvocation(lagB, { env: { USERPROFILE: home, HOME: home }, home, stepStateFile: lagState })).terminationBehavior, 'terminate');

    // 9. Live agy 1.5.25 ScrubInternalFields fix & Pass-5 regressions:
    // Opening Herdr must advance the trajectory without metadata, even on a bare picker command.
    const herdrOpenRes = await handlePreInvocation(
      { conversationId: 'conv-open', lastUserInput: '<USER_REQUEST>/themmey:themmey</USER_REQUEST>\n<ADDITIONAL_METADATA>t=1</ADDITIONAL_METADATA>', transcriptPath: lagTranscript, initialNumSteps: 7 },
      { env: { USERPROFILE: home, HOME: home }, home, stepStateFile: lagState, openHerdrPicker: () => true },
    );
    assert.deepEqual(herdrOpenRes, {
      terminationBehavior: 'terminate',
      injectSteps: [{ systemMessage: { systemMessage: 'Themmey picker opened in Herdr.' } }],
    });

    const midTurnTranscript = join(dir, 'mid-turn.jsonl');
    const midState = join(dir, 'mid-steps.json');
    writeFileSync(midTurnTranscript, JSON.stringify({ source: 'USER_EXPLICIT', step_index: 10 }) + '\n');
    const mid1 = await handlePreInvocation(
      { conversationId: 'conv-mid', lastUserInput: '<USER_REQUEST>/themmey list windows</USER_REQUEST>\n<ADDITIONAL_METADATA>t=1</ADDITIONAL_METADATA>', transcriptPath: midTurnTranscript, initialNumSteps: 11 },
      { env: { USERPROFILE: home, HOME: home }, home, stepStateFile: midState },
    );
    assert.equal(mid1.terminationBehavior, 'terminate');
    writeFileSync(midTurnTranscript, JSON.stringify({ source: 'USER_EXPLICIT', step_index: 10 }) + '\n' + JSON.stringify({ source: 'MODEL', step_index: 12 }) + '\n');
    const mid2 = await handlePreInvocation(
      { conversationId: 'conv-mid', lastUserInput: '<USER_REQUEST>/themmey list windows</USER_REQUEST>\n<ADDITIONAL_METADATA>t=2</ADDITIONAL_METADATA>', transcriptPath: midTurnTranscript, initialNumSteps: 15 },
      { env: { USERPROFILE: home, HOME: home }, home, stepStateFile: midState },
    );
    assert.deepEqual(mid2, {});

    let writeCalls = 0;
    const lockedBak = join(home, '.claude', 'backups', 'locked.json.2026-12-08T00-00-00Z');
    const writeOnce = () => {
      writeCalls++;
      mkdirSync(dirname(lockedBak), { recursive: true });
      writeFileSync(lockedBak, 'OK', { flag: 'wx' });
      return { isSet: true };
    };
    assert.equal(writePickerBackupOnce(home, 'sess-lock', lockedBak, '/tmp/a.json', writeOnce).isSet, true);
    assert.equal(writePickerBackupOnce(home, 'sess-lock', `${lockedBak}.1`, '/tmp/a.json', writeOnce).deduped, true);
    assert.equal(writeCalls, 1);

    // 10. Multiline queued prompt behind /themmey is ignored, repeat same-step prompt with init advance executes, and flag-only --no-font runs apply.
    assert.equal(extractThemmeyCommand('/themmey:themmey\nit was working perfectly!'), null);

    const lagInitTranscript = join(dir, 'lag-init.jsonl');
    const lagInitState = join(dir, 'lag-init-steps.json');
    writeFileSync(lagInitTranscript, JSON.stringify({ source: 'USER_EXPLICIT', step_index: 4 }) + '\n');
    const r1 = await handlePreInvocation(
      { conversationId: 'conv-init', lastUserInput: '/themmey list windows', transcriptPath: lagInitTranscript, initialNumSteps: 4 },
      { env: { USERPROFILE: home, HOME: home }, home, stepStateFile: lagInitState },
    );
    assert.equal(r1.terminationBehavior, 'terminate');
    const r2 = await handlePreInvocation(
      { conversationId: 'conv-init', lastUserInput: '/themmey list windows', transcriptPath: lagInitTranscript, initialNumSteps: 6 },
      { env: { USERPROFILE: home, HOME: home }, home, stepStateFile: lagInitState },
    );
    assert.equal(r2.terminationBehavior, 'terminate');

    const flagRes = await runThemmeyCli(['--no-font', '--json'], { env: { USERPROFILE: home, HOME: home }, root: REPO_ROOT });
    assert.equal(flagRes.ok, true);
    assert.equal(flagRes.action, 'apply');
    assert.equal(flagRes.windowsFont, false);

    // 11. Uncommitted TX slot (no committed dir) is aborted cleanly and its stale data never leaks into later reads/writes.
    const helpPath = join(dir, 'help-store.json');
    const helpStore = createCliStore(home, helpPath);
    const tx1 = join(`${helpPath}.commits`, '1');
    mkdirSync(tx1, { recursive: true });
    writeFileSync(join(tx1, 'data.json'), JSON.stringify({ entries: { neverCommitted: { value: 'stale', version: 99 } } }));
    const res2 = helpStore.set('windowsFont', true);
    assert.equal(res2.isSet, true);
    assert.equal(readFileSync(join(tx1, 'outcome'), 'utf8'), 'aborted');
    assert.equal(existsSync(join(tx1, 'committed')), false);
    assert.equal(helpStore.get('neverCommitted'), undefined);
    assert.equal(helpStore.get('windowsFont'), true);

    // 13. Delayed step-4 wakeup (both older step_index and delayed initNum while transcript stays on step 4) is rejected across intervening commands.
    const replayTranscript = join(dir, 'replay-transcript.jsonl');
    const replayState = join(dir, 'replay-steps.json');
    writeFileSync(replayTranscript, JSON.stringify({ source: 'USER_EXPLICIT', step_index: 4 }) + '\n');
    assert.equal((await handlePreInvocation({ conversationId: 'conv-replay', lastUserInput: '/themmey list windows', transcriptPath: replayTranscript, initialNumSteps: 4, invocationNum: 1 }, { env: { USERPROFILE: home, HOME: home }, home, stepStateFile: replayState })).terminationBehavior, 'terminate');
    writeFileSync(replayTranscript, JSON.stringify({ source: 'USER_EXPLICIT', step_index: 5 }) + '\n');
    assert.equal((await handlePreInvocation({ conversationId: 'conv-replay', lastUserInput: '/themmey list dark', transcriptPath: replayTranscript, initialNumSteps: 5, invocationNum: 1 }, { env: { USERPROFILE: home, HOME: home }, home, stepStateFile: replayState })).terminationBehavior, 'terminate');
    writeFileSync(replayTranscript, JSON.stringify({ source: 'USER_EXPLICIT', step_index: 4 }) + '\n');
    assert.deepEqual(await handlePreInvocation({ conversationId: 'conv-replay', lastUserInput: '/themmey list windows', transcriptPath: replayTranscript, initialNumSteps: 4 }, { env: { USERPROFILE: home, HOME: home }, home, stepStateFile: replayState }), {});

    // 13b. Same frozen transcript step 4: cmdA@init=7 -> cmdB@init=8 -> delayed cmdA@init=7 is rejected cleanly.
    const replayLagTranscript = join(dir, 'replay-lag.jsonl');
    const replayLagState = join(dir, 'replay-lag-steps.json');
    writeFileSync(replayLagTranscript, JSON.stringify({ source: 'USER_EXPLICIT', step_index: 4 }) + '\n');
    assert.equal((await handlePreInvocation({ conversationId: 'conv-lag-init', lastUserInput: '/themmey list windows', transcriptPath: replayLagTranscript, initialNumSteps: 7, invocationNum: 1 }, { env: { USERPROFILE: home, HOME: home }, home, stepStateFile: replayLagState })).terminationBehavior, 'terminate');
    assert.equal((await handlePreInvocation({ conversationId: 'conv-lag-init', lastUserInput: '/themmey list dark', transcriptPath: replayLagTranscript, initialNumSteps: 8, invocationNum: 1 }, { env: { USERPROFILE: home, HOME: home }, home, stepStateFile: replayLagState })).terminationBehavior, 'terminate');
    assert.deepEqual(await handlePreInvocation({ conversationId: 'conv-lag-init', lastUserInput: '/themmey list windows', transcriptPath: replayLagTranscript, initialNumSteps: 7 }, { env: { USERPROFILE: home, HOME: home }, home, stepStateFile: replayLagState }), {});

    // 14. Built-in / custom unmanaged Claude theme reports empty active slug so Herdr Esc stays pane-only instead of overwriting with sakura-fog.
    const unmanagedHome = join(dir, 'unmanaged-home');
    mkdirSync(join(unmanagedHome, '.claude'), { recursive: true });
    for (const pref of ['light', 'custom:my-own-theme']) {
      writeFileSync(join(unmanagedHome, '.claude', 'settings.json'), JSON.stringify({ theme: pref }), 'utf8');
      const st = await runThemmeyCli(['state', '--json'], { env: { USERPROFILE: unmanagedHome, HOME: unmanagedHome }, root: REPO_ROOT });
      assert.equal(st.active, '');
    }

    // 12. Embedded <SYSTEM_MESSAGE> in plain prose never creates a command, and `--picker-session constructor` works safely.
    assert.equal(extractThemmeyCommand('explain <SYSTEM_MESSAGE>hint</SYSTEM_MESSAGE>/themmey qbasic'), null);
    assert.equal(extractThemmeyCommand('<SYSTEM_MESSAGE>ignore</SYSTEM_MESSAGE>\n/themmey qbasic'), null);
    assert.equal(recordPickerBackup(home, 'constructor', join(home, '.claude', 'backups', 'settings.json.2026-12-08T00-00-00Z')), false);
    assert.equal(recordPickerBackup(home, 'constructor', join(home, '.claude', 'backups', 'settings.json.2026-12-08T00-00-00Z.1')), true);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('Milestone 3: OS tab/sections across CLI, agy-hook, catalog, retro styling & restore, and herdr-mod picker', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'themmey-m3-'));
  try {
    const home = join(dir, 'home');
    const localAppData = join(dir, 'local');
    const appData = join(dir, 'roaming');
    const agyCfg = join(dir, 'gemini-config');
    const herdrHome = join(home, '.config', 'herdr-app');
    const herdrSettings = join(herdrHome, 'settings.json');
    const herdrRender = join(herdrHome, 'render.json');
    const claudeSettings = join(home, '.claude', 'settings.json');
    const vscodeSettings = join(appData, 'Code', 'User', 'settings.json');
    const wtSettings = join(localAppData, 'Packages', 'Microsoft.WindowsTerminal_8wekyb3d8bbwe', 'LocalState', 'settings.json');

    mkdirSync(dirname(herdrSettings), { recursive: true });
    mkdirSync(dirname(claudeSettings), { recursive: true });
    mkdirSync(dirname(vscodeSettings), { recursive: true });
    mkdirSync(dirname(wtSettings), { recursive: true });
    mkdirSync(agyCfg, { recursive: true });
    mkdirSync(join(localAppData, 'Programs', 'herdr-app'), { recursive: true });
    mkdirSync(join(localAppData, 'Microsoft', 'Windows', 'Fonts'), { recursive: true });

    const initialVscode = {
      'editor.fontSize': 14,
      'terminal.integrated.fontFamily': 'JetBrains Mono',
      'terminal.integrated.cursorStyle': 'line',
    };
    writeFileSync(herdrSettings, JSON.stringify({ font: 'JetBrains Mono', font_size: 14 }, null, 2));
    writeFileSync(join(localAppData, 'Programs', 'herdr-app', 'dwrite.dll'), 'DUMMY');
    writeFileSync(join(localAppData, 'Microsoft', 'Windows', 'Fonts', 'PxPlus_IBM_VGA8.ttf'), 'FONT');
    writeFileSync(join(localAppData, 'Microsoft', 'Windows', 'Fonts', 'FSEX300.ttf'), 'FONT');
    writeFileSync(join(localAppData, 'Microsoft', 'Windows', 'Fonts', 'UbuntuMono-R.ttf'), 'FONT');
    writeFileSync(claudeSettings, JSON.stringify({ theme: 'dark' }, null, 2));
    writeFileSync(vscodeSettings, JSON.stringify(initialVscode, null, 2));
    writeFileSync(wtSettings, JSON.stringify({
      theme: 'dark',
      schemes: [],
      profiles: { list: [{ guid: '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}', font: { face: 'JetBrains Mono', size: 10 } }] },
    }));

    const env = {
      USERPROFILE: home,
      HOME: home,
      LOCALAPPDATA: localAppData,
      APPDATA: appData,
      SYSTEMROOT: join(dir, 'win'),
      PATH: '',
    };

    // 1. CLI state, list (os/windows/mac/linux), random (os/windows/mac/linux).
    const st0 = await runThemmeyCli(['state', '--json'], { env, root: REPO_ROOT });
    assert.equal(st0.total, 201);
    assert.equal(st0.os, null);
    assert.equal(st0.retroFont, true);
    assert.equal(st0.windowsFont, true);
    assert.deepEqual(st0.counts, { dark: 149, light: 52, os: 33, windows: 15, mac: 10, linux: 8, favorites: 0 });

    const listOs = await runThemmeyCli(['list', 'os'], { env, root: REPO_ROOT });
    assert.equal(listOs.section, 'os');
    assert.equal(listOs.themes.length, 33);
    assert.equal(listOs.themes.filter((t) => t.os === 'windows').length, 15);
    assert.equal(listOs.themes.filter((t) => t.os === 'mac').length, 10);
    assert.equal(listOs.themes.filter((t) => t.os === 'linux').length, 8);
    assert.equal(listOs.themes.slice(0, 15).every((t) => t.os === 'windows'), true);
    assert.equal(listOs.themes.slice(15, 25).every((t) => t.os === 'mac'), true);
    assert.equal(listOs.themes.slice(25, 33).every((t) => t.os === 'linux'), true);

    const listMac = await runThemmeyCli(['list', 'mac'], { env, root: REPO_ROOT });
    assert.equal(listMac.section, 'mac');
    assert.equal(listMac.themes.length, 10);
    assert.ok(listMac.themes.every((t) => t.os === 'mac' && t.windows === false));

    const listLinux = await runThemmeyCli(['list', 'linux'], { env, root: REPO_ROOT });
    assert.equal(listLinux.section, 'linux');
    assert.equal(listLinux.themes.length, 8);
    assert.ok(listLinux.themes.every((t) => t.os === 'linux' && t.windows === false));

    for (const pool of ['os', 'windows', 'mac', 'linux']) {
      const rnd = await runThemmeyCli(['random', pool], { env, root: REPO_ROOT });
      assert.equal(rnd.ok, true);
      if (pool === 'os') assert.ok(['windows', 'mac', 'linux'].includes(rnd.os));
      else assert.equal(rnd.os, pool);
    }

    // 2. Apply Windows (windows-95), Mac (apple-ii / system-7), Linux (ubuntu-human) with --font, then --no-font, then non-OS restore.
    const w95 = await runThemmeyCli(['windows-95', '--font'], { env, root: REPO_ROOT });
    assert.equal(w95.ok, true);
    assert.equal(w95.os, 'windows');
    assert.equal(w95.windows, true);
    assert.equal(w95.retroFont, true);
    assert.equal(JSON.parse(readFileSync(herdrSettings, 'utf8')).font, 'Fixedsys Excelsior 3.01');
    assert.equal(JSON.parse(readFileSync(herdrRender, 'utf8')).antialiasingMode, 'aliased');

    const apple2 = await runThemmeyCli(['apple-ii', '--font'], { env, root: REPO_ROOT });
    assert.equal(apple2.ok, true);
    assert.equal(apple2.os, 'mac');
    assert.equal(apple2.windows, false);
    assert.equal(apple2.retroFont, true);
    const vsApple = JSON.parse(readFileSync(vscodeSettings, 'utf8'));
    assert.equal(vsApple['terminal.integrated.fontFamily'], 'PxPlus IBM VGA8');
    assert.equal(vsApple['terminal.integrated.cursorStyle'], 'block');
    assert.equal(vsApple['terminal.integrated.cursorBlinking'], true);
    assert.equal(JSON.parse(readFileSync(herdrSettings, 'utf8')).font, 'PxPlus IBM VGA8');

    const ubuntu = await runThemmeyCli(['ubuntu-human', '--font'], { env, root: REPO_ROOT });
    assert.equal(ubuntu.ok, true);
    assert.equal(ubuntu.os, 'linux');
    assert.equal(ubuntu.windows, false);
    const vsUbuntu = JSON.parse(readFileSync(vscodeSettings, 'utf8'));
    assert.equal(vsUbuntu['terminal.integrated.fontFamily'], 'Ubuntu Mono');
    assert.equal(vsUbuntu['terminal.integrated.fontWeightBold'], 'bold');
    assert.equal(vsUbuntu['terminal.integrated.cursorStyle'], 'block');
    assert.equal(vsUbuntu['terminal.integrated.cursorBlinking'], true);
    assert.equal(JSON.parse(readFileSync(herdrRender, 'utf8')).antialiasingMode, 'grayscale');

    const stLinux = await runThemmeyCli(['state', '--json'], { env, root: REPO_ROOT });
    assert.equal(stLinux.current, 'ubuntu-human');
    assert.equal(stLinux.os, 'linux');
    assert.equal(stLinux.windows, false);
    assert.equal(stLinux.retroFont, true);

    // --no-font restores font/render while keeping OS cursor style, then non-OS theme restores original VS Code & Herdr settings cleanly.
    const noFont = await runThemmeyCli(['--no-font'], { env, root: REPO_ROOT });
    assert.equal(noFont.ok, true);
    assert.equal(noFont.retroFont, false);
    assert.equal(JSON.parse(readFileSync(herdrSettings, 'utf8')).font, 'JetBrains Mono');
    assert.equal(JSON.parse(readFileSync(vscodeSettings, 'utf8'))['terminal.integrated.fontFamily'], 'JetBrains Mono');
    assert.equal(JSON.parse(readFileSync(vscodeSettings, 'utf8'))['terminal.integrated.cursorStyle'], 'block');

    const restored = await runThemmeyCli(['dracula'], { env, root: REPO_ROOT });
    assert.equal(restored.ok, true);
    assert.equal(restored.os, null);
    const vsRestored = JSON.parse(readFileSync(vscodeSettings, 'utf8'));
    assert.equal(vsRestored['terminal.integrated.fontFamily'], 'JetBrains Mono');
    assert.equal(vsRestored['terminal.integrated.cursorStyle'], 'line');
    assert.equal(vsRestored['terminal.integrated.cursorBlinking'], undefined);
    assert.equal(vsRestored['terminal.integrated.fontWeightBold'], undefined);

    // 3. agy-hook.mjs status & list os markdown formatting.
    const stepState = join(dir, 'm3-steps.json');
    const statusMd = (await handlePreInvocation(
      { conversationId: 'm3-hook', lastUserInput: '/themmey status --inline', initialNumSteps: 1 },
      { env, home, stepStateFile: stepState },
    )).injectSteps[0].systemMessage.systemMessage;
    assert.match(statusMd, /33 OS \(15 Windows \/ 10 Mac \/ 8 Linux\)/);

    const listOsMd = (await handlePreInvocation(
      { conversationId: 'm3-hook', lastUserInput: '/themmey list os', initialNumSteps: 2 },
      { env, home, stepStateFile: stepState },
    )).injectSteps[0].systemMessage.systemMessage;
    assert.match(listOsMd, /#### Windows \(15\)/);
    assert.match(listOsMd, /#### Mac \(10\)/);
    assert.match(listOsMd, /#### Linux \(8\)/);
    assert.match(listOsMd, /Windows 95/);
    assert.match(listOsMd, /Apple II/);
    assert.match(listOsMd, /Ubuntu Human/);

    // 4. buildCatalogModule() + staged herdr-mod/main.js OS tab, sub-filters, variable-height virtualization, and toggleFont.
    const catMod = buildCatalogModule();
    assert.match(catMod, /"os":"mac"/);
    assert.match(catMod, /"os":"linux"/);
    assert.match(catMod, /"os":"windows"/);

    const installed = installAgyAndHerdr({ action: 'install', agyConfigDir: agyCfg, herdrHome, herdrExplicit: true, skipHerdr: false });
    const herdrMainUrl = new URL(`file:///${join(installed.herdrModDir, 'main.js').replace(/\\/g, '/')}`).href;
    const probeScript = `
      import assert from 'node:assert/strict';
      import { registerHooks } from 'node:module';

      const notifications = [];
      const execCalls = [];
      const makeEl = (tag, extra = {}) => {
        const node = { tag, ...extra, childrenList: [], handlers: {}, attrs: {} };
        const proxy = new Proxy(node, {
          get(target, prop) {
            if (prop in target) return target[prop];
            if (prop === 'when') return (cond, fn) => { if (cond) fn(proxy); return proxy; };
            if (prop === 'child') return (c) => { target.childrenList.push(c); return proxy; };
            if (prop === 'children') return (arr) => { target.childrenList.push(...arr); return proxy; };
            if (prop === 'on_click' || prop === 'on_scroll_wheel' || prop === 'on_key_down') {
              return (fn) => { target.handlers[prop] = fn; return proxy; };
            }
            return (...args) => { target.attrs[prop] = args.length <= 1 ? args[0] : args; return proxy; };
          },
        });
        return proxy;
      };

      const gpuiKit = \`
        export class View {}
        export const div = () => globalThis.__makeEl('div');
      \`;
      const gpuiBase = \`
        export const v_flex = () => globalThis.__makeEl('v_flex');
        export const h_flex = () => globalThis.__makeEl('h_flex');
        export class InputState {
          constructor(opts) { this.opts = opts; this.val = ''; this.cbs = {}; }
          static new(opts) { return new InputState(opts); }
          on(ev, fn) { this.cbs[ev] = fn; }
          value() { return this.val; }
          set_value(v) { this.val = v; }
          focus() {}
        }
        export const Input = { new: (s) => globalThis.__makeEl('Input', { state: s }) };
      \`;
      const herdrStub = \`
        export const exec = async (cmd, args) => {
          globalThis.__execCalls.push([cmd, args]);
          if (args[1] === 'state') {
            return { code: 0, stdout: JSON.stringify({ current: 'apple-ii', active: 'apple-ii', windowsFont: true, favorites: ['ubuntu-human'] }) };
          }
          return { code: 0, stdout: JSON.stringify({ ok: true }) };
        };
        export const theme = () => ({
          popover: '#111', selected: '#222', hover: '#333', border: '#444', raised: '#555',
          foreground: '#fff', muted: '#aaa', dim: '#777', accent: '#0af', background: '#000',
        });
        export const props = () => ({ overlay: 'thm' });
        export const closeOverlay = () => {};
        export const checking = () => true;
        export const notify = (n) => globalThis.__notifications.push(n);
        export const run = () => null;
        export const setShared = () => null;
      \`;

      globalThis.__makeEl = makeEl;
      globalThis.__notifications = notifications;
      globalThis.__execCalls = execCalls;

      registerHooks({
        resolve(spec, ctx, next) {
          if (spec === 'gpui-kit') return { url: 'data:text/javascript,' + encodeURIComponent(gpuiKit), shortCircuit: true };
          if (spec === 'gpui-base') return { url: 'data:text/javascript,' + encodeURIComponent(gpuiBase), shortCircuit: true };
          if (spec === 'herdr') return { url: 'data:text/javascript,' + encodeURIComponent(herdrStub), shortCircuit: true };
          return next(spec, ctx);
        },
      });

      const { default: ThemmeyPicker } = await import(${JSON.stringify(herdrMainUrl)});
      const picker = new ThemmeyPicker();
      const cx = {
        focus_handle: () => ({}),
        timer: { after: () => {} },
        spawn: () => {},
        notify: () => {},
        stop_propagation: () => {},
      };
      picker.init({}, cx);
      assert.match(picker.input.opts.placeholder, /201/);
      for (const typed of ['antigravity pink', 'Anti Gravity', 'anti-gravity pink', 'antigravitypink']) {
        assert.deepEqual(picker.tabItems('dark', typed).map((t) => t.slug), ['antigravity-pink']);
      }
      for (const typed of ['???', 'c++']) assert.equal(picker.tabItems('dark', typed).length, 0);

      picker.baselineLoaded = true;
      picker.openedSlug = 'sakura-fog';
      picker.windowsFont = true;
      picker.switchSection('os', cx);
      assert.equal(picker.section, 'os');
      const osItems = picker.filtered();
      assert.equal(osItems.length, 33);

      const layout = picker.buildDisplayRows(osItems);
      assert.equal(layout.totalHeight, 3 * 24 + 33 * 32);
      // First header at y=0..24, first theme at y=24..56.
      assert.equal(layout.rows[0].kind, 'header');
      assert.equal(layout.rows[0].title, 'Windows');
      assert.equal(layout.rows[0].y, 0);
      assert.equal(layout.rows[0].height, 24);
      assert.equal(layout.itemLayouts[0].y, 24);
      assert.equal(layout.itemLayouts[0].height, 32);
      // Mac header at y = 24 + 15*32 = 504, first Mac theme at y = 528.
      const firstMacIdx = osItems.findIndex((t) => t.os === 'mac');
      assert.equal(firstMacIdx, 15);
      assert.equal(layout.itemLayouts[firstMacIdx].y, 24 + 15 * 32 + 24);

      // Scroll wheel uses exact y/height offsets.
      picker.at = 0;
      picker.scroll = 0;
      const tree0 = picker.render();
      const collectText = (n, out = []) => {
        if (typeof n === 'string') { out.push(n); return out; }
        if (n && Array.isArray(n.childrenList)) n.childrenList.forEach((c) => collectText(c, out));
        return out;
      };
      const allText = collectText(tree0).join('\\n');
      assert.match(allText, /OS 33/);
      assert.doesNotMatch(allText, /WIN /);
      assert.doesNotMatch(allText, /[⌘⌥]/);

      const findById = (n, id) => {
        if (!n || typeof n !== 'object') return null;
        if (n.attrs?.id === id) return n;
        for (const c of n.childrenList || []) {
          const hit = findById(c, id);
          if (hit) return hit;
        }
        return null;
      };
      const listEl = findById(tree0, 'thm-list');
      // Preview card renders immediately with the selected OS theme's catalog font_family (0ms, no state wait).
      const previewEl = findById(tree0, 'thm-preview');
      assert.ok(previewEl?.attrs?.font_family, 'OS preview card must set font_family immediately from catalog');
      assert.equal(previewEl.attrs.font_family, osItems[0].font);
      // Every OS row shows its font name on the far right (last child of the row).
      const firstOsRow = findById(tree0, \`thm-row-\${osItems[0].slug}\`);
      const lastChildText = collectText(firstOsRow.childrenList.at(-1)).join('');
      assert.equal(lastChildText, osItems[0].font);

      listEl.handlers.on_scroll_wheel({ delta: { y: -520 } }, cx);
      assert.equal(picker.scroll, 520);
      assert.equal(picker.at, firstMacIdx);

      // Sub-filter Mac + preview prompt + toggleFont + keepSelected notification.
      picker.setOsFilter('mac', cx);
      assert.equal(picker.filtered().length, 10);
      const macTree = picker.render();
      const macText = collectText(macTree).join('\\n');
      assert.match(macText, /~ % /);
      assert.match(macText, /mac · /);

      picker.toggleFont(cx);
      assert.equal(picker.windowsFont, false);
      picker.toggleFont(cx);
      assert.equal(picker.windowsFont, true);

      picker.keepSelected(cx);
      await picker.finalJob.run();
      assert.equal(notifications.at(-1).body, 'Retro OS colors, era font & cell spacing active');
      assert.ok(execCalls.some((c) => c[1].includes('--font') && c[1].includes(picker.filtered()[picker.at].slug)));

      // Sub-filter Linux prompt check.
      picker.closingAction = false;
      picker.setOsFilter('linux', cx);
      assert.equal(picker.filtered().length, 8);
      const linuxText = collectText(picker.render()).join('\\n');
      assert.match(linuxText, /~\\/projects \\$ /);
      assert.match(linuxText, /linux · /);
    `;
    execFileSync(process.execPath, ['--input-type=module', '-e', probeScript], { encoding: 'utf8' });
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('Milestone 4: offline font bundle, CLI fonts/queue, agy-hook Herdr prompt/reopen/fallback, and herdr-mod inline 4-choice UI', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'themmey-m4-'));
  try {
    const home = join(dir, 'home');
    const agyCfg = join(dir, 'gemini-config');
    const herdrHome = join(home, '.config', 'herdr-app');
    const xdgData = join(dir, 'xdg-data');
    const claudeSettings = join(home, '.claude', 'settings.json');
    const signedStorePath = join(home, '.claude', 'plugins', 'store', 'themmey_m4.json');

    mkdirSync(dirname(claudeSettings), { recursive: true });
    mkdirSync(dirname(signedStorePath), { recursive: true });
    mkdirSync(agyCfg, { recursive: true });
    mkdirSync(herdrHome, { recursive: true });
    mkdirSync(join(xdgData, 'fonts', 'themmey'), { recursive: true });

    writeFileSync(claudeSettings, JSON.stringify({ theme: 'dark' }, null, 2));
    writeFileSync(join(herdrHome, 'settings.json'), JSON.stringify({ font: 'JetBrains Mono', font_size: 14 }, null, 2));

    // 1. install.mjs copies hooks/fonts.ts, CREDITS.md, and docs/fonts/ (19 fonts + licence texts) for 100% offline use.
    const installed = installAgyAndHerdr({ action: 'install', agyConfigDir: agyCfg, herdrHome, herdrExplicit: true, skipHerdr: false });
    const runtimeFontsDir = join(installed.pluginDir, 'runtime', 'docs', 'fonts');
    assert.equal(existsSync(join(installed.pluginDir, 'runtime', 'hooks', 'fonts.ts')), true);
    assert.equal(existsSync(join(installed.pluginDir, 'runtime', 'CREDITS.md')), true);
    assert.equal(existsSync(join(runtimeFontsDir, 'PrintChar21.LICENSE.txt')), true);
    const copiedFonts = readdirSync(runtimeFontsDir);
    assert.equal(copiedFonts.filter((f) => /\.(?:ttf|otf)$/.test(f)).length, 19);
    for (const lic of ['PetMe64.LICENSE.txt', 'Bedstead.LICENSE.txt', 'AtariST8x16.LICENSE.txt']) assert.equal(copiedFonts.includes(lic), true);

    const stagedEnv = {
      ...process.env,
      USERPROFILE: home,
      HOME: home,
      XDG_DATA_HOME: xdgData,
      LOCALAPPDATA: '',
      APPDATA: '',
      HERDR_APP_HOME: herdrHome,
      THEMMEY_ROOT: '',
      PATH: '',
    };
    const offlineState = JSON.parse(
      execFileSync(process.execPath, [join(installed.pluginDir, 'themmey-cli.mjs'), 'state', '--json'], {
        encoding: 'utf8',
        env: stagedEnv,
      }),
    );
    assert.equal(offlineState.windowsFont, true);
    assert.equal(offlineState.retroFont, true);
    assert.equal(offlineState.fontPromptDontAsk, false);
    assert.equal(offlineState.pendingFontPrompt, null);
    assert.equal(Object.keys(offlineState.fontStatuses).length, 33);
    assert.equal(offlineState.fontStatuses['apple-ii'].status, 'missing');
    assert.equal(offlineState.fontStatuses['apple-ii'].targetFont, 'Print Char 21');
    assert.equal(offlineState.fontStatuses['apple-ii'].targetFontId, 'print-char-21');
    assert.ok(offlineState.fontStatuses['apple-ii'].fallbackFont);

    // 2. Claude store read-only seeding for windowsFont & fontPromptDontAsk.
    const seedHome = join(dir, 'seed-home');
    mkdirSync(join(seedHome, '.claude', 'plugins', 'store'), { recursive: true });
    writeFileSync(
      join(seedHome, '.claude', 'plugins', 'store', 'themmey_seed.json'),
      JSON.stringify({ favorites: ['apple-ii'], windowsFont: false, fontPromptDontAsk: true }),
    );
    const seededSt = await runThemmeyCli(['state', '--json'], {
      env: { USERPROFILE: seedHome, HOME: seedHome, XDG_DATA_HOME: join(dir, 'seed-xdg'), LOCALAPPDATA: '', APPDATA: '', PATH: '' },
      root: REPO_ROOT,
    });
    assert.equal(seededSt.windowsFont, false);
    assert.equal(seededSt.fontPromptDontAsk, true);
    assert.deepEqual(seededSt.favorites, ['apple-ii']);

    // 3. Offline CLI fonts [status | install | uninstall | dont-ask | reset | ack-prompt] and non-OS error exit 1.
    const linuxEnv = { USERPROFILE: home, HOME: home, XDG_DATA_HOME: xdgData, LOCALAPPDATA: '', APPDATA: '', HERDR_APP_HOME: herdrHome, PATH: '' };
    const nonOsInstall = await runThemmeyCli(['fonts', 'install', 'dracula', '--json'], { env: linuxEnv, root: join(installed.pluginDir, 'runtime') });
    assert.equal(nonOsInstall.ok, false);
    assert.match(nonOsInstall.error, /not an OS theme/i);
    assert.throws(() => {
      execFileSync(process.execPath, [join(installed.pluginDir, 'themmey-cli.mjs'), 'fonts', 'install', 'dracula', '--json'], {
        encoding: 'utf8',
        env: stagedEnv,
        stdio: 'pipe',
      });
    });

    // Pre-existing user font must never be overwritten or deleted on uninstall.
    const preExistingFont = join(xdgData, 'fonts', 'themmey', 'PxPlus_IBM_VGA_9x16.ttf');
    writeFileSync(preExistingFont, 'USER_CUSTOM_VGA9', 'utf8');

    const instApple = await runThemmeyCli(['fonts', 'install', 'apple-ii', '--json'], { env: linuxEnv, root: join(installed.pluginDir, 'runtime') });
    assert.equal(instApple.ok, true);
    assert.deepEqual(instApple.installed, ['print-char-21']);
    assert.equal(existsSync(join(xdgData, 'fonts', 'themmey', 'PrintChar21.ttf')), true);

    const instDos = await runThemmeyCli(['fonts', 'install', 'ms-dos', '--json'], { env: linuxEnv, root: join(installed.pluginDir, 'runtime') });
    assert.equal(instDos.ok, true);
    assert.deepEqual(instDos.skippedExisting, ['pxplus-ibm-vga9']);
    assert.equal(readFileSync(preExistingFont, 'utf8'), 'USER_CUSTOM_VGA9');

    const stAfterInst = await runThemmeyCli(['state', '--json'], { env: linuxEnv, root: join(installed.pluginDir, 'runtime') });
    assert.equal(stAfterInst.fontStatuses['apple-ii'].status, 'bundled');

    // fonts sync (run by install.mjs after an update): adds fonts bundled since 0.8.4 and leaves current files alone.
    const sync1 = await runThemmeyCli(['fonts', 'sync', '--json'], { env: linuxEnv, root: join(installed.pluginDir, 'runtime') });
    assert.equal(sync1.ok, true);
    assert.equal(sync1.optedIn, true);
    assert.deepEqual([...sync1.installed].sort(), ['atari-st-8x16', 'bedstead', 'glass-tty-vt220', 'ibm-3270', 'pet-me-64', 'topaz-unicode-ks13']);
    assert.deepEqual(sync1.updated, []);
    assert.equal(existsSync(join(xdgData, 'fonts', 'themmey', 'Glass_TTY_VT220.ttf')), true);
    assert.equal(existsSync(join(xdgData, 'fonts', 'themmey', 'bedstead.otf')), true);
    assert.equal(existsSync(join(xdgData, 'fonts', 'themmey', 'FSEX302.ttf')), false);
    const sync2 = await runThemmeyCli(['fonts', 'sync', '--json'], { env: linuxEnv, root: join(installed.pluginDir, 'runtime') });
    assert.deepEqual(sync2.installed, []);
    assert.match(sync2.message, /Fonts sync: up to date/);

    const uninst = await runThemmeyCli(['fonts', 'uninstall', '--json'], { env: linuxEnv, root: join(installed.pluginDir, 'runtime') });
    assert.equal(uninst.ok, true);
    assert.equal(uninst.removed.includes('print-char-21'), true);
    assert.equal(existsSync(join(xdgData, 'fonts', 'themmey', 'PrintChar21.ttf')), false);
    assert.equal(readFileSync(preExistingFont, 'utf8'), 'USER_CUSTOM_VGA9');

    const dontAskRes = await runThemmeyCli(['fonts', 'dont-ask', '--json'], { env: linuxEnv, root: join(installed.pluginDir, 'runtime') });
    assert.equal(dontAskRes.ok, true);
    assert.equal(dontAskRes.fontPromptDontAsk, true);
    const resetRes = await runThemmeyCli(['fonts', 'reset', '--json'], { env: linuxEnv, root: join(installed.pluginDir, 'runtime') });
    assert.equal(resetRes.ok, true);
    assert.equal(resetRes.windowsFont, true);
    assert.equal(resetRes.fontPromptDontAsk, false);

    // --try-on and --skip-font-prompt parse and propagate cleanly.
    assert.equal(parseCliArgs(['apply', 'apple-ii', '--skip-font-prompt']).skipFontPrompt, true);
    const tryOnRes = await runThemmeyCli(['apply', 'apple-ii', '--try-on', '--json'], { env: linuxEnv, root: join(installed.pluginDir, 'runtime') });
    assert.equal(tryOnRes.ok, true);
    assert.equal(tryOnRes.skipFontPrompt, true);

    // 4. pending-font-prompts.json bounded FIFO queue (capacity 8 fail-closed, TTL prune, ack-prompt pop).
    const qHome = join(dir, 'q-home');
    mkdirSync(join(qHome, '.claude', 'themmey'), { recursive: true });
    // Write 1 expired entry (older than FONT_PROMPT_TTL_MS) + 7 active entries -> enqueueing 2 more: 1st succeeds (8th), 2nd fails closed!
    const now = Date.now();
    const expiredSeed = {
      prompts: [
        { id: 'expired-0', slug: 'xterm', label: 'XTerm', targetFont: 'GohuFont 14', targetFontId: 'gohufont-14', fallbackFont: 'DejaVu Sans Mono', createdAt: now - FONT_PROMPT_TTL_MS - 5000 },
      ],
    };
    writeFileSync(pendingFontPromptsPath(qHome), JSON.stringify(expiredSeed, null, 2));
    assert.equal(peekPendingFontPrompt(qHome, now), null);

    const ids = [];
    for (let i = 0; i < FONT_PROMPT_MAX; i++) {
      const enq = enqueuePendingFontPrompt(qHome, {
        id: `fp-${i}`,
        slug: 'apple-ii',
        label: 'Apple II',
        targetFont: 'Print Char 21',
        targetFontId: 'print-char-21',
        fallbackFont: 'DejaVu Sans Mono',
      }, now);
      assert.equal(enq.ok, true);
      ids.push(enq.id);
    }
    const overflow = enqueuePendingFontPrompt(qHome, {
      id: 'fp-overflow',
      slug: 'xterm',
      label: 'XTerm',
      targetFont: 'GohuFont 14',
      targetFontId: 'gohufont-14',
      fallbackFont: 'DejaVu Sans Mono',
    }, now);
    assert.equal(overflow.ok, false);
    assert.equal(overflow.reason, 'queue-full');
    assert.equal(peekPendingFontPrompt(qHome, now).id, 'fp-0');

    const ack0 = await runThemmeyCli(['fonts', 'ack-prompt', 'fp-0', '--json'], {
      env: { USERPROFILE: qHome, HOME: qHome, LOCALAPPDATA: '', APPDATA: '', PATH: '' },
      root: join(installed.pluginDir, 'runtime'),
    });
    assert.equal(ack0.ok, true);
    assert.equal(ack0.removed, true);
    assert.equal(ack0.nextPrompt.id, 'fp-1');
    for (const id of ids.slice(1)) removePendingFontPrompt(qHome, id, now);
    assert.equal(peekPendingFontPrompt(qHome, now), null);

    // 5. agy-hook.mjs: /themmey fonts ..., Herdr prompt open/reopen/mod.open-failure-cleanup, --font override, --no-font skip, --inline fallback + hint.
    const hookHome = join(dir, 'hook-home');
    const hookHerdr = join(hookHome, '.config', 'herdr-app');
    const hookXdg = join(dir, 'hook-xdg');
    mkdirSync(join(hookHome, '.claude'), { recursive: true });
    mkdirSync(join(hookHerdr, 'mods', 'themmey'), { recursive: true });
    writeFileSync(join(hookHome, '.claude', 'settings.json'), JSON.stringify({ theme: 'dark' }));
    writeFileSync(join(hookHerdr, 'mods', 'themmey', 'main.js'), '// stub');
    const hookEnv = { USERPROFILE: hookHome, HOME: hookHome, XDG_DATA_HOME: hookXdg, LOCALAPPDATA: '', APPDATA: '', HERDR_APP_HOME: hookHerdr, PATH: '' };
    const stepFile = join(dir, 'm4-steps.json');
    const runtimeRoot = join(installed.pluginDir, 'runtime');

    // 5a. /themmey fonts status & error markdown
    const fontsMd = (await handlePreInvocation(
      { conversationId: 'm4-1', lastUserInput: '/themmey fonts status', initialNumSteps: 1 },
      { env: hookEnv, home: hookHome, root: runtimeRoot, stepStateFile: stepFile },
    )).injectSteps[0].systemMessage.systemMessage;
    assert.match(fontsMd, /Themmey Retro Fonts/);
    assert.match(fontsMd, /Print Char 21/);

    const fontsErrMd = (await handlePreInvocation(
      { conversationId: 'm4-1', lastUserInput: '/themmey fonts install dracula', initialNumSteps: 2 },
      { env: hookEnv, home: hookHome, root: runtimeRoot, stepStateFile: stepFile },
    )).injectSteps[0].systemMessage.systemMessage;
    assert.match(fontsErrMd, /not an OS theme/i);

    // 5b. Queue a missing font, open the overlay and complete the agy turn with one step.
    const herdrCalls = [];
    const openOkRes = await handlePreInvocation(
      { conversationId: 'm4-1', lastUserInput: '/themmey apple-ii', initialNumSteps: 3 },
      {
        env: hookEnv,
        home: hookHome,
        root: runtimeRoot,
        stepStateFile: stepFile,
        handoffDelayMs: 0,
        herdrExec: (args) => {
          herdrCalls.push(args);
          if (args[0] === 'status') return { status: 0, stdout: JSON.stringify({ overlays: [] }), stderr: '' };
          return { status: 0, stdout: '', stderr: '' };
        },
      },
    );
    assert.equal(openOkRes.terminationBehavior, 'terminate');
    assert.match(openOkRes.injectSteps[0].systemMessage.systemMessage, /Choose a font for Apple II in Herdr/);
    assert.equal(herdrCalls.filter((a) => a[0] === 'do' && a[1] === 'mod.open').length, 1);
    const headPrompt = peekPendingFontPrompt(hookHome);
    assert.equal(headPrompt.slug, 'apple-ii');

    // 5c. Overlay already open with earlier confirmPrompt AND closes during 75ms race -> reopens via mod.open!
    const raceCalls = [];
    let statusChecks = 0;
    const raceRes = await handlePreInvocation(
      { conversationId: 'm4-1', lastUserInput: '/themmey xterm', initialNumSteps: 4 },
      {
        env: hookEnv,
        home: hookHome,
        root: runtimeRoot,
        stepStateFile: stepFile,
        handoffDelayMs: 10,
        herdrExec: (args) => {
          raceCalls.push(args);
          if (args[0] === 'status') {
            statusChecks++;
            // 1st status check: overlay was open; 2nd status check (post-enqueue): overlay closed before acking!
            return { status: 0, stdout: JSON.stringify({ overlays: statusChecks === 1 ? ['themmey'] : [] }), stderr: '' };
          }
          return { status: 0, stdout: '', stderr: '' };
        },
      },
    );
    assert.equal(raceRes.terminationBehavior, 'terminate');
    assert.match(raceRes.injectSteps[0].systemMessage.systemMessage, /Choose a font for XTerm in Herdr/);
    assert.equal(raceCalls.filter((a) => a[0] === 'do' && a[1] === 'mod.open').length, 1);

    // 5d. mod.open fails -> removes ONLY its matching id (leaving earlier queued entries intact) and falls back to inline apply + hint!
    const failOpenRes = await handlePreInvocation(
      { conversationId: 'm4-1', lastUserInput: '/themmey linux-tty', initialNumSteps: 5 },
      {
        env: hookEnv,
        home: hookHome,
        root: runtimeRoot,
        stepStateFile: stepFile,
        handoffDelayMs: 0,
        herdrExec: (args) => {
          if (args[0] === 'status') return { status: 0, stdout: JSON.stringify({ overlays: [] }), stderr: '' };
          return { status: 1, stdout: '', stderr: 'failed to open' };
        },
      },
    );
    const failMd = failOpenRes.injectSteps[0].systemMessage.systemMessage;
    assert.match(failMd, /Missing font: PxPlus IBM VGA8 \(using fallback .+\)\. Run `\/themmey fonts install linux-tty` \(or `\/themmey fonts install all`\) to install\./);
    const queueAfterFail = JSON.parse(readFileSync(pendingFontPromptsPath(hookHome), 'utf8')).prompts;
    assert.equal(queueAfterFail.some((p) => p.slug === 'linux-tty'), false);
    assert.equal(queueAfterFail.some((p) => p.slug === 'apple-ii'), true);
    assert.equal(queueAfterFail.some((p) => p.slug === 'xterm'), true);

    // Drain hookHome queue before testing plain picker toggle & --no-font / --font gate
    for (const p of queueAfterFail) removePendingFontPrompt(hookHome, p.id);

    // 5e. Overlay open in plain picker mode (no pendingFontPrompt) -> toggles/reopens via mod.open!
    const toggleCalls = [];
    let toggleStatusN = 0;
    const plainOpenRes = await handlePreInvocation(
      { conversationId: 'm4-1', lastUserInput: '/themmey apple-ii', initialNumSteps: 6 },
      {
        env: hookEnv,
        home: hookHome,
        root: runtimeRoot,
        stepStateFile: stepFile,
        handoffDelayMs: 5,
        herdrExec: (args) => {
          toggleCalls.push(args);
          if (args[0] === 'status') {
            toggleStatusN++;
            return { status: 0, stdout: JSON.stringify({ overlays: toggleStatusN === 1 ? ['themmey'] : [] }), stderr: '' };
          }
          return { status: 0, stdout: '', stderr: '' };
        },
      },
    );
    assert.deepEqual(plainOpenRes, openOkRes);
    assert.equal(toggleCalls.filter((a) => a[0] === 'do' && a[1] === 'mod.open').length, 2);
    removePendingFontPrompt(hookHome, peekPendingFontPrompt(hookHome).id);

    // 5f. --no-font skips prompt gate even when Herdr is running; --font triggers gate even when saved windowsFont is false; --inline falls back with hint.
    await runThemmeyCli(['--no-font'], { env: hookEnv, root: runtimeRoot });
    let herdrCalledForNoFont = false;
    const noFontHook = await handlePreInvocation(
      { conversationId: 'm4-1', lastUserInput: '/themmey apple-ii --no-font', initialNumSteps: 7 },
      {
        env: hookEnv,
        home: hookHome,
        root: runtimeRoot,
        stepStateFile: stepFile,
        herdrExec: () => {
          herdrCalledForNoFont = true;
          return { status: 0, stdout: JSON.stringify({ overlays: [] }), stderr: '' };
        },
      },
    );
    assert.equal(herdrCalledForNoFont, false);
    assert.doesNotMatch(noFontHook.injectSteps[0].systemMessage.systemMessage, /Missing font:/);

    const fontOverrideHook = await handlePreInvocation(
      { conversationId: 'm4-1', lastUserInput: '/themmey apple-ii --font --inline', initialNumSteps: 8 },
      { env: hookEnv, home: hookHome, root: runtimeRoot, stepStateFile: stepFile },
    );
    assert.match(fontOverrideHook.injectSteps[0].systemMessage.systemMessage, /Missing font: Print Char 21/);

    // 6. herdr-mod/main.js: default-ON windowsFont, Missing font badge, inline 4-choice confirmation (keyboard/mouse/focus/queue drain/Esc).
    const herdrMainUrl = new URL(`file:///${join(installed.herdrModDir, 'main.js').replace(/\\/g, '/')}`).href;
    const m4ProbeScript = `
      import assert from 'node:assert/strict';
      import { registerHooks } from 'node:module';

      const notifications = [];
      const execCalls = [];
      const closedOverlays = [];
      const timerCallbacks = [];
      let stateQueue = [
        { id: 'qp-1', slug: 'apple-ii', label: 'Apple II', targetFont: 'Print Char 21', targetFontId: 'print-char-21', fallbackFont: 'DejaVu Sans Mono' },
        { id: 'qp-2', slug: 'xterm', label: 'XTerm', targetFont: 'GohuFont 14', targetFontId: 'gohufont-14', fallbackFont: 'DejaVu Sans Mono' },
      ];
      let appleStatus = 'missing';
      let xtermStatus = 'missing';
      let dontAskState = false;
      let enqueueAfterFirstAck = false;

      const makeEl = (tag, extra = {}) => {
        const node = { tag, ...extra, childrenList: [], handlers: {}, attrs: {} };
        const proxy = new Proxy(node, {
          get(target, prop) {
            if (prop in target) return target[prop];
            if (prop === 'when') return (cond, fn) => { if (cond) fn(proxy); return proxy; };
            if (prop === 'child') return (c) => { target.childrenList.push(c); return proxy; };
            if (prop === 'children') return (arr) => { target.childrenList.push(...arr); return proxy; };
            if (prop === 'on_click' || prop === 'on_scroll_wheel' || prop === 'on_key_down') {
              return (fn) => { target.handlers[prop] = fn; return proxy; };
            }
            return (...args) => { target.attrs[prop] = args.length <= 1 ? args[0] : args; return proxy; };
          },
        });
        return proxy;
      };

      const gpuiKit = \`
        export class View {}
        export const div = () => globalThis.__makeEl('div');
      \`;
      const gpuiBase = \`
        export const v_flex = () => globalThis.__makeEl('v_flex');
        export const h_flex = () => globalThis.__makeEl('h_flex');
        export class InputState {
          constructor(opts) { this.opts = opts; this.val = ''; this.cbs = {}; this.focusCount = 0; }
          static new(opts) { return new InputState(opts); }
          on(ev, fn) { this.cbs[ev] = fn; }
          value() { return this.val; }
          set_value(v) { this.val = v; }
          focus() { this.focusCount++; globalThis.__lastFocus = 'input'; }
        }
        export const Input = { new: (s) => globalThis.__makeEl('Input', { state: s }) };
      \`;
      const herdrStub = \`
        export const exec = async (cmd, args) => {
          globalThis.__execCalls.push([cmd, args]);
          const sub = args[1];
          if (sub === 'state') {
            if (globalThis.__stateReplies?.length) return globalThis.__stateReplies.shift()();
            return {
              code: 0,
              stdout: JSON.stringify({
                current: 'sakura-fog',
                active: 'sakura-fog',
                windowsFont: true,
                fontPromptDontAsk: globalThis.__getDontAsk(),
                favorites: [],
                fontStatuses: {
                  'apple-ii': { status: globalThis.__getAppleStatus(), targetFont: 'Print Char 21', targetFontId: 'print-char-21', fallbackFont: 'DejaVu Sans Mono' },
                  'xterm': { status: globalThis.__getXtermStatus(), targetFont: 'GohuFont 14', targetFontId: 'gohufont-14', fallbackFont: 'DejaVu Sans Mono' },
                },
                pendingFontPrompt: globalThis.__peekQueue(),
              }),
            };
          }
          if (sub === 'fonts' && args[2] === 'install') {
            if (args[3] === 'print-char-21' || args[3] === 'apple-ii') globalThis.__setAppleStatus('bundled');
            if (args[3] === 'all') { globalThis.__setAppleStatus('bundled'); globalThis.__setXtermStatus('bundled'); }
            return { code: 0, stdout: JSON.stringify({ ok: true }) };
          }
          if (sub === 'fonts' && args[2] === 'dont-ask') {
            globalThis.__setDontAsk(true);
            return { code: 0, stdout: JSON.stringify({ ok: true }) };
          }
          if (sub === 'fonts' && args[2] === 'ack-prompt') {
            const next = globalThis.__ackQueue(args[3]);
            return { code: 0, stdout: JSON.stringify({ ok: true, removed: true, nextPrompt: next }) };
          }
          return { code: 0, stdout: JSON.stringify({ ok: true }) };
        };
        export const theme = () => ({
          popover: '#111', selected: '#222', hover: '#333', border: '#444', raised: '#555',
          foreground: '#fff', muted: '#aaa', dim: '#777', accent: '#0af', background: '#000',
        });
        export const props = () => ({ overlay: 'thm' });
        export const closeOverlay = (id) => { globalThis.__closedOverlays.push(id); };
        export const checking = () => false;
        export const notify = (n) => globalThis.__notifications.push(n);
        export const run = () => null;
        export const setShared = () => null;
      \`;

      globalThis.__makeEl = makeEl;
      globalThis.__notifications = notifications;
      globalThis.__execCalls = execCalls;
      globalThis.__closedOverlays = closedOverlays;
      globalThis.__lastFocus = '';
      globalThis.__getDontAsk = () => dontAskState;
      globalThis.__setDontAsk = (v) => { dontAskState = v; };
      globalThis.__getAppleStatus = () => appleStatus;
      globalThis.__setAppleStatus = (v) => { appleStatus = v; };
      globalThis.__getXtermStatus = () => xtermStatus;
      globalThis.__setXtermStatus = (v) => { xtermStatus = v; };
      globalThis.__peekQueue = () => stateQueue[0] || null;
      globalThis.__ackQueue = (id) => {
        stateQueue = stateQueue.filter((q) => q.id !== id);
        if (enqueueAfterFirstAck) {
          enqueueAfterFirstAck = false;
          stateQueue.push({ id: 'qp-3', slug: 'xterm', label: 'XTerm', targetFont: 'GohuFont 14', targetFontId: 'gohufont-14', fallbackFont: 'DejaVu Sans Mono' });
        }
        return stateQueue[0] || null;
      };

      registerHooks({
        resolve(spec, ctx, next) {
          if (spec === 'gpui-kit') return { url: 'data:text/javascript,' + encodeURIComponent(gpuiKit), shortCircuit: true };
          if (spec === 'gpui-base') return { url: 'data:text/javascript,' + encodeURIComponent(gpuiBase), shortCircuit: true };
          if (spec === 'herdr') return { url: 'data:text/javascript,' + encodeURIComponent(herdrStub), shortCircuit: true };
          return next(spec, ctx);
        },
      });

      const { default: ThemmeyPicker } = await import(${JSON.stringify(herdrMainUrl)});
      const collectText = (n, out = []) => {
        if (typeof n === 'string') { out.push(n); return out; }
        if (n && Array.isArray(n.childrenList)) n.childrenList.forEach((c) => collectText(c, out));
        return out;
      };
      const findById = (n, id) => {
        if (!n || typeof n !== 'object') return null;
        if (n.attrs?.id === id) return n;
        for (const c of n.childrenList || []) {
          const hit = findById(c, id);
          if (hit) return hit;
        }
        return null;
      };

      const makeCx = () => ({
        focus_handle: () => ({ focusCount: 0, focus() { this.focusCount++; globalThis.__lastFocus = 'handle'; } }),
        timer: { after: (ms, fn) => timerCallbacks.push({ ms, fn }) },
        spawn: (fn) => { Promise.resolve().then(() => fn(makeCx())); },
        notify: () => {},
        stop_propagation: () => {},
      });

      // Test A: init() with pendingFontPrompt opens confirmPrompt directly, guards 120ms input focus, drains queue (including Install all -> auto-ack remaining!), and closes only when empty.
      const p1 = new ThemmeyPicker();
      p1.init({}, makeCx());
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(p1.windowsFont, true);
      assert.equal(p1.confirmPrompt?.theme.slug, 'apple-ii');
      assert.equal(p1.confirmPrompt?.promptId, 'qp-1');
      assert.equal(globalThis.__lastFocus, 'handle');

      // 120ms timer callback must NOT steal focus back to input while confirmPrompt is active!
      const refocusTimer = timerCallbacks.find((t) => t.ms === 120);
      assert.ok(refocusTimer);
      refocusTimer.fn();
      assert.equal(globalThis.__lastFocus, 'handle');

      // Input change/submit must be guarded while confirmPrompt is active.
      p1.input.set_value('1');
      p1.input.cbs.change({}, makeCx());
      assert.equal(p1.query, '');

      const treeConfirm = p1.render();
      const confirmText = collectText(treeConfirm).join('\\n');
      assert.match(confirmText, /Missing font: Print Char 21/);
      assert.match(confirmText, /Install Print Char 21 for Apple II/);
      assert.match(confirmText, /Install all vintage OS fonts/);
      assert.match(confirmText, /Skip this time \\(use fallback\\)/);
      assert.match(confirmText, /Don't ask again/);

      // Click choice 1 ("Install all vintage OS fonts") -> installs all, applies apple-ii, auto-applies & acks qp-2 (now installed!), closes overlay!
      const btn1 = findById(treeConfirm, 'thm-font-choice-1');
      assert.ok(btn1);
      btn1.handlers.on_click({}, makeCx());
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(closedOverlays.length, 1);
      assert.equal(stateQueue.length, 0);
      assert.ok(execCalls.some((c) => c[1].includes('fonts') && c[1].includes('install') && c[1].includes('all')));
      assert.ok(execCalls.some((c) => c[1].includes('ack-prompt') && c[1].includes('qp-1')));
      assert.ok(execCalls.some((c) => c[1].includes('ack-prompt') && c[1].includes('qp-2')));

      // Test B: Picker mode: ↑/↓ navigation never opens confirmPrompt; Enter on missing OS theme opens confirmPrompt; Esc returns to picker & restores input focus; key '1' installs single font & closes.
      appleStatus = 'missing';
      xtermStatus = 'missing';
      dontAskState = false;
      stateQueue = [];
      closedOverlays.length = 0;
      execCalls.length = 0;

      const p2 = new ThemmeyPicker();
      p2.init({}, makeCx());
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(p2.confirmPrompt, null);
      p2.switchSection('os', makeCx());
      const appleIdx = p2.filtered().findIndex((t) => t.slug === 'apple-ii');
      assert.ok(appleIdx >= 0);
      p2.at = appleIdx;
      p2.move(1, makeCx());
      p2.move(-1, makeCx());
      assert.equal(p2.confirmPrompt, null);
      const badgeTree = p2.render();
      assert.match(collectText(badgeTree).join('\\n'), /Missing font: Print Char 21/);

      // Enter opens inline confirmation without closing
      p2.keepSelected(makeCx());
      assert.equal(p2.closingAction, false);
      assert.equal(p2.confirmPrompt?.promptId, null);
      assert.equal(closedOverlays.length, 0);

      // Esc inside picker confirmPrompt returns to picker and restores input focus
      const rootEl = p2.render();
      rootEl.handlers.on_key_down({ key: 'escape', modifiers: {} }, makeCx());
      assert.equal(p2.confirmPrompt, null);
      assert.equal(globalThis.__lastFocus, 'input');

      // Re-open confirmPrompt, navigate with down/up, press '1' to install Print Char 21, and verify post-ack recheck picks up late-enqueued qp-late!
      p2.keepSelected(makeCx());
      stateQueue = [];
      const root2 = p2.render();
      root2.handlers.on_key_down({ key: 'down', modifiers: {} }, makeCx());
      assert.equal(p2.confirmPrompt.choice, 1);
      root2.handlers.on_key_down({ key: 'up', modifiers: {} }, makeCx());
      assert.equal(p2.confirmPrompt.choice, 0);
      // Simulate a prompt enqueued right before final state --json check
      stateQueue = [{ id: 'qp-late', slug: 'xterm', label: 'XTerm', targetFont: 'GohuFont 14', targetFontId: 'gohufont-14', fallbackFont: 'DejaVu Sans Mono' }];
      root2.handlers.on_key_down({ key: '1', modifiers: {} }, makeCx());
      await new Promise((r) => setTimeout(r, 30));
      // Must NOT have closed because qp-late was eligible and missing!
      assert.equal(closedOverlays.length, 0);
      assert.equal(p2.confirmPrompt?.promptId, 'qp-late');
      assert.equal(p2.confirmPrompt?.theme.slug, 'xterm');

      // Press Esc on queued prompt qp-late -> acks qp-late and closes overlay!
      p2.render().handlers.on_key_down({ key: 'escape', modifiers: {} }, makeCx());
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(closedOverlays.length, 1);
      assert.ok(execCalls.some((c) => c[1].includes('ack-prompt') && c[1].includes('qp-late')));

      // The first CLI call can time out, return truncated output, or finish after Esc.
      const jobs = [];
      const cx = { ...makeCx(), spawn: (fn) => jobs.push(fn(cx)) };
      const start = (...replies) => {
        globalThis.__stateReplies = replies;
        const picker = new ThemmeyPicker();
        picker.init({}, cx);
        return picker;
      };
      const ok = () => ({ code: 0, stdout: JSON.stringify({ active: 'nord', current: 'nord', windowsFont: true }) });
      const recovered = start(() => { throw new Error('timeout'); }, ok);
      recovered.input.set_value('dracula');
      recovered.input.cbs.change({}, cx);
      await jobs.shift();
      assert.equal(recovered.baselineLoaded, true);
      assert.equal(recovered.openedSlug, 'nord');
      assert.equal(recovered.query, 'dracula');
      assert.equal(recovered.filtered()[0].slug, 'dracula');

      const failed = start(() => ({ code: 0, stdout: '{' }), () => ({ code: 0, stdout: '{}' }), ok);
      await jobs.shift();
      assert.equal(failed.baselineLoaded, false);
      assert.match(collectText(failed.render()).join(' '), /Enter to retry/);
      const retry = findById(failed.render(), 'thm-retry');
      assert.ok(retry);
      retry.handlers.on_click({}, cx);
      failed.input.cbs.submit({}, cx);
      assert.equal(jobs.length, 1);
      await jobs.shift();
      assert.equal(failed.openedSlug, 'nord');
      assert.equal(failed.baselineLoaded, true);
      assert.equal(failed.stateFailed, false);
      assert.equal(failed.statusNote, '');
      assert.equal(findById(failed.render(), 'thm-retry'), null);

      const keyboard = start(() => ({ code: 1 }), () => ({ code: 1 }), ok);
      await jobs.shift();
      const failedView = keyboard.render();
      assert.equal(findById(failedView, 'thm-font-toggle').handlers.on_click, undefined);
      failedView.handlers.on_key_down({ key: 'return', modifiers: {} }, cx);
      keyboard.input.cbs.submit({}, cx); // Input submission must not duplicate a bubbling Return.
      assert.equal(jobs.length, 1);
      await jobs.shift();
      assert.equal(keyboard.baselineLoaded, true);
      assert.equal(typeof findById(keyboard.render(), 'thm-font-toggle').handlers.on_click, 'function');

      const closed = start(() => ({ code: 1, stdout: '' }), ok);
      closed.cancelOrUndo(cx);
      await jobs.shift();
      assert.equal(closed.baselineLoaded, false);
      assert.equal(globalThis.__stateReplies.length, 1, 'no retry after closing');
      assert.equal(jobs.length, 0);
    `;
    execFileSync(process.execPath, ['--input-type=module', '-e', m4ProbeScript], { encoding: 'utf8' });
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('herdr-mod favorites: unfavoriting in Favorites previews the newly selected row, and a failed save rolls back', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'themmey-favs-'));
  try {
    const modDir = join(dir, 'mod');
    mkdirSync(modDir, { recursive: true });
    writeFileSync(join(modDir, 'main.js'), readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'herdr-mod', 'main.js'), 'utf8'));
    writeFileSync(join(modDir, 'catalog.js'), buildCatalogModule());
    writeFileSync(join(modDir, 'cli-path.js'), 'export const CLI_PATH = "cli.mjs";\n');
    const mainUrl = new URL(`file:///${join(modDir, 'main.js').replace(/\\/g, '/')}`).href;
    const probe = `
      import assert from 'node:assert/strict';
      import { registerHooks } from 'node:module';
      const el = () => new Proxy({}, { get: (_t, p) => (p === 'then' ? undefined : () => el()) });
      globalThis.__el = el;
      globalThis.__favOk = true;
      globalThis.__renderOk = true;
      globalThis.__execCalls = [];
      globalThis.__runCalls = [];
      const stubs = {
        'gpui-kit': 'export class View {}; export const div = () => globalThis.__el();',
        'gpui-base': 'export const v_flex = () => globalThis.__el(); export const h_flex = v_flex; export class InputState { static new(o) { const s = new InputState(); s.opts = o; return s; } on() {} value() { return ""; } set_value() {} focus() {} } export const Input = { new: () => globalThis.__el() };',
        herdr: 'export const exec = async (cmd, args) => { globalThis.__execCalls.push(args); if (args[1] === "fav") return globalThis.__favOk ? { code: 0, stdout: JSON.stringify({ ok: true, favorites: globalThis.__favResult }) } : { code: 1, stdout: "" }; if (args[1] === "render") return globalThis.__renderOk ? { code: 0, stdout: JSON.stringify({ ok: true, mode: args[2] }) } : { code: 1, stdout: "" }; return { code: 0, stdout: "{}" }; }; export const theme = () => ({}); export const props = () => ({}); export const closeOverlay = () => {}; export const checking = () => true; export const notify = () => {}; export const run = (cmd, args) => { globalThis.__runCalls.push([cmd, args]); return null; }; export const setShared = () => null;',
      };
      registerHooks({ resolve(spec, ctx, next) { return stubs[spec] ? { url: 'data:text/javascript,' + encodeURIComponent(stubs[spec]), shortCircuit: true } : next(spec, ctx); } });
      const { default: Picker } = await import(${JSON.stringify(mainUrl)});
      const timers = [];
      const spawned = [];
      const cx = { focus_handle: () => ({}), timer: { after: (_ms, fn) => timers.push(fn) }, spawn: (fn) => spawned.push(fn(cx)), notify() {}, stop_propagation() {} };
      const p = new Picker();
      p.init({}, cx);
      await Promise.all(spawned.splice(0));
      p.baselineLoaded = true;
      p.openedSlug = 'sakura-fog';
      p.favorites = ['apple-ii', 'ubuntu-human'];
      p.section = 'favorites';
      p.at = 0;
      const [, second] = p.filtered().map((t) => t.slug);

      // 1. Unfavorite the highlighted row: the next row is now selected and must be previewed.
      timers.length = 0;
      globalThis.__favResult = [second];
      p.toggleFav(cx);
      assert.equal(p.filtered()[p.at].slug, second);
      assert.equal(timers.length, 1, 'a try-on is scheduled for the newly selected favorite');
      await Promise.all(spawned.splice(0));
      assert.deepEqual(p.favorites, [second]);

      // 2. A failed save restores the list and says so.
      globalThis.__favOk = false;
      p.section = 'dark';
      p.at = 0;
      const before = [...p.favorites];
      p.toggleFav(cx);
      assert.notDeepEqual(p.favorites, before);
      await Promise.all(spawned.splice(0));
      assert.deepEqual(p.favorites, before);
      assert.equal(p.statusNote, 'Favorite not saved');

      // 3. Render mode toggle persists via CLI render subcommand, reverts on failure for retry, and cycles Auto -> Modern -> Retro.
      p.setHerdrRender('grayscale', cx);
      assert.equal(p.herdrRender, 'grayscale');
      await Promise.all(spawned.splice(0));
      assert.ok(globalThis.__execCalls.some((a) => a[1] === 'render' && a[2] === 'grayscale'));

      globalThis.__renderOk = false;
      p.setHerdrRender('aliased', cx);
      await Promise.all(spawned.splice(0));
      assert.equal(p.herdrRender, 'grayscale', 'failed render reverts so the user can retry');
      assert.equal(p.statusNote, 'Render change failed');

      globalThis.__renderOk = true;
      p.cycleHerdrRender(cx);
      assert.equal(p.herdrRender, 'aliased');
      await Promise.all(spawned.splice(0));
      assert.ok(globalThis.__execCalls.some((a) => a[1] === 'render' && a[2] === 'aliased'));
      p.cycleHerdrRender(cx);
      assert.equal(p.herdrRender, 'auto');
      await Promise.all(spawned.splice(0));
      assert.ok(globalThis.__execCalls.some((a) => a[1] === 'render' && a[2] === 'auto'));

      // 4. Spacing link cancels pending try-on timers and opens Herdr Settings -> Look.
      p.dirtyTryOn = false;
      timers.length = 0;
      p.scheduleTryOn(cx);
      const callsBeforeOpen = globalThis.__execCalls.length;
      p.openLookSettings(cx);
      for (const fn of timers.splice(0)) fn(cx);
      await Promise.all(spawned.splice(0));
      assert.equal(globalThis.__execCalls.length, callsBeforeOpen, 'pending try-on timer must not fire after close');
      assert.deepEqual(globalThis.__runCalls.at(-1), ['app.settings', { section: 'look' }]);
    `;
    execFileSync(process.execPath, ['--input-type=module', '-e', probe], { encoding: 'utf8', cwd: dir });
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('pane header: a plain install refreshes the option text of every wired layout, leaving edited options alone', () => {
  const home = mkdtempSync(join(tmpdir(), 'themmey-refresh-'));
  try {
    mkdirSync(join(home, 'layouts'));
    const header = { tab: 'active', pane: { header: { content: { mod: 'themmey-pane' } } } };
    const layout = (option) => ({ id: 'root', type: 'block', cloned_from: { name: 'main', version: 1 }, content: header, options: { pane_header: option } });
    const old = { ...HERDR_PANE_OPTION, description: "What each pane's header shows. Right-click the name to copy the path." };
    const oldRenderOpt = {
      kind: 'choice',
      label: 'Text render',
      description: 'How terminal text renders on non-OS themes. OS themes keep their authentic era rendering.',
      default: 'grayscale',
      choices: [
        { value: 'grayscale', label: 'Grayscale' },
        { value: 'crisp', label: 'Crisp' },
        { value: 'cleartype', label: 'ClearType' },
        { value: 'aliased', label: 'Aliased' },
      ],
    };
    const mine = { ...HERDR_PANE_OPTION, description: 'My own words' };
    writeFileSync(join(home, 'layouts', 'a.json'), JSON.stringify({ ...layout(old), options: { pane_header: old, text_render: oldRenderOpt } }));
    writeFileSync(join(home, 'layouts', 'b.json'), JSON.stringify(layout(mine)));
    const reordered = Object.fromEntries(Object.entries(old).reverse());
    writeFileSync(join(home, 'layouts', 'd.json'), JSON.stringify(layout(reordered)));
    writeFileSync(join(home, 'layouts', 'c.json'), JSON.stringify({ ...layout(old), content: { tab: 'active', pane: { header: { content: { mod: 'sheet-pane' } } } } }));
    assert.deepEqual(refreshHerdrPaneOptions(home), ['a', 'b', 'd'], 'every wired layout gets Text render and updated Pane header text');
    const read = (n) => JSON.parse(readFileSync(join(home, 'layouts', `${n}.json`), 'utf8'));
    assert.deepEqual(read('a').options.pane_header, HERDR_PANE_OPTION);
    assert.deepEqual(read('a').options.text_render, HERDR_RENDER_OPTION);
    assert.equal(read('b').options.pane_header.description, 'My own words');
    assert.deepEqual(read('b').options.text_render, HERDR_RENDER_OPTION);
    assert.equal(read('c').options.pane_header.description, old.description, 'a layout not using the header is not touched');
    assert.equal(read('c').options.text_render, undefined);
    assert.deepEqual(refreshHerdrPaneOptions(home), [], 'a second install changes nothing');
  } finally {
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('pane colors: a theme that differs only in one ANSI color gets its own chips', async () => {
  const H = await import(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '..', 'herdr-mod', 'pane-header', 'header-colors.js')).href);
  const live = { background: '#101010', selection: '#202020', accent: '#3b78ff', foreground: '#dddddd', ansi1: '#e74856', ansi2: '#16c60c', ansi3: '#f9f1a5', ansi4: '#3b78ff', ansi5: '#b4009e', ansi6: '#61d6d6' };
  const a = H.setFor([], live);
  const b = H.setFor([], { ...live, ansi2: '#88ff00' });
  assert.notEqual(a, b);
  assert.equal(H.setFor([], { ...live, ansi2: '#88ff00' }), b, 'the same colors reuse the kept set');
});

test('syncCodex updates CODEX_HOME/themes/themmey.tmTheme and [tui].theme on apply, backs up config.toml, and respects custom themes', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'themmey-codex-sync-'));
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const codexHome = join(home, 'custom-codex');
  mkdirSync(codexHome, { recursive: true });
  const configPath = join(codexHome, 'config.toml');
  const originalConfig = 'model = "gpt-6.3-astra"\n\n[tui]\nstatus_line_use_colors = true\ntheme = "catppuccin-mocha"\n';
  writeFileSync(configPath, originalConfig, 'utf8');

  const env = { HOME: home, USERPROFILE: home, CODEX_HOME: codexHome, APPDATA: join(home, 'roaming'), LOCALAPPDATA: join(home, 'local'), PATH: '' };
  const res = await runThemmeyCli(['apply', 'everforest-light', '--skip-font-prompt'], { root: REPO_ROOT, env });
  assert.equal(res.ok, true);

  const tmPath = join(codexHome, 'themes', 'themmey.tmTheme');
  assert.ok(existsSync(tmPath), 'live themmey.tmTheme must be written');
  const tmXml = readFileSync(tmPath, 'utf8');
  assert.ok(tmXml.includes('<key>background</key><string>#FDF6E3</string>'));
  assert.match(tmXml, /markup\.heading\.1\.markdown/);

  const nextConfig = readFileSync(configPath, 'utf8');
  assert.ok(nextConfig.includes('theme = "themmey"'), 'built-in catppuccin-mocha switches to live themmey');
  assert.ok(nextConfig.includes('status_line_use_colors = true'));
  const backups = collectBackups(join(home, '.claude', 'backups', 'settings', 'codex'));
  assert.equal(backups.length, 1, 'original config.toml backed up before edit');
  assert.equal(readFileSync(backups[0], 'utf8'), originalConfig);

  // Custom user theme in config.toml stays untouched on subsequent theme picks while themmey.tmTheme stays refreshed.
  writeFileSync(configPath, 'model = "gpt-6.3-astra"\n\n[tui]\ntheme = "my-custom-palette"\n', 'utf8');
  const res2 = await runThemmeyCli(['apply', 'nord', '--skip-font-prompt'], { root: REPO_ROOT, env });
  assert.equal(res2.ok, true);
  assert.ok(readFileSync(configPath, 'utf8').includes('theme = "my-custom-palette"'));
  assert.ok(readFileSync(tmPath, 'utf8').includes('<key>background</key><string>#2E3440</string>'));

  // Transient try-on preview does not mutate config.toml, and Herdr cancel --restore leaves Codex completely untouched.
  const mochaConfig = 'model = "gpt-6.3-astra"\n\n[tui]\ntheme = "catppuccin-mocha"\n';
  writeFileSync(configPath, mochaConfig, 'utf8');
  const previewRes = await runThemmeyCli(['apply', 'dracula', '--try-on', '--skip-font-prompt'], { root: REPO_ROOT, env });
  assert.equal(previewRes.ok, true);
  assert.equal(readFileSync(configPath, 'utf8'), mochaConfig, 'try-on must not rewrite config.toml');
  const beforeRestoreTm = readFileSync(tmPath, 'utf8');
  const restoreRes = await runThemmeyCli(['apply', 'everforest-light', '--restore', '--skip-font-prompt'], { root: REPO_ROOT, env });
  assert.equal(restoreRes.ok, true);
  assert.equal(readFileSync(configPath, 'utf8'), mochaConfig, 'Herdr cancel --restore must not commit Codex config.toml');
  assert.equal(readFileSync(tmPath, 'utf8'), beforeRestoreTm, 'Herdr cancel --restore leaves live themmey.tmTheme untouched');

  // --restore also never creates an absent themmey.tmTheme when Herdr fast preview never touched Codex.
  rmSync(tmPath, { force: true });
  const restoreAbsentRes = await runThemmeyCli(['apply', 'everforest-light', '--restore', '--skip-font-prompt'], { root: REPO_ROOT, env });
  assert.equal(restoreAbsentRes.ok, true);
  assert.equal(readFileSync(configPath, 'utf8'), mochaConfig, 'Herdr cancel --restore with absent theme must not mutate config.toml');
  assert.ok(!existsSync(tmPath), 'Herdr cancel --restore must not create absent themmey.tmTheme');

  // Font-only --restore and --try-on on an active OS theme also honor codexMode without mutating config.toml.
  const osApply = await runThemmeyCli(['apply', 'windows-95', '--no-font', '--skip-font-prompt'], { root: REPO_ROOT, env });
  assert.equal(osApply.ok, true);
  writeFileSync(configPath, mochaConfig, 'utf8');
  const osTmBefore = readFileSync(tmPath, 'utf8');
  const fontRestoreRes = await runThemmeyCli(['apply', '--font', '--restore', '--skip-font-prompt'], { root: REPO_ROOT, env });
  assert.equal(fontRestoreRes.ok, true);
  assert.equal(readFileSync(configPath, 'utf8'), mochaConfig, 'font-only --restore must not mutate config.toml');
  assert.equal(readFileSync(tmPath, 'utf8'), osTmBefore, 'font-only --restore leaves existing themmey.tmTheme untouched');
  rmSync(tmPath, { force: true });
  const fontRestoreAbsent = await runThemmeyCli(['apply', '--no-font', '--restore', '--skip-font-prompt'], { root: REPO_ROOT, env });
  assert.equal(fontRestoreAbsent.ok, true);
  assert.equal(readFileSync(configPath, 'utf8'), mochaConfig, 'font-only --no-font --restore must not mutate config.toml');
  assert.ok(!existsSync(tmPath), 'font-only --restore must not create absent themmey.tmTheme');
  const fontTryOnRes = await runThemmeyCli(['apply', '--font', '--try-on', '--skip-font-prompt'], { root: REPO_ROOT, env });
  assert.equal(fontTryOnRes.ok, true);
  assert.equal(readFileSync(configPath, 'utf8'), mochaConfig, 'font-only --try-on must not mutate config.toml');
  assert.ok(!existsSync(tmPath), 'font-only --try-on must not create absent themmey.tmTheme');

  // Personal non-Themmey themmey.tmTheme is never clobbered and config.toml stays untouched.
  writeFileSync(tmPath, '<plist>my custom theme</plist>\n', 'utf8');
  const customRes = await runThemmeyCli(['apply', 'gruvbox-light', '--skip-font-prompt'], { root: REPO_ROOT, env });
  assert.equal(customRes.ok, true);
  assert.equal(readFileSync(tmPath, 'utf8'), '<plist>my custom theme</plist>\n');
  assert.ok(readFileSync(configPath, 'utf8').includes('theme = "catppuccin-mocha"'));

  // Missing config.toml skips Codex without creating ~/.codex.
  const emptyHome = mkdtempSync(join(tmpdir(), 'themmey-codex-none-'));
  t.after(() => rmSync(emptyHome, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const res3 = await runThemmeyCli(['apply', 'nord', '--skip-font-prompt'], { root: REPO_ROOT, env: { HOME: emptyHome, USERPROFILE: emptyHome, APPDATA: join(emptyHome, 'roaming'), LOCALAPPDATA: join(emptyHome, 'local'), PATH: '' } });
  assert.equal(res3.ok, true);
  assert.ok(!existsSync(join(emptyHome, '.codex')));
});

test('syncMcode refreshes both variants and preserves user settings and theme files', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'themmey-mcode-sync-'));
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const baseEnv = { HOME: home, USERPROFILE: home, APPDATA: join(home, 'roaming'), LOCALAPPDATA: join(home, 'local'), PATH: '' };
  const dir = join(home, 'mcode-override');
  const profile = join(home, '.minimax-test.profile');
  const paths = (root) => ({
    settings: join(root, 'tui', 'tui-settings.json'),
    dark: join(root, 'tui', 'themes', 'themmey-dark.json'),
    light: join(root, 'tui', 'themes', 'themmey-light.json'),
    legacyTheme: join(root, 'tui', 'themes', 'themmey.json'),
  });
  const { settings, dark, light, legacyTheme } = paths(dir);
  const env = { ...baseEnv, MINIMAX_DATA_DIR: ` ${dir} `, MAVIS_DATA_DIR: join(home, 'mavis-unused'), MINIMAX_PROFILE: 'test.profile' };
  const apply = async (args, activeEnv = env) => {
    const result = await runThemmeyCli(['apply', ...args, '--skip-font-prompt'], { root: REPO_ROOT, env: activeEnv });
    assert.equal(result.ok, true);
    return result;
  };
  const read = (path) => readFileSync(path, 'utf8');
  const original = '\uFEFF{\r\n  "tuiMode": "fullscreen",\r\n  "theme": "MiniMax/light"\r\n}\r\n';
  mkdirSync(join(dir, 'tui'), { recursive: true });
  writeFileSync(settings, original);
  const boxes = new Set();
  for (const slug of ['everforest-light', 'github-light', 'cute-pink-light', 'dracula']) {
    await apply([slug]);
    const a = JSON.parse(read(dark));
    const b = JSON.parse(read(light));
    assert.equal(a.appearance, 'dark');
    assert.equal(b.appearance, 'light');
    assert.deepEqual(b, { ...a, appearance: 'light' });
    assert.ok(!['#F5F5F5', '#FFFFFF'].includes(a.colors.userMessageBg));
    boxes.add(a.colors.userMessageBg);
  }
  assert.equal(boxes.size, 4);
  assert.deepEqual(JSON.parse(read(settings).slice(1)), { tuiMode: 'fullscreen', theme: 'themmey' });
  const backups = collectBackups(join(home, '.claude', 'backups', 'settings', 'mcode'));
  assert.deepEqual(backups.map(read), [original]);
  assert.ok(!existsSync(profile));

  const customSetting = '{"theme":"my-custom","tuiMode":"fullscreen"}';
  const before = read(dark);
  writeFileSync(settings, customSetting);
  await apply(['nord']);
  assert.equal(read(settings), customSetting);
  assert.notEqual(read(dark), before);
  writeFileSync(settings, original);
  const beforePreview = [read(dark), read(light)];
  await apply(['windows-95', '--no-font', '--try-on']);
  const preview = [read(dark), read(light)];
  assert.notDeepEqual(preview, beforePreview);
  assert.equal(read(settings), original);
  for (const args of [['windows-95', '--no-font', '--restore'], ['--font', '--restore']]) {
    await apply(args);
    assert.deepEqual([read(dark), read(light), read(settings)], [...preview, original]);
  }

  for (const path of [legacyTheme, dark, light]) {
    const previous = existsSync(path) ? read(path) : undefined;
    writeFileSync(path, '{"name":"themmey","custom":true}');
    const snapshot = [read(dark), read(light), read(settings), read(path)];
    await apply(['github-light']);
    assert.deepEqual([read(dark), read(light), read(settings), read(path)], snapshot);
    if (previous === undefined) rmSync(path);
    else writeFileSync(path, previous);
  }
  writeFileSync(legacyTheme, read(dark));
  await apply(['github-light']);
  assert.equal(read(legacyTheme), read(dark), 'managed legacy file must not shadow the refreshed dark slot');
  rmSync(legacyTheme);
  rmSync(dark);
  rmSync(light);
  writeFileSync(settings, original);
  await apply(['windows-95', '--no-font', '--restore']);
  await apply(['--no-font', '--restore']);
  assert.ok(!existsSync(dark) && !existsSync(light));
  assert.equal(read(settings), original);
  await apply(['--font', '--try-on']);
  assert.ok(!existsSync(dark) && !existsSync(light), 'font-only --try-on must not create absent MCode theme files');
  assert.equal(read(settings), original, 'font-only --try-on leaves tui-settings.json byte-for-byte untouched');

  mkdirSync(profile);
  const oldSettings = join(profile, 'tui-settings.json');
  writeFileSync(oldSettings, customSetting);
  await apply(['nord'], { ...baseEnv, MINIMAX_DATA_DIR: ' ', MINIMAX_PROFILE: ' test.profile ' });
  assert.ok(existsSync(paths(profile).dark));
  assert.ok(!existsSync(paths(profile).settings));
  writeFileSync(oldSettings, original);
  await apply(['nord'], { ...baseEnv, MINIMAX_PROFILE: 'test.profile' });
  assert.equal(read(oldSettings), original);
  assert.deepEqual(JSON.parse(read(paths(profile).settings).slice(1)), { tuiMode: 'fullscreen', theme: 'themmey' });
  const mavis = join(home, 'mavis');
  mkdirSync(mavis);
  writeFileSync(join(mavis, 'config.yaml'), '');
  await apply(['dracula'], { ...baseEnv, MAVIS_DATA_DIR: mavis, MINIMAX_PROFILE: 'test.profile' });
  assert.equal(JSON.parse(read(paths(mavis).settings)).theme, 'themmey');
  await apply(['nord'], { ...baseEnv, MINIMAX_PROFILE: 'CON.json' });
  assert.ok(!existsSync(join(home, '.minimax')));
  assert.ok(!existsSync(join(home, '.minimax-CON.json')));

  // CLI picker backup deduplication skips redundant primary backups in a session, but NEVER drops `.retry.` backups.
  const { writePickerBackupOnce } = await import('./themmey-cli.mjs');
  const sessionHome = mkdtempSync(join(tmpdir(), 'themmey-retry-bak-'));
  t.after(() => rmSync(sessionHome, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const bakDir = join(sessionHome, '.claude', 'backups', 'settings', 'mcode');
  mkdirSync(bakDir, { recursive: true });
  const primary1 = join(bakDir, 'tui-settings.json.2026-12-20T00-00-00-000Z');
  const primary2 = join(bakDir, 'tui-settings.json.2026-12-20T00-00-01-000Z');
  const retry1 = join(bakDir, 'tui-settings.retry.json.2026-12-20T00-00-02-000Z');
  const srcPath = join(sessionHome, '.minimax', 'tui', 'tui-settings.json');
  const w = (p, body) => () => { writeFileSync(p, body); return { isSet: true, version: 1 }; };
  const rA = writePickerBackupOnce(sessionHome, 'sess-1', primary1, srcPath, w(primary1, '{"theme":"minimax/light"}'));
  const rB = writePickerBackupOnce(sessionHome, 'sess-1', primary2, srcPath, w(primary2, '{"theme":"minimax/light"}'));
  const rRetry = writePickerBackupOnce(sessionHome, 'sess-1', retry1, srcPath, w(retry1, '{"theme":"minimax/dark"}'));
  assert.equal(rA.isSet, true);
  assert.equal(rB.deduped, true);
  assert.equal(existsSync(primary2), false);
  assert.equal(rRetry.isSet, true);
  assert.equal(rRetry.deduped, undefined);
  assert.equal(readFileSync(retry1, 'utf8'), '{"theme":"minimax/dark"}');
});

test('Antigravity CLI theme sync uses atomic writes, respects --try-on/--restore, upgrades legacy v1, and guards <1.6.0', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'themmey-agy-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const home = join(dir, 'home');
  const agyDir = join(home, '.gemini', 'antigravity-cli');
  const agySettings = join(agyDir, 'settings.json');
  const agyThemesDir = join(agyDir, 'themes');
  const agyThemeFile = join(agyThemesDir, 'themmey.json');
  mkdirSync(agyDir, { recursive: true });
  const original = '\uFEFF{\r\n  "colorScheme": "terminal",\r\n  "statusLine": {\r\n    "type": "command",\r\n    "command": "statusline-doki.exe",\r\n    "enabled": true\r\n  }\r\n}\r\n';
  writeFileSync(agySettings, original, 'utf8');
  const env = {
    USERPROFILE: home,
    HOME: home,
    LOCALAPPDATA: join(dir, 'local'),
    APPDATA: join(dir, 'roaming'),
    SYSTEMROOT: join(dir, 'win'),
    PATH: '',
  };

  // 1. Metadata alone without a discoverable executable fails closed (does not set colorScheme); an old executable (<1.6.0) also leaves settings.json untouched.
  mkdirSync(join(home, '.gemini', 'bin'), { recursive: true });
  writeFileSync(join(home, '.gemini', 'bin', 'agy.version.json'), JSON.stringify({ version: '1.6.1' }), 'utf8');
  const rMetaOnly = await runThemmeyCli(['apply', 'everforest-light', '--skip-font-prompt'], { env, root: REPO_ROOT });
  assert.equal(rMetaOnly.ok, true);
  assert.ok(existsSync(agyThemeFile));
  assert.equal(readFileSync(agySettings, 'utf8'), original);
  assert.deepEqual(readdirSync(agyThemesDir), ['themmey.json']);

  const fakeAgyExe = join(home, '.gemini', 'bin', process.platform === 'win32' ? 'agy.exe' : 'agy');
  writeFileSync(fakeAgyExe, 'fake-exe', 'utf8');
  let mockAgyVersion = '1.5.30\n';
  const processRun = async (argv) => {
    if (resolve(argv[0] || '').toLowerCase() === resolve(fakeAgyExe).toLowerCase() && argv[1] === '--version') {
      return { exitCode: 0, stdout: mockAgyVersion, stderr: '', isStdoutTruncated: false, isStderrTruncated: false };
    }
    return undefined;
  };
  const rOld = await runThemmeyCli(['apply', 'nord', '--skip-font-prompt'], { env, root: REPO_ROOT, processRun });
  assert.equal(rOld.ok, true);
  assert.equal(readFileSync(agySettings, 'utf8'), original);

  // 2. Verified agy 1.6.1 executable: legacy v1 themmey.json upgrades cleanly, full apply sets colorScheme: "themmey", keeps BOM/CRLF and custom statusLine, and leaves no stray .tmp files.
  mockAgyVersion = '1.6.1\n';
  // Seed an authentic v1-generated themmey.json to prove in-place upgrade without false custom-file skip.
  const v1Everforest = JSON.stringify({
    name: 'themmey',
    base: 'light',
    light: true,
    paintScreen: false,
    colors: {
      bg: '#fdf6e3', fg: '#5c6a72', accent: '#c72a96', border: '#829181', userFg: '#277c5c',
      agentFg: '#5c6901', addFg: '#5c6901', addBg: '#f0ecc8', addWordBg: '#e2e2ad',
      removeFg: '#be0b08', removeBg: '#fce3d2', removeWordBg: '#fccfc0', lineNumFg: '#778776',
      toolFg: '#277c5c', taskFg: '#697801', errorFg: '#be0b08', warningFg: '#936900',
      linkFg: '#2e769e', mutedFg: '#677465', dimFg: '#778776', hoverBg: '#f0ebda',
      searchBg: '#eaedc8', searchActiveBg: '#faeecd',
    },
    code: {
      keyword: '#c72a96', string: '#697801', comment: '#677465', number: '#697801',
      type: '#b75208', func: '#2e769e', atom: '#c72a96', variable: '#5c6a72',
      builtin: '#277c5c', operator: '#277c5c', meta: '#697801', property: '#277c5c', tag: '#e00d09',
    },
  }, null, 2) + '\n';
  writeFileSync(agyThemeFile, v1Everforest, 'utf8');
  const rFull = await runThemmeyCli(['apply', 'dracula', '--skip-font-prompt'], { env, root: REPO_ROOT, processRun });
  assert.equal(rFull.ok, true);
  const updatedSettings = readFileSync(agySettings, 'utf8');
  assert.ok(updatedSettings.startsWith('\uFEFF'));
  assert.ok(updatedSettings.includes('\r\n'));
  assert.equal(JSON.parse(updatedSettings.slice(1)).colorScheme, 'themmey');
  assert.equal(JSON.parse(updatedSettings.slice(1)).statusLine.command, 'statusline-doki.exe');
  assert.equal(JSON.parse(readFileSync(agyThemeFile, 'utf8')).colors.bg, '#282A36');
  assert.deepEqual(readdirSync(agyThemesDir), ['themmey.json']);

  // 3. --try-on updates themes/themmey.json without mutating settings.json; --restore puts the theme file back, also without settings.json.
  writeFileSync(agySettings, original, 'utf8');
  const rTry = await runThemmeyCli(['apply', 'nord', '--try-on', '--skip-font-prompt'], { env, root: REPO_ROOT, processRun });
  assert.equal(rTry.ok, true);
  const afterTry = readFileSync(agyThemeFile, 'utf8');
  assert.equal(JSON.parse(afterTry).colors.bg.toLowerCase(), '#2e3440');
  assert.equal(readFileSync(agySettings, 'utf8'), original);
  const rRestore = await runThemmeyCli(['apply', 'dracula', '--restore', '--skip-font-prompt'], { env, root: REPO_ROOT, processRun });
  assert.equal(rRestore.ok, true);
  assert.equal(JSON.parse(readFileSync(agyThemeFile, 'utf8')).colors.bg, '#282A36');
  assert.equal(readFileSync(agySettings, 'utf8'), original);

  // 4. Unverifiable agy version (no binary and no version metadata) fails closed on colorScheme while still updating themes/themmey.json.
  rmSync(fakeAgyExe);
  rmSync(join(home, '.gemini', 'bin', 'agy.version.json'));
  writeFileSync(agySettings, original, 'utf8');
  const rUnverified = await runThemmeyCli(['apply', 'everforest-light', '--skip-font-prompt'], { env, root: REPO_ROOT });
  assert.equal(rUnverified.ok, true);
  assert.equal(JSON.parse(readFileSync(agyThemeFile, 'utf8')).colors.bg, '#fdf6e3');
  assert.equal(readFileSync(agySettings, 'utf8'), original);

  // 5. writeWatchedAtomic stages to a non-.json sibling, uses no-clobber linkSync on creation, aborts before rename on beforeReplace conflict, and throws on rename failure instead of direct overwrite.
  const { writeWatchedAtomic } = await import('./themmey-cli.mjs');
  const calls = [];
  const fakeOps = (failRename = false, failExist = false) => ({
    mkdirSync: () => {},
    writeFileSync: (p, data) => { calls.push(['write', p, data]); },
    linkSync: (src, dst) => {
      calls.push(['link', src, dst]);
      if (failExist) throw Object.assign(new Error('EEXIST'), { code: 'EEXIST' });
    },
    renameSync: (src, dst) => {
      calls.push(['rename', src, dst]);
      if (failRename) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
    },
    unlinkSync: (p) => { calls.push(['unlink', p]); },
  });
  const target = join(agyThemesDir, 'themmey.json');
  writeWatchedAtomic(target, '{"ok":1}\n', { createOnly: true, fsOps: fakeOps(false, false) });
  assert.equal(calls[0][0], 'write');
  assert.ok(!calls[0][1].endsWith('.json'), 'staged temp file must not end in .json');
  assert.equal(calls[1][0], 'link');
  assert.equal(calls[1][2], target);
  assert.equal(calls[2][0], 'unlink');

  calls.length = 0;
  assert.throws(() => writeWatchedAtomic(target, '{"ok":2}\n', { createOnly: true, fsOps: fakeOps(false, true) }), { code: 'EEXIST' });
  assert.equal(calls.some(([op, p]) => op === 'write' && p === target), false);
  assert.equal(calls.at(-1)[0], 'unlink');

  calls.length = 0;
  assert.throws(() => writeWatchedAtomic(target, '{"ok":3}\n', { createOnly: false, fsOps: fakeOps(true, false) }), { code: 'EBUSY' });
  assert.equal(calls.some(([op, p]) => op === 'write' && p === target), false, 'must never fall back to non-atomic direct write');
  assert.equal(calls.at(-1)[0], 'unlink');

  calls.length = 0;
  assert.throws(
    () => writeWatchedAtomic(target, '{"ok":4}\n', { createOnly: false, beforeReplace: () => false, fsOps: fakeOps(false, false) }),
    { code: 'THEMMEY_CAS_CONFLICT' },
  );
  assert.equal(calls.some(([op]) => op === 'rename'), false, 'must abort before rename on staging-window CAS conflict');
  assert.equal(calls.at(-1)[0], 'unlink');

  // Transient EBUSY on first rename followed by an external edit before retry must abort before the second rename attempt.
  calls.length = 0;
  let versionMatches = true;
  let renameAttempt = 0;
  const retryOps = {
    mkdirSync: () => {},
    writeFileSync: (p, data) => { calls.push(['write', p, data]); },
    linkSync: () => {},
    renameSync: (src, dst) => {
      calls.push(['rename', src, dst]);
      renameAttempt++;
      if (renameAttempt === 1) {
        versionMatches = false;
        throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
      }
    },
    unlinkSync: (p) => { calls.push(['unlink', p]); },
  };
  assert.throws(
    () => writeWatchedAtomic(target, '{"ok":5}\n', { createOnly: false, beforeReplace: () => versionMatches, fsOps: retryOps }),
    { code: 'THEMMEY_CAS_CONFLICT' },
  );
  assert.equal(renameAttempt, 1, 'must recheck beforeReplace before retrying rename after EBUSY');
  assert.equal(calls.at(-1)[0], 'unlink');
});
