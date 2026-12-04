// HATTR: the setup steps of the welcome. One question first: only this Mac,
// or servers too (and later the phone)? Remote needs a Cloudflare account,
// reached with wrangler: Hattr checks what's missing and installs it.
// The answer lives in shared "hattr.setup": { use: "local" | "remote", account }.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, home, shared, setShared, updates, window } from "herdr";

const repo = () => updates().hattr?.files ?? updates().hattr?.repo ?? ""; // the repo, or the release bundle's copy

// nvm's Node first, where there is one (Linux, WSL).
export const WRANGLER = '[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1; WRANGLER_SEND_METRICS=false npx -y wrangler@4.170.0'; // Hattr sends no usage data, nor does wrangler for it
const W = (name) => `mods/workspace-chrome/${name}.svg`;
const WINDOWS = window()?.platform === "windows";

// HATTR: the shell the setup runs in: sh on macOS, Linux and in WSL (with WSL,
// exec runs in the distro); on Windows without WSL, Git for Windows' bash, with
// its tools, Windows' ssh (it has the agent) and winget's Node on PATH (Hattr's
// own PATH is older than a Node installed from here). Same in machine-add/cloud.js.
const GIT_PATH = 'PATH="$(/usr/bin/cygpath -u "${SYSTEMROOT:-C:/Windows}")/System32/OpenSSH:/mingw64/bin:/usr/bin:$PATH:$(/usr/bin/cygpath -u "${PROGRAMFILES:-${ProgramFiles:-C:/Program Files}}")/nodejs"; export PATH; ';
async function findShell() {
  if (!WINDOWS) return { bin: "sh", git: false };
  const uname = (bin) => exec(bin, ["-c", "uname -s"], { timeout: 30000 }).then((r) => r.stdout ?? "", () => "");
  if (/Linux/.test(await uname("sh"))) return { bin: "sh", git: false };
  // Git's folder from PATH, else where its installer puts it (for everyone, or just this user).
  const where = await exec("where", ["git"], { timeout: 15000 }).then((r) => r.stdout ?? "", () => "");
  const roots = where.split(/\r?\n/).map((p) => p.trim()).filter((p) => /\\git\.exe$/i.test(p))
    .map((p) => p.replace(/\\(cmd|bin|mingw64\\bin)\\git\.exe$/i, ""));
  for (const root of [...roots, "C:\\Program Files\\Git", `${home()}\\AppData\\Local\\Programs\\Git`]) {
    const bin = `${root}\\bin\\bash.exe`;
    if (/MINGW|MSYS|CYGWIN/.test(await uname(bin))) return { bin, git: true };
  }
  return null;
}
let probe = null;
export async function unix(again = false) {
  if (!probe || again) probe = findShell();
  const found = await probe;
  if (!found) probe = null;
  return found;
}
const sh = async (line, timeout = 120000) => {
  const s = await unix();
  if (!s) throw new Error("No Unix tools here: install Git for Windows (or WSL2).");
  return exec(s.bin, ["-c", (s.git ? GIT_PATH : "") + line], { timeout });
};
const WINGET = (id) => ["winget", "install", "--id", id, "-e", "--source", "winget", "--accept-package-agreements", "--accept-source-agreements"];
const ZIG = '"${ZIG:-$HOME/.local/zig/zig-aarch64-macos-0.16.0/zig}"';

export const setup = () => shared("hattr.setup") ?? {};
export const remote = () => setup().use === "remote";
const save = (patch) => setShared("hattr.setup", { ...setup(), ...patch });

