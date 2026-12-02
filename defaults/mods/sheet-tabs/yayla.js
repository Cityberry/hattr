// HATTR: yayla switcher in the tab row, right of Files/Changes.
// The shown yayla: its icon (or a dot) in its color and its name, on a tint
// of that color; click it to edit. The others: icon + name, or only the icon
// once there are 4 or more. A red count: agents there need you; a dot: an
// agent there finished unseen. The window's right edge carries the shown
// yayla's color (mods/yayla).
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { keys, openOverlay, run, yaylas } from "herdr";

const COMPACT_FROM = 4;
const MAX = 10;
const stop = (_e, cx) => cx.stop_propagation();

const shortcut = index => {
  const bound = keys().find(k => k.action === `yayla.select:${index}`)?.keys;
  return bound ? `  ${String(bound).replace("cmd", "⌘").replace("ctrl", "⌃").replaceAll("-", "")}` : "";
};

export const yaylaDialog = id => openOverlay({ mod: "yayla", kind: "dialog", width: 440, props: { part: "dialog", id } });

// The yayla's icon in its color: a Lucide icon, an emoji, or a dot.
export function yaylaIcon(y, size, fill) {
  const icon = y.icon ?? "";
  if (icon.startsWith("lucide:")) return svg(`mods/yayla/icons/${icon.slice(7)}.svg`).size(size).flex_none().text_color(fill);
  if (icon) return h_flex().size(size + 2).flex_none().items_center().justify_center().text_size(size - 1).child(icon);
  return div().size(Math.round(size * 0.55)).flex_none().rounded_full().bg(fill);
}

export function yaylaStrip(t) {
  const list = yaylas();
  if (list.length === 0) return null;
  const compact = list.length >= COMPACT_FROM;
  const item = y => {
    const fill = y.color ?? t.accent;
    const tip = `${y.name} · ${y.spaces} space${y.spaces === 1 ? "" : "s"}`
      + (y.blocked ? ` · ${y.blocked} need${y.blocked === 1 ? "s" : ""} you` : "")
      + (y.done ? ` · ${y.done} finished` : "") + (y.current ? " · click to edit" : shortcut(y.index));
    const iconOnly = compact && !y.current;
    const body = h_flex().h(22).gap(5).items_center().rounded(6)
      .when(iconOnly, el => el.w(22).justify_center())
      .when(!iconOnly, el => el.px(7))
      .when(y.current, el => el.bg(`${fill}2e`).border_1().border_color(`${fill}99`))
      .when(!y.current, el => el.hover(s => s.bg(t.hover)))
      .child(yaylaIcon(y, 14, fill))
      .when(!iconOnly, el => el.child(div().text_size(12).font_medium()
        .text_color(y.current ? t.foreground : t.dim).child(y.name)));
    const badge = y.current ? null
      : y.blocked > 0 ? h_flex().absolute().top(0).right(-2).min_w(14).h(14).px(3).rounded_full()
        .items_center().justify_center().bg(t.blocked).text_color("#ffffff").text_size(9).font_bold()
        .border_1().border_color(t.chrome).child(String(Math.min(y.blocked, 9)) + (y.blocked > 9 ? "+" : ""))
      : y.done > 0 ? div().absolute().top(2).right(0).size(7).rounded_full().bg(t.foreground).border_1().border_color(t.chrome)
      : null;
    return h_flex().id(`yayla-${y.id}`).relative().h(28).px(1).flex_none().items_center()
      .cursor_pointer().tooltip(tip).on_mouse_down("left", stop)
      .on_click(() => y.current ? yaylaDialog(y.id) : run("yayla.select", { id: y.id }))
      .child(body)
      .when(Boolean(badge), el => el.child(badge));
  };
  return h_flex().id("yayla-strip").h(28).ml(8).pl(8).gap(1).flex_none().items_center()
    .border_l_1().border_color(t.border)
    .children(list.map(item))
    .when(list.length < MAX, el => el.child(h_flex().id("yayla-new").size(22).ml(2).items_center().justify_center()
      .rounded(6).cursor_pointer().tooltip("New yayla").text_size(15).text_color(t.dim)
      .hover(s => s.bg(t.hover).text_color(t.foreground)).on_mouse_down("left", stop)
      .on_click(() => yaylaDialog(null)).child("+")));
}
