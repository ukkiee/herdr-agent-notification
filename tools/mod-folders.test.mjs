// Checks what oxlint cannot see in mods/agent-notification: which folders hold modules, that every test
// sits beside its module, and that every relative import is written in its shortest form and names
// a file the installed mod holds. Imports are read with oxc-parser, oxlint's parser, so an import
// later on a line counts and one quoted in a string or comment does not. The import direction between the folders, bare imports and cycles
// are oxlint's (.oxlintrc.json, bun run lint); its folder rules match the import text, so they hold
// only while that text is the shortest form checked here.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseSync } from "oxc-parser";

const MOD_NAME = "mods/agent-notification";
const MOD = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), MOD_NAME);
const ROOT = "root";
// main.js is the entry file Herdr loads by name, so it stays at the mod root.
const ROOT_FILES = ["main.js"];
const FOLDERS = ["core/domain", "core/app", "core/ports", "adapters/in", "adapters/out"];

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    // Dot folders are read too: bun test does not collect a test inside one, so the folder rules
    // below are what catch it.
    if (entry.name === "node_modules") return [];
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const files = walk(MOD).map((full) => path.relative(MOD, full).split(path.sep).join("/"));
const fileSet = new Set(files);
const scriptsOf = (list) => list.filter((rel) => rel.endsWith(".js") || rel.endsWith(".mjs"));
const scripts = scriptsOf(files);
const isTest = (rel) => rel.endsWith(".test.mjs");
const modules = scripts.filter((rel) => rel.endsWith(".js"));

function folderOf(rel) {
  const dir = path.posix.dirname(rel);
  if (dir === ".") return ROOT_FILES.includes(rel) ? ROOT : null;
  return FOLDERS.includes(dir) ? dir : null;
}

// The specifier as written when it is a plain string, or a template with no ${}; null when it is
// computed at run time, which is skipped.
function literalOf(node) {
  if (node?.type === "Literal" && typeof node.value === "string") return node.value;
  if (node?.type === "TemplateLiteral" && node.expressions.length === 0) return node.quasis[0].value.cooked;
  return null;
}

const isImportMetaUrl = (node) =>
  node?.type === "MemberExpression" && !node.computed && node.property.name === "url" &&
  node.object.type === "MetaProperty" && node.object.meta.name === "import" && node.object.property.name === "meta";

// Every specifier in the tree: import and export ... from, import(), and new URL(x, import.meta.url).
function specifiersIn(node, found) {
  if (Array.isArray(node)) {
    for (const child of node) specifiersIn(child, found);
    return found;
  }
  if (!node || typeof node !== "object") return found;
  if (node.type === "ImportDeclaration" || node.type === "ExportNamedDeclaration" || node.type === "ExportAllDeclaration") {
    if (node.source) found.push({ kind: "import", node: node.source });
  } else if (node.type === "ImportExpression") {
    found.push({ kind: "import()", node: node.source });
  } else if (node.type === "NewExpression" && node.callee.type === "Identifier" && node.callee.name === "URL" && isImportMetaUrl(node.arguments[1])) {
    found.push({ kind: "new URL", node: node.arguments[0] });
  }
  for (const [key, value] of Object.entries(node)) if (key !== "type" && value && typeof value === "object") specifiersIn(value, found);
  return found;
}

// A file that does not parse yields its parse errors and no imports, so the caller can fail on it.
function importsIn(rel, source) {
  const { program, errors } = parseSync(rel, source, { sourceType: "module", lang: "js" });
  if (errors.length > 0) return { imports: [], errors: errors.map((error) => `${MOD_NAME}/${rel}: ${error.message}`) };
  const imports = specifiersIn(program, []).flatMap(({ kind, node }) => {
    const spec = literalOf(node);
    if (spec === null) return [];
    // node.start counts UTF-16 units, as String.prototype.slice does.
    const line = source.slice(0, node.start).split("\n").length;
    // new URL("x.json", import.meta.url) is relative even without "./".
    const relative = kind === "new URL" ? !/^[a-z][\w+.-]*:/i.test(spec) : spec.startsWith("./") || spec.startsWith("../");
    const target = relative ? path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec)) : null;
    return [{ rel, spec, relative, target, kind, line, where: `${MOD_NAME}/${rel}:${line} ${kind} "${spec}"` }];
  });
  return { imports, errors: [] };
}

