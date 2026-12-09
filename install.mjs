// Installs or updates Agent Notification. Run it again after `git pull`.
//
//   node install.mjs               the mod into $HERDR_APP_HOME, else ~/.config/herdr-app, and
//                                  the notification app "Herdr Notification" into ~/Applications
//   node install.mjs --uninstall   removes what an install put there, and nothing else
//
// Any other argument is refused before anything is looked at.
//
// Needs Node only, with macOS's own mdfind, plutil, ditto and codesign: bun and the
// repository's node_modules are for development. The layout Herdr shows, when it is a personal
// one, gets "toast": "agent-notification" and the mod's watch block.

import { dirname } from "node:path";
import { createHash } from "node:crypto";
// The mod's own modules: the install record and the layout's toast and watch block are read by
// the mod too, so both sides take them from one place.
import { MOD, RECORD, installRecord, readRecord } from "./mods/agent-notification/core/domain/install-record.js";
import { TOAST_MOD, WATCH_ID, watchBlock, isWatch } from "./mods/agent-notification/core/domain/layout.js";
import { FAILED, isFailureFile } from "./mods/agent-notification/core/domain/failure.js";

export { MOD };

// setBadge came in Herdr 0.1.16, the layout's "toast" in 0.1.15.
const NEEDED = "0.1.16";

const HERDR_ID = "dev.herdr.app";

// What a Herdr built from source says in its Info.plist, whatever source it was built from.
// Only `herdr-app --version` knows that build's real version.
const SOURCE_BUILD = "0.0.1";

// The notification app is terminal-notifier's GitHub release, renamed and signed here. The
// fingerprint pins the zip's bytes, so it also pins what the zip holds: a universal (x86_64 and
// arm64) app named terminal-notifier.app. The zip is downloaded from notifierUrl(version).
export const NOTIFIER = {
  version: "3.1.0",
  sha256: "e969d4ae20287da1ba55495ae31dcedd8e9069deb8ce4eed24f6561a5fc3e4d5",
  bundle: "terminal-notifier.app",
  executable: "terminal-notifier",
};

const notifierUrl = (version) => `https://github.com/julienXX/terminal-notifier/releases/download/${version}/terminal-notifier-${version}.zip`;

// The name Notification Center and System Settings › Notifications show, and the bundle ID
// macOS keeps the notification permission under.
export const APP = { name: "Herdr Notification", id: "io.github.ukkiee.herdr-notification" };

// The layouts Herdr ships: read-only, so one has to be cloned before it can be set up.
const SHIPPED = ["main", "terminals", "win98"];

// atLeast(version, needed) → whether `version` ("0.1.21", "0.2.0-beta") is `needed` or newer.
//   Compares up to three numbers, a missing one as 0. With the same numbers, a pre-release
//   ("0.1.16-beta") comes before the release ("0.1.16"), as in semver. Anything not starting
//   with a number is too old.
export function atLeast(version, needed) {
  const parse = (v) => {
    const m = /^([0-9]+)(?:\.([0-9]+))?(?:\.([0-9]+))?(-)?/.exec(v);
    return m && { parts: [m[1], m[2], m[3]].map((p) => Number(p ?? 0)), pre: m[4] !== undefined };
  };
  const have = parse(version), want = parse(needed);
  if (have === null) return false;
  if (want === null) throw new Error(`not a version: ${JSON.stringify(needed)}`);
  for (let i = 0; i < 3; i++) {
    if (have.parts[i] !== want.parts[i]) return have.parts[i] > want.parts[i];
  }
  return !have.pre || want.pre;
}

// writeBeside(fs, dir, name, pid, data, options) → the path of a new hidden file in `dir`
//   holding `data`, named after `name` and `pid`. It is created with "wx", so a file or link
//   already at that name (another run's, or one planted there) is never written through: the
//   next name is tried. When the write fails the file is removed, as wx means it is this run's.
function writeBeside(fs, dir, name, pid, data, options = {}) {
  for (let n = 0; ; n++) {
    const temp = `${dir}/.${name}.${pid}${n ? `-${n}` : ""}.tmp`;
    try {
      fs.writeFileSync(temp, data, { ...options, flag: "wx" });
      return temp;
    } catch (error) {
      if (error.code === "EEXIST" && n < 9) continue;
      if (error.code !== "EEXIST") { try { fs.unlinkSync(temp); } catch {} }
      throw error;
    }
  }
}

// Tests sit beside the modules they test but are not part of the installed mod.
const isTest = (name) => name.endsWith(".test.mjs");

// tree(fs, root) → { files, dirs }: the paths under `root`, relative to it, sorted, the
// folders before what they hold. Only files and folders: the mod holds no links.
function tree(fs, root) {
  const files = [], dirs = [];
  const walk = (rel) => {
    for (const entry of fs.readdirSync(rel ? `${root}/${rel}` : root, { withFileTypes: true })) {
      const next = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) { dirs.push(next); walk(next); }
      else files.push(next);
    }
  };
  walk("");
  return { files: files.sort(), dirs: dirs.sort() };
}

// kind(fs, p) → "file", "dir", "link" or null when nothing is there. A link is never followed.
function kind(fs, p) {
  let stat;
  // ENOTDIR: a file stands where a folder on the way to `p` would be.
  try { stat = fs.lstatSync(p); } catch (error) { if (error.code === "ENOENT" || error.code === "ENOTDIR") return null; throw error; }
  return stat.isSymbolicLink() ? "link" : stat.isDirectory() ? "dir" : "file";
}

