// HATTR: Hattr's additions to Settings, kept apart from Herdr's pages so
// upstream merges stay small: a yayla's own settings, how a machine is
// reached, Hattr's own updates row, and the About page.

import { div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome, exec, run, updates, yaylas } from "herdr";
import { MONO } from "./ui.js";

// Only Look, Keyboard and Alerts have a yayla's own settings.
export const SCOPED = ["look", "keyboard", "alerts"];

const REPO = "https://github.com/Cityberry/hattr";

export const hattrSettings = {
  // The About section: which Hattr this is, and where it comes from.
  about(t) {
    const h = updates().hattr ?? {};
    const version = !h.version ? null : `Version ${h.version}${h.commit ? ` \u00b7 ${h.commit}` : " (dev build)"}`;
    const name = h_flex().gap(10).items_center()
      .child(div().id("st-about-logo").flex_none()
        .on_click((_e, cx) => { this.logoClicks = (this.logoClicks ?? 0) + 1; cx.notify(); })
        .child(image("frame/welcome/herdr.png").size(40).rounded(9)))
      .child(v_flex().gap(2)
        .child(div().text_size(15).font_semibold().child("Hattr"))
        .when(Boolean(version), (el) => el.child(div().font_family(MONO).text_size(11.5).font_normal().text_color(t.dim).child(version)))
        .child(div().text_size(11.5).font_normal().text_color(t.muted).child("Made with Claude, proudly. \ud83e\udde1")));
    const actions = h_flex().max_w_full().flex_wrap().gap(8)
      .child(this.button(t, "st-about-whats-new", "What's new", () => run("app.whats_new")))
      // On the Updates page, where the result shows.
      .child(this.button(t, "st-about-check", "Check for updates", (_e, cx) => {
        this.selectSection("updates", cx);
        this.asked = Date.now();
        run("app.check_updates");
        this.followUpdateCheck(cx);
      }));
    const link = (id, title, about, url) => this.row(t, title, about,
      this.button(t, id, "Open", (_e, cx) => cx.open_url(url)));
    return v_flex().w_full().gap(20)
      .child(this.card(t, [this.row(t, name, null, actions)]))
      .when((this.logoClicks ?? 0) >= 5, (el) => el.child(div().id("st-about-psst").px(2)
        .text_size(12.5).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => cx.open_url("https://github.com/mervancanturk/hastr"))
        .child("Psst\u2026 Hastr is coming.")))
      .child(this.group(t, "Credits", [
        link("st-about-herdr", "Hattr is a fork of Herdr", "Built on Herdr (Apache-2.0).", "https://github.com/herdrdev/herdr-app"),
        link("st-about-cityberry", "Cityberry", "Cityberry built Hattr for its own daily work and opens it to everyone. It's free to use.", "https://github.com/Cityberry"),
        link("st-about-author", "Forked by CTK \u00b7 @mervancanturk", null, "https://github.com/mervancanturk"),
        link("st-about-repo", "Hattr", "Source code on GitHub.", REPO),
      ], "Hattr is an independent side project, not made by, endorsed by or affiliated with the Herdr team or Anthropic. It comes as is, without warranty of any kind, under Apache-2.0."))
      .child(this.group(t, "Legal", [
        link("st-about-license", "License", "The license Hattr is released under.", `${REPO}/blob/main/LICENSE`),
        link("st-about-notices", "Third-party notices", "Licenses of the software and fonts Hattr includes.", `${REPO}/blob/main/THIRD-PARTY-NOTICES`),
      ]));
  },

  // "all" edits settings.json; a yayla id edits that yayla's own settings
  // (yaylas/<id>.json), which win over settings.json key by key.
  file() {
    // Only the shown yayla's, and only on the sections that have them.
    if (!SCOPED.includes(this.section) || (this.scope ?? "all") === "all" || this.scope !== this.scopeYayla()?.id) this.scope = "all";
    return this.scope === "all" ? `${appHome()}/settings.json` : `${appHome()}/yaylas/${this.scope}.json`;
  },

  // The yayla shown in this window, when there are several.
  scopeYayla() {
    const list = yaylas();
    return list.length > 1 ? list.find((y) => y.current) ?? null : null;
  },

  setScope(scope, cx) {
    this.scope = scope;
    this.picking = null;
    cx.spawn(async (cx) => { await this.load(); cx.notify(); });
    cx.notify();
  },

  // Above Look, Keyboard and Alerts: whose settings these are.
  scopeBar(t, cx) {
    const y = this.scopeYayla();
    if (!y) return null;
    if ((this.scope ?? "all") !== "all" && this.scope !== y.id) this.setScope("all", cx);
    const scope = this.scope ?? "all";
    const pill = (id, label, color, on) => h_flex().id(`st-scope-${id}`).h(26).px(10).gap(6).items_center().rounded(7)
      .cursor_pointer().text_size(12.5)
      .when(on, (el) => el.bg(t.control).border_1().border_color(color ?? t.border).text_color(t.foreground))
      .when(!on, (el) => el.text_color(t.muted).hover((s) => s.text_color(t.foreground)))
      .on_click((_e, cx) => this.setScope(id, cx))
      .when(Boolean(color), (el) => el.child(div().size(8).rounded_full().bg(color)))
      .child(label);
    const own = Object.keys(this.own ?? {}).length;
    return v_flex().gap(6).pb(14).border_b(1).border_color(t.subtleBorder)
      .child(h_flex().gap(4).items_center()
        .child(div().text_size(12).text_color(t.dim).mr(6).child("Settings for"))
        .child(pill("all", "All yaylas", null, scope === "all"))
        .child(pill(y.id, y.name, y.color, scope === y.id)))
      .child(div().text_size(11.5).text_color(t.dim).child(scope === "all"
        ? "Every yayla uses these, except what a yayla sets for itself."
        : own
          ? `${own} setting${own === 1 ? "" : "s"} only for ${y.name}; the rest come from All yaylas.`
          : `Change anything here and it applies only in ${y.name}.`))
      .when(scope !== "all" && own > 0, (el) => el.child(h_flex().child(
        this.button(t, "st-scope-reset", `Use All yaylas' settings in ${y.name}`, (_e, cx) => this.change((p) => {
          for (const k of Object.keys(this.own)) p[k] = this.base[k];
        }, cx)))));
  },

  // Above the page: the yayla scope, or a note on the machines page.
  hattrBanner(t, cx) {
    if (SCOPED.includes(this.section)) return this.scopeBar(t, cx);
    if (this.section === "machines" && yaylas().length > 1) return div().text_size(11.5).text_color(t.dim)
      .child("Machines are shared by every yayla. Which ones a yayla shows: click its name in the tab bar.");
    return null;
  },

  // How a machine is reached; through a hattr-gate is a Hattr core.
  reach(m) {
    const link = /(^|\/|\s)hattr-link\s+(\S+)\s*$/.exec(m.target ?? "");
    return link ? `Hattr core · Cloudflare (${link[2]})` : m.via ? `via ${m.target}` : `ssh ${m.target ?? ""}`;
  },

  // Built from its own repo: "Check now" fetches GitHub (Hattr's commits, and
  // Herdr's upstream ones to sync later); "Update" pulls and builds with
  // scripts/install-hattr-macos, then a restart switches. A release
  // (scripts/get-hattr) updates itself from Hattr's GitHub releases: `release`
  // is Herdr's own row's text and buttons for that.
  hattrUpdates(t, u, release) {
    const h = u.hattr ?? {};
    const primary = (id, label, f) => this.button(t, id, label, f, "primary");
    const st = this.hattr ?? (this.hattr = { state: "idle" });
    const shell = (line, timeout = 60000) => exec("/bin/sh", ["-c",
      `export PATH="$HOME/.cargo/bin:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"; cd "$HATTR_REPO_DIR" && ${line}`.replace("$HATTR_REPO_DIR", h.repo ?? "")], { timeout });
    const check = (cx) => {
      st.state = "checking";
      st.error = null;
      cx.notify();
      cx.spawn(async (cx) => {
        try {
          const r = await shell(`git fetch -q origin && git fetch -q upstream; echo "$(git rev-list --count ${h.commit}..origin/main) $(git rev-list --count ${h.commit}..upstream/master 2>/dev/null || echo 0)"`);
          if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || "git failed");
          const [mine, herdr] = r.stdout.trim().split(/\s+/).map(Number);
          Object.assign(st, { state: "checked", mine, herdr, at: Date.now() });
        } catch (e) { Object.assign(st, { state: "failed", error: String(e?.message ?? e) }); }
        cx.notify();
      });
    };
    const update = (cx) => {
      st.state = "building";
      cx.notify();
      cx.spawn(async (cx) => {
        try {
          const r = await shell("git pull -q --ff-only origin main && scripts/install-hattr-macos 2>&1 | tail -3", 600000);
          if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").pop() || "the build failed");
          st.state = "built";
        } catch (e) { Object.assign(st, { state: "failed", error: String(e?.message ?? e) }); }
        cx.notify();
      });
    };
    const version = (label, value) => h_flex().items_center().gap(6).child(label)
      .when(Boolean(value), el => el.child(div().font_family(MONO).text_size(12).text_color(t.dim).child(value)));
    const built = version("Hattr", h.commit ? `${h.version} · ${h.commit}` : h.version ? `${h.version} (dev build)` : null);
    const [text, actions] = h.release ? release
      : !h.repo
      ? ["A dev build: it updates with scripts/hattr-dev.", []]
      : st.state === "checking" ? ["Checking GitHub\u2026", []]
      : st.state === "building" ? ["Pulling and building\u2026 about two minutes. Your terminals keep running.", []]
      : st.state === "built" ? ["The new Hattr is built. Restart to switch; your terminals keep running.", [primary("st-hattr-restart", "Restart Hattr", () => run("app.restart"))]]
      : st.state === "failed" ? [`Couldn't update: ${st.error}`, [this.button(t, "st-hattr-check", "Try again", (_e, cx) => check(cx))]]
      : st.state === "checked" && st.mine > 0
        ? [`${st.mine} new commit${st.mine === 1 ? "" : "s"} on GitHub.`, [primary("st-hattr-update", "Update", (_e, cx) => update(cx))]]
        : st.state === "checked" ? ["Up to date with GitHub.", [this.button(t, "st-hattr-check", "Check now", (_e, cx) => check(cx))]]
        : ["Built from your repo. Check GitHub for new commits.", [this.button(t, "st-hattr-check", "Check now", (_e, cx) => check(cx))]];
    const herdr = h.release ? `Built on Herdr ${u.app.version}.`
      : st.state === "checked" && st.herdr > 0
      ? `Herdr has ${st.herdr} new commit${st.herdr === 1 ? "" : "s"} since this build: ask your agent to bring them into Hattr.`
      : `Built on Herdr ${u.app.version}.`;
    return this.group(t, "Hattr", [
      this.row(t, built, text, h_flex().max_w_full().flex_wrap().gap(8)
        .child(this.button(t, "st-whats-new", "What's new", () => run("app.whats_new")))
        .children(actions.filter(Boolean))),
    ], herdr);
  },
};
