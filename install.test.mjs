// node --test install.test.mjs (or bun test ./install.test.mjs): install.mjs against a stand-in
// home in temporary folders: a stand-in Herdr.app (Info.plist and Herdr.icns), a stand-in
// herdr-app on a PATH of its own and a local zip shaped like terminal-notifier's release. plutil,
// ditto and codesign are macOS's own. Downloading, Spotlight and the notification itself are not
// covered here.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { install, runner, atLeast, NOTIFIER, APP, RECORD, MOD } from "./install.mjs";

const macOnly = { skip: process.platform !== "darwin" && "needs macOS's plutil, ditto and codesign" };
const run = runner(spawnSync);
const sh = (command, ...args) => {
  const r = spawnSync(command, args, { encoding: "utf8" });
  assert.equal(r.status, 0, `${command} ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
};

test("a version is new enough from 0.1.16 on", () => {
  for (const version of ["0.1.16", "0.1.21", "0.2.0", "1.0", "0.1.16-beta"]) assert.equal(atLeast(version, "0.1.16"), true, version);
  for (const version of ["0.1.15", "0.0.1", "0.1", "", "v0.1.21"]) assert.equal(atLeast(version, "0.1.16"), false, version);
});

const put = (file, data, mode) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  if (mode) fs.chmodSync(file, mode);
};
const plist = (file, entries) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  sh("plutil", "-create", "xml1", file);
  for (const [key, value] of Object.entries(entries)) {
    sh("plutil", "-replace", key, typeof value === "boolean" ? "-bool" : "-string", String(value), file);
  }
};
const read = (file, key) => sh("plutil", "-extract", key, "raw", "-o", "-", file).trim();

// Every file and link under dir with its bytes, hidden ones included: what "nothing was
// changed" is checked against.
const snapshot = (dir, rel = "") => Object.fromEntries(fs.readdirSync(rel ? `${dir}/${rel}` : dir, { withFileTypes: true }).flatMap((e) => {
  const next = rel ? `${rel}/${e.name}` : e.name;
  if (e.isSymbolicLink()) return [[next, `-> ${fs.readlinkSync(`${dir}/${next}`)}`]];
  if (e.isDirectory()) return [[`${next}/`, ""], ...Object.entries(snapshot(dir, next))];
  return [[next, fs.readFileSync(`${dir}/${next}`).toString("base64")]];
}));

// A zip laid out as terminal-notifier-3.1.0.zip: terminal-notifier.app (with its own Info.plist,
// Terminal.icns and an executable) and README.markdown at the top. Made once for every test.
const release = (() => {
  if (macOnly.skip) return null;
  const dir = fs.mkdtempSync(path.join(tmpdir(), "an-release-"));
  const app = `${dir}/top/${NOTIFIER.bundle}`;
  plist(`${app}/Contents/Info.plist`, {
    CFBundleExecutable: NOTIFIER.executable, CFBundleIdentifier: "fr.julienxx.oss.terminal-notifier",
    CFBundleName: "terminal-notifier", CFBundleIconFile: "Terminal", CFBundleShortVersionString: "3.1.0", CFBundlePackageType: "APPL", LSUIElement: true,
  });
  put(`${app}/Contents/MacOS/${NOTIFIER.executable}`, "#!/bin/sh\nexit 0\n", 0o755);
  put(`${app}/Contents/Resources/Terminal.icns`, "the release's icon");
  put(`${dir}/top/README.markdown`, "# terminal-notifier\n");
  sh("ditto", "-c", "-k", `${dir}/top`, `${dir}/release.zip`);
  const bytes = fs.readFileSync(`${dir}/release.zip`);
  const executable = fs.readFileSync(`${app}/Contents/MacOS/${NOTIFIER.executable}`);
  fs.rmSync(dir, { recursive: true, force: true });
  return { bytes, executable, sha256: createHash("sha256").update(bytes).digest("hex") };
})();

// A stand-in Herdr.app: what the installer reads from Herdr is its Info.plist and Herdr.icns.
const herdrAt = (app, { version = "0.1.21", id = "dev.herdr.app", icon = `the icon of ${app}` } = {}) => {
  plist(`${app}/Contents/Info.plist`, { CFBundleIdentifier: id, CFBundleShortVersionString: version, CFBundleExecutable: "Herdr" });
  if (icon !== null) put(`${app}/Contents/Resources/Herdr.icns`, icon);
};

// A repository whose mod has a module in a subfolder and a test, an app home with a personal
// layout, empty /Applications and ~/Applications stand-ins, and herdr-app on a PATH of its own
// that records its calls.
const withSetup = async (fn) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), "an-install-")));
  try {
    const here = `${dir}/repo`, home = `${dir}/home`, source = `${here}/mods/${MOD}`;
    put(`${source}/main.js`, "export default 1;\n");
    put(`${source}/mod.json`, '{ "place": "none" }\n');
    put(`${source}/core/domain/alert.js`, "export const a = 1;\n");
    put(`${source}/core/domain/alert.test.mjs`, "the test of alert.js\n");
    put(`${home}/layouts/mine.json`, '{ "name": "mine" }\n');
    const apps = { system: `${dir}/Applications`, user: `${dir}/user/Applications` };
    fs.mkdirSync(apps.system, { recursive: true });
    fs.mkdirSync(apps.user, { recursive: true });
    fs.mkdirSync(`${dir}/tmp`);
    const bin = `${dir}/bin`, calls = `${dir}/calls`;
    put(`${bin}/herdr-app`, [
      "#!/bin/sh",
      `echo "$*" >> '${calls}'`,
      'case "$1" in',
      '  --version) echo "herdr-app 0.1.21" ;;',
      `  check) exit "\${HERDR_FAKE_CHECK:-0}" ;;`,
      "esac",
      "",
    ].join("\n"), 0o755);
    await fn({
      dir, here, home, source, apps, bin,
      app: `${apps.user}/${APP.name}.app`, mod: `${home}/mods/${MOD}`, record: `${home}/${RECORD}`,
      calls: () => (fs.existsSync(calls) ? fs.readFileSync(calls, "utf8").trim().split("\n") : []),
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

const go = async (paths, { find = () => [], zip = release?.bytes, notifier = { ...NOTIFIER, sha256: release?.sha256 }, pathVar = `/usr/bin:${paths.bin}`, download } = {}) => {
  const out = [], err = [];
  const code = await install({
    fs, run, find, platform: "darwin", here: paths.here, home: paths.home, apps: paths.apps, pathVar, tmp: `${paths.dir}/tmp`, pid: 4242, notifier,
    download: download ?? (async () => zip),
    log: (l) => out.push(l), warn: (l) => err.push(l),
  });
  return { code, out, err };
};

test("a first install finds Herdr in ~/Applications by bundle ID, builds Herdr Notification, copies the mod and writes the record", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    const layout = snapshot(`${paths.home}/layouts`);
    const r = await go(paths);
    assert.equal(r.code, 0, r.err.join("\n"));
    assert.deepEqual(r.err, []);
    assert.deepEqual(paths.calls(), [`check ${paths.source}`]);

    const info = `${paths.app}/Contents/Info.plist`;
    assert.equal(read(info, "CFBundleName"), "Herdr Notification");
    assert.equal(read(info, "CFBundleDisplayName"), "Herdr Notification");
    assert.equal(read(info, "CFBundleIdentifier"), "io.github.ukkiee.herdr-notification");
    assert.equal(read(info, "CFBundleIconFile"), "Herdr");
    assert.equal(read(info, "LSUIElement"), "true", "the release's other keys stay");
    assert.equal(fs.readFileSync(`${paths.app}/Contents/Resources/Herdr.icns`, "utf8"), `the icon of ${paths.apps.user}/Herdr.app`);
    assert.ok(fs.readFileSync(`${paths.app}/Contents/MacOS/${NOTIFIER.executable}`).equals(release.executable), "the release's executable");
    const signed = spawnSync("codesign", ["-dv", paths.app], { encoding: "utf8" });
    assert.match(signed.stderr, /^Identifier=io\.github\.ukkiee\.herdr-notification$/m);
    assert.match(signed.stderr, /^Signature=adhoc$/m);
    assert.equal(spawnSync("codesign", ["--verify", "--strict", paths.app]).status, 0, "the signature covers the edited Info.plist and the icon");

    assert.deepEqual(Object.keys(snapshot(paths.mod)).sort(), ["core/", "core/domain/", "core/domain/alert.js", "main.js", "mod.json"]);
    assert.deepEqual(JSON.parse(fs.readFileSync(paths.record, "utf8")), {
      notifier: `${paths.app}/Contents/MacOS/terminal-notifier`,
      notifierApp: paths.app,
      notifierVersion: "3.1.0",
      herdrApp: `${paths.bin}/herdr-app`,
      layout: null,
    });
    assert.deepEqual(snapshot(`${paths.home}/layouts`), layout, "the layout is not touched");
    assert.deepEqual(fs.readdirSync(paths.apps.user).sort(), ["Herdr Notification.app", "Herdr.app"], "nothing left beside the app");
    assert.deepEqual(fs.readdirSync(`${paths.dir}/tmp`), [], "the build folder is removed");
    assert.match(r.out.at(-2), /"Group notifications" to "By App"/);
    assert.equal(r.out.at(-1), "Installed.");
  });
});

test("installing twice leaves the same app, mod and record, and the second run writes none of them", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    assert.equal((await go(paths)).code, 0);
    const before = { apps: snapshot(paths.apps.user), home: snapshot(paths.home) };
    const stamp = fs.statSync(`${paths.app}/Contents/Info.plist`).mtimeMs;
    const r = await go(paths);
    assert.equal(r.code, 0, r.err.join("\n"));
    assert.deepEqual({ apps: snapshot(paths.apps.user), home: snapshot(paths.home) }, before);
    assert.equal(fs.statSync(`${paths.app}/Contents/Info.plist`).mtimeMs, stamp, "the app is not replaced");
    assert.deepEqual(r.out.slice(0, 3), [
      `${paths.app}: already the same.`,
      "0 files updated, 3 already the same.",
      `${paths.record}: already the same.`,
    ]);
  });
});

test("an app already at the place (an older build) is replaced whole", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    put(`${paths.app}/Contents/Resources/left-over.txt`, "from an older build\n");
    const r = await go(paths);
    assert.equal(r.code, 0, r.err.join("\n"));
    assert.equal(fs.existsSync(`${paths.app}/Contents/Resources/left-over.txt`), false);
    assert.equal(read(`${paths.app}/Contents/Info.plist`, "CFBundleIdentifier"), APP.id);
    assert.deepEqual(fs.readdirSync(paths.apps.user).sort(), ["Herdr Notification.app", "Herdr.app"]);
  });
});

test("a source build (version 0.0.1) is warned about, with what herdr-app says, and installed", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`, { version: "0.0.1" });
    const r = await go(paths);
    assert.equal(r.code, 0, r.err.join("\n"));
    assert.equal(r.err.length, 1);
    assert.match(r.err[0], /^Warning: .*Herdr\.app is a source build \(version 0\.0\.1\).*herdr-app says 'herdr-app 0\.1\.21'/);
    assert.deepEqual(paths.calls(), ["--version", `check ${paths.source}`]);
    assert.equal(fs.existsSync(paths.record), true);
  });
});

