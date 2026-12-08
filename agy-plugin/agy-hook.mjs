#!/usr/bin/env node
// PreInvocation hook for Antigravity CLI (/themmey ...).
// Handles theme switching, favorites, lists, or opening the native Herdr GPU picker at 0 model tokens.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { runThemmeyCli, withFileLock } from './themmey-cli.mjs';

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
      if (!isHeld()) return true;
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
        const isMidTurnLoop = hasPostUserSteps && data?.invocationNum !== 1;
        const initAdvanced = Boolean(!isMidTurnLoop && initKey && prev.initKey && initKey !== prev.initKey);
        const stepAdvanced = Boolean(stepKey && prev.stepKey && stepKey !== prev.stepKey);
        if (samePrompt && !initAdvanced && (!stepAdvanced || prev.awaitingCatchup || isMidTurnLoop)) {
          const absorbedCatchup = Boolean(prev.awaitingCatchup && stepKey && stepKey !== prev.stepKey);
          if (absorbedCatchup || (stepKey && !prev.stepKey) || (initKey && !prev.initKey) || (token && !prevRecent.includes(token))) {
            if (!isHeld()) return true;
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
      if (!isHeld()) return true;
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
    return true;
  }
}

function terminateWithMarkdown(md) {
  if (!md) return { terminationBehavior: 'terminate' };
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

function tryOpenHerdrPicker(env, home) {
  const herdrHome = env.HERDR_APP_HOME || join(home, '.config', 'herdr-app');
  if (!existsSync(join(herdrHome, 'mods', 'themmey', 'main.js'))) return false;
  const localApp = env.LOCALAPPDATA ? join(env.LOCALAPPDATA, 'Programs', 'herdr-app', 'herdr-app.exe') : '';
  const exe = localApp && existsSync(localApp) ? localApp : 'herdr-app';
  const res = spawnSync(exe, ['do', 'mod.open', '{"name":"themmey"}'], {
    encoding: 'utf8',
    env,
    windowsHide: true,
    timeout: 2500,
  });
  return res.status === 0;
}

function formatStatusMarkdown(st) {
  const favs = st.favorites?.length ? st.favorites.map((s) => `\`${s}\``).join(', ') : '_none yet_';
  const badge = [st.dark ? 'dark' : 'light', st.windows ? 'windows' : null, `font:${st.windowsFont ? 'on' : 'off'}`].filter(Boolean).join(' · ');
  return [
    `### Themmey — \`${st.label}\` (\`${st.current}\`, ${badge})`,
    '',
    `- **Catalog:** ${st.counts.dark} dark · ${st.counts.light} light · ${st.counts.windows} classic Windows · Favorites: ${favs}`,
    '- **Commands:** `/themmey <name> [--font|--no-font]` · `/themmey random [dark|light|windows|fav]` · `/themmey list [section|query]` · `/themmey fav [name]`',
  ].join('\n');
}

function formatListMarkdown(res) {
  const maxShown = 24;
  const shown = res.themes.slice(0, maxShown);
  const favSet = new Set(res.favorites || []);
  const title = res.query ? `Matches for \`${res.query}\`` : `${res.section.toUpperCase()} themes`;
  if (!shown.length) {
    return `No themes match \`${res.query || res.section}\`. Try \`/themmey list dark\`, \`light\`, \`windows\`, or \`favorites\`.`;
  }
  const rows = shown.map((t) => {
    const marks = [t.slug === res.current ? '**active**' : null, favSet.has(t.slug) ? '♥' : null, t.windows ? 'win' : t.dark ? 'dark' : 'light'].filter(Boolean).join(' · ');
    return `- \`/themmey ${t.slug}\` — ${t.label} (${marks})`;
  });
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
  if ((!cleanTokens.length || first === 'open' || first === 'picker') && !noOpen) {
    const opened = (opts.openHerdrPicker ?? tryOpenHerdrPicker)(env, home);
    if (opened) {
      return { terminationBehavior: 'terminate' };
    }
  }

  if (!cleanTokens.length || first === 'status' || first === 'help' || first === '?') {
    const st = await runThemmeyCli(['state'], { env, storePath: opts.storePath });
    return terminateWithMarkdown(formatStatusMarkdown(st));
  }

  const res = await runThemmeyCli(cleanTokens, { env, storePath: opts.storePath });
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
  for await (const chunk of process.stdin) {
    raw += chunk;
    if (raw.length > 1048576) {
      process.stdout.write('{}\n');
      return;
    }
  }
  let data = {};
  try {
    data = JSON.parse(raw || '{}');
  } catch {
    process.stdout.write('{}\n');
    return;
  }
  const out = await handlePreInvocation(data);
  process.stdout.write(JSON.stringify(out) + '\n');
}

if (/agy-hook\.mjs$/i.test(process.argv[1] || '')) {
  main().catch(() => { process.stdout.write('{}\n'); }).finally(() => process.exit(0));
}
