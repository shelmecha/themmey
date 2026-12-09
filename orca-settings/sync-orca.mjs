import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir, hostname } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

export const ORCA_SYNC_PLUGIN_KEY = 'local.themmey-orca-sync';
const SUPPORTED_USER_VERSION = 3;
const UUID_RE = /^[a-f0-9-]{36}$/;
const PROFILE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const PROCESS_START_RE = /^(?:(?:linux-start-ticks|darwin-utc-start-ms|wall-time-ms):\d+|win32-creation-ms:[1-9]\d*)$/;
const LIVE_ORCA_IMAGE_NAMES = new Set(['orca.exe', 'orcad.exe', 'electron.exe', 'node.exe']);

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function resolveOrcaUserDataDir(
  explicitDir,
  env = process.env,
  platform = process.platform,
  homedirFn = homedir,
) {
  if (explicitDir && explicitDir.trim()) return resolve(explicitDir.trim());
  if (env.ORCA_USER_DATA_PATH && env.ORCA_USER_DATA_PATH.trim()) return resolve(env.ORCA_USER_DATA_PATH.trim());
  if (env.ORCA_USER_DATA && env.ORCA_USER_DATA.trim()) return resolve(env.ORCA_USER_DATA.trim());
  if (platform === 'win32') {
    if (env.APPDATA && env.APPDATA.trim()) return join(resolve(env.APPDATA.trim()), 'orca');
    return join(homedirFn(), 'AppData', 'Roaming', 'orca');
  }
  if (platform === 'darwin') {
    return join(homedirFn(), 'Library', 'Application Support', 'orca');
  }
  const xdg = env.XDG_CONFIG_HOME && env.XDG_CONFIG_HOME.trim();
  return join(xdg ? resolve(xdg) : join(homedirFn(), '.config'), 'orca');
}

function readProfileIndex(indexPath) {
  try {
    const raw = JSON.parse(readFileSync(indexPath, 'utf8'));
    if (!isPlainObject(raw) || !Array.isArray(raw.profiles)) return null;
    if (
      typeof raw.activeProfileId !== 'string' ||
      !PROFILE_ID_RE.test(raw.activeProfileId) ||
      !raw.profiles.some((p) => isPlainObject(p) && p.id === raw.activeProfileId)
    ) {
      return null;
    }
    return raw.activeProfileId;
  } catch {
    return null;
  }
}

export function resolveOrcaProfile(userDataDir) {
  const realRoot = existsSync(userDataDir) ? realpathSync(userDataDir) : resolve(userDataDir);
  const indexPath = join(realRoot, 'orca-profile-index.json');
  const indexCandidates = [indexPath, `${indexPath}.bak`].filter(existsSync);
  let activeId = null;
  if (indexCandidates.length === 0) {
    activeId = 'local-default';
  } else {
    for (const candidate of indexCandidates) {
      const resolvedId = readProfileIndex(candidate);
      if (resolvedId) {
        activeId = resolvedId;
        break;
      }
    }
    if (!activeId) {
      throw Object.assign(new Error(`Could not resolve active profile from index ${indexPath}`), {
        code: 'invalid-profile-index',
      });
    }
  }
  const profileDir = join(realRoot, 'profiles', activeId);
  return {
    profileId: activeId,
    profileDir,
    dbPath: join(profileDir, 'profile-state.db'),
    accessDir: join(realRoot, '.profile-state-access'),
  };
}

export function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

function currentPidNamespace() {
  if (process.platform !== 'linux') return null;
  try {
    return readlinkSync('/proc/self/ns/pid');
  } catch {
    return null;
  }
}

let cachedBootIdentity;
let cachedMachineIdentity;

