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
// HATTR: wrangler login, the same in frame/welcome/setup.js and
// mods/machine-add/cloud.js (scripts/hattr-login.test.ts checks). By default
// with a code (--device): any browser, even a phone's, no callback here. Or
// with a link that must open on this computer (--browser=false: Cloudflare
// calls back to localhost:8976). At most 5 minutes, and it can be stopped:
// its shell's PID is kept under /tmp, and before each attempt that tree (and
// any other wrangler login, which would hold port 8976) is killed.
const LOGIN_LIMIT = 300000;
const LOGIN_DIR = 'd="${TMPDIR:-/tmp}/hattr-cf-login-$(id -u)"; ';
// Never "wrangler" spelled out in this line, or pkill would match its own shell.
const LOGIN_STOP = LOGIN_DIR + `w=wrangle; if [ -s "$d/pid" ]; then p=$(cat "$d/pid"); case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) tr '\\0' ' ' < "/proc/$p/cmdline" 2>/dev/null | grep -q "\${w}r" && taskkill //F //T //PID "$(cat "/proc/$p/winpid")" >/dev/null 2>&1 ;;
  *) if ps -p "$p" -o command= 2>/dev/null | grep -q "\${w}r"; then all=$p; new=$p; while [ -n "$new" ]; do new=$(ps -A -o pid= -o ppid= | awk -v s=" $new " 'index(s, " " $2 " ") { printf "%s ", $1 }'); all="$all $new"; done; kill $all 2>/dev/null; fi ;;
esac; fi; rm -f "$d/pid"; pkill -f "\${w}r[^[]* login" 2>/dev/null; true`;
const LOGIN_START = (mode) => LOGIN_DIR + `mkdir -p "$d" && echo $$ > "$d/pid" && { ${WRANGLER} login ${mode === "link" ? "--browser=false" : "--device --browser=false"}; } > "$d/log" 2>&1 </dev/null; c=$?; [ "$(cat "$d/pid" 2>/dev/null)" = "$$" ] && rm -f "$d/pid"; exit $c`;
const LOGIN_READ = LOGIN_DIR + 'cat "$d/log" 2>/dev/null; true';
const LOGIN_TIMEOUT = "The login didn't finish in 5 minutes.";

