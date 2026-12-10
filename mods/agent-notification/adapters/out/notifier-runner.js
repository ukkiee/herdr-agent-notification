// Runs the notification app: the arguments are core/domain/notifier.js's.
import { exec } from "herdr";
import { DIAGNOSE_ARGS, ASK_ARGS, READ_LIMIT_SECONDS, SEND_LIMIT_SECONDS, removeArgs } from "../../core/domain/notifier.js";

// -diagnose answers in about 0.2 s; one that takes longer than this counts as the app not running.
const DIAGNOSE_TIMEOUT_MS = 10000;

// diagnose(notifier) → { code, stdout }; rejects when the app cannot be started or does not answer.
export async function diagnose(notifier) {
  const { code, stdout } = await exec(notifier, DIAGNOSE_ARGS, { timeout: DIAGNOSE_TIMEOUT_MS });
  return { code, stdout };
}

// -remove answers in about 0.2 s, and exits 0 for a group with no notification too.
const REMOVE_TIMEOUT_MS = 10000;

// remove(notifier, terminal) → resolves once the app has removed that agent's notification.
//   Rejects when it has not: the app exits non-zero, or exec rejects (it cannot start, or does
//   not answer within REMOVE_TIMEOUT_MS).
export async function remove(notifier, terminal) {
  const { code } = await exec(notifier, removeArgs(terminal), { timeout: REMOVE_TIMEOUT_MS });
  if (code !== 0) throw new Error(`-remove exited ${code}`);
}

// ask(notifier) → the app's exit code once the person has answered macOS's question, or rejects.
// Up to exec's longest wait (10 minutes): the app waits for that answer.
export async function ask(notifier) {
  return (await exec(notifier, ASK_ARGS, { timeout: 600000 })).code;
}

// send({ command, args }): starts a toast copy's send and does not wait for it. The copy is
// closed by then, which drops the answer but not the process; the command keeps its own time
// limit and leaves a failure record, so nothing here can fail usefully. The command first reads
// the terminal's record for up to READ_LIMIT_SECONDS.
export function send({ command, args }) {
  exec(command, args, { timeout: (READ_LIMIT_SECONDS + SEND_LIMIT_SECONDS + 10) * 1000 }).catch(() => {});
}