// What remote needs, in order; each knows how to check itself and, where it
// can, how to fix itself.
// macOS gets Node from Homebrew; Linux (and Windows' WSL) from nvm, in the home,
// no root; Windows without WSL from winget.
const MAC = window()?.platform === "macos";
const NVM = '[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1; ';
const NVM_FIX = "curl -fsSL -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.41.0/install.sh | bash && . \"$HOME/.nvm/nvm.sh\" && nvm install 22";
let gitBash = false; // what the "unix" check found
const NEEDS = [
  // Windows: what servers need are Unix tools: Git for Windows' bash, or WSL2's
  // Linux when "This computer" is a distro.
  ...(WINDOWS ? [{ id: "unix", title: "Git for Windows (or WSL2)", why: "Hattr's server setup is Unix tools: Git for Windows' bash, or WSL2's Linux.",
    check: null, fix: WINGET("Git.Git"), fixLabel: "Install Git",
    help: "Or use WSL2: wsl --install in PowerShell as administrator, restart, choose the distro in Settings › Machines › This computer, then Restart Hattr." }] : []),
  ...(MAC ? [{ id: "brew", title: "Homebrew", why: "Installs Node for you.",
    check: "command -v brew || [ -x /opt/homebrew/bin/brew ] || [ -x /usr/local/bin/brew ]", fix: null, help: "Install it from brew.sh (it asks for your Mac password), then check again." }] : []),
  { id: "node", title: "Node.js", why: "Runs wrangler, Cloudflare's own tool. Nothing else uses it.",
    check: NVM + "command -v npx", fix: MAC ? "PATH=/opt/homebrew/bin:/usr/local/bin:$PATH brew install node"
      : WINDOWS ? () => (gitBash ? WINGET("OpenJS.NodeJS.LTS") : NVM_FIX) : NVM_FIX },
  // Needed only while hattr-gate has no release to download (.github/workflows/hattr-release.yml).
  { id: "build", title: "hattr-gate for your servers", why: "Downloaded from Hattr's releases; built here (with Rust and Zig) when there is none yet.",
    check: () => `v=$(tr -d '[:space:]' < "${repo()}/HATTR_VERSION"); curl -fsIL -o /dev/null --max-time 15 "https://github.com/Cityberry/hattr/releases/download/hattr-v$v/SHA256SUMS" || { command -v cargo >/dev/null && [ -x ${ZIG} ]; }`,
    fix: null, help: "No hattr-gate release yet, and building it needs Rust and Zig: install what scripts/install-hattr-macos needs (see the README), then check again." },
  { id: "cloudflare", title: "Cloudflare account", why: "Your servers are reached through it, with no open port. The free plan is enough; no domain.",
    check: `${WRANGLER} whoami </dev/null 2>&1`, slow: "Getting Cloudflare's tool (the first time takes about a minute)…", fix: `${WRANGLER} login`, fixLabel: "Log in to Cloudflare" },
];

export class Setup {
  constructor(notify) {
    this.notify = notify;
    this.status = {}; // id -> "checking" | "ok" | "missing" | "fixing" | error text
    this.accounts = [];
    this.herdr = false;
  }

  async findHerdr() {
    const r = await sh('[ -d "$HOME/Applications/Herdr.app" ] || [ -d /Applications/Herdr.app ] || [ -d "$HOME/.config/herdr-app" ]').catch(() => null);
    this.herdr = r?.code === 0;
    this.notify();
  }

  async choose(use) {
    save({ use });
    this.notify();
    if (use === "remote") await this.checkAll();
  }

  ready() {
    return !remote() || (NEEDS.every((n) => this.status[n.id] === "ok") && Boolean(setup().account));
  }

  async checkAll() {
    for (const n of NEEDS) {
      if (this.status[n.id] === "fixing") continue;
      await this.check(n);
      if (this.status[n.id] !== "ok") {
        // Everything after it waits for it.
        for (const later of NEEDS.slice(NEEDS.indexOf(n) + 1)) if (!this.status[later.id] || this.status[later.id] === "checking") this.status[later.id] = "waiting";
        break;
      }
    }
    this.notify();
  }

  async check(n) {
    this.status[n.id] = "checking";
    this.notify();
    if (n.id === "unix") {
      const found = await unix(true);
      gitBash = Boolean(found?.git);
      this.status.unix = found ? "ok" : "missing";
      return;
    }
    const r = await sh(typeof n.check === "function" ? n.check() : n.check).catch((e) => ({ code: 1, stdout: String(e) }));
    if (n.id !== "cloudflare") { this.status[n.id] = r.code === 0 ? "ok" : "missing"; return; }
    const out = r.stdout ?? "";
    if (!/You are logged in/.test(out)) { this.status.cloudflare = "missing"; return; }
    this.accounts = [...out.matchAll(/│\s*([^│\n]+?)\s*│\s*([0-9a-f]{32})\s*│/g)].map((m) => ({ id: m[2], name: m[1] }));
    if (this.accounts.length === 1) save({ account: this.accounts[0].id });
    if (setup().account && !this.accounts.some((a) => a.id === setup().account)) save({ account: null });
    this.status.cloudflare = "ok";
  }

  async fix(n) {
    this.status[n.id] = "fixing";
    this.notify();
    // A shell line, or a program and its arguments (winget runs without a shell).
    const fix = typeof n.fix === "function" ? n.fix() : n.fix;
    const r = await (Array.isArray(fix) ? exec(fix[0], fix.slice(1), { timeout: 900000 }) : sh(fix, 900000))
      .catch((e) => ({ code: 1, stderr: String(e) }));
    if (r.code !== 0) { this.status[n.id] = (r.stderr || r.stdout || "it didn't work").trim().split("\n").pop(); this.notify(); return; }
    this.status[n.id] = "checking"; // checkAll skips rows still "fixing"
    await this.checkAll();
  }

  // Rendering -------------------------------------------------------------

