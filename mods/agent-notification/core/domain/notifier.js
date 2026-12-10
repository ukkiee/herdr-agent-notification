// The notification app's arguments, built here and nowhere else, and the shell command a toast
// copy sends through. The app is terminal-notifier 3.1.0 renamed "Herdr Notification".
import { MOD } from "./install-record.js";
import { groupKey } from "./alert.js";

export const HERDR_ID = "dev.herdr.app";

// A send that runs longer than this counts as failed.
export const SEND_LIMIT_SECONDS = 5;

// The app's exit code when notifications are off for it, or macOS asked and has no answer yet,
// or it never asked at all (-diagnose tells the last apart, see ready.js).
export const NOT_AUTHORIZED = 3;

// terminal-notifier reads each value through NSUserDefaults, which misreads one starting with
// [ ( { " < or - and drops it (the title then shows "Terminal"), and it takes one leading
// backslash off every value. So each text a person sees gets one, whatever it starts with.
export const shown = (text) => `\\${text}`;

// POSIX single quotes: the text comes out of sh as one word, byte for byte.
export const shellQuote = (text) => `'${String(text).split("'").join("'\\''")}'`;

// What a click runs, through /bin/sh -c: Herdr goes to that agent, a remote one included.
export const clickCommand = (herdrApp, terminal) => `${shellQuote(herdrApp)} do agent.focus --terminal ${shellQuote(terminal)}`;

// sendArgs({ title, body, terminal, herdrApp, said }) → the app's arguments for an agent alert,
// with no sound (Herdr plays its own).
//   said: what the agent says (alert.js messageOf), or null. Given, it is the message and the
//     body ("<space> / <tab>") the subtitle, none when there is no body. With null the message
//     is the body, or the title when there is no body, as the app needs a message.
export function sendArgs({ title, body, terminal, herdrApp, said }) {
  const text = said === null
    ? ["-message", shown(body ?? title)]
    : [...(body === null ? [] : ["-subtitle", shown(body)]), "-message", shown(said)];
  return [
    "-title", shown(title),
    ...text,
    "-group", groupKey(terminal),
    "-execute", clickCommand(herdrApp, terminal),
    "-activate", HERDR_ID,
  ];
}

export const removeArgs = (terminal) => ["-remove", groupKey(terminal)];

// Prints what decides whether a notification shows, and exits non-zero (NOT_AUTHORIZED) when
// it would not. It posts nothing.
export const DIAGNOSE_ARGS = ["-diagnose"];

// The one notification sent so that macOS asks the person to allow them: until the app has
// sent one, it is not listed in System Settings › Notifications.
export const ASK_ARGS = ["-title", shown("Herdr Notification"), "-message", shown("Agent alerts will show here."), "-group", `${MOD}:setup`];

// How long the app gets to end after the TERM at the limit before it is sent KILL.
export const STOP_GRACE_SECONDS = 1;

// Runs the app with its arguments and, when it exits non-zero or outlives the limit, leaves a
// failure record. A toast copy is closed before the send ends and cannot hear how it went, so the
// shell keeps the time itself: macOS has no `timeout` command.
// A watchdog sleeps for the limit, writes the timeout record at once and only then stops the app
// (TERM, then KILL after the grace): an app that ignores TERM must not hold the record back, and
// Herdr's exec kills only this shell when its own timeout passes, so the record cannot wait for
// the shell either. The watchdog's exit status tells the shell whether it wrote the record (0) or
// was called off first (1). TERM is ignored while it writes, so calling it off then cannot leave
// half a record or a second one.
// $1 the app's executable, $2 the limit in seconds, $3 the failure folder, $4 the record's file
// name, $5 the alert as JSON; the rest are the app's arguments. The record is written beside its
// place under a hidden name and renamed in, so a reader never sees half of one.
export const SEND_SCRIPT = [
  'notifier=$1 limit=$2 dir=$3 name=$4 alert=$5',
  'shift 5',
  'record() {',
  '  mkdir -p "$dir" || return 1',
  '  printf \'{"reason":"%s","code":%s,"alert":%s}\\n\' "$1" "$2" "$alert" > "$dir/.$name.tmp" && mv -f "$dir/.$name.tmp" "$dir/$name"',
  '}',
  '"$notifier" "$@" </dev/null >/dev/null 2>&1 &',
  'pid=$!',
  '(',
  '  trap \'kill "$sleeper" 2>/dev/null; exit 1\' TERM',
  '  sleep "$limit" &',
  '  sleeper=$!',
  '  wait "$sleeper" || exit 1',
  '  trap "" TERM',
  '  record timeout null',
  '  trap \'kill "$sleeper" 2>/dev/null; exit 0\' TERM',
  '  kill "$pid" 2>/dev/null',
  `  sleep ${STOP_GRACE_SECONDS} &`,
  '  sleeper=$!',
  '  wait "$sleeper" && kill -KILL "$pid" 2>/dev/null',
  '  exit 0',
  ') &',
  'dog=$!',
  'wait "$pid"',
  'code=$?',
  'kill "$dog" 2>/dev/null',
  'wait "$dog" && exit 0',
  '[ "$code" -eq 0 ] && exit 0',
  'record exit "$code"',
].join("\n");

// sendCommand({ notifier, args, failedDir, name, alert, limit }) → { command, args } for exec.
export function sendCommand({ notifier, args, failedDir, name, alert, limit = SEND_LIMIT_SECONDS }) {
  return { command: "/bin/sh", args: ["-c", SEND_SCRIPT, "sh", notifier, String(limit), failedDir, name, alert, ...args] };
}