// What wrangler printed: the code and its page, or the link.
function loginShown(out, mode) {
  const text = String(out ?? "").replace(/\x1b\[[0-9;]*m/g, "");
  if (mode === "link") {
    const url = (text.match(/https:\/\/dash\.cloudflare\.com\/oauth2\/auth\S+/) ?? [])[0];
    return url ? { url, link: url, code: null } : null;
  }
  const url = (text.match(/please visit:\s+(https:\/\/\S+)/) ?? [])[1];
  const code = (text.match(/enter the code:\s+(\S+)/) ?? [])[1];
  return url && code ? { url, code, link: `${url}${url.includes("?") ? "&" : "?"}user_code=${encodeURIComponent(code)}` } : null;
}

class Login {
  // run(line, timeout): the shell; after(outcome): "done" | "cancelled" | "failed".
  constructor(notify, run, after) {
    this.notify = notify;
    this.run = run;
    this.after = after;
    this.state = null; // null | "waiting" | "done" | error text
    this.mode = "code"; // "code" | "link"
    this.shown = null; // { url, link, code } once wrangler printed it
    this.copied = null;
    this.attempt = 0;
  }

  waiting() { return this.state === "waiting"; }
  failed() { return Boolean(this.state) && !["waiting", "done"].includes(this.state); }

  async start(cx, mode = "code") {
    const attempt = ++this.attempt;
    Object.assign(this, { state: "waiting", mode, shown: null, copied: null });
    this.notify();
    await this.run(LOGIN_STOP, 30000).catch(() => null);
    if (attempt !== this.attempt) return;
    let r = null;
    this.run(LOGIN_START(mode), LOGIN_LIMIT + 60000).then((x) => { r = x; }, (e) => { r = { code: 1, stderr: String(e?.message ?? e) }; });
    const until = Date.now() + LOGIN_LIMIT;
    while (!r) {
      await cx.sleep(1000);
      if (attempt !== this.attempt) return; // cancelled, or another attempt
      if (!r && Date.now() > until) {
        this.attempt++;
        await this.run(LOGIN_STOP, 30000).catch(() => null);
        return this.end("failed", LOGIN_TIMEOUT);
      }
      if (!this.shown) {
        this.shown = loginShown((await this.run(LOGIN_READ, 15000).catch(() => null))?.stdout, mode);
        if (this.shown) this.notify();
      }
    }
    if (attempt !== this.attempt) return;
    if (r.code === 0) return this.end("done", "done");
    const out = (await this.run(LOGIN_READ, 15000).catch(() => null))?.stdout ?? "";
    const last = `${out}\n${r.stderr ?? ""}`.replace(/\x1b\[[0-9;]*m/g, "").split("\n").map((l) => l.trim()).filter(Boolean).pop();
    return this.end("failed", last ? `The login didn't work: ${last}` : "The login didn't work.");
  }

  end(outcome, state) {
    this.state = state;
    if (outcome !== "done") this.shown = null;
    this.notify();
    return this.after?.(outcome);
  }

  // The window closing: stops wrangler, draws nothing.
  async stop() {
    if (!this.waiting()) return;
    this.attempt++;
    await this.run(LOGIN_STOP, 30000).catch(() => null);
  }

  // Cancel: stops wrangler, back to the button.
  async cancel() {
    if (!this.waiting()) return;
    this.attempt++;
    const stop = this.run(LOGIN_STOP, 30000).catch(() => null);
    this.end("cancelled", null);
    await stop;
  }

  // The waiting state: the code (or link), Copy and Open, Cancel and the other
  // way. button(id, label, primary, action) is the caller's.
  render(t, button) {
    const s = this.shown;
    const copy = (id, label, text) => button(id, this.copied === id ? "Copied" : label, false, (_e, cx) => { cx.write_to_clipboard(text); this.copied = id; this.notify(); });
    const box = v_flex().gap(8);
    if (!s) box.child(h_flex().gap(6).items_center().text_size(12).text_color(t.muted)
      .child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.working).spin(900))
      .child(this.mode === "code" ? "Getting a code from Cloudflare…" : "Getting the link from Cloudflare…"));
    else if (s.code) box
      .child(div().text_size(12).line_height("17px").text_color(t.muted).child("Open the link in any browser, even on your phone, sign in to Cloudflare and enter this code:"))
      .child(div().text_size(24).font_semibold().text_color(t.foreground).child(s.code))
      .child(div().text_size(11.5).text_color(t.dim).truncate().child(s.url));
    else box
      .child(div().text_size(12).line_height("17px").text_color(t.muted).child("Open the link in a browser on this computer where you can sign in to Cloudflare: the page finishes by calling back to localhost:8976 here."))
      .child(div().text_size(11.5).text_color(t.dim).truncate().child(s.url));
    return box.child(h_flex().gap(8).items_center()
      .when(Boolean(s?.code), (el) => el.child(copy("cf-copy-code", "Copy code", s.code)))
      .when(Boolean(s), (el) => el.child(copy("cf-copy-link", "Copy link", s.link))
        .child(button("cf-open", "Open link", false, (_e, cx) => cx.open_url(s.link))))
      .child(button("cf-cancel", "Cancel", false, (_e, cx) => cx.spawn(async () => this.cancel())))
      .child(div().flex_1())
      .child(this.other(t)));
  }

  // The other way to log in: a code, or a link for this computer's browser.
  other(t) {
    const link = this.waiting() ? this.mode === "code" : true;
    return div().id("cf-other").text_size(12).text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => cx.spawn(async (cx) => this.start(cx, link ? "link" : "code")))
      .child(link ? "Use a browser link instead" : "Use a code instead");
  }
}
// HATTR: end of wrangler login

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
    check: `${WRANGLER} whoami --json </dev/null 2>&1`, slow: "Getting Cloudflare's tool (the first time takes about a minute)…", fix: "login", fixLabel: "Log in to Cloudflare" },
];

