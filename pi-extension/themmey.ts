/**
 * Themmey extension for Pi coding agent (/themmey [name|random|list|fav|fonts]).
 *
 * - `/themmey` (no args) opens an interactive tabbed theme picker with live
 *   truecolor palette swatches, instant <1ms Pi try-on as you browse, Ctrl+R
 *   random, Ctrl+F favorite, Esc restore, and Enter to sync across Pi, Herdr,
 *   Windows Terminal, IDEs, Claude Code, and Antigravity CLI together.
 * - `/themmey <name>` / `/themmey random` apply immediately with live Pi
 *   hot-reload (zero `/reload` needed). Unmatched queries fall back to the
 *   interactive picker pre-filtered with the query.
 */

import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { ExtensionAPI, ExtensionCommandContext, Theme } from "@earendil-works/pi-coding-agent";
import {
	type Component,
	type Focusable,
	fuzzyFilter,
	getKeybindings,
	getSelectPageIndex,
	Input,
	matchesKey,
	truncateToWidth,
	type TUI,
	visibleWidth,
} from "@earendil-works/pi-tui";

// Optional repo fallback stamped by `node scripts/install-pi-themes.mjs --extension` (empty in source).
const INSTALLED_THEMMEY_CLI = "";

const SUBCOMMANDS = ["random", "list", "fav", "fonts"] as const;
const MAX_VISIBLE = 12;

export type ThemeTabKey = "all" | "dark" | "light" | "os" | "favorites";

export interface ThemeTabDef {
	key: ThemeTabKey;
	label: string;
}

export const THEME_TABS: readonly ThemeTabDef[] = [
	{ key: "all", label: "All" },
	{ key: "dark", label: "Dark" },
	{ key: "light", label: "Light" },
	{ key: "os", label: "OS" },
	{ key: "favorites", label: "Fav" },
];

export interface ThemeSwatch {
	bg?: string;
	accent?: string;
	success?: string;
	warning?: string;
	error?: string;
}

export interface PickerThemeItem {
	slug: string;
	label: string;
	dark: boolean;
	os: string | null;
	swatch: ThemeSwatch;
}

export interface ThemePickerResult {
	slug: string;
	label: string;
}

export function getPiAgentDir(env: NodeJS.ProcessEnv = process.env): string {
	return env.PI_CODING_AGENT_DIR?.trim() || join(env.USERPROFILE || env.HOME || homedir(), ".pi", "agent");
}

export function resolveThemmeyCli(env: NodeJS.ProcessEnv = process.env): string | undefined {
	const home = env.USERPROFILE || env.HOME || homedir();
	const candidates = [
		env.THEMMEY_CLI?.trim(),
		env.THEMMEY_ROOT?.trim() ? join(env.THEMMEY_ROOT.trim(), "agy-plugin", "themmey-cli.mjs") : "",
		INSTALLED_THEMMEY_CLI,
		join(home, ".gemini", "config", "plugins", "themmey", "themmey-cli.mjs"),
	].filter(Boolean) as string[];
	return candidates.find((p) => {
		try {
			return statSync(p).isFile();
		} catch {
			return false;
		}
	});
}

export function splitArgs(raw: string): { ok: true; args: string[] } | { ok: false; error: string } {
	const args: string[] = [];
	let cur = "";
	let quote: '"' | "'" | null = null;
	let inToken = false;
	for (let i = 0; i < raw.length; i++) {
		const ch = raw[i]!;
		if (quote) {
			if (ch === quote) {
				quote = null;
			} else {
				cur += ch;
			}
		} else if (ch === '"' || ch === "'") {
			quote = ch;
			inToken = true;
		} else if (/\s/.test(ch)) {
			if (inToken) {
				args.push(cur);
				cur = "";
				inToken = false;
			}
		} else {
			cur += ch;
			inToken = true;
		}
	}
	if (quote) return { ok: false, error: `Unterminated ${quote} quote in /themmey arguments.` };
	if (inToken) args.push(cur);
	return { ok: true, args };
}

const PI_THEMMEY_ELIGIBLE = new Set(["system", "dark", "light", "light/dark", "themmey"]);

export function readPiThemeSetting(env: NodeJS.ProcessEnv = process.env): string | undefined {
	try {
		const settings = join(getPiAgentDir(env), "settings.json");
		if (!existsSync(settings)) return undefined;
		const parsed = JSON.parse(readFileSync(settings, "utf8").replace(/^\uFEFF/, "")) as { theme?: unknown };
		return typeof parsed.theme === "string" ? parsed.theme : undefined;
	} catch {
		return undefined;
	}
}

export function piUsesThemmeyTheme(env: NodeJS.ProcessEnv = process.env): boolean {
	const current = readPiThemeSetting(env);
	if (current === undefined) return true;
	return PI_THEMMEY_ELIGIBLE.has(current) || current.startsWith("themmey-");
}

/**
 * Ensures settings.json points at `"themmey"` when the person explicitly applied a theme
 * via `/themmey` inside Pi and was previously on an unset, built-in, or `themmey-*` theme.
 */
