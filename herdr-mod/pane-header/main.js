// Themmey's pane header for Herdr: Herdr's shipped `sheet-pane` header (0.1.21) with three modes (name and path,
// name only, colored name), a right-click on the name that copies the path, a hover highlight and a line below.
// agy-plugin/install.mjs installs it as `mods/themmey-pane`; HERDR_PANE_BASE there records the header it starts from.
import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme, home, layoutOptions } from "herdr";

const HEX = /^#[0-9a-f]{6}$/i;

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

function programInk(theme, background) {
  const rgb = [1, 3, 5].map(i => parseInt(background.slice(i, i + 2), 16));
  const linear = channel => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  const light = 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
  const black = (light + 0.05) / 0.05;
  const white = 1.05 / (light + 0.05);
  const ink = black >= white ? 0 : 255;
  const mix = weight => "#" + rgb.map(channel =>
    Math.round(channel + (ink - channel) * weight).toString(16).padStart(2, "0")
  ).join("");
  const foreground = mix(1);
  return {
    ...theme, foreground, muted: foreground, dim: mix(0.78), hover: mix(0.12),
    accent: foreground, working: foreground, blocked: foreground, done: foreground,
  };
}

export default class Pane extends View {
  init() { this.hovered = false; this.copied = false; this.copiedStamp = 0; }

  // Right-click on the name: the path goes to the clipboard, and the header says so for a moment.
  copyPath(cwd, cx) {
    cx.stop_propagation();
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

  button(t, id, icon, command, args) {
    return div()
      .id(id)
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(svg(`mods/pane/${icon}.svg`).size(14));
  }

  render() {
    const pane = props()?.pane;
    const all = panes();
    const p = all.find(p => p.pane === pane);
    if (!p) return div();
    const base = theme();
    // Settings > Look > Pane header: "path" (name and path), "name" (name only), "color" (name only, and the
    // focused pane's header takes the theme's accent, like an active title bar).
    const mode = layoutOptions().pane_header ?? "path";
    const filled = mode === "color" && p.focused && HEX.test(base.accent ?? "");
    const background = filled ? base.accent : p.program_background;
    const t = background ? programInk(base, background) : base;
    // A program that sets no title leaves the terminal's address ("t16"): that isn't a name.
    const title = p.title && p.title !== p.terminal && !/^t\d+$/.test(p.title) ? p.title : null;
    const name = p.name || ((p.program?.agent || p.program?.shell) && p.program.name) || title || p.program?.name || "terminal";
    const pic = icon(p.program, 14, p.focused ? t.foreground : t.dim);
    const st = p.status;
    const where = p.branch ? `${folder(p.cwd)} · ${p.branch}` : folder(p.cwd);
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .pl(8)
      .pr(14)
      .gap(8)
      .items_center()
      .when(filled, el => el.bg(base.accent))
      // A line under the header marks where the terminal starts; the filled header keeps the same box with no visible line.
      .border_b(1)
      .border_color(filled ? base.accent : background ? t.hover : t.border)
      .when(!background, el => el.bg(t.background))
      .text_size(12.5)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .child(h_flex().id(`ph-name-${pane}`).flex_none().h(22).px(6).gap(8).items_center().rounded(5)
        .when(Boolean(pic), (el) => el.child(div().flex_none().opacity(p.focused || background ? 1 : 0.6).child(pic)))
        .child(div().flex_none().truncate().max_w(260).font_medium().text_color(p.focused ? t.foreground : t.muted).child(name))
        .when(Boolean(p.cwd), el => el
          .cursor_pointer()
          .hover(s => s.bg(t.hover))
          .tooltip(mode === "path" ? "Right-click to copy the path" : `${where} — right-click to copy the path`)
          .on_mouse_down("right", (_e, cx) => this.copyPath(p.cwd, cx))))
      .when(p.zoomed, el => el.child(h_flex().id(`ph-zoomed-${pane}`).flex_none().h(20).px(7).gap(5).items_center().rounded(6)
        .bg(t.accent + "24").text_size(11).font_medium().text_color(t.accent).cursor_pointer()
        .hover(s => s.bg(t.accent + "38")).tooltip("Show all panes")
        .on_click((_e, cx) => { cx.stop_propagation(); run("pane.zoom", { pane }); })
        .child(svg("mods/pane/unzoom.svg").size(12))
        .child(`Zoomed · ${all.filter(o => o.tab === p.tab).length} panes`)))
      .child(div().flex_1().truncate().text_color(t.dim).child(this.copied ? "Path copied" : mode === "path" ? where : ""))
      .when(st === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(st === "blocked", el => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(st === "done", el => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(this.hovered, el => el
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane })));
  }
}
