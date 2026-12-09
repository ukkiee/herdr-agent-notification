import { test } from "node:test";
import assert from "node:assert/strict";
import { checkReady, takeFailures, AgentWatch, RECALL_AGAIN_MS } from "./watch.js";
import { SEND_LIMIT_SECONDS, STOP_GRACE_SECONDS } from "../domain/notifier.js";
import { FALLBACK } from "../domain/alert.js";

const RECORD = JSON.stringify({ notifier: "/A/n", notifierApp: "/A", notifierVersion: "3.1.0", herdrApp: "/h", layout: "git-tools" });

test("the ready state comes from the record and the app's -diagnose", async () => {
  const asked = [];
  const r = await checkReady({ readRecordText: async () => RECORD, diagnose: async (n) => { asked.push(n); return { code: 0, stdout: "" }; }, now: () => 9 });
  assert.deepEqual(r, { state: { ok: true, checkedAt: 9, notifier: "/A/n", herdrApp: "/h" }, ask: null });
  assert.deepEqual(asked, ["/A/n"]);
});

test("no record, or one that cannot be read, is record-missing and the app is not run", async () => {
  for (const readRecordText of [async () => null, async () => { throw new Error("EACCES"); }]) {
    const r = await checkReady({ readRecordText, diagnose: async () => assert.fail("ran the app"), now: () => 1 });
    assert.deepEqual(r.state, { ok: false, reason: "record-missing", checkedAt: 1 });
  }
});

test("an app exec cannot start is app-missing", async () => {
  const r = await checkReady({ readRecordText: async () => RECORD, diagnose: async () => { throw new Error("cannot start: No such file or directory"); }, now: () => 1 });
  assert.deepEqual(r.state, { ok: false, reason: "app-missing", checkedAt: 1 });
});

// A failure folder in memory, as the watch copy's ports see it, and a show() that keeps what it
// was given. events: each removal and each show, in the order they came.
function folder(files) {
  const removed = [], shown = [], events = [];
  return {
    removed,
    shown,
    events,
    files,
    list: async () => Object.keys(files),
    read: async (name) => { if (!(name in files)) throw new Error("ENOENT"); return files[name]; },
    remove: async (name) => { if (!(name in files)) throw new Error("ENOENT"); delete files[name]; removed.push(name); events.push(`remove ${name}`); },
    show: (spec) => { shown.push(spec); events.push(`show ${spec.title}`); },
  };
}

test("each failure record is removed and shown once in the window as a fallback toast, oldest first", async () => {
  const f = folder({
    "2-o9.json": '{"reason":"timeout","code":null,"alert":{"title":"Codex finished","body":null,"terminal":"t2","level":"info"}}',
    "1-o8.json": '{"reason":"exit","code":3,"alert":{"title":"Claude Code needs you","body":"mfe / 1","terminal":"imac-i7/t11z","level":"error"}}',
    ".3-o10.json.tmp": "{",
  });
  await takeFailures(f);
  assert.deepEqual(f.shown, [
    { title: "Claude Code needs you", body: "mfe / 1", level: "error", action: { name: "agent.focus", args: { terminal: "imac-i7/t11z" } }, [FALLBACK]: { notice: "Notifications are off or not yet allowed: System Settings › Notifications › Herdr Notification." } },
    { title: "Codex finished", level: "info", action: { name: "agent.focus", args: { terminal: "t2" } }, [FALLBACK]: { notice: "Herdr Notification did not answer within 5 s." } },
  ]);
  assert.deepEqual(f.removed, ["1-o8.json", "2-o9.json"]);
  assert.deepEqual(Object.keys(f.files), [".3-o10.json.tmp"], "a record still being written stays");
  await takeFailures(f);
  assert.equal(f.shown.length, 2, "nothing is shown twice");
});

test("each record is shown as soon as it is removed, before the next one is taken", async () => {
  const f = folder({
    "1-o8.json": '{"reason":"exit","code":3,"alert":{"title":"first","terminal":"t1"}}',
    "2-o9.json": '{"reason":"exit","code":3,"alert":{"title":"second","terminal":"t2"}}',
  });
  await takeFailures(f);
  assert.deepEqual(f.events, ["remove 1-o8.json", "show first", "remove 2-o9.json", "show second"]);
});

test("a record another copy took first is not shown; one that cannot be read is shown as a lost alert", async () => {
  const f = folder({ "1-o1.json": "not json", "2-o2.json": '{"reason":"exit","code":1,"alert":{"title":"t","terminal":"t1"}}' });
  const remove = f.remove;
  f.remove = async (name) => { if (name === "2-o2.json") throw new Error("ENOENT"); return remove(name); };
  await takeFailures(f);
  assert.equal(f.shown.length, 1);
  assert.equal(f.shown[0].title, "An agent alert was not sent");
  assert.ok(f.shown[0][FALLBACK].notice);
});