function currentBootIdentity() {
  if (cachedBootIdentity !== undefined) return cachedBootIdentity;
  cachedBootIdentity = null;
  try {
    if (process.platform === 'linux') {
      cachedBootIdentity = readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim() || null;
    } else if (process.platform === 'darwin') {
      const res = spawnSync('/usr/sbin/sysctl', ['-n', 'kern.bootsessionuuid'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 1000,
      });
      if (res.status === 0 && typeof res.stdout === 'string') {
        cachedBootIdentity = res.stdout.trim() || null;
      }
    }
  } catch {}
  return cachedBootIdentity;
}

function currentMachineIdentity() {
  if (cachedMachineIdentity !== undefined) return cachedMachineIdentity;
  cachedMachineIdentity = null;
  try {
    if (process.platform === 'linux') {
      const id = readFileSync('/etc/machine-id', 'utf8').trim();
      cachedMachineIdentity = /^[a-f0-9]{32}$/.test(id) && !/^0+$/.test(id) ? id : null;
    } else if (process.platform === 'win32') {
      const res = spawnSync(
        'reg.exe',
        ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 2000 },
      );
      if (res.status === 0 && typeof res.stdout === 'string') {
        const m = res.stdout.match(/MachineGuid\s+REG_SZ\s+([0-9a-fA-F-]{36})/);
        const guid = m?.[1]?.toLowerCase() ?? '';
        cachedMachineIdentity =
          /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(guid) &&
          guid !== '00000000-0000-0000-0000-000000000000'
            ? `win32-machine-guid:${guid}`
            : null;
      }
    } else if (process.platform === 'darwin') {
      const res = spawnSync('/usr/sbin/ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 1000,
      });
      if (res.status === 0 && typeof res.stdout === 'string') {
        const uuid = /"IOPlatformUUID"\s*=\s*"([^"]*)"/.exec(res.stdout)?.[1]?.toLowerCase() ?? '';
        cachedMachineIdentity =
          /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(uuid) && !/^[0-]+$/.test(uuid)
            ? uuid
            : null;
      }
    }
  } catch {}
  return cachedMachineIdentity;
}

function wasModifiedAfterCurrentBoot(filePath) {
  if (process.platform !== 'linux' || !filePath) return false;
  try {
    const statText = readFileSync('/proc/stat', 'utf8');
    const btimeMatch = statText.match(/^btime\s+(\d+)/m);
    const btimeSec = btimeMatch ? Number(btimeMatch[1]) : 0;
    if (!Number.isFinite(btimeSec) || btimeSec <= 0) return false;
    return statSync(filePath).mtimeMs > btimeSec * 1000;
  } catch {
    return false;
  }
}

export function parseOwnerRecord(filePath) {
  try {
    if (!lstatSync(filePath).isFile()) return { missing: false, verifiable: false };
    const t = JSON.parse(readFileSync(filePath, 'utf8'));
    if (
      !isPlainObject(t) ||
      typeof t.token !== 'string' ||
      !UUID_RE.test(t.token) ||
      !Number.isSafeInteger(t.pid) ||
      t.pid <= 0 ||
      typeof t.host !== 'string' ||
      t.host.length === 0 ||
      typeof t.platform !== 'string' ||
      !('pidNamespace' in t) ||
      (t.pidNamespace !== null && typeof t.pidNamespace !== 'string')
    ) {
      return { missing: false, verifiable: false };
    }
    if (
      'bootIdentity' in t &&
      t.bootIdentity !== undefined &&
      t.bootIdentity !== null &&
      (typeof t.bootIdentity !== 'string' || t.bootIdentity.length === 0)
    ) {
      return { missing: false, verifiable: false };
    }
    if (
      'machineIdentity' in t &&
      t.machineIdentity !== undefined &&
      t.machineIdentity !== null &&
      (typeof t.machineIdentity !== 'string' || t.machineIdentity.length === 0)
    ) {
      return { missing: false, verifiable: false };
    }
    if ('processStartIdentity' in t && t.processStartIdentity !== undefined && t.processStartIdentity !== null) {
      if (
        typeof t.processStartIdentity !== 'string' ||
        !PROCESS_START_RE.test(t.processStartIdentity) ||
        !Number.isSafeInteger(Number(t.processStartIdentity.split(':')[1]))
      ) {
        return { missing: false, verifiable: false };
      }
    }
    return {
      missing: false,
      verifiable: true,
      record: {
        token: t.token,
        pid: t.pid,
        host: t.host,
        platform: t.platform,
        pidNamespace: t.pidNamespace,
        bootIdentity: t.bootIdentity ?? null,
        machineIdentity: t.machineIdentity ?? null,
        processStartIdentity: t.processStartIdentity ?? null,
      },
    };
  } catch (err) {
    if (err?.code === 'ENOENT') return { missing: true, verifiable: true };
    return { missing: false, verifiable: false };
  }
}

