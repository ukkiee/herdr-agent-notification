# Agent Notification

A Herdr mod that sends Herdr's agent alerts (an agent needs you, or finished while you weren't looking) to macOS notifications.

## Docs

- `GLOSSARY.md`: the project's vocabulary. Use these terms in code and docs.
- Wiki: `docs/wiki/index.md` holds decisions and facts that outlast one session. It is local only (excluded through `.git/info/exclude`); skip it when it isn't there.
- The Herdr mod authoring guide is outside this repo, at `~/.config/herdr-app/AGENTS.md`. Read it before writing mod code.

## Agent skills

### Issue tracker

Local markdown under `docs/features/<feature>/`, local only (excluded through `.git/info/exclude`). See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels, written on each ticket's `Status:` line. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
