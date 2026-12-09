import { test } from "node:test";
import assert from "node:assert/strict";
import { readFailure, failureNotice, failureName, isFailureName, failedAlert } from "./failure.js";

test("a record name is the time and the overlay id, safe as a file name, and never hidden", () => {
  assert.equal(failureName(1796802334908, "o142"), "1796802334908-o142.json");
  assert.equal(failureName(1, "../x y"), "1-___x_y.json");
  assert.equal(isFailureName("1-o142.json"), true);
  assert.equal(isFailureName(".1-o142.json.tmp"), false);
  assert.equal(isFailureName(".1-o142.json"), false);
});

test("a record reads back the alert the toast copy put in it", () => {
  const alert = { title: "Claude Code needs you", body: null, terminal: "t6wk", level: "error" };
  assert.deepEqual(readFailure(`{"reason":"exit","code":3,"alert":${failedAlert(alert)}}`), { failure: { reason: "exit", code: 3, alert } });
  assert.deepEqual(readFailure(`{"reason":"timeout","code":null,"alert":${failedAlert({ ...alert, body: "a / b" })}}`).failure.alert.body, "a / b");
});

test("anything else is unreadable", () => {
  for (const text of ["", "{", '{"reason":"exit","code":"3","alert":{"title":"t","terminal":"t1"}}', '{"reason":"timeout","code":0,"alert":{"title":"t","terminal":"t1"}}', '{"reason":"exit","code":1,"alert":{"title":"t","terminal":""}}', '{"reason":"exit","code":1}']) {
    assert.deepEqual(readFailure(text), { problem: "unreadable" }, text);
  }
});

test("exit 3 says where to turn notifications on; a timeout and other codes say what happened", () => {
  assert.equal(failureNotice({ reason: "exit", code: 3 }), "Notifications are off or not yet allowed: System Settings › Notifications › Herdr Notification.");
  assert.equal(failureNotice({ reason: "timeout", code: null }), "Herdr Notification did not answer within 5 s.");
  assert.equal(failureNotice({ reason: "exit", code: 5 }), "Herdr Notification failed (exit 5).");
});
