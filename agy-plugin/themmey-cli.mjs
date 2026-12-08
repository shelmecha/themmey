#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SLEEP_WAIT = new Int32Array(new SharedArrayBuffer(4));
const LOCK_STALE_MS = 3_000;
const LOCK_TIMEOUT_MS = 2_500;
const PICKER_SESSION_TTL_MS = 3_600_000;
const MAX_PICKER_SESSIONS = 16;

let hooksRegistered = false;
const moduleCache = new Map();

function sleepSync(ms) {
  Atomics.wait(SLEEP_WAIT, 0, 0, Math.max(1, ms));
}

export function resolveThemmeyRoot(env = process.env) {
  const candidates = [
    env.THEMMEY_ROOT?.trim(),
    resolve(HERE, 'runtime'),
    resolve(HERE, '..'),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (existsSync(join(dir, 'hooks', 'register.tsx')) && existsSync(join(dir, 'hooks', 'theme.ts'))) {
      return dir;
    }
  }
  throw new Error('Could not locate Themmey runtime modules (hooks/register.tsx, hooks/theme.ts).');
}

function ensureTsHooks() {
  if (hooksRegistered) return;
  hooksRegistered = true;
  const claudeCodeStub = `
export const atom = (def, fallback) => ({ ...def, fallback });
export const read = async ($, a) => {
  const r = await $.state.get(a);
  return r?.value !== undefined ? r.value : a.fallback;
};
export const update = async ($, a, fn) => {
  const prev = await read($, a);
  const next = fn(prev);
  await $.state.set(a, next);
  return next;
};
`;
  registerHooks({
    resolve(spec, ctx, next) {
      if (spec === 'claude-code') {
        return { url: 'data:text/javascript,' + encodeURIComponent(claudeCodeStub), shortCircuit: true };
      }
      if (spec.startsWith('.') && ctx.parentURL && ctx.parentURL.startsWith('file:') && !/\.[a-z0-9]+$/i.test(spec)) {
        const dir = dirname(fileURLToPath(ctx.parentURL));
        for (const ext of ['.ts', '.tsx', '.mjs', '.js']) {
          const p = resolve(dir, spec + ext);
          if (existsSync(p)) return next(pathToFileURL(p).href, ctx);
        }
      }
      return next(spec, ctx);
    },
    load(url, ctx, next) {
      if (url.endsWith('/hooks/register.tsx')) {
        let raw = readFileSync(fileURLToPath(url), 'utf8');
        const uiIdx = raw.indexOf("  on('ui.render', { component: 'Pane'");
        if (uiIdx < 0) throw new Error('hooks/register.tsx missing Pane render marker');
        raw = raw.slice(0, uiIdx) + '\n}\n';
        return { format: 'module', source: stripTypeScriptTypes(raw), shortCircuit: true };
      }
      return next(url, ctx);
    },
  });
}

async function loadThemmeyModules(root) {
  let cached = moduleCache.get(root);
  if (!cached) {
    ensureTsHooks();
    cached = Promise.all([
      import(pathToFileURL(join(root, 'hooks', 'theme.ts')).href),
      import(pathToFileURL(join(root, 'hooks', 'gallery.ts')).href),
      import(pathToFileURL(join(root, 'hooks', 'register.tsx')).href),
    ]).then(([theme, gallery, reg]) => ({ theme, gallery, reg }));
    moduleCache.set(root, cached);
  }
  return cached;
}

function readJsonObj(filePath) {
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8').trim());
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {}
  return {};
}

function writeAtomic(filePath, text) {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  try {
    writeFileSync(tmp, text, 'utf8');
    renameSync(tmp, filePath);
  } catch {
    try { unlinkSync(tmp); } catch {}
    writeFileSync(filePath, text, 'utf8');
  }
}

