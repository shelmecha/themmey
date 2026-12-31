#!/usr/bin/env node
// Installs or uninstalls Themmey's Antigravity CLI plugin (~/.gemini/config/plugins/themmey)
// and optional native Herdr GPUI mods: the theme picker (~/.config/herdr-app/mods/themmey), the pane header
// (~/.config/herdr-app/mods/themmey-pane) and its color popup (~/.config/herdr-app/mods/themmey-pane-colors).
import { createHash } from 'node:crypto';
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
const HERDR_PANE_SRC = join(HERDR_MOD_SRC, 'pane-header');
const HERDR_COLORS_SRC = join(HERDR_MOD_SRC, 'pane-colors');
// Herdr replaces only the mods and layouts it ships. A mod under Themmey's own name and a layout the user
// duplicated stay as they are across app updates, so the pane header is wired through those two.
export const HERDR_PANE_MOD = 'themmey-pane';
// The popup the header's palette button opens. Each pick is stored in Herdr's shared.json (key `themmey.pane-colors`),
// outside every mod folder, so a reinstall or an update never loses a pane's color.
export const HERDR_COLORS_MOD = 'themmey-pane-colors';
// Files both mods carry: the color logic and the per-era title bar data (copied), and the generated theme colors.
const PANE_SHARED_FILES = ['header-colors.js', 'os-chips.js'];
const PANE_GENERATED_FILE = 'header-themes.js';
// The shipped header that herdr-mod/pane-header/main.js starts from (sha256 of its main.js with LF line ends).
// `--status` compares it with the installed app, to show when Herdr's own header has moved on.
const HERDR_PANE_BASE = {
  mod: 'sheet-pane',
  version: '0.1.21',
  sha256: '3f4fc6b041338fd9511d61dee305f0a7e5e01e1ac0f8b7b68c533f8bde7e64ae',
};
// Settings > Look > Pane header, read by the mod through layoutOptions().pane_header.
export const HERDR_PANE_OPTION = {
  kind: 'choice',
  label: 'Pane header',
  description: "What each pane's header shows. Click the name to copy the path, right-click it to rename the pane.",
  default: 'path',
  choices: [
    { value: 'path', label: 'Name and path' },
    { value: 'name', label: 'Name only' },
    { value: 'color', label: 'Colored name' },
  ],
};

// Settings > Look > Text render, synced live to Themmey + render.json across all themes (OS and non-OS).
export const HERDR_RENDER_OPTION = {
  kind: 'choice',
  label: 'Text render',
  description: 'Modern (smooth) or Retro (crisp 1-bit) on any theme. Auto uses Modern normally and era rendering on OS themes.',
  default: 'auto',
  choices: [
    { value: 'auto', label: 'Auto' },
    { value: 'grayscale', label: 'Modern' },
    { value: 'aliased', label: 'Retro' },
  ],
};

// Earlier Text render option shapes so plain reinstalls upgrade them while leaving user-edited options alone.
const HERDR_RENDER_OPTION_PRIOR = [
  {
    kind: 'choice',
    label: 'Text render',
    description: 'How terminal text renders on non-OS themes. OS themes keep their authentic era rendering.',
    default: 'grayscale',
    choices: [
      { value: 'grayscale', label: 'Grayscale' },
      { value: 'crisp', label: 'Crisp' },
      { value: 'cleartype', label: 'ClearType' },
      { value: 'aliased', label: 'Aliased' },
    ],
  },
  {
    kind: 'choice',
    label: 'Text render',
    description: "How terminal text renders across all themes. Auto uses each theme's default (era rendering on OS themes).",
    default: 'auto',
    choices: [
      { value: 'auto', label: 'Auto' },
      { value: 'grayscale', label: 'Grayscale' },
      { value: 'crisp', label: 'Crisp' },
      { value: 'cleartype', label: 'ClearType' },
      { value: 'aliased', label: 'Aliased' },
    ],
  },
];

