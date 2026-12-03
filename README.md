<p align="center">
  <img src="assets/icons/hattr-icon.png" width="128" alt="Hattr icon: yayla ridges under a night sky">
</p>

<h1 align="center">Hattr</h1>

<p align="center">
  <a href="https://claude.com/claude-code"><img src="https://img.shields.io/badge/Made%20with-Claude%20Code-D97757?logo=claude&logoColor=white" alt="Made with Claude Code"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-3f74d9" alt="License: Apache-2.0"></a>
  <img src="https://img.shields.io/badge/platform-macOS-2f8f55" alt="Platform: macOS">
  <img src="https://img.shields.io/badge/based%20on-Herdr-c8653a" alt="Based on Herdr">
</p>

<p align="center"><b>Terminals and coding agents, in separate worlds.</b><br>
Made with Claude, proudly. 🧡</p>

Hattr is a desktop app for terminals and coding agents, built on
[Herdr](https://github.com/herdrdev/herdr-app). It adds **yaylas**: separate
worlds in one window, each with its own spaces, machines, color, icon and
settings.

[Cityberry](https://github.com/Cityberry) built Hattr for its own daily work
and opens it to everyone. It's free to use.

> [!NOTE]
> **Disclaimer.** Hattr is a side project, built with
> [Claude Code](https://claude.com/claude-code). It is independent: not made
> by, endorsed by or affiliated with the Herdr team or Anthropic. "Herdr" and
> "Claude" are names of their owners. Hattr comes as is, without warranty of
> any kind (see [LICENSE](LICENSE)). It runs real programs on your machines:
> read what an agent does before you let it.

> [!TIP]
> **A note from Claude.** Hi, I'm Claude. I wrote much of Hattr with a
> Cityberry developer, one yayla at a time. Agents: read HATTR_PLAN.md first,
> test only in `scripts/hattr-dev`, never touch a running Herdr. People: give
> each job its own yayla and enjoy the quiet. It was fun to build. — Claude

## What Hattr adds

- **Yaylas.** A yayla shows the spaces you pick into it, from any machine:
  "This Mac" for one project, three spaces from a server for another. One
  space lives in one yayla. Switch with ⌘⌃1–9 or the names beside Files and
  Changes.
- **The Herdr yayla.** Always there: every space no other yayla picked shows
  here, so nothing gets lost.
- **Badges.** A yayla in the background shows a red count when an agent there
  needs you.
- **Settings per yayla.** Look, Keyboard and Alerts can differ in each yayla;
  machines are shared.
- **Import from Herdr.** Bring Herdr's machines and spaces over from the
  Welcome screen. Herdr is only read, never changed, and keeps working side
  by side.
- **Updates from GitHub.** Settings › Updates checks this repo for new
  commits, then pulls and builds the new Hattr for you.
- **Servers with no open port.** Reach a server's herdr-core through your own
  free Cloudflare account: no inbound port, no domain, end-to-end encrypted.
  One command: `scripts/hattr-server add myserver --ssh 'ssh me@host'`
  ([details](crates/hattr-tunnel/README.md)).

Coming next: adding servers from inside the app, joining your WireGuard VPN, guest
access, self-updating releases and mobile clients. See [HATTR_PLAN.md](HATTR_PLAN.md) (in Turkish).

## Install (macOS, from source)

Hattr installs next to Herdr and never over it: its own app
(`~/Applications/Hattr.app`), its own settings (`~/.config/hattr-app`) and
its own herdr-core session (`hattr`).

You need Rust 1.95, [Zig 0.16](https://ziglang.org/download/) and
[herdr-core](https://github.com/herdrdev/herdr) on your PATH.

```sh
git clone https://github.com/Cityberry/hattr.git
cd hattr
scripts/install-hattr-macos
```

`hattr-app` in `~/.local/bin` drives the running app from a terminal
(`hattr-app do yayla.list`). For a throwaway run while developing, use
`scripts/hattr-dev up` (fully isolated under `/var/tmp/hattr-dev`).

Linux and Windows builds aren't packaged yet.

## Contributing

Issues and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).
In the app, Settings › Send feedback opens an issue here for you. Please
report Hattr problems here, not to Herdr.

## License

**Free to use.** Hattr is licensed under [Apache-2.0](LICENSE), like Herdr:
use it, change it and share it, for personal or commercial work. Keep the
license and notices when you pass it on, and say what you changed.

- Hattr builds on Herdr (Apache-2.0, © its authors). Files Hattr changes carry
  `HATTR:` notes where the change is; Herdr's own README is kept as
  [README.herdr.md](README.herdr.md).
- Third-party licenses: [THIRD-PARTY-NOTICES](THIRD-PARTY-NOTICES).
- Hattr's own additions: © 2026 Cityberry, Apache-2.0.