export function withFileLock(lockDir, fn, opts = {}) {
  const staleMs = typeof opts.staleMs === 'number' ? opts.staleMs : LOCK_STALE_MS;
  const timeoutMs = typeof opts.timeoutMs === 'number' ? opts.timeoutMs : LOCK_TIMEOUT_MS;
  mkdirSync(lockDir, { recursive: true });
  const token = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const deadline = Date.now() + timeoutMs;

  let acquiredSlot = -1;
  let slotDir = '';
  let ownerFile = '';
  let retiredFile = '';
  let releasedFile = '';

  const listSlots = () => {
    try {
      return readdirSync(lockDir)
        .filter((name) => /^\d+$/.test(name))
        .map((name) => Number(name))
        .sort((a, b) => a - b);
    } catch {
      return [];
    }
  };

  while (true) {
    const slots = listSlots();
    const cur = slots.length ? slots[slots.length - 1] : -1;
    let candidate = cur < 0 ? 0 : cur;

    if (cur >= 0) {
      const curDir = join(lockDir, String(cur));
      const curReleased = join(curDir, 'released');
      const curRetired = join(curDir, 'retired');
      if (existsSync(curReleased) || existsSync(curRetired)) {
        candidate = cur + 1;
      } else {
        let isStale = false;
        try {
          const st = statSync(curDir);
          if (Date.now() - st.mtimeMs > staleMs) isStale = true;
        } catch {
          continue;
        }
        if (isStale) {
          // Retire only slot `cur` in place; a delayed contender cannot displace slot `cur + 1`.
          try {
            writeFileSync(curRetired, token, { flag: 'wx', encoding: 'utf8' });
          } catch {}
          candidate = cur + 1;
        } else {
          if (Date.now() >= deadline) throw new Error('cli-store lock timed out');
          sleepSync(15);
          continue;
        }
      }
    }

    const tryDir = join(lockDir, String(candidate));
    try {
      mkdirSync(tryDir);
      ownerFile = join(tryDir, 'owner');
      retiredFile = join(tryDir, 'retired');
      releasedFile = join(tryDir, 'released');
      writeFileSync(ownerFile, token, 'utf8');
      acquiredSlot = candidate;
      slotDir = tryDir;
      break;
    } catch (err) {
      if (err?.code === 'EEXIST') {
        if (Date.now() >= deadline) throw new Error('cli-store lock timed out');
        sleepSync(10);
        continue;
      }
      throw err;
    }
  }

  const isHeld = () => {
    try {
      if (readFileSync(ownerFile, 'utf8') !== token) return false;
      if (existsSync(retiredFile) || existsSync(releasedFile)) return false;
      if (existsSync(join(lockDir, String(acquiredSlot + 1)))) return false;
      return true;
    } catch {
      return false;
    }
  };

  try {
    return fn(isHeld, { slotDir, slot: acquiredSlot });
  } finally {
    if (isHeld()) {
      try {
        writeFileSync(releasedFile, token, { flag: 'wx', encoding: 'utf8' });
      } catch {
        try { writeFileSync(releasedFile, token, 'utf8'); } catch {}
      }
    }
    try {
      for (const n of listSlots()) {
        if (n <= acquiredSlot - 6) {
          try { rmSync(join(lockDir, String(n)), { recursive: true, force: true }); } catch {}
        }
      }
    } catch {}
  }
}

/** Seeds favorites & windowsFont read-only from Claude plugin store files (never writes back to plugins/store). */
function readSeedFromClaudeStore(home) {
  const storeDir = join(home, '.claude', 'plugins', 'store');
  if (!existsSync(storeDir)) return {};
  try {
    const files = readdirSync(storeDir)
      .filter((f) => /^themmey_.*\.json$/i.test(f))
      .map((f) => {
        let mtimeMs = 0;
        try { mtimeMs = statSync(join(storeDir, f)).mtimeMs || 0; } catch {}
        return { f, mtimeMs };
      })
      .sort((a, b) => (b.mtimeMs - a.mtimeMs) || b.f.localeCompare(a.f))
      .map((e) => e.f);
    for (const f of files) {
      const parsed = readJsonObj(join(storeDir, f));
      const seed = {};
      if (Array.isArray(parsed.favorites)) {
        seed.favorites = parsed.favorites.filter((s) => typeof s === 'string');
      }
      if (typeof parsed.windowsFont === 'boolean') {
        seed.windowsFont = parsed.windowsFont;
      }
      if (Object.keys(seed).length) return seed;
    }
  } catch {}
  return {};
}