// Live lists as Herdr gives them (herdr.d.ts AgentInfo, `hc ls --json`, machines()), cut to the
// keys the watch reads.
const live = (agents, machines = [{ name: null, layout: "ready" }]) => ({
  agents: agents.map(([address, status, seq]) => ({ address, status, seq, pane: "p1", space: "s1", tab: "c1", app: "claude-code", focused: false })),
  terminals: agents.map(([address]) => ({ address, state: "live" })),
  machines,
});

test("the badge is written at the first look and then only when the count changes", () => {
  const w = new AgentWatch();
  assert.deepEqual(w.observe(live([["t1", "done", 1]]), 0).badge, { text: null }, "a badge left from before is cleared");
  assert.equal(w.observe(live([["t1", "done", 1]]), 1).badge, null);
  assert.deepEqual(w.observe(live([["t1", "blocked", 2], ["t2", "error", 3]]), 2).badge, { text: "2" });
  assert.equal(w.observe(live([["t1", "blocked", 2], ["t2", "error", 3]]), 3).badge, null, "render and the timer seeing the same lists write once");
  assert.deepEqual(w.observe(live([]), 4).badge, { text: null });
});

test("a recall is made again once a send started before it can no longer land", () => {
  // A toast copy's send may still be running when the agent moves on: the app ends within the
  // limit, or is killed a grace later (notifier.js SEND_SCRIPT).
  assert.ok(RECALL_AGAIN_MS > (SEND_LIMIT_SECONDS + STOP_GRACE_SECONDS) * 1000);
  const w = new AgentWatch();
  w.observe(live([["t1", "blocked", 1], ["t2", "done", 2]]), 0);
  assert.deepEqual(w.observe(live([["t1", "working", 3]]), 1000).recall.sort(), ["t1", "t2"]);
  assert.deepEqual(w.observe(live([["t1", "working", 3]]), 1000 + RECALL_AGAIN_MS - 1).recall, []);
  assert.deepEqual(w.observe(live([["t1", "working", 3]]), 1000 + RECALL_AGAIN_MS).recall.sort(), ["t1", "t2"]);
  assert.deepEqual(w.observe(live([["t1", "working", 3]]), 1000 + 2 * RECALL_AGAIN_MS).recall, [], "once again, not every time");
});

test("a recall is not made again for an agent that calls the person once more", () => {
  const w = new AgentWatch();
  w.observe(live([["t1", "blocked", 1]]), 0);
  assert.deepEqual(w.observe(live([["t1", "idle", 2]]), 10).recall, ["t1"]);
  w.observe(live([["t1", "blocked", 3]]), 20);
  assert.deepEqual(w.observe(live([["t1", "blocked", 3]]), 10 + RECALL_AGAIN_MS).recall, []);
});

test("a recall made again waits, as the first one does, while an agent no longer listed cannot be judged gone", () => {
  const imac = (layout) => [{ name: null, layout: "ready" }, { name: "imac-i7", layout }];
  for (const [name, machines] of [["unavailable", imac("unavailable")], ["loading", imac("loading")]]) {
    const w = new AgentWatch();
    w.observe(live([["imac-i7/t11z", "blocked", 1]], imac("ready")), 0);
    assert.deepEqual(w.observe(live([["imac-i7/t11z", "working", 2]], imac("ready")), 10).recall, ["imac-i7/t11z"]);
    // Blocked again: its new notification is the one there now.
    w.observe(live([["imac-i7/t11z", "blocked", 3]], imac("ready")), 20);
    assert.deepEqual(w.observe(live([], machines), 10 + RECALL_AGAIN_MS).recall, [], name);
    assert.deepEqual(w.observe(live([], imac("ready")), 30 + RECALL_AGAIN_MS).recall, ["imac-i7/t11z"], `${name}, then ready`);
  }
});

test("an agent that comes after the first look is recalled when first seen working or idle", () => {
  const w = new AgentWatch();
  w.observe(live([["t1", "working", 1]]), 0);
  assert.deepEqual(w.observe(live([["t1", "working", 1], ["t2", "working", 4]]), 1).recall, ["t2"]);
});

test("agents listed once their machine's layout is ready keep their notifications, as after Herdr starts", () => {
  const w = new AgentWatch();
  w.observe(live([], [{ name: null, layout: "loading" }]), 0);
  assert.deepEqual(w.observe(live([["t1", "idle", 1]]), 1).recall, []);
  assert.deepEqual(w.observe(live([["t1", "idle", 1], ["t2", "idle", 2]]), 2).recall, ["t2"]);
});

test("each address is recalled once per look", () => {
  const w = new AgentWatch();
  w.observe(live([["t1", "blocked", 1]]), 0);
  w.observe(live([["t1", "working", 2]]), 1);
  w.observe(live([["t1", "blocked", 3]]), 2);
  // The first recall comes due as the agent turns working again.
  assert.deepEqual(w.observe(live([["t1", "working", 4]]), 1 + RECALL_AGAIN_MS).recall, ["t1"]);
});
