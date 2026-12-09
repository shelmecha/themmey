import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import {
  ORCA_SYNC_PLUGIN_KEY,
  acquireAccessMaintenanceLock,
  isOwnerStale,
  parseOwnerRecord,
  readOrcaProfileSettings,
  resolveOrcaProfile,
  resolveOrcaUserDataDir,
  writeOrcaProfileSettings,
} from './sync-orca.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

function createMockOrcaUserData(rootDir, { profileId = 'local-default', revision = 100, docRevision = 99, settings = { theme: 'dark' } } = {}) {
  writeFileSync(
    join(rootDir, 'orca-profile-index.json'),
    JSON.stringify({ schemaVersion: 1, activeProfileId: profileId, profiles: [{ id: profileId }] }),
  );
  const profileDir = join(rootDir, 'profiles', profileId);
  mkdirSync(profileDir, { recursive: true });
  const dbPath = join(profileDir, 'profile-state.db');
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA user_version = 3;
      CREATE TABLE profile_state_meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
      CREATE TABLE profile_state_documents (
        domain TEXT PRIMARY KEY NOT NULL,
        payload TEXT NOT NULL,
        domain_version INTEGER NOT NULL,
        revision INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        content_hash TEXT NOT NULL
      );
    `);
    const payload = JSON.stringify(settings);
    const hash = createHash('sha256').update(payload, 'utf8').digest('hex');
    db.prepare('INSERT INTO profile_state_meta (key, value) VALUES (?, ?)').run('profile_id', profileId);
    db.prepare('INSERT INTO profile_state_meta (key, value) VALUES (?, ?)').run('revision', String(revision));
    db.prepare(
      'INSERT INTO profile_state_documents (domain, payload, domain_version, revision, updated_at, content_hash) VALUES (?, ?, ?, ?, ?, ?)',
    ).run('settings', payload, 1, docRevision, 1790000000000, hash);
  } finally {
    db.close();
  }
  return { profileDir, dbPath, accessDir: join(rootDir, '.profile-state-access') };
}

test('resolveOrcaUserDataDir and resolveOrcaProfile handle platforms and fallback index', () => {
  assert.equal(resolveOrcaUserDataDir(undefined, { APPDATA: 'C:/Users/s/AppData/Roaming' }, 'win32'), join(resolve('C:/Users/s/AppData/Roaming'), 'orca'));
  assert.equal(
    resolveOrcaUserDataDir(undefined, { APPDATA: 'C:/Default', ORCA_USER_DATA_PATH: 'C:/custom-orca-path' }, 'win32'),
    resolveOrcaUserDataDir('C:/custom-orca-path'),
  );
  assert.equal(resolveOrcaUserDataDir(undefined, { ORCA_USER_DATA: 'C:/custom-orca' }, 'linux'), resolveOrcaUserDataDir('C:/custom-orca'));

  const dir = mkdtempSync(join(tmpdir(), 'sync-orca-idx-'));
  try {
    writeFileSync(
      join(dir, 'orca-profile-index.json.bak'),
      JSON.stringify({ activeProfileId: 'work-profile', profiles: [{ id: 'work-profile' }] }),
    );
    assert.equal(resolveOrcaProfile(dir).profileId, 'work-profile');

    // Invalid primary missing activeProfileId must fall back to valid .bak, never select profiles[0].
    writeFileSync(join(dir, 'orca-profile-index.json'), JSON.stringify({ profiles: [{ id: 'stale' }] }));
    writeFileSync(
      join(dir, 'orca-profile-index.json.bak'),
      JSON.stringify({ activeProfileId: 'intended', profiles: [{ id: 'intended' }] }),
    );
    assert.equal(resolveOrcaProfile(dir).profileId, 'intended');

    // Corrupt primary + corrupt/missing .bak rejects resolution instead of guessing local-default.
    writeFileSync(join(dir, 'orca-profile-index.json.bak'), JSON.stringify({ profiles: [{ id: 'broken' }] }));
    assert.throws(() => resolveOrcaProfile(dir), { code: 'invalid-profile-index' });
    assert.deepEqual(readOrcaProfileSettings({ userDataDir: dir }), {
      ok: false,
      reason: 'invalid-profile-index',
      userDataDir: resolveOrcaUserDataDir(dir),
    });
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('readOrcaProfileSettings and writeOrcaProfileSettings update SQLite settings, hash, revision, and appearance snapshot', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sync-orca-rw-'));
  try {
    const { dbPath, accessDir } = createMockOrcaUserData(dir, {
      revision: 500,
      docRevision: 498,
      settings: { theme: 'dark', terminalFontFamily: 'JetBrains Mono NL', terminalFontSize: 14 },
    });

    const initial = readOrcaProfileSettings({ userDataDir: dir });
    assert.equal(initial.ok, true);
    assert.equal(initial.revision, 500);
    assert.equal(initial.docRevision, 498);
    assert.equal(JSON.parse(initial.settingsJson).terminalFontFamily, 'JetBrains Mono NL');

    const nextSettings = JSON.stringify({
      theme: 'dark',
      terminalFontFamily: 'BigBlueTermPlus Nerd Font Mono',
      terminalFontSize: 12,
      terminalCursorStyle: 'underline',
    });
    const nextAppearance = JSON.stringify({ schemaVersion: 1, dark: { app: '{}', terminal: '{}' } });

    const written = writeOrcaProfileSettings({
      userDataDir: dir,
      expectedProfileId: 'local-default',
      expectedRevision: 500,
      expectedDocRevision: 498,
      settingsJson: nextSettings,
      appearanceJson: nextAppearance,
      nowMs: () => 1796672000123,
    });
    assert.equal(written.ok, true);
    assert.equal(written.revision, 501);

    const after = readOrcaProfileSettings({ userDataDir: dir });
    assert.equal(after.revision, 501);
    assert.equal(after.docRevision, 501);
    assert.equal(after.settingsJson, nextSettings);
    assert.equal(
      readFileSync(join(dir, 'plugins-data', ORCA_SYNC_PLUGIN_KEY, 'appearance.json'), 'utf8'),
      nextAppearance,
    );

    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      const row = db.prepare('SELECT content_hash, updated_at FROM profile_state_documents WHERE domain = ?').get('settings');
      assert.equal(row.content_hash, createHash('sha256').update(nextSettings, 'utf8').digest('hex'));
      assert.equal(row.updated_at, 1796672000123);
    } finally {
      db.close();
    }

    // Maintenance lock must be released cleanly.
    assert.equal(existsSync(join(accessDir, 'maintenance')), false);

    // Revision conflict rejects write cleanly without changing DB.
    const conflict = writeOrcaProfileSettings({
      userDataDir: dir,
      expectedRevision: 500,
      settingsJson: JSON.stringify({ theme: 'light' }),
    });
    assert.equal(conflict.ok, false);
    assert.equal(conflict.reason, 'revision-conflict');
    assert.equal(conflict.currentRevision, 501);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('writeOrcaProfileSettings refuses writes when a live participant PID holds access lock and cleans stale crashed locks', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sync-orca-lock-'));
  try {
    const { accessDir } = createMockOrcaUserData(dir, { revision: 10, docRevision: 10 });
    const localPidNamespace = process.platform === 'linux' ? readlinkSync('/proc/self/ns/pid') : null;
    const partToken = '11111111-1111-4111-8111-111111111111';
    const participantDir = join(accessDir, 'participants', partToken);
    mkdirSync(participantDir, { recursive: true });
    writeFileSync(
      join(participantDir, `${partToken}.owner`),
      JSON.stringify({
        token: partToken,
        pid: 424242,
        host: hostname(),
        platform: process.platform,
        pidNamespace: localPidNamespace,
      }),
    );

    // Live PID (simulated alive) blocks write and reports busy.
    const busy = writeOrcaProfileSettings({
      userDataDir: dir,
      settingsJson: JSON.stringify({ theme: 'light' }),
      isAlive: (pid) => pid === 424242,
    });
    assert.equal(busy.ok, false);
    assert.equal(busy.reason, 'busy');
    assert.equal(readOrcaProfileSettings({ userDataDir: dir, isAlive: (pid) => pid === 424242 }).busy, true);

    // Crashed maintenance dir with valid UUID + pidNamespace, plus dead participant, are cleaned non-recursively.
    const maintToken = '22222222-2222-4222-8222-222222222222';
    const maintDir = join(accessDir, 'maintenance');
    mkdirSync(maintDir, { recursive: true });
    writeFileSync(
      join(maintDir, `${maintToken}.owner`),
      JSON.stringify({
        token: maintToken,
        pid: 999998,
        host: hostname(),
        platform: process.platform,
        pidNamespace: localPidNamespace,
      }),
    );

    const recovered = writeOrcaProfileSettings({
      userDataDir: dir,
      settingsJson: JSON.stringify({ theme: 'light', terminalFontFamily: 'Fixedsys Excelsior' }),
      isAlive: () => false,
    });
    assert.equal(recovered.ok, true);
    assert.equal(recovered.revision, 11);
    assert.equal(existsSync(participantDir), false);
    assert.equal(existsSync(maintDir), false);

    // Unverifiable / replacement non-UUID owner entry inside maintenance is never deleted by recursive cleanup.
    mkdirSync(maintDir, { recursive: true });
    const foreignFile = join(maintDir, 'replacement-note.txt');
    writeFileSync(foreignFile, 'hold');
    const locked = acquireAccessMaintenanceLock(accessDir, { isAlive: () => false });
    assert.equal(locked.ok, false);
    assert.equal(locked.reason, 'busy');
    assert.equal(existsSync(foreignFile), true);
    rmSync(maintDir, { recursive: true, force: true });

    // Malformed identity fields must fail owner verification.
    const badToken = '44444444-4444-4444-8444-444444444444';
    const badOwnerFile = join(dir, `${badToken}.owner`);
    writeFileSync(
      badOwnerFile,
      JSON.stringify({
        token: badToken,
        pid: 1,
        host: hostname(),
        platform: process.platform,
        pidNamespace: null,
        bootIdentity: [],
        machineIdentity: 42,
        processStartIdentity: 'win32-creation-ms:99999999999999999',
      }),
    );
    assert.equal(parseOwnerRecord(badOwnerFile).verifiable, false);

    // Same hostname + absent local PID must NOT retire an owner stamped with a mismatched/unverifiable machineIdentity.
    assert.equal(
      isOwnerStale(
        {
          token: badToken,
          pid: 999997,
          host: hostname(),
          platform: process.platform,
          pidNamespace: null,
          bootIdentity: null,
          machineIdentity: 'foreign-machine-guid',
          processStartIdentity: null,
        },
        {
          hasCustomIsAlive: true,
          isAlive: () => false,
          hostnameStr: hostname(),
          bootIdentity: null,
          machineIdentity: 'local-machine-guid',
        },
      ),
      false,
    );
    const foreignMaintToken = '55555555-5555-4555-8555-555555555555';
    mkdirSync(maintDir, { recursive: true });
    const foreignOwnerFile = join(maintDir, `${foreignMaintToken}.owner`);
    writeFileSync(
      foreignOwnerFile,
      JSON.stringify({
        token: foreignMaintToken,
        pid: 999997,
        host: hostname(),
        platform: process.platform,
        pidNamespace: null,
        machineIdentity: 'foreign-machine-guid',
      }),
    );
    const foreignLock = acquireAccessMaintenanceLock(accessDir, {
      isAlive: () => false,
      machineIdentity: 'local-machine-guid',
    });
    assert.equal(foreignLock.ok, false);
    assert.equal(foreignLock.reason, 'busy');
    assert.equal(existsSync(foreignOwnerFile), true);

    // Linux & macOS PID reuse: matching bootIdentity + live reused PID with mismatched processStartIdentity must be stale.
    const reuseBase = {
      token: badToken,
      pid: 77777,
      host: hostname(),
      bootIdentity: 'boot-uuid-1',
      machineIdentity: 'machine-1',
    };
    assert.equal(
      isOwnerStale(
        {
          ...reuseBase,
          platform: 'linux',
          pidNamespace: 'pid:[4026531836]',
          processStartIdentity: 'linux-start-ticks:100',
        },
        {
          hasCustomIsAlive: true,
          isAlive: () => true,
          hostnameStr: hostname(),
          platformStr: 'linux',
          pidNamespace: 'pid:[4026531836]',
          bootIdentity: 'boot-uuid-1',
          machineIdentity: 'machine-1',
          getProcessStartIdentity: () => 'linux-start-ticks:999',
        },
      ),
      true,
    );
    assert.equal(
      isOwnerStale(
        {
          ...reuseBase,
          platform: 'linux',
          pidNamespace: 'pid:[4026531836]',
          processStartIdentity: 'linux-start-ticks:100',
        },
        {
          hasCustomIsAlive: true,
          isAlive: () => true,
          hostnameStr: hostname(),
          platformStr: 'linux',
          pidNamespace: 'pid:[4026531836]',
          bootIdentity: 'boot-uuid-1',
          machineIdentity: 'machine-1',
          getProcessStartIdentity: () => 'linux-start-ticks:100',
        },
      ),
      false,
    );
    // Unavailable local Linux PID namespace (null) must refuse retirement even when PID lookup reports dead.
    assert.equal(
      isOwnerStale(
        {
          ...reuseBase,
          platform: 'linux',
          pidNamespace: 'pid:[4026531836]',
          processStartIdentity: 'linux-start-ticks:100',
        },
        {
          hasCustomIsAlive: true,
          isAlive: () => false,
          hostnameStr: hostname(),
          platformStr: 'linux',
          pidNamespace: null,
          bootIdentity: 'boot-uuid-1',
          machineIdentity: 'machine-1',
        },
      ),
      false,
    );
    assert.equal(
      isOwnerStale(
        {
          ...reuseBase,
          platform: 'darwin',
          pidNamespace: null,
          processStartIdentity: 'darwin-utc-start-ms:1790000000000',
        },
        {
          hasCustomIsAlive: true,
          isAlive: () => true,
          hostnameStr: hostname(),
          platformStr: 'darwin',
          bootIdentity: 'boot-uuid-1',
          machineIdentity: 'machine-1',
          getProcessStartIdentity: () => 'darwin-utc-start-ms:1790000005000',
        },
      ),
      true,
    );
    assert.equal(
      isOwnerStale(
        {
          ...reuseBase,
          platform: 'darwin',
          pidNamespace: null,
          processStartIdentity: 'darwin-utc-start-ms:1790000000000',
        },
        {
          hasCustomIsAlive: true,
          isAlive: () => true,
          hostnameStr: hostname(),
          platformStr: 'darwin',
          bootIdentity: 'boot-uuid-1',
          machineIdentity: 'machine-1',
          getProcessStartIdentity: () => 'darwin-utc-start-ms:1790000001000',
        },
      ),
      false,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('writeOrcaProfileSettings rolls back SQLite commit and restores prior appearance.json if appearance write or lock fails', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sync-orca-appfail-'));
  try {
    createMockOrcaUserData(dir, { revision: 20, docRevision: 20, settings: { theme: 'dark', terminalFontSize: 14 } });
    // Loss of maintenance lock after appearance.json write must roll back SQLite and restore prior appearance.json content.
    const appDir = join(dir, 'plugins-data', ORCA_SYNC_PLUGIN_KEY);
    mkdirSync(appDir, { recursive: true });
    const priorAppearance = '{"schemaVersion":1,"keep":"prior"}';
    const appearancePath = join(appDir, 'appearance.json');
    writeFileSync(appearancePath, priorAppearance);

    assert.throws(
      () =>
        writeOrcaProfileSettings({
          userDataDir: dir,
          expectedRevision: 20,
          settingsJson: JSON.stringify({ theme: 'dark', terminalFontSize: 12 }),
          appearanceJson: JSON.stringify({ schemaVersion: 1, dark: { app: '{}', terminal: '{}' } }),
          onBeforeCommit: ({ accessDir }) => {
            rmSync(join(accessDir, 'maintenance'), { recursive: true, force: true });
          },
        }),
      /maintenance-lock-lost/,
    );
    assert.equal(readFileSync(appearancePath, 'utf8'), priorAppearance);

    const afterLockLoss = readOrcaProfileSettings({ userDataDir: dir });
    assert.equal(afterLockLoss.revision, 20);
    assert.equal(afterLockLoss.docRevision, 20);
    assert.equal(JSON.parse(afterLockLoss.settingsJson).terminalFontSize, 14);

    // Replace appearance.json with a directory so both pre-write check and readOrcaProfileSettings fail closed.
    rmSync(appearancePath, { force: true });
    mkdirSync(appearancePath, { recursive: true });

    assert.throws(() =>
      writeOrcaProfileSettings({
        userDataDir: dir,
        expectedRevision: 20,
        settingsJson: JSON.stringify({ theme: 'dark', terminalFontSize: 12 }),
        appearanceJson: JSON.stringify({ schemaVersion: 1, dark: { app: '{}', terminal: '{}' } }),
      }),
    );

    const unreadableRead = readOrcaProfileSettings({ userDataDir: dir });
    assert.equal(unreadableRead.ok, false);
    assert.equal(unreadableRead.reason, 'unreadable-appearance');

    rmSync(appearancePath, { recursive: true, force: true });
    const after = readOrcaProfileSettings({ userDataDir: dir });
    assert.equal(after.ok, true);
    assert.equal(after.revision, 20);
    assert.equal(after.docRevision, 20);
    assert.equal(JSON.parse(after.settingsJson).terminalFontSize, 14);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('writeOrcaProfileSettings treats live Windows PID with mismatched win32-creation-ms as stale', { skip: process.platform !== 'win32' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'sync-orca-pidstart-'));
  try {
    const { accessDir } = createMockOrcaUserData(dir, { revision: 30, docRevision: 30, settings: { theme: 'dark', terminalFontSize: 14 } });
    const partToken = '33333333-3333-4333-8333-333333333333';
    const partDir = join(accessDir, 'participants', partToken);
    mkdirSync(partDir, { recursive: true });
    // Use current live node.exe PID with an impossible ancient creation timestamp -> must be treated as stale recycled PID.
    writeFileSync(
      join(partDir, `${partToken}.owner`),
      JSON.stringify({
        token: partToken,
        pid: process.pid,
        host: hostname(),
        platform: 'win32',
        pidNamespace: null,
        processStartIdentity: 'win32-creation-ms:1000000000000',
      }),
    );
    const snap = readOrcaProfileSettings({ userDataDir: dir });
    assert.equal(snap.ok, true);
    assert.equal(snap.busy, false);

    const wr = writeOrcaProfileSettings({
      userDataDir: dir,
      expectedRevision: 30,
      settingsJson: JSON.stringify({ theme: 'light', terminalFontSize: 12 }),
    });
    assert.equal(wr.ok, true);
    assert.equal(wr.revision, 31);
    assert.equal(existsSync(partDir), false);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('sync-orca CLI --read and --write work cleanly over stdio and --payload-file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sync-orca-cli-'));
  try {
    const { dbPath } = createMockOrcaUserData(dir, { revision: 7, docRevision: 7, settings: { theme: 'dark', terminalFontSize: 14 } });

    const readOut = JSON.parse(
      execFileSync(process.execPath, [join(HERE, 'sync-orca.mjs'), '--read', '--user-data', dir], {
        encoding: 'utf8',
      }),
    );
    assert.equal(readOut.ok, true);
    assert.equal(readOut.revision, 7);

    const writeOut = JSON.parse(
      execFileSync(process.execPath, [join(HERE, 'sync-orca.mjs'), '--write', '--user-data', dir], {
        input: JSON.stringify({
          expectedRevision: 7,
          settingsJson: JSON.stringify({ theme: 'dark', terminalFontSize: 12 }),
        }),
        encoding: 'utf8',
      }),
    );
    assert.equal(writeOut.ok, true);
    assert.equal(writeOut.revision, 8);

    const payloadPath = join(dir, 'payload.json');
    writeFileSync(
      payloadPath,
      JSON.stringify({
        expectedRevision: 8,
        settingsJson: JSON.stringify({ theme: 'dark', terminalFontSize: 13 }),
      }),
    );
    const payloadOut = JSON.parse(
      execFileSync(
        process.execPath,
        [join(HERE, 'sync-orca.mjs'), '--write', '--user-data', dir, '--payload-file', payloadPath],
        { encoding: 'utf8' },
      ),
    );
    assert.equal(payloadOut.ok, true);
    assert.equal(payloadOut.revision, 9);
    assert.equal(existsSync(payloadPath), false);
    // Corrupt / truncated settings JSON in DB must fail closed rather than returning ok: true.
    const corruptDb = new DatabaseSync(dbPath);
    try {
      corruptDb.prepare('UPDATE profile_state_documents SET payload = ? WHERE domain = ?').run('{"theme":', 'settings');
    } finally {
      corruptDb.close();
    }
    assert.equal(readOrcaProfileSettings({ userDataDir: dir }).ok, false);
    assert.equal(readOrcaProfileSettings({ userDataDir: dir }).reason, 'corrupt-settings');
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});