export function createCliStore(home, explicitStorePath) {
  const storePath = explicitStorePath || join(home, '.claude', 'themmey', 'cli-store.json');
  const lockDir = `${storePath}.lock`;
  const commitsDir = `${storePath}.commits`;

  const listCommitIds = () => {
    try {
      return readdirSync(commitsDir)
        .filter((name) => /^\d+$/.test(name))
        .map((name) => Number(name))
        .sort((a, b) => a - b);
    } catch {
      return [];
    }
  };

  const readOutcome = (txDir) => {
    const outcomeFile = join(txDir, 'outcome');
    try {
      if (existsSync(outcomeFile)) return readFileSync(outcomeFile, 'utf8').trim();
    } catch {}
    if (existsSync(join(txDir, 'aborted'))) return 'aborted';
    if (existsSync(join(txDir, 'committed'))) return 'committed';
    return '';
  };

  const finalizeOutcome = (txDir, value) => {
    const outcomeFile = join(txDir, 'outcome');
    try {
      writeFileSync(outcomeFile, value, { flag: 'wx' });
      return value;
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
      return readOutcome(txDir);
    }
  };

  const loadData = () => {
    const ids = listCommitIds();
    for (let i = ids.length - 1; i >= 0; i--) {
      const txDir = join(commitsDir, String(ids[i]));
      if (readOutcome(txDir) !== 'committed') continue;
      const dataFile = join(txDir, 'data.json');
      if (!existsSync(dataFile)) continue;
      const obj = readJsonObj(dataFile);
      if (obj && typeof obj.entries === 'object' && obj.entries && !Array.isArray(obj.entries)) return obj;
    }
    if (existsSync(storePath)) {
      const obj = readJsonObj(storePath);
      if (obj && typeof obj.entries === 'object' && obj.entries && !Array.isArray(obj.entries)) return obj;
    }
    const seed = readSeedFromClaudeStore(home);
    const entries = {};
    for (const [k, v] of Object.entries(seed)) entries[k] = { value: v, version: 1 };
    return { entries };
  };

  return {
    storePath,
    get(key, options) {
      const data = loadData();
      const entry = data.entries?.[key];
      if (options && typeof options === 'object' && options.isVersioned) {
        return { value: entry?.value, version: typeof entry?.version === 'number' ? entry.version : 0 };
      }
      return entry?.value;
    },
    set(key, value, options) {
      return withFileLock(lockDir, (isHeld) => {
        if (!isHeld()) {
          const latest = loadData().entries?.[key];
          return { isSet: false, version: typeof latest?.version === 'number' ? latest.version : 0 };
        }
        mkdirSync(commitsDir, { recursive: true });
        for (const id of listCommitIds()) {
          const idDir = join(commitsDir, String(id));
          if (!readOutcome(idDir)) finalizeOutcome(idDir, 'aborted');
        }
        const data = loadData();
        const prev = data.entries?.[key];
        const curVer = typeof prev?.version === 'number' ? prev.version : 0;
        if (options && typeof options === 'object' && options.ifVersion !== undefined && options.ifVersion !== curVer) {
          return { isSet: false, version: curVer };
        }
        const idsNow = listCommitIds();
        const nextTx = (idsNow.length ? idsNow[idsNow.length - 1] : 0) + 1;
        const nextVer = curVer + 1;
        data.entries = { ...(data.entries || {}), [key]: { value, version: nextVer } };
        const serialized = JSON.stringify(data, null, 2) + '\n';
        const stagePath = join(commitsDir, `stage-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`);
        writeFileSync(stagePath, serialized, 'utf8');
        if (!isHeld()) {
          try { unlinkSync(stagePath); } catch {}
          const latest = loadData().entries?.[key];
          return { isSet: false, version: typeof latest?.version === 'number' ? latest.version : curVer };
        }
        const txDir = join(commitsDir, String(nextTx));
        try {
          mkdirSync(txDir);
        } catch (err) {
          try { unlinkSync(stagePath); } catch {}
          if (err?.code === 'EEXIST') {
            const latest = loadData().entries?.[key];
            return { isSet: false, version: typeof latest?.version === 'number' ? latest.version : curVer };
          }
          throw err;
        }
        try {
          renameSync(stagePath, join(txDir, 'data.json'));
        } catch (err) {
          try { unlinkSync(stagePath); } catch {}
          try { finalizeOutcome(txDir, 'aborted'); } catch {}
          throw err;
        }
        if (!isHeld()) {
          try { finalizeOutcome(txDir, 'aborted'); } catch {}
          const latest = loadData().entries?.[key];
          return { isSet: false, version: typeof latest?.version === 'number' ? latest.version : curVer };
        }
        // Single atomic O_CREAT|O_EXCL decision file: either sweeper writes 'aborted' first or writer writes 'committed' first.
        if (finalizeOutcome(txDir, 'committed') !== 'committed') {
          const latest = loadData().entries?.[key];
          return { isSet: false, version: typeof latest?.version === 'number' ? latest.version : curVer };
        }
        if (isHeld() && (listCommitIds().at(-1) ?? 0) === nextTx) {
          try { writeAtomic(storePath, serialized); } catch {}
        }
        try {
          for (const id of listCommitIds()) {
            if (id <= nextTx - 16) {
              try { rmSync(join(commitsDir, String(id)), { recursive: true, force: true }); } catch {}
            }
          }
        } catch {}
        return { isSet: true, version: nextVer };
      });
    },
  };
}

