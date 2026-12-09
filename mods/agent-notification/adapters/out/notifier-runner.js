// Runs the notification app: the arguments are core/domain/notifier.js's.
import { exec } from "herdr";
import { DIAGNOSE_ARGS, ASK_ARGS, SEND_LIMIT_SECONDS } from "../../core/domain/notifier.js";

// -diagnose answers in about 0.2 s; one that takes longer than this counts as the app not running.
const DIAGNOSE_TIMEOUT_MS = 10000;

// diagnose(notifier) → { code, stdout }; rejects when the app cannot be started or does not answer.
export async function diagnose(notifier) {
  const { code, stdout } = await exec(notifier, DIAGNOSE_ARGS, { timeout: DIAGNOSE_TIMEOUT_MS });
  return { code, stdout };
}

// ask(notifier) → the app's exit code once the person has answered macOS's question, or rejects.
// Up to exec's longest wait (10 minutes): the app waits for that answer.
export async function ask(notifier) {
  return (await exec(notifier, ASK_ARGS, { timeout: 600000 })).code;
}

// send({ command, args }): starts a toast copy's send and does not wait for it. The copy is
// closed by then, which drops the answer but not the process; the command keeps its own time
// limit and leaves a failure record, so nothing here can fail usefully.
export function send({ command, args }) {
  exec(command, args, { timeout: (SEND_LIMIT_SECONDS + 10) * 1000 }).catch(() => {});
}
