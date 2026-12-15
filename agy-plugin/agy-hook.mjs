#!/usr/bin/env node
// PreInvocation hook for Antigravity CLI (/themmey ...).
// Handles theme switching, favorites, lists, or opening the native Herdr GPU picker at 0 model tokens.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  enqueuePendingFontPrompt,
  hasPendingFontPrompt,
  parseCliArgs,
  removePendingFontPrompt,
  resolveThemeMatch,
  runThemmeyCli,
  withFileLock,
} from './themmey-cli.mjs';

const MAX_SESSIONS = 200;

export function unwrapAgyUserPrompt(raw) {
  if (Array.isArray(raw)) {
    raw = raw.map((p) => (typeof p === 'string' ? p : (p?.type === 'text' && typeof p.text === 'string' ? p.text : ''))).filter(Boolean).join('\n');
  }
  if (typeof raw !== 'string') return '';
  if (!/<USER_REQUEST>/i.test(raw)) return raw;
  // Strip wrapper tags only outside an explicit <USER_REQUEST>...</USER_REQUEST> envelope so inline blocks cannot mutate normal prose into a command.
  const strippedOuter = raw
    .replace(/^(?:\s*<(ADDITIONAL_METADATA|USER_SETTINGS_CHANGE|SYSTEM_MESSAGE)>[\s\S]*?<\/\1>\s*)+/i, '')
    .replace(/(?:\s*<(ADDITIONAL_METADATA|USER_SETTINGS_CHANGE|SYSTEM_MESSAGE)>[\s\S]*?<\/\1>\s*)+$/i, '')
    .trim();
  const m = /^<USER_REQUEST>([\s\S]*)<\/USER_REQUEST>$/i.exec(strippedOuter);
  return m ? m[1].trim() : raw;
}

export function extractThemmeyCommand(rawPrompt, opts = {}) {
  const trimmed = unwrapAgyUserPrompt(rawPrompt).trim();
  if (!trimmed) return null;
  // Interactive plan mode prefixes subsequent inputs with /plan. Only unwrap the
  // read-only picker command, never a theme change or font installation.
  if (/^\/plan[ \t]+\/(?:themmey:)?themmey(?:[ \t]+(?:open|picker))?$/i.test(trimmed)) return '';
  const direct = /^\/(?:themmey:)?themmey(?:[ \t]+([^\r\n]*))?$/i.exec(trimmed);
  if (direct) return (direct[1] ?? '').trim();
  // Only honor skill-expansion marker when Antigravity explicitly marks a skill invocation.
  if (opts.trustedSkill === true) {
    const after = trimmed.split('<!-- agy-themmey-skill -->').pop() || '';
    const lines = after.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('Run `node '));
    const last = lines.at(-1) || '';
    const m = /^(?:user(?:\s+request|\s+input|\s+arguments?)?|arguments?|args?)\s*:\s*(.*)$/i.exec(last);
    const val = m ? m[1].trim() : last;
    return val.replace(/^\/(?:themmey:)?themmey\s*/i, '').trim();
  }
  return null;
}