function resolveBucketInfo(sessionId, path, sourcePath = '') {
  const norm = String(path).replace(/\\/g, '/');
  if (!sessionId || !norm.includes('/.claude/backups/')) return null;
  const normSource = String(sourcePath || '').replace(/\\/g, '/');
  const bucket = normSource
    ? `src:${normSource}`
    : `bak:${norm.replace(/\.\d{4}-\d{2}-\d{2}T[\w-]+(?:\.\d+)?$/, '')}`;
  return { norm, bucket };
}

function readValidPickerSessions(statePath) {
  const raw = readJsonObj(statePath);
  const now = Date.now();
  const sessions = Object.create(null);
  const src = raw.sessions && typeof raw.sessions === 'object' && !Array.isArray(raw.sessions) ? raw.sessions : {};
  for (const [id, entry] of Object.entries(src)) {
    if (entry && typeof entry.at === 'number' && now - entry.at < PICKER_SESSION_TTL_MS && Array.isArray(entry.buckets)) {
      sessions[id] = entry;
    }
  }
  return { sessions, now };
}

export function writePickerBackupOnce(home, sessionId, path, sourcePath, writeFn) {
  const info = resolveBucketInfo(sessionId, path, sourcePath);
  if (!info) return writeFn();
  const statePath = join(home, '.claude', 'themmey', '.picker-sessions.json');
  const lockDir = `${statePath}.lock`;
  return withFileLock(lockDir, (isHeld) => {
    if (!isHeld()) return { isSet: false };
    const { sessions, now } = readValidPickerSessions(statePath);
    const cur = Object.hasOwn(sessions, sessionId) ? sessions[sessionId] : { at: now, buckets: [], files: {} };
    const files = cur.files && typeof cur.files === 'object' && !Array.isArray(cur.files) ? { ...cur.files } : Object.create(null);
    const recordedFile = Object.hasOwn(files, info.bucket) && typeof files[info.bucket] === 'string' ? files[info.bucket] : '';
    if (cur.buckets.includes(info.bucket) && Boolean(recordedFile) && existsSync(recordedFile)) {
      return { isSet: true, deduped: true };
    }
    const writeRes = writeFn();
    if (!writeRes?.isSet || !existsSync(path)) return writeRes;
    if (!isHeld()) return writeRes;
    cur.at = now;
    if (!cur.buckets.includes(info.bucket)) cur.buckets.push(info.bucket);
    files[info.bucket] = path;
    cur.files = files;
    sessions[sessionId] = cur;
    const kept = Object.fromEntries(Object.entries(sessions).sort((a, b) => a[1].at - b[1].at).slice(-MAX_PICKER_SESSIONS));
    writeAtomic(statePath, JSON.stringify({ sessions: kept }, null, 2) + '\n');
    return writeRes;
  });
}

