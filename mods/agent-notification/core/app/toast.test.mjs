import { test } from "node:test";
import assert from "node:assert/strict";
import { openToast, fallbackOf } from "./toast.js";
import { FALLBACK } from "../domain/alert.js";

// Props as Herdr 0.1.21 gives them (Phase 0, P0-1).
const blocked = { title: "Claude Code needs you", body: "mfe / 1", level: "error", action: { name: "agent.focus", args: { terminal: "imac-i7/t11z" } }, overlay: "o105" };
const general = { title: "Saved", body: "notes.md", level: "success", timeout: 4000, icon: "mods/x/i.svg", action: { name: "space.select", args: { id: "s1" } }, overlay: "o101" };
const ready = { ok: true, checkedAt: 1, notifier: "/A/H N.app/Contents/MacOS/terminal-notifier", herdrApp: "/u/.local/bin/herdr-app" };
const open = (props, state = ready) => openToast({ props, ready: state, appHome: "/u/.config/herdr-app", now: 1796802334908 });

test("an agent alert with the app ready is sent: closed at once, then the shell command with the app's arguments", () => {
  const plan = open(blocked);
  assert.equal(plan.kind, "send");
  assert.equal(plan.overlay, "o105");
  assert.equal(plan.command, "/bin/sh");
  const [flag, , argv0, notifier, limit, failedDir, name, alert, ...args] = plan.args;
  assert.deepEqual([flag, argv0, notifier, limit, failedDir, name], ["-c", "sh", ready.notifier, "5", "/u/.config/herdr-app/data/agent-notification/failed", "1796802334908-o105.json"]);
  assert.deepEqual(JSON.parse(alert), { title: "Claude Code needs you", body: "mfe / 1", terminal: "imac-i7/t11z", level: "error" });
  assert.deepEqual(args, [
    "-title", "\\Claude Code needs you", "-message", "\\mfe / 1", "-group", "agent-notification:imac-i7/t11z",
    "-execute", "'/u/.local/bin/herdr-app' do agent.focus --terminal 'imac-i7/t11z'", "-activate", "dev.herdr.app",
  ]);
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
