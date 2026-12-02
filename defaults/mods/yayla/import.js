// HATTR: "Import from Herdr" (yayla mod, part "import"). Same as
// scripts/hattr-import-herdr. Reads Herdr and never writes to it:
//   machines      HC_SESSION=default hc machine ls --json
//   local spaces  the "herdr-app" doc in that core (doc.get); names from a
//                 running Herdr (`Herdr ls`), since the doc leaves most empty
// Writes to HATTR only: the same machines in its core, the local spaces again
// (same folder, name, tabs, panes; running programs don't move), and with
// "one yayla per machine" a yayla for each machine. Remote spaces need
// nothing: HATTR reaches the same core on each machine and sees them.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { exec, hc, home, run, yaylas } from "herdr";

const FROM = "default";
const CLEAN = "env -u XDG_STATE_HOME -u HERDR_APP_HOME -u HERDR_APP_ID";
const q = s => `'${String(s).replace(/'/g, `'\\''`)}'`;
const sh = line => exec("sh", ["-c", line], { timeout: 30000 });
const rpc = (session, method, params) =>
  `printf '%s\\n' ${q(JSON.stringify({ jsonrpc: "2.0", id: 0, method: "hello", params: {} }))} ${q(JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }))}`
  + ` | ${session ? `${CLEAN} HC_SESSION=${session}` : ""} hc connect`;

async function docSpaces(session) {
  const r = await sh(rpc(session, "doc.get", { name: "herdr-app" }));
  for (const line of (r.stdout ?? "").split("\n")) {
    try {
      const m = JSON.parse(line);
      if (m.id === 1) return m.result?.value?.spaces ?? [];
    } catch {}
  }
  return [];
}

// How many terminals sit side by side ("row") or stacked: the splits to make.
const splits = root => Array((root?.children?.length ?? 1) - 1).fill(root?.type === "row" ? "right" : "down");

export class Importer {
  constructor(notify, cx) {
    this.notify = notify;
    this.state = "loading"; // loading | ready | working | done | failed
    this.byMachine = true;
    this.log = [];
    cx.spawn(async () => this.load());
  }

  async load() {
    try {
      // This app must have its own core session: in Herdr's, importing would
      // write into Herdr.
      const own = (await sh('printf %s "$HC_SESSION"')).stdout ?? "";
      if (!own || own === FROM) {
        this.state = "failed";
        this.error = `This app runs on Herdr's core session (${own || "default"}): open HATTR from its app or \`hattr-app\`, then import.`;
        this.notify();
        return;
      }
      const [theirs, ours, herdrSpaces, mine, names] = await Promise.all([
        sh(`${CLEAN} HC_SESSION=${FROM} hc machine ls --json`),
        hc(["machine", "ls", "--json"]),
        docSpaces(FROM),
        docSpaces(null),
        sh(`env -u HC_SESSION ${CLEAN.slice(4)} ${q(`${home()}/Applications/Herdr.app/Contents/MacOS/Herdr`)} ls`),
      ]);
      const list = r => { try { const d = JSON.parse(r.stdout); return (Array.isArray(d) ? d : d.machines ?? []).filter(m => !m.temporary); } catch { return []; } };
      const have = new Set(list(ours).map(m => m.name));
      this.machines = list(theirs).map(m => ({ ...m, add: !have.has(m.name) }));
      let named = {};
      try { named = Object.fromEntries((JSON.parse(names.stdout).spaces ?? []).map(s => [s.id, s.name])); } catch {}
      const here = new Set(mine.map(s => JSON.stringify([s.folder ?? null, s.name ?? ""])));
      this.spaces = herdrSpaces.filter(s => !s.machine).map(s => {
        const name = s.name || named[s.id] || "";
        return { ...s, name, add: !here.has(JSON.stringify([s.folder ?? null, name])) };
      });
      this.state = this.machines.length || this.spaces.length ? "ready" : "failed";
      if (this.state === "failed") this.error = "Found no Herdr on this Mac (no machines, no spaces).";
    } catch (e) {
      this.state = "failed";
      this.error = String(e?.message ?? e);
    }
    this.notify();
  }

  async apply(cx) {
    this.state = "working";
    this.notify();
    try {
      for (const m of this.machines.filter(m => m.add)) {
        const args = ["machine", "add"];
        if (m.via) args.push("--via", m.via, "--name", m.name);
        else if (m.target && m.target !== m.name) args.push("--name", m.name);
        if (m.session) args.push("--session", m.session);
        if (!m.via) args.push(m.target || m.name);
        const r = await hc(args);
        this.log.push(r.code === 0 ? `+ ${m.name}` : `✗ ${m.name}: ${(r.stderr || r.stdout).trim()}`);
        this.notify();
      }
      for (const s of this.spaces.filter(s => s.add)) {
        (s.tabs ?? []).forEach((tab, i) => {
          const folder = s.folder || home();
          if (i === 0) run("space.new", { folder, name: s.name, tab: tab.name || "", machine: "", focus: true });
          else run("tab.new", { folder, name: tab.name || "", focus: true });
          for (const direction of splits(tab.root)) run("pane.split", { direction });
        });
        this.log.push(`+ ${s.name || s.folder}`);
      }
      if (this.byMachine) {
        // Machines just added join the shown yayla; give each its own.
        await cx.sleep(1500);
        const book = yaylas();
        const main = book.find(y => y.default);
        for (const m of this.machines) {
          const label = [...m.name].slice(0, 10).join("");
          if (book.length >= 10) break;
          if (!book.some(y => y.name === label)) {
            run("yayla.new", { name: label, focus: false });
            book.push({ name: label });
          }
        }
        await cx.sleep(500);
        for (const m of this.machines) {
          const y = yaylas().find(y => y.name === [...m.name].slice(0, 10).join(""));
          if (!y || y.default) continue;
          run("yayla.edit", { id: y.id, local: false });
          run("yayla.machine", { id: y.id, machine: m.name, shown: true });
          if (main) run("yayla.machine", { id: main.id, machine: m.name, shown: false });
          this.log.push(`+ yayla ${y.name}`);
        }
      }
      this.state = "done";
    } catch (e) {
      this.state = "failed";
      this.error = String(e?.message ?? e);
    }
    this.notify();
  }

  render(t, close) {
    const row = (icon, name, note, on) => h_flex().h(30).gap(8).items_center()
      .child(svg(`mods/workspace-chrome/${icon}.svg`).size(14).text_color(t.muted))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(on ? t.foreground : t.dim).child(name))
      .child(div().text_size(11.5).text_color(on ? t.accent : t.dim).child(note));
    const button = (id, text, primary, action) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium()
      .cursor_pointer().hover(s => s.opacity(0.88)).on_click(action).child(text);
    const section = text => div().pt(14).pb(4).text_size(11.5).text_color(t.dim).child(text);
    const body = v_flex();
    if (this.state === "loading") body.child(div().py(20).text_size(12.5).text_color(t.muted).child("Reading Herdr…"));
    else if (this.state === "failed") body.child(div().py(12).text_size(12.5).text_color(t.blocked).child(this.error ?? "Failed"));
    else if (this.state === "ready") {
      body.child(div().text_size(12.5).text_color(t.muted).line_height("19px")
        .child("Herdr stays as it is: nothing is written to it. Remote spaces come by themselves (same core on each machine). Local spaces open again in their folders; programs running in them stay in Herdr."))
        .child(section("Machines"))
        .children(this.machines.map(m => row("server", m.name, m.add ? "add" : "already here", m.add)))
        .child(section("Spaces on this Mac"))
        .children(this.spaces.map(s => row("folder", s.name || s.folder, s.add ? "open again" : "already here", s.add)))
        .child(h_flex().id("yi-by-machine").pt(14).gap(8).items_center().cursor_pointer()
          .on_click((_e, cx) => { this.byMachine = !this.byMachine; cx.notify(); })
          .child(h_flex().size(16).items_center().justify_center().rounded(4).border_1()
            .border_color(this.byMachine ? t.accent : t.input).bg(this.byMachine ? t.accent : t.background)
            .text_size(11).font_bold().text_color(t.accent_foreground).child(this.byMachine ? "✓" : ""))
          .child(div().text_size(12.5).child("One yayla per machine (this Mac stays in the first)")));
    } else {
      body.children(this.log.map(l => div().text_size(12).text_color(t.muted).child(l)))
        .when(this.state === "working", el => el.child(div().pt(6).text_size(12.5).text_color(t.muted).child("Importing…")))
        .when(this.state === "done", el => el.child(div().pt(8).text_size(12.5).text_color(t.foreground).child("Done. Click a yayla's name to give it a color and an icon.")));
    }
    const nothing = this.state === "ready" && !this.machines.some(m => m.add) && !this.spaces.some(s => s.add) && !this.byMachine;
    return v_flex().w_full().p(18).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().child("Import from Herdr"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().pt(10).child(body))
      .child(h_flex().pt(18).gap(8).items_center().child(div().flex_1())
        .child(button("yim-close", this.state === "done" ? "Close" : "Cancel", this.state === "done", close))
        .when(this.state === "ready" && !nothing, el => el.child(button("yim-go", "Import", true, (_e, cx) => cx.spawn(async cx => this.apply(cx))))));
  }
}
