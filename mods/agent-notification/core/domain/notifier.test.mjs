import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { spawn, spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { sendArgs, removeArgs, shown, clickCommand, sendCommand } from "./notifier.js";
import { isFailureName, readFailure } from "./failure.js";

test("an agent alert goes to the app with title, group, click and activate, no sound, and a message for when the record gives none", () => {
  assert.deepEqual(sendArgs({ title: "Claude Code needs you", body: "mfe / 1", terminal: "t6wk", herdrApp: "/Users/u/.local/bin/herdr-app" }), {
    terminal: "t6wk",
    place: "\\mfe / 1",
    message: "\\mfe / 1",
    args: [
      "-title", "\\Claude Code needs you",
      "-group", "agent-notification:t6wk",
      "-execute", "'/Users/u/.local/bin/herdr-app' do agent.focus --terminal 't6wk'",
      "-activate", "dev.herdr.app",
    ],
  });
  assert.deepEqual(removeArgs("imac-i7/t11z"), ["-remove", "agent-notification:imac-i7/t11z"]);
});

test("with no body the title is the message, as the app needs one, and there is no subtitle", () => {
  const send = sendArgs({ title: "Codex finished", body: null, terminal: "t1", herdrApp: "/h" });
  assert.equal(send.message, "\\Codex finished");
  assert.equal(send.place, "");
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

const ALERT = { title: "t", body: "s / 1", terminal: "t1", level: "info" };

// Runs sendCommand's command with a stand-in app that records its arguments and pid, then
// sleeps `sleep` seconds and exits `code`. hc: a stand-in hc on PATH that records its
// arguments, prints `out`, then exits `code` (or, with `hang`, prints nothing and runs that many
// seconds); null leaves hc off PATH.
function sendWith({ code = 0, sleep = 0, limit = 1, alert = ALERT, hc = null }) {
  const at = dir();
  const app = `${at}/notifier`;
  put(app, `#!/bin/sh\necho $$ > '${at}/pid'\nfor a in "$@"; do printf "%s\\n" "$a"; done > '${at}/args'\nsleep ${sleep}\nexit ${code}\n`);
  fs.mkdirSync(`${at}/bin`);
  if (hc !== null) {
    fs.writeFileSync(`${at}/record`, hc.out ?? "");
    const run = hc.hang ? `echo $$ > '${at}/hc-pid'\nexec sleep ${hc.hang}` : `cat '${at}/record'\nexit ${hc.code ?? 0}`;
    put(`${at}/bin/hc`, `#!/bin/sh\nfor a in "$@"; do printf "%s\\n" "$a"; done > '${at}/hc-args'\n${run}\n`);
  }
  const send = sendArgs({ ...alert, herdrApp: "/h" });
  const { command, args } = sendCommand({ notifier: app, send, failedDir: `${at}/failed`, name: "1-o7.json", alert: JSON.stringify(alert), limit });
  const started = Date.now();
  const r = spawnSync(command, args, { encoding: "utf8", env: { ...process.env, PATH: `${at}/bin:/usr/bin:/bin` } });
  const ms = Date.now() - started;
  const lines = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").slice(0, -1) : null);
  const failed = fs.existsSync(`${at}/failed`) ? fs.readdirSync(`${at}/failed`) : [];
  return { at, r, ms, failed, send, sent: lines(`${at}/args`), hcArgs: lines(`${at}/hc-args`), record: failed.length ? fs.readFileSync(`${at}/failed/${failed[0]}`, "utf8") : null };
}

// What the app got, past the arguments every send has: { subtitle, message }, undefined for one
// it did not get.
function shownOf(s) {
  assert.deepEqual(s.sent.slice(0, s.send.args.length), s.send.args, "the arguments every send has come first, as given");
  const rest = s.sent.slice(s.send.args.length);
  const out = {};
  for (let i = 0; i < rest.length; i += 2) out[rest[i].slice(1)] = rest[i + 1];
  assert.deepEqual(Object.keys(out).filter((k) => k !== "subtitle" && k !== "message"), []);
  return out;
}

const fallback = (alert = ALERT) => ({ message: shown(alert.body ?? alert.title) });

test("a send that succeeds leaves no failure record, and the app gets its arguments as given", () => {
  const alert = { title: "[x] it's $HOME", body: null, terminal: "t1", level: "info" };
  const s = sendWith({ alert });
  try {
    assert.equal(s.r.status, 0, s.r.stderr);
    assert.deepEqual(s.failed, []);
    assert.deepEqual(s.sent, [...s.send.args, "-message", "\\[x] it's $HOME"]);
  } finally { fs.rmSync(s.at, { recursive: true, force: true }); }
});

// A record as `hc get <address> --json` prints it (hc 0.1.23), with the given status and title.
const hcRecord = (status, title) => JSON.stringify({ address: "t1", argv: ["/bin/zsh", "-l"], exit_code: null, foreground: { argv: ["claude"], name: "2.1.340" }, labels: { "herdr.space": "sp1" }, name: null, state: "live", status, title });

test("the agent's status message is the message, and the space and tab the subtitle", () => {
  const msg = `[x] "it's" $HOME \`id\` $(id) 끝`;
  const alert = { ...ALERT, body: "[check] space / 1" };
  const s = sendWith({ alert, hc: { out: hcRecord({ app: "claude-code", msg, state: "blocked" }, "a title") } });
  try {
    assert.deepEqual(s.hcArgs, ["get", "t1", "--json"]);
    assert.deepEqual(shownOf(s), { subtitle: shown("[check] space / 1"), message: shown(msg) });
  } finally { fs.rmSync(s.at, { recursive: true, force: true }); }
});

test("with no status message the terminal's title is the message, the subtitle the same", () => {
  for (const status of [null, { app: "x", state: "blocked" }, { msg: "", state: "blocked" }, { msg: 7, state: "blocked" }]) {
    const s = sendWith({ hc: { out: hcRecord(status, `"quoted" it's $PATH`) } });
    try {
      assert.deepEqual(shownOf(s), { subtitle: shown(ALERT.body), message: shown(`"quoted" it's $PATH`) }, JSON.stringify(status));
    } finally { fs.rmSync(s.at, { recursive: true, force: true }); }
  }
});

test("with neither, or a record that cannot be read, the message is the body and there is no subtitle", () => {
  const cases = {
    "no status message, no title": { out: hcRecord(null, "") },
    "a title that is not text": { out: hcRecord(null, null) },
    "unreadable output": { out: "not json {" },
    "hc exits non-zero": { out: hcRecord({ msg: "m" }, "t"), code: 1 },
  };
  for (const [what, hc] of Object.entries(cases)) {
    const s = sendWith({ hc });
    try {
      assert.equal(s.r.status, 0, s.r.stderr);
      assert.deepEqual(shownOf(s), fallback(), what);
      assert.deepEqual(s.failed, [], `${what}: a read that fails is not a failed send`);
    } finally { fs.rmSync(s.at, { recursive: true, force: true }); }
  }
});

test("with no hc on PATH the alert goes out as it came", () => {
  assert.equal(fs.existsSync("/usr/bin/hc") || fs.existsSync("/bin/hc"), false, "this test needs no hc in /usr/bin or /bin");
  const s = sendWith({});
  try {
    assert.equal(s.hcArgs, null);
    assert.deepEqual(shownOf(s), fallback());
    assert.ok(s.ms < 900, `took ${s.ms} ms`);
  } finally { fs.rmSync(s.at, { recursive: true, force: true }); }
});

test("a body-less alert with a status message gets no subtitle, the title staying the title", () => {
  const alert = { ...ALERT, title: "Codex finished", body: null };
  const s = sendWith({ alert, hc: { out: hcRecord({ msg: "done: 3 files" }, "t") } });
  try {
    assert.deepEqual(shownOf(s), { message: shown("done: 3 files") });
    assert.equal(s.sent[s.sent.indexOf("-title") + 1], shown("Codex finished"));
  } finally { fs.rmSync(s.at, { recursive: true, force: true }); }
});

test("a remote agent's record is read at its address as Herdr gave it", () => {
  const s = sendWith({ alert: { ...ALERT, terminal: "imac-i7/t11z" }, hc: { out: hcRecord({ msg: "on the iMac" }, "t") } });
  try {
    assert.deepEqual(s.hcArgs, ["get", "imac-i7/t11z", "--json"]);
    assert.deepEqual(shownOf(s), { subtitle: shown(ALERT.body), message: shown("on the iMac") });
  } finally { fs.rmSync(s.at, { recursive: true, force: true }); }
});

test("an hc that does not answer within 1 s is stopped and the alert goes out as it came, 1 s late", () => {
  const s = sendWith({ hc: { hang: 5 } });
  try {
    assert.deepEqual(shownOf(s), fallback());
    assert.ok(s.ms >= 950 && s.ms < 2500, `took ${s.ms} ms`);
    const pid = Number(fs.readFileSync(`${s.at}/hc-pid`, "utf8"));
    assert.equal(spawnSync("kill", ["-0", String(pid)]).status, 1, "hc was stopped");
  } finally { fs.rmSync(s.at, { recursive: true, force: true }); }
});

test("an app that exits non-zero leaves one record with its code and the alert", () => {
  const alert = { title: '[x] "it\'s" $HOME; %s', body: "a / b", terminal: "imac-i7/t11z", level: "error" };
  const s = sendWith({ code: 3, alert });
  try {
    assert.equal(s.failed.length, 1, "one record, no hidden file left");
    assert.ok(isFailureName(s.failed[0]), "one the watch copy takes");
    assert.deepEqual(JSON.parse(s.record), { reason: "exit", code: 3, alert });
  } finally { fs.rmSync(s.at, { recursive: true, force: true }); }
});

test("an app that runs past the limit is stopped and leaves a timeout record", () => {
  const s = sendWith({ sleep: 20, limit: 1 });
  try {
    assert.ok(s.ms < 4000, `took ${s.ms} ms`);
    assert.deepEqual(JSON.parse(s.record), { reason: "timeout", code: null, alert: ALERT });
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
    const send = sendArgs({ ...alert, herdrApp: "/h" });
    const { command, args } = sendCommand({ notifier: app, send, failedDir: `${at}/failed`, name: "r.json", alert: JSON.stringify(alert) });
    const started = Date.now();
    const shell = spawn(command, args, { stdio: "ignore", env: { ...process.env, PATH: "/usr/bin:/bin" } });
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