export function ensurePiSettingsUsesLiveThemmey(env: NodeJS.ProcessEnv = process.env): boolean {
	try {
		const settingsPath = join(getPiAgentDir(env), "settings.json");
		if (!existsSync(settingsPath)) return false;
		const raw = readFileSync(settingsPath, "utf8").replace(/^\uFEFF/, "");
		const parsed = JSON.parse(raw) as Record<string, unknown>;
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
		const current = parsed.theme;
		if (current === "themmey") return true;
		if (
			current !== undefined &&
			(typeof current !== "string" || (!PI_THEMMEY_ELIGIBLE.has(current) && !current.startsWith("themmey-")))
		) {
			return false;
		}
		parsed.theme = "themmey";
		mkdirSync(dirname(settingsPath), { recursive: true });
		const tmp = `${settingsPath}.tmp`;
		writeFileSync(tmp, JSON.stringify(parsed, null, 2) + "\n");
		renameSync(tmp, settingsPath);
		return true;
	} catch {
		return false;
	}
}

function parseHexRgb(hex: string | undefined): [number, number, number] | undefined {
	if (!hex || typeof hex !== "string") return undefined;
	const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
	if (!m) return undefined;
	return [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)];
}

export function renderSwatch(swatch: ThemeSwatch): string {
	const cols = [swatch.bg, swatch.accent, swatch.success, swatch.warning, swatch.error];
	let out = "";
	for (const hex of cols) {
		const rgb = parseHexRgb(hex);
		if (rgb) {
			out += `\x1b[38;2;${rgb[0]};${rgb[1]};${rgb[2]}m█\x1b[39m`;
		} else {
			out += " ";
		}
	}
	return out;
}

export function readLocalThemeSwatches(agentDir = getPiAgentDir()): Map<string, { dark: boolean; swatch: ThemeSwatch }> {
	const map = new Map<string, { dark: boolean; swatch: ThemeSwatch }>();
	const themesDir = join(agentDir, "themes");
	if (!existsSync(themesDir)) return map;
	try {
		for (const file of readdirSync(themesDir)) {
			if (!file.startsWith("themmey-") || !file.endsWith(".json")) continue;
			const slug = file.slice("themmey-".length, -".json".length);
			if (!slug) continue;
			try {
				const raw = readFileSync(join(themesDir, file), "utf8").replace(/^\uFEFF/, "");
				const parsed = JSON.parse(raw) as {
					appearance?: string;
					colors?: Record<string, string>;
					export?: Record<string, string>;
				};
				const c = parsed.colors ?? {};
				const exp = parsed.export ?? {};
				map.set(slug, {
					dark: parsed.appearance !== "light",
					swatch: {
						bg: exp.pageBg ?? c.userMessageBg,
						accent: c.accent,
						success: c.success,
						warning: c.warning,
						error: c.error,
					},
				});
			} catch {
				// Ignore unreadable theme files
			}
		}
	} catch {
		// Ignore unreadable themes dir
	}
	return map;
}

function formatSlugLabel(slug: string): string {
	return slug
		.split("-")
		.filter(Boolean)
		.map((part) => part.charAt(0).toUpperCase() + part.slice(1))
		.join(" ");
}

function formatOsBadge(os: string | null, dark: boolean): string {
	if (os === "windows") return "Win";
	if (os === "mac") return "Mac";
	if (os === "linux") return "Linux";
	return dark ? "Dark" : "Light";
}

function padRight(text: string, targetWidth: number): string {
	const w = visibleWidth(text);
	if (w >= targetWidth) return text;
	return text + " ".repeat(targetWidth - w);
}

function padLeft(text: string, targetWidth: number): string {
	const w = visibleWidth(text);
	if (w >= targetWidth) return text;
	return " ".repeat(targetWidth - w) + text;
}

function runThemmeyCli(
	cliPath: string,
	argv: string[],
	env: NodeJS.ProcessEnv,
): Promise<{ code: number; stdout: string; stderr: string }> {
	return new Promise((resolve) => {
		execFile(
			process.execPath,
			[cliPath, ...argv],
			{ env, timeout: 20_000, maxBuffer: 4 * 1024 * 1024 },
			(err, stdout, stderr) => {
				const code =
					err && typeof (err as NodeJS.ErrnoException).code === "number"
						? Number((err as NodeJS.ErrnoException).code)
						: err
							? 1
							: 0;
				resolve({ code, stdout: String(stdout ?? "").trim(), stderr: String(stderr ?? "").trim() });
			},
		);
	});
}

