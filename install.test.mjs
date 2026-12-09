// node --test install.test.mjs (or bun test ./install.test.mjs): install.mjs against a stand-in
// home in temporary folders: a stand-in Herdr.app (Info.plist and Herdr.icns), a stand-in
// herdr-app on a PATH of its own (its check writes gpui-kit.d.ts and jsconfig.json into the mod it
// checks, pass or fail, as the real one does; its status prints <dir>/status.json, or fails as with
// no window open) and a local zip shaped like terminal-notifier's release. plutil,
// ditto and codesign are macOS's own. Downloading, Spotlight and the notification itself are not
// covered here.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { install, runner, atLeast, setUpLayout, NOTIFIER, APP, MOD } from "./install.mjs";
import { watchBlock } from "./mods/agent-notification/core/domain/layout.js";

const macOnly = { skip: process.platform !== "darwin" && "needs macOS's plutil, ditto and codesign" };
const run = runner(spawnSync);
const sh = (command, ...args) => {
  const r = spawnSync(command, args, { encoding: "utf8" });
  assert.equal(r.status, 0, `${command} ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
};

test("a version is new enough from 0.1.16 on, its pre-releases before it", () => {
  for (const version of ["0.1.16", "0.1.21", "0.2.0", "1.0", "0.1.17-beta", "0.2.0-beta"]) assert.equal(atLeast(version, "0.1.16"), true, version);
  for (const version of ["0.1.15", "0.0.1", "0.1", "", "v0.1.21", "0.1.16-beta", "0.1.16-rc.1"]) assert.equal(atLeast(version, "0.1.16"), false, version);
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
      `  check) printf 'declare module "gpui-kit";\\n' > "$2/gpui-kit.d.ts"; printf '{}\\n' > "$2/jsconfig.json"; exit "\${HERDR_FAKE_CHECK:-0}" ;;`,
      `  status) if [ -f '${dir}/status.json' ]; then cat '${dir}/status.json'; else echo 'error: no Herdr window is running' >&2; exit 1; fi ;;`,
      "esac",
      "",
    ].join("\n"), 0o755);
    await fn({
      dir, here, home, source, apps, bin,
      app: `${apps.user}/${APP.name}.app`, mod: `${home}/mods/${MOD}`, record: `${home}/data/agent-notification/install.json`,
      calls: () => (fs.existsSync(calls) ? fs.readFileSync(calls, "utf8").trim().split("\n") : []),
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

const go = async (paths, { args, fs: files = fs, run: runs = run, find = () => [], zip = release?.bytes, notifier = { ...NOTIFIER, sha256: release?.sha256 }, pathVar = `/usr/bin:${paths.bin}`, download } = {}) => {
  const out = [], err = [];
  const code = await install({
    args, fs: files, run: runs, find, platform: "darwin", here: paths.here, home: paths.home, apps: paths.apps, pathVar, tmp: `${paths.dir}/tmp`, pid: 4242, notifier,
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
    assert.deepEqual(paths.calls(), [`check ${paths.source}`, "status"]);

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

    assert.deepEqual(Object.keys(snapshot(paths.mod)).sort(), ["core/", "core/domain/", "core/domain/alert.js", "gpui-kit.d.ts", "jsconfig.json", "main.js", "mod.json"]);
    assert.deepEqual(JSON.parse(fs.readFileSync(paths.record, "utf8")), {
      notifier: `${paths.app}/Contents/MacOS/terminal-notifier`,
      notifierApp: paths.app,
      notifierVersion: "3.1.0",
      herdrApp: `${paths.bin}/herdr-app`,
      layout: null,
    });
    assert.deepEqual(snapshot(`${paths.home}/layouts`), layout, "with no window open the layout is not touched");
    assert.ok(r.out.some((l) => l.startsWith("Note: no Herdr window answered `herdr-app status`")), r.out.join("\n"));
    assert.deepEqual(fs.readdirSync(paths.apps.user).sort(), ["Herdr Notification.app", "Herdr.app"], "nothing left beside the app");
    assert.deepEqual(fs.readdirSync(`${paths.dir}/tmp`), [], "the build folder is removed");
    assert.match(r.out.at(-2), /"Notification grouping" to "By Application"/);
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
  });
});

test("an app already at the place (an older build) is replaced whole", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    plist(`${paths.app}/Contents/Info.plist`, { CFBundleIdentifier: APP.id });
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
    assert.deepEqual(paths.calls(), ["--version", `check ${paths.source}`, "status"]);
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
    plist(`${paths.app}/Contents/Info.plist`, { CFBundleIdentifier: APP.id, CFBundleName: "an earlier install" });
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

test("a failed herdr-app check stops with its exit code and changes nothing but what the check writes", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    const before = state(paths);
    process.env.HERDR_FAKE_CHECK = "3";
    let r;
    try {
      r = await go(paths);
    } finally {
      delete process.env.HERDR_FAKE_CHECK;
    }
    assert.equal(r.code, 3, r.err.join("\n"));
    const after = state(paths), written = [`repo/mods/${MOD}/gpui-kit.d.ts`, `repo/mods/${MOD}/jsconfig.json`];
    assert.deepEqual(Object.keys(after).filter((k) => !(k in before)).sort(), written);
    for (const file of written) delete after[file];
    assert.deepEqual(after, before);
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

// Stand-ins for fs errors at one path, shaped as node:fs throws them (an Error with a code).
// broken: every call on `file` fails, as on a disk error. denied: as for a file mode 000 to a
// user who is not root, looking at it works and reading it fails.
const fsError = (code, method, file) => Object.assign(new Error(`${code}: stand-in error, ${method} '${file}'`), { code });
const broken = (file, code) => Object.fromEntries(Object.entries(fs).map(([name, value]) => {
  if (typeof value !== "function" || name === "existsSync") return [name, value];
  const wrapped = (...a) => { if (a[0] === file) throw fsError(code, name, file); return value(...a); };
  return [name, Object.assign(wrapped, value)];
}));
const denied = (file) => ({
  ...fs,
  ...Object.fromEntries(["readFileSync", "openSync", "copyFileSync", "cpSync", "createReadStream"].map((name) => [name, (...a) => {
    if (a[0] === file) throw fsError("EACCES", name, file);
    return fs[name](...a);
  }])),
  accessSync: (p, mode) => {
    if (p === file && mode !== undefined && (mode & fs.constants.R_OK)) throw fsError("EACCES", "accessSync", file);
    return fs.accessSync(p, mode);
  },
});

test("an app of another bundle ID, an app whose bundle ID can't be read, or a file at the app's place stops and changes nothing", macOnly, async () => {
  const cases = {
    "another app": (app) => { plist(`${app}/Contents/Info.plist`, { CFBundleIdentifier: "com.example.different" }); put(`${app}/Contents/MacOS/different`, "the user's own app\n", 0o755); },
    "no Info.plist": (app) => put(`${app}/Contents/MacOS/something`, "an app with no Info.plist\n", 0o755),
    "a file": (app) => put(app, "a file named like the app\n"),
  };
  for (const [what, make] of Object.entries(cases)) {
    await withSetup(async (paths) => {
      herdrAt(`${paths.apps.user}/Herdr.app`);
      make(paths.app);
      const r = await stopsUnchanged(paths, {}, /left as it is\. Move it out of the way, then run this again\. Nothing was changed\./);
      assert.ok(r.err.join("\n").includes(paths.app), `${what}: names the place`);
      assert.deepEqual(paths.calls(), [], `${what}: herdr-app check is not run`);
    });
  }
});

test("any argument but a lone --uninstall stops before anything is looked at and changes nothing", macOnly, async () => {
  for (const args of [["--bogus"], ["--uninstall", "--bogus"], ["--UNINSTALL"], ["-u"], [""]]) {
    await withSetup(async (paths) => {
      herdrAt(`${paths.apps.user}/Herdr.app`);
      // Installed first, so a refused run that went on to uninstall would show.
      assert.equal((await go(paths)).code, 0);
      const calls = paths.calls();
      await stopsUnchanged(paths, { args }, /takes no arguments but --uninstall/, 2);
      assert.deepEqual(paths.calls(), calls, JSON.stringify(args));
    });
  }
});

test("a disk error looking for herdr-app on PATH is shown, not the advice to start Herdr", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    const r = await stopsUnchanged(paths, { fs: broken(`${paths.bin}/herdr-app`, "EIO") }, /Cannot look for herdr-app on PATH: EIO.*Nothing was changed\./);
    assert.doesNotMatch(r.err.join("\n"), /not found on PATH/);
  });
});

test("a Herdr Info.plist that can't be read is shown, not the advice to install Herdr", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    const r = await stopsUnchanged(paths, { fs: denied(`${paths.apps.user}/Herdr.app/Contents/Info.plist`) }, /EACCES.*Nothing was changed\./);
    assert.doesNotMatch(r.err.join("\n"), /install Herdr/);
  });
});

test("a Herdr.icns that can't be read stops before anything is written", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    await stopsUnchanged(paths, { fs: denied(`${paths.apps.user}/Herdr.app/Contents/Resources/Herdr.icns`) }, /Herdr\.icns: EACCES.*Nothing was changed\./);
  });
});

test("the zip is downloaded from the GitHub release of the notifier's version", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    for (const version of ["3.1.0", "9.9.9"]) {
      const urls = [];
      const r = await go(paths, { notifier: { ...NOTIFIER, version, sha256: release.sha256 }, download: async (url) => { urls.push(url); return release.bytes; } });
      assert.equal(r.code, 0, r.err.join("\n"));
      assert.deepEqual(urls, [`https://github.com/julienXX/terminal-notifier/releases/download/${version}/terminal-notifier-${version}.zip`]);
    }
  });
});

