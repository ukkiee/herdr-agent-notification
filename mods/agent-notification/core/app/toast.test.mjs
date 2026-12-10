import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { openToast, fallbackOf } from "./toast.js";
import { FALLBACK } from "../domain/alert.js";
import { shown } from "../domain/notifier.js";
import { FAILED, isFailureName, readFailure } from "../domain/failure.js";

// Props as Herdr 0.1.21 gives them (Phase 0, P0-1).
const blocked = { title: "Claude Code needs you", body: "mfe / 1", level: "error", action: { name: "agent.focus", args: { terminal: "imac-i7/t11z" } }, overlay: "o105" };
const general = { title: "Saved", body: "notes.md", level: "success", timeout: 4000, icon: "mods/x/i.svg", action: { name: "space.select", args: { id: "s1" } }, overlay: "o101" };
const ready = { ok: true, checkedAt: 1, notifier: "/A/H N.app/Contents/MacOS/terminal-notifier", herdrApp: "/u/.local/bin/herdr-app" };
// The app's options as { name: value }, in whatever order the arguments give them. An option
// given twice, or one with no value, fails here.
function optionsOf(args) {
  assert.equal(args.length % 2, 0, `every option has a value: ${JSON.stringify(args)}`);
  const out = {};
  for (let i = 0; i < args.length; i += 2) {
    assert.match(args[i], /^-[a-z]+$/, `an option at ${i}: ${JSON.stringify(args)}`);
    assert.equal(Object.hasOwn(out, args[i]), false, `${args[i]} given twice: ${JSON.stringify(args)}`);
    out[args[i]] = args[i + 1];
  }
  return out;
}

const open = (props, state = ready, list = []) => openToast({ props, ready: state, appHome: "/u/.config/herdr-app", now: 1796802334908, terminals: () => list });

test("an agent alert with the app ready is sent: closed at once, then the app gets its arguments, and a failure leaves its record where the watch copy reads", () => {
  const at = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), "an-toast-")));
  try {
    // A stand-in app that writes down its arguments and fails as with notifications off.
    const notifier = `${at}/H N.app/terminal-notifier`;
    fs.mkdirSync(path.dirname(notifier));
    fs.writeFileSync(notifier, `#!/bin/sh\nfor a in "$@"; do printf "%s\\n" "$a"; done > '${at}/args'\nexit 3\n`, { mode: 0o755 });
    const plan = openToast({ props: blocked, ready: { ...ready, notifier }, appHome: `${at}/home`, now: 1796802334908, terminals: () => [] });
    assert.equal(plan.kind, "send");
    assert.equal(plan.overlay, "o105");
    const r = spawnSync(plan.command, plan.args, { encoding: "utf8" });
    assert.equal(r.error, undefined);
    assert.deepEqual(optionsOf(fs.readFileSync(`${at}/args`, "utf8").split("\n").slice(0, -1)), {
      "-title": "\\Claude Code needs you", "-message": "\\mfe / 1", "-group": "agent-notification:imac-i7/t11z",
      "-execute": "'/u/.local/bin/herdr-app' do agent.focus --terminal 'imac-i7/t11z'", "-activate": "dev.herdr.app",
    });
    const failed = fs.readdirSync(`${at}/home/${FAILED}`).filter(isFailureName);
    assert.equal(failed.length, 1);
    assert.deepEqual(readFailure(fs.readFileSync(`${at}/home/${FAILED}/${failed[0]}`, "utf8")), {
      failure: { reason: "exit", code: 3, alert: { title: "Claude Code needs you", body: "mfe / 1", terminal: "imac-i7/t11z", level: "error" } },
    });
  } finally {
    fs.rmSync(at, { recursive: true, force: true });
  }
});


// A terminals() entry as Herdr gives one (seen 2026-12-10): `status` is a plain word and the
// agent's own report is in `report`; keys the mod does not read are left out.
const entry = (address, title, report) => ({ address, title, status: report?.state ?? null, report, state: "live", parent: null, labels: {} });
const claude = (msg) => ({ app: "claude-code", msg, state: "blocked" });

