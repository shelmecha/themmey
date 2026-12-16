// Themmey's pane header for Herdr: Herdr's shipped `sheet-pane` header (0.1.21) with three modes (name and path,
// name only, colored name), a click on the name that copies the path, a right-click that renames the pane, a color
// picker per pane (the palette button opens `themmey-pane-colors`), a hover highlight and a line below.
// agy-plugin/install.mjs installs it as `mods/themmey-pane`; HERDR_PANE_BASE there records the header it starts from.
import { View, div, svg, image, PathBuilder, Background } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme, home, layoutOptions, shared, setShared, openOverlay, exec, checking } from "herdr";
import { CLI_PATH } from "./cli-path.js";
import { HEADER_THEMES } from "./header-themes.js";
import { PANE_COLORS_KEY, PANE_OUTLINE_KEY, readOutline, readPicks, resolveSlot, paneLook, setFor, popupSize, mixHex, contrast } from "./header-colors.js";

const HEX = /^#[0-9a-f]{6}$/i;
const RENDER_OPT_KEY = "themmey.render-opt";
const RENDER_APPLIED_KEY = "themmey.render-applied";
const VALID_RENDERS = new Set(["auto", "grayscale", "crisp", "cleartype", "aliased"]);
let renderSyncing = false;
let pendingLayoutRender = null;

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

// The ink for a header: black or white, whichever reads better on the fill. `background` is one color, or the stops
// of a gradient, then the ink must read on all of them and the shades of it start from the stop it reads worst on.
function programInk(theme, background) {
  const stops = [].concat(background).map(color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16)));
  const linear = channel => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  const light = stops.map(rgb => 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]));
  const blacks = light.map(value => (value + 0.05) / 0.05);
  const whites = light.map(value => 1.05 / (value + 0.05));
  const ink = Math.min(...blacks) >= Math.min(...whites) ? 0 : 255;
  const reads = ink === 0 ? blacks : whites;
  const rgb = stops[reads.indexOf(Math.min(...reads))];
  const mix = weight => "#" + rgb.map(channel =>
    Math.round(channel + (ink - channel) * weight).toString(16).padStart(2, "0")
  ).join("");
  const foreground = mix(1);
  return {
    ...theme, foreground, muted: foreground, dim: mix(0.78), hover: mix(0.12),
    accent: foreground, working: foreground, blocked: foreground, done: foreground,
  };
}

// A left-to-right gradient behind the header's content (a flat fill is set on the header itself).
function gradient(from, to) {
  const paint = globalThis.window?.paint_path;
  if (from === to || typeof paint !== "function") return null;
  const rect = PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build();
  return div().absolute().top(0).left(0).size_full()
    .child(paint(rect, Background.linear_gradient(90, from, to)).absolute().top(0).left(0).size_full());
}

export default class Pane extends View {
  init() { this.hovered = false; this.copied = false; this.copiedStamp = 0; }

  // Click on the name: the path goes to the clipboard, and the header says so for a moment. The click still reaches
  // the header, which focuses the pane.
  copyPath(cwd, cx) {
    cx.write_to_clipboard(cwd);
    this.copied = true;
    const stamp = ++this.copiedStamp;
    cx.notify();
    cx.spawn(async (cx) => {
      await cx.sleep(1400);
      if (this.copiedStamp !== stamp) return;
      this.copied = false;
      cx.notify();
    });
  }