// copyMod(fs, from, to, pid) → { written, same, removed }
//   Makes `to` hold what `from` holds, its tests left out, as rsync -a --delete would.
//   Only a file whose bytes differ is written: Herdr reloads the mod each time a file in its
//   folder is saved. Each is first written beside its target under a hidden name, which Herdr
//   does not reload on, and the renames come after the last of them, so a write that fails
//   (a full disk) leaves no half file and every file already there whole. What `from` does not
//   hold (an older version's files, tests an older install copied) is removed after that.
//   gpui-kit.d.ts and jsconfig.json, which `herdr-app check` writes into `from`, go over like
//   any file: Herdr does not reload on them either.
//   `to` must be a real folder, links resolved (install checks it). A link inside it is never
//   followed: it is replaced by the file or folder that goes there, or removed. An entry of the
//   other kind where a file or folder goes (an upgrade turned one into the other) is removed
//   before the writes, so a write that fails then leaves it gone; running again finishes.
//   On a case-insensitive volume a name whose case changed is the same entry: it is renamed.
export function copyMod(fs, from, to, pid) {
  if (kind(fs, to) !== "dir") throw new Error(`${to} is not a folder`);
  const source = tree(fs, from);
  const files = source.files.filter((rel) => !isTest(rel));
  // Only the folders that hold a file to install are made; a folder of tests only is not.
  const dirs = [...new Set(files.flatMap((rel) => rel.split("/").slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join("/"))))].sort();
  const pending = [], written = [];
  let same = 0;
  try {
    for (const rel of files) {
      if (kind(fs, `${to}/${rel}`) === "dir") fs.rmSync(`${to}/${rel}`, { recursive: true });
    }
    for (const rel of dirs) {
      const there = kind(fs, `${to}/${rel}`);
      if (there === "dir") continue;
      if (there !== null) fs.unlinkSync(`${to}/${rel}`);
      fs.mkdirSync(`${to}/${rel}`);
    }
    for (const rel of files) {
      const data = fs.readFileSync(`${from}/${rel}`), target = `${to}/${rel}`;
      if (kind(fs, target) === "file" && fs.readFileSync(target).equals(data)) { same++; continue; }
      const cut = target.lastIndexOf("/");
      pending.push({ temp: writeBeside(fs, target.slice(0, cut), target.slice(cut + 1), pid, data), target, rel });
    }
    for (const { temp, target, rel } of pending) { fs.renameSync(temp, target); written.push(rel); }
  } catch (error) {
    for (const { temp } of pending) { try { fs.unlinkSync(temp); } catch {} }
    throw error;
  }
  const keepFiles = new Set(files), keepDirs = new Set(source.dirs), removed = [];
  // The entry a kept name opens, when it is `entry` under another spelling (case, or Unicode
  // composition on macOS): the same file system object, as its device and inode say.
  const spelledAs = (rel, entry) => {
    const dir = rel ? `${to}/${rel}` : to, it = fs.lstatSync(`${dir}/${entry}`);
    const key = (n) => n.normalize("NFC").toLowerCase();
    for (const name of [...keepFiles, ...keepDirs]) {
      const cut = name.lastIndexOf("/"), base = name.slice(cut + 1);
      if (name.slice(0, Math.max(cut, 0)) !== rel || base === entry || key(base) !== key(entry)) continue;
      let kept;
      try { kept = fs.lstatSync(`${dir}/${base}`); } catch { continue; }
      if (kept.dev === it.dev && kept.ino === it.ino) return base;
    }
    return null;
  };
  const prune = (rel) => {
    const dir = rel ? `${to}/${rel}` : to;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      let name = entry.name;
      const next = () => (rel ? `${rel}/${name}` : name);
      if (!keepFiles.has(next()) && !keepDirs.has(next())) {
        const spelled = spelledAs(rel, name);
        if (spelled) { fs.renameSync(`${dir}/${name}`, `${dir}/${spelled}`); name = spelled; }
      }
      if (entry.isDirectory() && keepDirs.has(next())) prune(next());
      else if (!keepFiles.has(next())) {
        fs.rmSync(`${to}/${next()}`, { recursive: true });
        removed.push(next());
      }
    }
  };
  prune("");
  return { written, same, removed };
}

// copyReport({ written, same, removed }) → the line the copy prints.
export function copyReport({ written, same, removed }) {
  const gone = removed.length ? `, ${removed.length} removed` : "";
  return `${written.length} ${written.length === 1 ? "file" : "files"} updated, ${same} already the same${gone}.`;
}

// realPath(fs, p) → `p` with every link in it resolved, the parts not made yet (or under a file)
//   kept as they are, so walking up from it passes the folders that really hold it.
function realPath(fs, p) {
  const real = fs.realpathSync.native ?? fs.realpathSync;
  const rest = [];
  for (let at = p; ; ) {
    try {
      return [real(at), ...rest].join("/");
    } catch (error) {
      const cut = at.lastIndexOf("/");
      if ((error.code !== "ENOENT" && error.code !== "ENOTDIR") || cut <= 0) throw error;
      rest.unshift(at.slice(cut + 1));
      at = at.slice(0, cut);
    }
  }
}

// folderId(fs, p) → the device and inode of the folder at `p`, links followed, or null when
//   there is none (nothing there, a file, or a path through a file). Other errors throw: a
//   check that can't look must not read as "no folder". bigint, as a file id can pass 2^53.
function folderId(fs, p) {
  try {
    const s = fs.statSync(p, { bigint: true });
    return s.isDirectory() ? `${s.dev}:${s.ino}` : null;
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
    throw error;
  }
}

// isWithin(fs, a, b) → whether folder `a` is folder `b` or sits inside it: `a` or a folder
//   above it, walked up as written, has b's id.
function isWithin(fs, a, b) {
  const id = folderId(fs, b);
  if (id === null) return false;
  for (let at = a; ; at = dirname(at)) {
    if (folderId(fs, at) === id) return true;
    if (dirname(at) === at) return false;
  }
}