const read = scripts.map((rel) => importsIn(rel, fs.readFileSync(path.join(MOD, rel), "utf8")));
const relativeImports = read.flatMap(({ imports }) => imports).filter((found) => found.relative);

// The shortest way to write a relative specifier: "./" or "../" only at the start, no "a/.." and
// no "//". A new URL path may also start bare ("extensions.json").
function shortestOf(spec) {
  const normal = path.posix.normalize(spec);
  return normal.startsWith("../") || !spec.startsWith("./") ? normal : `./${normal}`;
}

// Whether the path climbs above the mod root on the way, even if it comes back in: the folder it
// passes through is named by wherever the mod is installed, not by this repository.
function leavesMod(rel, spec) {
  let depth = path.posix.dirname(rel) === "." ? 0 : path.posix.dirname(rel).split("/").length;
  for (const part of spec.split("/")) {
    if (part === "..") depth -= 1;
    else if (part !== "." && part !== "") depth += 1;
    if (depth < 0) return true;
  }
  return false;
}

function failWith(rule, problems) {
  if (problems.length === 0) return;
  assert.fail(`${rule}: ${problems.join("\n")}\n(${problems.length} in all)`);
}

// Every problem with where a file sits, for a list of paths relative to the mod root, as
// { kind, file } plus what the message needs. The tests compare these; describe() words them.
function folderProblems(list) {
  const set = new Set(list);
  const problems = [];
  for (const rel of scriptsOf(list)) {
    if (isTest(rel)) {
      const module = rel.replace(/\.test\.mjs$/, ".js");
      if (!set.has(module)) problems.push({ kind: "test-without-module", file: rel, module });
    } else if (rel.endsWith(".mjs")) {
      problems.push({ kind: "mjs-module", file: rel });
    } else if (!folderOf(rel)) {
      const dir = path.posix.dirname(rel);
      problems.push(dir === "." ? { kind: "module-at-root", file: rel } : { kind: "module-outside-folders", file: rel, folder: dir });
    }
  }
  return problems;
}

const FOLDER_MESSAGES = {
  "test-without-module": ({ file, module }) => `${MOD_NAME}/${file} has no ${module} beside it`,
  "mjs-module": ({ file }) => `${MOD_NAME}/${file} is an .mjs that is not a test; Herdr loads the mod's modules as .js`,
  "module-at-root": ({ file }) => `${MOD_NAME}/${file} is at the mod root, which holds only ${ROOT_FILES.join(", ")}`,
  "module-outside-folders": ({ file, folder }) => `${MOD_NAME}/${file} is in ${folder}/, which is not one of ${FOLDERS.join(", ")}`,
};
const describe = (problem) => FOLDER_MESSAGES[problem.kind](problem);

test("the scan read the mod, so the checks below cannot pass on nothing", () => {
  assert.ok(fileSet.has("mod.json"), `no mod.json found under ${MOD}`);
  for (const entry of ROOT_FILES) assert.ok(modules.includes(entry), `no ${entry} found under ${MOD}`);
});

test("every module sits in an allowed folder and every test beside its module", () => {
  failWith("folders", folderProblems(files).map(describe));
});

test("the folder rules catch a test away from its module and a module outside the allowed folders", () => {
  const allowed = ["main.js", "mod.json", "core/domain/alert.js", "core/domain/alert.test.mjs", "adapters/out/notifier.js"];
  assert.deepEqual(folderProblems(allowed), []);
  const found = folderProblems([
    ...allowed,
    "core/app/watch.test.mjs",
    "lib/util.js",
    "helper.js",
    "core/domain/build.mjs",
    ".internal/util.js",
    ".internal/orphan.test.mjs",
  ]);
  assert.deepEqual(
    found.map(({ kind, file }) => ({ kind, file })),
    [
      { kind: "test-without-module", file: "core/app/watch.test.mjs" },
      { kind: "module-outside-folders", file: "lib/util.js" },
      { kind: "module-at-root", file: "helper.js" },
      { kind: "mjs-module", file: "core/domain/build.mjs" },
      { kind: "module-outside-folders", file: ".internal/util.js" },
      { kind: "test-without-module", file: ".internal/orphan.test.mjs" },
    ],
  );
  for (const problem of found) assert.ok(describe(problem).includes(problem.file), `no file in the message for ${problem.kind}`);
});