  button(t, id, src, action, tip) {
    return div()
      .id(id)
      .flex_none()
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .when(Boolean(tip), el => el.tooltip(tip))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        action();
      })
      .child(svg(src).size(14));
  }

  syncTextRenderOption(cx) {
    if (checking()) return;
    const opt = layoutOptions()?.text_render;
    if (typeof opt !== "string" || !VALID_RENDERS.has(opt)) return;
    const seen = shared(RENDER_OPT_KEY);
    if (seen === undefined) {
      setShared(RENDER_OPT_KEY, opt);
      return;
    }
    if (seen === opt) return;
    setShared(RENDER_OPT_KEY, opt);
    if (shared(RENDER_APPLIED_KEY) === opt) return;
    setShared(RENDER_APPLIED_KEY, opt);
    if (!cx || typeof cx.spawn !== "function") return;
    pendingLayoutRender = opt;
    if (renderSyncing) return;
    renderSyncing = true;
    cx.spawn(async () => {
      try {
        while (pendingLayoutRender) {
          const next = pendingLayoutRender;
          pendingLayoutRender = null;
          let ok = false;
          try {
            const res = await exec("node", [CLI_PATH, "render", next, "--json"], { timeout: 6000 });
            ok = res?.code === 0;
          } catch {}
          if (!ok && !pendingLayoutRender) setShared(RENDER_APPLIED_KEY, "");
        }
      } finally {
        renderSyncing = false;
      }
    });
  }

  render(cx) {
    this.syncTextRenderOption(cx);
    const pane = props()?.pane;
    const all = panes();
    const p = all.find(p => p.pane === pane);
    if (!p) return div();
    const base = theme();
    // The pane's own color, when it has one: the slot it stored, looked up in this theme's chips. Full strength
    // while focused, the same hue muted otherwise.
    const set = setFor(HEADER_THEMES, base);
    const chosen = resolveSlot(set, readPicks(shared(PANE_COLORS_KEY))[pane]);
    const look = chosen ? paneLook(chosen, p.focused) : null;
    // Settings > Look > Pane header: "path" (name and path), "name" (name only), "color" (name only, and the
    // focused pane's header takes the theme's accent, like an active title bar). A color picked for the pane wins.
    const mode = layoutOptions().pane_header ?? "path";
    const filled = !look && mode === "color" && p.focused && HEX.test(base.accent ?? "");
    const background = look ? look.from : filled ? base.accent : p.program_background;
    // On a gradient the name keeps the scheme's own text. What sits to the right (buttons, badge, spinner) is drawn in an
    // ink that reads on the middle and the far end of the bar, the path after the name in one that reads on its start.
    const sweep = Boolean(look) && look.from !== look.to;
    const t = look ? programInk(base, sweep ? [mixHex(look.from, look.to, 0.5), look.to] : look.from) : background ? programInk(base, background) : base;
    const lead = sweep ? programInk(base, [look.from, mixHex(look.from, look.to, 0.3)]) : t;
    // A program that sets no title leaves the terminal's address ("t16"): that isn't a name.
    const title = p.title && p.title !== p.terminal && !/^t\d+$/.test(p.title) ? p.title : null;
    const name = p.name || ((p.program?.agent || p.program?.shell) && p.program.name) || title || p.program?.name || "terminal";
    const pic = icon(p.program, 14, p.focused ? lead.foreground : lead.dim);
    const st = p.status;
    const where = p.branch ? `${folder(p.cwd)} · ${p.branch}` : folder(p.cwd);
    const showPath = mode === "path" && Boolean(where);
    const nameTip = p.cwd
      ? (mode === "path" ? `${name}\nClick to copy the path · right-click to rename` : `${name}\n${where} — click to copy the path · right-click to rename`)
      : `${name}\nRight-click to rename`;
    const layer = look ? gradient(look.from, look.to) : null;
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .min_w(0)
      .pl(8)
      .pr(14)
      .gap(8)
      .items_center()
      .relative()
      .when(filled, el => el.bg(base.accent))
      .when(Boolean(look), el => el.bg(look.from))
      // A line under the header marks where the terminal starts. A header with its own color keeps the theme's border
      // line unless the popup turned it off; the Settings "Colored name" fill keeps the same box with no visible line.
      // With the line turned off, a colored header has no bottom border at all, so a gradient isn't cut by a flat strip.
      .when(!look || readOutline(shared(PANE_OUTLINE_KEY)), el => el.border_b(1))
      .border_color(look ? base.border : filled ? base.accent : background ? t.hover : t.border)
      .when(!background, el => el.bg(t.background))
      .text_size(12.5)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(layer), el => el.child(layer))
      .child(h_flex().id(`ph-name-${pane}`).flex_initial().min_w(0).when(showPath, el => el.max_w("65%")).h(22).px(6).gap(8).items_center().rounded(5)
        .tooltip(nameTip)
        .when(Boolean(pic), (el) => el.child(div().flex_none().opacity(p.focused || background ? 1 : 0.6).child(pic)))
        .child(div().flex_initial().min_w(0).truncate().font_medium().when(look && set.os, el => el.font_bold())
          .text_color(look ? look.text : p.focused ? t.foreground : t.muted).child(name))
        .when(Boolean(p.cwd), el => el
          .cursor_pointer()
          // On a colored header the hover shades away from the caption (darker under light text, lighter under dark
          // text), so the name never loses contrast while the pointer is on it.
          .hover(s => s.bg(look ? (contrast(look.text, "#000000") > contrast(look.text, "#FFFFFF") ? "#0000002E" : "#FFFFFF38") : t.hover))
          .on_click((_e, cx) => this.copyPath(p.cwd, cx)))
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); run("pane.rename", { pane }); }))
      // On a gradient the flash can land anywhere along the bar, so it carries a patch of the bar's start, where its ink reads.
      .when(this.copied, el => el.child(div().id(`ph-copied-${pane}`).flex_none()
        .text_color(look && contrast(lead.dim, look.from) < 4.5 ? lead.foreground : lead.dim)
        .when(sweep, f => f.px(6).rounded(4).bg(look.from)).child("Path copied")))
      .when(p.zoomed, el => el.child(h_flex().id(`ph-zoomed-${pane}`).flex_none().h(20).px(7).gap(5).items_center().rounded(6)
        .bg(t.accent + "24").text_size(11).font_medium().text_color(t.accent).cursor_pointer()
        .hover(s => s.bg(t.accent + "38")).tooltip("Show all panes")
        .on_click((_e, cx) => { cx.stop_propagation(); run("pane.zoom", { pane }); })
        .child(svg("mods/pane/unzoom.svg").size(12))
        .child(`Zoomed · ${all.filter(o => o.tab === p.tab).length} panes`)))
      .child(div().flex_1().min_w(0).truncate().text_color(lead.dim).child(showPath && !this.copied ? where : ""))
      .when(st === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(st === "blocked", el => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(st === "done", el => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(this.hovered, el => el
        .child(this.button(t, `ph-c-${pane}`, "mods/themmey-pane/palette.svg", () => {
          const size = popupSize(set);
          openOverlay({ mod: "themmey-pane-colors", kind: "popup", width: size.width, height: size.height, props: { pane } });
        }, "Pane color"))
        .child(this.button(t, `ph-r-${pane}`, "mods/pane/split-right.svg", () => run("pane.split", { direction: "right", pane })))
        .child(this.button(t, `ph-d-${pane}`, "mods/pane/split-down.svg", () => run("pane.split", { direction: "down", pane })))
        .child(this.button(t, `ph-z-${pane}`, `mods/pane/${p.zoomed ? "unzoom" : "zoom"}.svg`, () => run("pane.zoom", { pane })))
        .child(this.button(t, `ph-x-${pane}`, "mods/pane/close.svg", () => run("pane.close", { pane }))));
  }
}
