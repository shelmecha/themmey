// Themmey native GPUI overlay picker for Herdr.
// Instant local render from catalog.js; serializes live try-on, keep, and Esc undo via themmey-cli.mjs.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, theme, props, closeOverlay, checking, notify, run, setShared } from "herdr";
import { CATALOG } from "./catalog.js";
import { CLI_PATH } from "./cli-path.js";

const TABS = ["dark", "light", "os", "favorites"];
const OS_SECTIONS = [
  { os: "windows", title: "Windows" },
  { os: "mac", title: "Mac" },
  { os: "linux", title: "Linux" },
];
const OS_FILTERS = [
  { key: "all", label: "All" },
  { key: "windows", label: "Windows" },
  { key: "mac", label: "Mac" },
  { key: "linux", label: "Linux" },
];
const RENDER_MODES = [
  { key: "auto", label: "Auto" },
  { key: "grayscale", label: "Modern" },
  { key: "aliased", label: "Retro" },
];
const ALL_RENDER_KEYS = new Set(["auto", "grayscale", "crisp", "cleartype", "aliased"]);
const OS_ORDER = { windows: 0, mac: 1, linux: 2 };
const HEADER_H = 24;
const ROW_H = 32;
const SHOWN = 9;
const LIST_H = SHOWN * ROW_H;
const TRY_ON_DELAY_MS = 40;
const CHIPS = ["accent", "red", "green", "yellow", "blue", "magenta"];
const PREVIEW_CHIPS = ["bg", "fg", "accent", "red", "yellow", "green", "cyan", "magenta"];

function itemOs(item) {
  return item?.os || (item?.windows ? "windows" : undefined);
}