function currentProcessStartIdentity(pid, platformStr = process.platform) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  try {
    if (platformStr === 'linux') {
      const statText = readFileSync(`/proc/${pid}/stat`, 'utf8');
      const endComm = statText.lastIndexOf(')');
      if (endComm === -1) return null;
      const fields = statText
        .slice(endComm + 1)
        .trim()
        .split(/\s+/);
      const ticks = Number(fields[19]);
      return Number.isSafeInteger(ticks) && ticks >= 0 ? `linux-start-ticks:${ticks}` : null;
    }
    if (platformStr === 'darwin') {
      const res = spawnSync('/bin/ps', ['-p', String(pid), '-o', 'lstart='], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 1500,
        env: { ...process.env, TZ: 'UTC', LC_ALL: 'C' },
      });
      if (res.status !== 0 || typeof res.stdout !== 'string' || !res.stdout.trim()) return null;
      const parsedMs = Date.parse(`${res.stdout.trim()} UTC`);
      return Number.isSafeInteger(parsedMs) && parsedMs >= 0 ? `darwin-utc-start-ms:${parsedMs}` : null;
    }
  } catch {}
  return null;
}

function isProcessStartIdentityMismatched(expectedStartIdentity, currentStartIdentity) {
  if (!expectedStartIdentity || !currentStartIdentity) return false;
  const expectedSep = expectedStartIdentity.indexOf(':');
  const currentSep = currentStartIdentity.indexOf(':');
  if (expectedSep <= 0 || currentSep <= 0) return false;
  const expectedKind = expectedStartIdentity.slice(0, expectedSep);
  const currentKind = currentStartIdentity.slice(0, currentSep);
  if (expectedKind !== currentKind) return false;
  if (expectedKind === 'darwin-utc-start-ms') {
    const expectedMs = Number(expectedStartIdentity.slice(expectedSep + 1));
    const currentMs = Number(currentStartIdentity.slice(currentSep + 1));
    return Number.isFinite(expectedMs) && Number.isFinite(currentMs)
      ? Math.abs(currentMs - expectedMs) > 1500
      : false;
  }
  return currentStartIdentity !== expectedStartIdentity;
}

function isWindowsProcessLive(pid, expectedStartIdentity) {
  try {
    const res = spawnSync('tasklist.exe', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 2000,
    });
    if (res.status !== 0 || typeof res.stdout !== 'string') return true;
    const trimmed = res.stdout.trim();
    if (!trimmed || /^INFO:/i.test(trimmed)) return false;
    const match = trimmed.match(/^"([^"]+)"/);
    if (!match?.[1]) return true;
    if (!LIVE_ORCA_IMAGE_NAMES.has(match[1].toLowerCase())) return false;
  } catch {
    return true;
  }
  const startMatch =
    typeof expectedStartIdentity === 'string'
      ? expectedStartIdentity.match(/^win32-creation-ms:([1-9]\d*)$/)
      : null;
  if (!startMatch?.[1]) return true;
  const expectedMs = Number(startMatch[1]);
  const cmd = `$p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue; if ($p) { ([DateTimeOffset]$p.StartTime).ToUnixTimeMilliseconds() }`;
  for (const shell of ['pwsh', 'powershell']) {
    try {
      const res = spawnSync(shell, ['-NoProfile', '-NonInteractive', '-Command', cmd], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 3000,
      });
      if (res.error) continue;
      if (res.status !== 0 || typeof res.stdout !== 'string') return true;
      const trimmed = res.stdout.trim();
      if (!trimmed) return false;
      if (/^\d+$/.test(trimmed)) {
        return Math.abs(Number(trimmed) - expectedMs) <= 1500;
      }
      return true;
    } catch {}
  }
  return true;
}