export function recordPickerBackup(home, sessionId, path, sourcePath = '', opts = {}) {
  const info = resolveBucketInfo(sessionId, path, sourcePath);
  if (!info) return false;
  const statePath = join(home, '.claude', 'themmey', '.picker-sessions.json');
  const lockDir = `${statePath}.lock`;
  return withFileLock(lockDir, (isHeld) => {
    if (!isHeld()) return false;
    const { sessions, now } = readValidPickerSessions(statePath);
    const cur = Object.hasOwn(sessions, sessionId) ? sessions[sessionId] : { at: now, buckets: [], files: {} };
    const files = cur.files && typeof cur.files === 'object' && !Array.isArray(cur.files) ? { ...cur.files } : Object.create(null);
    const recordedFile = Object.hasOwn(files, info.bucket) && typeof files[info.bucket] === 'string' ? files[info.bucket] : '';
    const hasValidClaim = cur.buckets.includes(info.bucket) && (!opts.requireFileExists || (Boolean(recordedFile) && existsSync(recordedFile)));
    if (opts.checkOnly) return hasValidClaim;
    if (hasValidClaim) return true;
    cur.at = now;
    if (!cur.buckets.includes(info.bucket)) cur.buckets.push(info.bucket);
    files[info.bucket] = path;
    cur.files = files;
    sessions[sessionId] = cur;
    const kept = Object.fromEntries(Object.entries(sessions).sort((a, b) => a[1].at - b[1].at).slice(-MAX_PICKER_SESSIONS));
    if (!isHeld()) return false;
    writeAtomic(statePath, JSON.stringify({ sessions: kept }, null, 2) + '\n');
    return false;
  });
}

function createHost({ root, env, store, pickerSessionId, tryOn }) {
  const home = (env.USERPROFILE || env.HOME || homedir()).replace(/\\/g, '/').replace(/\/+$/, '');
  const states = new Map();
  const handlers = new Map();
  const toasts = [];
  const asked = [];

  const readPathsByText = new Map();
  const seenNonBackupPaths = new Map();

  const on = (event, filterOrFn, maybeFn) => {
    const fn = typeof filterOrFn === 'function' ? filterOrFn : maybeFn;
    const filter = typeof filterOrFn === 'function' ? undefined : filterOrFn;
    if (!handlers.has(event)) handlers.set(event, []);
    handlers.get(event).push({ filter, fn });
  };

  const $ = {
    plugin: { root },
    env: {
      async get(key) {
        if (Object.hasOwn(env, key)) return env[key];
        const low = Object.keys(env).find((k) => k.toLowerCase() === key.toLowerCase());
        return low ? env[low] : undefined;
      },
    },
    state: {
      async get(atom) {
        const k = `${atom.plugin}.${atom.key}`;
        return { value: states.has(k) ? states.get(k) : undefined, version: 0 };
      },
      async set(atom, value) {
        const k = `${atom.plugin}.${atom.key}`;
        states.set(k, value);
        return { isSet: true };
      },
    },
    store: {
      async get(key, options) {
        return store.get(key, options);
      },
      async set(key, value, options) {
        return store.set(key, value, options);
      },
    },
    fs: {
      async exists(path) {
        return existsSync(path);
      },
      async read(path) {
        const text = readFileSync(path, 'utf8');
        const norm = String(path).replace(/\\/g, '/');
        if (!norm.includes('/.claude/backups/')) {
          const prevText = seenNonBackupPaths.get(norm);
          if (prevText !== undefined && prevText !== text) {
            const prevSet = readPathsByText.get(prevText);
            if (prevSet) {
              prevSet.delete(norm);
              if (prevSet.size === 0) readPathsByText.delete(prevText);
            }
          }
          seenNonBackupPaths.set(norm, text);
          let set = readPathsByText.get(text);
          if (!set) {
            set = new Set();
            readPathsByText.set(text, set);
          }
          set.add(norm);
        }
        return text;
      },
      async write(path, text, options) {
        const exclusive = options && typeof options === 'object' && options.ifVersion === 0;
        const performWrite = () => {
          mkdirSync(dirname(path), { recursive: true });
          if (exclusive) {
            try {
              writeFileSync(path, text, { flag: 'wx', encoding: 'utf8' });
              return { isSet: true };
            } catch (err) {
              if (err?.code === 'EEXIST') return { isSet: false };
              throw err;
            }
          }
          writeFileSync(path, text, 'utf8');
          return { isSet: true };
        };
        if (pickerSessionId) {
          const norm = String(path).replace(/\\/g, '/');
          if (norm.includes('/.claude/backups/')) {
            const set = readPathsByText.get(text);
            const sourcePath = set && set.size > 0 ? set.values().next().value : '';
            const res = writePickerBackupOnce(home, pickerSessionId, path, sourcePath, performWrite);
            if (res?.isSet && sourcePath && set) {
              set.delete(sourcePath);
              if (set.size === 0) readPathsByText.delete(text);
            }
            return res;
          }
        }
        return performWrite();
      },
    },
    process: {
      async run(argv, opts) {
        const cmd = argv?.[0];
        if (!cmd) return { exitCode: 1, stdout: '', stderr: 'Missing command', isStdoutTruncated: false, isStderrTruncated: false };
        if (tryOn && (cmd === 'orca' || /[/\\]orca(?:\.exe)?$/i.test(cmd))) {
          return { exitCode: 1, stdout: '', stderr: 'Skipped Orca during try-on', isStdoutTruncated: false, isStderrTruncated: false };
        }
        const res = spawnSync(cmd, argv.slice(1), {
          encoding: 'utf8',
          env,
          windowsHide: true,
          timeout: opts?.timeoutMs ?? 5_000,
        });
        return {
          exitCode: typeof res.status === 'number' ? res.status : 1,
          stdout: res.stdout || '',
          stderr: res.stderr || (res.error ? String(res.error.message || res.error) : ''),
          isStdoutTruncated: false,
          isStderrTruncated: false,
        };
      },
    },
    clock: {
      sleep(ms) {
        return new Promise((r) => setTimeout(r, ms));
      },
      after() {
        // No background /theme dialog timer in CLI runs.
      },
    },
    config: {
      async set() {
        return {};
      },
    },
    command: {
      async register(cmd) {
        return { command: cmd.name };
      },
      async run() {
        return { text: '', exitCode: 0 };
      },
    },
    ui: {
      async ask(question, options) {
        asked.push(question);
        const yes = options?.options?.[0] ?? 'Change the terminals';
        return yes;
      },
      toast(text) {
        toasts.push(text);
      },
      async open() {
        return { isPlaced: true };
      },
      async close() {},
      async invalidate() {},
      resolve() {
        return {};
      },
    },
  };

  return { $, on, handlers, toasts, asked, home, states };
}