function readJsonObj(file) {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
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

function alreadyHandledUserStep(cid, transcriptPath, stateFile, data, rawPrompt) {
  if (typeof data?.invocationNum === 'number' && data.invocationNum > 1) return true;
  if (!cid) return false;
  let lastUserStep = -1;
  let stepKey = null;
  let hasPostUserSteps = false;
  if (typeof transcriptPath === 'string' && transcriptPath) {
    try {
      const raw = readFileSync(transcriptPath, 'utf8');
      for (const line of raw.split(/\r?\n/)) {
        if (!line.trim()) continue;
        try {
          const entry = JSON.parse(line);
          if (typeof entry?.step_index !== 'number') continue;
          if (entry.source === 'USER_EXPLICIT') {
            lastUserStep = entry.step_index;
            hasPostUserSteps = false;
          } else if (lastUserStep >= 0 && entry.step_index > lastUserStep) {
            hasPostUserSteps = true;
          }
        } catch {}
      }
      if (lastUserStep >= 0) stepKey = `step:${lastUserStep}`;
    } catch {}
  }
  const initNum = typeof data?.initialNumSteps === 'number' && Number.isFinite(data.initialNumSteps) && data.initialNumSteps >= 0
    ? data.initialNumSteps
    : null;
  const initKey = initNum !== null ? `init:${initNum}` : null;
  const normPrompt = unwrapAgyUserPrompt(rawPrompt);
  const promptStr = normPrompt || (Array.isArray(rawPrompt) ? JSON.stringify(rawPrompt) : String(rawPrompt ?? ''));
  const promptKey = `prompt:${createHash('sha256').update(promptStr).digest('hex').slice(0, 16)}`;

  const saveSeen = (seen, entry) => {
    seen[cid] = entry;
    const kept = Object.entries(seen).slice(-MAX_SESSIONS);
    writeAtomic(stateFile, JSON.stringify(Object.fromEntries(kept)) + '\n');
  };

  try {
    return withFileLock(`${stateFile}.lock`, (isHeld) => {
      if (!isHeld()) throw new Error('Themmey step lock lost');
      const seen = readJsonObj(stateFile);
      const prev = Object.hasOwn(seen, cid) ? seen[cid] : undefined;
      const prevStepNum = typeof prev?.stepNum === 'number' ? prev.stepNum : null;
      const prevInitNum = typeof prev?.initNum === 'number' ? prev.initNum : null;
      const prevRecent = Array.isArray(prev?.recent) ? prev.recent.filter((x) => typeof x === 'string') : [];
      const token = initKey ? `i:${initKey}|${promptKey}` : null;
      // Reject provably older transcript steps or older initialNumSteps wakeups replayed after newer turns.
      if (lastUserStep >= 0 && prevStepNum !== null && lastUserStep < prevStepNum) {
        return true;
      }
      if (initNum !== null && prevInitNum !== null && initNum < prevInitNum) {
        return true;
      }
      if (token && prevRecent.includes(token)) {
        return true;
      }
      const nextInitNum = initNum !== null ? Math.max(initNum, prevInitNum ?? -1) : prevInitNum;
      const nextRecent = token ? [...prevRecent, token].slice(-24) : prevRecent;
      if (prev && typeof prev === 'object' && !Array.isArray(prev)) {
        const samePrompt = prev.promptKey === promptKey;
        // agy currently numbers the first invocation 0. Older clients also sent 1.
        const isMidTurnLoop = hasPostUserSteps && data.invocationNum !== 0 && data.invocationNum !== 1;
        const initAdvanced = Boolean(!isMidTurnLoop && initKey && prev.initKey && initKey !== prev.initKey);
        const stepAdvanced = Boolean(stepKey && prev.stepKey && stepKey !== prev.stepKey);
        if (samePrompt && !initAdvanced && (!stepAdvanced || prev.awaitingCatchup || isMidTurnLoop)) {
          const absorbedCatchup = Boolean(prev.awaitingCatchup && stepKey && stepKey !== prev.stepKey);
          if (absorbedCatchup || (stepKey && !prev.stepKey) || (initKey && !prev.initKey) || (token && !prevRecent.includes(token))) {
            if (!isHeld()) throw new Error('Themmey step lock lost');
            saveSeen(seen, {
              stepKey: stepKey || prev.stepKey || null,
              stepNum: lastUserStep >= 0 ? lastUserStep : prevStepNum,
              initKey: initKey || prev.initKey || null,
              initNum: nextInitNum,
              promptKey,
              awaitingCatchup: absorbedCatchup ? false : Boolean(prev.awaitingCatchup),
              recent: nextRecent,
            });
          }
          return true;
        }
      }
      if (!isHeld()) throw new Error('Themmey step lock lost');
      const prevStep = prev && typeof prev === 'object' && !Array.isArray(prev) ? prev.stepKey : null;
      const awaitingCatchup = !stepKey || (prevStep !== null && stepKey === prevStep);
      const nextStepNum = lastUserStep >= 0 ? lastUserStep : prevStepNum;
      saveSeen(seen, {
        stepKey,
        stepNum: nextStepNum,
        initKey,
        initNum: nextInitNum,
        promptKey,
        awaitingCatchup,
        recent: nextRecent,
      });
      return false;
    });
  } catch {
    // A broken step cache is not a replay. Do not pass a local command on to the model.
    throw new Error('Themmey step cache unavailable');
  }
}

function terminateWithMarkdown(md) {
  // A bare terminate leaves only the user step. agy can discard that IDLE update as
  // predating the prompt, so every handled command needs a completion step.
  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: md,
        },
      },
    ],
    terminationBehavior: 'terminate',
  };
}

