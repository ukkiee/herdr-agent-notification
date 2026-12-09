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

// sendArgs({ title, body, terminal, herdrApp }) → the app's arguments for an agent alert: no
// sound (Herdr plays its own), the body in place of a missing one being the title, as the app
// needs a message.
export function sendArgs({ title, body, terminal, herdrApp }) {
  return [
    "-title", shown(title),
    "-message", shown(body ?? title),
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

// Runs the app with its arguments and, when it exits non-zero or outlives the limit, leaves a
// failure record. A toast copy is closed before the send ends and cannot hear how it went, so the
// shell keeps the time itself: macOS has no `timeout` command. A watchdog sleeps for the limit
// and stops the app; its own exit status says whether it did (0) or was called off first.
// $1 the app's executable, $2 the limit in seconds, $3 the failure folder, $4 the record's file
// name, $5 the alert as JSON; the rest are the app's arguments. The record is written beside its
// place under a hidden name and renamed in, so a reader never sees half of one.
export const SEND_SCRIPT = [
  'notifier=$1 limit=$2 dir=$3 name=$4 alert=$5',
  'shift 5',
  '"$notifier" "$@" </dev/null >/dev/null 2>&1 &',
  'pid=$!',
  '(',
  '  trap \'kill "$sleeper" 2>/dev/null; exit 1\' TERM',
  '  sleep "$limit" &',
  '  sleeper=$!',
  '  wait "$sleeper" && kill "$pid" 2>/dev/null',
  ') &',
  'dog=$!',
  'wait "$pid"',
  'code=$?',
  'kill "$dog" 2>/dev/null',
  'wait "$dog"',
  'late=$?',
  'if [ "$late" -eq 0 ]; then reason=timeout code=null',
  'elif [ "$code" -ne 0 ]; then reason=exit',
  'else exit 0',
  'fi',
  'mkdir -p "$dir" || exit 1',
  'printf \'{"reason":"%s","code":%s,"alert":%s}\\n\' "$reason" "$code" "$alert" > "$dir/.$name.tmp" && mv -f "$dir/.$name.tmp" "$dir/$name"',
].join("\n");

// sendCommand({ notifier, args, failedDir, name, alert, limit }) → { command, args } for exec.
export function sendCommand({ notifier, args, failedDir, name, alert, limit = SEND_LIMIT_SECONDS }) {
  return { command: "/bin/sh", args: ["-c", SEND_SCRIPT, "sh", notifier, String(limit), failedDir, name, alert, ...args] };
}
