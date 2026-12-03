# Hattr

Hattr is a desktop app for terminals and coding agents, built on
[Herdr](https://github.com/herdrdev/herdr-app). It adds **yaylas**: separate
worlds in one window, each with its own spaces, machines, color, icon and
settings.

> Hattr is an independent project. It is not made by or affiliated with the
> Herdr team. Please report Hattr problems here, not to Herdr.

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

Coming next: a WireGuard tunnel per machine, guest access, and mobile
clients. See [HATTR_PLAN.md](HATTR_PLAN.md) (in Turkish).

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
In the app, Settings › Send feedback opens an issue here for you.

## License

Apache-2.0, like Herdr: see [LICENSE](LICENSE) and
[THIRD-PARTY-NOTICES](THIRD-PARTY-NOTICES). Hattr changes Herdr's source;
files it changes carry `HATTR:` notes where the change is. Herdr's own
README is kept as [README.herdr.md](README.herdr.md).