function splitTokens(argStr) {
  const out = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(argStr)) !== null) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

function herdrAppExe(env) {
  const localApp = env.LOCALAPPDATA ? join(env.LOCALAPPDATA, 'Programs', 'herdr-app', 'herdr-app.exe') : '';
  return localApp && existsSync(localApp) ? localApp : 'herdr-app';
}

function defaultHerdrExec(env, args, timeout = 2500) {
  const exe = herdrAppExe(env);
  const res = spawnSync(exe, args, {
    encoding: 'utf8',
    env,
    windowsHide: true,
    timeout,
  });
  return {
    status: typeof res.status === 'number' ? res.status : 1,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
  };
}

function parseJsonSafe(raw) {
  try {
    return JSON.parse(String(raw || ''));
  } catch {
    return null;
  }
}

function hasThemmeyOverlay(statusJson) {
  const overlays = statusJson?.overlays;
  if (!Array.isArray(overlays)) return false;
  return overlays.some((o) => o === 'themmey' || o?.name === 'themmey' || o?.id === 'themmey');
}

function tryOpenHerdrPicker(env, home, opts = {}) {
  const herdrHome = env.HERDR_APP_HOME || join(home, '.config', 'herdr-app');
  if (!existsSync(join(herdrHome, 'mods', 'themmey', 'main.js'))) return false;
  const execHerdr = opts.herdrExec || ((args) => defaultHerdrExec(env, args));
  // mod.open toggles an existing picker closed. A repeated slash command should leave it open.
  const status = execHerdr(['status']);
  const current = status?.status === 0 ? parseJsonSafe(status.stdout) : null;
  if (!Array.isArray(current?.overlays)) return false;
  if (hasThemmeyOverlay(current)) return true;
  return execHerdr(['do', 'mod.open', '{"name":"themmey"}'])?.status === 0;
}

