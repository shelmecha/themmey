// Pane header colors for Themmey: the per-theme chips (colors, muted, authentic OS title bars), the unfocused look
// of each, which chip a pane stored, and how the stored picks are kept. Pure JS with no Herdr imports, so the pane
// header, the color popup and the tests all load it. agy-plugin/install.mjs copies it next to both mods, with
// os-chips.js (the era data) and header-themes.js (the catalog colors it generates).
import { OS_CHIPS } from "./os-chips.js";

// A pane's pick is stored as a slot key, never a hex, so a theme switch gives the new theme's version of that slot.
export const PANE_COLORS_KEY = "themmey.pane-colors";
export const SLOT_ACTIVE = "active";
export const SLOT_NONE = "none";
const SLOT = /^(active|theme-[1-6]|muted-[1-6]|os-[a-z0-9._-]{1,40})$/i;

// ---- color math: sRGB, WCAG contrast, OKLab/OKLCH ----
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const toLinear = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c) => { c = clamp(c, 0, 1); return 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055); };
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const roundEven = (x) => { const f = Math.floor(x); const d = x - f; return d < 0.5 ? f : d > 0.5 ? f + 1 : f % 2 === 0 ? f : f + 1; };
const hexOf = (rgb) => "#" + rgb.map((x) => clamp(roundEven(x), 0, 255).toString(16).padStart(2, "0")).join("").toUpperCase();
const cbrt = (x) => (x > 0 ? x ** (1 / 3) : -((-x) ** (1 / 3)));
export const isHex = (v) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

function lab(hex) {
  const [r, g, b] = rgbOf(hex).map(toLinear);
  const l = cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
function labToLinear(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
export function lch(hex) {
  const [L, a, b] = lab(hex);
  return [L, Math.hypot(a, b), ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360];
}
// OKLCH to hex; an out-of-gamut color loses chroma (never lightness or hue) until it fits.
export function fromLch(L, C, H) {
  const rad = (H * Math.PI) / 180;
  for (let i = 0; i < 40; i++) {
    const rgb = labToLinear(L, C * Math.cos(rad), C * Math.sin(rad));
    if (rgb.every((x) => x >= -0.0005 && x <= 1.0005)) break;
    C *= 0.95;
  }
  return hexOf(labToLinear(L, C * Math.cos(rad), C * Math.sin(rad)).map(toSrgb));
}
export function luminance(hex) {
  const [r, g, b] = rgbOf(hex).map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  let x = luminance(a), y = luminance(b);
  if (x < y) [x, y] = [y, x];
  return (x + 0.05) / (y + 0.05);
}
export function deltaE(a, b) {
  return Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]));
}
const mixSrgb = (a, b, t) => { const A = rgbOf(a), B = rgbOf(b); return hexOf(A.map((v, i) => v * (1 - t) + B[i] * t)); };
// The color a fraction `t` of the way along a left-to-right gradient.
export const mixHex = mixSrgb;
const worst = (ink, stops) => Math.min(...stops.map((s) => contrast(ink, s)));

// ---- ink: the theme's own text color first, then black or white, at 7:1 or the better of the two ----
function pickInk(stops, fg, dark) {
  for (const c of dark ? [fg, "#FFFFFF", "#000000"] : [fg, "#000000", "#FFFFFF"]) {
    if (isHex(c) && worst(c, stops) >= 7) return c.toUpperCase();
  }
  return worst("#FFFFFF", stops) >= worst("#000000", stops) ? "#FFFFFF" : "#000000";
}
// The unfocused text: that ink pulled toward the fill by m (0.40), backed off until it still reads at 4.5:1.
function softInk(stops, fg, dark) {
  const ink = pickInk(stops, fg, dark);
  let m = 0.4;
  let mixed = mixSrgb(ink, stops[0], m);
  while (worst(mixed, stops) < 4.5 && m > 0) {
    m = Math.round((m - 0.05) * 100) / 100;
    mixed = mixSrgb(ink, stops[0], m);
  }
  return mixed;
}

// ---- deriving a theme's own chips ----
const ORDER = ["accent", "blue", "red", "green", "magenta", "yellow", "cyan"];
const SOURCE_LABEL = { accent: "Accent", blue: "Blue", red: "Red", green: "Green", magenta: "Magenta", yellow: "Yellow", cyan: "Cyan" };

