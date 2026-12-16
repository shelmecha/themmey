/**
 * Themmey extension for Pi coding agent (/themmey [name|random|list|fav|fonts]).
 *
 * Delegates theme application to Themmey's CLI so a single `/themmey <name>` or
 * `/themmey random` inside Pi recolors Pi (live hot-reload via `themes/themmey.json`),
 * Herdr, Windows Terminal, IDEs, Claude Code, and Antigravity CLI together.
 */

import { execFile } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";

// Optional repo fallback stamped by `node scripts/install-pi-themes.mjs --extension` (empty in source).
const INSTALLED_THEMMEY_CLI = "";

const SUBCOMMANDS = ["random", "list", "fav", "fonts"];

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

function piUsesThemmeyTheme(env: NodeJS.ProcessEnv = process.env): boolean {
	try {
		const dir = env.PI_CODING_AGENT_DIR?.trim() || join(env.USERPROFILE || env.HOME || homedir(), ".pi", "agent");
		const settings = join(dir, "settings.json");
		if (!existsSync(settings)) return true;
		const parsed = JSON.parse(readFileSync(settings, "utf8")) as { theme?: unknown };
		return parsed.theme === undefined || parsed.theme === "themmey";
	} catch {
		return false;
	}
}

function runThemmeyCli(cliPath: string, argv: string[], env: NodeJS.ProcessEnv): Promise<{ code: number; stdout: string; stderr: string }> {
	return new Promise((resolve) => {
		execFile(
			process.execPath,
			[cliPath, ...argv],
			{ env, timeout: 20_000, maxBuffer: 2 * 1024 * 1024 },
			(err, stdout, stderr) => {
				const code = err && typeof (err as NodeJS.ErrnoException).code === "number"
					? Number((err as NodeJS.ErrnoException).code)
					: err
						? 1
						: 0;
				resolve({ code, stdout: String(stdout ?? "").trim(), stderr: String(stderr ?? "").trim() });
			},
		);
	});
}

export default function themmeyPiExtension(pi: ExtensionAPI): void {
	pi.registerCommand("themmey", {
		description: "Apply or browse 200 Themmey palettes across Pi, Herdr, terminals, and IDEs",
		getArgumentCompletions: (prefix: string) => {
			const q = prefix.trim().toLowerCase();
			const hits = SUBCOMMANDS.filter((s) => s.startsWith(q)).map((s) => ({
				value: s,
				label: s,
				description:
					s === "random"
						? "Pick a random theme [dark|light|os|windows|mac|linux|fav]"
						: s === "list"
							? "List themes [dark|light|os|favorites|<query>]"
							: s === "fav"
								? "Toggle favorite on active or named theme"
								: "Manage retro console fonts [status|install|sync|uninstall|reset]",
			}));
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
			if (parsed.length === 0) {
				ctx.ui.notify(
					"Usage: /themmey <name> | /themmey random [dark|light|os|fav] | /themmey list [query] | /themmey fav — or open /settings → Theme to browse all 200 installed Pi themes.",
					"info",
				);
				return;
			}
			const first = parsed[0]!.toLowerCase();
			const cliArgs = SUBCOMMANDS.includes(first) ? parsed : ["apply", ...parsed];
			const res = await runThemmeyCli(cli, cliArgs, process.env);
			const out = [res.stdout, res.stderr].filter(Boolean).join("\n");
			if (res.code !== 0) {
				ctx.ui.notify(out || `Themmey exited with code ${res.code}`, "error");
				return;
			}
			// Only switch Pi's live theme if settings.json allows Themmey (respecting custom user themes).
			let themeNote = "";
			if (first !== "list" && first !== "fonts" && first !== "fav" && ctx.hasUI && piUsesThemmeyTheme()) {
				try {
					const applied = ctx.ui.setTheme("themmey");
					if (applied && typeof applied === "object" && "success" in applied && !applied.success) {
						themeNote = "\n(Run /reload once to load the newly written `themmey` theme in Pi.)";
					}
				} catch {
					themeNote = "\n(Run /reload once to load the newly written `themmey` theme in Pi.)";
				}
			}
			const summary = (out.split(/\r?\n/).slice(0, 6).join("\n") || "Themmey updated.") + themeNote;
			ctx.ui.notify(summary, "info");
		},
	});
}
