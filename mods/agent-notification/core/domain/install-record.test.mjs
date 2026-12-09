import { test } from "node:test";
import assert from "node:assert/strict";
import { installRecord, readRecord, RECORD } from "./install-record.js";

test("the record sits at data/agent-notification/install.json under the app home", () => assert.equal(RECORD, "data/agent-notification/install.json"));

test("what installRecord writes, readRecord reads back", () => {
  const values = { notifier: "/A/H.app/Contents/MacOS/terminal-notifier", notifierApp: "/A/H.app", notifierVersion: "3.1.0", herdrApp: "/u/bin/herdr-app", layout: "git-tools" };
  assert.deepEqual(readRecord(installRecord(values)), { record: values });
  assert.deepEqual(readRecord(installRecord({ ...values, layout: null })).record.layout, null);
});

test("a record the mod cannot run from is told apart from no record", () => {
  assert.deepEqual(readRecord(null), { problem: "missing" });
  for (const text of ["", "{", "[]", "null", '"x"']) assert.deepEqual(readRecord(text), { problem: "unreadable" }, text);
  for (const text of ['{"herdrApp":"/h"}', '{"notifier":"/n","herdrApp":"h"}', '{"notifier":7,"herdrApp":"/h"}']) assert.deepEqual(readRecord(text), { problem: "incomplete" }, text);
});
