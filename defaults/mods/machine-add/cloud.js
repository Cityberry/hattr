// HATTR: machines reached through Cloudflare, with no open port on them
// (crates/hattr-tunnel). Two ways in:
//   file    a .hattr file + passphrase from `hattr-gate pair` or another Mac:
//           hattr-link import, then hc machine add --via 'hattr-link NAME'
//   server  set a server up from zero over ssh, once: scripts/hattr-server add
//           (Cloudflare login in the browser is the only question)
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextView } from "gpui-base";
import { exec, hc, home, notify as toast, pickFiles, pickFolder, readTextFile, shared, updates, window } from "herdr";

const I = (name) => `mods/workspace-chrome/${name}.svg`;
const WRANGLER = '[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1; WRANGLER_SEND_METRICS=false npx -y wrangler@4.170.0'; // Hattr sends no usage data, nor does wrangler for it

// HATTR: the shell this runs in: sh on macOS, Linux and in WSL (with WSL, exec
// runs in the distro); on Windows without WSL, Git for Windows' bash, with its
// tools, Windows' ssh (it has the agent) and winget's Node on PATH. Same as
// frame/welcome/setup.js.
const WINDOWS = window()?.platform === "windows";
const GIT_PATH = 'PATH="$(/usr/bin/cygpath -u "${SYSTEMROOT:-C:/Windows}")/System32/OpenSSH:/mingw64/bin:/usr/bin:$PATH:$(/usr/bin/cygpath -u "${PROGRAMFILES:-${ProgramFiles:-C:/Program Files}}")/nodejs"; export PATH; ';
async function findShell() {
  if (!WINDOWS) return { bin: "sh", git: false };
  const uname = (bin) => exec(bin, ["-c", "uname -s"], { timeout: 30000 }).then((r) => r.stdout ?? "", () => "");
  if (/Linux/.test(await uname("sh"))) return { bin: "sh", git: false };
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
async function unix() {
  if (!probe) probe = findShell();
  const found = await probe;
  if (!found) probe = null;
  return found;
}
const sh = async (line, args = [], timeout = 120000) => {
  const s = await unix();
  if (!s) throw new Error("No Unix tools here: install Git for Windows (or WSL2), see the welcome's setup.");
  return exec(s.bin, ["-c", (s.git ? GIT_PATH : "") + line, "sh", ...args], { timeout });
};
const nameOf = (s) => String(s ?? "").toLowerCase().replace(/^.*@/, "").replace(/\.hattr$/, "").split(/[./:]/)[0]
  .replace(/[^a-z0-9-]/g, "-").replace(/^-+|-+$/g, "").slice(0, 31);
const escape = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// A path the system's picker gave: on Windows a C:\ one, for WSL a /mnt/c one
// (Git for Windows' bash takes it as it is).
const GUEST = `guest() { case "$1" in [A-Za-z]:*|\\\\*) if command -v wslpath >/dev/null 2>&1; then wslpath -u "$1"; else printf '%s' "$1"; fi ;; *) printf '%s' "$1" ;; esac; }; `;
const guest = (v) => `$(guest "${v}")`;

// Where hattr-link is (in Git for Windows' bash, the Windows hattr-link.exe beside
// WSL's Linux one), and the --via line that reaches NAME with it.
const LINK = 'x=; case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) x=.exe ;; esac; b=$(command -v hattr-link$x || true); [ -n "$b" ] || b="$1/target/release/hattr-link$x"; [ -x "$b" ] || { echo "hattr-link not found: run scripts/install-hattr-macos" >&2; exit 1; }';
// herdr-core on Windows splits a --via line itself, with no shell: a quoted
// Windows path, and no env (the link finds its home as hc's own environment says).
const VIA_WINDOWS = `${LINK}; printf '"%s" %s' "$(cygpath -w "$b")" "$2"`;
async function viaFor(name) {
  const git = (await unix())?.git;
  const r = await sh(git ? VIA_WINDOWS : `${LINK}; printf '%s' "\${HATTR_LINK_HOME:+env HATTR_LINK_HOME=$HATTR_LINK_HOME }$b ${name}"`, git ? [repo(), name] : [repo()]);
  if (r.code !== 0) throw new Error((r.stderr || "hattr-link not found").trim());
  return r.stdout.trim();
}
const repo = () => updates().hattr?.files ?? updates().hattr?.repo ?? ""; // the repo, or the release bundle's copy

export class Cloud {
  // frame: { hold(busy) keeps the dialog open while it works, close() }
  constructor(notify, hosts, frame = {}) {
    this.notify = notify;
    this.hosts = hosts; // () => ssh config hosts
    this.frame = frame;
    this.saved = null; // where the .hattr file was saved
    this.copied = false;
    this.file = null;
    this.state = null; // null | "working" | "done" | error text
    this.step = "";
    this.result = null; // { name, file, pass }
    this.accounts = null; // [[id, name]] when the login sees several
    this.account = shared("hattr.setup")?.account ?? null; // chosen in the welcome
    this.login = null; // null | "asking" | "done" | error
    this.focus = null;
    this.input = (id, placeholder, masked) => {
      const s = InputState.new({ placeholder });
      if (masked) s.set_masked(true);
      s.on("change", () => this.notify());
      s.on("focus", () => { this.focus = id; this.notify(); });
      s.on("blur", () => { if (this.focus === id) this.focus = null; this.notify(); });
      return s;
    };
    this.nameInput = this.input("name", "name in Hattr");
    this.passInput = this.input("pass", "XXXX-XXXX-XXXX-XXXX", true);
    this.sshInput = this.input("ssh", "user@host or a Host from ~/.ssh/config");
  }

  reset() { this.state = null; this.step = ""; this.result = null; this.accounts = null; this.saved = null; this.copied = false; }

  busy(on) { this.frame.hold?.(on); }

  // A name already in Hattr: say so before doing anything.
  async taken(name) {
    const r = await hc(["machine", "ls", "--json"]).catch(() => null);
    let names = [];
    try { names = (JSON.parse(r?.stdout ?? "").machines ?? []).map((m) => m.name); } catch {}
    return names.includes(name);
  }

  // Finished: say it in a notification and go back to where the person was.
  // A server set up from zero goes on to what its agents need (server-tools).
  finish(name, ready) {
    toast({ title: `${name} is added`, body: "Reached through Cloudflare, with no open port.", level: "success" });
    this.frame.close?.();
    if (ready) this.frame.next?.(name);
  }

  async saveFile() {
    const r = this.result;
    if (!r?.file) return;
    const dir = await pickFolder({ prompt: "Save here" }).catch(() => null);
    if (!dir) return;
    const out = `${dir}${dir.includes("\\") ? "\\" : "/"}${r.file.split("/").pop()}`;
    const c = await sh(`${GUEST}cp "$1" "${guest("$2")}"`, [r.file, out]).catch(() => null);
    this.saved = c?.code === 0 ? out : null;
    if (!this.saved) this.state = `Couldn't save it in ${dir}`;
    this.notify();
  }

  // A .hattr file ---------------------------------------------------------

  async pick() {
    const files = await pickFiles({ prompt: "Use" });
    if (!files?.length) return;
    this.file = files[0];
    this.reset();
    if (!this.nameInput.value()) this.nameInput.set_value(nameOf(this.file.split(/[\\/]/).pop()));
    this.passInput.focus();
    this.notify();
  }

  async addFromFile() {
    const name = nameOf(this.nameInput.value());
    const pass = this.passInput.value().trim();
    if (!this.file || !name || !pass || this.state === "working") return;
    if (await this.taken(name)) { this.state = `"${name}" is already a machine here: pick another name.`; this.notify(); return; }
    this.state = "working"; this.step = "Opening the file"; this.notify();
    this.busy(true);
    try {
      const r = await sh(`${GUEST}${LINK}; HATTR_PASSPHRASE="$2" "$b" import "${guest("$3")}" --name "$4"`, [repo(), pass, this.file, name]);
      if (r.code !== 0) throw new Error((r.stderr || r.stdout).replace(/^hattr-link: /, "").trim() || "couldn't open it");
      this.step = "Checking the way there";
      this.notify();
      const test = await sh(`${LINK}; "$b" test "$2"`, [repo(), name], 60000);
      if (test.code !== 0) throw new Error(`The server doesn't answer: ${(test.stderr || test.stdout).trim()}`);
      await this.addMachine(name);
      this.busy(false);
      this.finish(name);
      return;
    } catch (e) {
      this.state = String(e?.message ?? e);
    }
    this.busy(false);
    this.notify();
  }

  async addMachine(name) {
    this.step = `Adding ${name} (copies herdr-core there if needed)`;
    this.notify();
    const r = await hc(["machine", "add", "--via", await viaFor(name), "--name", name, "--install", "--json"]);
    if (r.code !== 0) {
      let why = (r.stderr || r.stdout).trim();
      try { why = JSON.parse(r.stdout || r.stderr).error?.message ?? why; } catch {}
      throw new Error(why || "hc machine add failed");
    }
  }

  // A new server ----------------------------------------------------------

  async cloudflareLogin() {
    this.login = "asking"; this.notify();
    const r = await sh(`${WRANGLER} login`, [], 300000);
    this.login = r.code === 0 ? "done" : (r.stderr || r.stdout || "login failed").trim().split("\n").pop();
    if (r.code === 0 && this.state && this.state !== "working") this.state = null;
    this.notify();
  }

  async setUp(cx) {
    const target = this.sshInput.value().trim();
    const name = nameOf(this.nameInput.value() || target);
    if (!target || !name || this.state === "working") return;
    if (!repo()) { this.state = "This build doesn't know its source folder: install Hattr with scripts/install-hattr-macos."; this.notify(); return; }
    if (await this.taken(name)) { this.state = `"${name}" is already a machine here: pick another name, or remove it in Settings › Machines first.`; this.notify(); return; }
    const shell = await unix();
    if (!shell) { this.state = "Setting up a server needs Unix tools: install Git for Windows and Node (Hattr's welcome can), or use WSL2."; this.notify(); return; }
    // Git for Windows: C:/ paths, which this app reads too, and hattr-link.exe's
    // home (the profile folder's, as hc's --via line finds it).
    const git = shell.git;
    this.state = "working"; this.step = "Starting"; this.result = null; this.notify();
    this.busy(true);
    const linkHome = git
      ? (await sh('cygpath -m "${HATTR_LINK_HOME:-${USERPROFILE:-$HOME}/.config/hattr-link}"')).stdout.trim()
      : (await sh('printf %s "${HATTR_LINK_HOME:-$HOME/.config/hattr-link}"')).stdout;
    const log = `${linkHome}/.setup-${name}.log`;
    const ssh = `ssh -o BatchMode=yes -o ConnectTimeout=15 ${target.replace(/[^A-Za-z0-9_@.:%+=,/-]/g, "")}`;
    const args = ["add", name, "--ssh", ssh, "--hc", "hc", "--out", linkHome];
    if (this.account) args.push("--account", this.account);
    // There hc isn't on bash's PATH: the machine is added from here, below.
    if (git) args.push("--no-add");
    const quoted = args.map((a) => `'${a.replace(/'/g, `'\\''`)}'`).join(" ");
    let r = null;
    sh(`mkdir -p "$3" && cd "$1" && ${git ? "bash " : ""}scripts/hattr-server ${quoted} 2>"$2"`, [repo(), log, linkHome], 1800000)
      .then((x) => { r = x; }, (e) => { r = { code: 1, stdout: "", stderr: String(e) }; });
    // Progress: the script's lines on stderr, read while it runs.
    while (!r) {
      await cx.sleep(1000);
      const text = await readTextFile(log).catch(() => null);
      const last = (text ?? "").split("\n").map((l) => l.replace(/\x1b\[[0-9;]*m/g, "")).filter((l) => l.startsWith("›")).pop();
      if (last && !r) { this.step = last.slice(1).trim(); this.notify(); }
    }
    let added = null;
    if (r.code === 0 && git) added = await this.addMachine(name).then(() => null, (e) => String(e?.message ?? e));
    this.busy(false);
    const err = ((await readTextFile(log).catch(() => "")) ?? "").replace(/\x1b\[[0-9;]*m/g, "");
    if (r.code === 0 && added) {
      this.state = `${name} is set up, but adding it here failed: ${added}. Set it up again to retry.`;
    } else if (r.code === 0) {
      const pass = (r.stdout.match(/passphrase:\s*(\S+)/) ?? [])[1];
      const file = (r.stdout.match(/another Mac:\s*(.+)/) ?? [])[1]?.trim();
      this.state = "done";
      this.result = { name, pass, file, server: true };
    } else {
      let reason = err.split("\n").filter((l) => l.startsWith("hattr-server:")).pop()?.replace("hattr-server: ", "") ?? (err.trim().split("\n").pop() || "setup failed");
      try { reason = JSON.parse(reason.slice(reason.indexOf("{"))).error?.message ?? reason; } catch {}
      const ids = [...err.matchAll(/│\s*([^│\n]+?)\s*│\s*([0-9a-f]{32})\s*│/g)].map((m) => [m[2], m[1]]);
      if (/several accounts/.test(reason) && ids.length) { this.accounts = ids; this.state = "Your Cloudflare login sees several accounts: pick one."; }
      else if (/not logged in/.test(reason)) this.state = "login";
      else this.state = reason;
    }
    this.notify();
  }

  // Rendering -------------------------------------------------------------

  field(t, label, state, id) {
    return v_flex().gap(4)
      .child(div().text_size(11.5).text_color(t.dim).child(label))
      .child(Input.new(state).h(34).px(10).rounded(8).border_1().border_color(this.focus === id ? t.accent : t.input)
        .bg(t.background).text_size(13).text_color(t.foreground));
  }

  button(t, id, text, primary, action, off) {
    return h_flex().id(id).h(32).px(14).items_center().rounded(8).flex_none()
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium()
      .when(Boolean(off), (el) => el.opacity(0.4))
      .when(!off, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(action))
      .child(text);
  }

  status(t) {
    if (this.state === "working") return h_flex().gap(8).items_center().pt(12)
      .child(svg(I("spinner")).size(12).text_color(t.working).spin(900))
      .child(div().flex_1().min_w(0).text_size(12.5).text_color(t.muted).child(this.step || "Working…"));
    if (this.state === "login") return v_flex().gap(8).pt(12)
      .child(div().text_size(12.5).text_color(t.muted).child("Hattr needs to use your Cloudflare account once: a page opens in the browser, allow it there and come back."))
      .child(h_flex().gap(8).items_center()
        .child(this.button(t, "mc-cf-login", this.login === "asking" ? "Waiting for the browser…" : "Log in to Cloudflare", true, (_e, cx) => cx.spawn(async () => this.cloudflareLogin()), this.login === "asking"))
        .when(typeof this.login === "string" && !["asking", "done"].includes(this.login), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.login))));
    if (this.state === "done" && this.result) {
      const r = this.result;
      const box = v_flex().gap(6).pt(12)
        .child(h_flex().gap(6).items_center().text_size(12.8).text_color(t.ansi2).child(svg(I("circle-check")).size(13))
          .child(`${r.name} is added: reached through Cloudflare, with no open port.`));
      if (r.pass) box.child(div().pt(4).text_size(12.5).line_height("18px").text_color(t.muted)
        .child("To use it on another Mac too, save its .hattr file and copy the passphrase. Send them separately (the file by mail, the passphrase by message, say)."))
        .child(h_flex().gap(8).items_center()
          .when(Boolean(r.file), (el) => el.child(this.button(t, "mc-save", this.saved ? "Saved" : "Save .hattr file…", false, (_e, cx) => cx.spawn(async () => this.saveFile()))))
          .child(this.button(t, "mc-copy", this.copied ? "Copied" : "Copy passphrase", false, (_e, cx) => { cx.write_to_clipboard(r.pass); this.copied = true; this.notify(); })))
        .when(Boolean(this.saved), (el) => el.child(div().text_size(11.5).text_color(t.dim).truncate().child(`Saved to ${this.saved}`)));
      return box;
    }
    if (this.state) return div().pt(12).text_size(12.5).text_color(t.blocked)
      .child(TextView.html("mc-error", `<span>${escape(this.state)}</span>`).selectable(true));
    return null;
  }

  renderFile(t) {
    const ready = this.file && nameOf(this.nameInput.value()) && this.passInput.value().trim() && this.state !== "working";
    return v_flex().gap(12)
      .child(div().text_size(12.8).line_height("19px").text_color(t.muted)
        .child("A server set up with hattr-gate gives a .hattr file and a passphrase. Hattr reaches it through Cloudflare: nothing on it is open to the internet."))
      .child(h_flex().gap(10).items_center()
        .child(this.button(t, "mc-pick", this.file ? "Choose another" : "Choose .hattr file", !this.file, (_e, cx) => cx.spawn(async () => this.pick())))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(this.file ? t.foreground : t.dim).child(this.file ?? "No file chosen")))
      .when(Boolean(this.file), (el) => el
        .child(h_flex().gap(10)
          .child(div().flex_1().child(this.field(t, "Passphrase", this.passInput, "pass")))
          .child(div().w(170).child(this.field(t, "Name here", this.nameInput, "name"))))
        .child(h_flex().child(div().flex_1()).child(this.button(t, "mc-add-file", "Add machine", true, (_e, cx) => cx.spawn(async () => this.addFromFile()), !ready))))
      .child(this.status(t) ?? div());
  }

  renderServer(t) {
    const target = this.sshInput.value().trim();
    const ready = target && this.state !== "working";
    const hosts = (this.hosts() ?? []).slice(0, 8);
    return v_flex().gap(12)
      .child(div().text_size(12.8).line_height("19px").text_color(t.muted)
        .child("Hattr sets a server up from zero, on your own Cloudflare account (the free plan is enough, no domain needed). It uses ssh once to install hattr-gate and cloudflared there, without root. Afterwards the server needs no open port: you can close ssh too."))
      .child(this.field(t, "How ssh reaches it, this once", this.sshInput, "ssh"))
      .when(hosts.length > 0 && !target, (el) => el.child(h_flex().flex_wrap().gap(6)
        .children(hosts.map((h) => div().id(`mc-host-${h.alias}`).px(8).py(3).rounded(6).bg(t.raised).border_1().border_color(t.border)
          .text_size(12).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
          .on_click(() => { this.sshInput.set_value(h.alias); if (!this.nameInput.value()) this.nameInput.set_value(nameOf(h.alias)); this.notify(); })
          .child(h.alias)))))
      .child(h_flex().gap(10).items_end()
        .child(div().w(170).child(this.field(t, "Name here", this.nameInput, "name")))
        .child(div().flex_1())
        .child(this.state === "done"
          ? this.button(t, "mc-done", "Next: tools for it", true, () => this.finish(this.result?.name ?? "", true))
          : this.button(t, "mc-setup", "Set it up", true, (_e, cx) => cx.spawn(async (cx) => this.setUp(cx)), !ready)))
      .when(Boolean(this.accounts), (el) => el.child(v_flex().gap(4)
        .children(this.accounts.map(([id, label]) => h_flex().id(`mc-acct-${id}`).h(30).px(10).gap(8).items_center().rounded(7)
          .cursor_pointer().hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => { this.account = id; this.accounts = null; cx.spawn(async (cx) => this.setUp(cx)); })
          .child(div().text_color(t.muted).child("○"))
          .child(div().flex_1().text_size(12.8).text_color(t.foreground).child(label))
          .child(div().text_size(11).text_color(t.dim).child(id.slice(0, 8)))))))
      .child(this.status(t) ?? div())
      .when(this.state === "working", (el) => el.child(div().text_size(11.5).text_color(t.dim)
        .child("Takes 1–3 minutes the first time (it builds hattr-gate for the server). This window stays open until it's done.")));
  }
}
