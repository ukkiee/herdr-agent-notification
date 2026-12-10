// Which notifications are agent alerts, what the agent says for its system notification, and the
// group key that notification goes under.
import { MOD } from "./install-record.js";

// The prop a fallback toast carries: an agent alert the watch shows in the window because the
// system notification failed. Its value is { notice }. Herdr passes notify()'s extra keys on.
export const FALLBACK = "agentNotification";

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

// classify(props) → what a toast copy was opened for.
//   { kind: "agent", terminal, title, body, level }: an agent alert, as Herdr opens one
//     (action agent.focus with a terminal address). body is null when Herdr gave none or "".
//   { kind: "fallback", notice }: a fallback toast, which is drawn and never sent again.
//   { kind: "general" }: anything else, drawn as Herdr's own toast draws it.
export function classify(props) {
  const p = isObject(props) ? props : {};
  if (isObject(p[FALLBACK])) return { kind: "fallback", notice: typeof p[FALLBACK].notice === "string" ? p[FALLBACK].notice : null };
  const action = isObject(p.action) ? p.action : {};
  const terminal = action.name === "agent.focus" && isObject(action.args) ? action.args.terminal : undefined;
  if (typeof terminal !== "string" || terminal === "") return { kind: "general" };
  return {
    kind: "agent",
    terminal,
    title: typeof p.title === "string" ? p.title : "",
    body: typeof p.body === "string" && p.body !== "" ? p.body : null,
    level: typeof p.level === "string" ? p.level : null,
  };
}

const said = (value) => (typeof value === "string" && value.trim() !== "" ? value : null);

// messageOf(terminals, terminal) → what the agent at that address says, for its system
// notification's message: the status message it reported, else its terminal title; null for
// neither, or for an address not in the list. Text that is only whitespace counts as none.
//   terminals: Herdr's terminals() as given. An entry's `status` is a plain word; the agent's
//   own report, with its status message in `msg`, is `report`. A remote address carries its
//   machine (`imac-i7/t11z`), as in the alert.
export function messageOf(terminals, terminal) {
  const entry = Array.isArray(terminals) ? terminals.find((t) => isObject(t) && t.address === terminal) : undefined;
  if (entry === undefined) return null;
  return said(isObject(entry.report) ? entry.report.msg : null) ?? said(entry.title);
}

// One system notification per agent: sending under the same key replaces the last one, and
// removing the key takes it away. Herdr's address is used as given, a remote one's machine too.
export const groupKey = (terminal) => `${MOD}:${terminal}`;