function strongFill(src, bgL, dark) {
  let [L, C, H] = lch(src);
  if (dark) {
    C = Math.min(C, 0.14) * 0.9;
    let Lf = clamp(0.85 * L, Math.max(0.36, bgL + 0.1), 0.56);
    let fill = fromLch(Lf, C, H);
    while (contrast("#FFFFFF", fill) < 4.5 && Lf > 0.25) { Lf -= 0.01; fill = fromLch(Lf, C, H); }
    return fill;
  }
  C = Math.min(C, 0.09);
  let Lf = clamp(L, 0.78, 0.9);
  if (bgL - Lf < 0.05) Lf = bgL - 0.06;
  return fromLch(Lf, C, H);
}

function mutedFill(src, bgL, dark, level, cap) {
  const [, C, H] = lch(src);
  const Cm = clamp(C * 0.35, 0.03, cap);
  const L = dark ? clamp(bgL + 0.14, 0.3, 0.4) + 0.035 * level : clamp(bgL - 0.06, 0.82, 0.9) - 0.035 * level;
  return fromLch(L, Cm, H);
}

// Six muted fills, each at one of three lightness steps, chosen so the closest pair is as far apart as possible.
function bestMuted(srcs, bgL, dark) {
  for (const cap of [0.05, 0.06]) {
    const fills = srcs.map((h) => [0, 1, 2].map((l) => mutedFill(h, bgL, dark, l, cap)));
    const labs = fills.map((row) => row.map(lab));
    const n = srcs.length;
    let best = null;
    // Every pair's distance at every pair of levels, worked out once: the search below only looks them up, which keeps
    // it quick in Herdr's script engine (3^n level combinations).
    const dist = [];
    for (let a = 0; a < n; a++) {
      dist.push([]);
      for (let b = 0; b < n; b++) {
        const row = [];
        if (b > a) for (let la = 0; la < 3; la++) for (let lb = 0; lb < 3; lb++) {
          const p = labs[a][la], q = labs[b][lb];
          row.push(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
        }
        dist[a].push(row);
      }
    }
    const level = new Array(n).fill(0);
    for (let i = 0; i < 3 ** n; i++) {
      for (let k = n - 1, x = i; k >= 0; k--, x = Math.floor(x / 3)) level[k] = x % 3;
      let d = Infinity;
      for (let a = 0; a < n && d > (best ? best.d + 1e-9 : -1); a++) for (let b = a + 1; b < n; b++) {
        const v = dist[a][b][level[a] * 3 + level[b]];
        if (v < d) d = v;
      }
      if (!best || d > best.d + 1e-9) best = { d, pick: level.map((l, k) => fills[k][l]) };
    }
    if (best.d >= 0.03) return best.pick;
  }
  return null;
}

// A tonal ladder at one hue, for themes whose palette has too few distinct colors (the monochrome phosphors).
function ladder(src, dark, muted) {
  const [, C, H] = lch(src);
  if (muted) {
    const Ls = dark ? [0.28, 0.31, 0.34, 0.37, 0.4, 0.43] : [0.92, 0.89, 0.86, 0.83, 0.8, 0.77];
    return Ls.map((l) => fromLch(l, clamp(C * 0.35, 0.02, 0.045), H));
  }
  const Ls = dark ? [0.32, 0.4, 0.48, 0.62, 0.7, 0.78] : [0.94, 0.9, 0.86, 0.82, 0.78, 0.74];
  return Ls.map((l) => fromLch(l, clamp(C, 0.06, 0.12), H));
}

export function hueName(hex) {
  const [, C, H] = lch(hex);
  if (C < 0.02) return "gray";
  for (const [lim, name] of [[20, "red"], [50, "orange"], [100, "yellow"], [165, "green"], [215, "cyan"], [265, "blue"], [305, "violet"], [340, "magenta"]]) {
    if (H < lim) return name;
  }
  return "red";
}

// The two derived rows of one theme: six strong chips ("theme") and six muted ones, as { fills, labels } lists.
export function derive(colors, dark) {
  const bgL = lch(colors.bg)[0];
  const fills = [];
  const keys = [];
  for (const k of ORDER) {
    const src = colors[k];
    if (!isHex(src) || lch(src)[1] < 0.03) continue;
    const fill = strongFill(src, bgL, dark);
    if (fills.every((x) => deltaE(fill, x) >= 0.045)) { fills.push(fill); keys.push(k); }
    if (fills.length === 6) break;
  }
  const base = isHex(colors.accent) ? colors.accent : colors.fg;
  let mono = false;
  if (fills.length < 2) {
    mono = true;
    fills.length = 0;
    fills.push(...ladder(base, dark, false));
    keys.length = 0;
    keys.push(...Array(6).fill("ladder"));
  } else if (fills.length < 6) {
    // Top up with lighter and deeper versions of the chips already taken, then fall back to the ladder.
    for (const d of dark ? [0.1, -0.1, 0.18, -0.18] : [-0.06, -0.12, 0.05, -0.18]) {
      for (const from of [...fills]) {
        if (fills.length >= 6) break;
        const [L, C, H] = lch(from);
        const fill = fromLch(clamp(L + d, 0.25, 0.95), C, H);
        if (fills.every((x) => deltaE(fill, x) >= 0.045)) { fills.push(fill); keys.push("tone"); }
      }
      if (fills.length >= 6) break;
    }
    if (fills.length < 6) {
      mono = true;
      fills.length = 0;
      fills.push(...ladder(base, dark, false));
      keys.length = 0;
      keys.push(...Array(6).fill("ladder"));
    }
  }
  let muted;
  if (mono) muted = ladder(base, dark, true);
  else muted = bestMuted(keys.map((k, i) => (k in SOURCE_LABEL ? colors[k] : fills[i])), bgL, dark) ?? ladder(fills[0], dark, true);
  const labels = keys.map((k, i) => SOURCE_LABEL[k] ?? (k === "tone" ? `Tone ${i + 1}` : `Shade ${i + 1}`));
  return { fills, labels, muted, mono };
}

// ---- the unfocused look: the same hue, pulled toward the theme background and softened ----
function unfocusFill(fill, bg, dark) {
  const [L, C, H] = lch(fill);
  const t = dark ? 0.55 : 0.5;
  return fromLch(L + (lch(bg)[0] - L) * t, C * 0.45, H);
}
function idleLook(look, entry) {
  const { bg, fg } = entry.colors;
  const from = unfocusFill(look.from, bg, entry.dark);
  const to = look.to === look.from ? from : unfocusFill(look.to, bg, entry.dark);
  return { from, to, text: softInk([from, to], fg, entry.dark) };
}

// A chip: its focused look and its unfocused look, each { from, to, text }; the fill runs left to right.
function chip(slot, label, look, entry, idle) {
  return { slot, label, look, idle: idle ?? idleLook(look, entry) };
}
function flatChip(slot, label, fill, entry) {
  const text = pickInk([fill], entry.colors.fg, entry.dark);
  return chip(slot, label, { from: fill, to: fill, text }, entry);
}

function osChip(row, entry) {
  const [key, label, from, to, text, ifrom, ito, itext] = row;
  const look = { from, to: to ?? from, text };
  if (!ifrom) return chip(`os-${key}`, label, look, entry);
  const idle = { from: ifrom, to: ito ?? ifrom, text: itext ?? softInk([ifrom, ito ?? ifrom], entry.colors.fg, entry.dark) };
  return chip(`os-${key}`, label, look, entry, idle);
}

const sets = new Map();
// Everything the header and the popup need for one catalog entry { slug, dark, os, colors }, built once and kept.
export function chipSets(entry) {
  const memo = `${entry.slug}|${entry.dark}|${Object.values(entry.colors).join("")}`;
  const kept = sets.get(memo);
  if (kept) return kept;
  const d = derive(entry.colors, entry.dark);
  const muted = d.muted.map((fill, i) => flatChip(`muted-${i + 1}`, `Muted ${hueName(fill)}`, fill, entry));
  const os = OS_CHIPS[entry.slug];
  let rows;
  let active;
  if (os) {
    rows = [{ id: "os", label: "OS colors", chips: os.chips.map((row) => osChip(row, entry)) }];
    const [af, at, ax] = os.active;
    const [xf, xt, xx] = os.inactive;
    active = chip(SLOT_ACTIVE, "Active", { from: af, to: at, text: ax }, entry, { from: xf, to: xt, text: xx });
  } else {
    rows = [{ id: "theme", label: "Theme colors", chips: d.fills.map((fill, i) => flatChip(`theme-${i + 1}`, d.labels[i], fill, entry)) }];
    active = null;
  }
  rows.push({ id: "muted", label: "Muted", chips: muted });
  const accent = isHex(entry.colors.accent) ? entry.colors.accent.toUpperCase() : rows[0].chips[0].look.from;
  const fallback = flatChip(SLOT_ACTIVE, "Active", accent, entry);
  const built = { slug: entry.slug, dark: entry.dark, os: Boolean(os), rows, active: active ?? fallback, accent: fallback };
  sets.set(memo, built);
  return built;
}

// ---- which catalog theme is on screen: Herdr's theme is always called "themmey", so its colors say which one ----
const norm = (v) => (typeof v === "string" ? v.slice(0, 7).toLowerCase() : "");
const channelGap = (a, b) => (isHex(a) && isHex(b) ? Math.hypot(...rgbOf(a).map((v, i) => v - rgbOf(b)[i])) : 0);
const PAIRS = [["accent", "accent"], ["ansi1", "red"], ["ansi2", "green"], ["ansi3", "yellow"], ["ansi4", "blue"], ["ansi5", "magenta"], ["ansi6", "cyan"]];

// The catalog entry whose background and selection match the live theme; the few themes that share both are told
// apart by their palette. No match (a hand-edited color) builds an entry from the live colors, so chips always exist.
export function matchTheme(themes, live) {
  const bg = norm(live.background);
  const hits = themes.filter((t) => t.colors.bg.toLowerCase() === bg && t.sel === norm(live.selection));
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) {
    const gap = (t) => PAIRS.reduce((sum, [k, c]) => sum + channelGap(norm(live[k]), t.colors[c]), 0);
    return hits.reduce((best, t) => (gap(t) < gap(best) ? t : best));
  }
  const colors = { bg: norm(live.background), fg: norm(live.foreground), accent: norm(live.accent), red: norm(live.ansi1), green: norm(live.ansi2), yellow: norm(live.ansi3), blue: norm(live.ansi4), magenta: norm(live.ansi5), cyan: norm(live.ansi6) };
  return { slug: "", dark: isHex(colors.bg) ? lch(colors.bg)[0] < 0.6 : true, os: undefined, sel: norm(live.selection), colors };
}

