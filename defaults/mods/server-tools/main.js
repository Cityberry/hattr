// HATTR: get a server ready for agents, right after it's set up (or later, from
// Settings › Machines › Tools): Hattr's pick (Claude Code + OpenWolf + cswap),
// or the agent CLIs one by one. Everything installs into the server account's
// home, without root. Opened with
// mod.open {name: "server-tools", props: {machine}}.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, theme, props, closeOverlay, run } from "herdr";

const I = (name) => `mods/workspace-chrome/${name}.svg`;
// Non-login shells over the link don't read ~/.bashrc: put what the installers use on PATH.
const ENV = 'export PATH="$HOME/.local/bin:$PATH"; [ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1; ';

// What can go on the server. check: exits 0 when it's there; needs: installed first.
const TOOLS = {
  claude: { title: "Claude Code", about: "Anthropic's coding agent. Sign in once: run claude in a terminal there.",
    check: "command -v claude", install: "curl -fsSL https://claude.ai/install.sh | bash" },
  codex: { title: "Codex", about: "OpenAI's coding agent. Sign in once: run codex in a terminal there.",
    check: "command -v codex", install: "curl -fsSL https://chatgpt.com/codex/install.sh | sh" },
  agy: { title: "Antigravity CLI (agy)", about: "Google's coding agent. Sign in once: run agy in a terminal there.",
    check: "command -v agy", install: "curl -fsSL https://antigravity.google/cli/install.sh | bash" },
  node: { title: "Node.js", about: "For OpenWolf (with nvm, in your home).",
    check: "command -v npm", install: "curl -fsSL -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.41.0/install.sh | bash && . \"$HOME/.nvm/nvm.sh\" && nvm install 22 && nvm alias default 22" }, // 22 LTS: newer builds need libatomic, which minimal images lack (and apt needs root)
  pnpm: { title: "pnpm", about: "For OpenWolf, installed globally.", needs: ["node"],
    check: "command -v pnpm", install: "npm install -g pnpm" },
  pm2: { title: "pm2", about: "Keeps OpenWolf's background services running.", needs: ["node"],
    check: "command -v pm2", install: "npm install -g pm2" },
  openwolf: { title: "OpenWolf", about: "Memory and token tracking for Claude Code: run openwolf init in a project.", needs: ["node", "pnpm", "pm2"],
    check: "command -v openwolf", install: "npm install -g openwolf" },
  uv: { title: "uv", about: "For cswap (Python tools, in your home).",
    check: "command -v uv", install: "curl -LsSf https://astral.sh/uv/install.sh | sh" },
  cswap: { title: "cswap", about: "Switch Claude Code between your accounts when one runs out (cswap add, cswap switch).", needs: ["uv"],
    check: "command -v cswap", install: "uv tool install claude-swap" },
};
// Hattr recommends: Claude Code with what makes it last longer. Custom: the agent CLIs.
const RECOMMENDED = ["claude", "openwolf", "cswap"];
const CUSTOM = ["claude", "codex", "agy"];

export default class ServerTools extends View {
  init(_props, cx) {
    this.machine = props()?.machine ?? null;
    this.status = {}; // id -> "checking" | "ok" | "missing" | "waiting" | "installing" | error text
    this.choice = "recommended"; // | "custom"
    this.picked = new Set(["claude"]); // custom
    this.ran = false;
    this.handle = cx.focus_handle();
    cx.spawn(async (cx) => { await this.checkAll(cx); });
  }

  sh(line, timeout = 60000) {
    return exec("sh", ["-c", ENV + line], { on: this.machine, timeout }).catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
  }

  async checkAll(cx) {
    await Promise.all(Object.entries(TOOLS).map(async ([id, t]) => {
      this.status[id] = "checking";
      const r = await this.sh(t.check, 30000);
      this.status[id] = r.code === 0 ? "ok" : "missing";
      cx.notify();
    }));
  }

  // What the choice installs, each after what it needs.
  plan() {
    const ids = this.choice === "recommended" ? RECOMMENDED : CUSTOM.filter((id) => this.picked.has(id));
    const out = [];
    for (const id of ids) {
      for (const dep of TOOLS[id].needs ?? []) if (!out.includes(dep)) out.push(dep);
      if (!out.includes(id)) out.push(id);
    }
    return out;
  }

  working() {
    return Object.values(this.status).some((s) => s === "installing" || s === "waiting");
  }

  hold(cx) { run("overlay.hold", { id: props().overlay, held: this.working() }); cx.notify(); }