export function isOwnerStale(
  record,
  {
    hasCustomIsAlive = false,
    isAlive = isProcessAlive,
    hostnameStr = hostname(),
    platformStr = process.platform,
    pidNamespace = currentPidNamespace(),
    bootIdentity = currentBootIdentity(),
    machineIdentity = currentMachineIdentity(),
    getProcessStartIdentity = currentProcessStartIdentity,
  } = {},
  ownerFilePath,
) {
  const sameBoot = Boolean(record.bootIdentity && bootIdentity && record.bootIdentity === bootIdentity);
  const sameMachine = Boolean(
    record.machineIdentity && machineIdentity && record.machineIdentity === machineIdentity,
  );
  const sameHost = record.host === hostnameStr;

  if (record.platform !== platformStr) return false;
  if (platformStr === 'win32' && !sameHost) return false;
  if (!sameBoot && !sameHost) return false;
  if (!sameBoot && record.machineIdentity !== null && !sameMachine) return false;
  if (record.bootIdentity !== null && !sameBoot) {
    if (!sameHost || !sameMachine || !bootIdentity) return false;
    return !wasModifiedAfterCurrentBoot(ownerFilePath);
  }
  if (platformStr === 'linux') {
    if (record.pidNamespace === null || pidNamespace === null || record.pidNamespace !== pidNamespace) {
      return false;
    }
  }
  if (hasCustomIsAlive) {
    if (!isAlive(record.pid, record)) return true;
  } else {
    try {
      process.kill(record.pid, 0);
    } catch (err) {
      if (err?.code === 'ESRCH') return true;
      if (err?.code !== 'EPERM') return false;
    }
  }
  if (platformStr === 'win32' && !hasCustomIsAlive) {
    return !isWindowsProcessLive(record.pid, record.processStartIdentity);
  }
  if (sameBoot && record.processStartIdentity !== null && typeof getProcessStartIdentity === 'function') {
    const currentStart = getProcessStartIdentity(record.pid, platformStr);
    if (isProcessStartIdentityMismatched(record.processStartIdentity, currentStart)) {
      return true;
    }
  }
  return false;
}

function inspectOwnerDir(dirPath, staleOpts) {
  let entries;
  try {
    const stat = lstatSync(dirPath);
    if (!stat.isDirectory()) return { busy: true };
    entries = readdirSync(dirPath);
  } catch (err) {
    if (err?.code === 'ENOENT') return { busy: false };
    return { busy: true };
  }
  for (const name of entries) {
    const token = name.endsWith('.owner') ? name.slice(0, -6) : '';
    if (!UUID_RE.test(token)) return { busy: true };
    const filePath = join(dirPath, name);
    const parsed = parseOwnerRecord(filePath);
    if (parsed.missing) continue;
    if (!parsed.verifiable || parsed.record.token !== token || !isOwnerStale(parsed.record, staleOpts, filePath)) {
      return { busy: true, pid: parsed.record?.pid };
    }
  }
  return { busy: false };
}