// The app's options after the send's own shell has passed them on (optionsOf).
function sentOptions(props, list) {
  const at = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), "an-toast-")));
  try {
    const notifier = `${at}/terminal-notifier`;
    fs.writeFileSync(notifier, `#!/bin/sh\nfor a in "$@"; do printf "%s\\n" "$a"; done > '${at}/args'\n`, { mode: 0o755 });
    const plan = openToast({ props, ready: { ...ready, notifier }, appHome: `${at}/home`, now: 1, terminals: () => list });
    assert.equal(plan.kind, "send");
    const r = spawnSync(plan.command, plan.args, { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return optionsOf(fs.readFileSync(`${at}/args`, "utf8").split("\n").slice(0, -1));
  } finally {
    fs.rmSync(at, { recursive: true, force: true });
  }
}

test("an agent alert's message is its status message, else its terminal title, with the space and tab as the subtitle", () => {
  const remote = blocked.action.args.terminal;
  const cases = [
    ["a status message", [entry(remote, "a title", claude("Waiting for your OK"))], "Waiting for your OK"],
    ["a title, no report", [entry(remote, "a title", null)], "a title"],
    ["a title, a report with no message", [entry(remote, "a title", { app: "x", state: "blocked" })], "a title"],
    ["a title, a message of only whitespace", [entry(remote, "a title", claude(" \n\t"))], "a title"],
    ["a title, a message that is not text", [entry(remote, "a title", claude(7))], "a title"],
    ["[ and \" first", [entry(remote, "t", claude('[x] "quoted"'))], '[x] "quoted"'],
    ["' $ and backquotes, through the shell", [entry(remote, "t", claude("it's $HOME `id` $(id) 끝"))], "it's $HOME `id` $(id) 끝"],
    ["the remote address, not a local one with the same id", [entry("t11z", "local", claude("local")), entry(remote, "t", claude("on the iMac"))], "on the iMac"],
  ];
  for (const [what, list, said] of cases) {
    const sent = sentOptions(blocked, list);
    assert.equal(sent["-message"], shown(said), what);
    assert.equal(sent["-subtitle"], shown("mfe / 1"), what);
    assert.equal(sent["-title"], shown("Claude Code needs you"), what);
  }
});

test("with neither, or the address not in the list, the message is the body and there is no subtitle", () => {
  const remote = blocked.action.args.terminal;
  const cases = [
    ["neither", [entry(remote, "", null)]],
    ["both only whitespace", [entry(remote, "  ", claude("\n"))]],
    ["a title that is not text", [entry(remote, null, { state: "done" })]],
    ["not in the list", [entry("t11z", "local", claude("local")), entry("nuc-pro/t11z", "other", claude("other"))]],
    ["an empty list", []],
  ];
  for (const [what, list] of cases) {
    const sent = sentOptions(blocked, list);
    assert.equal(sent["-message"], shown("mfe / 1"), what);
    assert.equal(Object.hasOwn(sent, "-subtitle"), false, what);
  }
});

test("an alert with no body has no subtitle: the message is the status message, else the title", () => {
  const noBody = { ...blocked, body: null };
  const remote = blocked.action.args.terminal;
  const said = sentOptions(noBody, [entry(remote, "t", claude("done: 3 files"))]);
  assert.equal(said["-message"], shown("done: 3 files"));
  assert.equal(Object.hasOwn(said, "-subtitle"), false);
  const none = sentOptions(noBody, [entry(remote, "", null)]);
  assert.equal(none["-message"], shown("Claude Code needs you"));
  assert.equal(Object.hasOwn(none, "-subtitle"), false);
});

test("an agent alert while the app is not ready is drawn in the window with the reason's notice", () => {
  const drawn = (state) => open(blocked, state);
  const off = drawn({ ok: false, reason: "permission-off", checkedAt: 1 });
  assert.equal(off.kind, "draw");
  assert.deepEqual(off.toast, {
    overlay: "o105", title: "Claude Code needs you", body: "mfe / 1", level: "error", icon: null,
    action: { name: "agent.focus", args: { terminal: "imac-i7/t11z" } }, login: null,
    notice: "Notifications are off or not yet allowed: System Settings › Notifications › Herdr Notification.",
  });
  assert.match(drawn({ ok: false, reason: "app-missing", checkedAt: 1 }).toast.notice, /cannot run/);
  assert.match(drawn({ ok: false, reason: "record-missing", checkedAt: 1 }).toast.notice, /not set up/);
  // No state yet (the watch copy has not checked), or one it did not write.
  assert.equal(drawn(null).toast.notice, null);
  assert.equal(drawn({ ok: true }).kind, "draw");
});

test("a general notification is drawn as Herdr's toast draws it, whatever the ready state", () => {
  for (const state of [ready, null]) {
    assert.deepEqual(open(general, state), { kind: "draw", toast: {
      overlay: "o101", title: "Saved", body: "notes.md", level: "success", icon: "mods/x/i.svg",
      action: { name: "space.select", args: { id: "s1" } }, login: null, notice: null,
    } });
  }
  const login = open({ title: "Machine", body: "nuc-pro needs login; run hc machine login nuc-pro", level: "warning", overlay: "o9" });
  assert.deepEqual(login.toast.login, { machine: "nuc-pro", command: "hc machine login nuc-pro" });
  assert.equal(login.toast.action, null);
});

test("a fallback toast is drawn, never sent again, though the app is ready", () => {
  const failed = { alert: { title: "[x] Codex finished", body: null, terminal: "t1", level: "info" } };
  const spec = fallbackOf(failed, "why");
  assert.deepEqual(spec, { title: "[x] Codex finished", level: "info", action: { name: "agent.focus", args: { terminal: "t1" } }, [FALLBACK]: { notice: "why" } });
  // Herdr adds the overlay id to notify()'s spec, extra keys kept (Phase 0, P0-2 records).
  const plan = open({ ...spec, overlay: "o200" });
  assert.equal(plan.kind, "draw");
  assert.equal(plan.toast.notice, "why");
  assert.equal(plan.toast.title, "[x] Codex finished");
  assert.deepEqual(plan.toast.action, { name: "agent.focus", args: { terminal: "t1" } });
});

test("a copy with no overlay id is no toast", () => {
  assert.deepEqual(open({}), { kind: "none" });
  assert.deepEqual(open(null), { kind: "none" });
});
