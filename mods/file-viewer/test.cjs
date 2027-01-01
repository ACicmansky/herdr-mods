// Run with: node mods/file-viewer/test.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

// Loads a mod module with its imports stripped, so what it exports becomes a global of `context`.
function load(file, context) {
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, file), "utf8")
    .replace(/^import .*;\r?$/gm, "")
    .replace(/^export default class (\w+)/gm, "globalThis.$1 = class $1")
    .replace(/^export (?=(async )?function|const|let)/gm, ""), context);
}

// Objects made inside the vm have another realm's prototypes: a JSON copy compares by value.
const plain = (v) => JSON.parse(JSON.stringify(v));

// A stand-in for gpui elements: every method returns the element, so a render
// runs to the end; children and calls can be looked at afterwards.
function element(tag) {
  const el = { tag, children: [], calls: [] };
  const proxy = new Proxy(el, {
    get(target, key) {
      if (key in target) return target[key];
      return (...args) => {
        target.calls.push([key, ...args]);
        if (key === "child") target.children.push(args[0]);
        if (key === "when" && args[0]) args[1](proxy);
        return proxy;
      };
    },
  });
  return proxy;
}
const descendants = (node) => [node, ...(node?.children ?? []).filter((child) => child && typeof child === "object").flatMap(descendants)];

