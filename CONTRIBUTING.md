# Contributing to Agent Notification

**English** | [한국어](CONTRIBUTING.ko.md)

Bug reports, ideas and pull requests are welcome. Write issues and pull requests in English or
Korean.

## Before you start

- **A big change starts with an issue.** For a new behavior or a change to how alerts are
  handled, open an issue first, so the idea is agreed on before you write the code. A small fix
  can go straight to a pull request.
- **Keep a pull request small**: one change, with its tests and docs.

## Set up

You need:

- a Mac with the [Herdr](https://herdr.dev) desktop app 0.1.16 or newer, to try the mod, and
  `herdr-app` on your `PATH`;
- `node`, which runs `install.mjs`;
- `bun`, which runs the tests and the lint.

Then run `bun install` once in your clone. It installs the repository's only dependencies, both
dev ones: oxlint, and oxc-parser, which `tools/mod-folders.test.mjs` reads imports with.

## How the code is laid out

- **The mod is plain JS** under `mods/agent-notification/`: no dependencies and no build step.
  Mod files are `.js`, as Herdr loads them; scripts and tests are `.mjs`. Herdr runs the mod in
  QuickJS, which lacks some of what bun and node have. The lint blocks the globals
  `setTimeout`, `setInterval`, `Intl`, `navigator` and `process`, and `Promise.race`, in the
  mod's `.js` files.
- **Ports and adapters.** `core/` (`domain/`, `app/`, `ports/`) holds the decisions,
  `adapters/in/` the in-window toast and `adapters/out/` the Herdr calls and the notification
  app; `main.js` and `mod.json` stay at the mod root. Imports go `adapters/in` → `core` ←
  `adapters/out`: the lint fails a `core/` import of `herdr`, `gpui-*` or `adapters/`, an
  import of `main.js`, and any import cycle.
- **Folder rules the lint can't see** are checked by `tools/mod-folders.test.mjs`: it fails a
  module outside the allowed folders, a test away from its module and a relative import that
  names no file. A new folder goes in both places: an override in `.oxlintrc.json` and the
  folder list in that test.
- **Decisions go in `core/`**, not in `main.js` or the screen, because those have no automated
  tests.
- **Tests use only the `node:test` API**, so they run under both `bun test` and `node --test`.
  Something only one of them has breaks the other.
- **The installer** is `install.mjs`, Node only, with no dependencies. What it shares with the
  mod (the install record's place and keys, the layout's toast value and watch block) it imports
  from the mod's `core/domain/`, so the two can't drift apart. The terminal-notifier version and
  SHA-256 live only in `install.mjs`.
- **Before writing mod code**, read Herdr's mod authoring guide, `AGENTS.md` in Herdr's app home
  (`~/.config/herdr-app`).

The docs say more:

- [`RECIPE.md`](RECIPE.md): how it is built, what to watch out for, the Phase 0 results and
  the checks to do by hand ("Done when").
- [`GLOSSARY.md`](GLOSSARY.md) (in Korean): the project's words. Use them in code and docs.

## Test and check

- `bun run lint`: oxlint with the rules in `.oxlintrc.json`. Warnings fail too.
- `bun tools/check.mjs`: every `*.test.mjs` in the repository, then
  `herdr-app check mods/agent-notification`. A missing or non-executable `herdr-app` fails the
  check. `HERDR_APP_CHECK=skip` reports that step as skipped; any other value is refused before
  a step runs.
- `bun run check`: the lint, then `bun tools/check.mjs`. Run it before you push.
- A test sits beside its module, `x.test.mjs` next to `x.js`. Run one with
  `bun test ./<file>.test.mjs` or `node --test <file>.test.mjs`; a bare `bun <file>.test.mjs`
  runs outside the test runner.
- CI runs on every push to `main` and every pull request, on macOS:
  `bun install --frozen-lockfile`, `bun run check` with `HERDR_APP_CHECK=skip`, then
  `node --test install.test.mjs`: people install with `node`, so the installer has to pass
  under node too. The runner has no Herdr app, so run `herdr-app check` locally.

## Try it in Herdr

The screen and the notifications have no automated tests, so look at what you changed in the
app. [RECIPE.md](RECIPE.md)'s "Done when" lists what to check.

1. With Herdr running, run `node install.mjs` in your clone. It copies the files that changed
   into Herdr's app home, leaving out the tests, and removes from the app home's
   `mods/agent-notification` any file your clone's mod doesn't hold, so edit in the clone, never
   in that folder. Run it again after each change.
2. When the app home's `mods/agent-notification` is a link to your clone's mod, Herdr already
   runs the mod from the clone, and the installer stops, changing nothing.
3. The mod gets Herdr's notifications only in a personal layout set up by the installer. A
   layout Herdr ships (`main`, `terminals`, `win98`) has to be cloned first:
   `herdr-app do layout.clone --name <name>` makes `<name>-copy` and switches to it.
4. `herdr-app check mods/agent-notification` loads the mod in Herdr's own script engine and
   reports what node can't catch, such as a missing `herdr` or `gpui-*` export or a bad
   `mod.json`. `herdr-app status` shows the window's state, with its `errors`.

## Keep the docs in step

When what the mod or the installer does changes, change the docs in the same pull request:

- **README.md and README.ko.md, both.** No test compares them, so keep their sections and the
  numbers in them the same by hand.
- **RECIPE.md**, for how it is built and what to check.
- **GLOSSARY.md**, for a new term.

## Pull requests

- Fill in the pull request template: what and why, and how you checked it.
- Commit titles follow the history: a type, a colon and what the commit does, in English or
  Korean, such as `fix: …`. The types in use are `feat:`, `fix:`, `docs:`, `refactor:`,
  `test:` and `chore:` (tools).