// installPlace(fs, mod, source) → { target } or { refused }: where the mod in `source` goes
//   for `mod` (<home>/mods/agent-notification), checked before anything is written. The copy removes
//   what the mod does not hold, so it must land in a folder of its own: `mod` itself may not
//   be a link (a developer often links it to the repository's mod), and the folder it ends up
//   at, links above it resolved, may not be the repository's mod, hold it or sit inside it.
//   Both are compared as folders (device and inode), so no other path to the same place
//   hides an overlap: a case-only difference (<home>/mods/Agent-Notification on a volume that
//   ignores case) or the data volume's second name (/System/Volumes/Data/… on macOS).
//   Throws as fs does.
//   Links above `mod` (an app home or mods folder kept elsewhere) are followed.
export function installPlace(fs, mod, source) {
  const cut = mod.lastIndexOf("/");
  const target = `${realPath(fs, mod.slice(0, cut))}/${mod.slice(cut + 1)}`;
  if (kind(fs, target) === "link") {
    const id = folderId(fs, target);
    if (id !== null && id === folderId(fs, source)) {
      return { refused: `${mod} is a link to this repository's mod (${source}), so Herdr already runs the mod from there: nothing was copied. To install a copy instead, remove the link ${mod} and run this again.` };
    }
    return { refused: `${mod} is a link to ${fs.readlinkSync(target)}: nothing was copied, as installing removes what the mod does not hold. Remove the link ${mod} and run this again.` };
  }
  const at = realPath(fs, target), from = realPath(fs, source);
  if (isWithin(fs, at, from) || isWithin(fs, from, at)) {
    return { refused: `${mod} and this repository's mod (${source}) are the same folder or one holds the other: nothing was copied. Keep them apart: use an app home outside this checkout, and keep the checkout out of ${mod}.` };
  }
  return { target };
}


// runner(spawnSync) → run(command, args, output) → { code, stdout, stderr, missing }
//   output "shown" passes the command's output through; "captured" returns it. missing: the
//   command is not there (code 127, as a shell has it).
export const runner = (spawnSync) => (command, args, output) => {
  if (output !== "shown" && output !== "captured") throw new Error(`output must be "shown" or "captured", not ${JSON.stringify(output)}`);
  const stdio = output === "shown" ? "inherit" : ["ignore", "pipe", "pipe"];
  const r = spawnSync(command, args, { stdio, encoding: "utf8" });
  if (r.error) return { code: 127, stdout: "", stderr: r.error.message, missing: r.error.code === "ENOENT" };
  return { code: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "", missing: false };
};

// spotlight(run) → (bundleId) → the paths Spotlight knows for apps with that bundle ID, [] when
//   it knows none or cannot answer (indexing off). findHerdr looks in the usual folders then.
export const spotlight = (run) => (bundleId) => {
  const r = run("mdfind", [`kMDItemCFBundleIdentifier == '${bundleId}'`], "captured");
  return r.code === 0 ? r.stdout.split("\n").filter(Boolean) : [];
};

function must(r, what) {
  if (r.code !== 0) throw new Error(`${what} failed (exit ${r.code})${r.stderr.trim() ? `: ${r.stderr.trim()}` : ""}`);
  return r;
}

// plistValue(fs, run, plist, key) → the key's value as text, or null when the file or key is
//   not there. A file that is there but can't be read, and plutil itself missing, throw: neither
//   is "no such key".
function plistValue(fs, run, plist, key) {
  try { fs.accessSync(plist, fs.constants.R_OK); }
  catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
    throw error;
  }
  const r = run("plutil", ["-extract", key, "raw", "-o", "-", plist], "captured");
  if (r.missing) throw new Error("plutil not found");
  return r.code === 0 ? r.stdout.trim() : null;
}

// findHerdr({ fs, run, find, places }) → the path of the Herdr app, or null.
//   `find` (Spotlight) answers first, its apps sitting directly in `places` (/Applications,
//   ~/Applications) ahead of the rest, in that order. When none of its answers is Herdr, the
//   .app folders directly in `places` are read, in order: a source build in ~/Applications
//   is found with Spotlight off too. Each must say dev.herdr.app in its Info.plist, as the
//   index can be stale; the trash is passed over.
export function findHerdr({ fs, run, find, places }) {
  const isHerdr = (app) => !app.includes("/.Trash/") && plistValue(fs, run, `${app}/Contents/Info.plist`, "CFBundleIdentifier") === HERDR_ID;
  const rank = (app) => { const at = places.indexOf(dirname(app)); return at < 0 ? places.length : at; };
  const found = find(HERDR_ID).map((app, at) => ({ app, at })).sort((a, b) => rank(a.app) - rank(b.app) || a.at - b.at);
  for (const { app } of found) if (isHerdr(app)) return app;
  for (const place of places) {
    let names;
    try { names = fs.readdirSync(place); } catch (error) { if (error.code === "ENOENT" || error.code === "ENOTDIR") continue; throw error; }
    for (const name of names.filter((n) => n.endsWith(".app")).sort()) if (isHerdr(`${place}/${name}`)) return `${place}/${name}`;
  }
  return null;
}

// onPath(fs, pathVar, name) → the first executable file `name` in an absolute folder of the
//   PATH value `pathVar`, as written there, or null. A link is kept as a link: Herdr repairs
//   its ~/.local/bin/herdr-app link each time it starts, so the link outlives a moved app.
//   A folder where `name` is not there, is not a file or is not executable is passed over, as
//   a shell does; any other error (a disk error, a folder that can't be searched) throws.
export function onPath(fs, pathVar, name) {
  for (const folder of (pathVar ?? "").split(":")) {
    if (!folder.startsWith("/")) continue;
    const candidate = `${folder.replace(/\/+$/, "")}/${name}`;
    let stat;
    try { stat = fs.statSync(candidate); }
    catch (error) {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") continue;
      throw error;
    }
    if (!stat.isFile()) continue;
    try { fs.accessSync(candidate, fs.constants.X_OK); }
    catch (error) {
      if (error.code === "EACCES") continue;
      throw error;
    }
    return candidate;
  }
  return null;
}

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

// The keys Herdr's layout.rs reads a node's child nodes from: its "children" and its "floating"
// blocks. A block's content (a mod's props included) and the root's options are data, not nodes,
// whatever they hold. Setting a layout up and tearing it down walk the same ones.
const CHILD_KEYS = ["children", "floating"];

