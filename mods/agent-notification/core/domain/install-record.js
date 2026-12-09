// The install record: what the installer leaves for the mod under the app home. install.mjs
// writes it and the mod reads it, both through this module, so its place and keys have one source.
export const MOD = "agent-notification";

// Under the app home (appHome(), or the installer's HERDR_APP_HOME / ~/.config/herdr-app).
export const RECORD = `data/${MOD}/install.json`;

// installRecord({ notifier, notifierApp, notifierVersion, herdrApp, layout }) → the record's text.
//   notifier: the notification app's executable, which the mod runs. notifierApp: the app,
//   which --uninstall removes. notifierVersion: the terminal-notifier release it was built from.
//   herdrApp: herdr-app as found on PATH, which a notification's click runs. layout: the layout
//   the mod was set up in, null while none is.
export function installRecord({ notifier, notifierApp, notifierVersion, herdrApp, layout }) {
  return JSON.stringify({ notifier, notifierApp, notifierVersion, herdrApp, layout }, null, 2) + "\n";
}

const isPath = (value) => typeof value === "string" && value.startsWith("/");
const textOr = (value, kind) => (typeof value === kind ? value : null);

// readRecord(text) → { record } or { problem }. text: the file's text, null when there is none.
//   problem "missing": no record. "unreadable": not a JSON object. "incomplete": notifier or
//   herdrApp, the two paths the mod runs, is not an absolute path.
//   record: the five keys; notifierApp, notifierVersion and layout are null when not text.
export function readRecord(text) {
  if (text === null || text === undefined) return { problem: "missing" };
  let value;
  try { value = JSON.parse(text); } catch { return { problem: "unreadable" }; }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return { problem: "unreadable" };
  if (!isPath(value.notifier) || !isPath(value.herdrApp)) return { problem: "incomplete" };
  return {
    record: {
      notifier: value.notifier,
      notifierApp: textOr(value.notifierApp, "string"),
      notifierVersion: textOr(value.notifierVersion, "string"),
      herdrApp: value.herdrApp,
      layout: textOr(value.layout, "string"),
    },
  };
}
