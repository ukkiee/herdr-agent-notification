# Agent Notification

Herdr's agent alerts as macOS notifications. When an agent needs you, or finishes while you
aren't looking at it, a notification from "Herdr Notification", with Herdr's icon, names the
agent, where it runs (space / tab) and what it says it is doing; a click brings Herdr to the
front on that agent. Add it with its installer, `node install.mjs` ([README.md](README.md)), not
by copying the mod folder alone: the mod runs the notification app the installer builds and
reads the record it writes.

![Agent Notification](preview.png)

How the mod is built, what to watch out for, and the checks to run by hand before calling it
done. For what it does and how to install it, read [README.md](README.md).

Herdr (0.1.16 or newer, macOS) raises agent alerts: a toast when an agent turns blocked, or
finishes while nobody looks at it. A layout's root `"toast": "agent-notification"` makes Herdr
open this mod for every notification. The mod hands each agent alert to a small app, "Herdr
Notification" (terminal-notifier 3.1.0, renamed), which posts it to macOS Notification Center,
and draws every other notification in the window as Herdr's own toast does. A 0 px block in
the same layout recalls notifications that no longer call the person and keeps the Dock badge.

## How it works

One mod, `agent-notification`, in two roles, told apart by props (main.js):

- **Toast copy.** Herdr opens one copy per notification, with the notification as props:
  `{title, body, level, icon, action, timeout?, overlay}`. `openToast` (core/app/toast.js)
  decides:
  - **Agent alert** (alert.js `classify`): `action` is `{name: "agent.focus", args:
    {terminal}}` with a non-empty `terminal`. With the ready state `ok`, the copy calls
    `closeOverlay` at once in `init`, then starts the send and does not wait for it.
  - **Agent alert while not ready**: drawn in the window, with a line naming the reason (no line
    when there is no ready state yet).
  - **Fallback toast** (the prop `agentNotification`): drawn, never sent again.
  - **General notification**: drawn as Herdr's toast mod draws it (adapters/in/toast-view.js):
    a dot in the level's color or the icon, the title, the body's lines, a click that runs
    `action` and closes, and for `<machine> needs login; run hc machine login <machine>` a
    Copy button for the command.
- **Watch copy.** The layout block `{"id": "agent-notification-watch", "type": "block",
  "size": {"px": 0}, "content": {"mod": "agent-notification", "props": {"role": "watch"}}}`
  (layout.js). It:
  - **keeps the ready state** in shared state `agent-notification.ready`: `{ok, reason,
    checkedAt}` plus the two paths when `ok`; `reason` is `app-missing`, `record-missing` or
    `permission-off`. Checked at start, every 60 s (`CHECK_EVERY_MS`) and whenever the data
    folder changes (`watchFolder`).
  - **asks for permission once**: when `-diagnose` says `authorization not requested yet`, it
    sends one notification ("Agent alerts will show here.") so macOS asks.
  - **shows failed sends**: it takes each failure record, deletes it and shows the alert with
    `notify()` as a fallback toast.
  - **recalls and badges**: `AgentWatch.observe` (core/app/watch.js) on every `render` and every
    1 s (`LOOK_EVERY_MS`).

The send (notifier.js) runs, through `/bin/sh -c`:

```
<notifier> -title \<title> [-subtitle \<body>] -message \<status message, terminal title, or body or title>
           -group agent-notification:<address> -execute <click command> -activate dev.herdr.app
```