// Every node in a layout tree with the id `id`, walked along CHILD_KEYS.
function nodesWithId(node, id, found = []) {
  if (!isObject(node)) return found;
  if (node.id === id) found.push(node);
  for (const key of CHILD_KEYS) {
    if (Array.isArray(node[key])) for (const child of node[key]) nodesWithId(child, id, found);
  }
  return found;
}

// Whether a node with the watch block's id is the block an install put there. Herdr may write the
// block back with fields of its own (a saved size), so only what makes it the watch block counts.
const isWatchNode = (node) => node.type === "block" && node.content?.mod === TOAST_MOD && isWatch(node.content?.props);

// setUpLayout(text) → what setting up the layout file's `text` takes:
//   { text }: the layout with "toast": "agent-notification" and the watch block added to the
//   root's children, whichever was missing, and a hidden watch block shown, as a hidden block
//   never starts (Phase 0, P0-6). { already: true }: all of that is there. { refused }: left as
//   it is, and why: not a JSON object, another "toast" mod, a node with the watch block's id
//   that is not the watch block, or a root that holds no children. "toast": null is no toast
//   mod, as Herdr reads it.
export function setUpLayout(text) {
  let layout;
  try { layout = JSON.parse(text); } catch (error) { return { refused: `is not valid JSON (${error.message})` }; }
  if (!isObject(layout)) return { refused: "is not a JSON object" };
  if (layout.toast !== undefined && layout.toast !== null && layout.toast !== TOAST_MOD) return { refused: `already has "toast": ${JSON.stringify(layout.toast)}` };
  const watch = nodesWithId(layout, WATCH_ID);
  if (!watch.every(isWatchNode)) return { refused: `has a node "${WATCH_ID}" that is not the watch block` };
  const hidden = watch.filter((node) => node.hidden === true);
  if (watch.length > 0 && hidden.length === 0 && layout.toast === TOAST_MOD) return { already: true };
  if (watch.length === 0 && (!["row", "column"].includes(layout.type) || !Array.isArray(layout.children))) {
    return { refused: `has a root of type ${JSON.stringify(layout.type)}, where the watch block cannot go` };
  }
  for (const node of hidden) delete node.hidden;
  const next = { ...layout, toast: TOAST_MOD };
  if (watch.length === 0) next.children = [...layout.children, watchBlock()];
  return { text: JSON.stringify(next, null, 2) + "\n" };
}

// tearDownLayout(text) → what removing this mod from the layout file's `text` takes:
//   { text, toast, watch, foreign }: the layout without "toast": "agent-notification" (toast:
//   whether it had one) and without every watch block among its nodes (watch: how many).
//   { none: true, foreign }: it has neither. { unreadable }: left as it is, and why: not valid
//   JSON or not a JSON object. foreign: how many nodes have the watch block's id but are not the
//   watch block; they stay, as does any other toast. Keys keep their order and the text is
//   written as setUpLayout writes it, so taking out what setUpLayout put in gives back the text
//   setUpLayout read when that text was laid out the same way (two-space indents, a last newline).
export function tearDownLayout(text) {
  let layout;
  try { layout = JSON.parse(text); } catch (error) { return { unreadable: `is not valid JSON (${error.message})` }; }
  if (!isObject(layout)) return { unreadable: "is not a JSON object" };
  let watch = 0, foreign = 0;
  const strip = (node) => {
    if (!isObject(node)) return node;
    let next = node;
    for (const key of CHILD_KEYS) {
      if (!Array.isArray(node[key])) continue;
      const kept = [];
      for (const child of node[key]) {
        if (isObject(child) && child.id === WATCH_ID) {
          if (isWatchNode(child)) { watch++; continue; }
          foreign++;
        }
        kept.push(strip(child));
      }
      next = { ...next, [key]: kept };
    }
    return next;
  };
  const next = strip(layout);
  const toast = next.toast === TOAST_MOD;
  if (toast) delete next.toast;
  if (!toast && watch === 0) return { none: true, foreign };
  return { text: JSON.stringify(next, null, 2) + "\n", toast, watch, foreign };
}

// layoutInUse(run, herdrApp) → { name } of the layout the open window shows, { none: true } when
// no window answers (status exits non-zero), or { unreadable } holding what status printed when
// that is not JSON naming a layout. `herdr-app status` prints JSON with the name under "layout".
function layoutInUse(run, herdrApp) {
  const r = run(herdrApp, ["status"], "captured");
  if (r.code !== 0) return { none: true };
  let status;
  try { status = JSON.parse(r.stdout); } catch { return { unreadable: r.stdout }; }
  return isObject(status) && typeof status.layout === "string" && status.layout !== "" ? { name: status.layout } : { unreadable: r.stdout };
}

const manualSetUp = () => `set its "toast" to "${TOAST_MOD}" and add ${JSON.stringify(watchBlock())} to its root's "children"`;

// isFileAt(fs, p) → whether a file is at `p`, a link followed to it: a personal layout may be a
//   link into a dotfiles folder. Errors other than "nothing there" throw.
function isFileAt(fs, p) {
  try { return fs.statSync(p).isFile(); }
  catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return false;
    throw error;
  }
}

// planLayout({ fs, run, herdrApp, home }) → { name, file } of the personal layout to set up,
//   { note } saying why no layout is set up, or { stop } when `herdr-app status` answered with
//   something it cannot read. Reads only, and not the layout file: setUpLayoutFile reads it
//   right before it writes.
function planLayout({ fs, run, herdrApp, home }) {
  const status = layoutInUse(run, herdrApp);
  if (status.unreadable !== undefined) {
    const said = status.unreadable.trim().slice(0, 200);
    return { stop: `\`${herdrApp} status\` answered with something that is not JSON naming a layout (${said ? JSON.stringify(said) : "nothing"}), so no layout was set up. Check that herdr-app matches the Herdr app, then run this again.` };
  }
  if (status.none) return { note: "Note: no Herdr window answered `herdr-app status`, so no layout was set up. Open Herdr, then run this again." };
  const { name } = status;
  if (SHIPPED.includes(name)) {
    return { note: `Note: the layout in use, '${name}', is one Herdr ships and is left as it is. Clone it, then run this again: herdr-app do layout.clone --name ${name}` };
  }
  const file = `${home}/layouts/${name}.json`;
  if (name.includes("/") || name === "." || name === ".." || !isFileAt(fs, file)) {
    return { note: `Note: the layout in use, '${name}', has no file ${file}, so no layout was set up. To get agent alerts as notifications, ${manualSetUp()}.` };
  }
  return { name, file };
}

