// Full offline check: every test, then `herdr-app check mods/agent-notification`.
//   bun tools/check.mjs      (node works too)
// One line per step (PASS, FAIL or skipped, its time, and the gist), with the last lines of a
// step that failed. Exits 1 when any step fails.
//
// - Tests: every *.test.mjs in the repo, on the runtime running this script. Under bun that is
//   `bun test`; under node it is `node --test`, the same files through the same node:test API.
//   Both leave node_modules out.
// - `herdr-app check` loads the mod in Herdr's own script engine, which catches what node can't:
//   a missing `herdr` or `gpui-*` export, a bad mod.json.
// The Herdr step runs `herdr-app` from PATH and fails when it is missing or cannot be run.
// HERDR_APP_CHECK=skip reports that step as skipped instead, for CI, whose runner has no Herdr app;
// any other value of HERDR_APP_CHECK is refused before any step runs.
import { spawnSync } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const MOD = "mods/agent-notification";
const onBun = Boolean(process.versions.bun);

const lines = (text) => text.trim().split("\n").filter(Boolean);

// The test runner's own totals: bun ends with "N pass / N fail / Ran N tests across N files",
// node with "ℹ tests N / ℹ pass N / ℹ fail N" (spec reporter) or "# tests N …" (tap).
function totals(out) {
  if (onBun) return lines(out).filter((l) => /^\s*(\d+ (pass|fail|skip|todo)\b|Ran \d+ tests)/.test(l)).map((l) => l.trim()).join(", ");
  return lines(out).filter((l) => /^(#|ℹ) (tests|pass|fail|skipped|todo) \d+/.test(l)).map((l) => l.slice(2)).join(", ");
}

const steps = [
  { name: onBun ? "bun test" : "node --test", args: onBun ? ["test"] : ["--test"], gist: totals },
  { name: `herdr-app check ${MOD}`, command: "herdr-app", args: ["check", MOD], herdr: true },
];

const SKIP = "skip";
const herdrCheck = process.env.HERDR_APP_CHECK;
const refused = herdrCheck !== undefined && herdrCheck !== SKIP;
let failed = 0;
if (refused) {
  failed++;
  console.log(`FAIL HERDR_APP_CHECK=${JSON.stringify(herdrCheck)}: the only value it takes is "${SKIP}", which skips herdr-app check. No step ran.`);
}
for (const step of refused ? [] : steps) {
  if (step.herdr && herdrCheck === SKIP) {
    console.log(`skipped ${step.name} (HERDR_APP_CHECK=${SKIP})`);
    continue;
  }
  const started = Date.now();
  const r = spawnSync(step.command ?? process.execPath, step.args, { cwd: root, encoding: "utf8", timeout: 600000 });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  const ok = r.status === 0;
  if (!ok) failed++;
  const gist = ok && step.gist ? step.gist(out) : "";
  console.log(`${ok ? "PASS" : "FAIL"} ${step.name} (${Date.now() - started} ms)${gist ? ` ${gist}` : ""}`);
  if (!ok) console.log(lines(`${out}${r.error ? `\n${r.error.message}` : ""}`).slice(-40).join("\n"));
  // ENOENT: not on PATH. EACCES: on PATH but not executable.
  if (step.herdr && ["ENOENT", "EACCES"].includes(r.error?.code)) {
    console.log(`herdr-app is not on PATH or cannot be run; HERDR_APP_CHECK=${SKIP} skips this step`);
  }
}
// exitCode, not exit(): a piped stdout on macOS is written asynchronously and exit() can cut it.
process.exitCode = failed ? 1 : 0;