test("every module parses, so no import goes unread", () => {
  failWith("parse", read.flatMap(({ errors }) => errors));
});

test("every relative import and new URL points at a file that exists", () => {
  const problems = relativeImports
    .filter(({ target }) => !fs.existsSync(path.join(MOD, target)) || !fs.statSync(path.join(MOD, target)).isFile())
    .map(({ where, target }) => `${where}: no file ${target}`);
  failWith("imports", problems);
});

test("every relative import is written in its shortest form, the text oxlint's folder rules read", () => {
  const problems = relativeImports
    .filter(({ spec }) => spec !== shortestOf(spec))
    .map(({ where, spec }) => `${where}: write it "${shortestOf(spec)}"`);
  failWith("import paths", problems);
});

test("every relative import names a file the installed mod holds, and none an entry file", () => {
  const problems = [];
  for (const { where, rel, spec, target } of relativeImports) {
    if (leavesMod(rel, spec)) problems.push(`${where}: leaves ${MOD_NAME}, which is installed on its own`);
    else if (isTest(target)) problems.push(`${where}: ${target} is a test, which the installer leaves out`);
    else if (!fileSet.has(target)) problems.push(`${where}: no file ${target} in the mod`);
    else if (ROOT_FILES.includes(target)) problems.push(`${where}: ${target} is the entry file Herdr loads, so nothing imports it`);
  }
  failWith("import targets", problems);
});

test("the shortest form keeps short paths and rewrites the long ways round", () => {
  for (const spec of ["./a.js", "../a.js", "../../b/c.js", "extensions.json"]) assert.equal(shortestOf(spec), spec);
  assert.equal(shortestOf("./../a.js"), "../a.js");
  assert.equal(shortestOf("a/../b.js"), "b.js");
  assert.equal(shortestOf("../x/./y.js"), "../x/y.js");
  assert.equal(shortestOf("../../.././main.js"), "../../../main.js");
  assert.equal(shortestOf("./a//b.js"), "./a/b.js");
  assert.equal(leavesMod("core/app/x.js", "../../main.js"), false);
  assert.equal(leavesMod("core/app/x.js", "../../../agent-notification/main.js"), true);
  assert.equal(leavesMod("main.js", "../install.mjs"), true);
});

test("the import reader reads every import in the code and none quoted in strings or comments", () => {
  const read = (source) => {
    const { imports, errors } = importsIn("core/domain/x.js", source);
    assert.deepEqual(errors, []);
    return imports.map(({ kind, spec, line }) => `${kind} ${spec}@${line}`).sort();
  };
  const source = [
    'export const first = 1; import "./missing.js";',
    'const guide = \'import "./guide.js";\';',
    "const example = `import(\"./example.js\")`;",
    "/* note */ import \"./a.js\";",
    'export { b } /* c */ from "./b.js";',
    'export * from "./c.js";',
    '// import "./quoted-line.js";',
    "/*",
    ' * import d from "./quoted-block.js";',
    " */",
    'const lazy = () => import("./lazy.js");',
    "const computed = (name) => import(`./${name}.js`);",
    'const data = new URL("extensions.json", import.meta.url);',
    'const page = new URL("./page.html", "https://example.com/");',
  ].join("\n");
  assert.deepEqual(read(source), [
    "import ./a.js@4",
    "import ./b.js@5",
    "import ./c.js@6",
    "import ./missing.js@1",
    "import() ./lazy.js@11",
    "new URL extensions.json@13",
  ]);
});

test("a file that does not parse is reported, not read as having no imports", () => {
  const { imports, errors } = importsIn("core/domain/x.js", 'import "./a.js"; const = ;');
  assert.deepEqual(imports, []);
  assert.equal(errors.length > 0, true);
});
