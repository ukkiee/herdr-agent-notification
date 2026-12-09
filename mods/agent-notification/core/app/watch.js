// The watch copy's work: it lives in the layout (layout.js watchBlock) and keeps the ready state
// that toast copies read, shows in the window the agent alerts whose send failed, recalls the
// system notifications of agents that no longer call the person, and keeps the Dock badge.
import { readRecord } from "../domain/install-record.js";
import { readyState } from "../domain/ready.js";
import { isFailureName, readFailure, failureNotice } from "../domain/failure.js";
import { FALLBACK } from "../domain/alert.js";
import { SEND_LIMIT_SECONDS, STOP_GRACE_SECONDS } from "../domain/notifier.js";
import { readLists, recall, recallNow, badgeText } from "../domain/recall.js";
import { fallbackOf } from "./toast.js";

// How often the ready state is checked again: notifications can be turned off at any time.
export const CHECK_EVERY_MS = 60000;

// How often the agents are looked at besides render: Herdr re-renders on every change of its live
// lists, but whether it does for a window that cannot be seen is not known.
export const LOOK_EVERY_MS = 1000;

// A toast copy's send can still be running when its agent moves on, and land after the recall.
// The app ends within the limit or is killed a grace later; a second is spared for the shell.
export const RECALL_AGAIN_MS = (SEND_LIMIT_SECONDS + STOP_GRACE_SECONDS + 1) * 1000;

// The watch copy's memory of the agents, kept only in that copy (Herdr's own restart starts it
// empty). One instance serves render and the timer alike: the same lists seen twice do nothing.
export class AgentWatch {
  constructor() {
    this.known = new Map();
    this.ready = [];
    this.again = new Map();
    this.badge = undefined;
  }

  // observe({ agents, terminals, machines }, now) → { recall, badge }
  //   The lists are Herdr's agents(), terminals() and machines(); now is epoch ms.
  //   recall: the addresses whose system notification to remove now, each once. One recalled is
  //     recalled once more RECALL_AGAIN_MS later, judged then as recallNow judges it: not when
  //     its agent calls the person by then, and not before an agent no longer listed can be
  //     judged gone.
  //   badge: { text } to hand setBadge() (null clears it), or null when it has not changed. The
  //     first look always writes, so a badge left by an earlier copy is put right.
  observe(lists, now) {
    const seen = readLists(lists);
    const step = recall(this.known, seen, this.ready);
    this.known = step.known;
    this.ready = seen.ready;
    const out = new Set(step.recall);
    for (const [address, due] of this.again) {
      if (due > now) continue;
      const verdict = recallNow(seen, address);
      if (verdict === "wait") continue;
      this.again.delete(address);
      if (verdict === "go") out.add(address);
    }
    for (const address of step.recall) this.again.set(address, now + RECALL_AGAIN_MS);
    const text = badgeText(seen.blocked);
    const badge = text === this.badge ? null : { text };
    this.badge = text;
    return { recall: [...out], badge };
  }
}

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
