// Run with: node mods/personal-spaces/test.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const element = () => ({});
const context = {
  View: class {},
  checking: () => true,
  div: element, svg: element, v_flex: element, h_flex: element,
  ScrollHandle: { new: () => ({ scroll_to_item() {} }) },
  spaces: () => [],
  machines: () => [],
  panes: () => [],
  run() {}, openOverlay() {},
  exec: async () => ({ code: 1, stderr: "fatal: not a git repository" }),
  hc: async () => ({ code: 0, stdout: "{}" }),
  theme: () => ({}),
  shared: () => undefined,
  setShared() {},
  watchFolder: () => Promise.resolve([]),
  window: () => null,
  layout: () => ({}),
  localStorage: { getItem: () => null, setItem() {} },
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, "main.js"), "utf8")
  .replace(/^import .*;\r?$/gm, "")
  .replace("export default class Spaces", "globalThis.Spaces = class Spaces")
  .replace(/^export (?=function)/gm, ""), context);

// A context that records what a view starts: tasks and timers.
function cx() {
  const started = [];
  const context = { started, notified: 0, notify() { context.notified++; } };
  context.spawn = (body) => { started.push(["spawn", body]); return context; };
  context.timer = { every: (ms, fn) => started.push(["every", ms, fn]) };
  return context;
}

async function main() {
  // During `herdr-app check` (checking() is true) hc must not run for real, and nothing
  // may start that would be left behind; the list's state is still set up.
  let hcCalls = 0;
  context.hc = async () => { hcCalls++; return { code: 0, stdout: "{}" }; };
  const checked = new context.Spaces();
  const checkCx = cx();
  checked.init({}, checkCx);
  assert.equal(checkCx.started.length, 0, "no task or timer during a check");
  assert.equal(hcCalls, 0, "hc stays quiet during a check");
  assert.ok(checked.scroll, "the scroll handle is still made");
  assert.equal(checked.pending.size, 0, "the pending set is still made");
  // Without a window (during a check) the fallback look at old places is skipped, not a throw.
  assert.deepEqual([...checked.due(Date.now(), [], [])], []);

  // Live: the machine list is asked for and the two pollers registered.
  context.checking = () => false;
  const live = new context.Spaces();
  const liveCx = cx();
  live.init({}, liveCx);
  assert.deepEqual(liveCx.started.map((s) => s[0]), ["spawn", "every", "every"]);
  assert.deepEqual(liveCx.started.slice(1).map((s) => s[1]), [15000, 250], "machines every 15 s, refs every 250 ms");
  await liveCx.started[0][1](liveCx);
  assert.equal(hcCalls, 1);

  // A refresh that throws lets go of `refreshing`, so later looks at git can start again.
  const failing = new context.Spaces();
  const failCx = cx();
  failing.refreshing = false;
  failing.pending = new Set();
  failing.check = async () => { throw new Error("the machine is away"); };
  failing.refreshGit(["[null,\"/repo\"]"], failCx);
  assert.equal(failing.refreshing, true);
  assert.equal(failCx.started.length, 1);
  await assert.rejects(failCx.started[0][1](failCx), /away/);
  assert.equal(failing.refreshing, false, "released in finally");
  assert.equal(failCx.notified, 1);

  console.log("Personal spaces checks passed.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
