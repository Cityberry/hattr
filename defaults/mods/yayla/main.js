// HATTR: the yayla rail. One colored tile per yayla on the right edge; the
// shown one is full color, the others dim. A dot says an agent elsewhere
// needs you (blocked) or finished while you weren't looking (done).
// Click: show it. +: a new yayla. cmd-ctrl-1..9 / cmd-ctrl-[ ] from keys.json.
import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { keys, run, theme, yaylas } from "herdr";

const WIDTH = 44;
const TILE = 30;

const luminance = hex => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ink = fill => /^#[0-9a-f]{6}$/i.test(fill) && luminance(fill) > 0.35 ? "#1b1b1b" : "#ffffff";

const shortcut = index => {
  const bound = keys().find(k => k.action === `yayla.select:${index}`)?.keys;
  return bound ? ` (${String(bound).replace("cmd", "⌘").replace("ctrl", "⌃").replaceAll("-", "")})` : "";
};

export default class YaylaRail extends View {
  tile(t, y) {
    const fill = y.color ?? t.accent;
    const alert = y.current ? null : y.blocked > 0 ? t.blocked : y.done > 0 ? fill : null;
    const label = `${y.name} · ${y.spaces} space${y.spaces === 1 ? "" : "s"}`
      + (y.blocked ? ` · ${y.blocked} need you` : "") + shortcut(y.index);
    const square = h_flex().size(TILE).flex_none().items_center().justify_center().rounded(8)
      .bg(fill).text_color(ink(fill)).text_size(11).font_bold().child(y.short)
      .when(!y.current, el => el.opacity(0.45))
      .when(y.current, el => el.border_2().border_color(t.foreground));
    return h_flex().id(`yayla-${y.id}`).relative().w(WIDTH).h(TILE + 8).flex_none().items_center().justify_center()
      .cursor_pointer().tooltip(label)
      .hover(s => s.opacity(1))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => run("yayla.select", { id: y.id }))
      .child(square)
      .when(Boolean(alert), el => el.child(div().absolute().top(3).right(5).size(9).rounded_full()
        .border_2().border_color(t.chrome).bg(alert)));
  }

  add(t) {
    return h_flex().id("yayla-new").w(WIDTH).h(TILE + 8).flex_none().items_center().justify_center()
      .cursor_pointer().tooltip("New yayla")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => run("yayla.new"))
      .child(h_flex().size(TILE).items_center().justify_center().rounded(8).text_size(17)
        .text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground)).child("+"));
  }

  render() {
    const t = theme();
    const list = yaylas();
    const current = list.find(y => y.current);
    // The shown yayla's color runs down the rail's inner edge: which yayla
    // you're in reads at a glance, and changes color when you switch.
    const edge = div().absolute().top(0).left(0).w(3).h_full().bg(current?.color ?? t.accent);
    return v_flex().id("yayla-rail").relative().size_full().pt(46).items_center().bg(t.chrome)
      .child(edge)
      .children(list.map(y => this.tile(t, y)))
      .child(this.add(t));
  }
}