test("a copy across volumes that fails part way leaves nothing beside the app's place", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    const before = snapshot(paths.apps.user);
    // The build folder and ~/Applications on different volumes: a rename between them fails.
    const files = { ...fs, renameSync: (from, to) => {
      if (from.startsWith(`${paths.dir}/tmp/`) && to.startsWith(`${paths.apps.user}/`)) throw fsError("EXDEV", "renameSync", from);
      return fs.renameSync(from, to);
    } };
    // ditto copying from the build folder stops part way, as on a full disk.
    const runs = (command, args, output) => {
      if (command !== "ditto" || !args[0].startsWith(`${paths.dir}/tmp/`) || args.length !== 2) return run(command, args, output);
      put(`${args[1]}/Contents/Info.plist`, "part of an app\n");
      return { code: 1, stdout: "", stderr: "ditto: No space left on device", missing: false };
    };
    const r = await go(paths, { fs: files, run: runs });
    assert.equal(r.code, 1, r.err.join("\n"));
    assert.match(r.err.join("\n"), /ditto failed \(exit 1\): ditto: No space left on device/);
    assert.deepEqual(snapshot(paths.apps.user), before);
    assert.equal(fs.existsSync(paths.record), false);
  });
});

// A personal layout as Herdr writes one (layout.clone of main, 2-space JSON): a root row with
// options, a floating block and its children.
const personal = () => ({
  id: "root", type: "row", options: { compact: { kind: "switch", label: "Compact", default: false } }, background: "chrome",
  children: [
    { id: "sidebar", type: "block", size: { px: 240 }, content: { mod: "sheet-side", props: { part: "spaces" } } },
    { id: "main", type: "block", content: { tab: "active" }, floating: [{ id: "board", content: { mod: "board" }, edge: "left" }] },
  ],
  cloned_from: { name: "main", version: "0.1.15" },
});
const json = (value) => JSON.stringify(value, null, 2) + "\n";
const showing = (paths, name, layout) => {
  if (layout !== undefined) put(`${paths.home}/layouts/${name}.json`, json(layout));
  put(`${paths.dir}/status.json`, JSON.stringify({ zoom: 1, layout: name, overlays: [], errors: [] }, null, 2));
};
const layoutOf = (paths, name) => JSON.parse(fs.readFileSync(`${paths.home}/layouts/${name}.json`, "utf8"));
const recordOf = (paths) => JSON.parse(fs.readFileSync(paths.record, "utf8"));

