import { test } from "node:test";
import assert from "node:assert/strict";
import { readyState, readReady, authorizationOf, readyNotice, READY_KEY, APP_MISSING, RECORD_MISSING, PERMISSION_OFF } from "./ready.js";
import { readRecord } from "./install-record.js";

// -diagnose's output, as Herdr Notification printed it on 2026-12-09 (macOS 27): allowed, and
// for a copy that had never asked macOS.
const AUTHORIZED = "terminal-notifier 3.1.0\n  bundle id           io.github.ukkiee.herdr-notification\n  bundle path         /Users/me/Applications/Herdr Notification.app\n  macOS               Version 27.0 (Build 26A428)\n  NotificationCenter  running\n\n  authorization       authorized\n  alerts              enabled\n  alert style         alerts (stay until dismissed)\n  sounds              enabled\n  notification centre enabled\n  lock screen         enabled\n  previews            when unlocked\n  critical alerts     not supported\n  time sensitive      not supported\n  scheduled delivery  not supported\n\nNo problems found.";
const NEVER_ASKED = "terminal-notifier 3.1.0\n  bundle id           io.github.ukkiee.herdr-notification\n  bundle path         /Users/me/Applications/Herdr Notification.app\n  macOS               Version 27.0 (Build 26A428)\n  NotificationCenter  running\n\n  authorization       not requested yet\n  alerts              not supported\n  alert style         none\n  sounds              not supported\n  notification centre not supported\n  lock screen         not supported\n  previews            always\n  critical alerts     not supported\n  time sensitive      not supported\n  scheduled delivery  not supported\n\nProblems found:\n  - Permission has never been requested. Send one notification and approve the prompt.\n  - Alert style is None. Set it to Banners or Alerts in System Settings > Notifications.";
const DENIED = AUTHORIZED.replace("authorized", "denied");

const record = readRecord(JSON.stringify({ notifier: "/A/Herdr Notification.app/Contents/MacOS/terminal-notifier", notifierApp: "/A/Herdr Notification.app", notifierVersion: "3.1.0", herdrApp: "/u/.local/bin/herdr-app", layout: "git-tools" }));

test("the key toast copies read is agent-notification.ready", () => assert.equal(READY_KEY, "agent-notification.ready"));

test("an allowed app with a record is ready, with the paths a toast copy runs", () => {
  assert.deepEqual(readyState({ record, diagnosis: { code: 0, stdout: AUTHORIZED }, now: 5 }), {
    state: { ok: true, checkedAt: 5, notifier: "/A/Herdr Notification.app/Contents/MacOS/terminal-notifier", herdrApp: "/u/.local/bin/herdr-app" },
    ask: null,
  });
});

test("no usable record is record-missing, whatever the app says", () => {
  for (const text of [null, "{", "[]", '{"notifier":"relative","herdrApp":"/h"}']) {
    assert.deepEqual(readyState({ record: readRecord(text), now: 1 }), { state: { ok: false, reason: RECORD_MISSING, checkedAt: 1 }, ask: null }, String(text));
  }
});

test("an app that cannot run, or exits with another code, is app-missing", () => {
  for (const diagnosis of [{ failed: true }, { code: 1, stdout: "" }, { code: 4, stdout: "" }, undefined]) {
    assert.deepEqual(readyState({ record, diagnosis, now: 1 }).state, { ok: false, reason: APP_MISSING, checkedAt: 1 });
  }
});

test("exit 3 is permission-off; only an app that never asked macOS is to ask now", () => {
  assert.deepEqual(readyState({ record, diagnosis: { code: 3, stdout: DENIED }, now: 1 }), { state: { ok: false, reason: PERMISSION_OFF, checkedAt: 1 }, ask: null });
  assert.deepEqual(readyState({ record, diagnosis: { code: 3, stdout: NEVER_ASKED }, now: 1 }), { state: { ok: false, reason: PERMISSION_OFF, checkedAt: 1 }, ask: record.record.notifier });
  assert.equal(authorizationOf(NEVER_ASKED), "not requested yet");
  assert.equal(authorizationOf(AUTHORIZED), "authorized");
  assert.equal(authorizationOf(""), null);
});

test("a toast copy takes only a state the watch writes", () => {
  const { state } = readyState({ record, diagnosis: { code: 0, stdout: AUTHORIZED }, now: 5 });
  assert.deepEqual(readReady(state), { ok: true, notifier: state.notifier, herdrApp: state.herdrApp });
  assert.deepEqual(readReady({ ok: false, reason: PERMISSION_OFF, checkedAt: 1 }), { ok: false, reason: PERMISSION_OFF });
  for (const value of [undefined, null, "ok", {}, { ok: true }, { ok: true, notifier: "n", herdrApp: "/h" }, { ok: false, reason: "other" }]) {
    assert.equal(readReady(value), null, JSON.stringify(value));
  }
});

test("permission-off says where to turn notifications on, in words for off and for not yet answered", () => {
  assert.equal(readyNotice(PERMISSION_OFF), "Notifications are off or not yet allowed: System Settings › Notifications › Herdr Notification.");
  assert.match(readyNotice(APP_MISSING), /install\.mjs/);
  assert.match(readyNotice(RECORD_MISSING), /install\.mjs/);
});
