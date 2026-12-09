// The failure record: an agent alert whose system notification failed after the toast copy had
// closed. The send's shell command (notifier.js SEND_SCRIPT) writes one file per alert; the watch
// copy reads it, shows the alert in the window and removes the file.
import { MOD } from "./install-record.js";
import { NOT_AUTHORIZED, SEND_LIMIT_SECONDS } from "./notifier.js";
import { SETTINGS } from "./ready.js";

// Under the app home.
export const FAILED = `data/${MOD}/failed`;

// The characters an overlay id keeps in a record's name.
const SAFE = "A-Za-z0-9_-";

// failureName(now, overlay) → the record's file name: the time (Date.now()), then the toast's
// overlay id, which Herdr makes unique, cut to characters safe in a file name.
export const failureName = (now, overlay) => `${now}-${String(overlay).replace(new RegExp(`[^${SAFE}]`, "g"), "_")}.json`;

// failureTemp(name) → the hidden name the send writes the record `name` under before renaming it
// in (notifier.js SEND_SCRIPT).
export const failureTemp = (name) => `.${name}.tmp`;

// isFailureFile(name) → whether `name` has the shape failureName gives, or is the failureTemp of
// one: the files of the failure folder that are the mod's.
const RECORD_SHAPE = new RegExp(`^\\d+-[${SAFE}]*\\.json$`);
export const isFailureFile = (name) => {
  if (RECORD_SHAPE.test(name)) return true;
  const inner = name.slice(1, -".tmp".length);
  return RECORD_SHAPE.test(inner) && failureTemp(inner) === name;
};

// A record a reader may take: not one still being written (a hidden name).
export const isFailureName = (name) => !name.startsWith(".") && name.endsWith(".json");

// failedAlert(alert) → the JSON the shell puts in the record, from classify()'s agent alert.
export const failedAlert = ({ title, body, terminal, level }) => JSON.stringify({ title, body, terminal, level });

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

// readFailure(text) → { failure: { reason, code, alert } } or { problem: "unreadable" }.
//   reason "exit": the app exited with `code`. reason "timeout": it ran past the limit (code null).
//   alert: { title, body, terminal, level }, body and level null when absent.
export function readFailure(text) {
  let value;
  try { value = JSON.parse(text); } catch { return { problem: "unreadable" }; }
  if (!isObject(value) || !isObject(value.alert)) return { problem: "unreadable" };
  const { reason, code, alert } = value;
  const known = (reason === "exit" && Number.isInteger(code)) || (reason === "timeout" && code === null);
  if (!known || typeof alert.terminal !== "string" || alert.terminal === "" || typeof alert.title !== "string") return { problem: "unreadable" };
  return {
    failure: {
      reason,
      code,
      alert: {
        title: alert.title,
        body: typeof alert.body === "string" && alert.body !== "" ? alert.body : null,
        terminal: alert.terminal,
        level: typeof alert.level === "string" ? alert.level : null,
      },
    },
  };
}

// The line a fallback toast adds under the alert, saying why it is in the window.
export function failureNotice({ reason, code }) {
  if (reason === "timeout") return `Herdr Notification did not answer within ${SEND_LIMIT_SECONDS} s.`;
  if (code === NOT_AUTHORIZED) return `Notifications are off or not yet allowed: ${SETTINGS}.`;
  return `Herdr Notification failed (exit ${code}).`;
}
