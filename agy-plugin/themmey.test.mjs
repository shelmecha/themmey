import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractThemmeyCommand, handlePreInvocation, unwrapAgyUserPrompt } from './agy-hook.mjs';
import { installAgyAndHerdr, statusAgyAndHerdr, uninstallAgyAndHerdr } from './install.mjs';
import { createCliStore, parseCliArgs, recordPickerBackup, runThemmeyCli, withFileLock, writePickerBackupOnce } from './themmey-cli.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, '..');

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
  assert.equal(extractThemmeyCommand('<!-- agy-themmey-skill -->\nRun `node x`\n/themmey nord'), null);
  assert.equal(extractThemmeyCommand('<!-- agy-themmey-skill -->\nRun `node x`\n/themmey nord', { trustedSkill: true }), 'nord');
  assert.equal(extractThemmeyCommand('Please explain <!-- agy-themmey-skill --> in prose'), null);
  assert.equal(extractThemmeyCommand('normal prompt mentioning /themmey in middle'), null);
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

    const backupsAfter1 = collectBackups(join(home, '.claude', 'backups')).length;
    assert.ok(backupsAfter1 >= 1);

    const t2 = await runThemmeyCli(['apply', 'dracula', '--no-font', '--try-on', '--picker-session', 'sess1'], { env, root: REPO_ROOT });
    assert.equal(t2.ok, true);
    assert.equal(t2.slug, 'dracula');

    // Non-Windows restore reverted Herdr's original font & render.json cleartype mode.
    assert.equal(JSON.parse(readFileSync(herdrSettings, 'utf8')).font, 'JetBrains Mono');
    assert.equal(JSON.parse(readFileSync(herdrRender, 'utf8')).antialiasingMode, 'cleartype');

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

    const cfg = JSON.parse(readFileSync(join(agyCfg, 'config.json'), 'utf8'));
    assert.equal(cfg.plugins.themmey.enabled, true);
    assert.equal(cfg.plugins.other.enabled, true);
    assert.equal(cfg.custom, 1);

    // Run standalone staged CLI state command without repo root.
    const cliOut = execFileSync(process.execPath, [join(res.pluginDir, 'themmey-cli.mjs'), 'state', '--json'], {
      encoding: 'utf8',
      env: { ...process.env, USERPROFILE: dir, HOME: dir, THEMMEY_ROOT: '' },
    });
    assert.equal(JSON.parse(cliOut).total, 175);

    const st1 = statusAgyAndHerdr({ agyConfigDir: agyCfg, herdrHome });
    assert.equal(st1.agyInstalled, true);
    assert.equal(st1.herdrInstalled, true);

    uninstallAgyAndHerdr({ agyConfigDir: agyCfg, herdrHome, skipHerdr: false });
    const st2 = statusAgyAndHerdr({ agyConfigDir: agyCfg, herdrHome });
    assert.equal(st2.agyInstalled, false);
    assert.equal(st2.herdrInstalled, false);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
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
    assert.deepEqual(failClosed, {});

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
    // Opening Herdr returns plain terminate without metadata; changing metadata/initialNumSteps/MODEL steps mid-turn stays suppressed.
    const herdrOpenRes = await handlePreInvocation(
      { conversationId: 'conv-open', lastUserInput: '<USER_REQUEST>/themmey:themmey</USER_REQUEST>\n<ADDITIONAL_METADATA>t=1</ADDITIONAL_METADATA>', transcriptPath: lagTranscript, initialNumSteps: 7 },
      { env: { USERPROFILE: home, HOME: home }, home, stepStateFile: lagState, openHerdrPicker: () => true },
    );
    assert.deepEqual(herdrOpenRes, { terminationBehavior: 'terminate' });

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
