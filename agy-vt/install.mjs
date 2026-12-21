#!/usr/bin/env node
// Builds and installs Themmey's Windows ConPTY VT filter (`agy-vt.exe`) to `~/.local/bin/agy-vt.exe`.
// Uses Windows-safe staging + rename move-aside so installing succeeds even while another tab is running `agy-vt.exe`.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const BIN_NAME = 'agy-vt.exe';
const OLD_PREFIX = 'agy-vt.exe.old.';
const STAGE_PREFIX = 'agy-vt.exe.new.';
let moveSeq = 0;

export function parseArgs(argv) {
  const opts = {
    action: 'install',
    destDir: join(homedir(), '.local', 'bin'),
    binPath: null,
    noBuild: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--install') opts.action = 'install';
    else if (a === '--uninstall') opts.action = 'uninstall';
    else if (a === '--status') opts.action = 'status';
    else if (a === '--no-build') opts.noBuild = true;
    else if (a === '-h' || a === '--help') opts.action = 'help';
    else if (a === '--dest-dir') {
      const val = argv[++i];
      if (!val) throw new Error('--dest-dir requires a directory path');
      opts.destDir = resolve(val);
    } else if (a.startsWith('--dest-dir=')) {
      opts.destDir = resolve(a.slice('--dest-dir='.length));
    } else if (a === '--bin') {
      const val = argv[++i];
      if (!val) throw new Error('--bin requires a file path');
      opts.binPath = resolve(val);
    } else if (a.startsWith('--bin=')) {
      opts.binPath = resolve(a.slice('--bin='.length));
    } else {
      throw new Error(`Unknown option: ${a}`);
    }
  }
  return opts;
}

function sweepLeftovers(destDir, { includeStaged = true, stagedMinAgeMs = 60_000 } = {}) {
  if (!existsSync(destDir)) return;
  const now = Date.now();
  for (const name of readdirSync(destDir)) {
    const isOld = name.startsWith(OLD_PREFIX);
    const isStaged = name.startsWith(STAGE_PREFIX);
    if (!isOld && !(includeStaged && isStaged)) continue;
    const full = join(destDir, name);
    if (isStaged) {
      try {
        if (now - statSync(full).mtimeMs < stagedMinAgeMs) continue;
      } catch {
        continue;
      }
    }
    try {
      unlinkSync(full);
    } catch {
      // Still locked by a running agy session — leave for the next install.
    }
  }
}

export function buildReleaseBin(manifestDir = HERE) {
  const manifest = join(manifestDir, 'Cargo.toml');
  const res = spawnSync('cargo', ['build', '--manifest-path', manifest, '--release'], {
    stdio: 'inherit',
  });
  if (res.error) throw new Error(`cargo build failed: ${res.error.message}`);
  if (res.status !== 0) throw new Error(`cargo build exited ${res.status}`);
  const built = join(manifestDir, 'target', 'release', BIN_NAME);
  if (!existsSync(built)) throw new Error(`Expected built binary at ${built}`);
  return built;
}

export function installBinary({ srcBin, destDir }) {
  if (!srcBin || !existsSync(srcBin)) {
    throw new Error(`Source binary not found: ${srcBin}`);
  }
  mkdirSync(destDir, { recursive: true });
  sweepLeftovers(destDir);

  const dest = join(destDir, BIN_NAME);
  const stamp = `${Date.now()}-${process.pid}-${++moveSeq}`;
  const stage = join(destDir, `${STAGE_PREFIX}${stamp}`);
  const movedAside = join(destDir, `${OLD_PREFIX}${stamp}`);

  copyFileSync(srcBin, stage);
  let movedExisting = false;
  try {
    if (existsSync(dest)) {
      renameSync(dest, movedAside);
      movedExisting = true;
    }
    renameSync(stage, dest);
  } catch (err) {
    try { if (existsSync(stage)) unlinkSync(stage); } catch {}
    if (movedExisting && !existsSync(dest) && existsSync(movedAside)) {
      try { renameSync(movedAside, dest); } catch {}
    }
    throw err;
  }

  if (movedExisting) {
    try {
      unlinkSync(movedAside);
    } catch {
      // Running process holds the renamed image; next install will clean it up.
    }
  }
  return { dest, bytes: statSync(dest).size };
}

export function uninstallBinary({ destDir }) {
  const dest = join(destDir, BIN_NAME);
  if (!existsSync(dest)) {
    sweepLeftovers(destDir, { includeStaged: false });
    return { removed: false, dest };
  }
  try {
    unlinkSync(dest);
  } catch {
    const movedAside = join(destDir, `${OLD_PREFIX}${Date.now()}-${process.pid}-${++moveSeq}`);
    renameSync(dest, movedAside);
  }
  sweepLeftovers(destDir, { includeStaged: false });
  return { removed: true, dest };
}

export function statusBinary({ destDir }) {
  const dest = join(destDir, BIN_NAME);
  if (!existsSync(dest)) {
    return { installed: false, dest, bytes: 0 };
  }
  return { installed: true, dest, bytes: statSync(dest).size };
}

export function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.action === 'help') {
    console.log('Usage: node agy-vt/install.mjs [--install|--uninstall|--status] [--dest-dir <dir>] [--bin <exe>] [--no-build]');
    return;
  }
  if (opts.action === 'status') {
    console.log(JSON.stringify(statusBinary(opts), null, 2));
    return;
  }
  if (opts.action === 'uninstall') {
    console.log(JSON.stringify(uninstallBinary(opts), null, 2));
    return;
  }
  const srcBin = opts.binPath
    || (opts.noBuild ? join(HERE, 'target', 'release', BIN_NAME) : buildReleaseBin(HERE));
  const res = installBinary({ srcBin, destDir: opts.destDir });
  console.log(`Installed ${BIN_NAME} (${res.bytes} bytes) at ${res.dest}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
