import { test } from "node:test";
import assert from "node:assert/strict";
import { RecallQueue, FIRST_RETRY_MS, LONGEST_RETRY_MS, RECALL_TRIES } from "./recall-queue.js";

// Herdr's live lists (herdr.d.ts AgentInfo, `hc ls --json`, machines()), cut to the keys read.
const lists = (agents, machines = [{ name: null, layout: "ready" }]) => ({
  agents: agents.map(([address, status, seq]) => ({ address, status, seq, pane: "p1", space: "s1", tab: "c1", app: "claude-code", focused: false })),
  terminals: agents.map(([address]) => ({ address, state: "live" })),
  machines,
});

// A Herdr whose lists change as the test says, a clock, and a notification app that records
// each removal. fail: addresses whose next removals reject, as many times as given.
function world(agents, machines) {
  const w = {
    now: 0,
    lists: lists(agents, machines),
    removed: [],
    tried: [],
    fail: new Map(),
    before: null,
    live: () => w.lists,
    clock: () => w.now,
    remove: async (address) => {
      w.tried.push(address);
      if (w.before) w.before(address);
      const left = w.fail.get(address) ?? 0;
      if (left > 0) {
        w.fail.set(address, left - 1);
        throw new Error("-remove exited 1");
      }
      w.removed.push(address);
    },
  };
  w.run = (q) => q.run({ live: w.live, remove: w.remove, now: w.clock });
  return w;
}

test("an agent that calls the person again while earlier removals run keeps its new notification", async () => {
  const w = world([["t1", "working", 2], ["t2", "working", 4]]);
  // The first removal takes a while; meanwhile t2 is blocked again and its new alert is sent.
  w.before = (address) => { if (address === "t1") w.lists = lists([["t1", "working", 2], ["t2", "blocked", 5]]); };
  const q = new RecallQueue();
  q.add(["t1", "t2"]);
  await w.run(q);
  assert.deepEqual(w.removed, ["t1"]);
  assert.equal(q.size, 0, "the queue does not hold on to it either");
});

test("an agent not listed waits in the queue while it cannot be judged gone, and goes once it can", async () => {
  const machines = (layout) => [{ name: null, layout: "ready" }, { name: "imac-i7", layout }];
  const w = world([], machines("unavailable"));
  const q = new RecallQueue();
  q.add(["imac-i7/t11z"]);
  await w.run(q);
  assert.deepEqual([w.tried, q.size], [[], 1]);
  w.lists = lists([], machines("ready"));
  await w.run(q);
  assert.deepEqual(w.removed, ["imac-i7/t11z"]);
});

test("a failed removal stays queued and is tried again later, without holding back the others", async () => {
  const w = world([]);
  w.fail.set("t1", 1);
  const q = new RecallQueue();
  q.add(["t1", "t2"]);
  await w.run(q);
  assert.deepEqual(w.removed, ["t2"]);
  w.now = FIRST_RETRY_MS - 1;
  await w.run(q);
  assert.deepEqual(w.tried, ["t1", "t2"], "not again before its wait is over");
  w.now = FIRST_RETRY_MS;
  await w.run(q);
  assert.deepEqual(w.removed, ["t2", "t1"]);
  assert.equal(q.size, 0);
});

test("an address whose removal keeps failing is dropped after RECALL_TRIES tries", async () => {
  const w = world([]);
  w.fail.set("t1", Infinity);
  const q = new RecallQueue();
  q.add(["t1"]);
  for (let i = 0; i < RECALL_TRIES + 2; i += 1) {
    await w.run(q);
    w.now += LONGEST_RETRY_MS;
  }
  assert.equal(w.tried.length, RECALL_TRIES);
  assert.equal(q.size, 0);
});

test("an address queued again while it waits to be tried again keeps its wait", async () => {
  const w = world([]);
  w.fail.set("t1", 1);
  const q = new RecallQueue();
  q.add(["t1"]);
  await w.run(q);
  q.add(["t1"]);
  await w.run(q);
  assert.deepEqual(w.tried, ["t1"]);
});
