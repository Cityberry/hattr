// HATTR: the yayla mod.
// - part "edge" (layout block `yayla-edge`): the window's right edge in the
//   shown yayla's color, so a switch reads at a glance.
// - part "dialog" (overlay): make or edit a yayla — name (up to 10
//   characters), color, and a Lucide icon or an emoji.
// - part "import" (overlay): import machines and spaces from Herdr (import.js).
// The switcher itself is in the tab row (mods/sheet-tabs/yayla.js).
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { closeOverlay, props, run, theme, yaylas } from "herdr";
import { Importer } from "./import.js";

const MAX_NAME = 10;
// Same order as `yayla::PALETTE` in the app.
const PALETTE = ["#3f74d9", "#c8653a", "#2f8f55", "#7461e0", "#c24f84", "#1b8a7e", "#b8902a", "#d9493f", "#4f8fa8", "#8a6d5a"];
const ICONS = ["briefcase", "house", "building-2", "rocket", "flask-conical", "code", "server", "user",
  "heart", "star", "globe", "book-open", "coffee", "gamepad-2", "shield", "cloud",
  "music", "camera", "wrench", "zap", "leaf", "flag", "graduation-cap", "landmark"];
const chars = s => [...(s ?? "")];

export default class Yayla extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.part = p.part ?? "edge";
    if (this.part === "import") {
      this.importer = new Importer(() => cx.notify(), cx);
      this.handle = cx.focus_handle();
      this.handle.focus();
      return;
    }
    if (this.part !== "dialog") return;
    const list = yaylas();
    const editing = p.id ? list.find(y => y.id === p.id) : null;
    this.id = editing?.id ?? null;
    this.name = editing?.name ?? "";
    const used = new Set(list.map(y => y.color));
    this.color = editing?.color ?? PALETTE.find(c => !used.has(c)) ?? PALETTE[0];
    this.icon = editing?.icon ?? null;
    this.error = null;
    this.input = InputState.new({ value: this.name });
    if (this.name) this.input.set_selected_range({ start: 0, end: this.name.length });
    this.input.on("change", (_e, cx) => {
      const v = this.input.value();
      if (chars(v).length > MAX_NAME) {
        this.input.set_value(chars(v).slice(0, MAX_NAME).join(""));
      }
      this.name = this.input.value();
      this.error = null;
      cx.notify();
    });
    this.input.on("submit", () => this.save());
    const emoji = this.icon && !this.icon.startsWith("lucide:") ? this.icon : "";
    this.emoji = InputState.new({ value: emoji });
    this.emoji.on("change", (_e, cx) => {
      const v = chars(this.emoji.value().trim()).slice(0, 2).join("");
      this.icon = v || (this.icon?.startsWith("lucide:") ? this.icon : null);
      cx.notify();
    });
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    this.handle = cx.focus_handle();
    this.list = list;
  }

  save() {
    const name = this.name.trim();
    if (!name) { this.error = "Give it a name"; return; }
    if (!this.id && yaylas().length >= 10) { this.error = "At most 10 yaylas: remove one first"; return; }
    const p = props();
    closeOverlay(p.overlay);
    if (this.id) run("yayla.edit", { id: this.id, name, color: this.color, icon: this.icon ?? null });
    else run("yayla.new", { name, color: this.color, icon: this.icon });
  }

  remove() {
    const p = props();
    closeOverlay(p.overlay);
    run("yayla.remove", { id: this.id });
  }

  key(e, cx) {
    if (e.key === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); }
  }

  dialog(t) {
    const p = props() ?? {};
    const label = text => div().pt(16).pb(7).text_size(11.5).text_color(t.dim).child(text);
    const button = (id, text, kind, action) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(kind === "primary" ? t.solid : t.input)
      .bg(kind === "primary" ? t.solid : t.raised)
      .text_color(kind === "primary" ? t.solid_foreground : kind === "danger" ? t.blocked : t.foreground)
      .text_size(12.5).font_medium().cursor_pointer().hover(s => s.opacity(0.88)).on_click(action).child(text);
    const swatch = c => h_flex().id(`yc-${c}`).size(24).items_center().justify_center().rounded_full()
      .cursor_pointer().border_2().border_color(c === this.color ? t.foreground : "#00000000")
      .on_click((_e, cx) => { this.color = c; cx.notify(); })
      .child(div().size(18).rounded_full().bg(c));
    const iconCell = name => {
      const on = this.icon === `lucide:${name}`;
      return h_flex().id(`yi-${name}`).size(30).items_center().justify_center().rounded(7).cursor_pointer()
        .when(on, el => el.bg(`${this.color}33`).border_1().border_color(this.color))
        .when(!on, el => el.hover(s => s.bg(t.hover)))
        .tooltip(name)
        .on_click((_e, cx) => { this.icon = on ? null : `lucide:${name}`; this.emoji.set_value(""); cx.notify(); })
        .child(svg(`mods/yayla/icons/${name}.svg`).size(16).text_color(on ? this.color : t.muted));
    };
    const preview = h_flex().h(24).px(8).gap(6).items_center().rounded(6)
      .bg(`${this.color}2e`).border_1().border_color(`${this.color}99`)
      .child(this.icon?.startsWith("lucide:")
        ? svg(`mods/yayla/icons/${this.icon.slice(7)}.svg`).size(14).text_color(this.color)
        : this.icon ? div().text_size(13).child(this.icon) : div().size(8).rounded_full().bg(this.color))
      .child(div().text_size(12).font_medium().child(this.name.trim() || "Name"));
    const count = chars(this.name).length;
    return v_flex().id("yayla-dialog").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .w_full().min_h(0).p(18).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center().gap(10)
        .child(div().text_size(15).font_semibold().child(this.id ? "Edit yayla" : "New yayla"))
        .child(preview).child(div().flex_1()).child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(h_flex().justify_between().child(label("Name")).child(div().pt(16).pb(7).text_size(11)
        .text_color(count >= MAX_NAME ? t.blocked : t.dim).child(`${count}/${MAX_NAME}`)))
      .child(Input.new(this.input).h(36).px(10).rounded(9).border_1().border_color(this.error ? t.blocked : t.input)
        .bg(t.background).text_size(12.8).text_color(t.foreground))
      .when(Boolean(this.error), el => el.child(div().pt(6).text_size(11.5).text_color(t.blocked).child(this.error)))
      .child(label("Color"))
      .child(h_flex().gap(4).flex_wrap().children(PALETTE.map(swatch)))
      .child(label("Icon"))
      .child(h_flex().gap(2).flex_wrap().children(ICONS.map(iconCell)))
      .child(h_flex().pt(10).gap(8).items_center()
        .child(div().text_size(11.5).text_color(t.dim).child("or an emoji"))
        .child(Input.new(this.emoji).w(56).h(30).px(8).rounded(7).border_1().border_color(t.input)
          .bg(t.background).text_size(14)))
      .child(h_flex().pt(20).gap(8).items_center()
        .when(Boolean(this.id) && this.list.length > 1, el => el.child(button("yd-remove", "Remove", "danger", () => this.remove())))
        .child(div().flex_1())
        .child(button("yd-cancel", "Cancel", null, () => closeOverlay(p.overlay)))
        .child(button("yd-save", this.id ? "Save" : "Create", "primary", () => this.save())));
  }

  render() {
    const t = theme();
    if (this.part === "dialog") return this.dialog(t);
    if (this.part === "import") return v_flex().id("yayla-import").track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx)).w_full()
      .child(this.importer.render(t, () => closeOverlay(props().overlay)));
    const current = yaylas().find(y => y.current);
    return div().id("yayla-edge").size_full().bg(current?.color ?? t.chrome);
  }
}
