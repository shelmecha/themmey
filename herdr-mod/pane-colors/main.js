// Themmey's pane color picker for Herdr: a popup of color chips for one pane, opened from the palette button of the
// pane header (`mods/themmey-pane`) or by the command "Themmey: Pane color…" for the focused pane. The chips are the ones
// of the theme on screen (header-colors.js); a pick is stored for that pane only, as a slot key in the shared
// value `themmey.pane-colors`, so it survives a restart, a theme switch and a Themmey reinstall. agy-plugin/install.mjs
// installs it as `mods/themmey-pane-colors`.
import { View, div, PathBuilder, Background } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { panes, props, closeOverlay, theme, shared, setShared } from "herdr";
import { HEADER_THEMES } from "./header-themes.js";
import { PANE_COLORS_KEY, PANE_OUTLINE_KEY, OUTLINE_ROW_H, SLOT_ACTIVE, SLOT_NONE, readOutline, readPicks, resolveSlot, updatePicks, setFor } from "./header-colors.js";

// A left-to-right gradient fill for a chip (a flat chip takes its color from the element itself).
function gradient(from, to) {
  const paint = globalThis.window?.paint_path;
  if (from === to || typeof paint !== "function") return null;
  const rect = PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build();
  return div().absolute().top(0).left(0).size_full()
    .child(paint(rect, Background.linear_gradient(90, from, to)).absolute().top(0).left(0).size_full());
}

export default class PaneColors extends View {
  // The pane this picker colors: the one that opened it, else the focused pane (opened from the command palette).
  target() {
    return props()?.pane ?? panes().find((p) => p.focused)?.pane ?? null;
  }

  // Stores the pick for this pane, forgets every pane that is gone, and closes.
  pick(slot) {
    const pane = this.target();
    if (pane) setShared(PANE_COLORS_KEY, updatePicks(shared(PANE_COLORS_KEY), pane, slot, panes().map((p) => p.pane)));
    closeOverlay(props()?.overlay);
  }

  // A color box: its fill (flat or left to right), and "Aa" in the text color the header would use on it.
  swatch(id, c, selected, t, w, tip, text = "Aa", h = 34) {
    const layer = gradient(c.look.from, c.look.to);
    return div().id(id).w(w).h(h).flex_none().rounded(7).relative().overflow_hidden()
      .bg(c.look.from).border_1().border_color(t.border)
      .when(!selected, (el) => el.hover((s) => s.border_color(t.input)))
      .when(selected, (el) => el.border_2().border_color(t.foreground))
      .tooltip(tip ?? c.label).cursor_pointer()
      .on_click(() => this.pick(c.slot))
      .when(Boolean(layer), (el) => el.child(layer))
      .child(h_flex().size_full().items_center().justify_center().text_size(12).font_semibold().text_color(c.look.text).child(text));
  }

  render() {
    const t = theme();
    const set = setFor(HEADER_THEMES, t);
    const pane = this.target();
    const stored = pane ? readPicks(shared(PANE_COLORS_KEY))[pane] : null;
    const current = resolveSlot(set, stored)?.slot ?? SLOT_NONE;
    const activeTip = set.os ? "Active\nThe theme's active title bar; other panes show its inactive one" : "Active\nThe theme's accent while focused, muted otherwise";
    return v_flex().id("pane-colors").w_full().min_h(0).p(12).pb(0).bg(t.popover).text_color(t.foreground)
      .child(h_flex().h(30).items_center().gap(8)
        .child(div().flex_1().text_size(13).font_semibold().child("Pane color"))
        .child(h_flex().id("pc-none").h(28).px(10).items_center().rounded(7).text_size(12).font_medium().cursor_pointer()
          .bg(current === SLOT_NONE ? t.selected : t.raised).border_1().border_color(current === SLOT_NONE ? t.foreground : t.border)
          .text_color(t.foreground).hover((s) => s.bg(t.hover)).tooltip("None\nUse Settings > Look > Pane header")
          .on_click(() => this.pick(SLOT_NONE)).child("None"))
        .child(this.swatch("pc-active", set.active, current === SLOT_ACTIVE, t, 62, activeTip, "Active", 28)))
      .child(div().h(14))
      .children(set.rows.map((row) => v_flex().id(`pc-row-${row.id}`).mb(10)
        .child(div().h(16).mb(4).text_size(11).text_color(t.dim).child(row.label))
        .child(h_flex().h(34).gap(8)
          .children(row.chips.map((c) => this.swatch(`pc-${c.slot}`, c, current === c.slot, t, 38))))))
      .child(this.outlineRow(t));
  }

  // "Outline": the theme's border line below every colored header, on by default; stays open on toggle.
  outlineRow(t) {
    const on = readOutline(shared(PANE_OUTLINE_KEY));
    return h_flex().id("pc-outline").h(OUTLINE_ROW_H).items_center().gap(8).border_t(1).border_color(t.border).text_color(t.muted).cursor_pointer()
      .hover((s) => s.text_color(t.foreground))
      .tooltip("Outline\nThe theme's border line below colored headers, for every pane")
      .on_click(() => setShared(PANE_OUTLINE_KEY, !on))
      .child(div().flex_1().text_size(12).child("Outline"))
      .child(h_flex().w(30).h(16).p(2).rounded(8).flex_none().items_center().bg(on ? t.accent : t.raised).border_1().border_color(on ? t.accent : t.border)
        .when(on, (el) => el.justify_end())
        .child(div().size(10).rounded(5).bg(on ? t.accent_foreground : t.dim)));
  }
}
