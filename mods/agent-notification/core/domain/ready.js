// The ready state: whether a toast copy may hand an agent alert to the notification app. The
// watch copy checks and shares it; a toast copy reads it as it opens, before it closes at once.
import { MOD } from "./install-record.js";
import { NOT_AUTHORIZED } from "./notifier.js";

export const READY_KEY = `${MOD}.ready`;

export const APP_MISSING = "app-missing";
export const RECORD_MISSING = "record-missing";
export const PERMISSION_OFF = "permission-off";

// Where the person turns notifications on.
export const SETTINGS = "System Settings › Notifications › Herdr Notification";

// What -diagnose's "authorization" line says before the app has ever asked macOS. It exits
// NOT_AUTHORIZED then too, as it does when notifications are off.
const NOT_REQUESTED = "not requested yet";

// authorizationOf(stdout) → the value of -diagnose's "authorization" line, or null.
export function authorizationOf(stdout) {
  const line = String(stdout ?? "").split("\n").map((l) => l.trim()).find((l) => /^authorization\s/.test(l));
  return line ? line.slice("authorization".length).trim() : null;
}

// readyState({ record, diagnosis, now }) → { state, ask }
//   record: readRecord()'s answer. diagnosis: { code, stdout } of -diagnose, or { failed: true }
//   when it could not be run (no app there, not executable, no answer in time). Not asked when
//   the record is not usable.
//   state: { ok: true, checkedAt, notifier, herdrApp } (the paths the toast copy runs), or
//   { ok: false, reason, checkedAt }. ask: the app to run with ASK_ARGS once, as it has never
//   asked macOS (until it does, no alert could be allowed), or null.
export function readyState({ record, diagnosis, now }) {
  const no = (reason, ask = null) => ({ state: { ok: false, reason, checkedAt: now }, ask });
  if (!record?.record) return no(RECORD_MISSING);
  if (!diagnosis || diagnosis.failed) return no(APP_MISSING);
  if (diagnosis.code === NOT_AUTHORIZED) return no(PERMISSION_OFF, authorizationOf(diagnosis.stdout) === NOT_REQUESTED ? record.record.notifier : null);
  if (diagnosis.code !== 0) return no(APP_MISSING);
  const { notifier, herdrApp } = record.record;
  return { state: { ok: true, checkedAt: now, notifier, herdrApp }, ask: null };
}

const REASONS = [APP_MISSING, RECORD_MISSING, PERMISSION_OFF];
const isPath = (value) => typeof value === "string" && value.startsWith("/");

// readReady(value) → the shared value as { ok: true, notifier, herdrApp } or { ok: false, reason },
//   or null when there is none yet or it is not one the watch writes.
export function readReady(value) {
  if (typeof value !== "object" || value === null) return null;
  if (value.ok === true) return isPath(value.notifier) && isPath(value.herdrApp) ? { ok: true, notifier: value.notifier, herdrApp: value.herdrApp } : null;
  if (value.ok === false && REASONS.includes(value.reason)) return { ok: false, reason: value.reason };
  return null;
}

// The line an agent alert drawn in the window adds, saying why it was not sent.
export function readyNotice(reason) {
  if (reason === PERMISSION_OFF) return `Notifications are off or not yet allowed: ${SETTINGS}.`;
  if (reason === APP_MISSING) return "Herdr Notification cannot run: run node install.mjs again.";
  return "Agent Notification is not set up: run node install.mjs.";
}
