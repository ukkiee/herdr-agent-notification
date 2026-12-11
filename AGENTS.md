# Agent Notification

A Herdr mod that sends Herdr's agent alerts (an agent needs you, or finished while you weren't looking) to macOS notifications.

## Docs

- `README.md` and `README.ko.md`: for people who use the mod (install, use, uninstall, troubleshooting, the terminal-notifier notice). Keep the two with the same sections and numbers.
- `RECIPE.md`: how the mod is built, what to watch out for, the Phase 0 results, and "Done when", the checklist run by hand on an Apple silicon Mac and an Intel Mac.
- `CONTRIBUTING.md`, `CONTRIBUTING.ko.md` and `.github/pull_request_template.md`: setup, checks and pull request rules for contributors.
- `GLOSSARY.md`: the project's vocabulary, with each term's English name. Use these terms in code and docs.
- When what the mod or the installer does changes, update both READMEs, RECIPE and GLOSSARY in the same commit. These public docs carry no personal paths, machine names or links to the local-only docs below.
- Wiki: `docs/wiki/index.md` holds decisions and facts that outlast one session. It is local only (excluded through `.git/info/exclude`); skip it when it isn't there.
- The Herdr mod authoring guide is outside this repo, at `~/.config/herdr-app/AGENTS.md`. Read it before writing mod code.
- Before stating what a Herdr API call gives or lacks, in code, a brief or a doc, read its type in `~/.config/herdr-app/herdr.d.ts`.

## Working here

- The mod is plain JS under `mods/agent-notification/`: no dependencies, no build step. Mod files are `.js`, as Herdr loads them; scripts and tests are `.mjs`. Tests use `node:test`, so they run under `bun test` and `node --test`; run one with `bun test ./<file>.test.mjs`, as bare `bun <file>.test.mjs` stops outside the test runner.
- `mods/agent-notification/` is ports and adapters:
  - `core/` (`domain/`, `app/`, `ports/`) holds the decisions, `adapters/in/` the screens, `adapters/out/` the Herdr API calls and the notification app; `main.js` and `mod.json` sit at the mod root.
  - Imports go `adapters/in` → `core` ← `adapters/out`. Lint fails a `core/` import of `herdr`, `gpui-*` or `adapters/`, an import of `main.js` and an import cycle.
  - `tools/mod-folders.test.mjs` fails a module outside the allowed folders, a test away from its module and a relative import that names no file. A test sits beside its module.
- Lint: `bun run lint` (oxlint, warnings fail; rules in `.oxlintrc.json`, including the QuickJS limits for mod code). `bun install` once first: the repo's only dependencies are dev ones, oxlint and oxc-parser (which `tools/mod-folders.test.mjs` reads imports with).
- Installer: `install.mjs` at the repo root, Node only (no bun, no dependencies), with its test `install.test.mjs` beside it. The test builds a stand-in Herdr.app, herdr-app (its `status` names the layout in use) and release zip in temporary folders and runs macOS's own `plutil`, `ditto` and `codesign`; CI runs it under node too. The terminal-notifier fingerprint lives only in `install.mjs`. What the installer and the mod share, it imports from the mod's `core/domain/`: the install record's place and keys from `install-record.js`, the layout's toast mod and watch block (id `agent-notification-watch`, props `{"role": "watch"}`) from `layout.js`.
- Full offline check: `bun tools/check.mjs` (every `*.test.mjs`, then `herdr-app check mods/agent-notification`). A missing or non-executable `herdr-app` fails the check; `HERDR_APP_CHECK=skip` reports that step as skipped, and any other value is refused before a step runs. `bun run check` runs the lint first; CI runs `bun run check` on macOS with `HERDR_APP_CHECK=skip`.

## Agent skills

### Issue tracker

Local markdown under `docs/features/<feature>/`, local only (excluded through `.git/info/exclude`). See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels, written on each ticket's `Status:` line. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