test("the personal layout in use gets the toast and the watch block, nothing else, and the record names it", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    showing(paths, "git-tools", personal());
    const r = await go(paths);
    assert.equal(r.code, 0, r.err.join("\n"));
    const expected = personal();
    expected.toast = "agent-notification";
    expected.children.push({ id: "agent-notification-watch", type: "block", size: { px: 0 }, content: { mod: "agent-notification", props: { role: "watch" } } });
    assert.deepEqual(layoutOf(paths, "git-tools"), expected);
    assert.equal(recordOf(paths).layout, "git-tools");
    assert.ok(r.out.includes(`${paths.home}/layouts/git-tools.json: "toast": "agent-notification" and the watch block "agent-notification-watch" set up.`), r.out.join("\n"));
    assert.deepEqual(fs.readdirSync(`${paths.home}/layouts`).sort(), ["git-tools.json", "mine.json"], "nothing left beside it");
  });
});

test("installing twice leaves one toast and one watch block, and the second run writes no layout", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    showing(paths, "git-tools", personal());
    assert.equal((await go(paths)).code, 0);
    const once = fs.readFileSync(`${paths.home}/layouts/git-tools.json`, "utf8");
    const stamp = fs.statSync(`${paths.home}/layouts/git-tools.json`).mtimeMs;
    const r = await go(paths);
    assert.equal(r.code, 0, r.err.join("\n"));
    assert.equal(fs.readFileSync(`${paths.home}/layouts/git-tools.json`, "utf8"), once);
    assert.equal(fs.statSync(`${paths.home}/layouts/git-tools.json`).mtimeMs, stamp);
    assert.ok(r.out.includes(`${paths.home}/layouts/git-tools.json: already set up.`));
    const layout = layoutOf(paths, "git-tools");
    assert.equal(layout.children.filter((n) => n.id === "agent-notification-watch").length, 1);
    assert.equal(Object.keys(layout).filter((k) => k === "toast").length, 1);
  });
});

