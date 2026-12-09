// Agent Notification: Herdr's agent alerts as macOS notifications.
// One mod in two roles, told apart by props:
// - toast copy: the layout's "toast" makes Herdr open one copy for every notification, with the
//   notification as props (core/app/toast.js openToast). An agent alert the notification app
//   may take is closed at once and sent; anything else is drawn in the window (toast-view.js).
// - watch copy: the layout's 0 px block (core/domain/layout.js) keeps the ready state toast
//   copies read, and shows in the window the alerts whose send failed (core/app/watch.js).
import { View, div } from "gpui-kit";
import { props, closeOverlay, run, theme, shared, setShared, notify, appHome, checking, watchFolder } from "herdr";
import { isWatch } from "./core/domain/layout.js";
import { READY_KEY } from "./core/domain/ready.js";
import { openToast } from "./core/app/toast.js";
import { checkReady, takeFailures, CHECK_EVERY_MS } from "./core/app/watch.js";
import { appFiles, dataFolder } from "./adapters/out/app-files.js";
import { diagnose, ask, send } from "./adapters/out/notifier-runner.js";
import { renderToast } from "./adapters/in/toast-view.js";

export default class AgentNotification extends View {
  init(_given, cx) {
    const given = props() ?? {};
    if (isWatch(given)) {
      this.startWatch(cx);
      return;
    }
    const plan = openToast({ props: given, ready: shared(READY_KEY), appHome: appHome(), now: Date.now() });
    if (plan.kind === "send") {
      // Closed before the send: an open copy shows as an empty card (Phase 0, P0-2).
      closeOverlay(plan.overlay);
      if (!checking()) send(plan);
      return;
    }
    this.toast = plan.kind === "draw" ? plan.toast : null;
    this.copied = false;
  }

  startWatch(cx) {
    this.watching = true;
    if (checking()) return;
    this.files = appFiles(appHome());
    this.asked = false;
    this.busy = false;
    this.again = false;
    cx.timer.every(CHECK_EVERY_MS, (cx) => this.tick(cx));
    this.tick(cx);
    // The record being written and a send failing both change this folder: look again at once.
    // A change between two watches is picked up by the next tick.
    cx.spawn(async (cx) => {
      for (;;) {
        try { await watchFolder(dataFolder(appHome())); } catch { return; }
        this.tick(cx);
      }
    });
  }

  // Checks the ready state and takes the failure records, one run at a time.
  tick(cx) {
    if (this.busy) {
      this.again = true;
      return;
    }
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const { state, ask: asker } = await checkReady({ ...this.files, diagnose, now: () => Date.now() });
        setShared(READY_KEY, state);
        if (asker !== null && !this.asked) {
          this.asked = true;
          // The app waits for the person's answer; then the state is checked again.
          cx.spawn(async (cx) => {
            try { await ask(asker); } catch {}
            this.tick(cx);
          });
        }
        for (const spec of await takeFailures(this.files)) notify(spec);
      } finally {
        this.busy = false;
        if (this.again) {
          this.again = false;
          this.tick(cx);
        }
      }
    });
  }

  render() {
    if (this.watching || !this.toast) return div();
    const toast = this.toast;
    return renderToast(toast, theme(), {
      copied: this.copied,
      open: () => {
        if (toast.action) run(toast.action.name, toast.action.args);
        closeOverlay(toast.overlay);
      },
      copy: (cx) => {
        cx.write_to_clipboard(toast.login.command);
        this.copied = true;
        cx.notify();
      },
    });
  }
}