async function main() {
  const link = {};
  load("link.js", link);
  const { parseFragment, lineRangeToOffsets, languageFor } = link;

  assert.deepEqual(plain(parseFragment("file://wsl.localhost/Ubuntu/home/a/b.rs#L161-L200")),
    { path: "file://wsl.localhost/Ubuntu/home/a/b.rs", line: 161, end: 200 });
  assert.deepEqual(plain(parseFragment("/x/a.md#L3")), { path: "/x/a.md", line: 3, end: null });
  assert.deepEqual(plain(parseFragment("/x/a.md#L3-7")), { path: "/x/a.md", line: 3, end: 7 });
  assert.deepEqual(plain(parseFragment("/x/a.md#l3-l7")), { path: "/x/a.md", line: 3, end: 7 });
  assert.deepEqual(plain(parseFragment("/x/a.md#L7-L3")), { path: "/x/a.md", line: 7, end: null }, "backwards: one line");
  assert.deepEqual(plain(parseFragment("/x/a.md")), { path: "/x/a.md", line: null, end: null });
  assert.deepEqual(plain(parseFragment(null)), { path: "", line: null, end: null });
  assert.deepEqual(plain(parseFragment("/x/a#L1.md")), { path: "/x/a#L1.md", line: null, end: null }, "only at the end");
  assert.deepEqual(plain(parseFragment("/x/C# guide.md")), { path: "/x/C# guide.md", line: null, end: null });

  const text = "one\n-two-\nthree\n";
  assert.deepEqual(plain(lineRangeToOffsets(text, 2)), { start: 4, end: 10 }, "a line, its break included");
  assert.deepEqual(plain(lineRangeToOffsets(text, 2, 3)), { start: 4, end: 16 });
  assert.deepEqual(plain(lineRangeToOffsets(text, 1)), { start: 0, end: 4 });
  assert.deepEqual(plain(lineRangeToOffsets(text, 99)), { start: 10, end: 16 }, "past the end: the last line");
  assert.deepEqual(plain(lineRangeToOffsets(text, 3, 99)), { start: 10, end: 16 });
  assert.deepEqual(plain(lineRangeToOffsets("a\nb", 2)), { start: 2, end: 3 }, "no final break");
  assert.deepEqual(plain(lineRangeToOffsets("a\r\nb\r\n", 2)), { start: 3, end: 6 });
  assert.deepEqual(plain(lineRangeToOffsets("a😀\nb\n", 2)), { start: 4, end: 6 }, "offsets count UTF-16 code units");
  assert.equal(lineRangeToOffsets(text, null), null);

  assert.equal(languageFor("/x/a.ts"), "js");
  assert.equal(languageFor("/x/a.tsx"), "js");
  assert.equal(languageFor("/x/a.cjs"), "js");
  assert.equal(languageFor("/x/a.yml"), "yaml");
  assert.equal(languageFor("/x/a.markdown"), "md");
  assert.equal(languageFor("/x/a.MD"), "md");
  assert.equal(languageFor("/x/a.rs"), "rs");
  assert.equal(languageFor("/x/Makefile"), "txt");
  assert.equal(languageFor(null), "txt");

  // handleLink
  const calls = { reads: [], runs: [], shared: {}, notices: [] };
  let files = { "/home/a/b.rs": "x\ny\nz\n", "/home/a/notes.md": "# t\n" };
  let tabs = [{ id: "t1" }];
  Object.assign(link, {
    readTextFile: async (p, options) => { calls.reads.push([p, options]); return p in files ? files[p] : null; },
    run: (name, args) => {
      calls.runs.push([name, args]);
      if (name === "tab.new") tabs = [...tabs, { id: `t${tabs.length + 1}` }];
    },
    shared: (k) => calls.shared[k],
    setShared: (k, v) => { calls.shared[k] = plain(v); },
    notify: (n) => calls.notices.push(n),
    spaces: () => [{ tabs }],
  });
  const source = { terminal: "x9", machine: null, cwd: "/home/a", pane: "p", tab: "t1", space: "s1" };
  const file = (raw, path, extra = {}) => ({ link: { kind: "file", raw, path, ...extra }, source });
  const lastRun = () => calls.runs.at(-1);

  assert.equal(await link.handleLink({ link: { kind: "url", raw: "https://herdr.dev", url: "https://herdr.dev" }, source }), "pass");
  assert.equal(await link.handleLink(file("file:///home/a/none.rs#L2", "/home/a/none.rs")), "pass", "a missing file: nothing opened");
  assert.equal(await link.handleLink(file("file:///home/a/none.rs", null)), "pass", "no path (remote or unresolved)");
  assert.deepEqual(calls.notices.map((n) => n.title), ["Not found", "Not found"]);
  assert.equal(calls.runs.length, 0);

  assert.equal(await link.handleLink(file("file://wsl.localhost/Ubuntu/home/a/b.rs#L2", "/home/a/b.rs")), "handled");
  assert.deepEqual(plain(calls.reads.at(-1)), ["/home/a/b.rs", { on: null }]);
  assert.deepEqual(plain(lastRun()), ["tab.new", { name: "b.rs", space: "s1", mod: "file-viewer", props: { path: "/home/a/b.rs", line: 2, end: null, machine: null } }]);
  assert.deepEqual(plain(calls.shared["file-viewer.open"]), { "/home/a/b.rs": "t2" }, "the new tab is remembered");

  calls.runs.length = 0;
  assert.equal(await link.handleLink(file("file://wsl.localhost/Ubuntu/home/a/b.rs#L1-L2", "/home/a/b.rs#L1-L2")), "handled");
  assert.deepEqual(plain(calls.reads.at(-1)), ["/home/a/b.rs", { on: null }], "a fragment kept on the path is stripped");
  assert.deepEqual(plain(calls.runs), [["tab.select", { id: "t2" }]], "the open tab is selected, not a second one");
  const jump = calls.shared["file-viewer.jump"];
  assert.deepEqual([jump.path, jump.line, jump.end], ["/home/a/b.rs", 1, 2]);
  assert.equal(typeof jump.at, "number");

  // A plain path with Herdr's own :line: the first line comes from Herdr when raw names none.
  assert.equal(await link.handleLink(file("notes.md", "/home/a/notes.md", { line: 1 })), "handled");
  assert.deepEqual(plain(lastRun()[1].props), { path: "/home/a/notes.md", line: 1, end: null, machine: null });

  // Closed tabs are forgotten and replaced; a remote terminal reads through its machine.
  tabs = [{ id: "t1" }];
  const remote = { ...source, machine: "box" };
  assert.equal(await link.handleLink({ link: { kind: "file", raw: "/home/a/b.rs", path: "/home/a/b.rs" }, source: remote }), "handled");
  assert.deepEqual(plain(calls.reads.at(-1)), ["/home/a/b.rs", { on: "box" }]);
  assert.deepEqual(plain(lastRun()), ["tab.new", { name: "b.rs", space: "s1", mod: "file-viewer", props: { path: "/home/a/b.rs", line: null, end: null, machine: "box" } }]);
  assert.deepEqual(plain(calls.shared["file-viewer.open"]), { "/home/a/b.rs": "t2" }, "only the new tab is remembered");
  assert.equal(calls.shared["file-viewer.jump"], null, "a new tab is not moved by an earlier jump");

  // The viewer: a check renders without a read or a task; live it reads, selects and re-selects.
  let props = {};
  const editors = [];
  const reads = [];
  const colors = { ansi1: "#1", ansi2: "#2", ansi3: "#3", ansi4: "#4", ansi5: "#5", ansi6: "#6", dim: "#d", selected: "#s", background: "#b", border: "#0", foreground: "#f", muted: "#m", blocked: "#r", hover: "#h" };
  const viewer = {
    View: class {},
    lineRangeToOffsets,
    languageFor,
    div: () => element("div"), h_flex: () => element("h_flex"), v_flex: () => element("v_flex"),
    Editor: { new: () => element("editor") },
    EditorState: {
      new: (options) => {
        const state = { options, selections: [], release() {} };
        state.set_selected_range = (r) => state.selections.push(r);
        editors.push(state);
        return state;
      },
    },
    TextView: { markdown: (id, text) => element(`markdown:${id}:${text}`) },
    theme: () => colors,
    settings: () => ({ font_family: "Mono", font_size: 13 }),
    shared: () => calls.shared["file-viewer.jump"],
    props: () => props,
    readTextFile: async (p, options) => { reads.push([p, options]); return p in files ? files[p] : null; },
    checking: () => true,
  };
  load("main.js", viewer);
  const context = (tag) => {
    const cx = { tag, spawned: [], notify() {}, timer: { every() {}, after() {} } };
    cx.spawn = (body) => cx.spawned.push(body(cx));
    return cx;
  };
  const shows = (node, text) => descendants(node).some((n) => n.calls.some(([k, v]) => k === "child" && v === text));
  const last = () => editors.at(-1);

  const checked = new viewer.Viewer();
  const checkCx = context("check");
  checked.init({}, checkCx);
  const checkRender = checked.render(checkCx);
  assert.equal(reads.length, 0, "no read during a check");
  assert.equal(checkCx.spawned.length, 0, "no task during a check");
  assert.equal(editors.length, 1, "the check still renders an editor");
  assert.equal(last().options.readonly, true);
  assert.ok(descendants(checkRender).some((n) => n.tag === "editor"));

  viewer.checking = () => false;
  props = { path: "/home/a/b.rs", line: 2, end: 3 };
  files["/home/a/b.rs"] = "x\ny😀\nz\nw";
  const live = new viewer.Viewer();
  const liveCx = context("live");
  live.init({}, liveCx);
  assert.equal(liveCx.spawned.length, 1);
  await Promise.all(liveCx.spawned);
  assert.equal(reads.length, 1);
  assert.equal(reads[0][0], "/home/a/b.rs");
  assert.equal(last().options.language, "rs");
  assert.equal(last().options.value, "x\ny😀\nz\nw");
  assert.deepEqual(plain(last().options.syntax), { keyword: "#5", string: "#2", comment: "#d", function: "#4", type: "#3", number: "#1", constant: "#6" });
  const liveRender = live.render(liveCx);
  live.render(liveCx);
  assert.deepEqual(plain(last().selections), [{ start: 2, end: 8 }], "lines 2-3 by UTF-16 offsets, selected once");
  assert.ok(shows(liveRender, ":2-3") && shows(liveRender, "/home/a/b.rs"), "the header names the path and the range");
  calls.shared["file-viewer.jump"] = { path: "/home/a/b.rs", line: 4, end: null, at: 1 };
  live.render(liveCx);
  assert.deepEqual(plain(last().selections.at(-1)), { start: 8, end: 9 }, "a jump moves the selection");
  calls.shared["file-viewer.jump"] = { path: "/other.rs", line: 1, end: null, at: 2 };
  live.render(liveCx);
  assert.equal(last().selections.length, 2, "another file's jump is ignored");

  // Props that arrive after init (a cold restart) are picked up at render.
  props = {};
  const late = new viewer.Viewer();
  const lateCx = context("late");
  late.init({}, lateCx);
  assert.equal(lateCx.spawned.length, 0);
  props = { path: "/home/a/b.rs" };
  late.render(lateCx);
  assert.equal(lateCx.spawned.length, 1);
  await Promise.all(lateCx.spawned);
  assert.equal(late.text, "x\ny😀\nz\nw");

  // Markdown renders through TextView with the lines painted; a missing file says so.
  editors.length = 0;
  props = { path: "/home/a/notes.md", line: 2 };
  files["/home/a/notes.md"] = "# t\n\nbody\n";
  const md = new viewer.Viewer();
  const mdCx = context("md");
  md.init({}, mdCx);
  await Promise.all(mdCx.spawned);
  const mdRender = md.render(mdCx);
  assert.equal(editors.length, 0, "Markdown never makes an editor");
  const markdown = descendants(mdRender).find((n) => n.tag === `markdown:file-viewer:# t\n\nbody\n`);
  assert.ok(markdown, "rendered by TextView.markdown");
  assert.deepEqual(markdown.calls.find(([k]) => k === "highlight_range").slice(1).map(String), ["4", "5", "#s"]);

  props = { path: "/home/a/gone.md" };
  const gone = new viewer.Viewer();
  const goneCx = context("gone");
  gone.init({}, goneCx);
  await Promise.all(goneCx.spawned);
  assert.equal(gone.error, "Not found");
  assert.ok(shows(gone.render(goneCx), "Not found"));

  props = { path: "/home/a/bin.rs" };
  files["/home/a/bin.rs"] = "a\0b";
  const binary = new viewer.Viewer();
  const binCx = context("bin");
  binary.init({}, binCx);
  await Promise.all(binCx.spawned);
  assert.equal(binary.error, "Binary file · no text preview");

  console.log("File viewer checks passed.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