async function detectActiveSlug(home, themeMod) {
  try {
    const settingsRaw = readFileSync(join(home, '.claude', 'settings.json'), 'utf8');
    const pref = JSON.parse(settingsRaw)?.theme;
    if (pref !== themeMod.LIVE_PREFERENCE) {
      const slug = themeMod.slugOfPreference(pref);
      return slug && themeMod.findTheme(slug) ? slug : '';
    }
    const liveRaw = readFileSync(join(home, '.claude', 'themes', `${themeMod.LIVE_SLUG}.json`), 'utf8');
    const slug = themeMod.slugOfLiveTheme(liveRaw);
    return slug && themeMod.findTheme(slug) ? slug : '';
  } catch {
    return '';
  }
}

function readFavorites(store) {
  const raw = store.get('favorites');
  if (!Array.isArray(raw)) return [];
  return raw.filter((s) => typeof s === 'string');
}

export function parseCliArgs(argv) {
  const rest = [];
  let fontFlag;
  let tryOn = false;
  let pickerSession = '';
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') json = true;
    else if (a === '--try-on') tryOn = true;
    else if (a === '--font' && (argv[i + 1] === 'on' || argv[i + 1] === 'off')) {
      fontFlag = argv[++i] === 'on';
    } else if (a === '--font' || a === '--font=on') fontFlag = true;
    else if (a === '--no-font' || a === '--font=off') fontFlag = false; else if (a === '--picker-session') {
      const val = argv[++i];
      if (!val || !/^[a-zA-Z0-9_-]{1,64}$/.test(val)) throw new Error('Invalid --picker-session');
      pickerSession = val;
    } else if (a.startsWith('--picker-session=')) {
      const val = a.slice('--picker-session='.length);
      if (!val || !/^[a-zA-Z0-9_-]{1,64}$/.test(val)) throw new Error('Invalid --picker-session');
      pickerSession = val;
    } else {
      rest.push(a);
    }
  }
  return { rest, fontFlag, tryOn, pickerSession, json };
}

