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
//   ready: the machines whose layout is ready.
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
    ready: ms.filter((m) => m.layout === "ready").map((m) => m.name ?? null),
  };
}

// recallNow(lists, address) → what a notification due to be recalled gets, by the lists now:
//   "go": its agent is working or idle, or is judged gone.
//   "keep": its agent calls the person again (blocked or done): the notification there now is
//     the one sent for that, and stays.
//   "wait": its agent is not listed and cannot be judged gone yet: a machine is loading, or the
//     agent's machine is unavailable.
export function recallNow(lists, address) {
  const now = lists.agents.get(address);
  if (now) return CALM.includes(now.status) ? "go" : "keep";
  return lists.loading || lists.unavailable.includes(machineOf(address)) ? "wait" : "go";
}

// recall(known, lists, ready) → { known, recall }
//   known: what the last call returned as known (a new Map at first). lists: readLists()'s.
//   ready: the machines whose layout was ready at the last call (none at first).
//   recall: the addresses whose notification goes: an agent now working or idle that changed
//     since last seen (its status, or its seq, which Herdr bumps on every change of its 7501
//     word, so a short blocked between two looks counts; seeing a done agent turns it idle with
//     the same seq), and an agent judged gone by recallNow. An agent first seen working or idle
//     goes too when its machine was ready at the last call: it came after the watch started, so
//     a blocked spell before this look can have left a notification. One first seen on a
//     machine that was not ready yet keeps its notification, so one sent before Herdr started
//     stays while valid. An agent not listed that cannot be judged gone yet stays known.
//   known: the state to pass to the next call.
export function recall(known, lists, ready = []) {
  const next = new Map();
  const out = [];
  for (const [address, now] of lists.agents) {
    next.set(address, now);
    if (!CALM.includes(now.status)) continue;
    const before = known.get(address);
    const changed = before ? before.status !== now.status || before.seq !== now.seq : ready.includes(machineOf(address));
    if (changed) out.push(address);
  }
  for (const [address, before] of known) {
    if (lists.agents.has(address)) continue;
    if (recallNow(lists, address) === "wait") next.set(address, before);
    else out.push(address);
  }
  return { known: next, recall: out };
}

// badgeText(blocked) → what setBadge() is given: the count, or null to clear the badge.
export const badgeText = (blocked) => (blocked > 0 ? String(blocked) : null);