// Each of these stops before anything is written: the app home, both Applications folders and
// the build folder stay byte for byte as they were. The stand-in herdr-app's call log is left out.
const state = (paths) => {
  const all = snapshot(paths.dir);
  delete all.calls;
  return all;
};
const stopsUnchanged = async (paths, options, expected, code = 1) => {
  const before = state(paths);
  const r = await go(paths, options);
  assert.equal(r.code, code, r.err.join("\n"));
  assert.match(r.err.join("\n"), expected);
  assert.deepEqual(state(paths), before);
  return r;
};

test("a release build older than 0.1.16 stops and changes nothing", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.system}/Herdr.app`, { version: "0.1.15" });
    await stopsUnchanged(paths, {}, /needs Herdr 0\.1\.16 or newer; .*Herdr\.app is '0\.1\.15'/);
  });
});

test("a zip whose SHA-256 is not the release's stops and changes nothing, an installed app included", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    put(`${paths.app}/Contents/Info.plist`, "an earlier install\n");
    // The fingerprint install.mjs trusts, against a zip that is not the release.
    const r = await stopsUnchanged(paths, { notifier: NOTIFIER }, /has SHA-256 [0-9a-f]{64}, not the expected e969d4ae/);
    assert.ok(r.err[0].includes(release.sha256));
  });
});

test("a download that fails stops and changes nothing", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    await stopsUnchanged(paths, { download: async () => { throw new Error("getaddrinfo ENOTFOUND github.com"); } }, /Cannot download .*ENOTFOUND/);
  });
});

test("herdr-app not on PATH stops, says where Herdr puts it, and changes nothing", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    await stopsUnchanged(paths, { pathVar: "/usr/bin:/bin" }, /herdr-app not found on PATH\. Herdr makes ~\/\.local\/bin\/herdr-app/);
  });
});

test("no Herdr anywhere stops and changes nothing", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Other.app`, { id: "com.example.other" });
    await stopsUnchanged(paths, {}, /No Herdr app \(bundle ID dev\.herdr\.app\)/);
  });
});

