#!/usr/bin/env node
// Installs or uninstalls Themmey's Antigravity CLI plugin (~/.gemini/config/plugins/themmey)
// and optional native Herdr GPUI overlay mod (~/.config/herdr-app/mods/themmey).
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { stripTypeScriptTypes } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readThemes } from '../scripts/build-site-data.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..');
const HERDR_MOD_SRC = join(REPO_ROOT, 'herdr-mod');

const RUNTIME_FILES = [
  'hooks/theme.ts',
  'hooks/themes.ts',
  'hooks/fonts.ts',
  'hooks/gallery.ts',
  'hooks/labels.ts',
  'hooks/register.tsx',
  'types/index.d.ts',
  'agy-statusline/statusline.mjs',
  'orca-sync/orca-plugin.json',
  'orca-sync/src/worker.mjs',
  'orca-settings/sync-orca.mjs',
  'THIRD-PARTY-NOTICES.md',
  'CREDITS.md',
];

export function parseInstallArgs(argv) {
  const home = homedir();
  const opts = {
    action: 'install',
    agyConfigDir: join(home, '.gemini', 'config'),
    herdrHome: process.env.HERDR_APP_HOME || join(home, '.config', 'herdr-app'),
    herdrExplicit: false,
    skipHerdr: false,
    syncFonts: true,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--install') opts.action = 'install';
    else if (a === '--uninstall') opts.action = 'uninstall';
    else if (a === '--status') opts.action = 'status';
    else if (a === '--skip-herdr') opts.skipHerdr = true;
    else if (a === '--skip-font-sync') opts.syncFonts = false;
    else if (a === '--agy-config-dir') {
      const val = argv[++i];
      if (!val) throw new Error('--agy-config-dir requires a path');
      opts.agyConfigDir = resolve(val);
    } else if (a.startsWith('--agy-config-dir=')) {
      opts.agyConfigDir = resolve(a.slice('--agy-config-dir='.length));
    } else if (a === '--herdr-home') {
      const val = argv[++i];
      if (!val) throw new Error('--herdr-home requires a path');
      opts.herdrHome = resolve(val);
      opts.herdrExplicit = true;
    } else if (a.startsWith('--herdr-home=')) {
      opts.herdrHome = resolve(a.slice('--herdr-home='.length));
      opts.herdrExplicit = true;
    } else {
      throw new Error(`Unknown option: ${a}`);
    }
  }
  return opts;
}

function prepareAgyConfigUpdate(configPath, enabled) {
  let cfg = {};
  if (existsSync(configPath)) {
    const raw = readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`Refusing to overwrite non-object config at ${configPath}`);
    }
    cfg = parsed;
  }
  const plugins = cfg.plugins && typeof cfg.plugins === 'object' && !Array.isArray(cfg.plugins) ? { ...cfg.plugins } : {};
  if (enabled === null) {
    delete plugins.themmey;
  } else {
    plugins.themmey = { ...(plugins.themmey || {}), enabled };
  }
  cfg.plugins = plugins;
  return () => {
    mkdirSync(dirname(configPath), { recursive: true });
    const tmp = `${configPath}.tmp-${process.pid}-${Date.now()}`;
    const out = JSON.stringify(cfg, null, 2) + '\n';
    try {
      writeFileSync(tmp, out, 'utf8');
      renameSync(tmp, configPath);
    } catch (err) {
      try { unlinkSync(tmp); } catch {}
      throw err;
    }
  };
}

function readDefaultOsFonts(platform = process.platform) {
  const fontsRaw = readFileSync(join(REPO_ROOT, 'hooks', 'fonts.ts'), 'utf8');
  const bundledFamilies = new Map();
  const bundledBlock = fontsRaw.match(/export const BUNDLED_FONTS[\s\S]*?\] as const/);
  if (bundledBlock) {
    const entryRe = /id:\s*'([^']+)'[\s\S]*?family:\s*'([^']+)'/g;
    let m;
    while ((m = entryRe.exec(bundledBlock[0])) !== null) {
      bundledFamilies.set(m[1], m[2]);
    }
  }
  const map = {};
  const targetsBlock = fontsRaw.match(/export const THEME_FONT_TARGETS[\s\S]*?^\}/m);
  if (targetsBlock) {
    const itemRe = /'([^']+)':\s*\{([\s\S]*?)\n  \},/g;
    let m;
    while ((m = itemRe.exec(targetsBlock[0])) !== null) {
      const slug = m[1];
      const body = m[2];
      const osMatch = body.match(/os:\s*'([^']+)'/);
      const bundledMatch = body.match(/bundledId:\s*'([^']+)'/);
      const nativeMatch = body.match(/nativeFaces:\s*\[([^\]]+)\]/);
      const nativeFace = nativeMatch?.[1]?.match(/'([^']+)'/)?.[1];
      const bundledFace = bundledMatch ? bundledFamilies.get(bundledMatch[1]) : undefined;
      const os = osMatch?.[1];
      const useNative =
        nativeFace &&
        ((platform === 'win32' && os === 'windows') ||
          (platform === 'darwin' && os === 'mac'));
      const face = useNative ? nativeFace : (bundledFace || nativeFace);
      if (face) map[slug] = face;
    }
  }
  return map;
}