export default class ThemmeyPicker extends View {
  init(_props, cx) {
    this.section = "dark";
    this.osFilter = "all";
    this.query = "";
    this.at = 0;
    this.scroll = 0;
    this.maxScroll = 0;
    this.favorites = [];
    this.windowsFont = true;
    this.herdrRender = "auto";
    this.lastSavedRender = "auto";
    this.pendingRender = null;
    this.openSettingsAfterDrain = false;
    this.fontStatuses = {};
    this.fontPromptDontAsk = false;
    this.confirmPrompt = null;
    this.currentSlug = "";
    this.baselineLoaded = false;
    this.stateLoading = false;
    this.stateFailed = false;
    this.closed = false;
    this.openedSlug = "";
    this.openedFont = true;
    this.dirtyTryOn = false;
    this.sessionId = `herdr-${Date.now()}`;
    this.trySeq = 0;
    this.running = false;
    this.pendingTryOn = null;
    this.finalJob = null;
    this.closingAction = false;
    this.finalCloseAfterDrain = false;
    this.statusNote = "";
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Search 201 themes by name or slug…" });

    this.input.on("change", (_e, cx) => {
      if (this.confirmPrompt || this.closingAction) return;
      this.query = this.input.value();
      this.at = 0;
      this.scroll = 0;
      this.scheduleTryOn(cx);
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => {
      if (this.confirmPrompt || this.closingAction) return;
      this.keepSelected(cx);
    });

    if (checking()) return;

    this.input.focus();
    cx.timer.after(120, () => {
      if (!this.closed && !this.confirmPrompt && !this.closingAction) this.input.focus();
    });

    this.loadState(cx);
  }

  closeNow() {
    this.closed = true;
    closeOverlay(props().overlay);
  }

  // Initial state load: one automatic retry; an invalid state never becomes the baseline.
  loadState(cx) {
    if (this.stateLoading || this.closed || this.baselineLoaded) return;
    this.stateLoading = true;
    this.stateFailed = false;
    this.statusNote = "Reading settings…";
    cx.notify();
    cx.spawn(async (cx) => {
      let st = null;
      for (let attempt = 0; attempt < 2 && !st && !this.closed; attempt++) {
        try {
          const res = await exec("node", [CLI_PATH, "state", "--json"], { timeout: 4000 });
          if (res.code !== 0 || !res.stdout) continue;
          const parsed = JSON.parse(res.stdout);
          if (!parsed || parsed.ok === false || !CATALOG.some((t) => t.slug === parsed.current)
            || (parsed.active !== "" && !CATALOG.some((t) => t.slug === parsed.active))) continue;
          st = parsed;
        } catch {}
      }
      this.stateLoading = false;
      if (this.closed) return;
      if (!st) {
        this.stateFailed = true;
        this.statusNote = "Could not read settings";
        cx.notify();
        return;
      }
      this.stateFailed = false;
      this.statusNote = "";
      // Keep search/navigation the user started while state was loading.
      const untouched = this.trySeq === 0;
      this.currentSlug = st.current;
      this.openedSlug = st.active;
      this.windowsFont = st.windowsFont !== false;
      this.openedFont = this.windowsFont;
      this.herdrRender = ALL_RENDER_KEYS.has(st.herdrRender) ? st.herdrRender : "auto";
      this.lastSavedRender = this.herdrRender;
      this.fontStatuses = st.fontStatuses && typeof st.fontStatuses === "object" ? st.fontStatuses : {};
      this.fontPromptDontAsk = Boolean(st.fontPromptDontAsk);
      this.baselineLoaded = true;
      this.favorites = Array.isArray(st.favorites) ? st.favorites : [];
      if (untouched) this.selectThemeBySlug(this.currentSlug);
      else if (!st.pendingFontPrompt) this.scheduleTryOn(cx);

      if (st.pendingFontPrompt && typeof st.pendingFontPrompt.slug === "string") {
        const p = st.pendingFontPrompt;
        this.selectThemeBySlug(p.slug);
        const pSt = this.fontStatuses[p.slug];
        const eligible = !this.fontPromptDontAsk && (!pSt || pSt.status === "missing");
        if (eligible) {
          this.windowsFont = true;
          const targetTheme = CATALOG.find((t) => t.slug === p.slug) || { slug: p.slug, label: p.label || p.slug, os: "windows", dark: true, colors: CATALOG[0].colors };
          this.confirmPrompt = {
            theme: targetTheme,
            targetFont: pSt?.targetFont || p.targetFont || "",
            targetFontId: pSt?.targetFontId || p.targetFontId || "",
            fallbackFont: pSt?.fallbackFont || p.fallbackFont || "Consolas",
            choice: 0,
            busy: false,
            promptId: p.id,
          };
          this.handle.focus();
        } else {
          this.closingAction = true;
          this.finalCloseAfterDrain = true;
          this.finalJob = {
            run: async () => {
              await this.applyThemeAndNotify(p.slug, true, p.label || p.slug);
              await this.drainPendingPromptsAndFinish(p.id, cx);
            },
          };
          this.runQueue(cx);
        }
      }
      cx.notify();
    });
  }

  selectThemeBySlug(slug) {
    const cur = CATALOG.find((t) => t.slug === slug);
    if (!cur) return;
    this.section = itemOs(cur) ? "os" : cur.dark ? "dark" : "light";
    if (this.section === "os") this.osFilter = "all";
    this.query = "";
    this.input.set_value("");
    const items = this.filtered();
    const idx = items.findIndex((t) => t.slug === cur.slug);
    this.at = idx >= 0 ? idx : 0;
    this.ensureSelectedVisible(this.buildDisplayRows(items));
  }

  tabItems(tab, query = "", osFilter = "all") {
    const favSet = new Set(this.favorites);
    const needle = query.trim().toLowerCase();
    // The same words with other spaces or dashes ("antigravity pink", "synthwave 84") still find the theme.
    const bare = /^[a-z0-9\s-]+$/.test(needle) ? needle.replace(/[\s-]+/g, "") : "";
    const matched = CATALOG.filter((item) => {
      const os = itemOs(item);
      const inTab =
        tab === "favorites"
          ? favSet.has(item.slug)
          : tab === "os"
            ? Boolean(os) && (osFilter === "all" || os === osFilter)
            : item.dark === (tab === "dark");
      if (!inTab) return false;
      if (!needle) return true;
      return item.label.toLowerCase().includes(needle) || item.slug.toLowerCase().includes(needle)
        || (bare !== "" && item.slug.replaceAll("-", "").includes(bare));
    });
    if (tab !== "os") return matched;
    return [...matched].sort(
      (a, b) => (OS_ORDER[itemOs(a)] ?? 99) - (OS_ORDER[itemOs(b)] ?? 99) || a.label.localeCompare(b.label),
    );
  }

  filtered() {
    return this.tabItems(this.section, this.query, this.section === "os" ? this.osFilter : "all");
  }

  buildDisplayRows(items = this.filtered()) {
    const rows = [];
    const itemLayouts = new Array(items.length);
    let y = 0;

    if (this.section === "os") {
      for (const sec of OS_SECTIONS) {
        const secItems = [];
        for (let i = 0; i < items.length; i++) {
          if (itemOs(items[i]) === sec.os) secItems.push({ item: items[i], index: i });
        }
        if (!secItems.length) continue;
        rows.push({ kind: "header", os: sec.os, title: sec.title, count: secItems.length, y, height: HEADER_H });
        y += HEADER_H;
        for (const entry of secItems) {
          rows.push({ kind: "theme", item: entry.item, index: entry.index, y, height: ROW_H });
          itemLayouts[entry.index] = { y, height: ROW_H };
          y += ROW_H;
        }
      }
    } else {
      for (let i = 0; i < items.length; i++) {
        rows.push({ kind: "theme", item: items[i], index: i, y, height: ROW_H });
        itemLayouts[i] = { y, height: ROW_H };
        y += ROW_H;
      }
    }

    return { rows, totalHeight: y, itemLayouts };
  }

  ensureSelectedVisible(layout = this.buildDisplayRows()) {
    const resolved = layout && typeof layout === "object" ? layout : this.buildDisplayRows();
    const total = resolved.totalHeight;
    this.maxScroll = Math.max(0, total - LIST_H);
    const sel = resolved.itemLayouts[this.at];
    if (sel) {
      const top = sel.y;
      const bottom = sel.y + sel.height;
      if (top < this.scroll) this.scroll = this.at === 0 ? 0 : top;
      if (bottom > this.scroll + LIST_H) this.scroll = bottom - LIST_H;
    }
    this.scroll = Math.max(0, Math.min(this.scroll, this.maxScroll));
  }

  scheduleTryOn(cx) {
    const seq = ++this.trySeq;
    this.pendingTryOn = null;
    if (!this.baselineLoaded || !this.openedSlug) {
      return;
    }
    const items = this.filtered();
    const sel = items[this.at];
    if (!sel) {
      this.pendingTryOn = null;
      return;
    }
    cx.timer.after(TRY_ON_DELAY_MS, (cx) => {
      if (this.closed || seq !== this.trySeq || this.closingAction) return;
      this.enqueueTryOn({
        kind: "tryOn",
        slug: sel.slug,
        fontFlag: this.windowsFont ? "--font" : "--no-font",
      }, cx);
    });
  }

  runQueue(cx) {
    if (this.running) return;
    this.running = true;
    cx.spawn(async (cx) => {
      while (true) {
        if (this.pendingRender) {
          const mode = this.pendingRender;
          this.pendingRender = null;
          setShared("themmey.render-applied", mode);
          try {
            const res = await exec("node", [CLI_PATH, "render", mode, "--json"], { timeout: 6000 });
            const out = res.code === 0 && res.stdout ? JSON.parse(res.stdout) : null;
            if (out?.ok) {
              const confirmed = out.mode || mode;
              this.lastSavedRender = confirmed;
              setShared("themmey.render-applied", confirmed);
              if (!this.closingAction) {
                if (!this.pendingRender) this.herdrRender = confirmed;
                this.statusNote = "";
              }
            } else {
              if (!this.pendingRender) setShared("themmey.render-applied", "");
              if (!this.closingAction) {
                if (!this.pendingRender) this.herdrRender = this.lastSavedRender;
                this.statusNote = "Render change failed";
              }
            }
          } catch {
            if (!this.pendingRender) setShared("themmey.render-applied", "");
            if (!this.closingAction) {
              if (!this.pendingRender) this.herdrRender = this.lastSavedRender;
              this.statusNote = "Render change failed";
            }
          }
          continue;
        }
        if (this.finalJob) {
          const fin = this.finalJob;
          this.finalJob = null;
          this.pendingTryOn = null;
          try {
            await fin.run();
          } catch {}
          continue;
        }
        if (this.closingAction || !this.pendingTryOn) break;
        const next = this.pendingTryOn;
        this.pendingTryOn = null;
        try {
          const args = [
            CLI_PATH,
            "apply",
            ...(next.slug ? [next.slug] : []),
            next.fontFlag,
            "--try-on",
            ...(next.slug ? ["--herdr-preview"] : []),
            "--picker-session",
            this.sessionId,
            "--json",
          ];
          this.dirtyTryOn = true;
          const res = await exec("node", args, { timeout: 6000 });
          if (!this.closingAction) this.statusNote = res.code === 0 ? "" : "Preview unavailable";
        } catch {
          if (!this.closingAction) this.statusNote = "Preview unavailable";
        }
      }
      this.running = false;
      if (this.finalCloseAfterDrain) {
        this.finalCloseAfterDrain = false;
        const openSettings = this.openSettingsAfterDrain;
        this.openSettingsAfterDrain = false;
        this.closeNow();
        if (openSettings) run("app.settings", { section: "look" });
      } else {
        cx.notify();
      }
    });
  }

  enqueueTryOn(job, cx) {
    if (this.closingAction) return;
    this.pendingTryOn = job;
    this.runQueue(cx);
  }

  switchSection(nextTab, cx) {
    if (this.confirmPrompt || this.closingAction) return;
    this.section = nextTab;
    this.at = 0;
    this.scroll = 0;
    const items = this.filtered();
    const layout = this.buildDisplayRows(items);
    const activeIdx = items.findIndex((item) => item.slug === this.currentSlug);
    if (activeIdx >= 0) {
      this.at = activeIdx;
      this.ensureSelectedVisible(layout);
    } else {
      this.maxScroll = Math.max(0, layout.totalHeight - LIST_H);
    }
    this.scheduleTryOn(cx);
    cx.notify();
  }

  setOsFilter(nextFilter, cx) {
    if (this.confirmPrompt || this.closingAction) return;
    if (this.osFilter === nextFilter) return;
    this.osFilter = nextFilter;
    this.at = 0;
    this.scroll = 0;
    const items = this.filtered();
    const layout = this.buildDisplayRows(items);
    const activeIdx = items.findIndex((item) => item.slug === this.currentSlug);
    if (activeIdx >= 0) {
      this.at = activeIdx;
      this.ensureSelectedVisible(layout);
    } else {
      this.maxScroll = Math.max(0, layout.totalHeight - LIST_H);
    }
    this.scheduleTryOn(cx);
    cx.notify();
  }

  move(delta, cx) {
    if (this.confirmPrompt || this.closingAction) return;
    const items = this.filtered();
    if (!items.length) return;
    this.at = Math.max(0, Math.min(items.length - 1, this.at + delta));
    this.ensureSelectedVisible(this.buildDisplayRows(items));
    this.scheduleTryOn(cx);
    cx.notify();
  }

  pickRandom(cx) {
    if (this.confirmPrompt || this.closingAction) return;
    const items = this.filtered();
    if (!items.length) return;
    const sel = items[this.at];
    const pool = items.length > 1 && sel ? items.filter((t) => t.slug !== sel.slug) : items;
    const picked = pool[Math.floor(Math.random() * pool.length)] ?? items[0];
    const nextIdx = items.findIndex((t) => t.slug === picked.slug);
    if (nextIdx >= 0) {
      this.at = nextIdx;
      this.ensureSelectedVisible(this.buildDisplayRows(items));
      this.scheduleTryOn(cx);
      cx.notify();
    }
  }

  toggleFont(cx) {
    if (this.confirmPrompt || this.closingAction || !this.baselineLoaded) return;
    this.windowsFont = !this.windowsFont;
    this.dirtyTryOn = true;
    this.trySeq++;
    const items = this.filtered();
    const sel = items[this.at] ?? CATALOG.find((t) => t.slug === this.currentSlug) ?? CATALOG[0];
    this.enqueueTryOn({
      kind: "tryOn",
      slug: this.openedSlug ? sel.slug : "",
      fontFlag: this.windowsFont ? "--font" : "--no-font",
    }, cx);
    cx.notify();
  }

  setHerdrRender(mode, cx) {
    if (this.confirmPrompt || this.closingAction || !this.baselineLoaded) return;
    if (!ALL_RENDER_KEYS.has(mode)) return;
    if (this.herdrRender === mode && !this.pendingRender) return;
    this.herdrRender = mode;
    this.pendingRender = mode;
    this.runQueue(cx);
    cx.notify();
  }

  cycleHerdrRender(cx) {
    const idx = RENDER_MODES.findIndex((m) => m.key === this.herdrRender);
    const next = RENDER_MODES[(idx + 1) % RENDER_MODES.length];
    this.setHerdrRender(next.key, cx);
  }

  openLookSettings(cx) {
    if (this.confirmPrompt || this.closingAction) return;
    if (!this.running && !this.pendingRender && !this.dirtyTryOn) {
      this.closingAction = true;
      this.trySeq++;
      this.pendingTryOn = null;
      this.closeNow();
      run("app.settings", { section: "look" });
      return;
    }
    this.query = "";
    this.input.set_value("");
    this.openSettingsAfterDrain = true;
    this.cancelOrUndo(cx);
  }

  toggleFav(cx) {
    if (this.confirmPrompt || this.closingAction || !this.baselineLoaded) return;
    const items = this.filtered();
    const sel = items[this.at];
    if (!sel) return;
    const prevFavorites = this.favorites;
    const exists = prevFavorites.includes(sel.slug);
    const setFavorites = (next, cx) => {
      const before = this.filtered()[this.at]?.slug;
      this.favorites = next;
      if (this.section !== "favorites") return;
      // The Favorites list changed under the cursor: keep the row in range and preview what is now selected.
      const list = this.filtered();
      this.at = Math.max(0, Math.min(this.at, list.length - 1));
      this.ensureSelectedVisible(this.buildDisplayRows(list));
      if (list.length && list[this.at].slug !== before) this.scheduleTryOn(cx);
    };
    setFavorites(exists ? prevFavorites.filter((s) => s !== sel.slug) : [...prevFavorites, sel.slug], cx);
    cx.spawn(async (cx) => {
      let saved = false;
      try {
        const res = await exec("node", [CLI_PATH, "fav", sel.slug, "--json"], { timeout: 4000 });
        if (res.code === 0 && res.stdout) {
          const out = JSON.parse(res.stdout);
          if (out.ok && Array.isArray(out.favorites)) {
            saved = true;
            if (out.favorites.join("\n") !== this.favorites.join("\n")) setFavorites(out.favorites, cx);
          }
        }
      } catch {}
      if (!saved && !this.closingAction) {
        setFavorites(prevFavorites, cx);
        this.statusNote = "Favorite not saved";
      }
      cx.notify();
    });
    cx.notify();
  }

  async applyThemeAndNotify(slug, useFont, fallbackLabel) {
    const sel = CATALOG.find((t) => t.slug === slug);
    const label = sel?.label || fallbackLabel || slug;
    const fontArg = useFont ? "--font" : "--no-font";
    try {
      const res = await exec(
        "node",
        [CLI_PATH, "apply", slug, fontArg, "--skip-font-prompt", "--picker-session", this.sessionId, "--json"],
        { timeout: 10000 },
      );
      let out = null;
      if (res.stdout) {
        try { out = JSON.parse(res.stdout); } catch {}
      }
      if (res.code === 0 && (!out || out.ok !== false)) {
        notify({
          title: `Theme: ${label}`,
          body: (sel ? itemOs(sel) : out?.os) && useFont
            ? "Retro OS colors, era font & cell spacing active"
            : sel?.dark
              ? "Applied dark palette across apps"
              : "Applied light palette across apps",
          level: "success",
        });
      } else {
        notify({
          title: `Could not apply ${label}`,
          body: out?.error || res.stderr || "See CLI logs",
          level: "error",
        });
      }
    } catch (err) {
      notify({ title: `Could not apply ${label}`, body: String(err), level: "error" });
    }
  }

  async drainPendingPromptsAndFinish(initialPromptId, _cx) {
    let parsedAck = null;
    if (initialPromptId) {
      try {
        const ackRes = await exec("node", [CLI_PATH, "fonts", "ack-prompt", initialPromptId, "--json"], { timeout: 5000 });
        if (ackRes.stdout) {
          try { parsedAck = JSON.parse(ackRes.stdout); } catch {}
        }
      } catch {}
    }

    for (let guard = 0; guard < 16; guard++) {
      let st = null;
      try {
        const stRes = await exec("node", [CLI_PATH, "state", "--json"], { timeout: 5000 });
        if (stRes.code === 0 && stRes.stdout) {
          st = JSON.parse(stRes.stdout);
          this.fontPromptDontAsk = Boolean(st.fontPromptDontAsk);
          if (st.fontStatuses && typeof st.fontStatuses === "object") {
            this.fontStatuses = st.fontStatuses;
          }
        }
      } catch {}

      const candidate = st?.pendingFontPrompt ?? parsedAck?.nextPrompt ?? null;
      parsedAck = null;
      if (!candidate) {
        this.confirmPrompt = null;
        this.closingAction = true;
        this.finalCloseAfterDrain = true;
        return;
      }

      const candSt = this.fontStatuses?.[candidate.slug];
      const stillMissing = !this.fontPromptDontAsk && (!candSt || candSt.status === "missing");
      if (!stillMissing) {
        await this.applyThemeAndNotify(candidate.slug, this.windowsFont, candidate.label);
        try {
          const nextAckRes = await exec("node", [CLI_PATH, "fonts", "ack-prompt", candidate.id, "--json"], { timeout: 5000 });
          if (nextAckRes.stdout) {
            try { parsedAck = JSON.parse(nextAckRes.stdout); } catch {}
          }
        } catch {}
        continue;
      }

      this.closingAction = false;
      this.finalCloseAfterDrain = false;
      this.windowsFont = true;
      this.selectThemeBySlug(candidate.slug);
      const targetTheme = CATALOG.find((t) => t.slug === candidate.slug) || {
        slug: candidate.slug,
        label: candidate.label || candidate.slug,
        os: "windows",
        dark: true,
        colors: CATALOG[0].colors,
      };
      this.confirmPrompt = {
        theme: targetTheme,
        targetFont: candSt?.targetFont || candidate.targetFont || "",
        targetFontId: candSt?.targetFontId || candidate.targetFontId || "",
        fallbackFont: candSt?.fallbackFont || candidate.fallbackFont || "Consolas",
        choice: 0,
        busy: false,
        promptId: candidate.id,
      };
      this.statusNote = "";
      this.handle.focus();
      return;
    }

    this.confirmPrompt = null;
    this.closingAction = true;
    this.finalCloseAfterDrain = true;
  }

  commitFontChoice(choiceIdx, cx) {
    if (!this.confirmPrompt || this.confirmPrompt.busy || this.closingAction) return;
    const cp = this.confirmPrompt;
    cp.choice = choiceIdx;
    cp.busy = true;
    ++this.trySeq;
    this.pendingTryOn = null;
    this.statusNote = choiceIdx <= 1 ? "Installing fonts…" : "Applying theme…";
    this.finalJob = {
      run: async () => {
        if (choiceIdx === 0) {
          const targetArg = cp.targetFontId || cp.theme.slug;
          const insRes = await exec("node", [CLI_PATH, "fonts", "install", targetArg, "--json"], { timeout: 30000 }).catch((err) => ({ code: 1, stderr: String(err), stdout: "" }));
          if (insRes.code !== 0) {
            let errOut = null;
            if (insRes.stdout) { try { errOut = JSON.parse(insRes.stdout); } catch {} }
            notify({
              title: `Could not install ${cp.targetFont || targetArg}`,
              body: errOut?.error || insRes.stderr || "Using fallback font",
              level: "warning",
            });
          } else {
            try {
              const stRes = await exec("node", [CLI_PATH, "state", "--json"], { timeout: 5000 });
              if (stRes.code === 0 && stRes.stdout) {
                const st = JSON.parse(stRes.stdout);
                if (st.fontStatuses) this.fontStatuses = st.fontStatuses;
              }
            } catch {}
          }
          await this.applyThemeAndNotify(cp.theme.slug, true, cp.theme.label);
        } else if (choiceIdx === 1) {
          const insRes = await exec("node", [CLI_PATH, "fonts", "install", "all", "--json"], { timeout: 60000 }).catch((err) => ({ code: 1, stderr: String(err), stdout: "" }));
          if (insRes.code !== 0) {
            let errOut = null;
            if (insRes.stdout) { try { errOut = JSON.parse(insRes.stdout); } catch {} }
            notify({
              title: "Some fonts could not be installed",
              body: errOut?.error || insRes.stderr || "Using fallback font",
              level: "warning",
            });
          } else {
            try {
              const stRes = await exec("node", [CLI_PATH, "state", "--json"], { timeout: 5000 });
              if (stRes.code === 0 && stRes.stdout) {
                const st = JSON.parse(stRes.stdout);
                if (st.fontStatuses) this.fontStatuses = st.fontStatuses;
              }
            } catch {}
          }
          await this.applyThemeAndNotify(cp.theme.slug, true, cp.theme.label);
        } else if (choiceIdx === 2) {
          await this.applyThemeAndNotify(cp.theme.slug, true, cp.theme.label);
        } else if (choiceIdx === 3) {
          await exec("node", [CLI_PATH, "fonts", "dont-ask", "--json"], { timeout: 5000 }).catch(() => {});
          this.fontPromptDontAsk = true;
          await this.applyThemeAndNotify(cp.theme.slug, true, cp.theme.label);
        }
        await this.drainPendingPromptsAndFinish(cp.promptId, cx);
      },
    };
    this.runQueue(cx);
    cx.notify();
  }

  cancelFontPrompt(cx) {
    if (!this.confirmPrompt || this.confirmPrompt.busy) return;
    if (this.confirmPrompt.promptId === null) {
      this.confirmPrompt = null;
      this.statusNote = "";
      this.input.focus();
      cx.notify();
      return;
    }
    const promptId = this.confirmPrompt.promptId;
    this.confirmPrompt.busy = true;
    ++this.trySeq;
    this.pendingTryOn = null;
    this.statusNote = "Dismissing prompt…";
    this.finalJob = {
      run: async () => {
        await this.drainPendingPromptsAndFinish(promptId, cx);
      },
    };
    this.runQueue(cx);
    cx.notify();
  }

  keepSelected(cx) {
    if (this.stateFailed) return this.loadState(cx);
    if (this.closingAction || !this.baselineLoaded || this.confirmPrompt) return;
    const items = this.filtered();
    const sel = items[this.at];
    if (!sel) return;
    const fontSt = this.fontStatuses[sel.slug];
    if (itemOs(sel) && this.windowsFont && !this.fontPromptDontAsk && fontSt?.status === "missing") {
      ++this.trySeq;
      this.pendingTryOn = null;
      this.confirmPrompt = {
        theme: sel,
        targetFont: fontSt.targetFont,
        targetFontId: fontSt.targetFontId,
        fallbackFont: fontSt.fallbackFont || "Consolas",
        choice: 0,
        busy: false,
        promptId: null,
      };
      this.handle.focus();
      cx.notify();
      return;
    }
    this.closingAction = true;
    this.trySeq++;
    this.pendingTryOn = null;
    this.finalCloseAfterDrain = true;
    this.statusNote = `Applying ${sel.label}…`;
    const useFont = this.windowsFont;
    this.finalJob = {
      run: async () => {
        await this.applyThemeAndNotify(sel.slug, useFont, sel.label);
      },
    };
    this.runQueue(cx);
    cx.notify();
  }

  cancelOrUndo(cx) {
    if (this.closed) return;
    if (!this.baselineLoaded && !this.running) {
      this.closeNow();
      return;
    }
    if (this.confirmPrompt) {
      this.cancelFontPrompt(cx);
      return;
    }
    if (this.query) {
      this.query = "";
      this.input.set_value("");
      this.at = 0;
      this.scroll = 0;
      this.scheduleTryOn(cx);
      cx.notify();
      return;
    }
    if (this.closingAction) return;
    this.closingAction = true;
    this.trySeq++;
    this.pendingTryOn = null;
    const fontChanged = this.windowsFont !== this.openedFont;
    if ((!this.dirtyTryOn && !fontChanged) || (!this.openedSlug && !fontChanged)) {
      if (!this.running && !this.pendingRender) {
        const openSettings = this.openSettingsAfterDrain;
        this.openSettingsAfterDrain = false;
        this.closeNow();
        if (openSettings) run("app.settings", { section: "look" });
      } else {
        this.finalCloseAfterDrain = true;
        this.statusNote = "Closing…";
        this.runQueue(cx);
        cx.notify();
      }
      return;
    }
    this.finalCloseAfterDrain = true;
    this.statusNote = this.openedSlug ? "Restoring previous theme…" : "Restoring font preference…";
    const opened = this.openedSlug;
    const fontArg = this.openedFont ? "--font" : "--no-font";
    this.finalJob = {
      run: async () => {
        if (!this.baselineLoaded || (!this.dirtyTryOn && !fontChanged)) return;
        if (!opened && !fontChanged) return;
        const restoreArgs = opened
          ? [CLI_PATH, "apply", opened, fontArg, "--restore", "--skip-font-prompt", "--picker-session", this.sessionId, "--json"]
          : [CLI_PATH, "apply", fontArg, "--restore", "--skip-font-prompt", "--picker-session", this.sessionId, "--json"];
        try {
          const res = await exec(
            "node",
            restoreArgs,
            { timeout: 10000 },
          );
          let out = null;
          if (res.stdout) {
            try { out = JSON.parse(res.stdout); } catch {}
          }
          if (res.code !== 0 || (out && out.ok === false)) {
            notify({
              title: `Could not restore ${opened}`,
              body: out?.error || res.stderr || "See CLI logs",
              level: "error",
            });
          }
        } catch (err) {
          notify({
            title: `Could not restore ${opened}`,
            body: String(err),
            level: "error",
          });
        }
      },
    };
    this.runQueue(cx);
    cx.notify();
  }

  fontForItem(item) {
    if (!item || !itemOs(item)) return "";
    const st = this.fontStatuses?.[item.slug];
    if (st) {
      return st.installedFace || (st.status === "missing" ? (st.fallbackFont || "") : (st.targetFont || "")) || item.font || "";
    }
    return item.font || "";
  }

  render() {
    const t = theme();
    const items = this.filtered();
    this.at = Math.min(this.at, Math.max(0, items.length - 1));
    const layout = this.buildDisplayRows(items);
    this.ensureSelectedVisible(layout);
    const sel = items[this.at] ?? CATALOG.find((c) => c.slug === this.currentSlug) ?? CATALOG[0];
    const c = sel.colors;
    const fontEnabled = this.baselineLoaded && this.windowsFont;
    const favSet = new Set(this.favorites);
    const selOs = itemOs(sel);
    const selFontStatus = selOs && this.windowsFont ? this.fontStatuses[sel.slug] : null;
    const missingFont = selFontStatus && selFontStatus.status === "missing" ? selFontStatus : null;
    const previewFont = selOs && this.windowsFont ? this.fontForItem(sel) : "";
    const promptPrefix = selOs === "windows"
      ? (sel.slug === "powershell" ? "PS C:\\WINDOWS> " : "C:\\WINDOWS> ")
      : selOs === "mac"
        ? "~ % "
        : "~/projects $ ";

    let startRow = layout.rows.findIndex((row) => row.y + row.height > this.scroll);
    if (startRow < 0) startRow = 0;
    let endRow = layout.rows.length;
    for (let r = startRow; r < layout.rows.length; r++) {
      if (layout.rows[r].y >= this.scroll + LIST_H) {
        endRow = r;
        break;
      }
    }
    const fixed = layout.totalHeight > LIST_H;

    const renderedRows = [];
    for (let r = startRow; r < endRow; r++) {
      const row = layout.rows[r];
      const top = row.y - this.scroll;
      const bottom = LIST_H - (row.y + row.height - this.scroll);

      if (row.kind === "header") {
        renderedRows.push(
          h_flex()
            .id(`thm-os-hdr-${row.os}`)
            .when(fixed, (el) => el.absolute().left(0).right(0).top(top).bottom(bottom))
            .when(!fixed, (el) => el.flex_none().h(row.height))
            .mx(2)
            .px(10)
            .items_center()
            .text_size(11)
            .font_semibold()
            .text_color(t.dim)
            .child(`── ${row.title} (${row.count})`),
        );
        continue;
      }

      const i = row.index;
      const item = row.item;
      const selected = i === this.at;
      const isCurrent = item.slug === this.currentSlug;
      const isFav = favSet.has(item.slug);
      const rowFont = this.windowsFont ? this.fontForItem(item) : "";
      const fontOnFarRight = this.section === "os" && Boolean(rowFont);
      const fontInlineBeforeChips = this.section !== "os" && Boolean(rowFont);

      const baseRow = h_flex()
        .id(`thm-row-${item.slug}`)
        .when(fixed, (el) => el.absolute().left(0).right(0).top(top).bottom(bottom))
        .when(!fixed, (el) => el.flex_none().h(row.height))
        .mx(2)
        .px(10)
        .gap(8)
        .items_center()
        .rounded(7)
        .cursor_pointer()
        .when(selected, (el) => el.bg(t.selected))
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => {
          this.at = i;
          if (!this.baselineLoaded) {
            this.trySeq++;
            cx.notify();
            return;
          }
          this.keepSelected(cx);
        })
        .child(div().text_size(11).text_color(item.colors.accent).child(item.dark ? "◆" : "◇"))
        .child(
          div()
            .flex_1()
            .min_w(0)
            .truncate()
            .text_size(12.8)
            .text_color(selected ? t.foreground : t.muted)
            .when(selected, (el) => el.font_semibold())
            .child(item.label),
        )
        .when(isFav, (el) => el.child(div().text_size(10).text_color(item.colors.red).child("FAV")))
        .when(isCurrent, (el) =>
          el.child(
            div()
              .px(5)
              .py(1)
              .rounded(4)
              .bg(t.raised)
              .text_size(10)
              .text_color(t.muted)
              .child("active"),
          ),
        )
        .when(fontInlineBeforeChips, (el) =>
          el.child(
            div()
              .max_w(134)
              .flex_none()
              .truncate()
              .text_size(10.5)
              .text_color(selected ? t.muted : t.dim)
              .child(rowFont),
          ),
        )
        .child(
          h_flex()
            .gap(2)
            .flex_none()
            .children(
              CHIPS.map((k) =>
                div().size(9).rounded(2).bg(item.colors[k]).border_1().border_color(t.border),
              ),
            ),
        )
        .when(fontOnFarRight, (el) =>
          el.child(
            h_flex()
              .w(134)
              .flex_none()
              .justify_end()
              .child(
                div()
                  .max_w_full()
                  .truncate()
                  .text_size(10.5)
                  .text_color(selected ? t.muted : t.dim)
                  .child(rowFont),
              ),
          ),
        );

      renderedRows.push(baseRow);
    }

    const tabLabels = {
      dark: `DARK ${this.tabItems("dark").length}`,
      light: `LIGHT ${this.tabItems("light").length}`,
      os: `OS ${this.tabItems("os").length}`,
      favorites: `FAV ${this.favorites.length}`,
    };

    return v_flex()
      .id("themmey-picker")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(16)
      .gap(10)
      .bg(t.popover)
      .on_key_down((e, cx) => {
        const k = e.key;
        if (this.confirmPrompt) {
          if (this.confirmPrompt.busy) {
            cx.stop_propagation();
            return;
          }
          if (k === "up") this.confirmPrompt.choice = (this.confirmPrompt.choice + 3) % 4;
          else if (k === "down") this.confirmPrompt.choice = (this.confirmPrompt.choice + 1) % 4;
          else if (k === "1" || k === "2" || k === "3" || k === "4") {
            this.commitFontChoice(Number(k) - 1, cx);
            cx.stop_propagation();
            return;
          } else if (k === "enter" || k === "return") {
            this.commitFontChoice(this.confirmPrompt.choice, cx);
            cx.stop_propagation();
            return;
          } else if (k === "escape") {
            this.cancelFontPrompt(cx);
            cx.stop_propagation();
            return;
          } else {
            cx.stop_propagation();
            return;
          }
          cx.notify();
          cx.stop_propagation();
          return;
        }
        if (k === "escape") return this.cancelOrUndo(cx);
        if (this.stateFailed && (k === "enter" || k === "return")) this.loadState(cx);
        else if (k === "down") this.move(1, cx);
        else if (k === "up") this.move(-1, cx);
        else if (k === "pagedown") this.move(SHOWN, cx);
        else if (k === "pageup") this.move(-SHOWN, cx);
        else if (k === "tab") {
          const curIdx = TABS.indexOf(this.section);
          const next = TABS[(curIdx + (e.modifiers.shift ? TABS.length - 1 : 1)) % TABS.length];
          this.switchSection(next, cx);
        } else if (e.modifiers.control && k === "r") this.pickRandom(cx);
        else if (e.modifiers.control && k === "f") this.toggleFav(cx);
        else if (e.modifiers.control && k === "t") this.toggleFont(cx);
        else if (e.modifiers.control && k === "g") this.cycleHerdrRender(cx);
        else return;
        cx.stop_propagation();
      })
      .child(
        h_flex()
          .gap(5)
          .items_center()
          .children(
            TABS.map((tab) => {
              const active = tab === this.section;
              return div()
                .id(`thm-tab-${tab}`)
                .px(8)
                .py(4)
                .rounded(6)
                .cursor_pointer()
                .text_size(11.5)
                .when(active, (el) => el.bg(t.selected).text_color(t.foreground).font_semibold())
                .when(!active, (el) => el.text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)))
                .on_click((_e, cx) => this.switchSection(tab, cx))
                .child(tabLabels[tab]);
            }),
          )
          .child(div().flex_1())
          .child(
            div()
              .id("thm-font-toggle")
              .px(7)
              .py(3)
              .rounded(6)
              .border_1()
              .border_color(fontEnabled ? t.accent : t.border)
              .bg(fontEnabled ? t.selected : t.raised)
              .text_size(11)
              .text_color(fontEnabled ? t.accent : t.muted)
              .when(this.baselineLoaded, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.toggleFont(cx)))
              .child(this.baselineLoaded ? `Font: ${this.windowsFont ? "ON" : "OFF"}` : "Font: —"),
          )
          .child(
            div()
              .id("thm-random")
              .px(7)
              .py(3)
              .rounded(6)
              .border_1()
              .border_color(t.border)
              .text_size(11)
              .text_color(t.muted)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click((_e, cx) => this.pickRandom(cx))
              .child("Random"),
          )
          .child(
            div()
              .id("thm-esc")
              .px(6)
              .py(3)
              .rounded(6)
              .text_size(11)
              .text_color(t.muted)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click((_e, cx) => this.cancelOrUndo(cx))
              .child("Esc"),
          ),
      )
      .child(
        v_flex()
          .id("thm-preview")
          .flex_none()
          .h(124)
          .p(12)
          .gap(7)
          .rounded(10)
          .border_1()
          .border_color(t.border)
          .bg(c.bg)
          .when(Boolean(previewFont), (el) => el.font_family(previewFont))
          .child(
            h_flex()
              .items_center()
              .gap(8)
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .truncate()
                  .text_size(12.5)
                  .font_semibold()
                  .text_color(c.accent)
                  .child(
                    `${sel.label} · ${selOs ? `${selOs} · ` : ""}${sel.dark ? "dark" : "light"}${previewFont ? ` · ${previewFont}` : ""}${sel.slug === this.currentSlug ? " · current" : ""}`,
                  ),
              )
              .child(
                h_flex()
                  .gap(3)
                  .flex_none()
                  .children(
                    PREVIEW_CHIPS.map((k) =>
                      div().size(12).rounded(3).bg(c[k]).border_1().border_color(t.border),
                    ),
                  ),
              ),
          )
          .child(
            v_flex()
              .gap(2)
              .text_size(11.8)
              .child(
                h_flex()
                  .child(div().text_color(c.fg).child(promptPrefix))
                  .child(div().text_color(c.accent).font_semibold().child("agy")),
              )
              .child(div().truncate().text_color(c.red).child(this.currentSlug ? `- const theme = "${this.currentSlug}"` : "// Theme preview"))
              .child(div().truncate().text_color(c.green).child(`+ const theme = "${sel.slug}"`))
              .child(
                div()
                  .truncate()
                  .text_color(c.fg)
                  .child("* Syncs Herdr, Windows Terminal, Orca, IDEs, Claude Code & agy"),
              )
              .when(Boolean(missingFont), (el) =>
                el.child(
                  div()
                    .truncate()
                    .text_size(10.8)
                    .text_color(c.yellow || t.accent)
                    .child(`Missing font: ${missingFont.targetFont}`),
                ),
              ),
          ),
      )
      .child(
        h_flex()
          .h(34)
          .flex_none()
          .px(10)
          .gap(8)
          .items_center()
          .rounded(8)
          .border_1()
          .border_color(t.accent)
          .bg(t.background)
          .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground))
          .when(Boolean(this.query), (el) =>
            el.child(
              div()
                .id("thm-clear")
                .px(5)
                .py(1)
                .rounded(4)
                .text_size(10.5)
                .text_color(t.dim)
                .cursor_pointer()
                .hover((s) => s.bg(t.hover))
                .on_click((_e, cx) => {
                  this.query = "";
                  this.input.set_value("");
                  this.at = 0;
                  this.scroll = 0;
                  this.scheduleTryOn(cx);
                  cx.notify();
                })
                .child("Clear"),
            ),
          ),
      )
      .child(
        h_flex()
          .id("thm-render-bar")
          .gap(4)
          .items_center()
          .child(
            div()
              .pr(3)
              .text_size(11)
              .text_color(t.dim)
              .tooltip("Text render for all themes (Ctrl+G): Auto, Modern, or Retro.")
              .child("Render"),
          )
          .children(
            RENDER_MODES.map((m) => {
              const active = this.baselineLoaded && m.key === this.herdrRender;
              return div()
                .id(`thm-render-${m.key}`)
                .px(7)
                .py(2)
                .rounded(5)
                .text_size(11)
                .when(active, (b) => b.bg(t.selected).text_color(t.foreground).font_semibold())
                .when(!active, (b) => b.text_color(t.muted))
                .when(this.baselineLoaded, (b) =>
                  b
                    .cursor_pointer()
                    .hover((s) => (active ? s : s.bg(t.hover).text_color(t.foreground)))
                    .on_click((_e, cx) => this.setHerdrRender(m.key, cx)),
                )
                .child(m.label);
            }),
          )
          .child(div().flex_1())
          .child(
            div()
              .id("thm-spacing-link")
              .px(7)
              .py(2)
              .rounded(5)
              .text_size(11)
              .text_color(t.muted)
              .cursor_pointer()
              .tooltip("Open Herdr Settings → Look for line height, cell width, font & weight")
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click((_e, cx) => this.openLookSettings(cx))
              .child("Spacing →"),
          ),
      )
      .when(this.section === "os", (el) =>
        el.child(
          h_flex()
            .id("thm-os-filters")
            .gap(4)
            .items_center()
            .children(
              OS_FILTERS.map((f) => {
                const active = f.key === this.osFilter;
                return div()
                  .id(`thm-os-filter-${f.key}`)
                  .px(7)
                  .py(2)
                  .rounded(5)
                  .cursor_pointer()
                  .text_size(11)
                  .when(active, (b) => b.bg(t.selected).text_color(t.foreground).font_semibold())
                  .when(!active, (b) => b.text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)))
                  .on_click((_e, cx) => this.setOsFilter(f.key, cx))
                  .child(f.label);
              }),
            ),
        ),
      )
      .child(
        this.confirmPrompt
          ? (() => {
              const cp = this.confirmPrompt;
              const options = [
                `Install ${cp.targetFont} for ${cp.theme.label}`,
                "Install all vintage OS fonts",
                "Skip this time (use fallback)",
                "Don't ask again",
              ];
              return v_flex()
                .id("thm-font-confirm")
                .h(LIST_H)
                .p(12)
                .gap(8)
                .rounded(8)
                .border_1()
                .border_color(t.accent)
                .bg(t.background)
                .child(
                  div()
                    .text_size(13)
                    .font_semibold()
                    .text_color(t.foreground)
                    .child(`Install retro font: ${cp.targetFont}?`),
                )
                .child(
                  div()
                    .text_size(11.2)
                    .text_color(t.muted)
                    .child(`Using fallback ${cp.fallbackFont} until installed (user-level, no UAC).`),
                )
                .child(
                  v_flex()
                    .gap(5)
                    .children(
                      options.map((optLabel, idx) => {
                        const active = cp.choice === idx;
                        return h_flex()
                          .id(`thm-font-choice-${idx}`)
                          .px(10)
                          .py(7)
                          .gap(8)
                          .items_center()
                          .rounded(6)
                          .border_1()
                          .border_color(active ? t.accent : t.border)
                          .bg(active ? t.selected : t.raised)
                          .cursor_pointer()
                          .hover((s) => s.bg(t.hover))
                          .on_click((_e, cx) => this.commitFontChoice(idx, cx))
                          .child(
                            div()
                              .text_size(11)
                              .font_semibold()
                              .text_color(active ? t.accent : t.dim)
                              .child(`${idx + 1}.`),
                          )
                          .child(
                            div()
                              .flex_1()
                              .text_size(12.2)
                              .text_color(active ? t.foreground : t.muted)
                              .when(active, (el) => el.font_semibold())
                              .child(optLabel),
                          );
                      }),
                    ),
                );
            })()
          : items.length
          ? div()
              .id("thm-list")
              .relative()
              .h(LIST_H)
              .overflow_hidden()
              .on_scroll_wheel((e, cx) => {
                if (!layout.itemLayouts.length) return;
                const prevAt = this.at;
                this.scroll = Math.max(0, Math.min(this.scroll - e.delta.y, this.maxScroll));
                while (this.at < items.length - 1 && layout.itemLayouts[this.at].y < this.scroll) this.at++;
                while (this.at > 0 && layout.itemLayouts[this.at].y + layout.itemLayouts[this.at].height > this.scroll + LIST_H) this.at--;
                if (this.at !== prevAt) this.scheduleTryOn(cx);
                cx.notify();
              })
              .children(renderedRows)
          : div()
              .h(LIST_H)
              .px(14)
              .py(16)
              .text_size(12.5)
              .text_color(t.dim)
              .child(
                this.section === "favorites" && !this.favorites.length
                  ? "No favorites yet — press Ctrl+F on any theme to pin it."
                  : `No themes match "${this.query}".`,
              ),
      )
      .child(
        h_flex()
          .id("thm-footer")
          .pt(2)
          .items_center()
          .justify_between()
          .text_size(11.5)
          .text_color(this.statusNote ? t.foreground : t.muted)
          .child(!this.baselineLoaded ? this.statusNote : this.confirmPrompt ? "↑↓ choose · 1-4 or Enter confirm · Esc back" : "↑↓ try on · Tab section · Enter keep · Esc undo")
          .child(this.stateFailed
            ? h_flex().items_center().gap(10)
              .child(div().id("thm-retry").px(7).py(3).rounded(6).bg(t.selected).cursor_pointer()
                .hover((s) => s.bg(t.hover))
                .on_click((_e, cx) => this.loadState(cx))
                .child("Enter to retry"))
              .child("Esc to close")
            : this.stateLoading ? "Esc to close" : this.statusNote || (this.confirmPrompt ? "User-level install" : "^R random · ^F fav · ^T font · ^G render")),
      );
  }
}