// How many times setUpLayoutFile reads the layout again when it changed before the write.
const LAYOUT_TRIES = 3;

// changeLayoutFile(fs, file, pid, plan) → plan's answer for the text written, with written: true;
//   plan's answer when it has no `text` to write; or { changing: true }. Herdr and the person
//   write layout files too, so the file is read, planned and written only if it still holds what
//   was read (writeLayout); when it changed, the new text is planned again. Throws as fs does.
function changeLayoutFile(fs, file, pid, plan) {
  for (let n = 0; n < LAYOUT_TRIES; n++) {
    const read = fs.readFileSync(file, "utf8");
    const planned = plan(read);
    if (planned.text === undefined) return planned;
    if (writeLayout(fs, file, planned.text, read, pid)) return { ...planned, written: true };
  }
  return { changing: true };
}

const changingNote = (file) => `${file} changed each time it was about to be written, so it was left as it is.`;

// setUpLayoutFile(fs, file, pid) → { written: true }, { already: true }, or { note } saying why
//   it was left as it is. Throws as fs does.
function setUpLayoutFile(fs, file, pid) {
  const done = changeLayoutFile(fs, file, pid, setUpLayout);
  if (done.changing) return { note: `Note: ${changingNote(file)} Run this again.` };
  if (done.refused) return { note: `Note: ${file} ${done.refused}, so it was left as it is. To get agent alerts as notifications, ${manualSetUp()}.` };
  return done.already ? { already: true } : { written: true };
}

// writeLayout(fs, file, text, read, pid) → whether it wrote. `text` goes beside the layout's
//   real file (a link is followed and kept), with its permissions, and is renamed over it: Herdr
//   reloads a layout on each change and never sees half of one. When the file no longer holds
//   `read`, the text it was made from, nothing is written. A write in the moment between that
//   check and the rename is still lost: a file has no lock that Herdr honors.
function writeLayout(fs, file, text, read, pid) {
  const target = fs.realpathSync(file), folder = dirname(target);
  const temp = writeBeside(fs, folder, target.slice(folder.length + 1), pid, text);
  try {
    fs.chmodSync(temp, fs.statSync(target).mode & 0o7777);
    if (fs.readFileSync(target, "utf8") !== read) {
      fs.unlinkSync(temp);
      return false;
    }
    fs.renameSync(temp, target);
  } catch (error) {
    try { fs.unlinkSync(temp); } catch {}
    throw error;
  }
  return true;
}

// buildNotifier({ fs, run, zip, icon, stage }) → the path of the built app inside `stage`.
//   Unpacks the release, gives it our name, bundle ID and Herdr's icon (`icon`, the bytes of
//   Herdr.icns), and signs it ad hoc: editing Info.plist breaks the release's own signature.
//   The executable is the release's, changed only by the new signature.
function buildNotifier({ fs, run, zip, icon, stage }) {
  fs.writeFileSync(`${stage}/notifier.zip`, zip);
  must(run("ditto", ["-x", "-k", `${stage}/notifier.zip`, `${stage}/unpacked`], "captured"), "ditto -x");
  const app = `${stage}/${APP.name}.app`;
  fs.renameSync(`${stage}/unpacked/${NOTIFIER.bundle}`, app);
  const plist = `${app}/Contents/Info.plist`;
  for (const [key, value] of [["CFBundleName", APP.name], ["CFBundleDisplayName", APP.name], ["CFBundleIdentifier", APP.id], ["CFBundleIconFile", "Herdr"]]) {
    must(run("plutil", ["-replace", key, "-string", value, plist], "captured"), `plutil -replace ${key}`);
  }
  fs.writeFileSync(`${app}/Contents/Resources/Herdr.icns`, icon);
  must(run("codesign", ["--force", "--deep", "-s", "-", app], "captured"), "codesign");
  return app;
}

// sameTree(fs, a, b) → whether folders `a` and `b` hold the same names, the same bytes and
//   the same execute bits. A link on either side reads as a difference.
function sameTree(fs, a, b) {
  const list = (root, rel = "") => fs.readdirSync(rel ? `${root}/${rel}` : root).sort().flatMap((name) => {
    const next = rel ? `${rel}/${name}` : name, stat = fs.lstatSync(`${root}/${next}`);
    if (stat.isSymbolicLink()) return [{ next, link: true }];
    return stat.isDirectory() ? [{ next, dir: true }, ...list(root, next)] : [{ next, mode: stat.mode & 0o111 }];
  });
  const left = list(a), right = list(b);
  if (left.length !== right.length) return false;
  return left.every((l, i) => {
    const r = right[i];
    if (l.link || r.link || l.next !== r.next || Boolean(l.dir) !== Boolean(r.dir)) return false;
    return l.dir || (l.mode === r.mode && fs.readFileSync(`${a}/${l.next}`).equals(fs.readFileSync(`${b}/${r.next}`)));
  });
}

// appRefused(fs, run, app) → null when nothing is at `app` or it is an earlier Herdr
//   Notification (our bundle ID), which may be replaced; else why it may not be. Anything else
//   there (another app, a file, a link, an app whose bundle ID can't be read) is the user's
//   and is never moved or removed.
function appRefused(fs, run, app) {
  const there = kind(fs, app);
  if (there === null) return null;
  if (there !== "dir") return `${app} is a ${there === "link" ? "link" : "file"}, not an app with bundle ID ${APP.id}`;
  let id;
  try { id = plistValue(fs, run, `${app}/Contents/Info.plist`, "CFBundleIdentifier"); }
  catch (error) { return `Cannot read the bundle ID of ${app}: ${error.message}`; }
  if (id === APP.id) return null;
  return `${app} has bundle ID ${id === null ? "none" : id}, not ${APP.id}`;
}