function retireStaleOwnerDir(dirPath, staleOpts) {
  let entries;
  try {
    const stat = lstatSync(dirPath);
    if (!stat.isDirectory()) return { retired: false, reason: 'busy' };
    entries = readdirSync(dirPath);
  } catch (err) {
    if (err?.code === 'ENOENT') return { retired: true };
    return { retired: false, reason: 'busy' };
  }
  for (const name of entries) {
    const token = name.endsWith('.owner') ? name.slice(0, -6) : '';
    if (!UUID_RE.test(token)) return { retired: false, reason: 'busy' };
    const filePath = join(dirPath, name);
    const parsed = parseOwnerRecord(filePath);
    if (parsed.missing) continue;
    if (!parsed.verifiable || parsed.record.token !== token || !isOwnerStale(parsed.record, staleOpts, filePath)) {
      return { retired: false, reason: 'busy', pid: parsed.record?.pid };
    }
    try {
      unlinkSync(filePath);
    } catch (err) {
      if (err?.code !== 'ENOENT') return { retired: false, reason: 'busy' };
    }
  }
  try {
    rmdirSync(dirPath);
  } catch (err) {
    if (err?.code !== 'ENOENT') return { retired: false, reason: 'busy' };
  }
  return { retired: true };
}

export function acquireAccessMaintenanceLock(accessDir, options = {}) {
  const hasCustomIsAlive = typeof options.isAlive === 'function';
  const isAlive = hasCustomIsAlive ? options.isAlive : isProcessAlive;
  const hostnameStr = options.hostnameStr ?? hostname();
  const bootId = 'bootIdentity' in options ? options.bootIdentity : currentBootIdentity();
  const machineId = 'machineIdentity' in options ? options.machineIdentity : currentMachineIdentity();
  const staleOpts = { hasCustomIsAlive, isAlive, hostnameStr, bootIdentity: bootId, machineIdentity: machineId };

  const maintenancePath = join(accessDir, 'maintenance');
  const participantsDir = join(accessDir, 'participants');
  const candidatesDir = join(accessDir, 'candidates');

  mkdirSync(accessDir, { recursive: true });
  mkdirSync(participantsDir, { recursive: true });
  mkdirSync(candidatesDir, { recursive: true });

  const token = randomUUID();
  const candidateDir = join(candidatesDir, token);
  const ownerName = `${token}.owner`;
  const candidateOwner = join(candidateDir, ownerName);
  const maintenanceOwner = join(maintenancePath, ownerName);

  mkdirSync(candidateDir);
  writeFileSync(
    candidateOwner,
    JSON.stringify({
      token,
      pid: process.pid,
      host: hostnameStr,
      platform: process.platform,
      pidNamespace: currentPidNamespace(),
      bootIdentity: bootId,
      machineIdentity: machineId,
      processStartIdentity: null,
    }),
    { flag: 'wx', mode: 0o600 },
  );

  let acquired = false;
  let busyPid;
  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        renameSync(candidateDir, maintenancePath);
        acquired = true;
        break;
      } catch {
        if (attempt >= 2) break;
        const retired = retireStaleOwnerDir(maintenancePath, staleOpts);
        if (!retired.retired) {
          busyPid = retired.pid;
          break;
        }
      }
    }
  } finally {
    if (!acquired) {
      try {
        unlinkSync(candidateOwner);
      } catch {}
      try {
        rmdirSync(candidateDir);
      } catch {}
    }
  }

  if (!acquired) {
    return { ok: false, reason: 'busy', ...(busyPid !== undefined ? { pid: busyPid } : {}) };
  }

  let released = false;
  const assertActive = () => {
    if (released) return false;
    const parsed = parseOwnerRecord(maintenanceOwner);
    return !parsed.missing && parsed.verifiable && parsed.record.token === token;
  };
  const release = () => {
    if (released) return;
    released = true;
    const parsed = parseOwnerRecord(maintenanceOwner);
    if (!parsed.missing && parsed.verifiable && parsed.record.token === token) {
      try {
        unlinkSync(maintenanceOwner);
      } catch {}
      try {
        rmdirSync(maintenancePath);
      } catch {}
    }
  };

  try {
    for (const name of readdirSync(participantsDir)) {
      const check = retireStaleOwnerDir(join(participantsDir, name), staleOpts);
      if (!check.retired) {
        release();
        return { ok: false, reason: 'busy', ...(check.pid !== undefined ? { pid: check.pid } : {}) };
      }
    }
  } catch (err) {
    release();
    throw err;
  }

  return { ok: true, token, assertActive, release };
}