export function buildCatalogModule() {
  const osFonts = readDefaultOsFonts();
  const compact = readThemes().map((t) => ({
    slug: t.slug,
    label: t.label,
    dark: Boolean(t.dark),
    os: t.os ?? (t.windows ? 'windows' : undefined),
    windows: Boolean(t.windows),
    ...(osFonts[t.slug] ? { font: osFonts[t.slug] } : {}),
    colors: {
      bg: t.colors.bg,
      fg: t.colors.fg,
      accent: t.colors.accent,
      red: t.colors.red,
      green: t.colors.green,
      yellow: t.colors.yellow,
      blue: t.colors.blue,
      cyan: t.colors.cyan,
      magenta: t.colors.magenta,
      muted: t.colors.muted,
    },
  }));
  return `// Generated by agy-plugin/install.mjs from hooks/themes.ts. Do not edit by hand.\nexport const CATALOG = ${JSON.stringify(compact)};\n`;
}

const CLAUDE_CODE_STUB = `export const atom = (def, fallback) => ({ ...def, fallback });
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

function compileRuntimeModules(runtimeDir) {
  const compiledDir = join(runtimeDir, 'compiled');
  rmSync(compiledDir, { recursive: true, force: true });
  mkdirSync(compiledDir, { recursive: true });
  writeFileSync(join(compiledDir, 'claude-code.mjs'), CLAUDE_CODE_STUB, 'utf8');

  const hookFiles = [
    ['hooks/themes.ts', 'themes.mjs', false],
    ['hooks/theme.ts', 'theme.mjs', false],
    ['hooks/fonts.ts', 'fonts.mjs', false],
    ['hooks/gallery.ts', 'gallery.mjs', false],
    ['hooks/labels.ts', 'labels.mjs', false],
    ['hooks/register.tsx', 'register.mjs', true],
  ];
  for (const [relSrc, outName, isRegister] of hookFiles) {
    let raw = readFileSync(join(runtimeDir, relSrc), 'utf8');
    if (isRegister) {
      const uiIdx = raw.indexOf("  on('ui.render', { component: 'Pane'");
      if (uiIdx < 0) throw new Error('hooks/register.tsx missing Pane render marker');
      raw = raw.slice(0, uiIdx) + '\n}\n';
    }
    const stripped = stripTypeScriptTypes(raw)
      .replace(/(from\s+['"])claude-code(['"])/g, '$1./claude-code.mjs$2')
      .replace(/(from\s+['"])(\.\/[a-zA-Z0-9_-]+)(['"])/g, '$1$2.mjs$3');
    writeFileSync(join(compiledDir, outName), stripped, 'utf8');
  }
}

export function installAgyAndHerdr(opts = parseInstallArgs([])) {
  const commitConfig = prepareAgyConfigUpdate(join(opts.agyConfigDir, 'config.json'), true);
  const pluginDir = join(opts.agyConfigDir, 'plugins', 'themmey');
  mkdirSync(join(pluginDir, 'assets'), { recursive: true });
  mkdirSync(join(pluginDir, 'skills', 'themmey'), { recursive: true });

  for (const rel of ['plugin.json', 'hooks.json', 'agy-hook.mjs', 'themmey-cli.mjs', 'assets/logo.svg', 'skills/themmey/SKILL.md']) {
    cpSync(join(HERE, rel), join(pluginDir, rel), { force: true });
  }

  const runtimeDir = join(pluginDir, 'runtime');
  for (const rel of RUNTIME_FILES) {
    const dst = join(runtimeDir, rel);
    mkdirSync(dirname(dst), { recursive: true });
    cpSync(join(REPO_ROOT, rel), dst, { force: true });
  }
  compileRuntimeModules(runtimeDir);

  const fontsSrc = join(REPO_ROOT, 'docs', 'fonts');
  const fontsDst = join(runtimeDir, 'docs', 'fonts');
  if (existsSync(fontsSrc)) {
    rmSync(fontsDst, { recursive: true, force: true });
    mkdirSync(fontsDst, { recursive: true });
    cpSync(fontsSrc, fontsDst, { recursive: true, force: true });
  }

  commitConfig();

  let herdrInstalled = false;
  const herdrModDir = join(opts.herdrHome, 'mods', 'themmey');
  if (!opts.skipHerdr && (opts.herdrExplicit || existsSync(opts.herdrHome))) {
    mkdirSync(herdrModDir, { recursive: true });
    cpSync(join(HERDR_MOD_SRC, 'mod.json'), join(herdrModDir, 'mod.json'), { force: true });
    cpSync(join(HERDR_MOD_SRC, 'main.js'), join(herdrModDir, 'main.js'), { force: true });
    writeFileSync(join(herdrModDir, 'catalog.js'), buildCatalogModule(), 'utf8');
    const cliTarget = join(pluginDir, 'themmey-cli.mjs').replace(/\\/g, '/');
    writeFileSync(join(herdrModDir, 'cli-path.js'), `export const CLI_PATH = ${JSON.stringify(cliTarget)};\n`, 'utf8');
    // Herdr loads .ttf/.otf files from mods/*/fonts/ live on every look change, whereas newly installed
    // OS fonts are not seen by Herdr's terminal font validator until restart.
    const herdrFontsDst = join(herdrModDir, 'fonts');
    rmSync(herdrFontsDst, { recursive: true, force: true });
    if (existsSync(fontsSrc)) {
      mkdirSync(herdrFontsDst, { recursive: true });
      for (const name of readdirSync(fontsSrc)) {
        if (!/\.(ttf|otf)$/i.test(name)) continue;
        cpSync(join(fontsSrc, name), join(herdrFontsDst, name), { force: true });
      }
    }
    herdrInstalled = true;
  }

  return { pluginDir, herdrModDir: herdrInstalled ? herdrModDir : null };
}

export function uninstallAgyAndHerdr(opts = parseInstallArgs(['--uninstall'])) {
  const commitConfig = prepareAgyConfigUpdate(join(opts.agyConfigDir, 'config.json'), null);
  const pluginDir = join(opts.agyConfigDir, 'plugins', 'themmey');
  const herdrModDir = join(opts.herdrHome, 'mods', 'themmey');
  let removedPlugin = false;
  let removedHerdr = false;
  if (existsSync(pluginDir)) {
    rmSync(pluginDir, { recursive: true, force: true });
    removedPlugin = true;
  }
  commitConfig();
  if (!opts.skipHerdr && existsSync(herdrModDir)) {
    rmSync(herdrModDir, { recursive: true, force: true });
    removedHerdr = true;
  }
  return { removedPlugin, removedHerdr, pluginDir, herdrModDir };
}

export function statusAgyAndHerdr(opts = parseInstallArgs(['--status'])) {
  const pluginDir = join(opts.agyConfigDir, 'plugins', 'themmey');
  const herdrModDir = join(opts.herdrHome, 'mods', 'themmey');
  return {
    agyInstalled: existsSync(join(pluginDir, 'plugin.json')) && existsSync(join(pluginDir, 'themmey-cli.mjs')),
    pluginDir,
    herdrInstalled: existsSync(join(herdrModDir, 'mod.json')) && existsSync(join(herdrModDir, 'main.js')),
    herdrModDir,
  };
}

export function main(argv = process.argv.slice(2)) {
  const opts = parseInstallArgs(argv);
  if (opts.action === 'status') {
    console.log(JSON.stringify(statusAgyAndHerdr(opts), null, 2));
    return;
  }
  if (opts.action === 'uninstall') {
    const res = uninstallAgyAndHerdr(opts);
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  const res = installAgyAndHerdr(opts);
  console.log(`Installed agy plugin at ${res.pluginDir}${res.herdrModDir ? ` and Herdr mod at ${res.herdrModDir}` : ''}`);
  // An update ships new or replaced bundled fonts: bring the user's Themmey fonts up to date with it.
  if (opts.syncFonts) {
    const sync = spawnSync(process.execPath, [join(res.pluginDir, 'themmey-cli.mjs'), 'fonts', 'sync'], { encoding: 'utf8' });
    const line = (sync.stdout || sync.stderr || '').trim().split(/\r?\n/).filter((l) => l && !/ExperimentalWarning|trace-warnings/.test(l)).at(-1);
    if (line) console.log(line);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
