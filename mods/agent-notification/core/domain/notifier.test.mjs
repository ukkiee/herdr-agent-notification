import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { sendArgs, removeArgs, shown, clickCommand, sendCommand, SEND_LIMIT_SECONDS } from "./notifier.js";

test("an agent alert goes to the app as title, message, group, click and activate, with no sound", () => {
  assert.deepEqual(sendArgs({ title: "Claude Code needs you", body: "mfe / 1", terminal: "t6wk", herdrApp: "/Users/u/.local/bin/herdr-app" }), [
    "-title", "\\Claude Code needs you",
    "-message", "\\mfe / 1",
    "-group", "agent-notification:t6wk",
    "-execute", "'/Users/u/.local/bin/herdr-app' do agent.focus --terminal 't6wk'",
    "-activate", "dev.herdr.app",
  ]);
  assert.deepEqual(removeArgs("imac-i7/t11z"), ["-remove", "agent-notification:imac-i7/t11z"]);
});

test("with no body the title is the message, as the app needs one", () => {
  const args = sendArgs({ title: "Codex finished", body: null, terminal: "t1", herdrApp: "/h" });
  assert.equal(args[args.indexOf("-message") + 1], "\\Codex finished");
});

test("every shown text gets one leading backslash, which the app takes off (2026-12-09, -list PENDING)", () => {
  // Measured with the app: unescaped, a title starting with [ ( { " < or - showed "Terminal"
  // and one starting with \\ lost it; with one backslash in front, each showed as given.
  for (const text of ["[x] a", "(x) a", "{x} a", '"x" a', "<x> a", "-dash", "\\x a", "plain", ""]) assert.equal(shown(text), `\\${text}`);
});

const dir = () => fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), "an-notifier-")));
const put = (file, text) => { fs.writeFileSync(file, text); fs.chmodSync(file, 0o755); };

test("the click command reaches herdr-app as the same words, through /bin/sh -c as the app runs it", () => {
  const at = dir();
  try {
    // A herdr-app at a path with a space and a quote, which prints each argument on a line.
    const herdrApp = `${at}/it's here/herdr-app`;
    fs.mkdirSync(path.dirname(herdrApp));
    put(herdrApp, '#!/bin/sh\nfor a in "$@"; do printf "%s\\n" "$a"; done\n');
    for (const terminal of ["t6wk", "imac-i7/t11z", "it's; rm -rf ~ $HOME `x`", "a b"]) {
      const r = spawnSync("/bin/sh", ["-c", clickCommand(herdrApp, terminal)], { encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(r.stdout.split("\n").slice(0, -1), ["do", "agent.focus", "--terminal", terminal]);
    }
  } finally {
    fs.rmSync(at, { recursive: true, force: true });
  }
});

// Runs sendCommand's command with a stand-in app that records its arguments and pid, then
// sleeps `sleep` seconds and exits `code`.
function sendWith({ code = 0, sleep = 0, limit = 1, alert = '{"title":"t","body":null,"terminal":"t1","level":"info"}' }) {
  const at = dir();
  const app = `${at}/notifier`;
  put(app, `#!/bin/sh\necho $$ > '${at}/pid'\nfor a in "$@"; do printf "%s\\n" "$a"; done > '${at}/args'\nsleep ${sleep}\nexit ${code}\n`);
  const { command, args } = sendCommand({ notifier: app, args: ["-title", "\\[x] it's $HOME", "-group", "g"], failedDir: `${at}/failed`, name: "1-o7.json", alert, limit });
  const started = Date.now();
  const r = spawnSync(command, args, { encoding: "utf8" });
  const failed = fs.existsSync(`${at}/failed`) ? fs.readdirSync(`${at}/failed`) : [];
  return { at, r, ms: Date.now() - started, failed, record: failed.length ? fs.readFileSync(`${at}/failed/${failed[0]}`, "utf8") : null };
}

test("a send that succeeds leaves no failure record, and the app gets its arguments as given", () => {
  const s = sendWith({});
  try {
    assert.equal(s.r.status, 0, s.r.stderr);
    assert.deepEqual(s.failed, []);
    assert.deepEqual(fs.readFileSync(`${s.at}/args`, "utf8").split("\n").slice(0, -1), ["-title", "\\[x] it's $HOME", "-group", "g"]);
  } finally { fs.rmSync(s.at, { recursive: true, force: true }); }
});

test("an app that exits non-zero leaves one record with its code and the alert", () => {
  const alert = JSON.stringify({ title: '[x] "it\'s" $HOME; %s', body: "a / b", terminal: "imac-i7/t11z", level: "error" });
  const s = sendWith({ code: 3, alert });
  try {
    assert.deepEqual(s.failed, ["1-o7.json"], "one record, no hidden file left");
    assert.deepEqual(JSON.parse(s.record), { reason: "exit", code: 3, alert: JSON.parse(alert) });
  } finally { fs.rmSync(s.at, { recursive: true, force: true }); }
});

test("an app that runs past the limit is stopped and leaves a timeout record", () => {
  const s = sendWith({ sleep: 20, limit: 1 });
  try {
    assert.ok(s.ms < 4000, `took ${s.ms} ms`);
    assert.deepEqual(JSON.parse(s.record), { reason: "timeout", code: null, alert: { title: "t", body: null, terminal: "t1", level: "info" } });
    const pid = Number(fs.readFileSync(`${s.at}/pid`, "utf8"));
    assert.equal(spawnSync("kill", ["-0", String(pid)]).status, 1, "the app was stopped");
  } finally { fs.rmSync(s.at, { recursive: true, force: true }); }
});

test("an app that ends just inside the limit is not a timeout", () => {
  const s = sendWith({ sleep: 0.2, limit: 2 });
  try {
    assert.deepEqual(s.failed, []);
  } finally { fs.rmSync(s.at, { recursive: true, force: true }); }
});

test("the limit is 5 seconds", () => {
  assert.equal(SEND_LIMIT_SECONDS, 5);
  assert.equal(sendCommand({ notifier: "/n", args: [], failedDir: "/f", name: "x.json", alert: "{}" }).args[4], "5");
});