test("a shipped layout in use is left as it is, with the command to clone it", macOnly, async () => {
  for (const name of ["main", "terminals", "win98"]) {
    await withSetup(async (paths) => {
      herdrAt(`${paths.apps.user}/Herdr.app`);
      showing(paths, name, personal());
      const before = snapshot(`${paths.home}/layouts`);
      const r = await go(paths);
      assert.equal(r.code, 0, r.err.join("\n"));
      assert.deepEqual(snapshot(`${paths.home}/layouts`), before, name);
      assert.ok(r.out.includes(`Note: the layout in use, '${name}', is one Herdr ships and is left as it is. Clone it, then run this again: herdr-app do layout.clone --name ${name}`), r.out.join("\n"));
      assert.equal(recordOf(paths).layout, null);
    });
  }
});

test("a layout with another toast mod, or another node with the watch block's id, is left as it is and told how to set it up", macOnly, async () => {
  const cases = {
    "another toast": [{ ...personal(), toast: "my-toast" }, /already has "toast": "my-toast", so it was left as it is\. .*set its "toast" to "agent-notification" and add \{"id":"agent-notification-watch"/],
    "the id taken": [{ ...personal(), children: [...personal().children, { id: "agent-notification-watch", type: "block", content: { mod: "other" } }] }, /has a node "agent-notification-watch" that is not the watch block/],
    "a block root": [{ id: "root", type: "block", content: { tab: "active" } }, /has a root of type "block", where the watch block cannot go/],
    "not JSON": ["{", /is not valid JSON/],
  };
  for (const [what, [layout, note]] of Object.entries(cases)) {
    await withSetup(async (paths) => {
      herdrAt(`${paths.apps.user}/Herdr.app`);
      if (typeof layout === "string") { put(`${paths.home}/layouts/mine2.json`, layout); showing(paths, "mine2"); }
      else showing(paths, "mine2", layout);
      const before = snapshot(`${paths.home}/layouts`);
      const r = await go(paths);
      assert.equal(r.code, 0, `${what}: ${r.err.join("\n")}`);
      assert.deepEqual(snapshot(`${paths.home}/layouts`), before, what);
      assert.match(r.out.join("\n"), note, what);
    });
  }
});

test("a layout set up by hand halfway gets only what it lacks", () => {
  const withBlock = { ...personal(), children: [...personal().children, { ...watchBlock(), size: { px: 0 }, min: 0 }] };
  const plan = JSON.parse(setUpLayout(json(withBlock)).text);
  assert.equal(plan.toast, "agent-notification");
  assert.deepEqual(plan.children, withBlock.children, "the block Herdr wrote back is kept, not added again");
  const withToast = { ...personal(), toast: "agent-notification" };
  assert.deepEqual(JSON.parse(setUpLayout(json(withToast)).text).children.at(-1), watchBlock());
  assert.deepEqual(setUpLayout(json({ ...withBlock, toast: "agent-notification" })), { already: true });
});

test("a run that sets up no layout keeps the layout an earlier run recorded", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    showing(paths, "git-tools", personal());
    assert.equal((await go(paths)).code, 0);
    fs.rmSync(`${paths.dir}/status.json`);
    const r = await go(paths);
    assert.equal(r.code, 0, r.err.join("\n"));
    assert.equal(recordOf(paths).layout, "git-tools");
  });
});

