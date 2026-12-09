// Which agents' system notifications to recall, and what the Dock badge counts, from Herdr's live
// agents(), terminals() and machines(). Herdr's own alert rule is src/model.rs alert: blocked and
// error call the person, finishing unseen leaves "done"; working and idle call nobody.

// The states in which no alert calls the person: a notification left from before is recalled.
export const CALM = ["working", "idle"];

// The states the badge counts. agents() shows error as blocked; error is kept in case it shows.
const BLOCKED = ["blocked", "error"];

// machineOf(address) → the machine a terminal address names ("imac-i7/t11z"), or null for this
// computer's bare one ("t6wk"): machines() names this computer null too.
export function machineOf(address) {
  const slash = address.lastIndexOf("/");
  return slash < 0 ? null : address.slice(0, slash);
}

const isObject = (value) => typeof value === "object" && value !== null;
const listOf = (value) => (Array.isArray(value) ? value.filter(isObject) : []);

// readLists({ agents, terminals, machines }) → what the recall and the badge go by:
//   agents: Map address → { status, seq } of the top-level agents. A sub-agent (a terminal with a
//     parent, as Herdr's src/window.rs tend_terminals tells them) is left out: Herdr alerts none.
//   blocked: how many of those are blocked or error.
//   loading: a machine's layout is still loading, so its agents may not be listed yet.
//   unavailable: the machines (null: this computer) whose layout is unavailable.
export function readLists({ agents, terminals, machines }) {
  const sub = new Set(listOf(terminals)
    .filter((t) => typeof t.address === "string" && typeof t.parent === "string" && t.parent !== "")
    .map((t) => t.address));
  const top = new Map();
  for (const a of listOf(agents)) {
    if (typeof a.address !== "string" || typeof a.status !== "string" || sub.has(a.address)) continue;
    top.set(a.address, { status: a.status, seq: typeof a.seq === "number" ? a.seq : null });
  }
  const ms = listOf(machines);
  return {
    agents: top,
    blocked: [...top.values()].filter((a) => BLOCKED.includes(a.status)).length,
    loading: ms.some((m) => m.layout === "loading"),
    unavailable: ms.filter((m) => m.layout === "unavailable").map((m) => m.name ?? null),
  };
}

// recall(known, lists) → { known, recall }
//   known: what the last call returned as known (a new Map at first). lists: readLists()'s.
//   recall: the addresses whose notification goes: an agent now working or idle that changed
//     since last seen (its status, or its seq, which Herdr bumps on every change of state, so a
//     short blocked between two looks counts), and an agent no longer listed. An agent seen for
//     the first time keeps its notification, so one sent before Herdr started stays while valid.
//     Nothing is judged gone while a machine is loading, nor an agent of an unavailable machine:
//     those stay known until they can be judged.
//   known: the state to pass to the next call.
export function recall(known, lists) {
  const next = new Map();
  const out = [];
  for (const [address, now] of lists.agents) {
    next.set(address, now);
    const before = known.get(address);
    if (before && CALM.includes(now.status) && (before.status !== now.status || before.seq !== now.seq)) out.push(address);
  }
  for (const [address, before] of known) {
    if (lists.agents.has(address)) continue;
    if (lists.loading || lists.unavailable.includes(machineOf(address))) next.set(address, before);
    else out.push(address);
  }
  return { known: next, recall: out };
}

// badgeText(blocked) → what setBadge() is given: the count, or null to clear the badge.
export const badgeText = (blocked) => (blocked > 0 ? String(blocked) : null);