test("a Herdr without Herdr.icns stops and changes nothing", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`, { icon: null });
    await stopsUnchanged(paths, {}, /Herdr\.icns not found/);
  });
});

test("a failed herdr-app check stops with its exit code and changes nothing", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    process.env.HERDR_FAKE_CHECK = "3";
    try {
      await stopsUnchanged(paths, {}, /^$/, 3);
    } finally {
      delete process.env.HERDR_FAKE_CHECK;
    }
  });
});

test("Spotlight's Herdr in an Applications folder wins over one elsewhere; the trash and a stale entry are passed over", macOnly, async () => {
  await withSetup(async (paths) => {
    const build = `${paths.dir}/src/target/Herdr.app`, trash = `${paths.dir}/.Trash/Herdr.app`, stale = `${paths.apps.system}/Gone.app`;
    for (const app of [build, trash, `${paths.apps.user}/Herdr.app`]) herdrAt(app);
    herdrAt(stale, { id: "com.example.renamed" });
    const r = await go(paths, { find: (id) => (id === "dev.herdr.app" ? [trash, build, stale, `${paths.apps.user}/Herdr.app`] : []) });
    assert.equal(r.code, 0, r.err.join("\n"));
    assert.equal(fs.readFileSync(`${paths.app}/Contents/Resources/Herdr.icns`, "utf8"), `the icon of ${paths.apps.user}/Herdr.app`);
  });
});

test("with no answer from Spotlight, /Applications is looked in before ~/Applications", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.system}/Herdr.app`);
    herdrAt(`${paths.apps.user}/Herdr Source.app`, { version: "0.0.1" });
    const r = await go(paths);
    assert.equal(r.code, 0, r.err.join("\n"));
    assert.deepEqual(r.err, [], "the release in /Applications, not the source build");
    assert.equal(fs.readFileSync(`${paths.app}/Contents/Resources/Herdr.icns`, "utf8"), `the icon of ${paths.apps.system}/Herdr.app`);
  });
});
