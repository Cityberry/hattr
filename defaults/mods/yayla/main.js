// HATTR: the yayla mod.
// - part "edge" (layout block `yayla-edge`): the window's right edge in the
//   shown yayla's color, so a switch reads at a glance.
// - part "dialog" (overlay): make or edit a yayla — name (up to 10
//   characters), color, and a Lucide icon or an emoji.
// - part "import" (overlay): import machines and spaces from Herdr (import.js).
// The switcher itself is in the tab row (mods/sheet-tabs/yayla.js).
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { closeOverlay, hc, props, run, theme, yaylas, yaylaSpaces } from "herdr";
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
    // Herdr is always there and shows what no other yayla shows: only its
    // look and its picked spaces change.
    this.herdr = Boolean(editing?.herdr);
    this.name = editing?.name ?? "";
    const used = new Set(list.map(y => y.color));
    this.color = editing?.color ?? PALETTE.find(c => !used.has(c)) ?? PALETTE[0];
    // Like the color: a new yayla gets an icon no other one uses.
    const usedIcons = new Set(list.map(y => y.icon));
    const freeIcons = ICONS.filter(i => !usedIcons.has(`lucide:${i}`));
    this.icon = editing ? editing.icon ?? null : `lucide:${(freeIcons.length ? freeIcons : ICONS)[Math.floor(Math.random() * (freeIcons.length || ICONS.length))]}`;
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
    // Which machines this yayla shows (machines themselves are shared).
    this.local = editing?.local ?? false;
    this.picked = new Set(editing?.machines ?? []);
    // Spaces picked one by one (from any machine): they show only here.
    this.spaces = new Set(editing?.picked ?? []);
    // Machine groups folded in the space list (click a machine's name).
    this.folded = new Set();
    this.machines = null;
    cx.spawn(async (cx) => {
      try {
        const r = await hc(["machine", "ls", "--json"]);
        const d = JSON.parse(r.stdout);
        this.machines = (Array.isArray(d) ? d : d.machines ?? []).filter(m => !m.temporary).map(m => m.name);
      } catch { this.machines = []; }
      cx.notify();
    });
  }

  saveMachines(id) {
    const before = this.list.find(y => y.id === id);
    const at = { id };
    if (!this.herdr && (before?.local ?? false) !== this.local) run("yayla.edit", { ...at, local: this.local });
    for (const m of this.herdr ? [] : this.machines ?? []) {
      const was = before?.machines.includes(m) ?? false;
      if (was !== this.picked.has(m)) run("yayla.machine", { ...at, machine: m, shown: this.picked.has(m) });
    }
    const had = new Set(before?.picked ?? []);
    for (const sp of yaylaSpaces()) {
      if (had.has(sp.id) !== this.spaces.has(sp.id)) run("yayla.pick", { ...at, space: sp.id, picked: this.spaces.has(sp.id) });
    }
  }

  // Whether a machine (null = this Mac) is chosen above: its spaces are
  // listed to pick. Herdr lists every machine.
  chosen(machine) {
    return this.herdr || (machine ? this.picked.has(machine) : this.local);
  }

  // The chosen machines' spaces, by machine: picked ones show only here.
  spacePicker(t) {
    const all = yaylaSpaces().filter(sp => this.chosen(sp.machine));
    if (!all.length) return div().text_size(12).text_color(t.dim)
      .child(this.herdr ? "No spaces yet." : "Choose a machine above to see its spaces.");
    const names = Object.fromEntries(this.list.map(y => [y.id, y]));
    const groups = new Map();
    for (const sp of all) {
      const key = sp.machine ?? "";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(sp);
    }
    const row = sp => {
      const on = this.spaces.has(sp.id);
      const elsewhere = (sp.yaylas ?? []).filter(id => id !== this.id).map(id => names[id]).filter(Boolean);
      return h_flex().id(`ys-${sp.id}`).h(26).px(6).gap(8).items_center().rounded(6).cursor_pointer()
        .hover(s => s.bg(t.hover))
        .on_click((_e, cx) => { on ? this.spaces.delete(sp.id) : this.spaces.add(sp.id); cx.notify(); })
        .child(h_flex().size(14).flex_none().items_center().justify_center().rounded(4).border_1()
          .border_color(on ? this.color : t.input).bg(on ? this.color : t.background)
          .text_size(10).font_bold().text_color("#ffffff").child(on ? "✓" : ""))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(on ? t.foreground : t.muted).child(sp.name || "(unnamed)"))
        .when(!on && elsewhere.length > 0, el => el.child(h_flex().gap(4).items_center()
          .children(elsewhere.slice(0, 2).map(y => h_flex().gap(3).items_center()
            .child(div().size(6).rounded_full().bg(y.color ?? t.dim))
            .child(div().text_size(11).text_color(t.dim).child(y.name))))));
    };
    return div().id("ys-list").max_h(200).overflow_y_scroll().rounded(8).border_1().border_color(t.input).p(4)
      .child(v_flex().children([...groups].flatMap(([machine, list]) => {
        const folded = this.folded.has(machine);
        const count = list.filter(sp => this.spaces.has(sp.id)).length;
        return [
          h_flex().id(`ysm-${machine || "local"}`).h(24).px(6).gap(6).items_center().rounded(6).cursor_pointer()
            .hover(s => s.bg(t.hover))
            .on_click((_e, cx) => { folded ? this.folded.delete(machine) : this.folded.add(machine); cx.notify(); })
            .child(svg(`mods/workspace-chrome/${folded ? "chevron-right" : "chevron-down"}.svg`).size(11).text_color(t.dim))
            .child(svg(`mods/workspace-chrome/${machine ? "server" : "monitor"}.svg`).size(12).text_color(t.dim))
            .child(div().flex_1().text_size(11).font_medium().text_color(t.muted).child(machine || "This Mac"))
            .child(div().text_size(11).text_color(t.dim).child(`${count}/${list.length}`)),
          ...(folded ? [] : list.map(row)),
        ];
      })));
  }

  save() {
    const name = this.name.trim();
    if (!name) { this.error = "Give it a name"; return; }
    if (this.list.some(y => y.id !== this.id && y.name.toLowerCase() === name.toLowerCase())) {
      this.error = `There is already a yayla called ${name}`;
      return;
    }
    if (!this.id && yaylas().length >= 10) { this.error = "At most 10 yaylas: remove one first"; return; }
    // Picks only come from the machines chosen above.
    for (const sp of yaylaSpaces()) if (!this.chosen(sp.machine)) this.spaces.delete(sp.id);
    const p = props();
    closeOverlay(p.overlay);
    if (this.id) {
      run("yayla.edit", { id: this.id, name, color: this.color, icon: this.icon ?? null });
      this.saveMachines(this.id);
    } else {
      // One command: a failed new yayla leaves nothing half-applied elsewhere.
      run("yayla.new", { name, color: this.color, icon: this.icon, local: this.local,
        machines: [...this.picked], picked: [...this.spaces] });
    }
  }

  // Asks first: the button turns into a question with Keep / Remove.
  askRemove(cx) {
    this.confirming = true;
    cx.notify();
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
      .when(this.herdr, el => el.child(div().pt(12).text_size(12.5).text_color(t.muted).line_height("19px")
        .child("Herdr shows every space no other yayla shows, so none gets lost. It is always here, can't be removed or renamed, and shows no badge.")))
      .when(!this.herdr, el => el
        .child(h_flex().justify_between().child(label("Name")).child(div().pt(16).pb(7).text_size(11)
          .text_color(count >= MAX_NAME ? t.blocked : t.dim).child(`${count}/${MAX_NAME}`)))
        .child(Input.new(this.input).h(36).px(10).rounded(9).border_1().border_color(this.error ? t.blocked : t.input)
          .bg(t.background).text_size(12.8).text_color(t.foreground))
        .when(Boolean(this.error), el => el.child(div().pt(6).text_size(11.5).text_color(t.blocked).child(this.error))))
      .child(label("Color"))
      .child(h_flex().gap(4).flex_wrap().children(PALETTE.map(swatch)))
      .when(!this.herdr, el => el.child(label("Machines (pick their spaces below)")))
      .when(!this.herdr, el => el.child(h_flex().gap(6).flex_wrap().children([[null, "This Mac", "monitor"], ...(this.machines ?? []).map(m => [m, m, "server"])].map(([m, text, icon]) => {
        const on = m === null ? this.local : this.picked.has(m);
        return h_flex().id(`ym-${m ?? "local"}`).h(28).px(10).gap(6).items_center().rounded(7).cursor_pointer()
          .border_1().border_color(on ? this.color : t.input).bg(on ? `${this.color}26` : t.background)
          .text_size(12.5).text_color(on ? t.foreground : t.muted)
          .on_click((_e, cx) => {
            if (m === null) this.local = !this.local;
            else if (this.picked.has(m)) this.picked.delete(m);
            else this.picked.add(m);
            cx.notify();
          })
          .child(svg(`mods/workspace-chrome/${icon}.svg`).size(13).text_color(on ? this.color : t.dim))
          .child(text);
      }))))
      .child(label(this.herdr ? "Spaces kept in Herdr (the ones no other yayla picked show here too)" : "Spaces it shows (each space is in one yayla)"))
      .child(this.spacePicker(t))
      .child(label("Icon"))
      .child(h_flex().gap(2).flex_wrap().children(ICONS.map(iconCell)))
      .child(h_flex().pt(10).gap(8).items_center()
        .child(div().text_size(11.5).text_color(t.dim).child("or an emoji"))
        .child(Input.new(this.emoji).w(56).h(30).px(8).rounded(7).border_1().border_color(t.input)
          .bg(t.background).text_size(14)))
      .when(!this.confirming, el => el.child(h_flex().pt(20).gap(8).items_center()
        .when(Boolean(this.id) && !this.herdr, el => el.child(button("yd-remove", "Remove", "danger", (_e, cx) => this.askRemove(cx))))
        .child(div().flex_1())
        .child(button("yd-cancel", "Cancel", null, () => closeOverlay(p.overlay)))
        .child(button("yd-save", this.id ? "Save" : "Create", "primary", () => this.save()))))
      .when(Boolean(this.confirming), el => {
        const what = "Spaces no other yayla shows go back to Herdr. Nothing is closed.";
        return el.child(v_flex().mt(20).p(12).gap(10).rounded(9).border_1().border_color(t.blocked).bg(`${t.blocked}14`)
          .child(div().text_size(12.5).font_medium().child(`Remove ${this.name.trim() || "this yayla"}?`))
          .child(div().text_size(12).text_color(t.muted).child(what))
          .child(h_flex().gap(8).items_center().child(div().flex_1())
            .child(button("yd-keep", "Keep", null, (_e, cx) => { this.confirming = false; cx.notify(); }))
            .child(button("yd-remove-sure", "Remove", "danger", () => this.remove()))));
      });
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