function readMetaAndSettings(db) {
  const versionRow = db.prepare('PRAGMA user_version').get();
  const userVersion = Number(versionRow?.user_version ?? 0);
  if (userVersion !== SUPPORTED_USER_VERSION) {
    return { ok: false, reason: 'unsupported-schema', userVersion };
  }
  const metaRows = db.prepare('SELECT key, value FROM profile_state_meta').all();
  const meta = Object.fromEntries(metaRows.map((r) => [r.key, r.value]));
  const docRow = db
    .prepare('SELECT payload, domain_version, revision, content_hash FROM profile_state_documents WHERE domain = ?')
    .get('settings');
  if (!docRow || typeof docRow.payload !== 'string') {
    return { ok: false, reason: 'missing-settings' };
  }
  let parsedPayload;
  try {
    parsedPayload = JSON.parse(docRow.payload);
  } catch {
    return { ok: false, reason: 'corrupt-settings' };
  }
  if (!isPlainObject(parsedPayload)) {
    return { ok: false, reason: 'corrupt-settings' };
  }
  return {
    ok: true,
    userVersion,
    metaRevision: Number(meta.revision ?? docRow.revision ?? 0),
    docRevision: Number(docRow.revision ?? 0),
    domainVersion: Number(docRow.domain_version ?? 1),
    payload: docRow.payload,
    contentHash: docRow.content_hash,
    dbProfileId: meta.profile_id,
  };
}

export function readOrcaProfileSettings({ userDataDir, isAlive } = {}) {
  const hasCustomIsAlive = typeof isAlive === 'function';
  const staleOpts = {
    hasCustomIsAlive,
    isAlive: hasCustomIsAlive ? isAlive : isProcessAlive,
    hostnameStr: hostname(),
    bootIdentity: currentBootIdentity(),
    machineIdentity: currentMachineIdentity(),
  };
  const resolvedDir = resolveOrcaUserDataDir(userDataDir);
  let profile;
  try {
    profile = resolveOrcaProfile(resolvedDir);
  } catch (err) {
    if (err?.code === 'invalid-profile-index') {
      return { ok: false, reason: 'invalid-profile-index', userDataDir: resolvedDir };
    }
    throw err;
  }
  const { profileId, profileDir, dbPath, accessDir } = profile;
  if (!existsSync(dbPath)) {
    return { ok: false, reason: 'no-db', userDataDir: resolvedDir, profileId, dbPath };
  }
  let busy = false;
  if (existsSync(accessDir)) {
    if (inspectOwnerDir(join(accessDir, 'maintenance'), staleOpts).busy) {
      busy = true;
    } else if (existsSync(join(accessDir, 'participants'))) {
      for (const name of readdirSync(join(accessDir, 'participants'))) {
        if (inspectOwnerDir(join(accessDir, 'participants', name), staleOpts).busy) {
          busy = true;
          break;
        }
      }
    }
  }

  const db = new DatabaseSync(dbPath, { readOnly: true });
  let snapshot;
  try {
    snapshot = readMetaAndSettings(db);
  } finally {
    db.close();
  }
  if (!snapshot.ok) {
    return { ...snapshot, userDataDir: resolvedDir, profileId, dbPath, busy };
  }

  const appearancePath = join(resolvedDir, 'plugins-data', ORCA_SYNC_PLUGIN_KEY, 'appearance.json');
  let appearanceJson;
  try {
    const st = lstatSync(appearancePath);
    if (!st.isFile()) {
      return { ok: false, reason: 'unreadable-appearance', userDataDir: resolvedDir, profileId, dbPath, busy };
    }
    appearanceJson = readFileSync(appearancePath, 'utf8');
  } catch (err) {
    if (err?.code !== 'ENOENT') {
      return { ok: false, reason: 'unreadable-appearance', userDataDir: resolvedDir, profileId, dbPath, busy };
    }
  }
  return {
    ok: true,
    userDataDir: resolvedDir,
    profileId,
    profileDir,
    dbPath,
    busy,
    revision: snapshot.metaRevision,
    docRevision: snapshot.docRevision,
    settingsJson: snapshot.payload,
    ...(appearanceJson !== undefined ? { appearanceJson } : {}),
  };
}