test("a layout that changes to another toast mod after it was read is not written over", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    showing(paths, "git-tools", personal());
    const file = `${paths.home}/layouts/git-tools.json`, theirs = json({ ...personal(), toast: "my-toast" });
    // Another writer (Herdr, the person) saves the layout while this run writes its new text beside it.
    let changed = false;
    const files = { ...fs, writeFileSync: (p, ...rest) => {
      if (!changed && typeof p === "string" && p.startsWith(`${paths.home}/layouts/.git-tools.json.`)) { changed = true; fs.writeFileSync(file, theirs); }
      return fs.writeFileSync(p, ...rest);
    } };
    const r = await go(paths, { fs: files });
    assert.equal(changed, true, "the layout was written to");
    assert.equal(fs.readFileSync(file, "utf8"), theirs, "the other writer's layout stays");
    assert.match(r.out.join("\n"), /already has "toast": "my-toast", so it was left as it is/);
    assert.equal(recordOf(paths).layout, null);
    assert.deepEqual(fs.readdirSync(`${paths.home}/layouts`).sort(), ["git-tools.json", "mine.json"], "nothing left beside it");
  });
});

test("a layout write that fails leaves the record naming no layout", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    showing(paths, "git-tools", personal());
    const file = `${paths.home}/layouts/git-tools.json`;
    const files = { ...fs, renameSync: (from, to) => {
      if (to === file) throw fsError("EIO", "renameSync", to);
      return fs.renameSync(from, to);
    } };
    const r = await go(paths, { fs: files });
    assert.equal(r.code, 1, r.err.join("\n"));
    assert.deepEqual(layoutOf(paths, "git-tools"), personal());
    assert.equal(recordOf(paths).layout, null);
  });
});

