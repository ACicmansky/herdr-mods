// Run with: node mods/personal-chrome/test.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const context = {
  View: class {},
  checking: () => true,
  SliderState: { new: () => ({ on() {} }) },
  props: () => ({}),
  window: () => null,
  shared: () => undefined,
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, "main.js"), "utf8")
  .replace(/^import .*;\r?$/gm, "")
  .replace("export default class WorkspaceChrome", "globalThis.WorkspaceChrome = class WorkspaceChrome"), context);

// A context that records what a view starts: tasks and timers.
function cx() {
  const started = [];
  const context = { started, notify() {} };
  context.spawn = (body) => { started.push(["spawn", body]); return context; };
  context.timer = { after: (ms, fn) => started.push(["after", ms, fn]) };
  return context;
}

// During `herdr-app check` (checking() is true) nothing may start that would be left
// behind; the state is still set up, so the render has something to draw.
const checked = new context.WorkspaceChrome();
const checkCx = cx();
checked.init({}, checkCx);
assert.equal(checkCx.started.length, 0, "no task or timer during a check");
assert.ok(checked.volumeState, "the slider state is still made");
assert.equal(checked.volume, 100);
assert.equal(checked.syncedVolume, false);

// Live: the deferred volume sync waits for props() the usual way.
context.checking = () => false;
const live = new context.WorkspaceChrome();
const liveCx = cx();
live.init({}, liveCx);
assert.deepEqual(liveCx.started.map((s) => s.slice(0, 2)), [["after", 250], ["after", 1200]], "two deferred syncs");

// Live, with the footer known at once on Windows: the sync starts now.
context.props = () => ({ footer: true });
context.window = () => ({ platform: "windows" });
const footer = new context.WorkspaceChrome();
const footerCx = cx();
footer.init({}, footerCx);
assert.equal(footerCx.started.length, 1);
assert.equal(footerCx.started[0][0], "spawn");
assert.equal(footer.syncedVolume, true);

console.log("Personal chrome checks passed.");
