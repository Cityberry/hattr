# Contributing to Hattr

Hattr is Herdr with yaylas and more on top. Issues and pull requests are
welcome here.

**Report Hattr problems here, never to Herdr.** If a bug is also in Herdr
itself, say so in the issue; we decide together whether it goes upstream.

## Issues

Open one for bugs, for ideas about yaylas, machines and the coming tunnel,
guest and mobile work, or for anything that feels off. Screenshots help. In
the app, Settings › Send feedback opens an issue with your text.

## Pull requests

- Discuss bigger changes in an issue first. Keep PRs small and focused.
- Keep the change to Herdr's files small and mark it with a `HATTR:` note, so
  bringing in new Herdr versions stays easy. New Hattr code goes in its own
  files where it can (`src/yayla.rs`, `defaults/mods/yayla/`).
- Never touch a running Herdr or its herdr-core while testing: use
  `scripts/hattr-dev up | shot | do | down`, which runs fully isolated.
- Run `cargo +1.95.0 test` and
  `bun test scripts/api-lock.test.ts scripts/default-layout-storage.test.ts scripts/tabs.test.ts`.
- The mod API (`defaults/herdr.d.ts`) is locked in `api/`: change both files
  and the kitchen-sink fixture together.
- When dependencies change, run `bun scripts/notices.ts` (licenses).

By sending a pull request you agree it is licensed under Apache-2.0, like the
rest of the project.

Herdr's own contributing guide is in its repo:
https://github.com/herdrdev/herdr-app/blob/master/CONTRIBUTING.md
