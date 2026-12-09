// The watch copy's work: it lives in the layout (layout.js watchBlock) and keeps the ready state
// that toast copies read, and shows in the window the agent alerts whose send failed.
import { readRecord } from "../domain/install-record.js";
import { readyState } from "../domain/ready.js";
import { isFailureName, readFailure, failureNotice } from "../domain/failure.js";
import { FALLBACK } from "../domain/alert.js";
import { fallbackOf } from "./toast.js";

// How often the ready state is checked again: notifications can be turned off at any time.
export const CHECK_EVERY_MS = 60000;

// checkReady({ readRecordText, diagnose, now }) → readyState()'s { state, ask }.
//   readRecordText() → the install record's text, or null when there is none; a rejection
//   (an unreadable file) counts as none. diagnose(notifier) → { code, stdout } of the app's
//   -diagnose; a rejection means it could not be run.
export async function checkReady({ readRecordText, diagnose, now }) {
  let text;
  try { text = await readRecordText(); } catch { text = null; }
  const record = readRecord(text);
  if (!record.record) return readyState({ record, now: now() });
  let diagnosis;
  try { diagnosis = await diagnose(record.record.notifier); } catch { diagnosis = { failed: true }; }
  return readyState({ record, diagnosis, now: now() });
}

// A record that cannot be read still stands for an agent alert that was lost: it is shown as
// this, rather than dropped.
const UNREADABLE = {
  title: "An agent alert was not sent",
  level: "error",
  [FALLBACK]: { notice: "Herdr Notification failed, and what failed could not be read." },
};

// takeFailures({ list, read, remove, show }) → resolves once the failure records there now are
//   shown, oldest first. list() → the file names in the failure folder ([] when there is none).
//   read(name) → its text. remove(name) → resolves once it is gone. show(spec) → shows a
//   notify() spec. Each record is removed and then shown at once, before the next is looked at:
//   a copy closed part way loses no record it already removed. One whose removal fails is not
//   shown: another copy took it. One that cannot be read now is left for the next time.
export async function takeFailures({ list, read, remove, show }) {
  for (const name of (await list()).filter(isFailureName).sort()) {
    let text;
    try { text = await read(name); } catch { continue; }
    try { await remove(name); } catch { continue; }
    const { failure } = readFailure(text);
    show(failure ? fallbackOf(failure, failureNotice(failure)) : UNREADABLE);
  }
}