// ---- stored picks ----
// A pick that is gone falls back to the first chip of its own row, then to the theme's accent as a flat fill.
export function resolveSlot(set, slot) {
  if (!slot || slot === SLOT_NONE) return null;
  if (slot === SLOT_ACTIVE) return set.active;
  for (const row of set.rows) {
    const hit = row.chips.find((c) => c.slot === slot);
    if (hit) return hit;
  }
  const group = String(slot).split("-")[0];
  const row = set.rows.find((r) => r.id === group);
  return row ? row.chips[0] : set.accent;
}

// The { from, to, text } a pane paints now: full strength while focused, the unfocused look otherwise.
export const paneLook = (chipOrSet, focused) => (focused ? chipOrSet.look : chipOrSet.idle);

// What is stored (an object of pane id -> slot key), cleaned: only well-formed picks survive.
export function readPicks(raw) {
  const picks = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return picks;
  for (const [pane, slot] of Object.entries(raw)) if (typeof slot === "string" && SLOT.test(slot)) picks[pane] = slot;
  return picks;
}

// The picks after one pick (slot "none" clears it) with every pane that no longer exists forgotten. With no live
// list to judge by (a window still starting) nothing is forgotten.
export function updatePicks(raw, pane, slot, livePanes) {
  const live = new Set(livePanes ?? []);
  const next = {};
  for (const [id, value] of Object.entries(readPicks(raw))) if (live.size === 0 || live.has(id)) next[id] = value;
  if (slot && slot !== SLOT_NONE && SLOT.test(slot)) next[pane] = slot;
  else delete next[pane];
  return next;
}

// ---- the chips for the theme on screen, kept until the live colors change ----
let liveKey = "";
let liveSet = null;
export function setFor(themes, live) {
  const key = `${live.background}|${live.selection}|${live.accent}|${live.foreground}|${live.ansi1}|${live.ansi4}`;
  if (key !== liveKey || !liveSet) {
    liveSet = chipSets(matchTheme(themes, live));
    liveKey = key;
  }
  return liveSet;
}

// The popup's size for one set: a title row, then a labelled row of chips for each row of the set.
export const POPUP_WIDTH = 296;
export function popupSize(set) {
  return { width: POPUP_WIDTH, height: 12 + 30 + 14 + set.rows.length * 64 + OUTLINE_ROW_H + 4 };
}

// The line under a colored header: on unless turned off in the popup. It is the theme's own border line, the one an
// uncolored header has, so a colored header still reads as separate from its terminal. One setting for every pane.
export const PANE_OUTLINE_KEY = "themmey.pane-outline";
export const OUTLINE_ROW_H = 36;
export const readOutline = (raw) => raw !== false;
