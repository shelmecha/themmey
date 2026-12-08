import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, unlinkSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DLL_NAME = 'dwrite.dll';
const OLD_PREFIX = 'dwrite.dll.old';
const STAGE_PREFIX = 'dwrite.dll.new.';
const VALID_TARGETS = new Set(['herdr', 'orca', 'all']);

export function parseArgs(argv) {
  const opts = {
    action: 'install',
    noRestart: false,
    herdrDir: undefined,
    orcaDir: undefined,
    dll: undefined,
    target: 'herdr',
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--install') opts.action = 'install';
    else if (arg === '--uninstall') opts.action = 'uninstall';
    else if (arg === '--status') opts.action = 'status';
    else if (arg === '--no-restart') opts.noRestart = true;
    else if (arg === '--orca') opts.target = 'orca';
    else if (arg === '--all') opts.target = 'all';
    else if (arg === '--target') {
      const val = argv[++i];
      if (!val || !VALID_TARGETS.has(val)) {
        throw new Error(`--target must be herdr, orca, or all (got ${val || 'empty'})`);
      }
      opts.target = val;
    } else if (arg.startsWith('--target=')) {
      const val = arg.slice('--target='.length);
      if (!VALID_TARGETS.has(val)) {
        throw new Error(`--target must be herdr, orca, or all (got ${val || 'empty'})`);
      }
      opts.target = val;
    } else if (arg === '--herdr-dir') {
      const val = argv[++i];
      if (!val) throw new Error('--herdr-dir requires a directory path');
      opts.herdrDir = resolve(val);
    } else if (arg.startsWith('--herdr-dir=')) {
      opts.herdrDir = resolve(arg.slice('--herdr-dir='.length));
    } else if (arg === '--orca-dir') {
      const val = argv[++i];
      if (!val) throw new Error('--orca-dir requires a directory path');
      opts.orcaDir = resolve(val);
    } else if (arg.startsWith('--orca-dir=')) {
      opts.orcaDir = resolve(arg.slice('--orca-dir='.length));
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

export function resolveHerdrDir(explicitDir, env = process.env) {
  if (explicitDir) return resolve(explicitDir);
  if (env.LOCALAPPDATA) {
    const standard = join(env.LOCALAPPDATA, 'Programs', 'herdr-app');
    if (existsSync(standard)) return standard;
  }
  const pathEnv = env.PATH || env.Path || '';
  for (const dir of pathEnv.split(';').filter(Boolean)) {
    const candidate = join(dir, 'herdr-app.exe');
    if (existsSync(candidate)) return dirname(candidate);
  }
  if (env.LOCALAPPDATA) {
    return join(env.LOCALAPPDATA, 'Programs', 'herdr-app');
  }
  throw new Error('Could not locate herdr-app directory; pass --herdr-dir <path>');
}

function hasOrcaAppRoot(dir, probe = existsSync) {
  const hasAsar = Boolean(probe(join(dir, 'resources', 'app.asar')) || probe(join(dir, 'resources', 'app')));
  if (!hasAsar) return false;
  return Boolean(
    probe(join(dir, 'resources', 'bin', 'orca.exe')) ||
      probe(join(dir, 'resources', 'bin', 'orca')),
  );
}

export function resolveOrcaDir(explicitDir, env = process.env, probe = existsSync) {
  if (explicitDir) {
    const resolved = resolve(explicitDir);
    if (!hasOrcaAppRoot(resolved, probe)) {
      throw new Error(`Invalid Orca directory (expected resources/app.asar|app and resources/bin/orca): ${resolved}`);
    }
    return resolved;
  }
  if (env.ORCA_APP_DIR && env.ORCA_APP_DIR.trim()) {
    const resolved = resolve(env.ORCA_APP_DIR.trim());
    if (!hasOrcaAppRoot(resolved, probe)) {
      throw new Error(`Invalid ORCA_APP_DIR (expected resources/app.asar|app and resources/bin/orca): ${resolved}`);
    }
    return resolved;
  }
  const pathEnv = env.PATH || env.Path || '';
  for (const entry of pathEnv.split(';').filter(Boolean)) {
    const dir = entry.trim();
    if (!dir) continue;
    if (hasOrcaAppRoot(dir, probe)) {
      return resolve(dir);
    }
    if (basename(dir).toLowerCase() === 'bin') {
      const parentApp = resolve(dir, '..', '..');
      if (hasOrcaAppRoot(parentApp, probe)) {
        return parentApp;
      }
    }
  }
  const candidates = [
    env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs', 'Orca'),
    env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs', 'orca'),
    join('D:\\', 'Apps', 'Orca'),
    env.ProgramFiles && join(env.ProgramFiles, 'Orca'),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (hasOrcaAppRoot(dir, probe)) {
      return resolve(dir);
    }
  }
  throw new Error('Could not locate Orca directory; pass --orca-dir <path>');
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

function orcaCliIn(orcaDir) {
  const localCli = join(orcaDir, 'resources', 'bin', 'orca.exe');
  if (existsSync(localCli)) return localCli;
  return 'orca';
}

export function parseOrcaRunningStatus(stdout) {
  if (!stdout) return false;
  const data = JSON.parse(stdout);
  return Boolean(data?.result?.app?.running ?? data?.app?.running);
}

export function isOrcaRunning(orcaDir) {
  try {
    const res = spawnSync(orcaCliIn(orcaDir), ['status', '--json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000,
    });
    if (res.status !== 0 || !res.stdout) return false;
    return parseOrcaRunningStatus(res.stdout);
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

function cleanupOldFiles(herdrDir, includeStage = true) {
  if (!existsSync(herdrDir)) return;
  for (const name of readdirSync(herdrDir)) {
    const isOld = name === OLD_PREFIX || name.startsWith(`${OLD_PREFIX}.`);
    const isOwnStage =
      includeStage &&
      name.startsWith(`${STAGE_PREFIX}${process.pid}-`);
    if (isOld || isOwnStage) {
      try {
        unlinkSync(join(herdrDir, name));
      } catch {
        // Still mapped by an older process; ignore until next run.
      }
    }
  }
}

function moveAside(destPath, herdrDir) {
  const primaryOld = join(herdrDir, OLD_PREFIX);
  if (existsSync(primaryOld)) {
    try {
      unlinkSync(primaryOld);
    } catch {
      // Fall through to unique backup name if primaryOld is still locked.
    }
  }
  const target = existsSync(primaryOld)
    ? join(herdrDir, `${OLD_PREFIX}.${Date.now()}-${process.pid}`)
    : primaryOld;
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
  targetDir,
  target = 'herdr',
  dll,
  noRestart = false,
  build = buildShimDll,
  checkRunning = target === 'orca' ? isOrcaRunning : isHerdrRunning,
  doRestart = target === 'orca' ? () => false : restartHerdr,
  copyFile = copyFileSync,
  move = moveAside,
}) {
  const dir = targetDir ?? herdrDir;
  if (!dir) {
    throw new Error(`Missing target directory for ${target}`);
  }
  const srcDll = dll ? resolve(dll) : build();
  if (!existsSync(srcDll)) {
    throw new Error(`DLL not found: ${srcDll}`);
  }
  mkdirSync(dir, { recursive: true });
  cleanupOldFiles(dir, true);
  const destPath = join(dir, DLL_NAME);
  const stagePath = join(dir, `${STAGE_PREFIX}${process.pid}-${Date.now()}`);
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
  if (existsSync(destPath)) {
    try {
      movedBackup = move(destPath, dir);
    } catch (err) {
      if (existsSync(stagePath)) {
        try {
          unlinkSync(stagePath);
        } catch {}
      }
      throw err;
    }
  }
  try {
    renameSync(stagePath, destPath);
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
          renameSync(movedBackup, destPath);
        } catch {}
      }
    }
    throw err;
  }

  let restarted = false;
  const running = checkRunning(dir);
  if (!noRestart && running && target !== 'orca') {
    restarted = doRestart(dir);
  }
  cleanupOldFiles(dir, true);
  return {
    target,
    destPath,
    replacedLocked: Boolean(movedBackup),
    restarted,
    restartRequired: target === 'orca' && running,
  };
}

export function uninstallShim({
  herdrDir,
  targetDir,
  target = 'herdr',
  noRestart = false,
  checkRunning = target === 'orca' ? isOrcaRunning : isHerdrRunning,
  doRestart = target === 'orca' ? () => false : restartHerdr,
}) {
  const dir = targetDir ?? herdrDir;
  if (!dir) {
    throw new Error(`Missing target directory for ${target}`);
  }
  const destPath = join(dir, DLL_NAME);
  let removed = false;
  let movedAside = false;
  if (existsSync(destPath)) {
    try {
      unlinkSync(destPath);
      removed = true;
    } catch {
      moveAside(destPath, dir);
      removed = true;
      movedAside = true;
    }
  }
  let restarted = false;
  const running = (removed || movedAside) ? checkRunning(dir) : false;
  if ((removed || movedAside) && !noRestart && running && target !== 'orca') {
    restarted = doRestart(dir);
  }
  cleanupOldFiles(dir, false);
  return {
    target,
    destPath,
    removed,
    movedAside,
    restarted,
    restartRequired: target === 'orca' && (removed || movedAside) && running,
  };
}

export function statusShim({
  herdrDir,
  targetDir,
  target = 'herdr',
  checkRunning = target === 'orca' ? isOrcaRunning : isHerdrRunning,
}) {
  const dir = targetDir ?? herdrDir;
  const destPath = join(dir, DLL_NAME);
  const installed = existsSync(destPath);
  const running = checkRunning(dir);
  const staleOld = existsSync(dir)
    ? readdirSync(dir).filter(
        (n) => n === OLD_PREFIX || n.startsWith(`${OLD_PREFIX}.`) || n.startsWith(STAGE_PREFIX),
      )
    : [];
  return { target, herdrDir: dir, targetDir: dir, destPath, installed, running, staleOld };
}

export function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.action === 'help') {
    console.log(
      [
        'Usage: node herdr-render/install.mjs [--install | --uninstall | --status] [options]',
        '',
        'Options:',
        '  --target <herdr|orca|all>  Select target app (default: herdr)',
        '  --orca                     Shortcut for --target orca',
        '  --all                      Shortcut for --target all',
        '  --herdr-dir <path>         Override target directory containing herdr-app.exe',
        '  --orca-dir <path>          Override target directory containing Orca.exe',
        '  --dll <path>               Use a prebuilt dwrite.dll instead of running cargo build',
        '  --no-restart               Skip restarting a running herdr-app instance',
      ].join('\n'),
    );
    return;
  }

  const targets = opts.target === 'all' ? ['herdr', 'orca'] : [opts.target];
  const resolved = targets.map((target) => ({
    target,
    dir: target === 'orca' ? resolveOrcaDir(opts.orcaDir) : resolveHerdrDir(opts.herdrDir),
  }));

  if (opts.action === 'status') {
    const out = resolved.map(({ target, dir }) => statusShim({ target, targetDir: dir }));
    console.log(JSON.stringify(out.length === 1 ? out[0] : out, null, 2));
    return;
  }

  if (opts.action === 'uninstall') {
    for (const { target, dir } of resolved) {
      const res = uninstallShim({ target, targetDir: dir, noRestart: opts.noRestart });
      const label = target === 'orca' ? 'Orca' : 'Herdr';
      const note = res.restarted
        ? ` (restarted ${label})`
        : res.restartRequired
          ? ` (restart ${label} to unload)`
          : '';
      console.log(
        res.removed ? `Uninstalled ${res.destPath}${note}` : `Nothing to uninstall at ${res.destPath}`,
      );
    }
    return;
  }

  const builtDll = opts.dll ? resolve(opts.dll) : buildShimDll();
  for (const { target, dir } of resolved) {
    const res = installShim({ target, targetDir: dir, dll: builtDll, noRestart: opts.noRestart });
    const label = target === 'orca' ? 'Orca' : 'Herdr';
    const note = res.restarted
      ? ` (restarted ${label})`
      : res.restartRequired
        ? ` (restart ${label} to apply)`
        : '';
    console.log(`Installed ${res.destPath}${note}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