function writeFileAtomic(targetPath, content) {
  mkdirSync(dirname(targetPath), { recursive: true });
  const stage = `${targetPath}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(stage, content, 'utf8');
  try {
    renameSync(stage, targetPath);
  } catch (err) {
    try {
      rmSync(stage, { force: true });
    } catch {}
    throw err;
  }
}

export function writeOrcaProfileSettings({
  userDataDir,
  expectedProfileId,
  expectedRevision,
  expectedDocRevision,
  settingsJson,
  appearanceJson,
  isAlive,
  onBeforeCommit,
  nowMs = () => Date.now(),
}) {
  if (typeof settingsJson !== 'string' || !settingsJson.trim()) {
    return { ok: false, reason: 'invalid-settings' };
  }
  let parsedSettings;
  try {
    parsedSettings = JSON.parse(settingsJson);
  } catch {
    return { ok: false, reason: 'invalid-settings' };
  }
  if (!parsedSettings || typeof parsedSettings !== 'object' || Array.isArray(parsedSettings)) {
    return { ok: false, reason: 'invalid-settings' };
  }
  if (appearanceJson !== undefined) {
    try {
      const parsedApp = JSON.parse(appearanceJson);
      if (!parsedApp || typeof parsedApp !== 'object' || Array.isArray(parsedApp)) {
        return { ok: false, reason: 'invalid-appearance' };
      }
    } catch {
      return { ok: false, reason: 'invalid-appearance' };
    }
  }

  const resolvedDir = resolveOrcaUserDataDir(userDataDir);
  let profile;
  try {
    profile = resolveOrcaProfile(resolvedDir);
  } catch (err) {
    if (err?.code === 'invalid-profile-index') {
      return { ok: false, reason: 'invalid-profile-index', userDataDir: resolvedDir };
    }
    throw err;
  }
  const { profileId, dbPath, accessDir } = profile;
  if (expectedProfileId && profileId !== expectedProfileId) {
    return { ok: false, reason: 'profile-mismatch', expectedProfileId, profileId };
  }
  if (!existsSync(dbPath)) {
    return { ok: false, reason: 'no-db', userDataDir: resolvedDir, profileId, dbPath };
  }

  const lock = acquireAccessMaintenanceLock(accessDir, { isAlive });
  if (!lock.ok) {
    return { ok: false, reason: lock.reason, pid: lock.pid, userDataDir: resolvedDir, profileId, dbPath };
  }

  try {
    const db = new DatabaseSync(dbPath);
    let result;
    try {
      db.exec('PRAGMA busy_timeout = 1000');
      db.exec('BEGIN IMMEDIATE');
      let wroteAppearance = false;
      let hadPrevAppearance = false;
      let prevAppearance;
      const appearancePath = join(resolvedDir, 'plugins-data', ORCA_SYNC_PLUGIN_KEY, 'appearance.json');
      try {
        const snap = readMetaAndSettings(db);
        if (!snap.ok) {
          db.exec('ROLLBACK');
          return { ...snap, userDataDir: resolvedDir, profileId, dbPath };
        }
        if (expectedRevision !== undefined && snap.metaRevision !== expectedRevision) {
          db.exec('ROLLBACK');
          return {
            ok: false,
            reason: 'revision-conflict',
            currentRevision: snap.metaRevision,
            profileId,
          };
        }
        if (expectedDocRevision !== undefined && snap.docRevision !== expectedDocRevision) {
          db.exec('ROLLBACK');
          return {
            ok: false,
            reason: 'revision-conflict',
            currentDocRevision: snap.docRevision,
            profileId,
          };
        }

        const nextRevision = Math.max(snap.metaRevision, snap.docRevision) + 1;
        const updatedAt = Math.trunc(nowMs());
        const contentHash = createHash('sha256').update(settingsJson, 'utf8').digest('hex');

        db.prepare(
          'UPDATE profile_state_documents SET payload = ?, revision = ?, updated_at = ?, content_hash = ? WHERE domain = ?',
        ).run(settingsJson, nextRevision, updatedAt, contentHash, 'settings');
        db.prepare(
          'INSERT INTO profile_state_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        ).run('revision', String(nextRevision));

        if (appearanceJson !== undefined) {
          let prevStat;
          try {
            prevStat = lstatSync(appearancePath);
          } catch (err) {
            if (err?.code !== 'ENOENT') throw err;
          }
          if (prevStat) {
            if (!prevStat.isFile()) {
              throw new Error(`Existing appearance path is not a regular file: ${appearancePath}`);
            }
            prevAppearance = readFileSync(appearancePath, 'utf8');
            hadPrevAppearance = true;
          }
          // Stage appearance.json before SQLite COMMIT so disk failures roll back SQLite cleanly.
          writeFileAtomic(appearancePath, appearanceJson);
          wroteAppearance = true;
        }
        onBeforeCommit?.({ accessDir, appearancePath });
        if (!lock.assertActive()) {
          throw new Error('maintenance-lock-lost');
        }
        db.exec('COMMIT');

        return {
          ok: true,
          userDataDir: resolvedDir,
          profileId,
          dbPath,
          previousRevision: snap.metaRevision,
          revision: nextRevision,
          docRevision: nextRevision,
          contentHash,
        };
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {}
        if (wroteAppearance) {
          try {
            if (hadPrevAppearance) writeFileAtomic(appearancePath, prevAppearance);
            else unlinkSync(appearancePath);
          } catch {}
        }
        throw err;
      }
    } finally {
      db.close();
    }
  } finally {
    lock.release();
  }
}

export function main(argv = process.argv.slice(2)) {
  let mode = '';
  let userDataDir;
  let payloadFile;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--read') mode = 'read';
    else if (arg === '--write') mode = 'write';
    else if (arg === '--user-data') {
      const val = argv[++i];
      if (!val) throw new Error('--user-data requires a directory path');
      userDataDir = val;
    } else if (arg.startsWith('--user-data=')) {
      userDataDir = arg.slice('--user-data='.length);
    } else if (arg === '--payload-file') {
      const val = argv[++i];
      if (!val) throw new Error('--payload-file requires a file path');
      payloadFile = val;
    } else if (arg.startsWith('--payload-file=')) {
      payloadFile = arg.slice('--payload-file='.length);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  if (mode === 'read') {
    console.log(JSON.stringify(readOrcaProfileSettings({ userDataDir })));
    return;
  }
  if (mode === 'write') {
    let rawPayload;
    if (payloadFile) {
      rawPayload = readFileSync(payloadFile, 'utf8');
      try {
        rmSync(payloadFile, { force: true });
      } catch {}
    } else {
      rawPayload = readFileSync(0, 'utf8');
    }
    const req = JSON.parse(rawPayload);
    console.log(
      JSON.stringify(
        writeOrcaProfileSettings({
          userDataDir: req.userDataDir ?? userDataDir,
          expectedProfileId: req.expectedProfileId,
          expectedRevision: req.expectedRevision,
          expectedDocRevision: req.expectedDocRevision,
          settingsJson: req.settingsJson,
          appearanceJson: req.appearanceJson,
        }),
      ),
    );
    return;
  }
  throw new Error('Specify --read or --write');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
