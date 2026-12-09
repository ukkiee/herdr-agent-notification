import { test } from "node:test";
import assert from "node:assert/strict";
import { readLists, recall, badgeText, machineOf } from "./recall.js";

// Herdr-shaped live lists. agents(): herdr.d.ts AgentInfo, which Herdr builds only for terminals
// in a pane (src/window.rs publish_model). terminals(): `hc ls --json` records, a sub-agent's with
// `parent`. machines(): { name, layout }, name null for this computer.
let nextSeq = 1;
function agent(address, status, seq = nextSeq++) {
  return {
    address, pane: `p-${address}`, space: "s1", space_name: "an-test", tab: "c1", tab_index: 1, tab_name: "1",
    status, since: 1796805591383, app: "claude-code", program: "claude", title: "", pane_name: null, seq, pinned: false, focused: false,
  };
}
const terminal = (address, parent) => ({ address, agent: "claude-code", cwd: "/tmp", state: "live", turn: 1, where: "an-test / 1", ...(parent ? { parent } : {}) });
const HERE = { name: null, layout: "ready" };

function lists(agents, { machines = [HERE], parents = {} } = {}) {
  return { agents, terminals: agents.map((a) => terminal(a.address, parents[a.address])), machines };
}

// Runs the lists through recall() in order, from nothing known, and gives each step's recalls.
function steps(...all) {
  let known = new Map();
  return all.map((l) => {
    const r = recall(known, readLists(l));
    known = r.known;
    return r.recall;
  });
}

test("an agent that turns working or idle from blocked or done has its notification recalled", () => {
  for (const [from, to] of [["blocked", "working"], ["blocked", "idle"], ["done", "working"], ["done", "idle"]]) {
    const [, second] = steps(lists([agent("t1", from, 1)]), lists([agent("t1", to, 2)]));
    assert.deepEqual(second, ["t1"], `${from} → ${to}`);
  }
});

test("a change between blocked and done, or a change Herdr reports as error, recalls nothing", () => {
  const [, a, b, c] = steps(
    lists([agent("t1", "blocked", 1)]),
    lists([agent("t1", "done", 2)]),
    lists([agent("t1", "blocked", 3)]),
    lists([agent("t1", "error", 4)]),
  );
  assert.deepEqual([a, b, c], [[], [], []]);
});

test("a blocked spell seen only through seq, between two looks at working, still recalls", () => {
  // The timer can miss a short blocked: Herdr counts every change of state in seq.
  const [, second] = steps(lists([agent("t1", "working", 5)]), lists([agent("t1", "working", 7)]));
  assert.deepEqual(second, ["t1"]);
});

test("the same lists seen again recall nothing", () => {
  const l = lists([agent("t1", "idle", 3), agent("t2", "working", 4)]);
  assert.deepEqual(steps(l, l, l), [[], [], []]);
});

test("agents seen for the first time keep their notifications, as after Herdr starts", () => {
  const [first] = steps(lists([agent("t1", "blocked"), agent("t2", "done"), agent("t3", "idle"), agent("t4", "working")]));
  assert.deepEqual(first, []);
});

test("an agent gone from the list has its notification recalled, whatever it was", () => {
  const [, second] = steps(lists([agent("t1", "blocked"), agent("imac-i7/t11z", "done"), agent("t3", "working")]), lists([]));
  assert.deepEqual(second.sort(), ["imac-i7/t11z", "t1", "t3"]);
});

test("while any machine's layout is loading nothing is judged gone, and it is judged once loaded", () => {
  const nuc = (layout) => [HERE, { name: "nuc-pro", layout }];
  const [, loading, loaded] = steps(
    lists([agent("t1", "blocked"), agent("nuc-pro/t2", "done")]),
    lists([], { machines: nuc("loading") }),
    lists([], { machines: nuc("ready") }),
  );
  assert.deepEqual(loading, [], "this computer's agents wait for another machine's loading too");
  assert.deepEqual(loaded.sort(), ["nuc-pro/t2", "t1"]);
});

test("an agent on an unavailable machine is not judged gone until that machine is back", () => {
  const imac = (layout) => [HERE, { name: "imac-i7", layout }];
  const [, away, back] = steps(
    lists([agent("imac-i7/t11z", "blocked"), agent("t1", "done")], { machines: imac("ready") }),
    lists([], { machines: imac("unavailable") }),
    lists([], { machines: imac("ready") }),
  );
  assert.deepEqual(away, ["t1"], "this computer's agent is gone; the unavailable machine's is not");
  assert.deepEqual(back, ["imac-i7/t11z"]);
});

test("a status change still recalls while a machine is loading", () => {
  const [, second] = steps(lists([agent("t1", "blocked", 1)]), lists([agent("t1", "working", 2)], { machines: [{ name: null, layout: "loading" }] }));
  assert.deepEqual(second, ["t1"]);
});

test("sub-agents are left alone: Herdr sends them no alert", () => {
  const parents = { t9: "t1" };
  const [, second, third] = steps(
    lists([agent("t1", "working", 1), agent("t9", "blocked", 2)], { parents }),
    lists([agent("t1", "working", 1), agent("t9", "working", 3)], { parents }),
    lists([agent("t1", "working", 1)], { parents }),
  );
  assert.deepEqual([second, third], [[], []]);
});

test("the badge counts top-level agents that are blocked or error, and none clears it", () => {
  const parents = { t9: "t1", "imac-i7/t12": "imac-i7/t11z" };
  const l = lists([
    agent("t1", "blocked"), agent("t2", "error"), agent("t3", "done"), agent("t4", "working"), agent("t5", "idle"),
    agent("imac-i7/t11z", "blocked"), agent("t9", "blocked"), agent("imac-i7/t12", "error"),
  ], { parents, machines: [HERE, { name: "imac-i7", layout: "ready" }] });
  assert.equal(readLists(l).blocked, 3);
  assert.equal(badgeText(3), "3");
  assert.equal(badgeText(readLists(lists([agent("t1", "done")])).blocked), null);
});

test("a remote address names its machine; a bare one is this computer", () => {
  assert.equal(machineOf("imac-i7/t11z"), "imac-i7");
  assert.equal(machineOf("t6wk"), null);
});
