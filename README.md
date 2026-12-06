<p align="center">
  <img src="assets/icons/hattr-icon.png" width="128" alt="Hattr icon: yayla ridges under a night sky">
</p>

<h1 align="center">Hattr</h1>

<p align="center">
  <a href="https://claude.com/claude-code"><img src="https://img.shields.io/badge/Made%20with-Claude%20Code-D97757?logo=claude&logoColor=white" alt="Made with Claude Code"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-3f74d9" alt="License: Apache-2.0"></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Linux%20%7C%20Windows-2f8f55" alt="Platform: macOS, Linux, Windows">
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

## Why Hattr

| | Herdr | Hattr |
|---|---|---|
| Separate worlds in one window | one list of spaces | **yaylas**: work, personal, a client, each with its own spaces, look and alerts |
| Reaching a server | ssh, so port 22 stays open | **through your own Cloudflare**: nothing on the server is open, not even ssh |
| Setting a server up | install by hand, then add it | **one click**: Hattr installs everything there and adds it |
| Another Mac, the same server | ssh keys on each Mac | a `.hattr` file + passphrase, revocable one by one |

Hattr runs next to Herdr and never over it. If Herdr is on your Mac, the
welcome offers to bring its machines and spaces over. If it isn't, you start
fresh.

## Getting started

The first time Hattr opens, it asks one question: **how will you use it?**
Setup can't be skipped. Until you answer, the welcome comes back at every start.

### Only this Mac (local)

Your terminals and agents run on this Mac, in herdr-core in the background.

- **What you need:** nothing beyond [the install](#install-macos).
- **Steps:** pick *Only this Mac* and you're done.

### My servers too (remote; soon also the phone)

Agents keep running on your servers while your Mac sleeps. Hattr reaches each
server through your own Cloudflare account. The server dials out, so it needs
no open port.

What you need, in order. The welcome checks each one and installs or logs in
for you:

| | Why | Hattr does |
|---|---|---|
| Homebrew | installs Node | asks you to install it from [brew.sh](https://brew.sh) (it needs your password) |
| Node.js | runs wrangler, Cloudflare's own tool | `brew install node` |
| A Cloudflare account | the tunnel to your servers. Free plan, no domain | `wrangler login`: you allow it once in the browser, then pick the account |

Then **Add a machine › Set up a server**:

1. Give it how ssh reaches the server and a name.
2. Hattr downloads hattr-gate for the server from its release and creates a
   tunnel, a relay and a VPC service on your Cloudflare account.
3. It installs hattr-gate and cloudflared on the server as user services
   (no root), pairs this Mac, and adds the server.
4. You get a `.hattr` file and a passphrase. Use them to add the same server on
   another Mac: *Add a machine › From a .hattr file*.
5. **Get it ready:** Hattr's pick (Claude Code, OpenWolf, cswap) or the agent
   CLIs you choose, installed on the server without root. Later: Settings ›
   Machines › *Tools*.

ssh is used once, for step 3. Afterwards you can close it. In a terminal, the
same steps are `scripts/hattr-server add NAME --ssh 'ssh me@host'`; the
details are in [crates/hattr-tunnel](crates/hattr-tunnel/README.md).

You can change your answer later: Settings › Machines › *Setup*.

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
- **Updates itself.** Installed from a release, it downloads new releases and
  switches when you restart. Built from the repo, Settings › Updates pulls and
  builds the new Hattr for you.
- **Servers with no open port.** See [Getting started](#getting-started).

Coming next: the phone. See [HATTR_PLAN.md](HATTR_PLAN.md) (in Turkish).

## Install

Hattr installs next to Herdr and never over it: its own app, its own
settings (`~/.config/hattr-app`) and its own herdr-core session (`hattr`).

**macOS (Apple silicon) and Linux (x86_64, arm64):**

```sh
curl -fsSL https://raw.githubusercontent.com/Cityberry/hattr/main/scripts/get-hattr | sh
```

macOS: `~/Applications/Hattr.app`. Linux: `~/.local/share/hattr`, a `hattr`
command and a menu entry.

**Windows (x86_64), in PowerShell:**

```powershell
irm https://raw.githubusercontent.com/Cityberry/hattr/main/scripts/get-hattr.ps1 | iex
```

`%LOCALAPPDATA%\Programs\hattr` and a Start menu entry. The build isn't
code-signed yet, so SmartScreen may ask once. Setting up servers needs Unix
tools, either of:

- **Git for Windows and Node.js LTS**: the welcome installs both with winget.
  The setup runs in Git's bash with Hattr's own `hattr-link.exe`, and your ssh
  keys work as in Windows' own OpenSSH.
- **WSL2** (`wsl --install`), with the distro chosen as "This computer" in
  Settings › Machines: the setup runs there.

It downloads the latest release, checks it against its `SHA256SUMS` and opens
it; the first start installs herdr-core. From then on Hattr updates itself.

### From source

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

## Platforms

| | Hattr app (desktop) | herdr-core | Server with no open port (hattr-gate) |
|---|---|---|---|
| macOS, Apple silicon | ✅ release, updates itself | ✅ | — (reach a Mac over ssh) |
| macOS, Intel | ❌ not built | ✅ | — |
| Linux x86_64 / arm64 | ✅ release, updates itself | ✅ | ✅ release |
| Windows x86_64 | ✅ release, updates itself; server setup in Git Bash or WSL2 | ✅ | — |

herdr-core is Herdr's own: every Hattr installs and updates it from Herdr's
releases, on the Mac and on every machine it adds (Settings › Machines ›
Update). Servers added over ssh work on any platform herdr-core runs on.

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