// placeApp({ fs, run }, built, target, pid): puts the app at `built` at `target`.
//   It goes beside `target` under a hidden name first (renamed when on the same volume, else
//   copied with ditto). What was at `target` (an older install) is moved aside, the new app
//   renamed in, and the old one removed last: a step that fails leaves the old app in place
//   and nothing under the hidden name. `target` is checked again with appRefused right before
//   it is moved, as the build takes a while.
function placeApp({ fs, run }, built, target, pid) {
  const folder = dirname(target), name = target.slice(folder.length + 1);
  const fresh = `${folder}/.${name}.${pid}.new`, old = `${folder}/.${name}.${pid}.old`;
  fs.mkdirSync(folder, { recursive: true });
  let there;
  try {
    try { fs.renameSync(built, fresh); }
    catch (error) {
      if (error.code !== "EXDEV") throw error;
      must(run("ditto", [built, fresh], "captured"), "ditto");
    }
    const refused = appRefused(fs, run, target);
    if (refused !== null) throw new Error(`${refused}, so it was left as it is`);
    there = kind(fs, target) !== null;
    if (there) fs.renameSync(target, old);
    try { fs.renameSync(fresh, target); }
    catch (error) {
      if (there) fs.renameSync(old, target);
      throw error;
    }
  } catch (error) {
    fs.rmSync(fresh, { recursive: true, force: true });
    throw error;
  }
  if (there) fs.rmSync(old, { recursive: true, force: true });
}

// writeRecord(fs, file, text, pid) → whether it wrote: `text` goes to `file` beside it first
//   and is renamed over it, so the mod never reads half a record. The same text is not written.
function writeRecord(fs, file, text, pid) {
  if (kind(fs, file) === "file" && fs.readFileSync(file, "utf8") === text) return false;
  const folder = dirname(file);
  fs.mkdirSync(folder, { recursive: true });
  const temp = writeBeside(fs, folder, file.slice(folder.length + 1), pid, text);
  try { fs.renameSync(temp, file); }
  catch (error) {
    try { fs.unlinkSync(temp); } catch {}
    throw error;
  }
  return true;
}

