// What a toast copy does as it opens: Herdr opens one copy of the layout's toast mod for every
// notification, with the notification as its props.
import { classify, messageOf, FALLBACK } from "../domain/alert.js";
import { sendArgs, sendCommand } from "../domain/notifier.js";
import { readReady, readyNotice } from "../domain/ready.js";
import { FAILED, failureName, failedAlert } from "../domain/failure.js";
import { loginOf } from "../domain/toast-look.js";

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

// What an in-window toast draws, from the notification's props. notice: an extra line saying
// why an agent alert is in the window, or null.
function lookOf(p, notice) {
  return {
    overlay: p.overlay,
    title: typeof p.title === "string" ? p.title : "",
    body: typeof p.body === "string" && p.body !== "" ? p.body : null,
    level: typeof p.level === "string" ? p.level : null,
    icon: typeof p.icon === "string" && p.icon !== "" ? p.icon : null,
    action: isObject(p.action) && typeof p.action.name === "string" && p.action.name !== "" ? { name: p.action.name, args: isObject(p.action.args) ? p.action.args : {} } : null,
    login: loginOf(p.body),
    notice,
  };
}

// openToast({ props, ready, appHome, now, terminals }) → the plan.
//   props: the copy's props. ready: shared(READY_KEY) as it is. appHome: appHome().
//   now: Date.now(), which names a failure record. terminals: Herdr's terminals(), called only
//   for a send: what the agent says is read from it here, as the copy is closed before any
//   answer could come. Herdr hands mods the list before it raises the alert.
//   { kind: "send", overlay, command, args }: an agent alert the notification app may take.
//     Close the overlay at once (Herdr draws an empty card while it is open), then exec
//     command and args without waiting: the copy is gone before the send ends, and the
//     command leaves a failure record if the send fails.
//   { kind: "draw", toast }: draw it in the window (toast-view.js). A general notification;
//     a fallback toast; or an agent alert while the app is not ready, with the reason's notice.
//     No ready state yet draws it with no notice.
//   { kind: "none" }: not a toast (no overlay id), nothing to do.
export function openToast({ props, ready, appHome, now, terminals }) {
  const p = isObject(props) ? props : {};
  if (typeof p.overlay !== "string" || p.overlay === "") return { kind: "none" };
  const alert = classify(p);
  if (alert.kind === "general") return { kind: "draw", toast: lookOf(p, null) };
  if (alert.kind === "fallback") return { kind: "draw", toast: lookOf(p, alert.notice) };
  const state = readReady(ready);
  if (!state?.ok) return { kind: "draw", toast: lookOf(p, state ? readyNotice(state.reason) : null) };
  const command = sendCommand({
    notifier: state.notifier,
    args: sendArgs({ ...alert, herdrApp: state.herdrApp, said: messageOf(terminals(), alert.terminal) }),
    failedDir: `${appHome}/${FAILED}`,
    name: failureName(now, p.overlay),
    alert: failedAlert(alert),
  });
  return { kind: "send", overlay: p.overlay, ...command };
}

// fallbackOf(failure, notice) → the notify() spec that shows a failed agent alert in the window:
// the same title, body, level and click as Herdr's, and the FALLBACK prop so that the toast copy
// draws it instead of sending it again.
export function fallbackOf({ alert }, notice) {
  return {
    title: alert.title,
    ...(alert.body === null ? {} : { body: alert.body }),
    level: alert.level ?? "info",
    action: { name: "agent.focus", args: { terminal: alert.terminal } },
    [FALLBACK]: { notice },
  };
}