export async function tryOpenHerdrFontPrompt(env, home, target, stateBeforeEnqueue, opts = {}) {
  const herdrHome = env.HERDR_APP_HOME || join(home, '.config', 'herdr-app');
  if (!existsSync(join(herdrHome, 'mods', 'themmey', 'main.js'))) return false;
  const execHerdr = opts.herdrExec || ((args) => defaultHerdrExec(env, args));
  const statusRes = execHerdr(['status']);
  if (!statusRes || statusRes.status !== 0) return false;
  const statusJson = parseJsonSafe(statusRes.stdout);
  const wasOpen = hasThemmeyOverlay(statusJson);

  const enq = enqueuePendingFontPrompt(home, {
    slug: target.slug,
    label: target.label,
    targetFont: target.targetFont,
    targetFontId: target.targetFontId,
    fallbackFont: target.fallbackFont,
  });
  if (!enq.ok) return false;
  const promptId = enq.id;
  const delayMs = typeof opts.handoffDelayMs === 'number' ? opts.handoffDelayMs : 75;

  if (!wasOpen) {
    const openRes = execHerdr(['do', 'mod.open', '{"name":"themmey"}']);
    if (!openRes || openRes.status !== 0) {
      removePendingFontPrompt(home, promptId);
      return false;
    }
    return true;
  }

  if (stateBeforeEnqueue?.pendingFontPrompt) {
    if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
    const recheckState = await runThemmeyCli(['state', '--json'], { env, storePath: opts.storePath, root: opts.root }).catch(() => null);
    const recheckStatus = execHerdr(['status']);
    const recheckJson = recheckStatus?.status === 0 ? parseJsonSafe(recheckStatus.stdout) : null;
    const stillQueued = hasPendingFontPrompt(home, promptId) || recheckState?.pendingFontPrompt?.id === promptId;
    if (stillQueued && (!recheckStatus || recheckStatus.status !== 0 || !hasThemmeyOverlay(recheckJson))) {
      const reopenRes = execHerdr(['do', 'mod.open', '{"name":"themmey"}']);
      if (!reopenRes || reopenRes.status !== 0) {
        removePendingFontPrompt(home, promptId);
        return false;
      }
    }
    return true;
  }

  const toggleRes = execHerdr(['do', 'mod.open', '{"name":"themmey"}']);
  if (!toggleRes || toggleRes.status !== 0) {
    removePendingFontPrompt(home, promptId);
    return false;
  }
  if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
  const afterStatus = execHerdr(['status']);
  const afterJson = afterStatus?.status === 0 ? parseJsonSafe(afterStatus.stdout) : null;
  if (afterStatus?.status === 0 && !hasThemmeyOverlay(afterJson)) {
    const reopenRes = execHerdr(['do', 'mod.open', '{"name":"themmey"}']);
    if (!reopenRes || reopenRes.status !== 0) {
      removePendingFontPrompt(home, promptId);
      return false;
    }
  }
  return true;
}

function formatStatusMarkdown(st) {
  const favs = st.favorites?.length ? st.favorites.map((s) => `\`${s}\``).join(', ') : '_none yet_';
  const osTag = st.os ?? (st.windows ? 'windows' : null);
  const badge = [st.dark ? 'dark' : 'light', osTag, `font:${st.windowsFont ? 'on' : 'off'}`].filter(Boolean).join(' · ');
  const counts = st.counts || {};
  const osCount = counts.os ?? ((counts.windows || 0) + (counts.mac || 0) + (counts.linux || 0));
  return [
    `### Themmey — \`${st.label}\` (\`${st.current}\`, ${badge})`,
    '',
    `- **Catalog:** ${counts.dark} dark · ${counts.light} light · ${osCount} OS (${counts.windows} Windows / ${counts.mac} Mac / ${counts.linux} Linux) · Favorites: ${favs}`,
    '- **Commands:** `/themmey <name> [--font|--no-font]` · `/themmey random [dark|light|os|windows|mac|linux|fav]` · `/themmey list [section|query]` · `/themmey fav [name]` · `/themmey fonts [status|install [slug|all]|uninstall|reset]`',
  ].join('\n');
}

function formatFontsMarkdown(res) {
  if (!res.ok) {
    return `**Themmey fonts:** ${res.error || res.message || 'Command failed.'}`;
  }
  if (res.subcommand === 'status') {
    const lines = [
      `### Themmey Retro Fonts (\`font:${res.windowsFont ? 'on' : 'off'}\` · \`dontAsk:${res.fontPromptDontAsk ? 'yes' : 'no'}\` · \`${res.platform}\` · managed: ${res.manifestCount})`,
      '',
    ];
    for (const b of res.bundled || []) {
      const faceNote = b.installedFace ? ` (\`${b.installedFace}\`)` : '';
      const managedNote = b.themmeyManaged ? ' · managed' : '';
      lines.push(`- **${b.displayName}** (\`${b.id}\`): \`${b.status}\`${faceNote}${managedNote} — ${b.themeSlugs.join(', ')}`);
    }
    lines.push('', '- **Commands:** `/themmey fonts install [slug|all]` · `/themmey fonts sync` · `/themmey fonts uninstall` · `/themmey fonts reset`');
    return lines.join('\n');
  }
  const extra = Array.isArray(res.warnings) && res.warnings.length ? `\n\n_Warnings:_ ${res.warnings.join('; ')}` : '';
  return `**${res.message}**${extra}`;
}

