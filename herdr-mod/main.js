// Themmey native GPUI overlay picker for Herdr.
// Instant local render from catalog.js; serializes live try-on, keep, and Esc undo via themmey-cli.mjs.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, theme, props, closeOverlay, checking, notify } from "herdr";
import { CATALOG } from "./catalog.js";
import { CLI_PATH } from "./cli-path.js";

const TABS = ["dark", "light", "windows", "favorites"];
const ROW_H = 32;
const SHOWN = 9;
const LIST_H = SHOWN * ROW_H;
const TRY_ON_DELAY_MS = 140;
const CHIPS = ["accent", "red", "green", "yellow", "blue", "magenta"];
const PREVIEW_CHIPS = ["bg", "fg", "accent", "red", "yellow", "green", "cyan", "magenta"];

export default class ThemmeyPicker extends View {
  init(_props, cx) {
    this.section = "dark";
    this.query = "";
    this.at = 0;
    this.scroll = 0;
    this.maxScroll = 0;
    this.favorites = [];
    this.windowsFont = false;
    this.currentSlug = "sakura-fog";
    this.baselineLoaded = false;
    this.openedSlug = "sakura-fog";
    this.openedFont = false;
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
    this.input = InputState.new({ placeholder: "Search 175 themes by name or slug…" });

    this.input.on("change", (_e, cx) => {
      this.query = this.input.value();
      this.at = 0;
      this.scroll = 0;
      this.scheduleTryOn(cx);
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.keepSelected(cx));

    if (checking()) return;

    this.input.focus();
    cx.timer.after(120, () => this.input.focus());

    cx.spawn(async (cx) => {
      try {
        const res = await exec("node", [CLI_PATH, "state", "--json"], { timeout: 5000 });
        if (res.code === 0 && res.stdout) {
          const st = JSON.parse(res.stdout);
          this.currentSlug = st.current || "sakura-fog";
          this.openedSlug = typeof st.active === "string" ? st.active : (st.current || "");
          this.windowsFont = Boolean(st.windowsFont);
          this.openedFont = this.windowsFont;
          this.baselineLoaded = true;
          this.favorites = Array.isArray(st.favorites) ? st.favorites : [];
          const cur = CATALOG.find((t) => t.slug === this.currentSlug);
          if (cur) {
            this.section = cur.windows ? "windows" : cur.dark ? "dark" : "light";
            const items = this.filtered();
            const idx = items.findIndex((t) => t.slug === cur.slug);
            this.at = idx >= 0 ? idx : 0;
            this.ensureSelectedVisible(items.length);
          }
          cx.notify();
        } else {
          this.statusNote = `Could not load state (exit ${res.code})`;
          cx.notify();
        }
      } catch (err) {
        this.statusNote = `Could not load state: ${String(err)}`;
        cx.notify();
      }
    });
  }

  tabItems(tab, query = "") {
    const favSet = new Set(this.favorites);
    const needle = query.trim().toLowerCase();
    return CATALOG.filter((item) => {
      const inTab =
        tab === "favorites"
          ? favSet.has(item.slug)
          : tab === "windows"
            ? Boolean(item.windows)
            : item.dark === (tab === "dark");
      if (!inTab) return false;
      if (!needle) return true;
      return item.label.toLowerCase().includes(needle) || item.slug.toLowerCase().includes(needle);
    });
  }

  filtered() {
    return this.tabItems(this.section, this.query);
  }

  ensureSelectedVisible(len) {
    const total = len * ROW_H;
    this.maxScroll = Math.max(0, total - LIST_H);
    const top = this.at * ROW_H;
    if (top < this.scroll) this.scroll = top;
    if (top + ROW_H > this.scroll + LIST_H) this.scroll = top + ROW_H - LIST_H;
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
      if (seq !== this.trySeq || this.closingAction) return;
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
            "--picker-session",
            this.sessionId,
            "--json",
          ];
          this.dirtyTryOn = true;
          const res = await exec("node", args, { timeout: 6000 });
          if (res.code === 0) {
            this.statusNote = "";
          }
        } catch {}
      }
      this.running = false;
      if (this.finalCloseAfterDrain) {
        this.finalCloseAfterDrain = false;
        closeOverlay(props().overlay);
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
    this.section = nextTab;
    this.at = 0;
    this.scroll = 0;
    const items = this.filtered();
    const activeIdx = items.findIndex((item) => item.slug === this.currentSlug);
    if (activeIdx >= 0) {
      this.at = activeIdx;
      this.ensureSelectedVisible(items.length);
    } else {
      this.maxScroll = Math.max(0, items.length * ROW_H - LIST_H);
    }
    this.scheduleTryOn(cx);
    cx.notify();
  }

  move(delta, cx) {
    const items = this.filtered();
    if (!items.length) return;
    this.at = Math.max(0, Math.min(items.length - 1, this.at + delta));
    this.ensureSelectedVisible(items.length);
    this.scheduleTryOn(cx);
    cx.notify();
  }

  pickRandom(cx) {
    const items = this.filtered();
    if (!items.length) return;
    const sel = items[this.at];
    const pool = items.length > 1 && sel ? items.filter((t) => t.slug !== sel.slug) : items;
    const picked = pool[Math.floor(Math.random() * pool.length)] ?? items[0];
    const nextIdx = items.findIndex((t) => t.slug === picked.slug);
    if (nextIdx >= 0) {
      this.at = nextIdx;
      this.ensureSelectedVisible(items.length);
      this.scheduleTryOn(cx);
      cx.notify();
    }
  }

  toggleFont(cx) {
    if (this.closingAction || !this.baselineLoaded) return;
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

  toggleFav(cx) {
    if (this.closingAction) return;
    const items = this.filtered();
    const sel = items[this.at];
    if (!sel) return;
    const exists = this.favorites.includes(sel.slug);
    this.favorites = exists
      ? this.favorites.filter((s) => s !== sel.slug)
      : [...this.favorites, sel.slug];
    if (this.section === "favorites" && this.at >= this.filtered().length) {
      this.at = Math.max(0, this.filtered().length - 1);
      this.ensureSelectedVisible(this.filtered().length);
    }
    cx.spawn(async (cx) => {
      try {
        const res = await exec("node", [CLI_PATH, "fav", sel.slug, "--json"], { timeout: 4000 });
        if (res.code === 0 && res.stdout) {
          const out = JSON.parse(res.stdout);
          if (out.ok && Array.isArray(out.favorites)) this.favorites = out.favorites;
          cx.notify();
        }
      } catch {}
    });
    cx.notify();
  }

  keepSelected(cx) {
    if (this.closingAction || !this.baselineLoaded) return;
    const items = this.filtered();
    const sel = items[this.at];
    if (!sel) return;
    this.closingAction = true;
    this.trySeq++;
    this.pendingTryOn = null;
    this.finalCloseAfterDrain = true;
    this.statusNote = `Applying ${sel.label}…`;
    const fontArg = this.windowsFont ? "--font" : "--no-font";
    this.finalJob = {
      run: async () => {
        try {
          const res = await exec(
            "node",
            [CLI_PATH, "apply", sel.slug, fontArg, "--picker-session", this.sessionId, "--json"],
            { timeout: 10000 },
          );
          let out = null;
          if (res.stdout) {
            try { out = JSON.parse(res.stdout); } catch {}
          }
          if (res.code === 0 && (!out || out.ok !== false)) {
            notify({
              title: `Theme: ${sel.label}`,
              body: sel.windows && this.windowsFont
                ? "Classic Windows colors, era font & cell spacing active"
                : sel.dark
                  ? "Applied dark palette across apps"
                  : "Applied light palette across apps",
              level: "success",
            });
          } else {
            notify({
              title: `Could not apply ${sel.label}`,
              body: out?.error || res.stderr || "See CLI logs",
              level: "error",
            });
          }
        } catch (err) {
          notify({ title: `Could not apply ${sel.label}`, body: String(err), level: "error" });
        }
      },
    };
    this.runQueue(cx);
    cx.notify();
  }

  cancelOrUndo(cx) {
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
    if (!this.baselineLoaded && !this.running) {
      closeOverlay(props().overlay);
      return;
    }
    this.closingAction = true;
    this.trySeq++;
    this.pendingTryOn = null;
    const fontChanged = this.windowsFont !== this.openedFont;
    if ((!this.dirtyTryOn && !fontChanged) || (!this.openedSlug && !fontChanged)) {
      if (!this.running) {
        closeOverlay(props().overlay);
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
          ? [CLI_PATH, "apply", opened, fontArg, "--picker-session", this.sessionId, "--json"]
          : [CLI_PATH, "apply", fontArg, "--picker-session", this.sessionId, "--json"];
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

  render() {
    const t = theme();
    const items = this.filtered();
    this.at = Math.min(this.at, Math.max(0, items.length - 1));
    this.ensureSelectedVisible(items.length);
    const sel = items[this.at] ?? CATALOG.find((c) => c.slug === this.currentSlug) ?? CATALOG[0];
    const c = sel.colors;
    const favSet = new Set(this.favorites);
    const promptPrefix = sel.windows
      ? (sel.slug === "powershell" ? "PS C:\\WINDOWS> " : "C:\\WINDOWS> ")
      : "~/projects $ ";

    const startRow = Math.max(0, Math.floor(this.scroll / ROW_H));
    const endRow = Math.min(items.length, Math.ceil((this.scroll + LIST_H) / ROW_H) + 1);
    const fixed = items.length * ROW_H > LIST_H;

    const renderedRows = [];
    for (let i = startRow; i < endRow; i++) {
      const item = items[i];
      const selected = i === this.at;
      const isCurrent = item.slug === this.currentSlug;
      const isFav = favSet.has(item.slug);
      const top = i * ROW_H - this.scroll;
      const bottom = LIST_H - ((i + 1) * ROW_H - this.scroll);

      const baseRow = h_flex()
        .id(`thm-row-${item.slug}`)
        .when(fixed, (el) => el.absolute().left(0).right(0).top(top).bottom(bottom))
        .when(!fixed, (el) => el.flex_none().h(ROW_H))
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
        .when(isFav, (el) => el.child(div().text_size(11).text_color(item.colors.red).child("♥")))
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
        .child(
          h_flex()
            .gap(2)
            .flex_none()
            .children(
              CHIPS.map((k) =>
                div().size(9).rounded(2).bg(item.colors[k]).border_1().border_color(t.border),
              ),
            ),
        );

      renderedRows.push(baseRow);
    }

    const tabLabels = {
      dark: `DARK ${this.tabItems("dark").length}`,
      light: `LIGHT ${this.tabItems("light").length}`,
      windows: `WIN ${this.tabItems("windows").length}`,
      favorites: `♥ ${this.favorites.length}`,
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
        if (k === "escape") return this.cancelOrUndo(cx);
        if (k === "down") this.move(1, cx);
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
              .border_color(this.windowsFont ? t.accent : t.border)
              .bg(this.windowsFont ? t.selected : t.raised)
              .text_size(11)
              .text_color(this.windowsFont ? t.accent : t.muted)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover))
              .on_click((_e, cx) => this.toggleFont(cx))
              .child(`Font: ${this.windowsFont ? "ON" : "OFF"}`),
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
              .text_color(t.dim)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click((_e, cx) => this.cancelOrUndo(cx))
              .child("Esc"),
          ),
      )
      .child(
        v_flex()
          .p(12)
          .gap(7)
          .rounded(10)
          .border_1()
          .border_color(t.border)
          .bg(c.bg)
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
                    `${sel.label} · ${sel.windows ? "windows · " : ""}${sel.dark ? "dark" : "light"}${sel.slug === this.currentSlug ? " · current" : ""}`,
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
              .child(div().truncate().text_color(c.red).child(`- const theme = "${this.currentSlug}"`))
              .child(div().truncate().text_color(c.green).child(`+ const theme = "${sel.slug}"`))
              .child(
                div()
                  .truncate()
                  .text_color(c.muted)
                  .child("* Syncs Herdr, Windows Terminal, Orca, IDEs, Claude Code & agy"),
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
        items.length
          ? div()
              .id("thm-list")
              .relative()
              .h(LIST_H)
              .overflow_hidden()
              .on_scroll_wheel((e, cx) => {
                const prevAt = this.at;
                this.scroll = Math.max(0, Math.min(this.scroll - e.delta.y, this.maxScroll));
                while (this.at < items.length - 1 && this.at * ROW_H < this.scroll) this.at++;
                while (this.at > 0 && (this.at + 1) * ROW_H > this.scroll + LIST_H) this.at--;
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
          .pt(2)
          .justify_between()
          .text_size(10.8)
          .text_color(t.dim)
          .child("↑↓ try on · Tab section · Enter keep · Esc undo")
          .child(this.statusNote || "^R random · ^F fav · ^T font"),
      );
  }
}