export async function runThemmeyCli(argv, opts = {}) {
  const env = opts.env ? { ...opts.env } : { ...process.env };
  const root = opts.root || resolveThemmeyRoot(env);
  const { theme: themeMod, gallery: galleryMod, reg: regMod } = await loadThemmeyModules(root);
  const { rest, fontFlag, tryOn, pickerSession, json } = parseCliArgs(argv);
  const home = (env.USERPROFILE || env.HOME || homedir()).replace(/\\/g, '/').replace(/\/+$/, '');
  const store = opts.store || createCliStore(home, opts.storePath);

  const sub = (rest[0] || (fontFlag !== undefined ? 'apply' : 'state')).toLowerCase();
  const listAll = themeMod.ordered();
  const activeSlug = await detectActiveSlug(home, themeMod);

  if (sub === 'state' || sub === 'status') {
    const favorites = readFavorites(store);
    const windowsFont = store.get('windowsFont') === true;
    const current = themeMod.findTheme(activeSlug) ?? themeMod.DEFAULT_THEME;
    return {
      ok: true,
      action: 'state',
      active: activeSlug,
      current: current.slug,
      label: current.label,
      dark: current.dark,
      windows: Boolean(current.windows),
      windowsFont,
      favorites,
      total: listAll.length,
      counts: {
        dark: listAll.filter((t) => t.dark).length,
        light: listAll.filter((t) => !t.dark).length,
        windows: listAll.filter((t) => Boolean(t.windows)).length,
        favorites: favorites.length,
      },
      json,
    };
  }

  if (sub === 'list') {
    const favorites = readFavorites(store);
    const arg = rest.slice(1).join(' ').trim();
    const low = arg.toLowerCase();
    let matches;
    let section = 'all';
    if (low === 'dark' || low === 'light' || low === 'windows' || low === 'favorites' || low === 'fav') {
      section = low === 'fav' ? 'favorites' : low;
      matches = galleryMod.themesIn(listAll, section, favorites);
    } else if (arg) {
      const needle = arg.toLowerCase();
      matches = listAll.filter((t) => t.name.toLowerCase().includes(needle) || t.slug.toLowerCase().includes(needle) || t.label.toLowerCase().includes(needle));
    } else {
      matches = listAll;
    }
    return {
      ok: true,
      action: 'list',
      section,
      query: arg,
      current: activeSlug || themeMod.DEFAULT_THEME.slug,
      windowsFont: store.get('windowsFont') === true,
      favorites,
      themes: matches.map((t) => ({ slug: t.slug, label: t.label, dark: t.dark, windows: Boolean(t.windows) })),
      json,
    };
  }

  if (sub === 'fav' || sub === 'favorite' || sub === 'favorites') {
    const targetQuery = rest.slice(1).join(' ').trim();
    const targetTheme = targetQuery ? themeMod.findTheme(targetQuery) : (themeMod.findTheme(activeSlug) ?? themeMod.DEFAULT_THEME);
    if (!targetTheme) {
      return { ok: false, action: 'fav', error: `No theme matches "${targetQuery}".`, json };
    }
    let updatedFavs = [];
    let saved = false;
    for (let i = 0; i < 8; i++) {
      const cur = store.get('favorites', { isVersioned: true });
      const prevList = Array.isArray(cur.value) ? cur.value.filter((s) => typeof s === 'string') : [];
      updatedFavs = galleryMod.toggleFavorite(prevList, targetTheme.slug);
      const res = store.set('favorites', updatedFavs, { ifVersion: cur.version });
      if (res.isSet) {
        saved = true;
        break;
      }
    }
    if (!saved) {
      return { ok: false, action: 'fav', error: 'Could not update favorites (concurrent write contention).', json };
    }
    return {
      ok: true,
      action: 'fav',
      slug: targetTheme.slug,
      label: targetTheme.label,
      isFavorite: updatedFavs.includes(targetTheme.slug),
      favorites: updatedFavs,
      json,
    };
  }

  let commandArgs = '';
  let resolvedTheme;
  if (sub === 'random') {
    const favorites = readFavorites(store);
    const secArg = (rest[1] || '').toLowerCase();
    const pool = secArg === 'dark' || secArg === 'light' || secArg === 'windows' || secArg === 'favorites' || secArg === 'fav'
      ? galleryMod.themesIn(listAll, secArg === 'fav' ? 'favorites' : secArg, favorites)
      : listAll;
    if (!pool.length) {
      return { ok: false, action: 'random', error: `No themes in "${secArg}" yet.`, json };
    }
    const candidates = pool.length > 1 && activeSlug ? pool.filter((t) => t.slug !== activeSlug) : pool;
    resolvedTheme = candidates[Math.floor(Math.random() * candidates.length)] ?? pool[0];
    commandArgs = resolvedTheme.slug;
  } else if (sub === 'font') {
    const mode = (rest[1] || '').toLowerCase();
    const curFont = store.get('windowsFont') === true;
    const nextFont = mode === 'on' || mode === 'true' ? true : mode === 'off' || mode === 'false' ? false : !curFont;
    commandArgs = nextFont ? '--font' : '--no-font';
  } else if (sub === 'apply') {
    const q = rest.slice(1).join(' ').trim();
    if (!q && fontFlag === undefined) {
      return { ok: false, action: 'apply', error: 'Missing theme query.', json };
    }
    if (q) {
      resolvedTheme = themeMod.findTheme(q);
      if (!resolvedTheme) return { ok: false, action: 'apply', error: `No theme matches "${q}".`, json };
      commandArgs = resolvedTheme.slug;
    }
  } else {
    const q = rest.join(' ').trim();
    if (q) {
      resolvedTheme = themeMod.findTheme(q);
      if (!resolvedTheme) return { ok: false, action: 'apply', error: `No theme matches "${q}".`, json };
      commandArgs = resolvedTheme.slug;
    }
  }

  if (fontFlag !== undefined) {
    commandArgs = [commandArgs, fontFlag ? '--font' : '--no-font'].filter(Boolean).join(' ');
  }
  if (!commandArgs) {
    return { ok: false, action: 'apply', error: 'Nothing to apply.', json };
  }

  const host = createHost({ root, env, store, pickerSessionId: pickerSession, tryOn });
  regMod.register(host.on);

  for (const h of host.handlers.get('session.start') || []) {
    await h.fn(host.$, { cwd: home, surface: 'terminal', isInteractive: true }, async () => ({ cwd: home }));
  }

  const cmdHandler = (host.handlers.get('command.run') || []).find((h) => h.filter?.command === 'themmey');
  if (!cmdHandler) throw new Error('command.run handler missing');
  const cmdRes = await cmdHandler.fn(host.$, {
    command: 'themmey',
    args: commandArgs,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 160 },
  });

  const finalSlug = await detectActiveSlug(home, themeMod);
  const finalTheme = resolvedTheme || themeMod.findTheme(finalSlug) || themeMod.DEFAULT_THEME;
  return {
    ok: !(cmdRes?.exitCode && cmdRes.exitCode !== 0),
    action: sub === 'font' ? 'font' : 'apply',
    slug: finalTheme.slug,
    label: finalTheme.label,
    dark: finalTheme.dark,
    windows: Boolean(finalTheme.windows),
    windowsFont: store.get('windowsFont') === true,
    favorites: readFavorites(store),
    tryOn,
    message: String(cmdRes?.text || ''),
    toast: host.toasts.at(-1) || '',
    json,
  };
}

async function main() {
  const res = await runThemmeyCli(process.argv.slice(2));
  if (res.json || process.argv.includes('--json')) {
    process.stdout.write(JSON.stringify(res) + '\n');
  } else if (!res.ok) {
    process.stderr.write((res.error || res.message || 'Command failed') + '\n');
  } else {
    process.stdout.write((res.message || JSON.stringify(res)) + '\n');
  }
  if (!res.ok) process.exitCode = 1;
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)).toLowerCase() === resolve(process.argv[1]).toLowerCase()) {
  main().catch((err) => {
    process.stderr.write(String(err?.stack || err) + '\n');
    process.exit(1);
  });
}