function formatListMarkdown(res) {
  const favSet = new Set(res.favorites || []);
  const title = res.section === 'all' && res.query ? `Matches for \`${res.query}\`` : `${res.section.toUpperCase()} themes`;
  if (!res.themes.length) {
    return `No themes match \`${res.query || res.section}\`. Try \`/themmey list dark\`, \`light\`, \`os\`, \`windows\`, \`mac\`, \`linux\`, or \`favorites\`.`;
  }
  const formatRow = (t) => {
    const osTag = t.os ?? (t.windows ? 'windows' : null);
    const osLabel = osTag === 'windows' ? 'win' : osTag;
    const marks = [t.slug === res.current ? '**active**' : null, favSet.has(t.slug) ? '♥' : null, osLabel || (t.dark ? 'dark' : 'light')].filter(Boolean).join(' · ');
    return `- \`/themmey ${t.slug}\` — ${t.label} (${marks})`;
  };
  if (res.section === 'os') {
    const sections = [
      { os: 'windows', title: 'Windows' },
      { os: 'mac', title: 'Mac' },
      { os: 'linux', title: 'Linux' },
    ];
    const lines = [`### ${title} (${res.themes.length})`];
    for (const sec of sections) {
      const items = res.themes.filter((t) => (t.os ?? (t.windows ? 'windows' : null)) === sec.os);
      if (!items.length) continue;
      lines.push('', `#### ${sec.title} (${items.length})`, '', ...items.map(formatRow));
    }
    return lines.join('\n');
  }
  const maxShown = 24;
  const shown = res.themes.slice(0, maxShown);
  const rows = shown.map(formatRow);
  if (res.themes.length > maxShown) {
    rows.push(`- …and ${res.themes.length - maxShown} more (narrow with \`/themmey list <query>\`)`);
  }
  return [`### ${title} (${res.themes.length})`, '', ...rows].join('\n');
}

export async function handlePreInvocation(data, opts = {}) {
  if (!data || typeof data !== 'object') return {};
  const prompt = data.lastUserInput ?? data.prompt;
  const trustedSkill = data.skillName === 'themmey' || data.command === 'themmey';
  const rawArg = extractThemmeyCommand(prompt, { trustedSkill });
  if (rawArg === null) return {};

  try {
    return await handleThemmeyCommand(data, opts, prompt, rawArg);
  } catch {
    return terminateWithMarkdown('Themmey could not finish this command. Try /themmey again.');
  }
}

