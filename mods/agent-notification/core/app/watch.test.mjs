import { test } from "node:test";
import assert from "node:assert/strict";
import { checkReady, takeFailures } from "./watch.js";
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

// A failure folder in memory, as the watch copy's ports see it.
function folder(files) {
  const removed = [];
  return {
    removed,
    files,
    list: async () => Object.keys(files),
    read: async (name) => { if (!(name in files)) throw new Error("ENOENT"); return files[name]; },
    remove: async (name) => { if (!(name in files)) throw new Error("ENOENT"); delete files[name]; removed.push(name); },
  };
}

test("each failure record is removed and shown once in the window as a fallback toast, oldest first", async () => {
  const f = folder({
    "2-o9.json": '{"reason":"timeout","code":null,"alert":{"title":"Codex finished","body":null,"terminal":"t2","level":"info"}}',
    "1-o8.json": '{"reason":"exit","code":3,"alert":{"title":"Claude Code needs you","body":"mfe / 1","terminal":"imac-i7/t11z","level":"error"}}',
    ".3-o10.json.tmp": "{",
  });
  const shown = await takeFailures(f);
  assert.deepEqual(shown, [
    { title: "Claude Code needs you", body: "mfe / 1", level: "error", action: { name: "agent.focus", args: { terminal: "imac-i7/t11z" } }, [FALLBACK]: { notice: "Notifications are off or not yet allowed: System Settings › Notifications › Herdr Notification." } },
    { title: "Codex finished", level: "info", action: { name: "agent.focus", args: { terminal: "t2" } }, [FALLBACK]: { notice: "Herdr Notification did not answer within 5 s." } },
  ]);
  assert.deepEqual(f.removed, ["1-o8.json", "2-o9.json"]);
  assert.deepEqual(Object.keys(f.files), [".3-o10.json.tmp"], "a record still being written stays");
  assert.deepEqual(await takeFailures(f), [], "nothing is shown twice");
});

test("a record another copy took first is not shown; one that cannot be read is shown as a lost alert", async () => {
  const f = folder({ "1-o1.json": "not json", "2-o2.json": '{"reason":"exit","code":1,"alert":{"title":"t","terminal":"t1"}}' });
  const remove = f.remove;
  f.remove = async (name) => { if (name === "2-o2.json") throw new Error("ENOENT"); return remove(name); };
  const shown = await takeFailures(f);
  assert.equal(shown.length, 1);
  assert.equal(shown[0].title, "An agent alert was not sent");
  assert.ok(shown[0][FALLBACK].notice);
});