// What Settings > Look > Pane header said in earlier releases: a layout that still holds one of these gets the current text.
const HERDR_PANE_OPTION_PRIOR_DESCRIPTIONS = ["What each pane's header shows. Right-click the name to copy the path."];
// Option objects compared by content, so a layout file with its keys in another order still counts as the same.
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
const sameOption = (a, b) => canonical(a) === canonical(b);
function isThemmeyPaneOption(option) {
  const text = canonical(option);
  return [HERDR_PANE_OPTION.description, ...HERDR_PANE_OPTION_PRIOR_DESCRIPTIONS].some((description) => text === canonical({ ...HERDR_PANE_OPTION, description }));
}
function isThemmeyRenderOption(option) {
  const text = canonical(option);
  return [HERDR_RENDER_OPTION, ...HERDR_RENDER_OPTION_PRIOR].some((candidate) => text === canonical(candidate));
}

const RUNTIME_FILES = [
  'hooks/theme.ts',
  'hooks/themes.ts',
  'hooks/fonts.ts',
  'hooks/gallery.ts',
  'hooks/labels.ts',
  'hooks/updates.ts',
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
    paneHeaderLayout: null,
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
    } else if (a === '--herdr-pane-header') {
      const val = argv[++i];
      if (!val || val.startsWith('--')) throw new Error('--herdr-pane-header requires a Herdr layout name');
      opts.paneHeaderLayout = val;
    } else if (a.startsWith('--herdr-pane-header=')) {
      opts.paneHeaderLayout = a.slice('--herdr-pane-header='.length);
      if (!opts.paneHeaderLayout) throw new Error('--herdr-pane-header requires a Herdr layout name');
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

// The theme colors the pane header and its color popup derive their chips from, and the selection color that tells
// which catalog theme is on screen (Herdr's theme is always named "themmey"). One entry per catalog theme.
export function buildHeaderThemesModule() {
  const compact = readThemes().map((t) => ({
    slug: t.slug,
    dark: Boolean(t.dark),
    os: t.os ?? (t.windows ? 'windows' : undefined),
    sel: String(t.colors.selection).slice(0, 7).toLowerCase(),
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
    },
  }));
  return `// Generated by agy-plugin/install.mjs from hooks/themes.ts. Do not edit by hand.\nexport const HEADER_THEMES = ${JSON.stringify(compact)};\n`;
}

// Writes the pane header mod and its color popup, each a folder of its own with the shared files beside it.
function installHerdrPaneMods(herdrHome, cliTarget) {
  const modsDir = join(herdrHome, 'mods');
  const generated = buildHeaderThemesModule();
  for (const [name, src, extra] of [[HERDR_PANE_MOD, HERDR_PANE_SRC, ['palette.svg']], [HERDR_COLORS_MOD, HERDR_COLORS_SRC, []]]) {
    const dir = join(modsDir, name);
    mkdirSync(dir, { recursive: true });
    for (const file of ['mod.json', 'main.js']) cpSync(join(src, file), join(dir, file), { force: true });
    for (const file of extra) cpSync(join(src, file), join(dir, file), { force: true });
    for (const file of PANE_SHARED_FILES) cpSync(join(HERDR_PANE_SRC, file), join(dir, file), { force: true });
    writeFileSync(join(dir, PANE_GENERATED_FILE), generated, 'utf8');
    if (name === HERDR_PANE_MOD && cliTarget) {
      writeFileSync(join(dir, 'cli-path.js'), `export const CLI_PATH = ${JSON.stringify(cliTarget)};\n`, 'utf8');
    }
  }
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
    ['hooks/updates.ts', 'updates.mjs', false],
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

function writeTextAtomic(path, text) {
  const tmp = `${path}.tmp-${process.pid}-${Date.now()}`;
  try {
    writeFileSync(tmp, text, 'utf8');
    renameSync(tmp, path);
  } catch (err) {
    try { unlinkSync(tmp); } catch {}
    throw err;
  }
}

// Every `pane.header.content` in a layout, including the ones an option's `set` block swaps in.
function paneHeaderContents(node, found = []) {
  if (Array.isArray(node)) {
    for (const item of node) paneHeaderContents(item, found);
    return found;
  }
  if (!node || typeof node !== 'object') return found;
  const content = node.pane?.header?.content;
  if (content && typeof content === 'object' && typeof content.mod === 'string') found.push(content);
  for (const value of Object.values(node)) paneHeaderContents(value, found);
  return found;
}

function readHerdrLayout(path) {
  const raw = readFileSync(path, 'utf8');
  const layout = JSON.parse(raw);
  if (!layout || typeof layout !== 'object' || Array.isArray(layout)) throw new Error('not a JSON object');
  return { raw, layout };
}

function writeHerdrLayout(path, raw, layout) {
  writeTextAtomic(path, JSON.stringify(layout, null, 2) + (raw.endsWith('\n') ? '\n' : ''));
}

function herdrLayoutNames(herdrHome) {
  const dir = join(herdrHome, 'layouts');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -'.json'.length));
}