  async install(cx) {
    const todo = this.plan().filter((id) => this.status[id] !== "ok");
    for (const id of todo) this.status[id] = "waiting";
    this.ran = true;
    this.hold(cx);
    for (const id of todo) {
      const t = TOOLS[id];
      const missing = (t.needs ?? []).find((dep) => this.status[dep] !== "ok");
      if (missing) { this.status[id] = `needs ${TOOLS[missing].title}, which didn't install`; continue; }
      this.status[id] = "installing";
      this.hold(cx);
      // { } so </dev/null is the installer's stdin as a whole: on the pipe's last
      // command it would replace the script bash reads.
      const log = `/tmp/hattr-tools-${id}.log`;
      const r = await this.sh(`{ ${t.install}; } </dev/null >${log} 2>&1 || { tail -3 ${log} >&2; exit 1; }; ${ENV}${t.check} >/dev/null`, 600000);
      this.status[id] = r.code === 0 ? "ok" : (r.stderr || "it didn't install").trim().split("\n").pop();
    }
    this.hold(cx);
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

  card(t, id, title, about) {
    const on = this.choice === id;
    return v_flex().id(`st-choice-${id}`).flex_1().min_w(0).px(12).py(10).gap(3).rounded(10).border_1()
      .border_color(on ? t.accent : t.input).when(on, (el) => el.bg(t.accent + "10"))
      .when(!this.working(), (el) => el.cursor_pointer().hover((s) => s.border_color(on ? t.accent : t.ring))
        .on_click((_e, cx) => { this.choice = id; cx.notify(); }))
      .child(div().text_size(13).font_medium().text_color(t.foreground).child(title))
      .child(div().text_size(11.8).line_height("16px").text_color(t.dim).child(about));
  }

  row(t, id, pickable) {
    const tool = TOOLS[id];
    const st = this.status[id];
    const on = this.picked.has(id);
    const failed = st && !["ok", "missing", "checking", "installing", "waiting"].includes(st);
    const mark = !pickable ? "•" : st === "ok" ? "" : on ? "☑" : "☐";
    return v_flex().px(14).py(10).gap(4).border_b(1).border_color(t.border)
      .child(h_flex().id(`st-${id}`).gap(10).items_center()
        .when(pickable && st !== "ok" && !this.working(), (el) => el.cursor_pointer().on_click((_e, cx) => { on ? this.picked.delete(id) : this.picked.add(id); cx.notify(); }))
        .child(div().w(16).flex_none().text_color(pickable && on ? t.accent : t.dim).child(mark))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().text_size(13.5).text_color(t.foreground).child(tool.title))
          .child(div().text_size(12).line_height("17px").text_color(t.muted).child(tool.about)))
        .child(this.stateView(t, st) ?? div()))
      .when(failed, (el) => el.child(div().pl(26).text_size(12).text_color(t.blocked).child(st)));
  }

  render() {
    const t = theme();
    const busy = this.working();
    const custom = this.choice === "custom";
    const rows = custom ? CUSTOM : this.plan();
    const left = this.plan().filter((id) => this.status[id] !== "ok");
    const checking = Object.values(this.status).includes("checking");
    const finished = this.ran && !busy && !left.length;
    return v_flex().id("server-tools").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .w_full().min_h(0).p(18).gap(12).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().child(`Get ${this.machine ?? "the server"} ready`))
        .when(!busy, (el) => el.child(div().id("st-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => this.close()).child("Esc"))))
      .child(div().text_size(12.8).line_height("19px").text_color(t.muted)
        .child("What your agents need there. It installs into your account's home on the server, without root. Settings › Machines › Tools brings you back."))
      .child(h_flex().gap(8)
        .child(this.card(t, "recommended", "Hattr recommends", "Claude Code (its own installer), with OpenWolf and cswap"))
        .child(this.card(t, "custom", "Custom", "Pick the agent CLIs yourself")))
      .child(v_flex().rounded(12).border_1().border_color(t.border).bg(t.background).overflow_hidden()
        .children(rows.map((id) => this.row(t, id, custom))))
      .child(h_flex().gap(10).items_center()
        .child(div().flex_1().text_size(11.5).text_color(finished ? t.ansi2 : t.dim)
          .child(busy ? "This window stays open until it's done." : finished ? "All there. Sign in to the agents once, in a terminal on the server." : ""))
        .when(!finished, (el) => el.child(this.button(t, "st-skip", "Skip", false, () => this.close(), busy)))
        .child(finished
          ? this.button(t, "st-done", "Done", true, () => this.close())
          : this.button(t, "st-install", busy ? "Installing…" : "Install", true, (_e, cx) => cx.spawn(async (cx) => this.install(cx)), busy || checking || !left.length)));
  }
}
