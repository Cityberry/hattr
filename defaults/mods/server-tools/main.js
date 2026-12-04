// HATTR: get a server ready for agents, right after it's set up (or later, from
// Settings › Machines): agent CLIs, Node, and skills from skills.sh. Everything
// installs into the server account's home, without root. Opened with
// mod.open {name: "server-tools", props: {machine}}.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, theme, props, closeOverlay, run } from "herdr";

const I = (name) => `mods/workspace-chrome/${name}.svg`;
// Non-login shells over the link don't read ~/.bashrc: put what the installers use on PATH.
const ENV = 'export PATH="$HOME/.local/bin:$PATH"; [ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1; ';

// What can go on the server. check: exits 0 when it's there.
const TOOLS = [
  { id: "claude", title: "Claude Code", about: "Anthropic's coding agent. Sign in once: run claude in a terminal there.",
    check: "command -v claude", install: "curl -fsSL https://claude.ai/install.sh | bash" },
  { id: "codex", title: "Codex", about: "OpenAI's coding agent. Sign in once: run codex in a terminal there.",
    check: "command -v codex", install: "curl -fsSL https://chatgpt.com/codex/install.sh | sh" },
  { id: "agy", title: "Antigravity CLI (agy)", about: "Google's coding agent. Sign in once: run agy in a terminal there.",
    check: "command -v agy", install: "curl -fsSL https://antigravity.google/cli/install.sh | bash" },
  { id: "node", title: "Node.js", about: "For skills and npm tools (with nvm, in your home).",
    check: "command -v npx", install: "curl -fsSL -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.41.0/install.sh | bash && . \"$HOME/.nvm/nvm.sh\" && nvm install --lts" },
];

export default class ServerTools extends View {
  init(_props, cx) {
    this.machine = props()?.machine ?? null;
    this.status = {}; // id -> "checking" | "ok" | "missing" | "installing" | error text
    this.picked = new Set(["claude"]);
    this.skills = []; // [{ repo, status }]
    this.skillInput = InputState.new({ placeholder: "owner/repo, from skills.sh" });
    this.skillInput.on("change", (_e, cx) => cx.notify());
    this.skillInput.on("submit", (_e, cx) => this.addSkill(cx));
    this.handle = cx.focus_handle();
    cx.spawn(async (cx) => { await this.checkAll(); cx.notify(); });
  }

  sh(line, timeout = 60000) {
    return exec("sh", ["-c", ENV + line], { on: this.machine, timeout }).catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
  }

  async checkAll() {
    await Promise.all(TOOLS.map(async (t) => {
      this.status[t.id] = "checking";
      const r = await this.sh(t.check, 30000);
      this.status[t.id] = r.code === 0 ? "ok" : "missing";
    }));
    for (const t of TOOLS) if (this.status[t.id] === "ok") this.picked.delete(t.id);
  }

  working() {
    return Object.values(this.status).includes("installing") || this.skills.some((s) => s.status === "installing");
  }

  hold(cx) { run("overlay.hold", { id: props().overlay, held: this.working() }); cx.notify(); }

  // One at a time, in order: Node before the skills that need it.
  async install(cx) {
    const todo = TOOLS.filter((t) => this.picked.has(t.id) && this.status[t.id] !== "ok");
    for (const t of todo) this.status[t.id] = "waiting";
    for (const t of todo) {
      this.status[t.id] = "installing";
      this.hold(cx);
      const r = await this.sh(`${t.install} </dev/null >/tmp/hattr-tools-${t.id}.log 2>&1 || { tail -3 /tmp/hattr-tools-${t.id}.log >&2; exit 1; }; ${t.check}`, 600000);
      this.status[t.id] = r.code === 0 ? "ok" : (r.stderr || "it didn't install").trim().split("\n").pop();
      if (r.code === 0) this.picked.delete(t.id);
    }
    this.hold(cx);
  }