/**
 * Points a duplicated Herdr layout's pane header to Themmey's header mod and adds the Settings > Look option.
 * A layout that Herdr ships is refused: Herdr restores its own layouts when they are edited.
 */
export function wireHerdrPaneHeader(herdrHome, layoutName) {
  // A layout name is a file name in Herdr's layouts folder, never a path.
  if (!layoutName || /[\\/:*?"<>|]/.test(layoutName) || /^\.+$/.test(layoutName)) throw new Error(`Invalid Herdr layout name: ${layoutName}`);
  const path = join(herdrHome, 'layouts', `${layoutName}.json`);
  if (!existsSync(path)) throw new Error(`Herdr layout not found: ${path}`);
  let raw;
  let layout;
  try {
    ({ raw, layout } = readHerdrLayout(path));
  } catch (err) {
    throw new Error(`Cannot read Herdr layout ${path}: ${err.message}`);
  }
  if (!layout.cloned_from) {
    throw new Error(`"${layoutName}" is not a duplicated layout. Herdr restores its own layouts when they are edited: duplicate the layout in Herdr (palette: Duplicate layout), then pass the duplicate's name.`);
  }
  const headers = paneHeaderContents(layout).filter((content) => content.mod === HERDR_PANE_BASE.mod || content.mod === HERDR_PANE_MOD);
  if (headers.length === 0) throw new Error(`"${layoutName}" has no ${HERDR_PANE_BASE.mod} pane header to replace.`);
  if (layout.options !== undefined && (!layout.options || typeof layout.options !== 'object' || Array.isArray(layout.options))) {
    throw new Error(`"${layoutName}" has options that are not an object.`);
  }
  let changed = false;
  for (const content of headers) {
    if (content.mod === HERDR_PANE_MOD) continue;
    content.mod = HERDR_PANE_MOD;
    changed = true;
  }
  if (!layout.options) layout.options = {};
  // An option still worded as an earlier release wrote it takes the current wording; one the person edited stays.
  if (!layout.options.pane_header || (isThemmeyPaneOption(layout.options.pane_header) && !sameOption(layout.options.pane_header, HERDR_PANE_OPTION))) {
    layout.options.pane_header = structuredClone(HERDR_PANE_OPTION);
    changed = true;
  }
  if (!layout.options.text_render || (isThemmeyRenderOption(layout.options.text_render) && !sameOption(layout.options.text_render, HERDR_RENDER_OPTION))) {
    layout.options.text_render = structuredClone(HERDR_RENDER_OPTION);
    changed = true;
  }
  if (changed) writeHerdrLayout(path, raw, layout);
  return { layout: layoutName, path, changed };
}

/** Every layout already wired to Themmey's header gets the current Pane header and Text render options when they still
 *  hold an earlier release's wording (or when Text render is not present yet); options the person edited stay. */
export function refreshHerdrPaneOptions(herdrHome) {
  const refreshed = [];
  for (const name of herdrPaneHeaderLayouts(herdrHome)) {
    const path = join(herdrHome, 'layouts', `${name}.json`);
    try {
      const { raw, layout } = readHerdrLayout(path);
      if (layout.options !== undefined && (!layout.options || typeof layout.options !== 'object' || Array.isArray(layout.options))) continue;
      let changed = false;
      const option = layout.options?.pane_header;
      if (option && isThemmeyPaneOption(option) && !sameOption(option, HERDR_PANE_OPTION)) {
        layout.options.pane_header = structuredClone(HERDR_PANE_OPTION);
        changed = true;
      }
      if (!layout.options) layout.options = {};
      const renderOpt = layout.options.text_render;
      if (!renderOpt || (isThemmeyRenderOption(renderOpt) && !sameOption(renderOpt, HERDR_RENDER_OPTION))) {
        layout.options.text_render = structuredClone(HERDR_RENDER_OPTION);
        changed = true;
      }
      if (!changed) continue;
      writeHerdrLayout(path, raw, layout);
      refreshed.push(name);
    } catch {
      // An unreadable layout is left as it is.
    }
  }
  return refreshed;
}

/** Layouts whose pane header is Themmey's mod. Unreadable layout files are skipped. */
export function herdrPaneHeaderLayouts(herdrHome) {
  return herdrLayoutNames(herdrHome).filter((name) => {
    try {
      const { layout } = readHerdrLayout(join(herdrHome, 'layouts', `${name}.json`));
      return paneHeaderContents(layout).some((content) => content.mod === HERDR_PANE_MOD);
    } catch {
      return false;
    }
  });
}

// Uninstall: a layout must not keep a header mod that is gone, so it goes back to the header Herdr ships.
function unwireHerdrPaneHeader(herdrHome) {
  const restored = [];
  for (const name of herdrPaneHeaderLayouts(herdrHome)) {
    const path = join(herdrHome, 'layouts', `${name}.json`);
    const { raw, layout } = readHerdrLayout(path);
    let changed = false;
    for (const content of paneHeaderContents(layout)) {
      if (content.mod !== HERDR_PANE_MOD) continue;
      content.mod = HERDR_PANE_BASE.mod;
      changed = true;
    }
    if (!changed) continue;
    // Options go only when they are still the ones Themmey added.
    if (layout.options && isThemmeyPaneOption(layout.options.pane_header)) {
      delete layout.options.pane_header;
    }
    if (layout.options && isThemmeyRenderOption(layout.options.text_render)) {
      delete layout.options.text_render;
    }
    writeHerdrLayout(path, raw, layout);
    restored.push(name);
  }
  return restored;
}

// 'current': Herdr still ships the header Themmey's was built from. 'changed': Herdr's header has moved on, and
// Themmey's keeps working from its own copy until it is rebuilt on the new one. 'unknown': no shipped header found.
function herdrPaneBaseState(herdrHome) {
  const shipped = join(herdrHome, 'mods', HERDR_PANE_BASE.mod, 'main.js');
  try {
    const text = readFileSync(shipped, 'utf8').replace(/\r\n/g, '\n');
    return createHash('sha256').update(text, 'utf8').digest('hex') === HERDR_PANE_BASE.sha256 ? 'current' : 'changed';
  } catch {
    return 'unknown';
  }
}

export function installAgyAndHerdr(opts = parseInstallArgs([])) {
  // Checked before anything is written: a pane header request that cannot be met installs nothing.
  if (opts.paneHeaderLayout && (opts.skipHerdr || !(opts.herdrExplicit || existsSync(opts.herdrHome)))) {
    throw new Error(opts.skipHerdr
      ? '--herdr-pane-header cannot be used with --skip-herdr.'
      : `--herdr-pane-header needs the Herdr app: ${opts.herdrHome} was not found (pass --herdr-home <path>).`);
  }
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
    // The pane header and its color popup are rewritten from the repo at every install, so a lost or edited copy comes back.
    installHerdrPaneMods(opts.herdrHome, cliTarget);
    refreshHerdrPaneOptions(opts.herdrHome);
    herdrInstalled = true;
  }

  let paneHeader = null;
  if (opts.paneHeaderLayout) paneHeader = wireHerdrPaneHeader(opts.herdrHome, opts.paneHeaderLayout);

  return { pluginDir, herdrModDir: herdrInstalled ? herdrModDir : null, paneHeader };
}

export function uninstallAgyAndHerdr(opts = parseInstallArgs(['--uninstall'])) {
  const commitConfig = prepareAgyConfigUpdate(join(opts.agyConfigDir, 'config.json'), null);
  const pluginDir = join(opts.agyConfigDir, 'plugins', 'themmey');
  const herdrModDir = join(opts.herdrHome, 'mods', 'themmey');
  const herdrPaneDir = join(opts.herdrHome, 'mods', HERDR_PANE_MOD);
  const herdrColorsDir = join(opts.herdrHome, 'mods', HERDR_COLORS_MOD);
  let removedPlugin = false;
  let removedHerdr = false;
  let restoredLayouts = [];
  if (existsSync(pluginDir)) {
    rmSync(pluginDir, { recursive: true, force: true });
    removedPlugin = true;
  }
  commitConfig();
  if (!opts.skipHerdr && existsSync(herdrModDir)) {
    rmSync(herdrModDir, { recursive: true, force: true });
    removedHerdr = true;
  }
  if (!opts.skipHerdr) {
    // Layouts go back to Herdr's header even when the mod folder is already gone.
    restoredLayouts = unwireHerdrPaneHeader(opts.herdrHome);
    // The picks in shared.json stay: they are the person's, and a reinstall picks them up again.
    for (const dir of [herdrPaneDir, herdrColorsDir]) {
      if (!existsSync(dir)) continue;
      rmSync(dir, { recursive: true, force: true });
      removedHerdr = true;
    }
  }
  return { removedPlugin, removedHerdr, restoredLayouts, pluginDir, herdrModDir };
}

export function statusAgyAndHerdr(opts = parseInstallArgs(['--status'])) {
  const pluginDir = join(opts.agyConfigDir, 'plugins', 'themmey');
  const herdrModDir = join(opts.herdrHome, 'mods', 'themmey');
  const herdrPaneDir = join(opts.herdrHome, 'mods', HERDR_PANE_MOD);
  const herdrColorsDir = join(opts.herdrHome, 'mods', HERDR_COLORS_MOD);
  const complete = (dir) => ['mod.json', 'main.js', ...PANE_SHARED_FILES, PANE_GENERATED_FILE].every((file) => existsSync(join(dir, file)));
  return {
    agyInstalled: existsSync(join(pluginDir, 'plugin.json')) && existsSync(join(pluginDir, 'themmey-cli.mjs')),
    pluginDir,
    herdrInstalled: existsSync(join(herdrModDir, 'mod.json')) && existsSync(join(herdrModDir, 'main.js')),
    herdrModDir,
    herdrPaneInstalled: complete(herdrPaneDir) && existsSync(join(herdrPaneDir, 'palette.svg')) && existsSync(join(herdrPaneDir, 'cli-path.js')),
    herdrPaneColorsInstalled: complete(herdrColorsDir),
    herdrPaneLayouts: herdrPaneHeaderLayouts(opts.herdrHome),
    herdrPaneBase: herdrPaneBaseState(opts.herdrHome),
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
  console.log(`Installed agy plugin at ${res.pluginDir}${res.herdrModDir ? ` and Herdr mods at ${res.herdrModDir}, ${HERDR_PANE_MOD} and ${HERDR_COLORS_MOD}` : ''}`);
  if (res.paneHeader) {
    console.log(res.paneHeader.changed
      ? `Herdr layout "${res.paneHeader.layout}" now uses the Themmey pane header (Settings > Look > Pane header)`
      : `Herdr layout "${res.paneHeader.layout}" already uses the Themmey pane header`);
  }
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