// install({ args, fs, run, find, download, platform, here, home, apps, pathVar, tmp, pid, notifier, log, warn }) → exit code
//   args: the command line's arguments: none, or --uninstall alone; anything else is refused
//   (exit 2).
//   here: this repository's folder. home: the Herdr app's home. apps: { system, user }, the
//   /Applications and ~/Applications folders. run: `runner` or a stand-in. find: `spotlight`
//   or a stand-in. download(url) → the bytes. pathVar: the PATH herdr-app is looked up in.
//   tmp: where the app is built. pid names files written beside their targets. notifier: the
//   release to build from (NOTIFIER). log and warn print a line to stdout and stderr.
//   Herdr, herdr-app, the mod's place, what is at the app's place and the zip's fingerprint
//   are all checked before anything is written: if one fails, nothing has changed.
//   `herdr-app check` runs after them, as it writes gpui-kit.d.ts and jsconfig.json into the
//   repository's mod whether it passes or not.
export async function install({ args = [], fs, run, find, download, platform, here, home, apps, pathVar, tmp, pid, notifier = NOTIFIER, log = console.log, warn = console.error }) {
  const uninstalling = args.length === 1 && args[0] === "--uninstall";
  if (args.length > 0 && !uninstalling) {
    warn(`install.mjs takes no arguments but --uninstall, not ${args.map((a) => JSON.stringify(a)).join(" ")}. Nothing was changed.`);
    return 2;
  }
  if (platform !== "darwin") {
    warn("Agent Notification is macOS only.");
    return 1;
  }
  if (uninstalling) return uninstall({ fs, run, here, home, apps, pid, log, warn });
  let herdrApp;
  try { herdrApp = onPath(fs, pathVar, "herdr-app"); }
  catch (error) {
    warn(`Cannot look for herdr-app on PATH: ${error.message}. Nothing was changed.`);
    return 1;
  }
  if (herdrApp === null) {
    warn("herdr-app not found on PATH. Herdr makes ~/.local/bin/herdr-app each time it starts: start Herdr once, put ~/.local/bin on PATH, then run this again. Nothing was changed.");
    return 1;
  }
  let herdr, version;
  try {
    herdr = findHerdr({ fs, run, find, places: [apps.system, apps.user] });
    if (herdr !== null) version = plistValue(fs, run, `${herdr}/Contents/Info.plist`, "CFBundleShortVersionString") ?? "";
  } catch (error) {
    warn(`Cannot look for the Herdr app: ${error.message}. Nothing was changed.`);
    return 1;
  }
  if (herdr === null) {
    warn(`No Herdr app (bundle ID ${HERDR_ID}) found by Spotlight or in ${apps.system} or ${apps.user}: install Herdr (https://herdr.dev), then run this again. Nothing was changed.`);
    return 1;
  }
  if (version === SOURCE_BUILD) {
    const says = run(herdrApp, ["--version"], "captured").stdout.trim();
    warn(`Warning: ${herdr} is a source build (version ${SOURCE_BUILD}), whose version can't be checked here. The mod needs Herdr ${NEEDED} or newer; herdr-app says '${says || "nothing"}'. Going on.`);
  } else if (!atLeast(version, NEEDED)) {
    warn(`Agent Notification needs Herdr ${NEEDED} or newer; ${herdr} is '${version || "no version"}'. Update Herdr (Settings > Updates), then run this again. Nothing was changed.`);
    return 1;
  }
  const iconFile = `${herdr}/Contents/Resources/Herdr.icns`;
  let icon;
  try { icon = kind(fs, iconFile) === "file" ? fs.readFileSync(iconFile) : null; }
  catch (error) {
    warn(`Cannot read ${iconFile}: ${error.message}. Nothing was changed.`);
    return 1;
  }
  if (icon === null) {
    warn(`${iconFile} not found: the notification app takes Herdr's icon from there. Nothing was changed.`);
    return 1;
  }

  const mod = `${home}/mods/${MOD}`, source = `${here}/mods/${MOD}`;
  let place;
  try { place = installPlace(fs, mod, source); }
  catch (error) { place = { refused: `Cannot check ${mod}: ${error.message}. Nothing was changed.` }; }
  if (place.refused) {
    warn(place.refused);
    return 1;
  }

  const app = `${apps.user}/${APP.name}.app`;
  const refused = appRefused(fs, run, app);
  if (refused !== null) {
    warn(`${refused}: it is not ${APP.name}, so it is left as it is. Move it out of the way, then run this again. Nothing was changed.`);
    return 1;
  }

  const url = notifierUrl(notifier.version);
  let zip;
  try { zip = await download(url); }
  catch (error) {
    warn(`Cannot download ${url}: ${error.message}. Nothing was changed.`);
    return 1;
  }
  const sha256 = createHash("sha256").update(zip).digest("hex");
  if (sha256 !== notifier.sha256) {
    warn(`${url} has SHA-256 ${sha256}, not the expected ${notifier.sha256}: the file is not the release this installer trusts. Nothing was changed.`);
    return 1;
  }

  const checked = run(herdrApp, ["check", source], "shown").code;
  if (checked !== 0) return checked;

  const stage = fs.mkdtempSync(`${tmp}/${MOD}-`);
  try {
    const built = buildNotifier({ fs, run, zip, icon, stage });
    if (kind(fs, app) === "dir" && sameTree(fs, built, app)) log(`${app}: already the same.`);
    else {
      placeApp({ fs, run }, built, app, pid);
      log(`${app}: built from terminal-notifier ${notifier.version} with ${herdr}'s icon.`);
    }
  } catch (error) {
    warn(`Cannot build ${app}: ${error.message}. The mod and the install record were not changed.`);
    return 1;
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }

  try {
    fs.mkdirSync(place.target, { recursive: true });
    log(copyReport(copyMod(fs, source, place.target, pid)));
  } catch (error) {
    warn(`Cannot copy to ${mod}: ${error.message}. Files already there are whole; the install record was not changed.`);
    return 1;
  }

  let layout;
  try { layout = planLayout({ fs, run, herdrApp, home }); }
  catch (error) { layout = { note: `Note: cannot read the layout in use: ${error.message}. No layout was set up.` }; }

  // Before the layout, as the mod reads its paths from the record: until it is written, the mod
  // sends nothing. It names the layout an earlier run set up until the one set up now is
  // written: a write that fails leaves the layout as it was, and the record says so.
  const record = `${home}/${RECORD}`;
  let recorded;
  const putRecord = (layoutName) => {
    const text = installRecord({
      notifier: `${app}/Contents/MacOS/${NOTIFIER.executable}`,
      notifierApp: app,
      notifierVersion: notifier.version,
      herdrApp,
      layout: layoutName,
    });
    log(`${record}: ${writeRecord(fs, record, text, pid) ? "written" : "already the same"}.`);
    recorded = layoutName;
  };
  try { putRecord(kind(fs, record) === "file" ? readRecord(fs.readFileSync(record, "utf8")).record?.layout ?? null : null); }
  catch (error) {
    warn(`Cannot write ${record}: ${error.message}.`);
    return 1;
  }

  if (layout.stop) {
    warn(layout.stop);
    return 1;
  }
  if (layout.note) log(layout.note);
  else {
    let done;
    try { done = setUpLayoutFile(fs, layout.file, pid); }
    catch (error) {
      warn(`Cannot set up ${layout.file}: ${error.message}. It was left as it is.`);
      return 1;
    }
    if (done.note) log(done.note);
    else {
      log(done.written ? `${layout.file}: "toast": "${TOAST_MOD}" and the watch block "${WATCH_ID}" set up.` : `${layout.file}: already set up.`);
      if (recorded !== layout.name) {
        try { putRecord(layout.name); }
        catch (error) {
          warn(`Cannot write ${record}: ${error.message}.`);
          return 1;
        }
      }
    }
  }

  log("");
  log(`Note: to stack Herdr's notifications as one group, set System Settings › Notifications › ${APP.name} › "Notification grouping" to "By Application". This installer leaves that setting as it is.`);
  log("Installed.");
  return 0;
}

// personalLayouts(fs, home, recorded) → the personal layout files in <home>/layouts, links
//   followed to files: every *.json there but the ones Herdr ships and hidden ones (a write in
//   progress), save the layout `recorded` names (null: none), which an install sets up under
//   whatever name it has.
function personalLayouts(fs, home, recorded) {
  const folder = `${home}/layouts`;
  let names;
  try { names = fs.readdirSync(folder); }
  catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return [];
    throw error;
  }
  const looked = (name) => !name.startsWith(".") || (recorded !== null && name === `${recorded}.json`);
  return names
    .filter((name) => name.endsWith(".json") && looked(name) && !SHIPPED.includes(name.slice(0, -".json".length)))
    .sort()
    .map((name) => `${folder}/${name}`)
    .filter((file) => isFileAt(fs, file));
}