  async addSkill(cx) {
    const repo = this.skillInput.value().trim().replace(/^https:\/\/(www\.)?skills\.sh\//, "").replace(/^https:\/\/github\.com\//, "");
    if (!/^[\w.-]+\/[\w.-]+(\/[\w.-]+)?$/.test(repo)) return;
    this.skillInput.set_value("");
    const s = { repo, status: "installing" };
    this.skills.push(s);
    this.hold(cx);
    cx.spawn(async (cx) => {
      if (this.status.node !== "ok") { s.status = "needs Node.js first: install it above"; this.hold(cx); return; }
      const agents = ["claude", "codex"].filter((id) => this.status[id] === "ok").map((id) => `-a ${id === "claude" ? "claude-code" : "codex"}`).join(" ") || "-a claude-code";
      const r = await this.sh(`npx -y skills add '${repo}' -g ${agents} -y </dev/null 2>&1 | tail -5`, 600000);
      s.status = r.code === 0 && !/error/i.test(r.stdout) ? "ok" : (r.stdout || r.stderr || "it didn't install").trim().split("\n").pop();
      this.hold(cx);
    });
  }

  close() {
    if (!this.working()) closeOverlay(props().overlay);
  }

  key(e, cx) {
    if (e.key === "escape") { this.close(); cx.stop_propagation(); }
  }

  // Rendering -------------------------------------------------------------

  button(t, id, text, primary, action, off) {
    return h_flex().id(id).h(32).px(14).items_center().rounded(8).flex_none()
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium()
      .when(Boolean(off), (el) => el.opacity(0.4))
      .when(!off, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(action))
      .child(text);
  }

  stateView(t, st) {
    if (st === "ok") return h_flex().gap(5).items_center().text_size(12).text_color(t.ansi2).child(svg(I("circle-check")).size(13)).child("There");
    if (st === "checking" || st === "installing") return h_flex().gap(6).items_center().text_size(12).text_color(t.muted)
      .child(svg(I("spinner")).size(12).text_color(t.working).spin(900)).child(st === "installing" ? "Installing…" : "Checking…");
    if (st === "waiting") return div().text_size(12).text_color(t.dim).child("Next");
    return null;
  }

  row(t, tool) {
    const st = this.status[tool.id];
    const on = this.picked.has(tool.id);
    const failed = st && !["ok", "missing", "checking", "installing", "waiting"].includes(st);
    const free = st === "missing" || failed;
    return v_flex().px(14).py(10).gap(4).border_b(1).border_color(t.border)
      .child(h_flex().id(`st-${tool.id}`).gap(10).items_center()
        .when(free && !this.working(), (el) => el.cursor_pointer().on_click((_e, cx) => { on ? this.picked.delete(tool.id) : this.picked.add(tool.id); cx.notify(); }))
        .child(div().w(16).flex_none().text_color(on ? t.accent : t.dim).child(st === "ok" ? "" : on ? "☑" : "☐"))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().text_size(13.5).text_color(t.foreground).child(tool.title))
          .child(div().text_size(12).line_height("17px").text_color(t.muted).child(tool.about)))
        .child(this.stateView(t, st) ?? div()))
      .when(failed, (el) => el.child(div().pl(26).text_size(12).text_color(t.blocked).child(st)));
  }

  render() {
    const t = theme();
    const todo = TOOLS.some((x) => this.picked.has(x.id) && this.status[x.id] !== "ok" && this.status[x.id] !== "checking");
    const busy = this.working();
    return v_flex().id("server-tools").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .w_full().min_h(0).p(18).gap(12).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().child(`Get ${this.machine ?? "the server"} ready`))
        .when(!busy, (el) => el.child(div().id("st-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => this.close()).child("Esc"))))
      .child(div().text_size(12.8).line_height("19px").text_color(t.muted)
        .child("Pick what your agents need there. It installs into your account's home on the server, without root, and you can come back for more from Settings › Machines."))
      .child(v_flex().rounded(12).border_1().border_color(t.border).bg(t.background).overflow_hidden()
        .children(TOOLS.map((x) => this.row(t, x))))
      .child(h_flex().gap(10).items_center()
        .child(div().flex_1().text_size(11.5).text_color(t.dim).child(busy ? "This window stays open until it's done." : ""))
        .child(this.button(t, "st-install", "Install", true, (_e, cx) => cx.spawn(async (cx) => this.install(cx)), !todo || busy)))
      .child(v_flex().gap(6).pt(4)
        .child(div().text_size(13).font_medium().child("Skills"))
        .child(div().text_size(12).line_height("17px").text_color(t.muted)
          .child("Skills from skills.sh, for Claude Code and Codex there. Paste one's owner/repo (or its skills.sh link) and press Enter. Needs Node.js."))
        .child(Input.new(this.skillInput).h(34).px(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(13).text_color(t.foreground))
        .children(this.skills.map((s, i) => h_flex().id(`st-skill-${i}`).gap(8).items_center().text_size(12.5)
          .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(s.repo))
          .child(this.stateView(t, s.status) ?? div().text_size(12).text_color(t.blocked).child(s.status)))))
      .child(h_flex().child(div().flex_1()).child(this.button(t, "st-done", "Done", false, () => this.close(), busy)));
  }
}
