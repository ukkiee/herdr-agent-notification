# Agent Notification

**English** | [한국어](README.ko.md)

A mod for the [Herdr](https://herdr.dev) desktop app (0.1.16 or newer), macOS only. It sends
Herdr's agent alerts (an agent needs you, or finished while you weren't looking) to macOS
Notification Center, so you see them while you work in another app.

![Two agent alerts from Herdr Notification in macOS Notification Center](preview.png)

**Contents:** [What it does](#what-it-does) · [Install](#install) · [Use](#use) ·
[Uninstall](#uninstall) · [Troubleshooting](#troubleshooting) ·
[What it changes on your Mac](#what-it-changes-on-your-mac) · [Contributing](#contributing) ·
[License](#license)

## What it does

- **Agent alerts become system notifications.** They show under the name "Herdr Notification"
  with Herdr's icon, whether the Herdr window is in front or not. The title is the one Herdr's
  own toast shows (the agent's name). The body is what the agent says it is doing (its status
  message), or else its terminal's title, with the space and the tab above it. With neither,
  the body is the space and the tab, as in Herdr's toast. An alert that comes without a space
  and a tab has nothing above the body, and with neither its body is the title.
- **A click takes you there.** Herdr comes to the front and shows that agent, in a space on
  another machine too.
- **One notification per agent.** A new alert from the same agent replaces the last one, so
  a blocked alert turns into a finished alert when the agent finishes.
- **Old alerts go away.** When an agent works again, goes idle (you looked at it after it
  finished) or its terminal closes, its notification is removed from Notification Center.
- **The Dock badge counts blocked agents.** The number on Herdr's Dock icon is how many
  top-level agents are blocked; sub-agents are not counted. With none, the badge goes.
- **No sound.** Herdr plays its own sound, as its settings say.
- **Other notifications stay in the window.** Herdr's own errors and notices, and other mods'
  notifications, show as Herdr's toast in the window, as before. A notification whose click
  goes to an agent (`agent.focus` with a terminal) is an agent alert whoever sends it, so
  another mod's notification like that becomes a system notification too.

Herdr decides when to alert, not this mod. Herdr sends no alert for an agent you are looking at
(the window is in front and the agent is on screen) or for a sub-agent, so neither gets a
system notification.

## Install

Needs:

- **macOS** and the Herdr app **0.1.16 or newer**, with its window open.
- **`herdr-app` on your `PATH`.** Herdr makes `~/.local/bin/herdr-app` each time it starts.
- **Node**, to run the installer. No Homebrew or Xcode.
- **A personal layout in use.** The layouts Herdr ships (`main`, `terminals`, `win98`) are
  read-only. Clone one first: `herdr-app do layout.clone --name <name>` makes `<name>-copy`
  and switches to it.
- **A connection to GitHub**, where the installer downloads terminal-notifier 3.1.0.

```sh
git clone https://github.com/ukkiee/herdr-agent-notification
cd herdr-agent-notification && node install.mjs
```

`install.mjs`:

1. **Checks before it writes.** It finds Herdr by its bundle ID `dev.herdr.app` (Spotlight,
   then `/Applications` and `~/Applications`) and checks its version. It downloads
   terminal-notifier 3.1.0 from GitHub and checks the zip's SHA-256 against
   `e969d4ae20287da1ba55495ae31dcedd8e9069deb8ce4eed24f6561a5fc3e4d5`. It runs
   `herdr-app check` on the mod, last. When a check before it fails, it stops and says
   `Nothing was changed.` When `herdr-app check` fails, it stops with the check's report and
   exit code, without that line; the check has written `gpui-kit.d.ts` and `jsconfig.json` into
   the repository's `mods/agent-notification/`, as it does when it passes (git ignores them).
2. **Builds the notification app** `~/Applications/Herdr Notification.app` from that release:
   renamed "Herdr Notification", given its own bundle ID and Herdr's icon (`Herdr.icns`), and
   signed ad hoc on your Mac. It runs on Apple silicon and Intel.
3. **Copies the mod** into `~/.config/herdr-app/mods/agent-notification` (or under
   `$HERDR_APP_HOME`), leaving out the tests.
4. **Writes the install record** `data/agent-notification/install.json` under the same app
   home: where the notification app and `herdr-app` are.
5. **Sets up the layout in use**: `"toast": "agent-notification"` at its root, so Herdr hands
   this mod every notification, and a 0 px watch block, `agent-notification-watch`, that
   removes old notifications and keeps the badge. Nothing else in the layout changes.

It ends with `Installed.` **Run it again after `git pull` to update.** A second run adds
nothing twice: it says `already the same` and `already set up` for what is there.

It sets up no layout, and prints a note saying how, when:

- **the layout in use is one Herdr ships**: clone it, then run the installer again;
- **the layout already has another `"toast"` mod**: it is left as it is;
- **no Herdr window answers**: open Herdr, then run the installer again.

Only the layout in use is set up. **Switch to another layout later, and run the installer again
while it shows.**

### Intel Macs

Herdr publishes no Intel build of the app, and its install script stops on an Intel Mac. Build
Herdr from its source instead. The installer takes a source build:

- **It finds it by bundle ID**, in `~/Applications` too.
- **It can't read its version**: a source build says `0.0.1`. The installer prints a
  `Warning:` line with what `herdr-app --version` says and goes on. Make sure your build is
  0.1.16 or newer.
- **The notification app is the same.** The terminal-notifier release holds both x86_64 and
  arm64, so no build tools are needed for it.

### Notification permission

macOS asks once whether "Herdr Notification" may show notifications. Until the app has sent one,
macOS has not asked, so the mod sends one, "Agent alerts will show here.", when it starts. Allow
it.

Until notifications are allowed, agent alerts show in the Herdr window, with a line saying where
to turn them on. To change it later: **System Settings › Notifications › Herdr Notification**.
The mod checks the permission when it starts and every 60 seconds.

## Use

- **Stack Herdr's notifications as one group.** By default macOS can show each agent's
  notification on its own. To stack them all under one, set **System Settings › Notifications
  › Herdr Notification › Notification grouping** to **By Application**. The installer reminds you and
  leaves this setting to you.
- **Click a notification** to bring Herdr to the front on that agent.
- **Every Mac with the mod alerts.** When the mod is installed on several Macs and their Herdr
  shows the same space, the same agent alert comes on each of those Macs that isn't showing that
  agent. A Mac whose Herdr window is in front with the agent on screen gets none. Each Mac keeps
  its own notifications, so the Mac in front of you shows it once. When the agent works again or
  its terminal closes, its notification goes from every Mac. When it goes idle, the notification
  goes from a Mac whose Herdr shows the agent as idle, and can stay on a Mac whose Herdr still
  shows it as finished. Uninstalling on one Mac doesn't stop the others.
- **Banners or alerts, and the lock screen**, are set in the same place in System Settings.
- **A locked Mac can show the alert on its lock screen**, with the agent's name, its status
  message or terminal title, the space and the tab. To keep it off a Mac, turn off showing on the lock screen there, on that Mac.
- **Other notifications are cut to one card.** Herdr gives a toast mod other than its own a
  fixed 340×72 card, so a long notification from another mod or from Herdr shows the lines
  that fit and the rest is cut off. Herdr's own toast grows to fit; this one can't.
- **A machine that needs a login** still gets its toast with the `hc machine login` command
  and a Copy button.

## Uninstall

```sh
node install.mjs --uninstall
```

It removes only what an install put there, and prints `removed` or `not found` for each:

- **From every personal layout**: `"toast"` when its value is `agent-notification`, and the
  watch block `agent-notification-watch`. Another toast mod and the rest of the layout stay.
- **The mod's folder**, unless it is a link (a developer's link to a checkout), which stays.
- **The notification app**, only when its bundle ID is this mod's.
- **The install record**, and the failure records the mod left.

It ends with `Uninstalled.` What it leaves gets a `Note:` line.

After it:

- **Herdr shows agent alerts as its own toasts** in the window again.
- **Notifications already in Notification Center stay.** Clear them there.
- **The Dock badge keeps the number it had** when the mod was removed.

## Troubleshooting

**An agent alert shows in the Herdr window, not as a system notification.** The line under it
says why:

- **`Notifications are off or not yet allowed: System Settings › Notifications › Herdr Notification.`**
  Allow notifications there. The mod sees the change within 60 seconds.
- **`Herdr Notification cannot run: run node install.mjs again.`** The app is missing or
  doesn't start. Run the installer again.
- **`Agent Notification is not set up: run node install.mjs.`** The install record is
  missing.
- **`Herdr Notification did not answer within 5 s.`** The app was stopped after 5 seconds.
- **`Herdr Notification failed (exit N).`** The app ended with that exit code.

An alert with no line under it came before the mod had checked anything, just after Herdr
started.

**Alerts show as Herdr's own toasts, no notification at all.** The layout in use is not set up:
a layout Herdr ships, one with another toast mod, or one you switched to after installing. Run
`node install.mjs` and read its notes.

**The body shows only the space and the tab.** The agent gave no status message and its
terminal has no title, as far as Herdr's list of terminals showed when the alert came. The
mod reads that list as it sends and asks nothing else.

**Notifications pile up one per agent instead of in one stack.** Set Notification grouping to
By Application (see [Use](#use)).

**The installer stops.** It says why, and `Nothing was changed.` when it stopped before
writing. A failed `herdr-app check` shows the check's own report instead (see
[Install](#install)):

- **`herdr-app not found on PATH`**: start Herdr once, put `~/.local/bin` on your `PATH`,
  run it again.
- **`Agent Notification needs Herdr 0.1.16 or newer`**: update Herdr (Settings > Updates).
- **`... has SHA-256 ..., not the expected ...`**: the downloaded file is not the release the
  installer trusts. It is not used.
- **`... has bundle ID ..., not io.github.ukkiee.herdr-notification`**: another app is at
  `~/Applications/Herdr Notification.app`. Move it away and run the installer again.

**Notifications stopped after an update.** When the installer printed
`built from terminal-notifier 3.1.0 with ...'s icon`, it replaced the app. Check that
notifications are still allowed in System Settings › Notifications › Herdr Notification.

## What it changes on your Mac

- **`~/Applications/Herdr Notification.app`**, the notification app.
- **Herdr's app home** (`~/.config/herdr-app`, or `$HERDR_APP_HOME`): the mod in
  `mods/agent-notification/`, the install record in `data/agent-notification/install.json`,
  and, when a send fails, one file per alert in `data/agent-notification/failed/`, which the
  mod reads, shows in the window and deletes.
- **The personal layout in use**: `"toast"` and the watch block (see [Install](#install)).
  Every notification in Herdr, other mods' included, then goes through this mod.
- **Herdr's shared state**: the key `agent-notification.ready`, whether the notification app
  can take an alert.
- **Herdr's Dock badge.**
- **Programs it runs**: the notification app, to send, remove and check notifications, and,
  when you click one, `herdr-app do agent.focus --terminal <address>`. The mod opens no network
  connection; the installer downloads one file from GitHub.

How it is built and what to watch for: [RECIPE.md](RECIPE.md).

## Contributing

Bug reports, ideas and pull requests are welcome, in English or Korean.
[CONTRIBUTING.md](CONTRIBUTING.md) says how to set up, test and send a change.

## License

MIT, see [LICENSE](LICENSE).

The notification app is built from [terminal-notifier](https://github.com/julienXX/terminal-notifier)
3.1.0, which is under the MIT license and is downloaded at install time, not kept in this
repository. Its license says:

> All the works are available under the MIT license. Except for ‘Terminal.icns’, which is a
> copy of Apple’s Terminal.app icon and as such is copyright of Apple.
>
> Copyright (C) 2012-2016 Eloy Durán eloy.de.enige@gmail.com, Julien Blanchard julien@sideburns.eu
