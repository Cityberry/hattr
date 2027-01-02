# Daily job: merge upstream Herdr into Hattr and release

For the agent on dbox (~/hattr), checked daily; release when upstream brought something. Hattr is parked
after 1.0: no new features, only upstream merges, fixes and security.

## Repos
- Hattr: github.com/Cityberry/hattr, branch `main`. Remote `origin`.
- Upstream app: github.com/herdrdev/herdr-app, branch `master`. Add it as remote `upstream`.
- herdr-core is untouched (Hattr adds hattr-gate beside it). Nothing to merge there.

## Never
- Never open PRs or issues upstream, and never comment there.
- Never push `v*` tags: they would trigger upstream's release.yml. Hattr's tags are `hattr-v*`, created by the workflow.
- Never set HERDR_APP_RELEASE anywhere (upstream telemetry). Hattr's release uses HATTR_RELEASE.
- Never force-push `main`.
- Never run `just install`, and never touch a real Herdr/Hattr install or ~/.local/state/herdr-core on the machine.
- `.github/workflows/hattr-release.yml` stays `workflow_dispatch` only.

## Steps
1. **Check:**
   - `git fetch upstream && git log --oneline main..upstream/master`
   - Empty: stop, report "nothing new".
   - Only upstream CI or doc changes: merge, but skip the release.
2. **Prepare:**
   - `git switch -c merge-upstream-<date> origin/main`
   - `git submodule update --init --recursive`. vendor/ghostty is needed to build and to regenerate the notices.
3. **Merge:** `git merge upstream/master` (a merge commit, not a rebase). Resolve conflicts:
   - **Hattr's code wins.** It is marked `HATTR:` and covers:
     - yaylas;
     - `scripts/hattr-*`, `scripts/get-hattr*`, `scripts/package-hattr`;
     - `crates/hattr-tunnel`;
     - `src/update.rs` and `src/update_notes.rs` (self-update from Hattr's releases);
     - `src/main.rs` `hattr_defaults`;
     - the mods in `defaults/frame/welcome`, `defaults/frame/settings`, `defaults/mods/machine-add` and `defaults/mods/server-tools`;
     - `.github/workflows/hattr-release.yml`.
   - **Upstream's own workflows and code:** take theirs.
   - **`Cargo.lock`:** take upstream's versions, then check that `cargo build --locked` works.
   - **`THIRD-PARTY-NOTICES`:** regenerate with `bun scripts/notices.ts` (needs cargo-about). Don't pick a side.
   - **Changed mod API** (`defaults/AGENTS.md`, `src/mods/`): adapt Hattr's mods; the render tests show what broke.
4. **Test.** Everything must pass. Rust 1.95.0 and Zig 0.16.0; export `ZIG=$(command -v zig)`.
   - `cargo +1.95.0 test --locked -p herdr-app`
   - `cargo +1.95.0 test --locked -p hattr-tunnel`
   - `bun test scripts`, the full run. A test that times out while cargo builds in parallel: rerun it alone.
   - Windows check: `cargo +1.95.0 zigbuild --release --locked -p hattr-tunnel --bin hattr-link --target x86_64-pc-windows-gnu`
   - When a test fails after the merge: fix Hattr's side. If it can't be fixed cleanly, stop and report; never push a red merge.
5. **Push:**
   - `git fetch origin`. If `main` moved, merge `origin/main` into the branch.
   - Fast-forward `main` to the branch and push.
   - Commit message: `hattr: merge upstream herdr-app <short sha>`.
6. **Release** (only when upstream brought user-visible changes):
   - Bump the patch version in **both** `HATTR_VERSION` and `src/update_notes.rs` (`HATTR_VERSION` const). They must match.
   - Add a section to the top of `HATTR_CHANGELOG.md`:
     - format `## [x.y.z] - YYYY-MM-DD`, then `- **Headline** sentence` lines;
     - 2–4 lines, written for users;
     - add `<!-- spotlight -->` only for big changes.
   - Run the tests again, then commit `hattr: x.y.z` and push.
   - `gh workflow run hattr-release.yml -R Cityberry/hattr -f targets=all -f publish=true`
   - `gh run watch <id> --exit-status`
   - Check:
     - `gh api repos/Cityberry/hattr/releases/latest -q .tag_name` is the new tag;
     - its `hattr-latest.json` lists linux-aarch64, linux-x86_64, macos-aarch64 and windows-x86_64.
   - Installed Hattrs update themselves within an hour.
   - Fixing one platform without a release: `-f targets=windows -f publish=false` (or macos, linux) builds only.
7. **Report** to the user, in Turkish, short:
   - what upstream brought;
   - conflicts and how they were resolved;
   - test counts;
   - the new version and release link, or why there was no release.

## Known traps
- 0.7.2 took upstream's new updater (Automatic / Notify only / Off, separate Download) with Hattr's release URL on top. Its first real self-update (0.7.2 → next) is the one to watch: after the next release, confirm an installed 0.7.2 finds and installs it.
- Hattr-only settings code lives in `defaults/frame/settings/hattr.js` to keep merges small; upstream split settings into `pages/*.js`.
- Upstream's cargo-deny job (`deny.toml`) runs only on upstream's master and PRs. If it ever runs on Hattr, hattr-tunnel's dependencies may need adding.
- Upstream's `release.yml` signs only upstream's own tags. It stays inert in Hattr; leave it.
- The Windows exe needs `RUSTFLAGS=-C target-feature=+crt-static` (in hattr-release.yml). A fresh Windows has no VCRUNTIME140.dll.
- macOS packaging must create `Contents/Resources` (scripts/package-hattr).
- Linux needs libxkbcommon-x11 at run time; get-hattr warns when it's missing.

## History
| Date | Upstream | Hattr commit | Release |
|---|---|---|---|
| 2026-12-04 | v0.1.20 | 6b86a6a | — |
| 2026-12-06 | a5b0c75 | 6900576 | hattr-v0.7.1 |
| 2026-12-30 | 51704c8 (v0.1.21) | 7f3681e | hattr-v0.7.2 |
| 2027-01-01 | c42f0c0 | 6f5baa7 | hattr-v0.7.5 |
| 2027-01-02 | 6894153 | 88887a6 | hattr-v0.7.6 |