// HATTR: what `wrangler whoami --json` says ({"loggedIn":true,"accounts":[{id,name}]}),
// else its text ("You are logged in with an OAuth Token…" and a table), and its
// last lines for Show details when it isn't logged in.
export function whoami(raw) {
  const out = String(raw ?? "").replace(/\x1b\[[0-9;]*[A-Za-z]/g, "").replace(/\r/g, "");
  let json = null;
  for (const l of [out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1), ...out.split("\n")]) {
    try { const v = JSON.parse(l.trim()); if (v && typeof v === "object" && "loggedIn" in v) { json = v; break; } } catch {}
  }
  const loggedIn = json ? json.loggedIn === true : /You are logged in/.test(out);
  const accounts = Array.isArray(json?.accounts) ? json.accounts.map((a) => ({ id: String(a.id), name: String(a.name ?? a.id) }))
    : [...out.matchAll(/│\s*([^│\n]+?)\s*│\s*([0-9a-f]{32})\s*│/g)].map((m) => ({ id: m[2], name: m[1] }));
  const details = out.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim()).slice(-15).join("\n") || "(no output)";
  return { in: loggedIn, accounts, details };
}

export class Setup {
  constructor(notify) {
    this.notify = notify;
    this.status = {}; // id -> "checking" | "ok" | "missing" | "fixing" | error text
    this.accounts = [];
    this.details = null; // what a Cloudflare check that isn't logged in printed (Show details)
    this.showDetails = false;
    this.herdr = false;
    this.login = new Login(notify, sh, (outcome) => this.loggedIn(outcome));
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
      if (this.status[n.id] === "fixing" || (n.id === "cloudflare" && this.login.waiting())) continue;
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
    const who = whoami(`${r.stdout ?? ""}\n${r.stderr ?? ""}`);
    this.details = who.in ? null : who.details;
    if (!who.in) { this.status.cloudflare = "missing"; return; }
    this.accounts = who.accounts;
    if (this.accounts.length === 1) save({ account: this.accounts[0].id });
    if (setup().account && !this.accounts.some((a) => a.id === setup().account)) save({ account: null });
    this.status.cloudflare = "ok";
  }

  async fix(n, cx) {
    // HATTR: the login is its own (Login above): a code, Cancel, 5 minutes.
    if (n.fix === "login") { this.status[n.id] = "fixing"; return this.login.start(cx); }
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

  async loggedIn(outcome) {
    if (outcome !== "done") { this.status.cloudflare = "missing"; this.notify(); return; }
    this.status.cloudflare = "checking"; // checkAll skips rows still "fixing"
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
    const login = n.fix === "login";
    const st = login && this.login.waiting() ? "fixing" : this.status[n.id];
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
        .child(st === "fixing" ? (login ? "Waiting for Cloudflare…" : "Installing…") : (n.slow ?? "Checking…"))
      : st === "waiting" ? div().text_size(12).text_color(t.dim).child("After the one above")
      : n.fix ? button(`w-fix-${n.id}`, login && this.login.failed() ? "Try again" : (n.fixLabel ?? "Install"), true, (_e, cx) => cx.spawn(async (cx) => this.fix(n, cx)))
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
    if (login && st === "fixing") row.child(div().pl(18).pt(4).child(this.login.render(t, button)));
    if (login && st === "missing" && this.details) row.child(v_flex().pl(18).gap(4)
      .child(div().id("w-cf-details").text_size(12).text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.foreground))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => { this.showDetails = !this.showDetails; this.notify(); })
        .child(this.showDetails ? "Hide details" : "Show details"))
      .when(this.showDetails, (el) => el.child(v_flex().p(8).rounded(6).bg(t.raised).text_size(11.5).line_height("16px").text_color(t.muted)
        .children(this.details.split("\n").map((l) => div().child(l))))));
    if (login && st === "missing" && this.login.failed()) row.child(h_flex().pl(18).gap(8).items_center()
      .child(div().flex_1().min_w(0).text_size(12).text_color(t.blocked).child(this.login.state))
      .child(this.login.other(t)));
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