test("a herdr-app status that is not JSON stops with its own message, not the one for no window", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    put(`${paths.home}/layouts/git-tools.json`, json(personal()));
    put(`${paths.dir}/status.json`, "layout: git-tools\n");
    const before = snapshot(`${paths.home}/layouts`);
    const r = await go(paths);
    assert.notEqual(r.code, 0);
    assert.match(r.err.join("\n"), /status` answered with something that is not JSON naming a layout \("layout: git-tools"\)/);
    assert.doesNotMatch([...r.out, ...r.err].join("\n"), /no Herdr window/);
    assert.deepEqual(snapshot(`${paths.home}/layouts`), before);
  });
});

test("a personal layout that is a link has its real file set up, and the link stays a link", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    const real = `${paths.dir}/dotfiles/git-tools.json`, link = `${paths.home}/layouts/git-tools.json`;
    put(real, json(personal()));
    fs.symlinkSync(real, link);
    showing(paths, "git-tools");
    const r = await go(paths);
    assert.equal(r.code, 0, r.err.join("\n"));
    assert.equal(fs.readlinkSync(link), real);
    const layout = JSON.parse(fs.readFileSync(real, "utf8"));
    assert.equal(layout.toast, "agent-notification");
    assert.deepEqual(layout.children.at(-1), watchBlock());
    assert.equal(recordOf(paths).layout, "git-tools");
  });
});

test("the watch block is found among the layout's nodes only, never inside a mod's props", () => {
  const decoy = { ...watchBlock() };
  const layout = { ...personal(), children: [{ id: "notes", type: "block", content: { mod: "notes", props: { saved: decoy, other: { id: "agent-notification-watch" } } } }, ...personal().children] };
  const plan = JSON.parse(setUpLayout(json(layout)).text);
  assert.deepEqual(plan.children.at(-1), watchBlock(), "the block is added to the root");
  assert.deepEqual(plan.children[0], layout.children[0], "the props are left as they are");
  const floating = { ...personal(), toast: "agent-notification", children: [{ ...personal().children[1], floating: [{ ...watchBlock(), edge: "left" }] }] };
  assert.deepEqual(setUpLayout(json(floating)), { already: true }, "a floating watch block is one");
});

test('"toast": null is no toast mod, and a hidden watch block is shown again', () => {
  const plan = JSON.parse(setUpLayout(json({ ...personal(), toast: null })).text);
  assert.equal(plan.toast, "agent-notification");
  assert.deepEqual(plan.children.at(-1), watchBlock());
  const hidden = { ...personal(), toast: "agent-notification", children: [...personal().children, { ...watchBlock(), hidden: true }] };
  const shown = setUpLayout(json(hidden));
  assert.ok(shown.text, JSON.stringify(shown));
  const blocks = JSON.parse(shown.text).children.filter((n) => n.id === "agent-notification-watch");
  assert.equal(blocks.length, 1);
  assert.notEqual(blocks[0].hidden, true);
});


// --uninstall, against the same stand-ins.
const uninstall = (paths, options = {}) => go(paths, { ...options, args: ["--uninstall"] });

// Whether a line of the output holds every one of `parts`, case aside: what was removed, not
// found or left is checked by name, not by the wording or the order of the lines.
const told = (r, ...parts) => r.out.some((line) => parts.every((part) => line.toLowerCase().includes(part.toLowerCase())));
const WATCH = "agent-notification-watch";

// What another Herdr user keeps beside this mod: another mod and another app, which an uninstall
// must leave as they are.
const others = (paths) => {
  put(`${paths.home}/mods/other/main.js`, "export default 2;\n");
  plist(`${paths.apps.user}/Other.app/Contents/Info.plist`, { CFBundleIdentifier: "com.example.other" });
};

test("uninstalling removes the mod folder, the app, the install record and the layout's toast and watch block, and nothing else", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    others(paths);
    showing(paths, "git-tools", personal());
    const before = state(paths);
    assert.equal((await go(paths)).code, 0);
    // A failure record the mod wrote while it ran.
    put(`${paths.home}/data/agent-notification/failed/1700000000000-o3.json`, "{}\n");
    const r = await uninstall(paths);
    assert.equal(r.code, 0, r.err.join("\n"));
    assert.deepEqual(r.err, []);
    // Byte for byte as before the install, the layout included; the data folder the install made
    // under the app home is Herdr's and stays, empty. The install's herdr-app check wrote two files
    // into the repository's mod.
    const checked = { [`repo/mods/${MOD}/gpui-kit.d.ts`]: btoa('declare module "gpui-kit";\n'), [`repo/mods/${MOD}/jsconfig.json`]: btoa("{}\n") };
    assert.deepEqual(state(paths), { ...before, ...checked, "home/data/": "" });
    assert.ok(told(r, `${paths.home}/layouts/git-tools.json`, '"toast"', WATCH, "removed"), r.out.join("\n"));
    for (const removed of [paths.mod, paths.record, paths.app]) assert.ok(told(r, removed, "removed"), r.out.join("\n"));
    assert.deepEqual(paths.calls(), [`check ${paths.source}`, "status"], "the uninstall runs no herdr-app");
  });
});

test("only a toast of agent-notification and only the watch block are removed, from every personal layout", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    showing(paths, "git-tools", personal());
    assert.equal((await go(paths)).code, 0);
    // After the install the person changed git-tools by hand, set another layout up as the
    // README says, and gave a third its own toast mod and a block that took the watch block's id.
    const mine = layoutOf(paths, "git-tools");
    mine.background = "plain";
    mine.children[0].size = { px: 300 };
    put(`${paths.home}/layouts/git-tools.json`, json(mine));
    const floating = { ...personal(), toast: "agent-notification" };
    floating.children[1] = { ...floating.children[1], floating: [floating.children[1].floating[0], { ...watchBlock(), edge: "left", hidden: true }] };
    put(`${paths.home}/layouts/second.json`, json(floating));
    const theirs = { ...personal(), toast: "my-toast", children: [...personal().children, { id: "agent-notification-watch", type: "block", content: { mod: "other" } }] };
    put(`${paths.home}/layouts/theirs.json`, json(theirs));
    // A shipped layout's file is Herdr's, never one this installer set up.
    const shipped = json({ ...personal(), toast: "agent-notification" });
    put(`${paths.home}/layouts/main.json`, shipped);

    const r = await uninstall(paths);
    assert.equal(r.code, 0, r.err.join("\n"));
    const expected = structuredClone(mine);
    delete expected.toast;
    expected.children = expected.children.filter((n) => n.id !== "agent-notification-watch");
    assert.equal(fs.readFileSync(`${paths.home}/layouts/git-tools.json`, "utf8"), json(expected));
    assert.equal(fs.readFileSync(`${paths.home}/layouts/second.json`, "utf8"), json({ ...personal(), children: [personal().children[0], { ...personal().children[1], floating: [personal().children[1].floating[0]] }] }));
    assert.equal(fs.readFileSync(`${paths.home}/layouts/theirs.json`, "utf8"), json(theirs));
    assert.equal(fs.readFileSync(`${paths.home}/layouts/main.json`, "utf8"), shipped);
    assert.equal(fs.readFileSync(`${paths.home}/layouts/mine.json`, "utf8"), '{ "name": "mine" }\n');
    assert.ok(told(r, `${paths.home}/layouts/second.json`, '"toast"', WATCH, "removed"), r.out.join("\n"));
    assert.ok(told(r, `${paths.home}/layouts/theirs.json`, WATCH), r.out.join("\n"));
    assert.deepEqual(fs.readdirSync(`${paths.home}/layouts`).sort(), ["git-tools.json", "main.json", "mine.json", "second.json", "theirs.json"], "nothing left beside them");
  });
});

test("a layout another writer changes while it is torn down keeps their change", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    showing(paths, "git-tools", personal());
    assert.equal((await go(paths)).code, 0);
    const file = `${paths.home}/layouts/git-tools.json`;
    const saved = { ...layoutOf(paths, "git-tools"), background: "saved by Herdr" };
    let changed = false;
    const files = { ...fs, writeFileSync: (p, ...rest) => {
      // The first file written beside the layout: the teardown's new text, before it goes in.
      if (!changed && typeof p === "string" && path.dirname(p) === path.dirname(file) && p !== file) { changed = true; fs.writeFileSync(file, json(saved)); }
      return fs.writeFileSync(p, ...rest);
    } };
    const r = await uninstall(paths, { fs: files });
    assert.equal(r.code, 0, r.err.join("\n"));
    assert.equal(changed, true, "the layout was written to");
    assert.equal(fs.readFileSync(file, "utf8"), json({ ...personal(), background: "saved by Herdr" }));
  });
});

test("with nothing installed the uninstall succeeds and says what it did not find", macOnly, async () => {
  await withSetup(async (paths) => {
    others(paths);
    const before = state(paths);
    const r = await uninstall(paths);
    assert.equal(r.code, 0, r.err.join("\n"));
    assert.deepEqual(state(paths), before);
    for (const missing of [`${paths.home}/layouts`, paths.mod, paths.record, paths.app]) assert.ok(told(r, missing, "not found"), r.out.join("\n"));
  });
});

test("with the install record gone the uninstall still removes the mod, the app and the layout's toast", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    showing(paths, "git-tools", personal());
    assert.equal((await go(paths)).code, 0);
    fs.rmSync(paths.record);
    const r = await uninstall(paths);
    assert.equal(r.code, 0, r.err.join("\n"));
    assert.equal(fs.existsSync(paths.mod), false);
    assert.equal(fs.existsSync(paths.app), false);
    assert.equal(fs.readFileSync(`${paths.home}/layouts/git-tools.json`, "utf8"), json(personal()));
    assert.ok(told(r, paths.record, "not found"), r.out.join("\n"));
    assert.ok(told(r, paths.app, "removed"), r.out.join("\n"));
  });
});

test("an app of another bundle ID at the app's place, and a link at the mod's place, are left as they are", macOnly, async () => {
  await withSetup(async (paths) => {
    plist(`${paths.app}/Contents/Info.plist`, { CFBundleIdentifier: "com.example.different" });
    fs.mkdirSync(`${paths.home}/mods`, { recursive: true });
    fs.symlinkSync(paths.source, paths.mod);
    const before = state(paths);
    const r = await uninstall(paths);
    assert.equal(r.code, 0, r.err.join("\n"));
    assert.deepEqual(state(paths), before);
    assert.ok(told(r, paths.app, "com.example.different"), r.out.join("\n"));
    assert.ok(told(r, paths.mod, paths.source), r.out.join("\n"));
  });
});

test("uninstalling then installing again gives what the first install gave", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    showing(paths, "git-tools", personal());
    assert.equal((await go(paths)).code, 0);
    const first = state(paths);
    assert.equal((await uninstall(paths)).code, 0);
    const r = await go(paths);
    assert.equal(r.code, 0, r.err.join("\n"));
    assert.deepEqual(state(paths), first);
  });
});

test("an app that could not be removed keeps the install record, so running again removes it at the recorded place", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    showing(paths, "git-tools", personal());
    assert.equal((await go(paths)).code, 0);
    // The record names a place other than the usual one.
    const moved = `${paths.dir}/elsewhere/${APP.name}.app`;
    fs.mkdirSync(path.dirname(moved));
    fs.renameSync(paths.app, moved);
    put(paths.record, json({ ...recordOf(paths), notifierApp: moved }));
    let failing = true;
    const files = { ...fs, rmSync: (p, ...rest) => {
      if (failing && p === moved) { failing = false; throw Object.assign(new Error("operation not permitted"), { code: "EPERM" }); }
      return fs.rmSync(p, ...rest);
    } };
    const first = await uninstall(paths, { fs: files });
    assert.equal(first.code, 1, first.out.join("\n"));
    assert.equal(fs.existsSync(moved), true);
    const again = await uninstall(paths);
    assert.equal(again.code, 0, again.err.join("\n"));
    assert.equal(fs.existsSync(moved), false, "the app at the recorded place is removed");
    assert.equal(fs.existsSync(paths.record), false);
  });
});

test("only failure records leave the failure folder, which stays while it holds anything else", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    showing(paths, "git-tools", personal());
    assert.equal((await go(paths)).code, 0);
    // A record, one the send was still writing (the hidden name its shell writes through), and a
    // file the person put there.
    const failed = `${paths.home}/data/agent-notification/failed`;
    put(`${failed}/1700000000000-o3.json`, "{}\n");
    put(`${failed}/.1700000000001-o4.json.tmp`, "{");
    put(`${failed}/notes.txt`, "mine\n");
    const r = await uninstall(paths);
    assert.equal(r.code, 0, r.err.join("\n"));
    assert.equal(fs.existsSync(`${failed}/notes.txt`), true, "the person's file stays");
    assert.equal(fs.readFileSync(`${failed}/notes.txt`, "utf8"), "mine\n");
    assert.deepEqual(fs.readdirSync(failed), ["notes.txt"]);
    assert.ok(told(r, failed, "notes.txt"), r.out.join("\n"));
  });
});

test("the layout the install record names is torn down under a hidden name too", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    showing(paths, ".work", personal());
    assert.equal((await go(paths)).code, 0);
    assert.equal(recordOf(paths).layout, ".work");
    const r = await uninstall(paths);
    assert.equal(r.code, 0, r.err.join("\n"));
    assert.equal(fs.readFileSync(`${paths.home}/layouts/.work.json`, "utf8"), json(personal()));
  });
});

test("a layout or an install record that cannot be read is named, not taken for one without the mod", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    showing(paths, "git-tools", personal());
    assert.equal((await go(paths)).code, 0);
    const broken = `${paths.home}/layouts/broken.json`, list = `${paths.home}/layouts/list.json`;
    put(broken, '{ "toast": "agent-notification",\n');
    put(list, "[]\n");
    put(paths.record, "{");
    const r = await uninstall(paths);
    assert.equal(r.code, 0, r.err.join("\n"));
    assert.equal(fs.readFileSync(broken, "utf8"), '{ "toast": "agent-notification",\n');
    assert.equal(fs.readFileSync(list, "utf8"), "[]\n");
    assert.ok(told(r, broken), r.out.join("\n"));
    assert.ok(told(r, list), r.out.join("\n"));
    assert.ok(told(r, paths.record, "unreadable"), r.out.join("\n"));
    // The app is then looked for at the usual place, and its bundle ID still checked there.
    assert.equal(fs.existsSync(paths.app), false);
    assert.equal(fs.existsSync(paths.record), false);
  });
});

test("each layout torn down names what was removed and what was not found", macOnly, async () => {
  await withSetup(async (paths) => {
    herdrAt(`${paths.apps.user}/Herdr.app`);
    showing(paths, "git-tools", personal());
    assert.equal((await go(paths)).code, 0);
    // The person took the watch block out by hand and kept the toast.
    const file = `${paths.home}/layouts/git-tools.json`;
    const mine = layoutOf(paths, "git-tools");
    mine.children = mine.children.filter((n) => n.id !== WATCH);
    put(file, json(mine));
    const r = await uninstall(paths);
    assert.equal(r.code, 0, r.err.join("\n"));
    assert.equal(fs.readFileSync(file, "utf8"), json(personal()));
    assert.ok(told(r, file, '"toast"', "removed"), r.out.join("\n"));
    assert.ok(told(r, file, WATCH, "not found"), r.out.join("\n"));
  });
});
