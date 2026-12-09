import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installShim, parseArgs, parseOrcaRunningStatus, resolveHerdrDir, resolveOrcaDir, statusShim, uninstallShim } from './install.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

test('installShim installs atomically, falls back to .old when locked, reports status, and uninstalls cleanly', () => {
  const dir = mkdtempSync(join(tmpdir(), 'herdr-render-test-'));
  try {
    const herdrDir = join(dir, 'herdr-app');
    const dllV1 = join(dir, 'v1.dll');
    const dllV2 = join(dir, 'v2.dll');
    const dllV3 = join(dir, 'v3.dll');
    writeFileSync(dllV1, 'DLL-V1');
    writeFileSync(dllV2, 'DLL-V2');
    writeFileSync(dllV3, 'DLL-V3');

    // Initial install
    const r1 = installShim({ herdrDir, dll: dllV1, noRestart: true });
    assert.equal(r1.replacedLocked, false);
    assert.equal(r1.restarted, false);
    assert.equal(readFileSync(join(herdrDir, 'dwrite.dll'), 'utf8'), 'DLL-V1');

    // Direct unlocked replace works in a single rename without moving aside.
    const rAtomic = installShim({
      herdrDir,
      dll: dllV2,
      noRestart: true,
      move: () => {
        throw new Error('moveAside should not run when direct rename succeeds');
      },
    });
    assert.equal(rAtomic.replacedLocked, false);
    assert.equal(readFileSync(join(herdrDir, 'dwrite.dll'), 'utf8'), 'DLL-V2');

    // Locked replace (direct overwrite throws EBUSY once) exercises .old move-aside + cleanup + restart hook.
    let restarted = 0;
    let firstDirectAttempt = true;
    const r2 = installShim({
      herdrDir,
      dll: dllV3,
      noRestart: false,
      checkRunning: () => true,
      doRestart: () => {
        restarted++;
        return true;
      },
      rename: (src, dst) => {
        if (firstDirectAttempt) {
          firstDirectAttempt = false;
          throw new Error('EBUSY: locked dwrite.dll');
        }
        return renameSync(src, dst);
      },
    });
    assert.equal(r2.replacedLocked, true);
    assert.equal(r2.restarted, true);
    assert.equal(restarted, 1);
    assert.equal(readFileSync(join(herdrDir, 'dwrite.dll'), 'utf8'), 'DLL-V3');
    assert.equal(existsSync(join(herdrDir, 'dwrite.dll.old')), false);

    // Status
    const st = statusShim({ herdrDir, checkRunning: () => false });
    assert.equal(st.installed, true);
    assert.deepEqual(st.staleOld, []);

    // Uninstall
    const u = uninstallShim({ herdrDir, noRestart: true });
    assert.equal(u.removed, true);
    assert.equal(existsSync(join(herdrDir, 'dwrite.dll')), false);
    assert.equal(statusShim({ herdrDir, checkRunning: () => false }).installed, false);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('installShim preserves previous dwrite.dll when source validation or copy fails', () => {
  const dir = mkdtempSync(join(tmpdir(), 'herdr-render-fail-'));
  try {
    const herdrDir = join(dir, 'herdr-app');
    const dllV1 = join(dir, 'v1.dll');
    const dllV2 = join(dir, 'v2.dll');
    writeFileSync(dllV1, 'DLL-V1');
    writeFileSync(dllV2, 'DLL-V2');

    installShim({ herdrDir, dll: dllV1, noRestart: true });

    // Missing source DLL does not remove existing dwrite.dll or stale .old files.
    assert.throws(
      () => installShim({ herdrDir, dll: join(dir, 'missing.dll'), noRestart: true }),
      /DLL not found/,
    );
    assert.equal(readFileSync(join(herdrDir, 'dwrite.dll'), 'utf8'), 'DLL-V1');

    // Failed copy restores moved-aside dwrite.dll back into place.
    assert.throws(
      () =>
        installShim({
          herdrDir,
          dll: dllV2,
          noRestart: true,
          copyFile: () => {
            throw new Error('disk full');
          },
        }),
      /disk full/,
    );
    assert.equal(readFileSync(join(herdrDir, 'dwrite.dll'), 'utf8'), 'DLL-V1');
    assert.equal(existsSync(join(herdrDir, 'dwrite.dll.old')), false);

    // Partial write to staging path during failed copy preserves active dwrite.dll and cleans staging artifacts.
    assert.throws(
      () =>
        installShim({
          herdrDir,
          dll: dllV2,
          noRestart: true,
          copyFile: (_src, dst) => {
            writeFileSync(dst, 'PARTIAL');
            throw new Error('mid-copy IO error');
          },
        }),
      /mid-copy IO error/,
    );
    assert.equal(readFileSync(join(herdrDir, 'dwrite.dll'), 'utf8'), 'DLL-V1');
    const leftover = statusShim({ herdrDir, checkRunning: () => false }).staleOld;
    assert.deepEqual(leftover, []);
    assert.equal(existsSync(join(herdrDir, 'dwrite.dll.old')), false);

    // Move-aside failure when direct rename is blocked preserves active DLL and cleans staging file.
    assert.throws(
      () =>
        installShim({
          herdrDir,
          dll: dllV2,
          noRestart: true,
          rename: () => {
            throw new Error('EBUSY: locked');
          },
          move: () => {
            throw new Error('move-aside blocked');
          },
        }),
      /move-aside blocked/,
    );
    assert.equal(readFileSync(join(herdrDir, 'dwrite.dll'), 'utf8'), 'DLL-V1');
    assert.deepEqual(statusShim({ herdrDir, checkRunning: () => false }).staleOld, []);

    // Recovery: if a prior interrupted locked swap left dwrite.dll missing with both older .old (V1) and newer .old.<ts>-<seq>-<pid> (V2),
    // restore newest V2 to dwrite.dll and defer cleanup until replacement actually succeeds.
    const olderSuffix = `dwrite.dll.old.${Date.now() - 10_000}-1-42`;
    unlinkSync(join(herdrDir, 'dwrite.dll'));
    writeFileSync(join(herdrDir, olderSuffix), 'DLL-V0-OLD');
    writeFileSync(join(herdrDir, 'dwrite.dll.old'), 'DLL-V1-LEGACY');
    assert.throws(
      () => installShim({ herdrDir, dll: dllV2, noRestart: true, copyFile: () => { throw new Error('abort after recover'); } }),
      /abort after recover/,
    );
    // Newer legacy plain .old (higher mtimeMs) beats older timestamped backup when dwrite.dll is missing.
    assert.equal(readFileSync(join(herdrDir, 'dwrite.dll'), 'utf8'), 'DLL-V1-LEGACY');
    assert.equal(existsSync(join(herdrDir, olderSuffix)), true);
    assert.equal(existsSync(join(herdrDir, 'dwrite.dll.old')), false);
    // Higher monotonic suffixed backup beats older legacy .old as well.
    unlinkSync(join(herdrDir, 'dwrite.dll'));
    writeFileSync(join(herdrDir, 'dwrite.dll.old'), 'DLL-V1');
    const newerSuffix = `dwrite.dll.old.${Date.now() + 60_000}-1-42`;
    writeFileSync(join(herdrDir, newerSuffix), 'DLL-V2-BACKUP');
    assert.throws(
      () => installShim({ herdrDir, dll: dllV2, noRestart: true, copyFile: () => { throw new Error('abort after recover 2'); } }),
      /abort after recover 2/,
    );
    assert.equal(readFileSync(join(herdrDir, 'dwrite.dll'), 'utf8'), 'DLL-V2-BACKUP');
    assert.equal(existsSync(join(herdrDir, newerSuffix)), false);
    // Successive locked move-aside swaps produce monotonic suffixed backups and clean up remaining old backups on success.
    let forceLocked = true;
    installShim({
      herdrDir,
      dll: dllV2,
      noRestart: true,
      rename: (src, dst) => {
        if (forceLocked) {
          forceLocked = false;
          throw new Error('EBUSY: locked');
        }
        return renameSync(src, dst);
      },
    });
    assert.equal(readFileSync(join(herdrDir, 'dwrite.dll'), 'utf8'), 'DLL-V2');
    assert.equal(existsSync(join(herdrDir, 'dwrite.dll.old')), false);
    assert.equal(existsSync(join(herdrDir, olderSuffix)), false);

    // Future fractional legacy mtimeMs still generates an integer suffix and recovers the newer moved-aside DLL.
    const legacyFutureOld = join(herdrDir, 'dwrite.dll.old');
    writeFileSync(legacyFutureOld, 'DLL-LEGACY-FUTURE');
    const futureSec = (Date.now() + 50_000) / 1000 + 0.0005;
    utimesSync(legacyFutureOld, futureSec, futureSec);
    let failLockedRename = true;
    let movedName = '';
    assert.throws(
      () =>
        installShim({
          herdrDir,
          dll: dllV2,
          noRestart: true,
          rename: (src, dst) => {
            if (failLockedRename) {
              failLockedRename = false;
              throw new Error('EBUSY: locked');
            }
            if (dst === join(herdrDir, 'dwrite.dll') && src.includes('dwrite.dll.new.')) {
              movedName = readdirSync(herdrDir).find((n) => n.startsWith('dwrite.dll.old.')) ?? '';
              throw new Error('abort swap before final rename');
            }
            return renameSync(src, dst);
          },
        }),
      /abort swap before final rename/,
    );
    assert.match(movedName, /^dwrite\.dll\.old\.\d+-\d+-\d+$/);
    // Simulate a missing dwrite.dll alongside a still-locked legacyFutureOld at futureSec, and ensure recovery picks movedName over legacyFutureOld.
    renameSync(join(herdrDir, 'dwrite.dll'), join(herdrDir, movedName));
    writeFileSync(legacyFutureOld, 'DLL-LEGACY-FUTURE');
    utimesSync(legacyFutureOld, futureSec, futureSec);
    assert.throws(
      () => installShim({ herdrDir, dll: dllV2, noRestart: true, copyFile: () => { throw new Error('abort after recover 3'); } }),
      /abort after recover 3/,
    );
    assert.equal(readFileSync(join(herdrDir, 'dwrite.dll'), 'utf8'), 'DLL-V2');
    assert.equal(existsSync(legacyFutureOld), true);
    unlinkSync(legacyFutureOld);
    installShim({ herdrDir, dll: dllV2, noRestart: true });

    // Positive reporting of leftover staging file in statusShim, and uninstall does not delete another PID's stage file.
    const otherStage = join(herdrDir, 'dwrite.dll.new.999999-1');
    writeFileSync(otherStage, 'INFLIGHT');
    assert.deepEqual(statusShim({ herdrDir, checkRunning: () => false }).staleOld, [
      'dwrite.dll.new.999999-1',
    ]);
    uninstallShim({ herdrDir, noRestart: true });
    assert.equal(existsSync(otherStage), true);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('install CLI works end-to-end with --herdr-dir, --dll, and --no-restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'herdr-render-cli-'));
  try {
    const herdrDir = join(dir, 'app');
    const dll = join(dir, 'dummy.dll');
    writeFileSync(dll, 'CLI-DLL');

    execFileSync(
      process.execPath,
      [join(HERE, 'install.mjs'), '--herdr-dir', herdrDir, '--dll', dll, '--no-restart'],
      { stdio: 'pipe' },
    );
    assert.equal(readFileSync(join(herdrDir, 'dwrite.dll'), 'utf8'), 'CLI-DLL');

    const statusOut = execFileSync(
      process.execPath,
      [join(HERE, 'install.mjs'), '--status', '--herdr-dir', herdrDir],
      { encoding: 'utf8' },
    );
    assert.equal(JSON.parse(statusOut).installed, true);

    execFileSync(
      process.execPath,
      [join(HERE, 'install.mjs'), '--uninstall', '--herdr-dir', herdrDir, '--no-restart'],
      { stdio: 'pipe' },
    );
    assert.equal(existsSync(join(herdrDir, 'dwrite.dll')), false);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('parseArgs validates flags and rejects unknown arguments', () => {
  assert.deepEqual(parseArgs(['--uninstall', '--no-restart']), {
    action: 'uninstall',
    noRestart: true,
    herdrDir: undefined,
    orcaDir: undefined,
    dll: undefined,
    target: 'herdr',
  });
  assert.equal(parseArgs(['--target=all']).target, 'all');
  assert.equal(parseArgs(['--orca']).target, 'orca');
  assert.equal(parseArgs(['--all']).target, 'all');
  assert.throws(() => parseArgs(['--target', 'vscode']), /--target must be/);
  assert.throws(() => parseArgs(['--bogus']), /Unknown option/);
});

test('resolveHerdrDir requires herdr-app.exe for auto-discovered locations', () => {
  const localAppData = 'C:/Users/example/AppData/Local';
  const standardDir = join(localAppData, 'Programs', 'herdr-app');
  const pathDir = 'C:/tools/herdr';
  assert.throws(() => resolveHerdrDir(undefined, { LOCALAPPDATA: localAppData, PATH: pathDir }, () => false), /Could not locate herdr-app\.exe/);
  assert.equal(
    resolveHerdrDir(undefined, { LOCALAPPDATA: localAppData, PATH: pathDir }, (p) => p === join(pathDir, 'herdr-app.exe')),
    join(pathDir),
  );
  assert.equal(
    resolveHerdrDir(undefined, { LOCALAPPDATA: localAppData, PATH: pathDir }, (p) => p === join(standardDir, 'herdr-app.exe')),
    standardDir,
  );
  assert.equal(resolveHerdrDir('C:/custom/herdr-dir', {}, () => false), resolve('C:/custom/herdr-dir'));
});

test('resolveOrcaDir resolves resources/bin CLI PATH entry to Orca app root and installs without restarting Orca', () => {
  const dir = mkdtempSync(join(tmpdir(), 'herdr-render-orca-'));
  try {
    const orcaDir = join(dir, 'Apps', 'Orca');
    const cliBinDir = join(orcaDir, 'resources', 'bin');
    const herdrDir = join(dir, 'herdr-app');
    const dll = join(dir, 'dwrite.dll');
    writeFileSync(dll, 'ORCA-DLL');

    const notionDir = join(dir, 'Apps', 'Notion');
    const standaloneShimDir = join(dir, 'shims');
    const resolvedFromPath = resolveOrcaDir(
      undefined,
      { PATH: `${notionDir};${standaloneShimDir};${cliBinDir};C:/Windows/System32`, LOCALAPPDATA: join(dir, 'local') },
      (p) =>
        p === join(notionDir, 'resources', 'app.asar') ||
        p === join(notionDir, 'Notion.exe') ||
        p === join(standaloneShimDir, 'orca.exe') ||
        p === join(orcaDir, 'Orca.exe') ||
        p === join(cliBinDir, 'orca.exe') ||
        p === join(orcaDir, 'resources', 'app.asar'),
    );
    assert.equal(resolvedFromPath, orcaDir);
    const fakeProbe = (p) =>
      p === join(notionDir, 'resources', 'app.asar') ||
      p === join(notionDir, 'Notion.exe') ||
      p === join(standaloneShimDir, 'orca.exe');
    assert.throws(() => resolveOrcaDir(notionDir, {}, fakeProbe), /Invalid Orca directory/);
    assert.throws(() => resolveOrcaDir(undefined, { ORCA_APP_DIR: notionDir }, fakeProbe), /Invalid ORCA_APP_DIR/);

    // Orca install must NEVER attempt restart even when checkRunning returns true and noRestart is false.
    let restartCalled = 0;
    const orcaInstall = installShim({
      target: 'orca',
      targetDir: orcaDir,
      dll,
      noRestart: false,
      checkRunning: () => true,
      doRestart: () => {
        restartCalled++;
        return true;
      },
    });
    assert.equal(restartCalled, 0);
    assert.equal(orcaInstall.restarted, false);
    assert.equal(orcaInstall.restartRequired, true);
    assert.equal(readFileSync(join(orcaDir, 'dwrite.dll'), 'utf8'), 'ORCA-DLL');

    // CLI --target all validates real Orca root structure and installs both Herdr and Orca in one invocation.
    mkdirSync(join(orcaDir, 'resources', 'bin'), { recursive: true });
    writeFileSync(join(orcaDir, 'resources', 'app.asar'), '');
    writeFileSync(join(orcaDir, 'resources', 'bin', 'orca.exe'), '');
    execFileSync(
      process.execPath,
      [
        join(HERE, 'install.mjs'),
        '--target',
        'all',
        '--herdr-dir',
        herdrDir,
        '--orca-dir',
        orcaDir,
        '--dll',
        dll,
        '--no-restart',
      ],
      { stdio: 'pipe' },
    );
    assert.equal(readFileSync(join(herdrDir, 'dwrite.dll'), 'utf8'), 'ORCA-DLL');
    assert.equal(readFileSync(join(orcaDir, 'dwrite.dll'), 'utf8'), 'ORCA-DLL');

    const statusAll = JSON.parse(
      execFileSync(
        process.execPath,
        [join(HERE, 'install.mjs'), '--status', '--all', '--herdr-dir', herdrDir, '--orca-dir', orcaDir],
        { encoding: 'utf8' },
      ),
    );
    assert.equal(Array.isArray(statusAll), true);
    assert.deepEqual(
      statusAll.map((s) => [s.target, s.installed]),
      [
        ['herdr', true],
        ['orca', true],
      ],
    );

    assert.equal(parseOrcaRunningStatus('{"id":"local-status","ok":true,"result":{"app":{"running":true,"pid":123}}}'), true);
    assert.equal(parseOrcaRunningStatus('{"id":"local-status","ok":true,"result":{"app":{"running":false,"pid":null}}}'), false);
    assert.equal(parseOrcaRunningStatus('{"app":{"running":true}}'), true);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});