async function handleThemmeyCommand(data, opts, prompt, rawArg) {
  const home = opts.home || homedir();
  const env = opts.env ? { ...opts.env } : { ...process.env };
  const cid = String(data.conversationId ?? data.session_id ?? '').trim();
  const stateFile = opts.stepStateFile || join(home, '.gemini', 'antigravity-cli', 'cache', 'agy-themmey-steps.json');
  if (alreadyHandledUserStep(cid, data.transcriptPath, stateFile, data, prompt)) return {};

  const tokens = splitTokens(rawArg);
  const noOpen = tokens.includes('--inline');
  const cleanTokens = tokens.filter((t) => t !== '--inline');
  const first = (cleanTokens[0] || '').toLowerCase();

  // Bare `/themmey` or `/themmey open|picker` launches Herdr's native GPU overlay when available.
  const wantsPicker = !cleanTokens.length || first === 'open' || first === 'picker';
  if (wantsPicker && !noOpen) {
    const opened = (opts.openHerdrPicker ?? tryOpenHerdrPicker)(env, home, opts);
    if (opened) {
      return terminateWithMarkdown('Themmey picker opened in Herdr.');
    }
  }

  if (wantsPicker || first === 'status' || first === 'help' || first === '?') {
    const st = await runThemmeyCli(['state'], { env, storePath: opts.storePath, root: opts.root });
    return terminateWithMarkdown(formatStatusMarkdown(st));
  }

  if (first === 'fonts') {
    const res = await runThemmeyCli(cleanTokens, { env, storePath: opts.storePath, root: opts.root });
    return terminateWithMarkdown(formatFontsMarkdown(res));
  }

  const parsed = parseCliArgs(cleanTokens);
  const parsedFirst = (parsed.rest[0] || '').toLowerCase();
  const isNonApplySub = ['open', 'picker', 'status', 'help', '?', 'list', 'fav', 'favorite', 'favorites', 'fonts', 'random', 'font'].includes(parsedFirst);
  const themeQuery = !isNonApplySub
    ? (parsedFirst === 'apply' ? parsed.rest.slice(1).join(' ').trim() : parsed.rest.join(' ').trim())
    : '';

  if (themeQuery) {
    const target = await resolveThemeMatch(themeQuery, { env, root: opts.root });
    if (target && target.os) {
      const st = await runThemmeyCli(['state', '--json'], { env, storePath: opts.storePath, root: opts.root });
      const effectiveFont = parsed.fontFlag ?? (st.windowsFont !== false);
      const fontInfo = st.fontStatuses?.[target.slug];
      if (effectiveFont && fontInfo?.status === 'missing' && !st.fontPromptDontAsk) {
        const targetInfo = {
          slug: target.slug,
          label: target.label,
          targetFont: fontInfo.targetFont,
          targetFontId: fontInfo.targetFontId,
          fallbackFont: fontInfo.fallbackFont,
        };
        if (!noOpen) {
          const opened = await (opts.openHerdrFontPrompt ?? tryOpenHerdrFontPrompt)(env, home, targetInfo, st, opts);
          if (opened) {
            return terminateWithMarkdown(`Choose a font for ${target.label} in Herdr.`);
          }
        }
        const res = await runThemmeyCli([...cleanTokens, '--skip-font-prompt'], { env, storePath: opts.storePath, root: opts.root });
        if (!res.ok) {
          return terminateWithMarkdown(`**Themmey:** ${res.error || res.message || 'Unknown theme or argument.'}`);
        }
        const hint = `Missing font: ${targetInfo.targetFont} (using fallback ${targetInfo.fallbackFont}). Run \`/themmey fonts install ${targetInfo.slug}\` (or \`/themmey fonts install all\`) to install.`;
        return terminateWithMarkdown(`**${res.message}**\n\n${hint}`);
      }
    }
  }

  const res = await runThemmeyCli(cleanTokens, { env, storePath: opts.storePath, root: opts.root });
  if (!res.ok) {
    return terminateWithMarkdown(`**Themmey:** ${res.error || res.message || 'Unknown theme or argument.'}`);
  }
  if (res.action === 'list') {
    return terminateWithMarkdown(formatListMarkdown(res));
  }
  if (res.action === 'fav') {
    return terminateWithMarkdown(`**Themmey favorite ${res.isFavorite ? 'added' : 'removed'}:** ${res.label} (\`${res.slug}\`)`);
  }
  return terminateWithMarkdown(`**${res.message}**`);
}

async function main() {
  let raw = '';
  process.stdin.setEncoding('utf8');
  // One JSON object per invocation. Do not wait for EOF after a complete
  // request, and bound the wait if the host leaves a partial request open.
  const deadline = setTimeout(() => process.stdin.destroy(), 3000).unref();
  try {
    for await (const chunk of process.stdin) {
      raw += chunk;
      if (raw.length > 1048576) return {};
      if (raw.trimEnd().endsWith('}')) {
        const frame = parseJsonSafe(raw);
        if (frame) return handlePreInvocation(frame);
      }
    }
    return handlePreInvocation(parseJsonSafe(raw));
  } finally {
    clearTimeout(deadline);
  }
}

if (/agy-hook\.mjs$/i.test(process.argv[1] || '')) {
  // Wait for the pipe to flush, then release agy even if a background task still owns a handle.
  main().catch(() => ({})).then((out) => {
    process.stdout.once('error', () => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
    process.stdout.write(JSON.stringify(out) + '\n', () => process.exit(0));
  });
}