  card(t, id, on, icon, title, about, onClick) {
    return h_flex().id(id).p(14).gap(12).items_start().rounded(12).border_1()
      .border_color(on ? t.accent : t.input).when(on, (el) => el.bg(t.accent + "10"))
      .cursor_pointer().hover((s) => s.border_color(on ? t.accent : t.ring))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(onClick)
      .child(div().flex_none().w(32).h(32).rounded(9).bg(t.raised).border_1().border_color(t.border).flex().items_center().justify_center()
        .child(svg(W(icon)).size(16).text_color(t.foreground)))
      .child(v_flex().flex_1().min_w(0).gap(4)
        .child(div().text_size(13.5).font_semibold().text_color(t.foreground).child(title))
        .child(div().text_size(12.8).line_height("19px").text_color(t.muted).child(about)))
      .child(div().flex_none().mt(6).text_color(on ? t.accent : t.dim).child(on ? "◉" : "○"));
  }

  useChoice(t, para) {
    const use = setup().use;
    return v_flex().gap(12)
      .child(this.card(t, "w-use-local", use === "local", "monitor", "Only this Mac",
        "Your terminals and agents run here, in herdr-core in the background. Nothing else to set up.", (_e, cx) => cx.spawn(async () => this.choose("local"))))
      .child(this.card(t, "w-use-remote", use === "remote", "server", "My servers too (and soon, my phone)",
        "Agents keep running on your servers while this Mac sleeps. Hattr reaches them through your own Cloudflare account, so nothing on them is open to the internet: no port, not even ssh. Needs a free Cloudflare account; Hattr sets up the rest.", (_e, cx) => cx.spawn(async () => this.choose("remote"))))
      .child(para("You can change this later in Settings › Machines."));
  }

  needRow(t, n) {
    const st = this.status[n.id];
    const ok = st === "ok";
    const busy = st === "checking" || st === "fixing";
    const failed = st && !["ok", "missing", "checking", "fixing", "waiting"].includes(st);
    const button = (id, label, primary, action) => h_flex().id(id).h(28).px(12).items_center().rounded(7).flex_none()
      .bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
      .border_1().border_color(primary ? t.solid : t.input).text_size(12).font_medium()
      .cursor_pointer().hover((s) => s.opacity(0.88))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(action).child(label);
    const right = ok ? h_flex().gap(5).items_center().text_size(12).text_color(t.ansi2).child(svg(W("circle-check")).size(13)).child("Ready")
      : busy ? h_flex().gap(6).items_center().text_size(12).text_color(t.muted).child(svg(W("spinner")).size(12).text_color(t.working).spin(900))
        .child(st === "fixing" ? (n.id === "cloudflare" ? "Waiting for the browser…" : "Installing…") : (n.slow ?? "Checking…"))
      : st === "waiting" ? div().text_size(12).text_color(t.dim).child("After the one above")
      : n.fix ? button(`w-fix-${n.id}`, n.fixLabel ?? "Install", true, (_e, cx) => cx.spawn(async () => this.fix(n)))
      : button(`w-recheck-${n.id}`, "Check again", false, (_e, cx) => cx.spawn(async () => this.checkAll()));
    const row = v_flex().px(14).py(12).gap(6).border_b(1).border_color(t.border)
      .child(h_flex().gap(10).items_center()
        .child(div().w(8).h(8).flex_none().rounded(4).bg(ok ? t.ansi2 : busy ? t.working : t.dim))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().text_size(13.5).text_color(t.foreground).child(n.title))
          .child(div().text_size(12).line_height("17px").text_color(t.muted).child(n.why)))
        .child(right));
    if (st === "missing" && n.help) row.child(div().pl(18).text_size(12).text_color(t.blocked).child(n.help));
    if (failed) row.child(div().pl(18).text_size(12).text_color(t.blocked).child(st));
    if (n.id === "cloudflare" && ok && this.accounts.length > 1) {
      row.child(v_flex().pl(18).gap(2)
        .child(div().text_size(12).text_color(setup().account ? t.muted : t.blocked).child("Which account should Hattr use?"))
        .children(this.accounts.map((a) => h_flex().id(`w-acct-${a.id}`).h(28).px(8).gap(8).items_center().rounded(6)
          .cursor_pointer().hover((s) => s.bg(t.hover))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click(() => { save({ account: a.id }); this.notify(); })
          .child(div().text_color(setup().account === a.id ? t.accent : t.dim).child(setup().account === a.id ? "◉" : "○"))
          .child(div().flex_1().text_size(12.8).text_color(t.foreground).child(a.name))
          .child(div().text_size(11).text_color(t.dim).child(a.id.slice(0, 8))))));
    }
    return row;
  }

  needs(t) {
    return v_flex().rounded(12).border_1().border_color(t.border).bg(t.background).overflow_hidden()
      .children(NEEDS.map((n) => this.needRow(t, n)));
  }
}
