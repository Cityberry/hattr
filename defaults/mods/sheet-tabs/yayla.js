// HATTR: yayla switcher in the tab row, right of Files/Changes. The shown
// yayla is a pill in its own color with its name; the others are small
// colored squares (dot: an agent there needs you or finished unseen).
// The window's right edge carries the shown yayla's color (mods/yayla).
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { keys, run, yaylas } from "herdr";

const luminance = hex => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ink = fill => /^#[0-9a-f]{6}$/i.test(fill) && luminance(fill) > 0.35 ? "#1b1b1b" : "#ffffff";
const stop = (_e, cx) => cx.stop_propagation();

const shortcut = index => {
  const bound = keys().find(k => k.action === `yayla.select:${index}`)?.keys;
  return bound ? `  ${String(bound).replace("cmd", "⌘").replace("ctrl", "⌃").replaceAll("-", "")}` : "";
};

export function yaylaStrip(t) {
  const list = yaylas();
  if (list.length === 0) return null;
  const item = y => {
    const fill = y.color ?? t.accent;
    const alert = y.current ? null : y.blocked > 0 ? t.blocked : y.done > 0 ? t.foreground : null;
    const tip = `${y.name} · ${y.spaces} space${y.spaces === 1 ? "" : "s"}` + (y.blocked ? ` · ${y.blocked} need you` : "") + shortcut(y.index);
    const body = y.current
      ? h_flex().h(22).px(9).gap(6).items_center().rounded(6).bg(fill).text_color(ink(fill))
        .text_size(12).font_medium().child(y.name)
      : h_flex().size(18).items_center().justify_center().rounded(5).bg(fill).opacity(0.55)
        .hover(s => s.opacity(1)).text_color(ink(fill)).text_size(8.5).font_bold().child(y.short);
    return h_flex().id(`yayla-${y.id}`).relative().h(28).px(2).flex_none().items_center()
      .cursor_pointer().tooltip(tip).on_mouse_down("left", stop)
      .when(!y.current, el => el.on_click(() => run("yayla.select", { id: y.id })))
      .child(body)
      .when(Boolean(alert), el => el.child(div().absolute().top(3).right(0).size(7).rounded_full()
        .border_1().border_color(t.chrome).bg(alert)));
  };
  return h_flex().id("yayla-strip").h(28).ml(10).pl(10).gap(2).flex_none().items_center()
    .border_l_1().border_color(t.border)
    .children(list.map(item))
    .child(h_flex().id("yayla-new").size(22).ml(2).items_center().justify_center().rounded(6)
      .cursor_pointer().tooltip("New yayla").text_size(15).text_color(t.dim)
      .hover(s => s.bg(t.hover).text_color(t.foreground)).on_mouse_down("left", stop)
      .on_click(() => run("yayla.new")).child("+"));
}
