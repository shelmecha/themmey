#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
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
export const FONT_PROMPT_MAX = 8;
export const FONT_PROMPT_TTL_MS = 60_000;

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

function hasFreshCompiledRuntime(root) {
  const compiledDir = join(root, 'compiled');
  const pairs = [
    ['claude-code.mjs', null],
    ['themes.mjs', join(root, 'hooks', 'themes.ts')],
    ['theme.mjs', join(root, 'hooks', 'theme.ts')],
    ['fonts.mjs', join(root, 'hooks', 'fonts.ts')],
    ['gallery.mjs', join(root, 'hooks', 'gallery.ts')],
    ['labels.mjs', join(root, 'hooks', 'labels.ts')],
    ['updates.mjs', join(root, 'hooks', 'updates.ts')],
    ['register.mjs', join(root, 'hooks', 'register.tsx')],
  ];
  for (const [compiledName, srcPath] of pairs) {
    const outPath = join(compiledDir, compiledName);
    if (!existsSync(outPath)) return false;
    if (srcPath && existsSync(srcPath)) {
      try {
        if (statSync(outPath).mtimeMs < statSync(srcPath).mtimeMs) return false;
      } catch {
        return false;
      }
    }
  }
  return true;
}

async function loadThemmeyModules(root) {
  let cached = moduleCache.get(root);
  if (!cached) {
    const regRaw = readFileSync(join(root, 'hooks', 'register.tsx'), 'utf8');
    const supportsSkipFontPrompt = regRaw.includes('--skip-font-prompt');
    const supportsTryOn = regRaw.includes('--try-on');
    const supportsRestore = regRaw.includes('--restore');
    if (hasFreshCompiledRuntime(root)) {
      const cdir = join(root, 'compiled');
      cached = Promise.all([
        import(pathToFileURL(join(cdir, 'theme.mjs')).href),
        import(pathToFileURL(join(cdir, 'fonts.mjs')).href),
        import(pathToFileURL(join(cdir, 'gallery.mjs')).href),
        import(pathToFileURL(join(cdir, 'register.mjs')).href),
      ]).then(([theme, fonts, gallery, reg]) => ({
        theme,
        fonts,
        gallery,
        reg,
        supportsSkipFontPrompt,
        supportsTryOn,
        supportsRestore,
      }));
    } else {
      ensureTsHooks();
      cached = Promise.all([
        import(pathToFileURL(join(root, 'hooks', 'theme.ts')).href),
        import(pathToFileURL(join(root, 'hooks', 'fonts.ts')).href),
        import(pathToFileURL(join(root, 'hooks', 'gallery.ts')).href),
        import(pathToFileURL(join(root, 'hooks', 'register.tsx')).href),
      ]).then(([theme, fonts, gallery, reg]) => ({
        theme,
        fonts,
        gallery,
        reg,
        supportsSkipFontPrompt,
        supportsTryOn,
        supportsRestore,
      }));
    }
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

// Windows briefly refuses renames onto a file that antivirus, the indexer or a reader holds open.
function renameWithRetry(from, to, beforeAttempt) {
  for (let attempt = 0; ; attempt++) {
    if (typeof beforeAttempt === 'function' && beforeAttempt() === false) {
      throw Object.assign(new Error('CAS conflict before atomic replace'), { code: 'THEMMEY_CAS_CONFLICT' });
    }
    try {
      renameSync(from, to);
      return;
    } catch (err) {
      if (attempt >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(err?.code)) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * (attempt + 1));
    }
  }
}

function writeAtomic(filePath, text) {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  try {
    writeFileSync(tmp, text, 'utf8');
    renameWithRetry(tmp, filePath);
  } catch {
    try { unlinkSync(tmp); } catch {}
    writeFileSync(filePath, text, 'utf8');
  }
}

// Strict atomic publisher for files watched live by agy (`themes/*.json`, `settings.json`).
// Always stages full bytes to a non-.json sibling temp file first, re-checks `beforeReplace`
// immediately before every publish attempt (shrinking both staging-window and retry-window CAS
// races), uses no-clobber linkSync on creation (`createOnly`), and fails safely without fallback.
export function writeWatchedAtomic(filePath, text, opts = {}) {
  const createOnly = Boolean(opts.createOnly);
  const beforeReplace = typeof opts.beforeReplace === 'function' ? opts.beforeReplace : null;
  const fsOps = opts.fsOps || { mkdirSync, writeFileSync, linkSync, renameSync: renameWithRetry, unlinkSync };
  const useCustomRename = Boolean(opts.fsOps && opts.fsOps.renameSync);
  fsOps.mkdirSync(dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    fsOps.writeFileSync(tmp, text, 'utf8');
    if (createOnly) {
      if (beforeReplace && beforeReplace() === false) {
        throw Object.assign(new Error('CAS conflict before atomic create'), { code: 'THEMMEY_CAS_CONFLICT' });
      }
      fsOps.linkSync(tmp, filePath);
    } else if (useCustomRename) {
      for (let attempt = 0; ; attempt++) {
        if (beforeReplace && beforeReplace() === false) {
          throw Object.assign(new Error('CAS conflict before atomic replace'), { code: 'THEMMEY_CAS_CONFLICT' });
        }
        try {
          fsOps.renameSync(tmp, filePath);
          break;
        } catch (err) {
          if (attempt >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(err?.code)) throw err;
        }
      }
    } else {
      fsOps.renameSync(tmp, filePath, beforeReplace);
    }
  } catch (err) {
    try { fsOps.unlinkSync(tmp); } catch {}
    throw err;
  }
  if (createOnly) {
    try { fsOps.unlinkSync(tmp); } catch {}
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

/** Seeds favorites, windowsFont & fontPromptDontAsk read-only from Claude plugin store files (never writes back to plugins/store). */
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
      if (typeof parsed.fontPromptDontAsk === 'boolean') {
        seed.fontPromptDontAsk = parsed.fontPromptDontAsk;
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
  const base = norm.slice(norm.lastIndexOf('/') + 1);
  if (!sessionId || !norm.includes('/.claude/backups/') || base.includes('.retry.')) return null;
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

export function pendingFontPromptsPath(home) {
  return join(home, '.claude', 'themmey', 'pending-font-prompts.json');
}

function prunePendingPrompts(rawList, now = Date.now()) {
  if (!Array.isArray(rawList)) return [];
  return rawList.filter(
    (entry) =>
      entry &&
      typeof entry === 'object' &&
      typeof entry.id === 'string' &&
      entry.id.length > 0 &&
      typeof entry.slug === 'string' &&
      entry.slug.length > 0 &&
      typeof entry.createdAt === 'number' &&
      Number.isFinite(entry.createdAt) &&
      now - entry.createdAt < FONT_PROMPT_TTL_MS,
  );
}

export function peekPendingFontPrompt(home, now = Date.now()) {
  const queuePath = pendingFontPromptsPath(home);
  if (!existsSync(queuePath)) return null;
  const raw = readJsonObj(queuePath);
  const valid = prunePendingPrompts(raw.prompts, now);
  return valid[0] ?? null;
}

export function hasPendingFontPrompt(home, id, now = Date.now()) {
  const queuePath = pendingFontPromptsPath(home);
  if (!existsSync(queuePath)) return false;
  const raw = readJsonObj(queuePath);
  const valid = prunePendingPrompts(raw.prompts, now);
  return valid.some((entry) => entry.id === id);
}

export function enqueuePendingFontPrompt(home, entry, now = Date.now()) {
  const queuePath = pendingFontPromptsPath(home);
  const lockDir = `${queuePath}.lock`;
  return withFileLock(lockDir, (isHeld) => {
    if (!isHeld()) return { ok: false, reason: 'lock-lost' };
    const raw = existsSync(queuePath) ? readJsonObj(queuePath) : {};
    const prompts = prunePendingPrompts(raw.prompts, now);
    if (prompts.length >= FONT_PROMPT_MAX) {
      return { ok: false, reason: 'queue-full', count: prompts.length };
    }
    const id = (typeof entry?.id === 'string' && entry.id) || `fp-${now}-${Math.random().toString(36).slice(2, 8)}`;
    const item = {
      id,
      slug: String(entry.slug),
      label: String(entry.label || entry.slug),
      targetFont: String(entry.targetFont || ''),
      targetFontId: String(entry.targetFontId || ''),
      fallbackFont: String(entry.fallbackFont || ''),
      createdAt: typeof entry?.createdAt === 'number' ? entry.createdAt : now,
    };
    prompts.push(item);
    if (!isHeld()) return { ok: false, reason: 'lock-lost' };
    writeAtomic(queuePath, JSON.stringify({ prompts }, null, 2) + '\n');
    return { ok: true, id, entry: item, count: prompts.length };
  });
}

export function removePendingFontPrompt(home, id, now = Date.now()) {
  const queuePath = pendingFontPromptsPath(home);
  const lockDir = `${queuePath}.lock`;
  return withFileLock(lockDir, (isHeld) => {
    if (!isHeld()) return { ok: false, removed: false, nextPrompt: null, remainingCount: 0 };
    const raw = existsSync(queuePath) ? readJsonObj(queuePath) : {};
    const pruned = prunePendingPrompts(raw.prompts, now);
    const remaining = pruned.filter((p) => p.id !== id);
    const removed = remaining.length < pruned.length;
    if (!isHeld()) return { ok: false, removed: false, nextPrompt: null, remainingCount: pruned.length };
    writeAtomic(queuePath, JSON.stringify({ prompts: remaining }, null, 2) + '\n');
    return {
      ok: true,
      removed,
      nextPrompt: remaining[0] ?? null,
      remainingCount: remaining.length,
    };
  });
}

function createHost({ root, env, store, pickerSessionId, tryOn, skipFontPrompt, herdrPreview, processRun }) {
  const home = (env.USERPROFILE || env.HOME || homedir()).replace(/\\/g, '/').replace(/\/+$/, '');
  const states = new Map();
  const handlers = new Map();
  const toasts = [];
  const asked = [];

  const readPathsByText = new Map();
  const seenNonBackupPaths = new Map();
  const fileVersions = new Map();
  const lastStatSig = new Map();

  const normKey = (p) => {
    const clean = resolve(String(p)).replace(/\\/g, '/');
    return process.platform === 'win32' ? clean.toLowerCase() : clean;
  };
  const getFileVersion = (p) => {
    if (!existsSync(p)) return 0;
    const st = statSync(p);
    const sig = `${st.mtimeMs}:${st.size}:${st.ino}`;
    const k = normKey(p);
    if (lastStatSig.get(k) !== sig || !fileVersions.has(k)) {
      const next = (fileVersions.get(k) ?? 0) + 1;
      lastStatSig.set(k, sig);
      fileVersions.set(k, next);
    }
    return fileVersions.get(k);
  };
  const bumpFileVersion = (p) => {
    const k = normKey(p);
    const next = (fileVersions.get(k) ?? 0) + 1;
    fileVersions.set(k, next);
    if (existsSync(p)) {
      const st = statSync(p);
      lastStatSig.set(k, `${st.mtimeMs}:${st.size}:${st.ino}`);
    }
    return next;
  };
  const clearFileVersion = (p) => {
    const k = normKey(p);
    fileVersions.delete(k);
    lastStatSig.delete(k);
  };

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
        const res = store.get(key, options);
        if (key === 'windowsFont') {
          if (options && typeof options === 'object' && options.isVersioned) {
            return { value: res.value !== false, version: res.version };
          }
          return res !== false;
        }
        if (key === 'fontPromptDontAsk' && (tryOn || skipFontPrompt)) {
          if (options && typeof options === 'object' && options.isVersioned) {
            return { value: true, version: res.version };
          }
          return true;
        }
        return res;
      },
      async set(key, value, options) {
        return store.set(key, value, options);
      },
    },
    fs: {
      async exists(path) {
        return existsSync(path);
      },
      async stat(path) {
        if (!existsSync(path)) {
          throw Object.assign(new Error(`ENOENT: no such file or directory, stat '${path}'`), { code: 'ENOENT' });
        }
        const st = statSync(path);
        const version = getFileVersion(path);
        return {
          version,
          size: st.size,
          mtimeMs: st.mtimeMs,
          isFile: st.isFile(),
          isDirectory: st.isDirectory(),
        };
      },
      async list(dir) {
        return readdirSync(dir, { withFileTypes: true }).map((d) => ({
          name: d.name,
          isFile: d.isFile(),
          isDirectory: d.isDirectory(),
        }));
      },
      async copy(src, dst) {
        mkdirSync(dirname(dst), { recursive: true });
        copyFileSync(src, dst);
        bumpFileVersion(dst);
      },
      async rename(src, dst) {
        mkdirSync(dirname(dst), { recursive: true });
        renameSync(src, dst);
        clearFileVersion(src);
        bumpFileVersion(dst);
      },
      async remove(path, opts) {
        if (opts && typeof opts === 'object' && opts.ifVersion !== undefined) {
          if (!existsSync(path)) return { isDeleted: false };
          const curVer = getFileVersion(path);
          if (curVer !== opts.ifVersion) return { isDeleted: false };
        }
        if (!existsSync(path)) {
          throw Object.assign(new Error(`ENOENT: no such file or directory, unlink '${path}'`), { code: 'ENOENT' });
        }
        const st = statSync(path);
        if (st.isDirectory()) {
          rmSync(path, { recursive: true, force: false });
        } else {
          unlinkSync(path);
        }
        clearFileVersion(path);
        return { isDeleted: true };
      },
      async read(path, opts) {
        if (opts && typeof opts === 'object' && opts.as === 'bytes') {
          return { base64: readFileSync(path).toString('base64') };
        }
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
      async write(path, data, options) {
        const isBytes = Boolean(data && typeof data === 'object' && typeof data.base64 === 'string');
        const payload = isBytes ? Buffer.from(data.base64, 'base64') : String(data);
        const hasIfVersion = Boolean(options && typeof options === 'object' && options.ifVersion !== undefined);
        const targetVer = hasIfVersion ? options.ifVersion : undefined;
        const performWrite = () => {
          mkdirSync(dirname(path), { recursive: true });
          const normWrite = String(path).replace(/\\/g, '/');
          const isAgyWatched = !isBytes && /\/\.gemini\/antigravity-cli\/(?:themes\/[^/]+\.json|settings\.json)$/i.test(normWrite);
          if (hasIfVersion) {
            if (targetVer === 0) {
              try {
                if (isAgyWatched) {
                  writeWatchedAtomic(path, payload, { createOnly: true });
                } else {
                  writeFileSync(path, payload, isBytes ? { flag: 'wx' } : { flag: 'wx', encoding: 'utf8' });
                }
                const version = bumpFileVersion(path);
                return { isSet: true, version };
              } catch (err) {
                if (err?.code === 'EEXIST') return { isSet: false, version: getFileVersion(path) };
                throw err;
              }
            }
            const curVer = getFileVersion(path);
            if (curVer !== targetVer) {
              return { isSet: false, version: curVer };
            }
          }
          if (isAgyWatched) {
            try {
              writeWatchedAtomic(path, payload, {
                createOnly: false,
                beforeReplace: hasIfVersion ? () => getFileVersion(path) === targetVer : undefined,
              });
            } catch (err) {
              if (err?.code === 'THEMMEY_CAS_CONFLICT') {
                return { isSet: false, version: getFileVersion(path) };
              }
              throw err;
            }
          } else if (!isBytes && (herdrPreview || path === `${home}/.claude/themmey/retro-state.json`)) {
            writeAtomic(path, payload);
          } else {
            writeFileSync(path, payload, isBytes ? undefined : 'utf8');
          }
          const version = bumpFileVersion(path);
          return { isSet: true, version };
        };
        if (pickerSessionId && !isBytes) {
          const norm = String(path).replace(/\\/g, '/');
          if (norm.includes('/.claude/backups/')) {
            const text = String(data);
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
        if (typeof processRun === 'function') {
          const override = await processRun(argv, opts);
          if (override !== undefined) return override;
        }
        const cmd = argv?.[0];
        if (!cmd) return { exitCode: 1, stdout: '', stderr: 'Missing command', isStdoutTruncated: false, isStderrTruncated: false };
        if (
          tryOn &&
          (cmd === 'orca' ||
            /[/\\]orca(?:\.exe)?$/i.test(cmd) ||
            (cmd === 'node' && argv.slice(1).some((a) => /(?:^|[/\\])sync-orca\.mjs$/i.test(String(a)))))
        ) {
          return { exitCode: 1, stdout: '', stderr: 'Skipped Orca during try-on', isStdoutTruncated: false, isStderrTruncated: false };
        }
        return await new Promise((resolveRun) => {
          let stdout = '';
          let stderr = '';
          let settled = false;
          let timedOut = false;
          const finish = (exitCode, extraErr = '') => {
            if (settled) return;
            settled = true;
            if (timer) clearTimeout(timer);
            resolveRun({
              exitCode,
              stdout,
              stderr: stderr || extraErr,
              isStdoutTruncated: false,
              isStderrTruncated: false,
            });
          };
          let child;
          try {
            child = spawn(cmd, argv.slice(1), {
              env,
              windowsHide: true,
              stdio: ['ignore', 'pipe', 'pipe'],
            });
          } catch (err) {
            finish(1, String(err?.message || err));
            return;
          }
          const timeoutMs = opts?.timeoutMs ?? 5_000;
          const timer = timeoutMs > 0
            ? setTimeout(() => {
                timedOut = true;
                try { child.kill(); } catch {}
                finish(1, `Command timed out after ${timeoutMs}ms`);
              }, timeoutMs)
            : null;
          if (child.stdout) {
            child.stdout.setEncoding('utf8');
            child.stdout.on('data', (chunk) => { stdout += chunk; });
          }
          if (child.stderr) {
            child.stderr.setEncoding('utf8');
            child.stderr.on('data', (chunk) => { stderr += chunk; });
          }
          child.on('error', (err) => {
            finish(1, String(err?.message || err));
          });
          child.on('close', (code) => {
            finish(timedOut ? 1 : (typeof code === 'number' ? code : 1));
          });
        });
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
        const optsList = Array.isArray(options?.options) ? options.options : [];
        if (options?.header === 'Retro Font' || optsList.some((o) => /^Install /i.test(String(o)))) {
          return optsList.find((o) => /^Skip\b/i.test(String(o))) ?? optsList[2] ?? 'Skip this time (use fallback)';
        }
        return optsList[0] ?? 'Change the terminals';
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

function setStoreKey(store, key, value) {
  for (let i = 0; i < 8; i++) {
    const cur = store.get(key, { isVersioned: true });
    const res = store.set(key, value, { ifVersion: cur.version });
    if (res.isSet) return true;
  }
  return false;
}

export function parseCliArgs(argv) {
  const rest = [];
  let fontFlag;
  let tryOn = false;
  let restore = false;
  let herdrPreview = false;
  let skipFontPrompt = false;
  let pickerSession = '';
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') json = true;
    else if (a === '--try-on') tryOn = true;
    else if (a === '--restore') restore = true;
    else if (a === '--herdr-preview') herdrPreview = true;
    else if (a === '--skip-font-prompt') skipFontPrompt = true;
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
  return { rest, fontFlag, tryOn, restore, herdrPreview, skipFontPrompt, pickerSession, json };
}

export async function resolveThemeMatch(query, opts = {}) {
  const env = opts.env ? { ...opts.env } : { ...process.env };
  const root = opts.root || resolveThemmeyRoot(env);
  const { theme: themeMod } = await loadThemmeyModules(root);
  const t = themeMod.findTheme(query);
  if (!t) return null;
  return {
    slug: t.slug,
    label: t.label,
    dark: Boolean(t.dark),
    os: themeMod.themeOs(t) ?? null,
    windows: Boolean(t.windows),
  };
}

async function runCommandViaHost({ root, env, store, regMod, home, commandArgs, pickerSession, tryOn, skipFontPrompt, processRun }) {
  const host = createHost({ root, env, store, pickerSessionId: pickerSession, tryOn, skipFontPrompt, processRun });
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
  return { host, cmdRes };
}

async function applyHerdrPreviewFast({ root, env, home, theme, windowsFont, themeMod, fontsMod, regMod, store }) {
  const norm = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
  const local = norm(env.LOCALAPPDATA || '');
  const appData = norm(env.APPDATA || '');
  const xdgConfig = norm(env.XDG_CONFIG_HOME || `${home}/.config`);
  const herdrAppHome = norm(env.HERDR_APP_HOME || '');
  const userProfile = norm(env.USERPROFILE || '');
  const homeEnv = norm(env.HOME || '');

  const host = createHost({ root, env, store, tryOn: true, skipFontPrompt: true, herdrPreview: true });
  let wantRetroFont;
  if (themeMod.isOsTheme(theme) && windowsFont) {
    const dirs = await fontsMod.resolveFontDirs(host.$, home);
    const inv = await fontsMod.detectFontInventory(host.$, dirs, false);
    wantRetroFont = themeMod.retroFontOf(theme, inv);
  }

  const herdrDirs = [...new Set([
    ...(herdrAppHome ? [herdrAppHome] : []),
    `${xdgConfig}/herdr-app`,
    `${home}/.config/herdr-app`,
    ...(userProfile ? [`${userProfile}/.config/herdr-app`] : []),
    ...(homeEnv ? [`${homeEnv}/.config/herdr-app`] : []),
  ])].filter((dir) => existsSync(dir));

  let shimInstalled = Boolean(local && existsSync(`${local}/Programs/herdr-app/dwrite.dll`));
  if (!shimInstalled && (local || appData)) {
    const pathEnv = env.PATH || env.Path || '';
    for (const rawDir of pathEnv.split(';')) {
      const binDir = norm(rawDir.trim().replace(/^"|"$/g, ''));
      if (binDir && existsSync(`${binDir}/herdr-app.exe`) && existsSync(`${binDir}/dwrite.dll`)) {
        shimInstalled = true;
        break;
      }
    }
  }

  const retroPath = `${home}/.claude/themmey/retro-state.json`;
  // A preview can be interrupted between any two files. Share the apply lock and
  // record both the old and intended values before enabling or releasing OS styling.
  await regMod.withRetroState(host.$, retroPath, async ({ state, save, assertHeld, readProtected, fencedWrite }) => {
    const read = (path) => readProtected(path, async () => existsSync(path) ? readFileSync(path, 'utf8') : undefined);
    const write = async (path, before, after, absentText) => {
      if (after === undefined || before === after) return;
      await assertHeld();
      const wrote = await fencedWrite(path, after, { hadBaseline: true, baselineText: before, absentText });
      if (!wrote) throw new Error('Herdr preview write was interrupted');
    };
    const saveSlot = async (path, slot) => {
      if (JSON.stringify(state.herdr?.[path]) === JSON.stringify(slot)) return;
      const herdr = { ...state.herdr };
      if (slot) herdr[path] = slot;
      else delete herdr[path];
      if (Object.keys(herdr).length) state.herdr = herdr;
      else delete state.herdr;
      await save(state);
    };

    let wtPointSize;
    if (local && wantRetroFont) {
      const wtCandidates = [
        'Packages/Microsoft.WindowsTerminal_8wekyb3d8bbwe/LocalState/settings.json',
        'Packages/Microsoft.WindowsTerminalPreview_8wekyb3d8bbwe/LocalState/settings.json',
        'Microsoft/Windows Terminal/settings.json',
      ];
      const wtProfileId = env.WT_PROFILE_ID;
      for (const rel of wtCandidates) {
        const wtPath = `${local}/${rel}`;
        if (!existsSync(wtPath)) continue;
        try {
          const wtText = readFileSync(wtPath, 'utf8');
          const sz = themeMod.extractWtActiveFontSize(wtText, wtProfileId, state.wt?.[wtPath]);
          if (sz !== undefined) {
            wtPointSize = sz;
            break;
          }
        } catch {}
      }
    }

    for (const dir of herdrDirs) {
      const settingsPath = `${dir}/settings.json`;
      const renderPath = `${dir}/render.json`;
      const themePath = `${dir}/themes/${themeMod.HERDR_THEME}.json`;
      const oldSettings = await read(settingsPath);
      const oldRender = await read(renderPath);
      const prev = state.herdr?.[settingsPath];
      const base = themeMod.updateHerdrSettings(oldSettings, theme);
      const fonts = themeMod.updateHerdrFonts(base, wantRetroFont, prev, { wtPointSize, themeSlug: theme.slug });
      const next = { ...fonts.state };
      let nextRender = oldRender;
      if (shimInstalled || oldRender !== undefined || prev?.antialiasingMode || prev?.renderFont) {
        const renderPref = themeMod.normalizeHerdrRenderMode(store.get('herdrRender')) ?? 'auto';
        const want = themeMod.herdrRenderTarget(theme, wantRetroFont, shimInstalled, renderPref);
        const render = themeMod.updateHerdrRender(oldRender, want, prev, Boolean(fonts.state.font?.userOwned));
        if (render.antialiasingMode) next.antialiasingMode = render.antialiasingMode;
        if (render.renderFont) next.renderFont = render.renderFont;
        nextRender = render.text;
      }

      const finalSlot = Object.keys(next).length ? next : undefined;
      await saveSlot(settingsPath, themeMod.mergeRestoring(prev, finalSlot));
      const defaultRender = themeMod.DEFAULT_HERDR_RENDER;
      await write(renderPath, oldRender, nextRender, defaultRender);
      try {
        await write(settingsPath, oldSettings, fonts.text, '{}\n');
      } catch (error) {
        // Restore the old renderer if settings failed and nobody else has changed it.
        // The staged record remains recoverable even if this rollback fails.
        if (nextRender !== oldRender && await read(renderPath) === nextRender) {
          await write(renderPath, nextRender, oldRender ?? defaultRender, defaultRender);
        }
        throw error;
      }
      await write(themePath, await read(themePath), themeMod.toHerdrTheme(theme), '{}\n');
      await saveSlot(settingsPath, finalSlot);
    }

    const liveDir = `${home}/.claude/themes`;
    if (existsSync(liveDir)) {
      const livePath = `${liveDir}/${themeMod.LIVE_SLUG}.json`;
      await write(livePath, await read(livePath), JSON.stringify(themeMod.toLiveTheme(theme), null, 2) + '\n', '{}\n');
    }

    // The Antigravity CLI reloads its theme file at once, so its text follows the highlight too. A preview only
    // refreshes files that Themmey already made: the first setup and settings.json belong to a kept theme.
    const agyThemePath = `${home}/.gemini/antigravity-cli/themes/${themeMod.AGY_THEME_NAME}.json`;
    const oldAgyTheme = await read(agyThemePath);
    if (oldAgyTheme !== undefined && themeMod.isThemmeyAgyTheme(oldAgyTheme)) {
      await write(agyThemePath, oldAgyTheme, themeMod.formatAgyTheme(theme, themeMod.AGY_THEME_NAME), '{}\n');
    }
    const agyColorsPath = `${home}/.claude/themmey/agy-colors.json`;
    const oldAgyColors = await read(agyColorsPath);
    if (oldAgyColors !== undefined) {
      await write(agyColorsPath, oldAgyColors, JSON.stringify(themeMod.toAgyColors(theme), null, 2) + '\n', '{}\n');
    }
  });
}

export async function runThemmeyCli(argv, opts = {}) {
  const env = opts.env ? { ...opts.env } : { ...process.env };
  const root = opts.root || resolveThemmeyRoot(env);
  const { theme: themeMod, fonts: fontsMod, gallery: galleryMod, reg: regMod, supportsSkipFontPrompt, supportsTryOn, supportsRestore } = await loadThemmeyModules(root);
  const { rest, fontFlag, tryOn, restore, herdrPreview, skipFontPrompt, pickerSession, json } = parseCliArgs(argv);
  const home = (env.USERPROFILE || env.HOME || homedir()).replace(/\\/g, '/').replace(/\/+$/, '');
  const store = opts.store || createCliStore(home, opts.storePath);

  const sub = (rest[0] || (fontFlag !== undefined ? 'apply' : 'state')).toLowerCase();
  const listAll = themeMod.ordered();
  const activeSlug = await detectActiveSlug(home, themeMod);

  if (sub === 'state' || sub === 'status') {
    const favorites = readFavorites(store);
    const windowsFont = store.get('windowsFont') !== false;
    const herdrRender = themeMod.normalizeHerdrRenderMode(store.get('herdrRender')) ?? 'auto';
    const fontPromptDontAsk = store.get('fontPromptDontAsk') === true;
    const host = createHost({ root, env, store });
    const dirs = await fontsMod.resolveFontDirs(host.$, home);
    const inventory = await fontsMod.detectFontInventory(host.$, dirs, true);
    const fontStatuses = {};
    for (const t of listAll) {
      if (!themeMod.isOsTheme(t)) continue;
      const resolved = fontsMod.resolveThemeFontStatus(t, inventory);
      fontStatuses[t.slug] = {
        status: resolved.status,
        targetFont: resolved.targetFont,
        targetFontId: resolved.targetFontId,
        fallbackFont: resolved.activeFallback.face,
        ...(resolved.installedFace ? { installedFace: resolved.installedFace } : {}),
      };
    }
    const pendingFontPrompt = peekPendingFontPrompt(home);
    const current = themeMod.findTheme(activeSlug) ?? themeMod.DEFAULT_THEME;
    return {
      ok: true,
      action: 'state',
      active: activeSlug,
      current: current.slug,
      label: current.label,
      dark: current.dark,
      os: themeMod.themeOs(current) ?? null,
      windows: Boolean(current.windows),
      retroFont: windowsFont,
      windowsFont,
      herdrRender,
      fontPromptDontAsk,
      fontStatuses,
      pendingFontPrompt,
      favorites,
      total: listAll.length,
      counts: {
        dark: listAll.filter((t) => t.dark).length,
        light: listAll.filter((t) => !t.dark).length,
        os: listAll.filter((t) => themeMod.isOsTheme(t)).length,
        windows: listAll.filter((t) => themeMod.themeOs(t) === 'windows').length,
        mac: listAll.filter((t) => themeMod.themeOs(t) === 'mac').length,
        linux: listAll.filter((t) => themeMod.themeOs(t) === 'linux').length,
        favorites: favorites.length,
      },
      json,
    };
  }

  if (sub === 'render') {
    const currentMode = themeMod.normalizeHerdrRenderMode(store.get('herdrRender')) ?? 'auto';
    const arg = rest.slice(1).join(' ').trim();
    const activeTheme = themeMod.findTheme(activeSlug) ?? themeMod.DEFAULT_THEME;
    const activeIsOs = themeMod.isOsTheme(activeTheme);
    if (!arg) {
      return {
        ok: true,
        action: 'render',
        mode: currentMode,
        herdrRender: currentMode,
        modes: [...themeMod.HERDR_RENDER_MODES],
        active: activeSlug,
        activeIsOs,
        message: `Herdr render: ${currentMode} (options: ${themeMod.HERDR_RENDER_MODES.join(', ')})`,
        json,
      };
    }
    const nextMode = themeMod.normalizeHerdrRenderMode(arg);
    if (!nextMode) {
      return {
        ok: false,
        action: 'render',
        error: `Unknown render mode "${arg}". Use: ${themeMod.HERDR_RENDER_MODES.join(', ')}.`,
        json,
      };
    }
    const norm = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
    const local = norm(env.LOCALAPPDATA || '');
    const appData = norm(env.APPDATA || '');
    const xdgConfig = norm(env.XDG_CONFIG_HOME || `${home}/.config`);
    const herdrAppHome = norm(env.HERDR_APP_HOME || '');
    const userProfile = norm(env.USERPROFILE || '');
    const homeEnv = norm(env.HOME || '');
    const herdrDirs = [...new Set([
      ...(herdrAppHome ? [herdrAppHome] : []),
      `${xdgConfig}/herdr-app`,
      `${home}/.config/herdr-app`,
      ...(userProfile ? [`${userProfile}/.config/herdr-app`] : []),
      ...(homeEnv ? [`${homeEnv}/.config/herdr-app`] : []),
    ])].filter((dir) => existsSync(dir));

    let applied = false;
    let effectiveActiveSlug = activeSlug;
    let effectiveActiveIsOs = activeIsOs;
    const host = createHost({ root, env, store, skipFontPrompt: true });
    const retroPath = `${home}/.claude/themmey/retro-state.json`;
    const persistMode = () => {
      if (!setStoreKey(store, 'herdrRender', nextMode)) {
        throw new Error('Could not persist herdrRender due to concurrent store updates');
      }
    };
    if (herdrDirs.length) {
      let shimInstalled = Boolean(local && existsSync(`${local}/Programs/herdr-app/dwrite.dll`));
      if (!shimInstalled && (local || appData)) {
        const pathEnv = env.PATH || env.Path || '';
        for (const rawDir of pathEnv.split(';')) {
          const binDir = norm(rawDir.trim().replace(/^"|"$/g, ''));
          if (binDir && existsSync(`${binDir}/herdr-app.exe`) && existsSync(`${binDir}/dwrite.dll`)) {
            shimInstalled = true;
            break;
          }
        }
      }

      await regMod.withRetroState(host.$, retroPath, async ({ state, save, assertHeld, readProtected, fencedWrite }) => {
        const read = (path) => readProtected(path, async () => existsSync(path) ? readFileSync(path, 'utf8') : undefined);
        effectiveActiveSlug = await detectActiveSlug(home, themeMod);
        const lockedTheme = themeMod.findTheme(effectiveActiveSlug) ?? themeMod.DEFAULT_THEME;
        effectiveActiveIsOs = themeMod.isOsTheme(lockedTheme);
        let wantRetroFont;
        if (nextMode === 'auto' && effectiveActiveIsOs && store.get('windowsFont') !== false) {
          const dirs = await fontsMod.resolveFontDirs(host.$, home);
          const inv = await fontsMod.detectFontInventory(host.$, dirs, false);
          wantRetroFont = themeMod.retroFontOf(lockedTheme, inv);
        }
        for (const dir of herdrDirs) {
          const settingsPath = `${dir}/settings.json`;
          const renderPath = `${dir}/render.json`;
          const oldRender = await read(renderPath);
          const prev = state.herdr?.[settingsPath];
          if (shimInstalled || oldRender !== undefined || prev?.antialiasingMode || prev?.renderFont) {
            const renderWant = themeMod.herdrRenderTarget(lockedTheme, wantRetroFont, shimInstalled, nextMode);
            const res = themeMod.updateHerdrRender(oldRender, renderWant, prev, Boolean(prev?.font?.userOwned), true);
            const { antialiasingMode: _prevAa, renderFont: _prevRf, ...restPrev } = prev ?? {};
            const nextSlot = {
              ...restPrev,
              ...(res.antialiasingMode ? { antialiasingMode: res.antialiasingMode } : {}),
              ...(res.renderFont ? { renderFont: res.renderFont } : {}),
            };
            const finalSlot = Object.keys(nextSlot).length ? nextSlot : undefined;
            const saveSlot = async (slot) => {
              if (JSON.stringify(state.herdr?.[settingsPath]) === JSON.stringify(slot)) return;
              const herdr = { ...state.herdr };
              if (slot) herdr[settingsPath] = slot;
              else delete herdr[settingsPath];
              if (Object.keys(herdr).length) state.herdr = herdr;
              else delete state.herdr;
              await save(state);
            };
            await saveSlot(themeMod.mergeRestoring(prev, finalSlot));
            if (res.text !== undefined && res.text !== oldRender) {
              await assertHeld();
              const wrote = await fencedWrite(renderPath, res.text, {
                hadBaseline: true,
                baselineText: oldRender,
                absentText: themeMod.DEFAULT_HERDR_RENDER,
              });
              if (!wrote) throw new Error('Herdr render write was interrupted');
            }
            await saveSlot(finalSlot);
            applied = true;
          }

          // Mirror to Herdr Settings > Look > Layout > Text render for layouts declaring options.text_render.
          const layoutsDir = `${dir}/layouts`;
          if (existsSync(layoutsDir)) {
            const renderLayouts = [];
            for (const file of readdirSync(layoutsDir)) {
              if (!file.endsWith('.json')) continue;
              try {
                const parsed = JSON.parse(readFileSync(`${layoutsDir}/${file}`, 'utf8'));
                if (parsed?.options?.text_render) renderLayouts.push(file.slice(0, -'.json'.length));
              } catch {}
            }
            if (renderLayouts.length) {
              const oldSettings = await read(settingsPath);
              let obj = null;
              try {
                obj = oldSettings?.trim() ? JSON.parse(oldSettings) : {};
              } catch {}
              if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
                const layoutsObj = obj.layouts && typeof obj.layouts === 'object' && !Array.isArray(obj.layouts) ? { ...obj.layouts } : {};
                let changed = false;
                for (const name of renderLayouts) {
                  const entry = layoutsObj[name] && typeof layoutsObj[name] === 'object' && !Array.isArray(layoutsObj[name]) ? { ...layoutsObj[name] } : {};
                  if (entry.text_render !== nextMode) {
                    entry.text_render = nextMode;
                    layoutsObj[name] = entry;
                    changed = true;
                  }
                }
                if (changed) {
                  const formatted = JSON.stringify({ ...obj, layouts: layoutsObj }, null, 2) + '\n';
                  const nextSettings = oldSettings?.includes('\r\n') ? formatted.replace(/\n/g, '\r\n') : formatted;
                  await assertHeld();
                  const wroteSettings = await fencedWrite(settingsPath, nextSettings, {
                    hadBaseline: true,
                    baselineText: oldSettings,
                    absentText: '{}\n',
                  });
                  if (!wroteSettings) throw new Error('Herdr settings write was interrupted');
                }
              }
            }
          }
        }
        persistMode();
      });
    } else {
      persistMode();
    }
    const finalTheme = themeMod.findTheme(effectiveActiveSlug) ?? themeMod.DEFAULT_THEME;
    return {
      ok: true,
      action: 'render',
      mode: nextMode,
      herdrRender: nextMode,
      applied,
      active: effectiveActiveSlug,
      activeIsOs: effectiveActiveIsOs,
      message: `Herdr render set to ${nextMode} (${finalTheme.label})`,
      json,
    };
  }

  if (sub === 'fonts') {
    const fontSub = (rest[1] || 'status').toLowerCase();
    const host = createHost({ root, env, store, skipFontPrompt: true });

    if (fontSub === 'status') {
      const summary = await fontsMod.getFontStatusSummary(host.$, home, true);
      const missingCount = summary.themes.filter((t) => t.status === 'missing').length;
      return {
        ok: true,
        action: 'fonts',
        subcommand: 'status',
        ...summary,
        message: `Retro fonts ${summary.windowsFont ? 'ON' : 'OFF'} · ${summary.themes.length - missingCount}/${summary.themes.length} OS themes ready (${missingCount} missing)`,
        json,
      };
    }

    if (fontSub === 'install') {
      const targetArg = rest.slice(2).join(' ').trim();
      let fontIds = [];
      if (!targetArg || targetArg.toLowerCase() === 'all') {
        fontIds = fontsMod.BUNDLED_FONTS.map((f) => f.id);
      } else {
        const asTheme = themeMod.findTheme(targetArg);
        if (asTheme) {
          if (!themeMod.isOsTheme(asTheme)) {
            return {
              ok: false,
              action: 'fonts',
              subcommand: 'install',
              error: `Theme "${asTheme.label}" is not an OS theme.`,
              json,
            };
          }
          const req = fontsMod.THEME_FONT_TARGETS[asTheme.slug];
          if (!req) {
            return {
              ok: false,
              action: 'fonts',
              subcommand: 'install',
              error: `No bundled font mapping for OS theme "${asTheme.slug}".`,
              json,
            };
          }
          fontIds = [req.bundledId];
        } else {
          const asFont = fontsMod.findBundledFont(targetArg);
          if (!asFont) {
            return {
              ok: false,
              action: 'fonts',
              subcommand: 'install',
              error: `Unknown font or OS theme "${targetArg}".`,
              json,
            };
          }
          fontIds = [asFont.id];
        }
      }

      const report = await fontsMod.installFonts(host.$, home, fontIds);
      const activeTheme = themeMod.findTheme(activeSlug);
      const activeFontId = activeTheme && themeMod.isOsTheme(activeTheme)
        ? fontsMod.THEME_FONT_TARGETS[activeTheme.slug]?.bundledId
        : undefined;
      if (report.ok && activeTheme && activeFontId && fontIds.includes(activeFontId) && store.get('windowsFont') !== false) {
        const reArgs = [activeTheme.slug, '--font', ...(supportsRestore ? ['--restore'] : []), ...(supportsSkipFontPrompt ? ['--skip-font-prompt'] : [])].join(' ');
        await runCommandViaHost({ root, env, store, regMod, home, commandArgs: reArgs, skipFontPrompt: true }).catch(() => {});
      }
      const parts = [];
      if (report.installed.length) parts.push(`installed ${report.installed.join(', ')}`);
      if (report.skippedExisting.length) parts.push(`already present: ${report.skippedExisting.join(', ')}`);
      if (report.failed.length) parts.push(`failed: ${report.failed.map((f) => `${f.id} (${f.error})`).join('; ')}`);
      return {
        ok: report.ok,
        action: 'fonts',
        subcommand: 'install',
        ...report,
        ...(report.ok ? {} : { error: report.failed.map((f) => `${f.id}: ${f.error}`).join('; ') || 'Font install failed.' }),
        message: parts.length ? `Fonts: ${parts.join(' · ')}` : 'Fonts: nothing to install.',
        json,
      };
    }

    if (fontSub === 'sync') {
      const report = await fontsMod.syncBundledFonts(host.$, home);
      const activeTheme = themeMod.findTheme(activeSlug);
      const activeFontId = activeTheme && themeMod.isOsTheme(activeTheme)
        ? fontsMod.THEME_FONT_TARGETS[activeTheme.slug]?.bundledId
        : undefined;
      if (activeTheme && activeFontId && report.installed.includes(activeFontId) && store.get('windowsFont') !== false) {
        const reArgs = [activeTheme.slug, '--font', ...(supportsRestore ? ['--restore'] : []), ...(supportsSkipFontPrompt ? ['--skip-font-prompt'] : [])].join(' ');
        await runCommandViaHost({ root, env, store, regMod, home, commandArgs: reArgs, skipFontPrompt: true }).catch(() => {});
      }
      const parts = [];
      if (!report.optedIn) parts.push('no Themmey fonts installed yet, nothing to sync');
      if (report.installed.length) parts.push(`installed ${report.installed.join(', ')}`);
      if (report.updated.length) parts.push(`updated ${report.updated.join(', ')}`);
      if (report.failed.length) parts.push(`failed: ${report.failed.map((f) => `${f.id} (${f.error})`).join('; ')}`);
      return {
        ok: report.ok,
        action: 'fonts',
        subcommand: 'sync',
        ...report,
        ...(report.ok ? {} : { error: report.failed.map((f) => `${f.id}: ${f.error}`).join('; ') }),
        message: `Fonts sync: ${parts.join(' · ') || 'up to date'}`,
        json,
      };
    }

    if (fontSub === 'uninstall') {
      const report = await fontsMod.uninstallFonts(host.$, home);
      const activeTheme = themeMod.findTheme(activeSlug);
      if (activeTheme && themeMod.isOsTheme(activeTheme) && store.get('windowsFont') !== false) {
        const reArgs = [activeTheme.slug, '--font', ...(supportsRestore ? ['--restore'] : []), ...(supportsSkipFontPrompt ? ['--skip-font-prompt'] : [])].join(' ');
        await runCommandViaHost({ root, env, store, regMod, home, commandArgs: reArgs, skipFontPrompt: true }).catch(() => {});
      }
      const parts = [];
      if (report.removed.length) parts.push(`removed ${report.removed.join(', ')}`);
      if (report.retained.length) parts.push(`retained ${report.retained.map((r) => `${r.id} (${r.reason})`).join('; ')}`);
      if (!parts.length) parts.push('no Themmey-managed fonts installed');
      return {
        ok: report.ok,
        action: 'fonts',
        subcommand: 'uninstall',
        ...report,
        ...(report.ok ? {} : { error: report.retained.map((r) => `${r.id}: ${r.reason}`).join('; ') }),
        message: `Fonts uninstall: ${parts.join(' · ')}`,
        json,
      };
    }

    if (fontSub === 'reset') {
      if (!setStoreKey(store, 'fontPromptDontAsk', false) || !setStoreKey(store, 'windowsFont', true)) {
        return { ok: false, action: 'fonts', subcommand: 'reset', error: 'Could not update font settings (concurrent write contention).', json };
      }
      return {
        ok: true,
        action: 'fonts',
        subcommand: 'reset',
        windowsFont: true,
        fontPromptDontAsk: false,
        message: 'Retro fonts reset to ON and font prompt re-enabled.',
        json,
      };
    }

    if (fontSub === 'dont-ask') {
      if (!setStoreKey(store, 'fontPromptDontAsk', true)) {
        return { ok: false, action: 'fonts', subcommand: 'dont-ask', error: 'Could not update fontPromptDontAsk (concurrent write contention).', json };
      }
      return {
        ok: true,
        action: 'fonts',
        subcommand: 'dont-ask',
        fontPromptDontAsk: true,
        message: 'Retro font prompt suppressed (run /themmey fonts reset to re-enable).',
        json,
      };
    }

    if (fontSub === 'ack-prompt') {
      const promptId = (rest[2] || '').trim();
      if (!promptId) {
        return { ok: false, action: 'fonts', subcommand: 'ack-prompt', error: 'Missing prompt id.', json };
      }
      const res = removePendingFontPrompt(home, promptId);
      return {
        ok: res.ok,
        action: 'fonts',
        subcommand: 'ack-prompt',
        id: promptId,
        removed: res.removed,
        nextPrompt: res.nextPrompt,
        remainingCount: res.remainingCount,
        message: `Acknowledged font prompt ${promptId}.`,
        json,
      };
    }

    return {
      ok: false,
      action: 'fonts',
      subcommand: fontSub,
      error: `Unknown fonts subcommand "${fontSub}". Try status, install [slug|all], uninstall, or reset.`,
      json,
    };
  }

  if (sub === 'list') {
    const favorites = readFavorites(store);
    const windowsFont = store.get('windowsFont') !== false;
    const arg = rest.slice(1).join(' ').trim();
    const low = arg.toLowerCase();
    let matches;
    let section = 'all';
    if (low === 'dark' || low === 'light' || low === 'os' || low === 'favorites' || low === 'fav') {
      section = low === 'fav' ? 'favorites' : low;
      matches = galleryMod.themesIn(listAll, section, favorites);
    } else if (low === 'windows' || low === 'mac' || low === 'linux') {
      section = low;
      matches = listAll
        .filter((t) => themeMod.themeOs(t) === low)
        .sort((a, b) => a.name.localeCompare(b.name));
    } else if (arg) {
      const needle = arg.toLowerCase();
      const bare = /^[a-z0-9\s-]+$/.test(needle) ? needle.replace(/[\s-]+/g, '') : '';
      matches = listAll.filter((t) => t.name.toLowerCase().includes(needle) || t.slug.toLowerCase().includes(needle) || t.label.toLowerCase().includes(needle) || (bare !== '' && t.slug.replaceAll('-', '').includes(bare)));
    } else {
      matches = listAll;
    }
    return {
      ok: true,
      action: 'list',
      section,
      query: section === 'all' ? arg : '',
      current: activeSlug || themeMod.DEFAULT_THEME.slug,
      retroFont: windowsFont,
      windowsFont,
      favorites,
      themes: matches.map((t) => ({
        slug: t.slug,
        label: t.label,
        dark: t.dark,
        os: themeMod.themeOs(t) ?? null,
        windows: Boolean(t.windows),
      })),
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
    let pool;
    if (secArg === 'dark' || secArg === 'light' || secArg === 'os' || secArg === 'favorites' || secArg === 'fav') {
      pool = galleryMod.themesIn(listAll, secArg === 'fav' ? 'favorites' : secArg, favorites);
    } else if (secArg === 'windows' || secArg === 'mac' || secArg === 'linux') {
      pool = listAll.filter((t) => themeMod.themeOs(t) === secArg);
    } else {
      pool = listAll;
    }
    if (!pool.length) {
      return { ok: false, action: 'random', error: `No themes in "${secArg}" yet.`, json };
    }
    const candidates = pool.length > 1 && activeSlug ? pool.filter((t) => t.slug !== activeSlug) : pool;
    resolvedTheme = candidates[Math.floor(Math.random() * candidates.length)] ?? pool[0];
    commandArgs = resolvedTheme.slug;
  } else if (sub === 'font') {
    const mode = (rest[1] || '').toLowerCase();
    const curFont = store.get('windowsFont') !== false;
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
  const effectiveSkipFontPrompt = tryOn || skipFontPrompt;
  if (tryOn && herdrPreview && resolvedTheme && sub === 'apply') {
    const previewFont = fontFlag !== undefined ? fontFlag : (store.get('windowsFont') !== false);
    await applyHerdrPreviewFast({
      root,
      env,
      home,
      theme: resolvedTheme,
      windowsFont: previewFont,
      themeMod,
      fontsMod,
      regMod,
      store,
    });
    return {
      ok: true,
      action: 'apply',
      slug: resolvedTheme.slug,
      label: resolvedTheme.label,
      dark: resolvedTheme.dark,
      os: themeMod.themeOs(resolvedTheme) ?? null,
      windows: Boolean(resolvedTheme.windows),
      retroFont: previewFont,
      windowsFont: previewFont,
      favorites: readFavorites(store),
      tryOn: true,
      herdrPreview: true,
      skipFontPrompt: true,
      message: `Preview: ${resolvedTheme.label}`,
      toast: '',
      json,
    };
  }
  if (tryOn && supportsTryOn) {
    commandArgs = `${commandArgs} --try-on`;
  }
  if (restore && supportsRestore) {
    commandArgs = `${commandArgs} --restore`;
  }
  if (effectiveSkipFontPrompt && supportsSkipFontPrompt) {
    commandArgs = `${commandArgs} --skip-font-prompt`;
  }

  const { host, cmdRes } = await runCommandViaHost({
    root,
    env,
    store,
    regMod,
    home,
    commandArgs,
    pickerSession,
    tryOn,
    skipFontPrompt: effectiveSkipFontPrompt,
    processRun: opts.processRun,
  });

  const finalSlug = await detectActiveSlug(home, themeMod);
  const finalTheme = resolvedTheme || themeMod.findTheme(finalSlug) || themeMod.DEFAULT_THEME;
  const windowsFont = store.get('windowsFont') !== false;
  return {
    ok: !(cmdRes?.exitCode && cmdRes.exitCode !== 0),
    action: sub === 'font' ? 'font' : 'apply',
    slug: finalTheme.slug,
    label: finalTheme.label,
    dark: finalTheme.dark,
    os: themeMod.themeOs(finalTheme) ?? null,
    windows: Boolean(finalTheme.windows),
    retroFont: windowsFont,
    windowsFont,
    favorites: readFavorites(store),
    tryOn,
    skipFontPrompt: effectiveSkipFontPrompt,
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
