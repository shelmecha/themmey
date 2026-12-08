import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DLL_NAME = 'dwrite.dll';
const OLD_PREFIX = 'dwrite.dll.old';
const STAGE_PREFIX = 'dwrite.dll.new.';
let moveAsideSeq = 0;

export function parseArgs(argv) {
  const opts = {
    action: 'install',
    noRestart: false,
    herdrDir: undefined,
    dll: undefined,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--install') opts.action = 'install';
    else if (arg === '--uninstall') opts.action = 'uninstall';
    else if (arg === '--status') opts.action = 'status';
    else if (arg === '--no-restart') opts.noRestart = true;
    else if (arg === '--herdr-dir') {
      const val = argv[++i];
      if (!val) throw new Error('--herdr-dir requires a directory path');
      opts.herdrDir = resolve(val);
    } else if (arg.startsWith('--herdr-dir=')) {
      opts.herdrDir = resolve(arg.slice('--herdr-dir='.length));
    } else if (arg === '--dll') {
      const val = argv[++i];
      if (!val) throw new Error('--dll requires a file path');
      opts.dll = resolve(val);
    } else if (arg.startsWith('--dll=')) {
      opts.dll = resolve(arg.slice('--dll='.length));
    } else if (arg === '-h' || arg === '--help') {
      opts.action = 'help';
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return opts;
}

export function resolveHerdrDir(explicitDir, env = process.env, probe = existsSync) {
  if (explicitDir) return resolve(explicitDir);
  if (env.LOCALAPPDATA) {
    const standard = join(env.LOCALAPPDATA, 'Programs', 'herdr-app');
    if (probe(join(standard, 'herdr-app.exe'))) return standard;
  }
  const pathEnv = env.PATH || env.Path || '';
  for (const dir of pathEnv.split(';').filter(Boolean)) {
    const candidate = join(dir, 'herdr-app.exe');
    if (probe(candidate)) return dirname(candidate);
  }
  throw new Error('Could not locate herdr-app.exe; pass --herdr-dir <path>');
}

function herdrExeIn(herdrDir) {
  const localExe = join(herdrDir, 'herdr-app.exe');
  if (existsSync(localExe)) return localExe;
  return 'herdr-app';
}

function isHerdrRunning(herdrDir) {
  try {
    const res = spawnSync(herdrExeIn(herdrDir), ['status'], { stdio: 'ignore', timeout: 3000 });
    return res.status === 0;
  } catch {
    return false;
  }
}

function restartHerdr(herdrDir) {
  try {
    execFileSync(herdrExeIn(herdrDir), ['do', 'app.restart'], { stdio: 'ignore', timeout: 8000 });
    return true;
  } catch {
    return false;
  }
}

function oldBackupRank(herdrDir, name) {
  const m = /^dwrite\.dll\.old\.(\d+)(?:-(\d+))?(?:-\d+)?$/.exec(name);
  let mtime = 0;
  try {
    const rawMtime = statSync(join(herdrDir, name)).mtimeMs || 0;
    mtime = Number.isFinite(rawMtime) && rawMtime > 0 ? Math.ceil(rawMtime) : 0;
  } catch {}
  const ts = m ? Number(m[1]) : mtime;
  const seq = m && m[2] ? Number(m[2]) : 0;
  return { name, ts, seq, mtime };
}

function recoverMissingFromOld(herdrDir, rename = renameSync) {
  const destPath = join(herdrDir, DLL_NAME);
  if (existsSync(destPath) || !existsSync(herdrDir)) return false;
  const candidates = readdirSync(herdrDir)
    .filter((name) => name === OLD_PREFIX || name.startsWith(`${OLD_PREFIX}.`))
    .map((name) => oldBackupRank(herdrDir, name))
    .sort((a, b) => (b.ts - a.ts) || (b.seq - a.seq) || (b.mtime - a.mtime) || b.name.localeCompare(a.name));
  for (const { name } of candidates) {
    try {
      rename(join(herdrDir, name), destPath);
      return true;
    } catch {
      // Try next older backup if this entry cannot be moved into place.
    }
  }
  return false;
}

function cleanupOwnStageFiles(herdrDir) {
  if (!existsSync(herdrDir)) return;
  for (const name of readdirSync(herdrDir)) {
    if (name.startsWith(`${STAGE_PREFIX}${process.pid}-`)) {
      try {
        unlinkSync(join(herdrDir, name));
      } catch {}
    }
  }
}

function cleanupOldFiles(herdrDir, includeStage = true, allowWhenDestMissing = false) {
  if (!existsSync(herdrDir)) return;
  const hasDest = existsSync(join(herdrDir, DLL_NAME));
  for (const name of readdirSync(herdrDir)) {
    const isOld = name === OLD_PREFIX || name.startsWith(`${OLD_PREFIX}.`);
    const isOwnStage =
      includeStage &&
      name.startsWith(`${STAGE_PREFIX}${process.pid}-`);
    if ((isOld && (hasDest || allowWhenDestMissing)) || isOwnStage) {
      try {
        unlinkSync(join(herdrDir, name));
      } catch {
        // Still mapped by an older process; ignore until next run.
      }
    }
  }
}

function moveAside(destPath, herdrDir) {
  let maxTs = 0;
  let maxSeq = 0;
  if (existsSync(herdrDir)) {
    for (const name of readdirSync(herdrDir)) {
      if (name === OLD_PREFIX || name.startsWith(`${OLD_PREFIX}.`)) {
        const rank = oldBackupRank(herdrDir, name);
        if (rank.ts > maxTs) {
          maxTs = rank.ts;
          maxSeq = rank.seq;
        } else if (rank.ts === maxTs && rank.seq > maxSeq) {
          maxSeq = rank.seq;
        }
      }
    }
  }
  const primaryOld = join(herdrDir, OLD_PREFIX);
  if (existsSync(primaryOld)) {
    try {
      unlinkSync(primaryOld);
    } catch {
      // Ignore locked legacy backup; new swap takes a higher monotonic suffix.
    }
  }
  const now = Date.now();
  const safeMaxTs = Number.isFinite(maxTs) && maxTs > 0 ? Math.ceil(maxTs) : 0;
  const nextTs = Math.trunc(Math.max(now, safeMaxTs));
  const nextSeq = Math.max(++moveAsideSeq, nextTs === safeMaxTs ? maxSeq + 1 : 1);
  const target = join(herdrDir, `${OLD_PREFIX}.${nextTs}-${nextSeq}-${process.pid}`);
  renameSync(destPath, target);
  return target;
}

export function buildShimDll() {
  const manifest = join(HERE, 'Cargo.toml');
  execFileSync('cargo', ['build', '--release', '--manifest-path', manifest], {
    stdio: 'inherit',
  });
  const built = join(HERE, 'target', 'release', DLL_NAME);
  if (!existsSync(built)) {
    throw new Error(`Expected built DLL at ${built}`);
  }
  return built;
}

export function installShim({
  herdrDir,
  dll,
  noRestart = false,
  build = buildShimDll,
  checkRunning = isHerdrRunning,
  doRestart = restartHerdr,
  copyFile = copyFileSync,
  move = moveAside,
  rename = renameSync,
}) {
  if (!herdrDir) {
    throw new Error('Missing target directory');
  }
  const srcDll = dll ? resolve(dll) : build();
  if (!existsSync(srcDll)) {
    throw new Error(`DLL not found: ${srcDll}`);
  }
  mkdirSync(herdrDir, { recursive: true });
  recoverMissingFromOld(herdrDir, rename);
  // Only clean our own stage temps before copying; keep existing .old backups intact until replacement succeeds.
  cleanupOwnStageFiles(herdrDir);
  const destPath = join(herdrDir, DLL_NAME);
  const stagePath = join(herdrDir, `${STAGE_PREFIX}${process.pid}-${Date.now()}`);
  try {
    copyFile(srcDll, stagePath);
  } catch (err) {
    if (existsSync(stagePath)) {
      try {
        unlinkSync(stagePath);
      } catch {}
    }
    throw err;
  }

  let movedBackup;
  try {
    // Prefer single-syscall replacement when unlocked so dwrite.dll is never absent mid-install.
    rename(stagePath, destPath);
  } catch (directErr) {
    if (!existsSync(destPath)) {
      if (existsSync(stagePath)) {
        try {
          unlinkSync(stagePath);
        } catch {}
      }
      throw directErr;
    }
    try {
      movedBackup = move(destPath, herdrDir);
    } catch (moveErr) {
      if (existsSync(stagePath)) {
        try {
          unlinkSync(stagePath);
        } catch {}
      }
      throw moveErr;
    }
    try {
      rename(stagePath, destPath);
    } catch (err) {
      if (existsSync(stagePath)) {
        try {
          unlinkSync(stagePath);
        } catch {}
      }
      if (movedBackup && existsSync(movedBackup)) {
        if (existsSync(destPath)) {
          try {
            unlinkSync(destPath);
          } catch {}
        }
        if (!existsSync(destPath)) {
          try {
            rename(movedBackup, destPath);
          } catch {}
        }
      }
      throw err;
    }
  }

  let restarted = false;
  const running = checkRunning(herdrDir);
  if (!noRestart && running) {
    restarted = doRestart(herdrDir);
  }
  cleanupOldFiles(herdrDir, true, false);
  return { herdrDir, destPath, replacedLocked: Boolean(movedBackup), restarted };
}

export function uninstallShim({
  herdrDir,
  noRestart = false,
  checkRunning = isHerdrRunning,
  doRestart = restartHerdr,
}) {
  if (!herdrDir) {
    throw new Error('Missing target directory');
  }
  const destPath = join(herdrDir, DLL_NAME);
  let removed = false;
  let movedAside = false;
  if (existsSync(destPath)) {
    try {
      unlinkSync(destPath);
      removed = true;
    } catch {
      moveAside(destPath, herdrDir);
      removed = true;
      movedAside = true;
    }
  }
  let restarted = false;
  const running = (removed || movedAside) ? checkRunning(herdrDir) : false;
  if ((removed || movedAside) && !noRestart && running) {
    restarted = doRestart(herdrDir);
  }
  cleanupOldFiles(herdrDir, false, true);
  return { herdrDir, destPath, removed, movedAside, restarted };
}

export function statusShim({ herdrDir, checkRunning = isHerdrRunning }) {
  const destPath = join(herdrDir, DLL_NAME);
  const installed = existsSync(destPath);
  const running = checkRunning(herdrDir);
  const staleOld = existsSync(herdrDir)
    ? readdirSync(herdrDir).filter(
        (n) => n === OLD_PREFIX || n.startsWith(`${OLD_PREFIX}.`) || n.startsWith(STAGE_PREFIX),
      )
    : [];
  return { herdrDir, destPath, installed, running, staleOld };
}

export function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.action === 'help') {
    console.log(
      [
        'Usage: node herdr-render/install.mjs [--install | --uninstall | --status] [options]',
        '',
        'Options:',
        '  --herdr-dir <path>  Override target directory containing herdr-app.exe',
        '  --dll <path>        Use a prebuilt dwrite.dll instead of running cargo build',
        '  --no-restart        Skip restarting a running herdr-app instance',
      ].join('\n'),
    );
    return;
  }

  const herdrDir = resolveHerdrDir(opts.herdrDir);
  if (opts.action === 'status') {
    console.log(JSON.stringify(statusShim({ herdrDir }), null, 2));
    return;
  }
  if (opts.action === 'uninstall') {
    const res = uninstallShim({ herdrDir, noRestart: opts.noRestart });
    console.log(
      res.removed
        ? `Uninstalled ${res.destPath}${res.restarted ? ' (restarted herdr-app)' : ''}`
        : `Nothing to uninstall at ${res.destPath}`,
    );
    return;
  }
  const res = installShim({ herdrDir, dll: opts.dll, noRestart: opts.noRestart });
  console.log(`Installed ${res.destPath}${res.restarted ? ' (restarted herdr-app)' : ''}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