- **The message is chosen as the toast copy opens** (toast.js, alert.js `messageOf`), from
  Herdr's terminal list `terminals()`: in the entry with the alert's address, `report.msg`
  (the agent's status message) when it has a character other than whitespace, else `title`
  likewise. Either way `-subtitle` is the body (`<space> / <tab>`), left out when there is no
  body. When neither is there, or the address isn't in the list, the message is the body, else
  the title, and there is no subtitle. The send reads nothing itself, so sends start in the
  order the alerts came. The in-window toasts still draw the props' title and body.
- **No sound argument.** Herdr plays its own sound.
- **One leading backslash on every shown text**, which terminal-notifier takes off.
- **The click command is one argument** after `-execute` (notifier.js `clickCommand`), run
  through `/bin/sh -c` when the notification is clicked: `'<herdr-app>' do agent.focus --terminal
  '<address>'`, with POSIX single quotes around the `herdr-app` path and the address.
- **A 5 s limit** (`SEND_LIMIT_SECONDS`) kept by the shell itself: at the limit a watchdog writes
  a `timeout` failure record, sends TERM, and KILL 1 s later. A non-zero exit writes an `exit`
  record with the code. Records go to `<app home>/data/agent-notification/failed/<ms>-<overlay>.json`,
  written under a hidden name and renamed in.

Recall (recall.js, recall-queue.js):

- **Recalled**: a top-level agent now `working` or `idle` whose status or `seq` changed since
  the last look, and an agent gone from `agents()`.
- **Kept**: a change between blocked and done; agents first seen (as after Herdr starts), unless
  their machine's layout was already `ready` at the last look.
- **Waiting**: nothing is judged gone while any machine's layout is `loading`, or for an agent
  whose machine is `unavailable`.
- **Sub-agents** (a terminal with `parent` in `terminals()`) are left out of recall and badge.
- **Removal** is `-remove agent-notification:<address>`, one at a time, the lists read again
  right before each. A failed removal is tried again after 2 s, doubling up to 60 s, at most 10
  times. Each recall is made once more 7 s later (5 s limit + 1 s grace + 1 s), for a send that
  started before it and lands after it.

Badge: the number of top-level agents `blocked` or `error`; `setBadge(String(n))`, or
`setBadge(null)` at 0. Written at the first look and then only when it changes.

The installer (install.mjs, Node only) checks everything before it writes (arguments, macOS,
`herdr-app` on `PATH`, Herdr by bundle ID and its version, `Herdr.icns`, the mod's place, the
app's place, the download and its SHA-256, `herdr-app check`), then builds the app, copies the
mod, writes the install record and sets up the layout in use. `--uninstall` removes the toast
and the watch block from every personal layout, then the mod's folder, the app, the install
record and the failure records.

## Built from

- `install.mjs`: installer and `--uninstall`. The terminal-notifier version and SHA-256
  (`NOTIFIER`), the app's name and bundle ID `io.github.ukkiee.herdr-notification` (`APP`),
  the least Herdr version `0.1.16` and the shipped layouts (`main`, `terminals`, `win98`)
  live only here.
- `mods/agent-notification/mod.json`: `{ "place": "none" }`. The mod appears only where the
  layout names it.
- `mods/agent-notification/main.js`: the one `View`, both roles, and the wiring to Herdr.
- `core/domain/`: the rules. `alert.js` (which notification is an agent alert, what the agent
  says, the group key), `notifier.js` (the app's arguments, the click command, the send script,
  the 5 s limit),
  `ready.js` (the ready state and its notices), `failure.js` (failure records and their
  notices), `recall.js` (what to recall, the badge count), `install-record.js` (the record's
  place and keys, shared with the installer), `layout.js` (the toast value and the watch block,
  shared with the installer), `toast-look.js` (dot colors, the login toast).
- `core/app/`: `toast.js` (a toast copy's plan), `watch.js` (ready check, failure records,
  `AgentWatch`), `recall-queue.js` (removals and their retries).
- `adapters/in/toast-view.js`: the in-window toast. `adapters/out/notifier-runner.js`: runs the
  app (`-diagnose` and `-remove` with a 10 s timeout). `adapters/out/app-files.js`: the
  record and the failure folder under the app home.

Nothing in `core/` imports `herdr`, `gpui-*` or `adapters/`, so its modules load under
`bun test` and `node --test`; each test sits beside its module.

## Watch out

Herdr:

- **An open toast copy shows as an empty 340×72 card.** Herdr draws the card frame while the
  copy is open, so an agent alert's copy closes in `init`, before anything it could wait for.
  That is why the ready state is prepared by the watch copy beforehand, and why a send's failure
  comes back as a record the watch copy reads.
- **Closing the copy drops `exec`'s answer, not the process.** The notification app runs to
  its end after the copy is gone.
- **Herdr closes a toast by itself**: a finished alert after 5000 ms, a blocked one after 8000 ms.
- **A toast mod other than Herdr's own gets a fixed 340×72 card** (`fit_toast` in Herdr's
  `src/window.rs`): a long general notification is cut at the card's bottom.
- **Herdr's `exec` timeout kills only the shell**, not its children: the send keeps its own time.
- **`render` is not called while the screen is locked**; `cx.timer` still runs. Recall and badge
  therefore also run on a 1 s timer.
- **A hidden layout block never starts.** The watch block is 0 px wide instead.
- **A mod without `"place"` in its mod.json** makes Herdr add a block for it to the layout in
  use and write the file. This mod says `"place": "none"`.
- **`"toast"` replaces Herdr's toast for every notification**, other mods' `notify()` included,
  and only in a personal layout. It came in Herdr 0.1.15, `setBadge` in 0.1.16.
- **`herdr-app check <mod>`** writes `gpui-kit.d.ts` and `jsconfig.json` into the mod folder,
  pass or fail. The installer runs it last among its checks, so a failed check leaves nothing
  else changed.
- **An agent's `seq`** rises only when its status word changes; seeing a finished agent turns it
  `idle` with the same `seq`.
- **`terminals()` carries the agent's report.** In each entry `status` is the status word
  and `report` the agent's own report, with its status message in `msg`; `title` is the
  terminal's title. A remote terminal's `address` is `<machine>/<id>`, as in its alerts.
  `agents()` gives the status word only. `hc get <address> --json` prints the same report as
  `status`.
- **Herdr hands mods the terminal list before it raises an alert**: in Herdr's `src/window.rs`,
  `terminals_listed` calls `publish_terminals` before `tend_terminals`, which raises alerts.
- **Herdr raises no toast for an agent you are looking at**: in `src/window.rs`, `alert` returns
  before opening the toast when the agent's terminal is shown and the window is active, and the
  mod sends only from that toast. Looking at an agent gives no system notification by Herdr's rule.
- **The test agent below has no status message.** The OSC 7501 forms tried, `msg=` or
  `message=` after `:` or `;`, left the report empty or without `msg`; other forms were not
  tried. Claude Code fills it. OSC 2 sets the terminal's title, and an empty one clears it.

terminal-notifier:

- **A value starting with `[`, `(`, `{`, `"`, `<` or `-` is misread** (the title then
  shows "Terminal"), and one leading backslash is always taken off. So every shown text gets
  one.
- **`-diagnose` exits 3** when notifications are off, and also before the person has answered
  macOS's first question. A notice has to fit both cases. A send exits 3 when they are off; one
  sent before the answer waits for it.
- **An app that never sent a notification is not asked about and not listed** in System
  Settings › Notifications; `-diagnose` then says `authorization not requested yet`.
- **`-remove` exits 0 for a group with no notification.**
- **`-subtitle` is taken**, and gets the leading backslash like every shown text.
- **Ad hoc signing gives the same bytes for the same input**, so a second install leaves the app
  as it is and macOS keeps its permission.
- **A zip downloaded with Node's `fetch` has no `com.apple.quarantine`**, so the app runs
  without a Gatekeeper prompt, though `spctl` rejects it.

macOS:

- **Notification grouping: Automatic** can stack each agent's notification on its own; **By
  Application** stacks them as one. The installer only says so.
- **Removing the app** leaves the notifications already in Notification Center and the Dock
  badge as they were.

## Phase 0 results

Measured on 2026-12-09 on an Apple silicon Mac (macOS 27, Herdr 0.1.21) and an Intel Mac
(macOS 26.7.3, Herdr built from source, version string 0.0.1), before the mod was written.

- **Toast props** match Herdr 0.1.21's source: `{"title": "<name> needs you", "body":
  "<space> / <tab>", "level": "error", "action": {"name": "agent.focus", "args": {"terminal":
  "t6wk"}}, "overlay": "o105"}`; a finished alert has `"<name> finished"` and `"info"`; a
  remote agent's terminal is `"<machine>/<id>"`. Agent alerts have no `icon` or `timeout`.
  The classification rule stayed as planned.
- **Closing before the send** was chosen over keeping the copy open. Kept open until the send
  ended, Herdr drew the empty card every time (10 of 10, about 118 ms). Checking the app and the
  record first, then closing, still showed it 4 times in 10, and the check took up to 4.6 s
  when Herdr was busy. Closing at once in `init`: 0 of 10. After the copy closed, the app still ran to its end with
  exit 0 in 25 of 25 sends when kept open and 25 of 25 when closed at once; checking first gave
  24 of 25, and the 25th left no record, cause unknown. With the finished mod: 1 of 10 alerts, 1
  of 511 frames.
- **terminal-notifier 3.1.0, renamed**, works on both Macs: permission, `-group` replacing,
  `-remove`, and on the Apple silicon Mac a click running `agent.focus` and bringing Herdr to
  the front. A click on the Intel Mac was not tried; the command it runs worked there when run
  by hand.
- **No quarantine**: the zip Node downloads runs on both Macs.
- **Notifications off** shows as exit 3 from `-diagnose` (`authorization denied`) and from a
  send ("Notifications are turned off for this application."). Before the first question was
  answered, `-diagnose` also said `authorization denied` with exit 3, while the first send on the
  Intel Mac waited for the answer (349 s) and then exited 0.
- **The watch block** starts as a 0 px block and leaves no mark on screen; a hidden block never
  started.
- **Re-checking**: in 55 status changes `render` saw each one before a 1 s timer. With the
  screen locked `render` was not called and the timer was, so both are used.
- **The Dock badge** showed "2" and `setBadge(null)` cleared it.
- **Intel**: the Intel Mac's source build was already Herdr 0.1.21; no rebuild was needed.
- **Also found**: values starting with `[`, `(`, `{` or `"` are misread by terminal-notifier.
  A Herdr on one Mac also shows the other Mac's spaces, so with the mod on both, one agent alert
  may reach both Macs.

## Done when

Each step is one check by hand, on each Mac, from nothing installed to uninstalled, in this
order: a step starts from what the steps before it left, and says so where it matters. Text in
`code` is a command to run, or what the screen or a command prints.

Set up:

- **Herdr 0.1.16 or newer**, window open, a personal layout in use. On an Intel Mac, a source
  build whose `herdr-app --version` is 0.1.16 or newer.
- **`herdr-app` on `PATH`**, **Node**, and this repository cloned.
- **Herdr's sounds off** in Herdr's settings, so a sound can only come from the notification.
- **A space for the checks**: `herdr-app do space.new --name "[check] space"`, with three tabs:
  check-a, check-b and a helper. Run the commands below in the helper tab, in the repository's
  folder, unless a step says otherwise.
- **The helper's shell** keeps a new folder for what this run sets aside, the layout file in
  use, and `same`, which compares two layout files as JSON values (key order and indents don't
  count; with `installed`, the second one must also have the toast and the watch block, which
  are then left out of the comparison). `<name>` is the `layout` that `herdr-app status`
  prints:

  ```sh
  K=$(mktemp -d)
  L=~/.config/herdr-app/layouts/<name>.json
  same() {
    node -e '
      const fs = require("fs"), { isDeepStrictEqual } = require("util");
      const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
      const bare = ({ toast, ...rest }) => (toast == null ? rest : { toast, ...rest });
      const [before, now, mode] = process.argv.slice(1);
      const a = bare(read(before)), b = bare(read(now));
      let added = true;
      if (mode === "installed") {
        const watch = { id: "agent-notification-watch", type: "block", size: { px: 0 },
          content: { mod: "agent-notification", props: { role: "watch" } } };
        added = b.toast === "agent-notification" && isDeepStrictEqual(b.children?.at(-1), watch);
        if (added) {
          delete b.toast;
          b.children = b.children.slice(0, -1);
        }
      }
      console.log(added && isDeepStrictEqual(a, b) ? "same" : "different");
    ' "$@"
  }
  ```

- **Two test agents**, in check-a's and check-b's tabs. A status lasts only while the program
  that printed it runs (at the shell's prompt Herdr clears it), so the test agent is a program
  that keeps running. Define this in each tab's shell:

  ```sh
  agent() {
    sh -c 'printf "\033]2;\007"
    while read -r line; do
      for word in $line; do
        case $word in
          [0-9]*) sleep "$word" ;;
          working|blocked|idle|done|error) printf "\033]7501;state=%s:app=%s\007" "$word" "$0" ;;
          title) printf "\033]2;[%s] at work\007" "$0" ;;
        esac
      done
    done' "$1"
  }
  ```

  In check-a's tab, `echo "$HC_TERMINAL_ID"` prints check-a's address (as `t6wk`); note it for
  steps 11 and 21. Then run `agent check-a` there and `agent check-b` in check-b's tab. Each line you
  then type into one sets its status, word by word: `working`, `blocked`, `idle` or `error`,
  and a number waits that many seconds first, so `working 5 blocked` sets `working`, then
  `blocked` 5 seconds later. The agent starts with no terminal title, and `title` sets it to
  `[check-a] at work` (with its own name). It never has a status message. Leave both running
  until the end.
- **"Not looking"** below means another app is in front, or Herdr shows another tab. A line
  that starts with a wait, such as `5 blocked`, gives you that long to switch away.
- **Other agents**: the badge numbers below assume no other agent in Herdr is blocked; add any
  that are.

### Before installing

1. **Nothing installed.** When `~/Applications/Herdr Notification.app` or
   `~/.config/herdr-app/mods/agent-notification` is there, run `node install.mjs --uninstall`
   first (it ends `Uninstalled.`). Then `ls ~/Applications/Herdr\ Notification.app
   ~/.config/herdr-app/mods/agent-notification ~/.config/herdr-app/data/agent-notification`
   says `No such file or directory` for all three, and `grep -c agent-notification "$L"` prints
   `0`. Copy the layout aside: `cp "$L" "$K/layout-before.json"`.
2. **The pinned release is the real one.**
   `curl -sL https://github.com/julienXX/terminal-notifier/releases/download/3.1.0/terminal-notifier-3.1.0.zip | shasum -a 256`
   prints `e969d4ae20287da1ba55495ae31dcedd8e9069deb8ce4eed24f6561a5fc3e4d5`.
3. **The installer's refusals pass their tests.** `node --test install.test.mjs` ends with
   `fail 0`. Among them: a zip with another SHA-256, a Herdr release older than 0.1.16, and a
   layout with another toast mod each stop or leave the layout, changing nothing.

### Install

4. **A shipped layout is left.** `herdr-app do layout.switch --name main`, then
   `node install.mjs`: it prints `Note: the layout in use, 'main', is one Herdr ships and is
   left as it is. Clone it, then run this again: herdr-app do layout.clone --name main` and ends
   `Installed.`. `ls ~/.config/herdr-app/layouts/` lists the same files as before. Switch back
   with `herdr-app do layout.switch --name <name>`.
5. **No window, no layout.** Quit Herdr (cmd-Q) and run `node install.mjs` from Terminal.app,
   in the repository's folder: it prints ``Note: no Herdr window answered `herdr-app status`, so
   no layout was set up. Open Herdr, then run this again.`` and ends `Installed.`. Open Herdr
   again; in the helper tab, `same "$K/layout-before.json" "$L"` prints `same`.
6. **The personal layout is set up.** `node install.mjs` prints `check passed`, a line for the
   app (`built from terminal-notifier 3.1.0 with <Herdr.app>'s icon.` or
   `already the same.`), `N files updated, M already the same.`, the record's line
   (ending `written.`, or `already the same.` when steps 4 and 5 wrote the same record),
   `<L>: "toast": "agent-notification" and the watch block "agent-notification-watch" set up.`,
   the record's line again, ending `written.`, as the record now names the layout, then
   the note about `"Notification grouping"` and `"By Application"`, and `Installed.`;
   `echo $?` prints `0`. A Herdr release prints no `Warning:`. A source build prints
   `Warning: <Herdr.app> is a source build (version 0.0.1), ... herdr-app says '<its version>'. Going on.`
7. **Only the toast and the watch block were added.**
   `same "$K/layout-before.json" "$L" installed` prints `same`: the layout now has
   `"toast": "agent-notification"`, and as its root's last child the block with
   `"id": "agent-notification-watch"`, `"size": {"px": 0}` and `"props": {"role": "watch"}`,
   and nothing else changed. The watch block leaves no mark on screen.
8. **The app is ours, universal and signed ad hoc.** With
   `A=~/Applications/Herdr\ Notification.app`:
   `plutil -extract CFBundleIdentifier raw "$A/Contents/Info.plist"` prints
   `io.github.ukkiee.herdr-notification`;
   `plutil -extract CFBundleName raw "$A/Contents/Info.plist"` prints `Herdr Notification`;
   `lipo -archs "$A/Contents/MacOS/terminal-notifier"` prints `x86_64 arm64`;
   `codesign -dv "$A" 2>&1 | grep Signature` prints `Signature=adhoc`;
   `cmp "$A/Contents/Resources/Herdr.icns" <Herdr.app>/Contents/Resources/Herdr.icns` prints
   nothing.
9. **The record names what the mod runs.** `cat ~/.config/herdr-app/data/agent-notification/install.json`
   shows `notifier` (inside the app), `notifierApp`, `"notifierVersion": "3.1.0"`, `herdrApp`
   (the `herdr-app` on `PATH`) and `"layout": "<name>"`.
10. **Permission.** On a Mac where macOS never asked about Herdr Notification, within a minute of
    step 6 it asks, with the notification "Agent alerts will show here."; allow it. Either way,
    System Settings › Notifications then lists Herdr Notification with Herdr's icon, allowed.

### Agent alerts

11. **Blocked, Herdr behind.** Both test agents have no status yet. Type `5 blocked` into
    check-a and bring another app to the front: a notification from Herdr Notification with
    Herdr's icon shows `check-a needs you` and `[check] space / <tab>`, the `[` included, and
    no subtitle. Herdr's window shows no card for it. Then type
    `title working 5 blocked` and look away again: `working` takes that notification away, and
    5 seconds later one shows with the subtitle `[check] space / <tab>` and the body
    `[check-a] at work`, both with the `[`;
    `"$HOME/Applications/Herdr Notification.app/Contents/MacOS/terminal-notifier" -list agent-notification:<check-a>`
    prints the same. The Dock badge shows `1`.
12. **The click.** Click that notification: Herdr comes to the front, showing check-a's tab with
    check-a focused.
13. **Blocked, Herdr in front.** check-a is still `blocked`. Type `working 5 blocked` into it
    and switch Herdr to another tab, keeping Herdr in front: a system notification shows; the
    window shows no card.
14. **One per agent.** check-a is `blocked` from step 13. Type `working 5 idle 8 blocked` into it
    and look away: `check-a finished` arrives and about 8 seconds later is replaced by
    `check-a needs you`, and Notification Center holds one notification for check-a, not two.
    Then type `5 blocked` into check-b and look away: it is a notification of its own and
    leaves check-a's in place. The finish comes from `working`, not `blocked`: Herdr shows an
    agent that goes from `blocked` straight to `idle` as `idle` or `done` depending on what it
    recorded you have seen, so that finish can be recalled on one Mac and shown on another.
15. **A real agent.** Start a coding agent in Herdr and give it a task that needs your
    permission; switch away before it asks: its notification shows `<agent> needs you`, and a
    click brings Herdr to it. Its body is the agent's status message, the `status.msg` that
    `hc get <its address> --json` prints, or the terminal's `title` when the agent gave none,
    and its subtitle `<space> / <tab>`. An alert Herdr gives no space and tab has no subtitle,
    and with neither its body is `<agent> needs you`.
16. **A remote agent.** When Herdr shows a space on another machine, run a test agent there (as
    in Set up, with `agent check-r`) and type `title 5 blocked`, looking away: its notification
    arrives with the body `[check-r] at work`, and a click shows it. Note whether the other Mac shows it too.

### Recall and badge

17. **Working again.** Not looking, type `working 5 blocked 10 working` into check-a: the
    notification shows, then leaves Notification Center within a few seconds of `working`.
18. **Seen after finishing.** check-a is `working` from step 17. Type `5 idle` and look away:
    `check-a finished` arrives. Then show its tab with Herdr in front: Herdr turns it `idle`
    and its notification leaves Notification Center within a few seconds.
19. **Blocked and finished keep it.** Type `working 5 idle 10 blocked` into check-a and look
    away: `check-a finished` arrives, and about 10 seconds later it is replaced by
    `check-a needs you`, not removed; Notification Center holds one notification for check-a
    throughout.
20. **Closed.** Open a fourth tab in `[check] space`, define `agent` there as in Set up, run
    `agent check-c` and type `5 blocked`, looking away: its notification arrives and the badge
    goes up by one. Close that tab: the notification leaves within a few seconds and the badge
    goes back down by one. check-a and check-b go on, as nothing else uses that tab.
21. **The count.** Type `blocked` into check-a and into check-b, whatever they were: the badge
    shows `2`. Then give check-a a sub-agent with a pane in check-a's tab, from the helper, with
    `<check-a>` the address noted in Set up:

    ```sh
    A=<check-a>
    label() { hc get "$A" --json | node -e 'console.log(JSON.parse(require("fs").readFileSync(0, "utf8")).labels["herdr." + process.argv[1]])' "$1"; }
    hc run --bg --no-notify --parent "$A" --label herdr.space="$(label space)" --label herdr.tab="$(label tab)" -- sh -c "printf '\033]7501;state=blocked:app=check-sub\007'; sleep 600"
    ```

    It prints `<its address> started`. The labels name check-a's space and tab, so its pane
    opens there and nowhere else; with a pane, Herdr lists it in `agents()`, and only the mod's
    rule for sub-agents keeps it out of the count. `--no-notify` keeps `hc` from typing notes
    into check-a. Check: check-a's tab shows a second pane, check-sub, `blocked`;
    `herdr-app ls` lists its address in check-a's `sub_agents`; the badge stays `2` and no
    notification comes for it. Type `error` into check-b: the badge stays `2`. Type `working`
    into check-a and check-b: the badge goes. End the sub-agent with `hc kill <its address>`:
    its pane closes.
22. **Herdr restarts.** Type `5 blocked` into check-a and look away. With its notification in
    Notification Center, quit Herdr (cmd-Q) and open it again: after 10 seconds the notification
    is still there and the badge shows `1` again. Then type `working`: it leaves.

### When the app can't send

23. **Notifications off.** Turn Allow notifications off for Herdr Notification in System
    Settings › Notifications. Wait 60 seconds. Type `working 5 blocked` into check-a and switch
    Herdr to another tab, keeping Herdr in front: a card in the window shows the title, the body
    and
    `Notifications are off or not yet allowed: System Settings › Notifications › Herdr Notification.`;
    no system notification. A click on the card shows check-a. Turn notifications on, wait 60
    seconds, and type `working 5 blocked` again, switching away: this alert is a system
    notification.
24. **App moved away.** `mv ~/Applications/Herdr\ Notification.app "$K"/`, then an alert as in
    step 23 (`working 5 blocked`, switching tabs): a card shows with
    `Herdr Notification cannot run: run node install.mjs again.` (or, before the next check,
    `Herdr Notification failed (exit 127).`), and no system notification. Move it back
    (`mv "$K/Herdr Notification.app" ~/Applications/`), wait 60 seconds: the next alert is a
    system notification again.
25. **The send's limit and its records pass their tests.** `bun test ./mods/agent-notification/core`
    ends with `0 fail`. Among them: an app that runs past 5 s leaves a `timeout` record, a
    non-zero exit leaves one with its code, each record is shown once as a fallback toast, an agent
    alert passes no `-sound`, so it makes no sound, and an alert whose terminal gives no status
    message or title, or is not in Herdr's list, sends the body as the message with no subtitle.

### General notifications

26. **Drawn in the window, as Herdr draws them.** Make a mod that posts three, in a folder this
    run makes (`mkdir` stops with `File exists` when an `an-check` folder is already there:
    then pick another name and use it below):

    ```sh
    M=~/.config/herdr-app/mods/an-check
    mkdir "$M"
    printf '{ "place": "none" }\n' > "$M/mod.json"
    cat > "$M/main.js" <<'EOF'
    import { View, div } from "gpui-kit";
    import { notify } from "herdr";

    export default class Check extends View {
      init() {
        notify({ title: "Check: general", body: "line 1\nline 2\nline 3\nline 4\nline 5", level: "success", timeout: 60000, action: { name: "space.new", args: { name: "an-check-clicked" } } });
        notify({ title: "Check: login", body: "an-check needs login; run hc machine login an-check", level: "warning", timeout: 60000 });
        notify({ title: "Check: icon", body: "closes by itself after 3 s", level: "info", icon: "icons/agent.svg", timeout: 3000 });
      }

      render() {
        return div();
      }
    }
    EOF
    herdr-app do tab.new --mod an-check
    ```

    `"place": "none"` matters: without it Herdr adds a block for the mod to the layout in use and
    writes the file. When `tab.new` says `no mod "an-check"`, Herdr hasn't seen the folder yet:
    run it again a second later. Three cards show in the window, and no system notification.
    "Check: icon" shows Herdr's agent icon where the others have a colored dot, and closes by
    itself about 3 seconds after it shows, before the other two. "Check: general" has a colored
    dot, its title and its first lines; the lines that don't fit the 340×72 card are cut. The
    login card shows `an-check needs a login: run`, `hc machine login an-check` and `Copy`.
    Click `Copy`: it says `Copied` and `pbpaste` prints `hc machine login an-check`. Click
    the general card: a space `an-check-clicked` opens and the card closes. Clean up: close that
    space and the `an-check` tab, then remove what this step made and the two files Herdr wrote
    when it loaded the mod:
    `rm "$M/mod.json" "$M/main.js" "$M/gpui-kit.d.ts" "$M/jsconfig.json" && rmdir "$M"`.

### Install again and uninstall

27. **A second install changes nothing.** `node install.mjs` prints `<app>: already the same.`,
    `0 files updated, N already the same.`, `<record>: already the same.`,
    `<L>: already set up.` and `Installed.`. `same "$K/layout-before.json" "$L" installed` prints
    `same`: one toast and one watch block, as after step 7. Notifications are still allowed.
28. **Uninstall removes what it put there.** `node install.mjs --uninstall` prints
    `<L>: "toast": "agent-notification" and the watch block "agent-notification-watch" removed.`,
    `removed.` for the mod's folder, the app and the record, and `Uninstalled.`; `echo $?`
    prints `0`. `same "$K/layout-before.json" "$L"` prints `same`, unless you changed the
    layout meanwhile. The three paths of step 1 are gone again.
29. **After uninstalling.** Type `working 5 blocked` into check-a and look away: Herdr shows its
    own toast, and no system notification comes. Notifications already in Notification Center
    stay, and so does the Dock badge's number; both are expected.
30. **Uninstalling again.** `node install.mjs --uninstall` prints `not found` for each, and
    `Uninstalled.`; `echo $?` prints `0`.

Clean up: close `[check] space` (it ends the test agents), remove what this run set aside with
`rm "$K/layout-before.json" && rmdir "$K"`, and turn Herdr's sounds back on.
