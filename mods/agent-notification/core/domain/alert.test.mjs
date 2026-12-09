import { test } from "node:test";
import assert from "node:assert/strict";
import { classify, groupKey, FALLBACK } from "./alert.js";

// The props Herdr 0.1.21 gives a toast copy (src/window.rs alert, src/mods.rs notify), as
// recorded in Phase 0 (P0-1).
const blocked = { title: "Claude Code needs you", body: "an-probe-agent / blocked-probe", level: "error", action: { name: "agent.focus", args: { terminal: "t6wk" } }, overlay: "o105" };
const done = { title: "Claude Code finished", body: "an-probe-agent / 1", level: "info", action: { name: "agent.focus", args: { terminal: "t6wj" } }, overlay: "o102" };
const general = { title: "probe general", body: "an-probe notify()", level: "success", timeout: 4000, overlay: "o101" };

test("Herdr's blocked and done alerts are agent alerts with their terminal, title, body and level", () => {
  assert.deepEqual(classify(blocked), { kind: "agent", terminal: "t6wk", title: "Claude Code needs you", body: "an-probe-agent / blocked-probe", level: "error" });
  assert.deepEqual(classify(done), { kind: "agent", terminal: "t6wj", title: "Claude Code finished", body: "an-probe-agent / 1", level: "info" });
});

test("a remote agent's address keeps its machine", () => {
  const remote = { ...blocked, action: { name: "agent.focus", args: { terminal: "imac-i7/t11z" } } };
  assert.equal(classify(remote).terminal, "imac-i7/t11z");
  assert.equal(groupKey("imac-i7/t11z"), "agent-notification:imac-i7/t11z");
});

test("a body Herdr leaves out (null, as for an agent with no pane) or gives empty is null", () => {
  assert.equal(classify({ ...blocked, body: null }).body, null);
  assert.equal(classify({ ...blocked, body: "" }).body, null);
});

test("anything without an agent.focus action naming a terminal is a general notification", () => {
  for (const props of [
    general,
    { ...general, action: { name: "space.select", args: { id: "s1" } } },
    { ...blocked, action: { name: "agent.focus", args: { terminal: "" } } },
    { ...blocked, action: { name: "agent.focus", args: { terminal: 7 } } },
    { ...blocked, action: { name: "agent.focus" } },
    { ...blocked, action: "agent.focus" },
    {},
    null,
  ]) assert.deepEqual(classify(props), { kind: "general" }, JSON.stringify(props));
});

test("a fallback toast is never an agent alert again, even with agent.focus", () => {
  assert.deepEqual(classify({ ...blocked, [FALLBACK]: { notice: "why" } }), { kind: "fallback", notice: "why" });
  assert.deepEqual(classify({ ...blocked, [FALLBACK]: {} }), { kind: "fallback", notice: null });
});