// uninstall({ fs, run, here, home, apps, pid, log, warn }) → exit code, as install's.
//   Removes, in this order, what an install put there: the toast and the watch block from every
//   personal layout, so Herdr stops opening the mod before its folder goes; the mod's folder; the
//   notification app, at the place the record names or else the usual one; the install record,
//   after the app so that a run stopped before then still finds the app's place; the failure
//   records, with their folder and the mod's data folder when nothing else is in them. Each says
//   what was removed and what was not found. Every personal layout is looked in, not only the one
//   the record names, as a layout set up by an earlier install is not in the record; the one it
//   names is looked in under a hidden name too. A record that cannot be read is said so, and the
//   app looked for at the usual place. What is not the mod's is left: another toast, a node that
//   only has the watch block's id, a layout that cannot be read, a file in the failure folder that
//   is not a failure record, an app of another bundle ID, a link at the mod's place (a developer's
//   link to a checkout). The first step that fails stops the run; running again finishes, as what
//   was removed is then not found.
function uninstall({ fs, run, here, home, apps, pid, log, warn }) {
  const record = `${home}/${RECORD}`, data = dirname(record), failed = `${home}/${FAILED}`, mod = `${home}/mods/${MOD}`;
  let read;
  try { read = readRecord(kind(fs, record) === null ? null : fs.readFileSync(record, "utf8")); }
  catch (error) {
    warn(`Cannot read ${record}: ${error.message}. Nothing was removed.`);
    return 1;
  }
  const recorded = read.record ?? null;
  const app = recorded?.notifierApp?.startsWith("/") ? recorded.notifierApp : `${apps.user}/${APP.name}.app`;
  if (read.problem !== undefined && read.problem !== "missing") {
    log(`Note: ${record} could not be read (${read.problem}), so the notification app is looked for at its usual place, ${app}.`);
  }
  const stopped = (what, error) => {
    warn(`Cannot remove ${what}: ${error.message}. What is listed above was removed; run this again to finish.`);
    return 1;
  };

  let layouts;
  try { layouts = personalLayouts(fs, home, recorded?.layout ?? null); }
  catch (error) {
    warn(`Cannot look in ${home}/layouts: ${error.message}. Nothing was removed.`);
    return 1;
  }
  const toast = `"toast": "${TOAST_MOD}"`, watch = `the watch block "${WATCH_ID}"`;
  let changed = 0, unread = 0;
  for (const file of layouts) {
    let done;
    try { done = changeLayoutFile(fs, file, pid, tearDownLayout); }
    catch (error) { return stopped(`${toast} and ${watch} from ${file}`, error); }
    if (done.changing) {
      warn(`${changingNote(file)} What is listed above was removed; run this again to finish.`);
      return 1;
    }
    if (done.unreadable !== undefined) {
      unread++;
      log(`Note: ${file} ${done.unreadable}, so it was not looked in and was left as it is.`);
      continue;
    }
    if (done.foreign > 0) log(`Note: ${file} has a node "${WATCH_ID}" that is not the watch block, so that node was left as it is.`);
    if (done.written) {
      changed++;
      const removed = [done.toast && toast, done.watch > 0 && watch].filter(Boolean);
      const missing = [!done.toast && toast, done.watch === 0 && watch].filter(Boolean);
      log(`${file}: ${removed.join(" and ")} removed${missing.length > 0 ? `; ${missing.join(" and ")} not found` : ""}.`);
    }
  }
  if (changed === 0) log(`${home}/layouts: ${toast} and ${watch} not found in any layout${unread > 0 ? " that could be read" : ""}.`);

  try {
    const there = kind(fs, mod), source = `${here}/mods/${MOD}`;
    if (there === null) log(`${mod}: not found.`);
    else if (there === "link") log(`Note: ${mod} is a link to ${fs.readlinkSync(mod)}, so it was left as it is: remove the link yourself.`);
    else if (there !== "dir") log(`Note: ${mod} is a file, not the mod's folder, so it was left as it is.`);
    else if (isWithin(fs, realPath(fs, mod), realPath(fs, source)) || isWithin(fs, realPath(fs, source), realPath(fs, mod))) {
      log(`Note: ${mod} and this repository's mod (${source}) are the same folder or one holds the other, so it was left as it is.`);
    } else {
      fs.rmSync(mod, { recursive: true });
      log(`${mod}: removed.`);
    }
  } catch (error) { return stopped(mod, error); }

  try {
    if (kind(fs, app) === null) log(`${app}: not found.`);
    else {
      const refused = appRefused(fs, run, app);
      if (refused !== null) log(`Note: ${refused}, so it was left as it is.`);
      else {
        fs.rmSync(app, { recursive: true });
        log(`${app}: removed.`);
      }
    }
  } catch (error) { return stopped(app, error); }

  try {
    if (kind(fs, record) === null) log(`${record}: not found.`);
    else {
      fs.rmSync(record, { recursive: true });
      log(`${record}: removed.`);
    }
  } catch (error) { return stopped(record, error); }

  try {
    if (kind(fs, failed) === "dir") {
      for (const name of fs.readdirSync(failed)) {
        if (isFailureFile(name) && kind(fs, `${failed}/${name}`) === "file") fs.unlinkSync(`${failed}/${name}`);
      }
      const left = fs.readdirSync(failed);
      if (left.length === 0) fs.rmdirSync(failed);
      else log(`Note: ${failed} holds ${left.join(", ")}, which are not failure records, so they were left.`);
    }
    if (kind(fs, data) === "dir") {
      const left = fs.readdirSync(data);
      if (left.length === 0) fs.rmdirSync(data);
      else log(`Note: ${data} holds ${left.join(", ")}, which this installer did not put there, so it was left.`);
    }
  } catch (error) { return stopped(`the failure records in ${failed}`, error); }

  log("Uninstalled.");
  return 0;
}

// Run as a script, not imported by a test. Node loads the script at its real path, so a path
// to it through a link (a checkout linked into ~/code) is resolved before the two are compared.
const invoked = typeof process !== "undefined" && process.argv[1] && await (async () => {
  const { realpathSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
})();
if (invoked) {
  const fs = await import("node:fs");
  const { spawnSync } = await import("node:child_process");
  const { homedir, tmpdir } = await import("node:os");
  const { fileURLToPath } = await import("node:url");
  const here = fileURLToPath(new URL(".", import.meta.url)).replace(/\/$/, "");
  const run = runner(spawnSync);
  process.exitCode = await install({
    args: process.argv.slice(2), fs, run, find: spotlight(run), platform: process.platform, here, pid: process.pid,
    home: process.env.HERDR_APP_HOME || `${homedir()}/.config/herdr-app`,
    apps: { system: "/Applications", user: `${homedir()}/Applications` },
    pathVar: process.env.PATH, tmp: tmpdir(),
    download: async (url) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    },
  });
}
