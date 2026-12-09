// Which notifications are agent alerts, and the group key their system notification goes under.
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

// One system notification per agent: sending under the same key replaces the last one, and
// removing the key takes it away. Herdr's address is used as given, a remote one's machine too.
export const groupKey = (terminal) => `${MOD}:${terminal}`;