export function cleanCliStderr(stderr: string): string {
	return stderr
		.split(/\r?\n/)
		.filter((line) => !/ExperimentalWarning:\s*stripTypeScriptTypes|Use `node --trace-warnings/i.test(line))
		.join("\n")
		.trim();
}

export function formatCliOutput(res: { code: number; stdout: string; stderr: string }): string {
	const cleanedErr = cleanCliStderr(res.stderr);
	if (res.code === 0 && res.stdout) return res.stdout;
	return [res.stdout, cleanedErr].filter(Boolean).join("\n");
}

function parseJsonOutput<T>(stdout: string): T | undefined {
	if (!stdout) return undefined;
	const trimmed = stdout.trim();
	try {
		return JSON.parse(trimmed) as T;
	} catch {
		const lines = trimmed.split(/\r?\n/);
		for (let i = lines.length - 1; i >= 0; i--) {
			const line = lines[i]!.trim();
			if (!line.startsWith("{")) continue;
			try {
				return JSON.parse(line) as T;
			} catch {
				// keep searching upward
			}
		}
	}
	return undefined;
}

/**
 * Applies the live-watched `"themmey"` theme in Pi without getting stuck on Pi's startup
 * `registeredThemes` cache (`theme.js` caches `"themmey"` from startup and only refreshes it
 * via its `fs.watch` callback on `themes/themmey.json`).
 *
 * Strategy:
 * 1. Switch Pi to `"themmey"` so `startThemeWatcher()` watches `themes/themmey.json` and
 *    `settingsManager` points at `"themmey"` (single settings write, no static-theme churn).
 * 2. If `themes/themmey.json` existed before apply, rewrite its fresh bytes once right after
 *    `setTheme("themmey")` so Pi's `fs.watch` callback reloads it from disk and updates
 *    `registeredThemes.get("themmey")`.
 * 3. If `setTheme("themmey")` fails, fall back cleanly to `themmey-<slug>` instead of `"system"`.
 */
export function activateLivePiTheme(
	setTheme: (name: string) => { success: boolean; error?: string } | undefined | void,
	appliedSlug: string | undefined,
	existedBeforeApply: boolean,
	env: NodeJS.ProcessEnv = process.env,
): { ok: boolean; note: string } {
	const themeFile = join(getPiAgentDir(env), "themes", "themmey.json");
	const fileExistsNow = existsSync(themeFile);

	if (!fileExistsNow) {
		if (appliedSlug) {
			try {
				const fb = setTheme(`themmey-${appliedSlug}`);
				const ok = !(fb && typeof fb === "object" && "success" in fb && !fb.success);
				if (ok) return { ok: true, note: "" };
			} catch {
				// fall through
			}
		}
		return { ok: false, note: "" };
	}

	try {
		const res = setTheme("themmey");
		const ok = !(res && typeof res === "object" && "success" in res && !res.success);
		if (!ok) {
			if (appliedSlug) {
				try {
					setTheme(`themmey-${appliedSlug}`);
				} catch {
					// ignore fallback error
				}
			}
			return {
				ok: false,
				note: "\n(Run /reload once to load the newly written `themmey` theme in Pi.)",
			};
		}
		if (existedBeforeApply) {
			const fresh = readFileSync(themeFile, "utf8");
			writeFileSync(themeFile, fresh);
		}
		return { ok: true, note: "" };
	} catch {
		if (appliedSlug) {
			try {
				setTheme(`themmey-${appliedSlug}`);
			} catch {
				// ignore fallback error
			}
		}
		return {
			ok: false,
			note: "\n(Run /reload once to load the newly written `themmey` theme in Pi.)",
		};
	}
}

export function classifyThemeInTab(item: PickerThemeItem, tab: ThemeTabKey, favorites: ReadonlySet<string>): boolean {
	if (tab === "all") return true;
	if (tab === "dark") return item.dark;
	if (tab === "light") return !item.dark;
	if (tab === "os") return Boolean(item.os);
	return favorites.has(item.slug);
}

export function filterThemeItems(items: readonly PickerThemeItem[], query: string): PickerThemeItem[] {
	const q = query.trim();
	if (!q) return [...items];
	return fuzzyFilter([...items], q, (item) => {
		const mode = item.dark ? "dark" : "light";
		const os = item.os ? ` os ${item.os}` : "";
		return `${item.label} ${item.slug} ${mode}${os}`;
	});
}

export class ThemmeyPicker implements Component, Focusable {
	readonly capturesViewportInput = true;
	private tui: TUI;
	private theme: Theme;
	private allItems: readonly PickerThemeItem[];
	private currentSlug: string | undefined;
	private favorites: Set<string>;
	private onPreview: (slug: string) => void;
	private onToggleFavorite: (slug: string) => Promise<string[] | undefined>;
	private onDone: (result: ThemePickerResult | undefined) => void;

	private activeTab: ThemeTabKey = "all";
	private byTab: Record<ThemeTabKey, PickerThemeItem[]> = { all: [], dark: [], light: [], os: [], favorites: [] };
	private filteredByTab: Record<ThemeTabKey, PickerThemeItem[]> = { all: [], dark: [], light: [], os: [], favorites: [] };
	private selectedByTab: Record<ThemeTabKey, number> = { all: 0, dark: 0, light: 0, os: 0, favorites: 0 };
	private searchInput: Input;
	private statusNote = "";
	private lastPreviewedSlug: string | undefined;
	private favSeq = 0;
	private _focused = false;

	get focused(): boolean {
		return this._focused;
	}

	set focused(value: boolean) {
		this._focused = value;
		this.searchInput.focused = value;
	}

	constructor(
		tui: TUI,
		theme: Theme,
		items: readonly PickerThemeItem[],
		currentSlug: string | undefined,
		favorites: readonly string[],
		initialQuery: string | undefined,
		onPreview: (slug: string) => void,
		onToggleFavorite: (slug: string) => Promise<string[] | undefined>,
		onDone: (result: ThemePickerResult | undefined) => void,
	) {
		this.tui = tui;
		this.theme = theme;
		this.allItems = items;
		this.currentSlug = currentSlug;
		this.favorites = new Set(favorites);
		this.onPreview = onPreview;
		this.onToggleFavorite = onToggleFavorite;
		this.onDone = onDone;

		this.searchInput = new Input();
		if (initialQuery) {
			this.searchInput.setValue(initialQuery);
		}
		this.rebuildTabBuckets();
		this.recomputeFilter(true);
	}

	getActiveTab(): ThemeTabKey {
		return this.activeTab;
	}

	getFiltered(tab: ThemeTabKey = this.activeTab): readonly PickerThemeItem[] {
		return this.filteredByTab[tab];
	}

	getSelectedItem(): PickerThemeItem | undefined {
		const list = this.filteredByTab[this.activeTab];
		return list[this.selectedByTab[this.activeTab]];
	}

	private rebuildTabBuckets(): void {
		const sortItems = (arr: PickerThemeItem[]): PickerThemeItem[] =>
			[...arr].sort((a, b) => {
				const aCur = a.slug === this.currentSlug;
				const bCur = b.slug === this.currentSlug;
				if (aCur !== bCur) return aCur ? -1 : 1;
				const aFav = this.favorites.has(a.slug);
				const bFav = this.favorites.has(b.slug);
				if (aFav !== bFav) return aFav ? -1 : 1;
				return a.label.localeCompare(b.label);
			});

		for (const tab of THEME_TABS) {
			const bucket = this.allItems.filter((item) => classifyThemeInTab(item, tab.key, this.favorites));
			this.byTab[tab.key] = sortItems(bucket);
		}
	}

	private recomputeFilter(selectCurrent: boolean): void {
		const query = this.searchInput.getValue();
		for (const tab of THEME_TABS) {
			const filtered = filterThemeItems(this.byTab[tab.key], query);
			this.filteredByTab[tab.key] = filtered;
			if (selectCurrent && !query.trim()) {
				const curIdx = filtered.findIndex((m) => m.slug === this.currentSlug);
				this.selectedByTab[tab.key] = curIdx >= 0 ? curIdx : 0;
			} else if (query.trim()) {
				this.selectedByTab[tab.key] = 0;
			} else {
				this.selectedByTab[tab.key] = Math.min(this.selectedByTab[tab.key], Math.max(0, filtered.length - 1));
			}
		}
	}

	private previewSelected(): void {
		const item = this.getSelectedItem();
		if (!item || item.slug === this.lastPreviewedSlug) return;
		this.lastPreviewedSlug = item.slug;
		this.onPreview(item.slug);
	}

	private switchTab(delta: number): void {
		const idx = THEME_TABS.findIndex((t) => t.key === this.activeTab);
		const step = delta >= 0 ? 1 : -1;
		const hasQuery = this.searchInput.getValue().trim().length > 0;

		if (hasQuery) {
			for (let offset = 1; offset < THEME_TABS.length; offset++) {
				const candIdx = (idx + step * offset + THEME_TABS.length) % THEME_TABS.length;
				const cand = THEME_TABS[candIdx]!;
				if (this.filteredByTab[cand.key].length > 0) {
					this.activeTab = cand.key;
					this.previewSelected();
					this.tui.requestRender();
					return;
				}
			}
		}

		const next = (idx + step + THEME_TABS.length) % THEME_TABS.length;
		this.activeTab = THEME_TABS[next]!.key;
		this.previewSelected();
		this.tui.requestRender();
	}

	private pickRandomInTab(): void {
		const list = this.filteredByTab[this.activeTab];
		if (list.length === 0) return;
		const cur = this.selectedByTab[this.activeTab];
		let next = cur;
		if (list.length > 1) {
			const candidates: number[] = [];
			for (let i = 0; i < list.length; i++) {
				if (i !== cur) candidates.push(i);
			}
			next = candidates[Math.floor(Math.random() * candidates.length)] ?? 0;
		}
		this.selectedByTab[this.activeTab] = next;
		this.statusNote = `Random preview: ${list[next]!.label}`;
		this.previewSelected();
		this.tui.requestRender();
	}

	private toggleSelectedFavorite(): void {
		const item = this.getSelectedItem();
		if (!item) return;
		const slug = item.slug;
		const label = item.label;
		const seq = ++this.favSeq;
		const prevFavorites = new Set(this.favorites);
		const wasFav = this.favorites.has(slug);
		if (wasFav) this.favorites.delete(slug);
		else this.favorites.add(slug);
		this.statusNote = wasFav ? `Unfavorited ${label}` : `Favorited ${label} ★`;
		this.rebuildTabBuckets();
		this.recomputeFilter(false);
		const newIdx = this.filteredByTab[this.activeTab].findIndex((m) => m.slug === slug);
		if (newIdx >= 0) {
			this.selectedByTab[this.activeTab] = newIdx;
		} else {
			this.previewSelected();
		}
		this.tui.requestRender();

		void this.onToggleFavorite(slug)
			.then((updated) => {
				if (seq !== this.favSeq) return;
				if (!updated) {
					this.favorites = prevFavorites;
					this.statusNote = `Could not update favorite for ${label}`;
				} else {
					this.favorites = new Set(updated);
				}
				const anchoredSlug = this.getSelectedItem()?.slug;
				this.rebuildTabBuckets();
				this.recomputeFilter(false);
				if (anchoredSlug) {
					const idx = this.filteredByTab[this.activeTab].findIndex((m) => m.slug === anchoredSlug);
					if (idx >= 0) this.selectedByTab[this.activeTab] = idx;
				}
				this.tui.requestRender();
			})
			.catch(() => {
				if (seq !== this.favSeq) return;
				this.favorites = prevFavorites;
				this.statusNote = `Could not update favorite for ${label}`;
				this.rebuildTabBuckets();
				this.recomputeFilter(false);
				this.tui.requestRender();
			});
	}

	handleInput(data: string): void {
		const kb = getKeybindings();
		const list = this.filteredByTab[this.activeTab];
		const sel = this.selectedByTab[this.activeTab];

		if (matchesKey(data, "shift+tab")) {
			this.switchTab(-1);
			return;
		}
		if (matchesKey(data, "tab") || kb.matches(data, "tui.input.tab")) {
			this.switchTab(1);
			return;
		}

		if (this.searchInput.getValue().length === 0) {
			if (matchesKey(data, "left")) {
				this.switchTab(-1);
				return;
			}
			if (matchesKey(data, "right")) {
				this.switchTab(1);
				return;
			}
		}

		if (kb.matches(data, "tui.select.up") || matchesKey(data, "up")) {
			if (list.length > 0) {
				this.selectedByTab[this.activeTab] = sel === 0 ? list.length - 1 : sel - 1;
				this.statusNote = "";
				this.previewSelected();
				this.tui.requestRender();
			}
			return;
		}
		if (kb.matches(data, "tui.select.down") || matchesKey(data, "down")) {
			if (list.length > 0) {
				this.selectedByTab[this.activeTab] = sel === list.length - 1 ? 0 : sel + 1;
				this.statusNote = "";
				this.previewSelected();
				this.tui.requestRender();
			}
			return;
		}

		const pageIndex = getSelectPageIndex(kb, data, sel, list.length, MAX_VISIBLE);
		if (pageIndex !== undefined) {
			if (list.length > 0) {
				this.selectedByTab[this.activeTab] = pageIndex;
				this.statusNote = "";
				this.previewSelected();
				this.tui.requestRender();
			}
			return;
		}

		if (matchesKey(data, "ctrl+r")) {
			this.pickRandomInTab();
			return;
		}

		if (matchesKey(data, "ctrl+f")) {
			this.toggleSelectedFavorite();
			return;
		}

		if (kb.matches(data, "tui.select.confirm") || matchesKey(data, "enter")) {
			const item = list[sel];
			if (item) {
				this.onDone({ slug: item.slug, label: item.label });
			}
			return;
		}

		if (kb.matches(data, "tui.select.cancel") || matchesKey(data, "escape")) {
			this.onDone(undefined);
			return;
		}

		const prev = this.searchInput.getValue();
		this.searchInput.handleInput(data);
		if (this.searchInput.getValue() !== prev) {
			this.statusNote = "";
			this.recomputeFilter(false);
			this.previewSelected();
		}
		this.tui.requestRender();
	}

	invalidate(): void {
		this.searchInput.invalidate();
	}

	render(width: number): string[] {
		const w = Math.max(1, Math.floor(width));
		const t = this.theme;
		const lines: string[] = [];
		const rule = t.fg("borderMuted", "─".repeat(w));
		const compact = w < 54;
		const innerGutter = compact ? " " : "  ";
		const gutterW = innerGutter.length * 2;
		const innerWidth = Math.max(1, w - gutterW);

		// 1. Top hairline + optical breathing room
		lines.push(rule);
		lines.push("");

		// 2. Tab bar (fixed 1 line, stable slot widths -> zero horizontal jitter)
		const compactLabels: Record<ThemeTabKey, string> = {
			all: "All",
			dark: "Dk",
			light: "Lt",
			os: "OS",
			favorites: "★",
		};
		const tabParts = THEME_TABS.map((tab) => {
			const total = tab.key === "favorites" ? Math.max(9, this.byTab[tab.key].length) : this.byTab[tab.key].length;
			const count = this.filteredByTab[tab.key].length;
			const label = compact ? compactLabels[tab.key] : tab.label;
			const slotW = visibleWidth(`${label} ${total}`);
			const text = padRight(`${label} ${count}`, slotW);
			if (tab.key === this.activeTab) {
				return t.bg("selectedBg", t.fg("accent", ` ${text} `));
			}
			return t.fg(count > 0 ? "muted" : "dim", ` ${text} `);
		});
		const totalMatched = this.filteredByTab.all.length;
		const rightCounter = compact ? "" : t.fg("dim", `${totalMatched} themes`);
		const leftTabs = innerGutter + tabParts.join(compact ? "" : " ");
		if (rightCounter && visibleWidth(leftTabs) + 2 + visibleWidth(rightCounter) <= w - innerGutter.length) {
			const gap = Math.max(2, w - innerGutter.length - visibleWidth(leftTabs) - visibleWidth(rightCounter));
			lines.push(truncateToWidth(leftTabs + " ".repeat(gap) + rightCounter, w));
		} else {
			lines.push(truncateToWidth(leftTabs, w));
		}

		// 3. Search input (fixed 1 line)
		lines.push("");
		const inputLines = this.searchInput.render(innerWidth);
		lines.push(truncateToWidth(innerGutter + (inputLines[0] ?? ""), w));
		lines.push("");

		// 4. Column header (fixed 1 line)
		const list = this.filteredByTab[this.activeTab];
		const sel = this.selectedByTab[this.activeTab];
		const showSwatch = w >= 44;
		const showBadge = w >= 58;
		const swatchColW = showSwatch ? 5 : 0;
		const badgeColW = showBadge ? 6 : 0;
		const prefixW = compact ? 2 : 4; // "→ " or "→ ✓ "
		const sepW = (showSwatch ? 2 : 0) + (showBadge ? 2 : 0);
		const nameColW = Math.max(4, innerWidth - prefixW - swatchColW - badgeColW - sepW);

		const headerName = padRight(truncateToWidth("Theme", nameColW), nameColW);
		const headerSwatch = showSwatch ? "  " + padLeft("Pal", swatchColW) : "";
		const headerBadge = showBadge ? "  " + padLeft("Mode", badgeColW) : "";
		lines.push(
			truncateToWidth(innerGutter + " ".repeat(prefixW) + t.fg("dim", `${headerName}${headerSwatch}${headerBadge}`), w),
		);

		// 5. Fixed-height list viewport (always exactly MAX_VISIBLE rows -> Δy = 0)
		const startIndex = Math.max(0, Math.min(sel - Math.floor(MAX_VISIBLE / 2), list.length - MAX_VISIBLE));
		const endIndex = Math.min(startIndex + MAX_VISIBLE, list.length);

		if (list.length === 0) {
			const query = this.searchInput.getValue().trim();
			const activeLabel = THEME_TABS.find((tab) => tab.key === this.activeTab)!.label;
			const otherHits = THEME_TABS.filter((tab) => tab.key !== this.activeTab && this.filteredByTab[tab.key].length > 0)
				.map((tab) => `${tab.label} (${this.filteredByTab[tab.key].length})`)
				.join(", ");
			const msg = query
				? otherHits
					? `No matches in ${activeLabel} — Tab to jump: ${otherHits}`
					: `No themes match "${query}"`
				: this.activeTab === "favorites"
					? "No favorites yet — press Ctrl+F on any theme to pin it."
					: `No themes in ${activeLabel}`;
			lines.push(truncateToWidth(innerGutter + "  " + t.fg("muted", msg), w));
			for (let r = 1; r < MAX_VISIBLE; r++) lines.push("");
		} else {
			let rendered = 0;
			for (let i = startIndex; i < endIndex; i++) {
				const item = list[i]!;
				const isSelected = i === sel;
				const isCurrent = item.slug === this.currentSlug;
				const isFav = this.favorites.has(item.slug);

				const cursor = isSelected ? t.fg("accent", "→ ") : "  ";
				const mark = compact ? "" : isCurrent ? t.fg("success", "✓ ") : isFav ? t.fg("warning", "★ ") : "  ";

				const favTail = !compact && isCurrent && isFav ? " ★" : "";
				const nameRaw = truncateToWidth(item.label + favTail, nameColW);
				const namePadded = padRight(nameRaw, nameColW);
				const nameCell = isSelected ? t.fg("accent", namePadded) : t.fg("text", namePadded);

				const swatchCell = showSwatch ? "  " + renderSwatch(item.swatch) : "";

				let badgeCell = "";
				if (showBadge) {
					const badgeStr = formatOsBadge(item.os, item.dark);
					const badgePadded = padLeft(truncateToWidth(badgeStr, badgeColW), badgeColW);
					badgeCell = "  " + (isSelected ? t.fg("accent", badgePadded) : t.fg("muted", badgePadded));
				}

				const row = `${innerGutter}${cursor}${mark}${nameCell}${swatchCell}${badgeCell}`;
				const clamped = truncateToWidth(row, w);
				lines.push(isSelected ? t.bg("selectedBg", padRight(clamped, w)) : clamped);
				rendered++;
			}
			for (let r = rendered; r < MAX_VISIBLE; r++) lines.push("");
		}

		// 6. Selected detail strip + position counter (fixed 1 line)
		lines.push("");
		const selected = list[sel];
		if (selected) {
			const pos = `${sel + 1}/${list.length}`;
			const leftText = this.statusNote
				? `${innerGutter}${t.fg("accent", this.statusNote)}`
				: `${innerGutter}${t.fg("muted", selected.slug)}${t.fg("dim", ` · ${formatOsBadge(selected.os, selected.dark)}${selected.os ? " OS" : ""} · live preview`)}`;
			const rightText = t.fg("dim", pos);
			const rightW = visibleWidth(rightText);
			if (w - innerGutter.length > rightW + 6) {
				const maxLeft = Math.max(4, w - innerGutter.length - rightW - 1);
				const leftTrunc = truncateToWidth(leftText, maxLeft);
				const gap = Math.max(1, w - innerGutter.length - visibleWidth(leftTrunc) - rightW);
				lines.push(truncateToWidth(leftTrunc + " ".repeat(gap) + rightText, w));
			} else {
				lines.push(truncateToWidth(leftText, w));
			}
		} else {
			lines.push("");
		}

		// 7. Footer key hints + bottom hairline (fixed 1 line)
		const hints = compact
			? "Tab · ↑↓ · Enter · Esc"
			: w < 84
				? "Tab/←→ tab · ↑↓ preview · Enter apply · Ctrl+R rand · Ctrl+F fav · Esc"
				: "Tab / ←→ tab · ↑↓ preview · Enter apply · Ctrl+R random · Ctrl+F fav · Esc undo";
		lines.push(truncateToWidth(innerGutter + t.fg("dim", hints), w));
		lines.push(rule);

		return lines;
	}
}

interface CliListResponse {
	ok?: boolean;
	current?: string;
	favorites?: string[];
	themes?: Array<{ slug: string; label: string; dark: boolean; os: string | null }>;
}

interface CliApplyResponse {
	ok?: boolean;
	slug?: string;
	label?: string;
	message?: string;
	error?: string;
}

interface CliFavResponse {
	ok?: boolean;
	favorites?: string[];
}

export default function themmeyPiExtension(pi: ExtensionAPI): void {
	let cachedSlugs: string[] | undefined;
	const getThemeSlugs = (): string[] => {
		if (!cachedSlugs || cachedSlugs.length === 0) {
			const slugs = [...readLocalThemeSwatches().keys()].sort();
			if (slugs.length > 0) cachedSlugs = slugs;
			return slugs;
		}
		return cachedSlugs;
	};

	const loadCatalog = async (
		cli: string,
	): Promise<{ items: PickerThemeItem[]; current: string | undefined; favorites: string[] }> => {
		const swatches = readLocalThemeSwatches();
		const res = await runThemmeyCli(cli, ["list", "--json"], process.env);
		const parsed = parseJsonOutput<CliListResponse>(res.stdout);
		if (parsed?.ok && Array.isArray(parsed.themes) && parsed.themes.length > 0) {
			const items: PickerThemeItem[] = parsed.themes.map((t) => ({
				slug: t.slug,
				label: t.label,
				dark: Boolean(t.dark),
				os: t.os ?? null,
				swatch: swatches.get(t.slug)?.swatch ?? {},
			}));
			return {
				items,
				current: parsed.current,
				favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
			};
		}

		// Fallback if CLI list JSON failed: build directly from installed ~/.pi/agent/themes/themmey-*.json
		const items: PickerThemeItem[] = [...swatches.entries()]
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([slug, meta]) => ({
				slug,
				label: formatSlugLabel(slug),
				dark: meta.dark,
				os: null,
				swatch: meta.swatch,
			}));
		return { items, current: undefined, favorites: [] };
	};

	const applyAndActivate = async (
		cli: string,
		cliArgs: string[],
		ctx: ExtensionCommandContext,
		explicitSlug?: string,
	): Promise<{ ok: boolean; error?: string; slug?: string; label?: string; summary: string }> => {
		const themeFile = join(getPiAgentDir(), "themes", "themmey.json");
		const existedBefore = existsSync(themeFile);
		const res = await runThemmeyCli(cli, [...cliArgs, "--json"], process.env);
		const parsed = parseJsonOutput<CliApplyResponse>(res.stdout);
		const rawOut = formatCliOutput(res);

		if (res.code !== 0 || parsed?.ok === false) {
			return {
				ok: false,
				error: parsed?.error || rawOut || `Themmey exited with code ${res.code}`,
				summary: "",
			};
		}

		const appliedSlug = parsed?.slug || explicitSlug;
		const appliedLabel = parsed?.label || appliedSlug || "Themmey";
		let themeNote = "";
		if (ctx.hasUI) {
			ensurePiSettingsUsesLiveThemmey();
			const live = activateLivePiTheme((name) => ctx.ui.setTheme(name), appliedSlug, existedBefore);
			themeNote = live.note;
		}
		const msg = parsed?.message || `Applied ${appliedLabel} across Pi, Herdr, and terminals.`;
		return {
			ok: true,
			slug: appliedSlug,
			label: appliedLabel,
			summary: `${msg}${themeNote}`,
		};
	};

	const openInteractivePicker = async (cli: string, ctx: ExtensionCommandContext, initialQuery?: string): Promise<void> => {
		if (!ctx.hasUI) {
			ctx.ui.notify(
				"Usage: /themmey <name> | /themmey random [dark|light|os|fav] | /themmey list [query] | /themmey fav",
				"info",
			);
			return;
		}

		const { items, current, favorites } = await loadCatalog(cli);
		if (items.length === 0) {
			ctx.ui.notify("No Themmey themes found in ~/.pi/agent/themes. Run `node scripts/install-pi-themes.mjs --extension`.", "error");
			return;
		}

		// Prefer persisted settings.json theme (preserves "light/dark" auto-sync) before resolved runtime name.
		const originalThemeName = readPiThemeSetting() || ctx.ui.theme?.name || "system";
		const restoreTheme = (): void => {
			try {
				const res = ctx.ui.setTheme(originalThemeName);
				if (!(res && typeof res === "object" && "success" in res && !res.success)) return;
			} catch {
				// fall through
			}
			if (current) {
				try {
					const inst = ctx.ui.getTheme(`themmey-${current}`);
					if (inst) {
						ctx.ui.setTheme(inst);
						return;
					}
				} catch {
					// fall through
				}
			}
			try {
				ctx.ui.setTheme("system");
			} catch {
				// ignore
			}
		};

		const picked = await ctx.ui.custom<ThemePickerResult | undefined>((tui, theme, _kb, done) => {
			return new ThemmeyPicker(
				tui,
				theme,
				items,
				current,
				favorites,
				initialQuery,
				(slug) => {
					try {
						// Pass a Theme instance (not a string name) so live try-on repaints in 0ms
						// without mutating ~/.pi/agent/settings.json on every arrow press.
						const inst = ctx.ui.getTheme(`themmey-${slug}`);
						if (inst) ctx.ui.setTheme(inst);
					} catch {
						// Best-effort instant live preview
					}
				},
				async (slug) => {
					const favRes = await runThemmeyCli(cli, ["fav", slug, "--json"], process.env);
					const favJson = parseJsonOutput<CliFavResponse>(favRes.stdout);
					return favJson?.ok && Array.isArray(favJson.favorites) ? favJson.favorites : undefined;
				},
				done,
			);
		});

		if (!picked) {
			restoreTheme();
			return;
		}

		const applied = await applyAndActivate(cli, ["apply", picked.slug, "--skip-font-prompt"], ctx, picked.slug);
		if (!applied.ok) {
			restoreTheme();
			ctx.ui.notify(applied.error || `Could not apply ${picked.label}`, "error");
			return;
		}
		ctx.ui.notify(applied.summary, "info");
	};

	pi.registerCommand("themmey", {
		description: "Interactive 200-theme picker & live sync across Pi, Herdr, terminals, and IDEs",
		getArgumentCompletions: (prefix: string) => {
			const q = prefix.trim().toLowerCase();
			const subHits = SUBCOMMANDS.filter((s) => s.startsWith(q)).map((s) => ({
				value: s,
				label: s,
				description:
					s === "random"
						? "Pick a random theme [dark|light|os|windows|mac|linux|fav]"
						: s === "list"
							? "Open interactive picker filtered by [query]"
							: s === "fav"
								? "Toggle favorite on active or named theme"
								: "Manage retro console fonts [status|install|sync|uninstall|reset]",
			}));
			const themeHits = getThemeSlugs()
				.filter((slug) => !q || slug.includes(q))
				.slice(0, 20)
				.map((slug) => ({
					value: slug,
					label: slug,
					description: `Apply ${formatSlugLabel(slug)}`,
				}));
			const hits = [...subHits, ...themeHits];
			return hits.length ? hits : null;
		},
		handler: async (args: string, ctx: ExtensionCommandContext) => {
			const cli = resolveThemmeyCli();
			if (!cli) {
				ctx.ui.notify(
					"Themmey CLI not found. Set THEMMEY_ROOT or run `node scripts/install-pi-themes.mjs --extension` from your Themmey checkout.",
					"error",
				);
				return;
			}
			const split = splitArgs(args);
			if (!split.ok) {
				ctx.ui.notify(split.error, "error");
				return;
			}
			const parsed = split.args;

			// Bare `/themmey` -> open the interactive TUI theme picker!
			if (parsed.length === 0) {
				await openInteractivePicker(cli, ctx);
				return;
			}

			const first = parsed[0]!.toLowerCase();

			// `/themmey list [query]` -> open interactive picker pre-filtered when UI is available
			if (first === "list") {
				if (ctx.hasUI) {
					const query = parsed.slice(1).join(" ").trim() || undefined;
					await openInteractivePicker(cli, ctx, query);
					return;
				}
				const res = await runThemmeyCli(cli, parsed, process.env);
				const out = formatCliOutput(res);
				ctx.ui.notify(out || "No themes returned.", res.code === 0 ? "info" : "error");
				return;
			}

			// `/themmey fonts ...` or `/themmey fav ...` -> delegate directly to CLI
			if (first === "fonts" || first === "fav") {
				const res = await runThemmeyCli(cli, parsed, process.env);
				const out = formatCliOutput(res);
				ctx.ui.notify(out.split(/\r?\n/).slice(0, 6).join("\n") || "Themmey updated.", res.code === 0 ? "info" : "error");
				return;
			}

			// `/themmey random ...` or `/themmey <name> [--font|--no-font]`
			const cliArgs = first === "random" ? parsed : ["apply", ...parsed];
			const applied = await applyAndActivate(cli, cliArgs, ctx);
			if (!applied.ok) {
				// If a direct name query didn't match an exact theme, open the interactive picker pre-filtered!
				if (first !== "random" && ctx.hasUI && /no theme matches/i.test(applied.error ?? "")) {
					await openInteractivePicker(cli, ctx, parsed.join(" "));
					return;
				}
				ctx.ui.notify(applied.error || "Could not apply theme.", "error");
				return;
			}
			ctx.ui.notify(applied.summary, "info");
		},
	});
}
