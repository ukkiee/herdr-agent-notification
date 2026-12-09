import { test } from "node:test";
import assert from "node:assert/strict";
import { loginOf, dotColor, firstLine, bodyLines } from "./toast-look.js";

test("Herdr's login toast gives the machine and the command to copy", () => {
  assert.deepEqual(loginOf("nuc-pro needs login; run hc machine login nuc-pro"), { machine: "nuc-pro", command: "hc machine login nuc-pro" });
  for (const body of ["nuc-pro needs login; run hc machine login imac-i7", "Nuc needs login; run hc machine login Nuc", "x needs login", null, undefined]) assert.equal(loginOf(body), null, String(body));
});

test("each level has its dot color, others the accent", () => {
  assert.deepEqual(["error", "warning", "success", "info", "other", undefined].map(dotColor), ["blocked", "working", "done", "accent", "accent", "accent"]);
  assert.equal(dotColor("toString"), "accent");
});

test("a row shows the first line", () => assert.equal(firstLine("a\nb"), "a"));

test("a body of several lines is drawn line by line, none dropped", () => {
  assert.deepEqual(bodyLines("mfe / 1\nsecond line\nthird"), ["mfe / 1", "second line", "third"]);
  assert.deepEqual(bodyLines("one"), ["one"]);
});
