import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { spawn, spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { sendArgs, removeArgs, shown, clickCommand, sendCommand } from "./notifier.js";
import { isFailureName, readFailure } from "./failure.js";

// The app's options as { name: value }, in whatever order the arguments give them. An option
// given twice, or one with no value, fails here.
function optionsOf(args) {
  assert.equal(args.length % 2, 0, `every option has a value: ${JSON.stringify(args)}`);
  const out = {};
  for (let i = 0; i < args.length; i += 2) {
    assert.match(args[i], /^-[a-z]+$/, `an option at ${i}: ${JSON.stringify(args)}`);
    assert.equal(Object.hasOwn(out, args[i]), false, `${args[i]} given twice: ${JSON.stringify(args)}`);
    out[args[i]] = args[i + 1];
  }
  return out;
}

const COMMON = {
  "-title": "\\Claude Code needs you",
  "-group": "agent-notification:t6wk",
  "-execute": "'/Users/u/.local/bin/herdr-app' do agent.focus --terminal 't6wk'",
  "-activate": "dev.herdr.app",
};
const alertOf = (said, body = "mfe / 1") => ({ title: "Claude Code needs you", body, terminal: "t6wk", herdrApp: "/Users/u/.local/bin/herdr-app", said });

test("an agent alert goes to the app with title, message, group, click and activate, and no sound", () => {
  assert.deepEqual(optionsOf(sendArgs(alertOf(null))), { ...COMMON, "-message": "\\mfe / 1" });
  assert.deepEqual(removeArgs("imac-i7/t11z"), ["-remove", "agent-notification:imac-i7/t11z"]);
});

test("with no body the title is the message, as the app needs one", () => {
  assert.deepEqual(optionsOf(sendArgs(alertOf(null, null))), { ...COMMON, "-message": "\\Claude Code needs you" });
});

test("what the agent says is the message, with the space and tab as the subtitle, none without a body", () => {
  assert.deepEqual(optionsOf(sendArgs(alertOf("[x] waiting"))), { ...COMMON, "-subtitle": "\\mfe / 1", "-message": "\\[x] waiting" });
  assert.deepEqual(optionsOf(sendArgs(alertOf("[x] waiting", null))), { ...COMMON, "-message": "\\[x] waiting" });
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
    // Each way out of the quotes would make a marker file: the test touches nothing outside `at`.
    const marker = `${at}/pwned`;
    const escapes = [`it's; touch '${marker}'`, `\`touch '${marker}'\``, `$(touch '${marker}')`, `"; touch '${marker}'; "`];
    for (const terminal of ["t6wk", "imac-i7/t11z", ...escapes, "a b"]) {
      const r = spawnSync("/bin/sh", ["-c", clickCommand(herdrApp, terminal)], { encoding: "utf8" });
      assert.equal(fs.existsSync(marker), false, `the shell ran part of ${JSON.stringify(terminal)}`);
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
    assert.equal(s.failed.length, 1, "one record, no hidden file left");
    assert.ok(isFailureName(s.failed[0]), "one the watch copy takes");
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

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test("an app that ignores TERM still leaves its timeout record at 5 s, though the shell is killed then, and is stopped", { timeout: 15000 }, async () => {
  const at = dir();
  let pid = null;
  try {
    // A hung app that ignores TERM. Short sleeps, so that KILL leaves nothing running for long.
    const app = `${at}/notifier`;
    put(app, `#!/bin/sh\ntrap '' TERM\necho $$ > '${at}/pid'\nwhile :; do sleep 0.1; done\n`);
    const alert = { title: "Codex finished", body: "a / b", terminal: "t2", level: "info" };
    const { command, args } = sendCommand({ notifier: app, args: ["-title", "\\t"], failedDir: `${at}/failed`, name: "r.json", alert: JSON.stringify(alert) });
    const started = Date.now();
    const shell = spawn(command, args, { stdio: "ignore" });
    const records = () => (fs.existsSync(`${at}/failed`) ? fs.readdirSync(`${at}/failed`).filter(isFailureName) : []);
    while (records().length === 0 && Date.now() - started < 8000) await sleep(50);
    const ms = Date.now() - started;
    // Herdr's exec kills only the shell once its own timeout passes.
    shell.kill("SIGKILL");
    if (fs.existsSync(`${at}/pid`)) pid = Number(fs.readFileSync(`${at}/pid`, "utf8"));
    assert.equal(records().length, 1, `no record after ${ms} ms`);
    assert.ok(ms >= 4900 && ms < 6000, `the record came after ${ms} ms`);
    assert.deepEqual(readFailure(fs.readFileSync(`${at}/failed/${records()[0]}`, "utf8")), { failure: { reason: "timeout", code: null, alert } });
    const until = Date.now() + 3000;
    while (alive(pid) && Date.now() < until) await sleep(50);
    assert.equal(alive(pid), false, "the app was stopped with KILL");
  } finally {
    if (pid !== null && alive(pid)) process.kill(pid, "SIGKILL");
    fs.rmSync(at, { recursive: true, force: true });
  }
});
