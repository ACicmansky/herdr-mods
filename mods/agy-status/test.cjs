// Run with: node mods/agy-status/test.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

function createElementStub(tag) {
  const node = { tag, props: {}, children: [], text: [] };
  const proxy = new Proxy(node, {
    get(target, prop) {
      if (prop === "when") {
        return (cond, fn) => {
          if (cond) fn(proxy);
          return proxy;
        };
      }
      if (prop === "child") {
        return (item) => {
          if (typeof item === "string") target.text.push(item);
          else if (item) target.children.push(item);
          return proxy;
        };
      }
      if (prop === "children") {
        return (items) => {
          for (const item of items) {
            if (typeof item === "string") target.text.push(item);
            else if (item) target.children.push(item);
          }
          return proxy;
        };
      }
      if (prop === "id") {
        return (val) => {
          target.elementId = val;
          return proxy;
        };
      }
      if (prop === "tag" || prop === "props" || prop === "text" || prop === "elementId" || prop === "_children") {
        return prop === "_children" ? target.children : target[prop];
      }
      return (...args) => {
        target.props[prop] = args.length <= 1 ? args[0] : args;
        return proxy;
      };
    },
  });
  return proxy;
}

function collectNodes(node, out = []) {
  if (!node || typeof node !== "object") return out;
  out.push(node);
  for (const child of node._children ?? []) collectNodes(child, out);
  return out;
}

const texts = (node) => collectNodes(node).flatMap((n) => n.text ?? []);

// A cx for init/refresh: timers and spawns are recorded so a test can fire or await them.
function makeCx() {
  const cx = {
    timers: [],
    spawns: [],
    notifies: 0,
    clipboard: [],
    stopped: 0,
    timer: {
      every(ms, fn) {
        cx.timers.push({ ms, fn });
        return { ms, fn };
      },
    },
    spawn(body) {
      const task = Promise.resolve(body(cx));
      cx.spawns.push(task);
      return task;
    },
    notify() {
      cx.notifies++;
    },
    write_to_clipboard(text) {
      cx.clipboard.push(text);
    },
    stop_propagation() {
      cx.stopped++;
    },
  };
  return cx;
}

async function main() {
  const worker = await import(pathToFileURL(path.join(__dirname, "worker.js")).href);

  // 1. Primary Firstmate session must NOT be flagged as a worker.
  const primarySpace = {
    id: "wsl/sp657084453db4e9666f5138f3bb1317d2",
    name: "Firstmate",
    folder: "/home/dev/src/firstmate",
    machine: "wsl",
    branch: "main",
    active: true,
    tabs: [
      { id: "wsl/tb7228dfd6c888c505258786d3b83e2a38", name: "Captain quarters", active: true },
      { id: "wsl/tbf1b4aae07e88065ca7218978e46b27d9", name: "Deck", active: false },
    ],
  };
  const primaryPane = {
    pane: "wsl/p7bcf688c2c8c34cce9fd94a27d150035",
    terminal: "wsl/t4",
    tab: "wsl/tb7228dfd6c888c505258786d3b83e2a38",
    title: "Antigravity",
    name: null,
    cwd: "/home/dev/src/firstmate",
    branch: "main",
    status: "working",
    app: "antigravity",
    focused: true,
  };
  const primaryAgent = {
    address: "wsl/t4",
    pane: primaryPane.pane,
    space: primarySpace.id,
    space_name: "Firstmate",
    tab: primaryPane.tab,
    tab_name: "Captain quarters",
    status: "working",
    app: "antigravity",
    title: "Antigravity",
    pane_name: null,
    focused: true,
  };
  const primaryRes = worker.detectWorkerContext({
    space: primarySpace,
    tab: primarySpace.tabs[0],
    pane: primaryPane,
    agent: primaryAgent,
    terminal: { address: "wsl/t4", labels: { "herdr.space": "sp657084453db4e9666f5138f3bb1317d2", "herdr.tab": "tb7228dfd6c888c505258786d3b83e2a38" }, cwd: "/home/dev/src/firstmate" },
    focused: { space: primarySpace.id, tab: primaryPane.tab, pane: primaryPane.pane, terminal: "wsl/t4", cwd: "/home/dev/src/firstmate" },
  });
  assert.equal(primaryRes.isWorker, false);
  assert.deepEqual(primaryRes.reasons, []);

  // 2. Ordinary terminal in a normal repo must NOT be flagged as a worker,
  //    including when space.branch is fm/* (Tab 1) while Tab 2 is on main,
  //    or when unrelated labels / Windows paths / bracketed titles are present.
  const ordinaryRes = worker.detectWorkerContext({
    space: { id: "spb39fa5e5a359c4149ca730b5a27d8acb", name: "herdr-app", folder: "C:\\Users\\dev\\.config\\herdr-app", branch: "fm/herdr-worker-badge-and-docs", active: true },
    tab: { id: "tb0cf18c29a0932be398411778be6dc75d", name: "1", active: true },
    pane: { pane: "p1", terminal: "t7", tab: "tb0cf18c29a0932be398411778be6dc75d", title: "pwsh", name: null, cwd: "C:\\Users\\dev\\.config\\herdr-app", branch: "main", app: null, focused: true },
    terminal: { address: "t7", labels: { repo: "acme/fm-radio", project: "last-fm-api" } },
    focused: { space: "spb39fa5e5a359c4149ca730b5a27d8acb", tab: "tb0cf18c29a0932be398411778be6dc75d", pane: "p1", terminal: "t7", cwd: "C:\\Users\\dev\\.config\\herdr-app" },
  });
  assert.equal(ordinaryRes.isWorker, false);

  for (const nonWorkerTitle of [
    ".\\fm-project",
    "..\\fm-project",
    "\\fm-project",
    "/fm-project",
    "[fm-config]",
    "(fm/docs)",
    "\"fm-config\"",
    "'fm/docs'",
    "✦ \"fm-config\"",
    "✦ 'fm/docs'",
    "`fm-config`",
    "~fm-user",
    "✦ ❤️ fm-deploy",
    "❤️ fm-deploy",
    "✦ #\uFE0F\u20E3 fm-notes",
    "✦ #\u20E3 fm-notes",
    "✦ *\uFE0F\u20E3 fm-notes",
    "✋fm-no-space",
  ]) {
    assert.equal(worker.isWorkerTitleOrName(nonWorkerTitle), false, `Expected ${nonWorkerTitle} not to match worker title`);
  }
  for (const workerTitle of [
    "fm-task",
    "fm/docs",
    "✦ fm-fix-tests",
    "[ ! ] fm-fix-tests",
    "[ . ] fm/docs",
    "✋ fm-fix-tests",
    "✋\uFE0F fm-fix-tests",
    "⏳ fm-fix-tests",
    "⠋ - fm-fix-tests",
  ]) {
    assert.equal(worker.isWorkerTitleOrName(workerTitle), true, `Expected ${workerTitle} to match worker title`);
  }
  assert.equal(worker.isWorkerBranch("fm-radio"), false);
  assert.equal(worker.isWorkerApp("firstmate_custom"), false);

  // 3. Firstmate worker via space/tab fm-* IDs, fm/* branch, and .treehouse/ path.
  const workerSpace = {
    id: "wsl/fm-firstmate-b123951d",
    name: "herdr-config",
    folder: "/home/dev/src/firstmate/projects/herdr-config",
    machine: "wsl",
    branch: "fm/herdr-worker-badge-and-docs",
    active: false,
    tabs: [
      { id: "wsl/firstmate-b123951d-fm-herdr-worker-badge-and-docs", name: "1", active: true },
      { id: "wsl/firstmate-b123951d-fm-wow-agents-and-skills", name: "2", active: false },
    ],
  };
  const workerCwd = "/home/dev/.treehouse/herdr-config-4b83f9/1/herdr-config";
  const workerPane = {
    pane: "wsl/p540ecc0c4357e2e63f8b356e7fca7952",
    terminal: "wsl/t4g",
    tab: "wsl/firstmate-b123951d-fm-herdr-worker-badge-and-docs",
    title: "✦ Working",
    name: null,
    cwd: workerCwd,
    branch: "fm/herdr-worker-badge-and-docs",
    status: "working",
    app: "firstmate-agy",
    focused: true,
  };
  const workerRes = worker.detectWorkerContext({
    space: workerSpace,
    tab: workerSpace.tabs[0],
    pane: workerPane,
    terminal: { address: "wsl/t4g", labels: { "herdr.space": "fm-firstmate-b123951d", "herdr.tab": "firstmate-b123951d-fm-herdr-worker-badge-and-docs" } },
  });
  assert.equal(workerRes.isWorker, true);
  assert.equal(workerRes.taskName, "herdr-worker-badge-and-docs");
  assert.ok(workerRes.reasons.includes("pane.cwd"));
  assert.ok(workerRes.reasons.includes("pane.branch"));
  assert.ok(workerRes.reasons.includes("tab.id"));
  assert.ok(workerRes.reasons.includes("space.id"));
  assert.ok(workerRes.reasons.includes("terminal.labels"));

  // 4. Detection via .treehouse/ path alone (even Windows UNC backslash path & unnamed tab).
  const treehouseOnly = worker.detectWorkerContext({
    space: { id: "sp123", name: "work", folder: "C:\\src" },
    tab: { id: "tb123", name: "1" },
    pane: { pane: "p9", terminal: "t9", tab: "tb123", cwd: "\\\\wsl.localhost\\Ubuntu\\home\\dev\\.treehouse\\repo-1\\1\\repo", title: "bash", branch: "main" },
  });
  assert.equal(treehouseOnly.isWorker, true);
  assert.deepEqual(treehouseOnly.reasons, ["pane.cwd"]);

  // 5. Detection via fm-* title/name with status glyph prefix or herdr.tab label,
  //    and non-shadowing taskName extraction when earlier candidates are generic/bare.
  const titleWorker = worker.detectWorkerContext({
    pane: { pane: "p10", terminal: "t10", title: "✦ Working", cwd: "/tmp" },
    terminal: { address: "t10", name: "t10", title: "✦ fm-fix-tests" },
    tab: { id: "tb10", name: "fm-tab-task" },
  });
  assert.equal(titleWorker.isWorker, true);
  assert.equal(titleWorker.taskName, "tab-task");

  const barePrefixFallback = worker.detectWorkerContext({
    pane: { pane: "p10b", branch: "fm/", title: "fm-" },
    tab: { id: "tb10b", name: "fm-real-task" },
  });
  assert.equal(barePrefixFallback.taskName, "real-task");

  const labelWorker = worker.detectWorkerContext({
    terminal: { address: "t11", labels: { "herdr.tab": "fm-audit-logs" } },
  });
  assert.equal(labelWorker.isWorker, true);
  assert.equal(labelWorker.taskName, "audit-logs");

  // 6. Focus resolution: standalone peek / shown replacement / non-agent pane must not cross-contaminate.
  const peekNonWorker = worker.resolveActiveContext({
    spaces: [workerSpace],
    panes: [workerPane],
    agents: [{ address: "wsl/t4g", pane: workerPane.pane, space: workerSpace.id, tab: workerPane.tab, app: "firstmate-agy", focused: true }],
    terminals: [{ address: "wsl/t-plain", cwd: "/tmp", labels: {} }],
    focused: { space: workerSpace.id, tab: workerPane.tab, pane: null, terminal: "wsl/t-plain", shown: null, agent: null, cwd: "/tmp" },
  });
  assert.equal(worker.detectWorkerContext(peekNonWorker).isWorker, false);

  const peekWorker = worker.resolveActiveContext({
    spaces: [primarySpace],
    panes: [primaryPane],
    agents: [primaryAgent, { address: "wsl/t4g", pane: workerPane.pane, space: workerSpace.id, tab: workerPane.tab, app: "firstmate-agy", focused: false }],
    terminals: [{ address: "wsl/t4g", cwd: workerCwd, labels: { "herdr.tab": "firstmate-b123951d-fm-peeked" } }],
    focused: { space: primarySpace.id, tab: primaryPane.tab, pane: null, terminal: "wsl/t4g", shown: null, agent: "wsl/t4g", cwd: workerCwd },
  });
  assert.equal(worker.detectWorkerContext(peekWorker).isWorker, true);
  assert.equal(worker.detectWorkerContext(peekWorker).taskName, "peeked");

  const shownPlainOnWorkerPane = worker.resolveActiveContext({
    spaces: [workerSpace],
    panes: [workerPane],
    agents: [{ address: "wsl/t4g", pane: workerPane.pane, space: workerSpace.id, tab: workerPane.tab, app: "firstmate-agy", focused: true }],
    terminals: [{ address: "wsl/t-shown", cwd: "/tmp", labels: {} }],
    focused: { space: workerSpace.id, tab: workerPane.tab, pane: workerPane.pane, terminal: "wsl/t4g", shown: "wsl/t-shown", agent: null, cwd: workerCwd },
  });
  assert.equal(shownPlainOnWorkerPane.focused, null);
  assert.equal(worker.detectWorkerContext(shownPlainOnWorkerPane).isWorker, false);

  const shownWorkerOnPlainPane = worker.resolveActiveContext({
    spaces: [primarySpace],
    panes: [primaryPane],
    agents: [primaryAgent, { address: "wsl/t4g", pane: workerPane.pane, space: workerSpace.id, tab: workerPane.tab, app: "firstmate-agy", focused: false }],
    terminals: [{ address: "wsl/t4g", cwd: workerCwd, labels: { "herdr.tab": "firstmate-b123951d-fm-shown" } }],
    focused: { space: primarySpace.id, tab: primaryPane.tab, pane: primaryPane.pane, terminal: "wsl/t4", shown: "wsl/t4g", agent: null, cwd: primaryPane.cwd },
  });
  assert.equal(worker.detectWorkerContext(shownWorkerOnPlainPane).isWorker, true);
  assert.equal(worker.detectWorkerContext(shownWorkerOnPlainPane).taskName, "shown");

  const modPaneWithFocusedAgentElsewhere = worker.resolveActiveContext({
    spaces: [primarySpace],
    panes: [{ pane: "p-mod", terminal: null, mod: "files", tab: primaryPane.tab, title: "Files", focused: true }],
    agents: [{ address: "wsl/t4g", pane: workerPane.pane, space: workerSpace.id, tab: workerPane.tab, app: "firstmate-agy", focused: true }],
    terminals: [{ address: "wsl/t4g", cwd: workerCwd, labels: { "herdr.tab": "firstmate-b123951d-fm-other" } }],
    focused: { space: primarySpace.id, tab: primaryPane.tab, pane: "p-mod", terminal: null, shown: null, agent: "wsl/t4g", cwd: null },
  });
  assert.equal(modPaneWithFocusedAgentElsewhere.agent, null);
  assert.equal(modPaneWithFocusedAgentElsewhere.terminal, null);
  assert.equal(worker.detectWorkerContext(modPaneWithFocusedAgentElsewhere).isWorker, false);

  const missingFocusedPane = worker.resolveActiveContext({
    spaces: [primarySpace],
    panes: [],
    agents: [{ address: "wsl/t4g", pane: workerPane.pane, space: workerSpace.id, tab: workerPane.tab, app: "firstmate-agy", focused: true }],
    terminals: [],
    focused: { space: primarySpace.id, tab: primaryPane.tab, pane: "p-missing", terminal: null, shown: null, agent: null, cwd: null },
  });
  assert.equal(missingFocusedPane.agent, null);
  assert.equal(worker.detectWorkerContext(missingFocusedPane).isWorker, false);

  const emptyTabWithFocusedAgentElsewhere = worker.resolveActiveContext({
    spaces: [primarySpace],
    panes: [],
    agents: [{ address: "wsl/t4g", pane: workerPane.pane, space: workerSpace.id, tab: workerPane.tab, app: "firstmate-agy", focused: true }],
    terminals: [],
    focused: { space: primarySpace.id, tab: primaryPane.tab, pane: null, terminal: null, shown: null, agent: null, cwd: null },
  });
  assert.equal(emptyTabWithFocusedAgentElsewhere.agent, null);
  assert.equal(worker.detectWorkerContext(emptyTabWithFocusedAgentElsewhere).isWorker, false);

  const unfocusedTabWithWorkerPane = worker.resolveActiveContext({
    spaces: [primarySpace],
    panes: [{ ...workerPane, tab: primaryPane.tab, focused: false }],
    agents: [{ address: "wsl/t4g", pane: workerPane.pane, space: primarySpace.id, tab: primaryPane.tab, app: "firstmate-agy", focused: false }],
    terminals: [],
    focused: { space: primarySpace.id, tab: primaryPane.tab, pane: null, terminal: null, shown: null, agent: null, cwd: null },
  });
  assert.equal(unfocusedTabWithWorkerPane.pane, null);
  assert.equal(worker.detectWorkerContext(unfocusedTabWithWorkerPane).isWorker, false);

  const nullFocusedScopedToActiveTab = worker.resolveActiveContext({
    spaces: [primarySpace],
    panes: [],
    agents: [{ address: "wsl/t4g", pane: workerPane.pane, space: workerSpace.id, tab: workerPane.tab, app: "firstmate-agy", focused: true }],
    terminals: [],
    focused: null,
  });
  assert.equal(nullFocusedScopedToActiveTab.agent, null);
  assert.equal(worker.detectWorkerContext(nullFocusedScopedToActiveTab).isWorker, false);

  const nullFocusedMatchesSameTabAgent = worker.resolveActiveContext({
    spaces: [primarySpace],
    panes: [],
    agents: [primaryAgent],
    terminals: [],
    focused: null,
  });
  assert.equal(nullFocusedMatchesSameTabAgent.agent, primaryAgent);

  // 7. Pure roster helpers: task labels, ages, grouping, summary, badge text, bar layout.
  const now = Date.UTC(2026, 0, 1, 12);
  const terminalsFor = [
    { address: "wsl/t-blocked", labels: { "firstmate.task": " fix-tests " } },
    { address: "wsl/t-pane", labels: {} },
    { address: "wsl/t-blank", labels: { "firstmate.task": "   " } },
  ];
  assert.equal(worker.taskLabelFor({ address: "wsl/t-blocked" }, terminalsFor), "fix-tests");
  assert.equal(worker.taskLabelFor({ address: "wsl/t-pane", pane_name: "Pane", tab_name: "3" }, terminalsFor), "Pane");
  assert.equal(worker.taskLabelFor({ address: "wsl/t-pane", pane_name: null, tab_name: "3" }, terminalsFor), "3");
  assert.equal(worker.taskLabelFor({ address: "wsl/t-blank", pane_name: null }, terminalsFor), "");
  assert.equal(worker.taskLabelFor({ address: "wsl/t-unknown", pane_name: null }, terminalsFor), "");
  assert.equal(worker.taskLabelFor(undefined, terminalsFor), "");

  for (const [since, expected] of [
    [undefined, ""],
    [null, ""],
    ["1767264000000", ""],
    [now - 30_000, "<1m"],
    [now + 30_000, "<1m"],
    [now - 5 * 60_000, "5m"],
    [now - 59 * 60_000, "59m"],
    [now - 60 * 60_000, "1h"],
    [now - 23 * 3_600_000, "23h"],
    [now - 24 * 3_600_000, "1d"],
    [now - 50 * 3_600_000, "2d"],
  ]) {
    assert.equal(worker.fmtAge(since, now), expected, `fmtAge(${since})`);
  }

  const rosterAgents = [
    { address: "wsl/t-idle", pane_name: "Logs", tab_name: "1", status: "idle", since: now - 2 * 3_600_000 },
    { address: "wsl/t-blocked", pane_name: null, tab_name: "2", status: "blocked", since: now - 5 * 60_000 },
    { address: "wsl/t-done", pane_name: null, tab_name: "4", status: "done" },
    { address: "wsl/t-working", pane_name: null, tab_name: "5", status: "working", since: now - 3 * 3_600_000 },
    { address: "wsl/t-working-old", pane_name: "Builder", tab_name: "6", status: "working", since: now - 26 * 3_600_000 },
  ];
  const groups = worker.groupAgents(rosterAgents, terminalsFor, now);
  assert.deepEqual(
    groups.map((g) => [g.status, g.label, g.rows.length]),
    [
      ["blocked", "needs you", 1],
      ["working", "working", 2],
      ["done", "done", 1],
      ["idle", "idle", 1],
    ],
  );
  assert.equal(groups[0].rows[0].task, "fix-tests");
  assert.equal(groups[0].rows[0].age, "5m");
  assert.deepEqual(
    groups[1].rows.map((r) => [r.task, r.age]),
    [
      ["5", "3h"],
      ["Builder", "1d"],
    ],
  );
  assert.equal(groups[2].rows[0].age, "");
  assert.deepEqual(worker.groupAgents([], [], now), []);
  assert.deepEqual(worker.groupAgents(rosterAgents.slice(3), [], now).map((g) => g.status), ["working"]);

  assert.equal(
    worker.rosterText(groups),
    ["blocked  fix-tests  5m", "working  5  3h", "working  Builder  1d", "done  4", "idle  Logs  2h"].join("\n"),
  );
  assert.equal(worker.rosterText(worker.groupAgents([{ address: "a", status: "idle" }], [], now)), "idle  (unnamed)");
  assert.equal(worker.rosterText([]), "");

  const summary = worker.summarizeAgents(rosterAgents, terminalsFor, now);
  assert.deepEqual(summary, {
    total: 5,
    needs: 1,
    firstBlocked: "wsl/t-blocked",
    firstBlockedTask: "fix-tests",
    working: 2,
    oldestWorkingAge: "1d",
  });
  assert.deepEqual(worker.summarizeAgents([], [], now), {
    total: 0,
    needs: 0,
    firstBlocked: null,
    firstBlockedTask: null,
    working: 0,
    oldestWorkingAge: "",
  });
  // Working agents without `since` or with non-finite `since` do not poison the oldest working age.
  assert.equal(worker.summarizeAgents([{ status: "working" }, { status: "working", since: Number.NaN }, { status: "working", since: now - 60_000 }], [], now).oldestWorkingAge, "1m");

  assert.equal(worker.workerBadgeLabel("fix-tests"), "WORKER · fix-tests");
  assert.equal(worker.workerBadgeLabel("  fix-tests  "), "WORKER · fix-tests");
  assert.equal(worker.workerBadgeLabel("a".repeat(worker.WORKER_BADGE_TASK_MAX)), `WORKER · ${"a".repeat(worker.WORKER_BADGE_TASK_MAX)}`);
  assert.equal(worker.workerBadgeLabel("a".repeat(worker.WORKER_BADGE_TASK_MAX + 1)), worker.WORKER_BADGE_FALLBACK);
  assert.equal(worker.workerBadgeLabel("herdr-worker-badge-and-docs"), "WORKER · reply in Firstmate");
  for (const missing of [null, undefined, "", "   "]) assert.equal(worker.workerBadgeLabel(missing), "WORKER · reply in Firstmate");

  // Zoom-aware narrow-bar predicate: divides window px by zoom before comparing to NARROW_BAR.
  assert.equal(worker.isNarrowBar(null, 1), false);
  assert.equal(worker.isNarrowBar(undefined, 1.5), false);
  assert.equal(worker.isNarrowBar(1400, 1), false);
  assert.equal(worker.isNarrowBar(1400, 1.5), true);
  assert.equal(worker.isNarrowBar(1280, 1), false);
  assert.equal(worker.isNarrowBar(1279, 1), true);
  assert.equal(worker.isNarrowBar(1400, 0), false);
  assert.equal(worker.isNarrowBar(1200, null), true);

  // The quota reset countdown always shows (wide, narrow, worker); only a narrow bar drops the
  // working ages and the palette hint, and only a task-named WORKER pill hides the branch.
  for (const [input, expected] of [
    [{}, { narrow: false, showBranch: false, showCountdown: true, showWorkingAge: true, showPaletteHint: true }],
    [{ branch: "main" }, { narrow: false, showBranch: true, showCountdown: true, showWorkingAge: true, showPaletteHint: true }],
    [{ isWorker: true }, { narrow: false, showBranch: false, showCountdown: true, showWorkingAge: true, showPaletteHint: true }],
    [{ branch: "fm/fix-tests", isWorker: true, taskName: "fix-tests" }, { narrow: false, showBranch: false, showCountdown: true, showWorkingAge: true, showPaletteHint: true }],
    [{ branch: "fm/herdr-worker-badge-and-docs", isWorker: true, taskName: "herdr-worker-badge-and-docs" }, { narrow: false, showBranch: true, showCountdown: true, showWorkingAge: true, showPaletteHint: true }],
    [{ branch: "fm/unnamed", isWorker: true, taskName: null }, { narrow: false, showBranch: true, showCountdown: true, showWorkingAge: true, showPaletteHint: true }],
    [{ narrow: true }, { narrow: true, showBranch: false, showCountdown: true, showWorkingAge: false, showPaletteHint: false }],
    [{ narrow: true, branch: "main" }, { narrow: true, showBranch: true, showCountdown: true, showWorkingAge: false, showPaletteHint: false }],
    [{ narrow: true, branch: "fm/fix-tests", isWorker: true, taskName: "fix-tests" }, { narrow: true, showBranch: false, showCountdown: true, showWorkingAge: false, showPaletteHint: false }],
  ]) {
    assert.deepEqual(worker.barLayout(input), expected, `barLayout(${JSON.stringify(input)})`);
  }

  // 8. Integration tests of AgyStatus via vm (matching sound-library/test.cjs style).
  const shortWorkerSpace = {
    id: "wsl/fm-firstmate-b123951d",
    name: "herdr-config",
    folder: "/home/dev/src/firstmate/projects/herdr-config",
    machine: "wsl",
    branch: "fm/fix-tests",
    active: false,
    tabs: [{ id: "wsl/firstmate-b123951d-fm-fix-tests", name: "1", active: true }],
  };
  const shortWorkerPane = {
    pane: "wsl/p-short",
    terminal: "wsl/t4s",
    tab: "wsl/firstmate-b123951d-fm-fix-tests",
    title: "✦ Working",
    name: null,
    cwd: "/home/dev/.treehouse/herdr-config-4b83f9/1/fix-tests",
    branch: "fm/fix-tests",
    status: "working",
    app: "firstmate-agy",
    focused: true,
  };

  let mockSpaces = [primarySpace, workerSpace];
  let mockAgents = [
    primaryAgent,
    { address: "wsl/t4g", pane: workerPane.pane, space: workerSpace.id, tab: workerPane.tab, status: "working", app: "firstmate-agy", since: Date.now() - 2 * 3_600_000 },
  ];
  let mockPanes = [primaryPane, workerPane];
  let mockTerminals = [];
  let mockFocused = { space: primarySpace.id, tab: primaryPane.tab, pane: primaryPane.pane, terminal: "wsl/t4", cwd: "/home/dev/src/firstmate" };
  let mockProps = {};
  let mockSettings = { zoom: 1 };
  let mockExec = async () => ({ code: 1, stdout: "" });
  let execCalls = 0;
  const runs = [];
  const overlays = [];
  const closed = [];
  const quotaFixture = {
    updated_at: Date.now(),
    groups: [{ name: "Gemini", buckets: [{ id: "gemini-5h", name: "5h Remaining", remaining_fraction: 0.85, reset_time: new Date(Date.now() + 3 * 3_600_000).toISOString() }] }],
  };

  const sharedStore = {
    "agy.usage": quotaFixture,
  };
  const context = {
    View: class {},
    div: () => createElementStub("div"),
    svg: () => createElementStub("svg"),
    image: () => createElementStub("image"),
    h_flex: () => createElementStub("h_flex"),
    v_flex: () => createElementStub("v_flex"),
    spaces: () => mockSpaces,
    agents: () => mockAgents,
    panes: () => mockPanes,
    terminals: () => mockTerminals,
    focused: () => mockFocused,
    theme: () => ({
      chrome: "#18181b",
      border: "#27272a",
      foreground: "#fafafa",
      muted: "#a1a1aa",
      dim: "#71717a",
      hover: "#27272a",
      working: "#e5c07b",
      blocked: "#e06c75",
      done: "#98c379",
      idle: "#71717a",
      accent: "#61afef",
      popover: "#18181b",
      surface: "#27272a",
    }),
    run: (name, args) => runs.push([name, args]),
    window: () => ({ platform: "windows" }),
    keys: () => [{ section: "global", action: "app.palette", keys: "ctrl-shift-p" }],
    exec: (...args) => {
      execCalls++;
      return mockExec(...args);
    },
    shared: (k) => sharedStore[k],
    setShared: (k, v) => { sharedStore[k] = v; },
    openOverlay: (spec) => { overlays.push(spec); return `ov${overlays.length}`; },
    closeOverlay: (id) => closed.push(id),
    props: () => mockProps,
    appHome: () => __dirname,
    checking: () => false,
    settings: () => mockSettings,
    fs: { mkdir: async () => {}, writeFile: async () => {} },
    ...worker,
  };
  vm.createContext(context);
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, "main.js"), "utf8")
      .replace(/^import .*;\r?$/gm, "")
      .replace("export default class AgyStatus", "globalThis.AgyStatus = class AgyStatus"),
    context
  );

  const statusBar = new context.AgyStatus();
  statusBar.loading = false;

  // 9. `herdr-app check` runs init() for real: with checking() true nothing may run.
  context.checking = () => true;
  {
    const cx = makeCx();
    const before = execCalls;
    statusBar.init({}, cx);
    assert.equal(execCalls, before, "checking() must not exec agy");
    assert.equal(cx.timers.length, 0, "checking() must not register timers");
    assert.equal(cx.spawns.length, 0, "checking() must not spawn");
    assert.equal(cx.notifies, 0, "checking() must not notify");
  }
  // A popup copy (quota or roster) never refreshes or ticks either: the bar's copy does.
  context.checking = () => false;
  for (const popup of [true, "roster"]) {
    mockProps = { popup };
    const cx = makeCx();
    const before = execCalls;
    statusBar.init({}, cx);
    assert.equal(execCalls, before, `popup ${popup} must not exec agy`);
    assert.equal(cx.timers.length, 0, `popup ${popup} must not register timers`);
    assert.equal(cx.spawns.length, 0, `popup ${popup} must not spawn`);
  }
  mockProps = {};

  // 10. The 30 s re-render ticks for visible quota data or working agents with finite since; the 2 min timer refreshes.
  {
    const cx = makeCx();
    statusBar.init({}, cx);
    assert.deepEqual(cx.timers.map((t) => t.ms), [120000, 30000]);
    assert.equal(cx.spawns.length, 1, "init starts one refresh");
    await Promise.all(cx.spawns);
    assert.equal(statusBar.loading, false);

    const tick30 = cx.timers.find((t) => t.ms === 30000).fn;
    const savedAgents = mockAgents;

    // No quota data and no working agent with finite since: silent.
    delete sharedStore["agy.usage"];
    mockAgents = [{ address: "wsl/t-idle", status: "idle", since: Date.now() - 60_000 }, { address: "wsl/t-nosince", status: "working", since: null }, { address: "wsl/t-nan", status: "working", since: Number.NaN }];
    let before = cx.notifies;
    tick30(cx);
    assert.equal(cx.notifies, before, "no quota data and no working age: 30 s timer must not re-render");

    // No quota data (and agy missing), with a working agent with finite since: ticks so working age advances.
    sharedStore["agy.missing"] = true;
    mockAgents = savedAgents;
    tick30(cx);
    assert.equal(cx.notifies, before + 1, "working agent with finite since ticks even when agy is missing");

    // Stale agy.usage while agy.missing is true and no agent has working age: silent.
    sharedStore["agy.usage"] = { updated_at: Date.now(), groups: [] };
    mockAgents = [];
    before = cx.notifies;
    tick30(cx);
    assert.equal(cx.notifies, before, "stale quota while agy is missing and no working agent must not tick");

    // Visible quota data with !agy.missing and no working agents: ticks for countdowns.
    delete sharedStore["agy.missing"];
    tick30(cx);
    assert.equal(cx.notifies, before + 1, "visible quota data ticks");
    mockAgents = savedAgents;

    const execBefore = execCalls;
    statusBar.refresh(cx); // loading in flight: a second refresh is refused
    assert.equal(cx.spawns.length, 2);
    cx.timers.find((t) => t.ms === 120000).fn(cx);
    assert.equal(cx.spawns.length, 2, "refresh while loading is a no-op");
    await Promise.all(cx.spawns);
    cx.timers.find((t) => t.ms === 120000).fn(cx);
    assert.equal(execCalls, execBefore + 2, "the 2 min timer refreshes once idle");
    await Promise.all(cx.spawns);
    assert.equal(sharedStore["agy.missing"], undefined, "a resolved exec (even a failing one) is not a missing agy");
  }

  // 11. Timeout rejections preserve agy.missing and cached quota; non-timeout rejections hide the pill until recovery.
  {
    const cx = makeCx();
    sharedStore["agy.usage"] = quotaFixture;
    delete sharedStore["agy.missing"];

    mockExec = async () => { throw new Error("command timed out after 25000ms"); };
    statusBar.refresh(cx);
    await Promise.all(cx.spawns);
    assert.equal(sharedStore["agy.missing"], undefined, "timeout must not mark agy as missing");
    assert.equal(statusBar.loading, false);
    let tree = collectNodes(statusBar.render(cx));
    assert.ok(tree.some((n) => n.elementId === "agy-limits"), "timeout keeps cached quota pill visible");

    mockExec = async () => { throw { code: "ETIMEDOUT", message: "request failed" }; };
    statusBar.refresh(cx);
    await Promise.all(cx.spawns);
    assert.equal(sharedStore["agy.missing"], undefined, "ETIMEDOUT code must not mark agy as missing");

    mockExec = async () => { throw new Error("not installed"); };
    statusBar.refresh(cx);
    await Promise.all(cx.spawns);
    assert.equal(sharedStore["agy.missing"], true);
    tree = collectNodes(statusBar.render(cx));
    assert.equal(tree.some((n) => n.elementId === "agy-limits"), false, "no agy: the quota pill is hidden");
    assert.ok(tree.some((n) => n.elementId === "palette"), "no agy: the rest of the bar stays");

    // A timeout while already marked missing keeps agy.missing true.
    mockExec = async () => { throw new Error("Timed out"); };
    statusBar.refresh(cx);
    await Promise.all(cx.spawns);
    assert.equal(sharedStore["agy.missing"], true);

    // A repeated non-timeout failure does not re-set the shared flag (that would re-render every mod).
    mockExec = async () => { throw new Error("not installed"); };
    const sets = [];
    const originalSet = context.setShared;
    context.setShared = (k, v) => { sets.push(k); originalSet(k, v); };
    statusBar.refresh(cx);
    await Promise.all(cx.spawns);
    context.setShared = originalSet;
    assert.deepEqual(sets, [], "agy.missing only changes when its value changes");

    mockExec = async () => ({
      code: 0,
      stdout: `Antigravity v1\n${JSON.stringify({ command: { data: { groups: [{ name: "Gemini", buckets: [{ id: "gemini-5h", remaining_fraction: 0.4 }] }] } } })}`,
    });
    statusBar.refresh(cx);
    await Promise.all(cx.spawns);
    assert.equal(sharedStore["agy.missing"], false, "a later success clears agy.missing");
    tree = collectNodes(statusBar.render(cx));
    assert.ok(tree.some((n) => n.elementId === "agy-limits"), "agy is back: the quota pill returns");
    assert.ok(texts(tree.find((n) => n.elementId === "agy-limits")).includes("40%"));
    assert.equal(statusBar.loading, false);

    // Bad JSON after a successful exec is swallowed, and is not a missing agy either.
    mockExec = async () => ({ code: 0, stdout: "{not json" });
    statusBar.refresh(cx);
    await Promise.all(cx.spawns);
    assert.equal(sharedStore["agy.missing"], false);
    assert.equal(statusBar.loading, false);
    mockExec = async () => ({ code: 1, stdout: "" });
  }

  // 12. Primary Firstmate focused on a wide bar: no worker badge; branch, quota countdown, and shrinkable segments show.
  mockProps = {};
  mockSettings = { zoom: 1 };
  sharedStore["agy.usage"] = quotaFixture;
  {
    const cx = makeCx();
    const tree = collectNodes(statusBar.render(cx));
    assert.equal(tree.some((n) => n.elementId === "fm-worker-badge"), false);
    const machineEl = tree[0]._children[0];
    assert.equal(machineEl.props.min_w, 0, "the machine label may shrink");
    assert.equal("flex_none" in machineEl.props, false, "the machine label is not flex_none");

    const branchEl = tree.find((n) => n.elementId === "status-branch");
    assert.ok(branchEl, "a branch shows when no worker badge does");
    assert.equal(branchEl.props.tooltip, primarySpace.branch);
    assert.equal(branchEl.props.max_w, 180, "the branch is bounded");
    assert.equal(branchEl.props.min_w, 0, "the branch container may shrink");
    assert.equal("flex_none" in branchEl.props, false, "the branch container is not flex_none");
    assert.equal(branchEl._children[1].props.min_w, 0, "the branch text may shrink");
    assert.ok("truncate" in branchEl._children[1].props, "the branch text truncates");

    const limitsEl = tree.find((n) => n.elementId === "agy-limits");
    assert.ok(limitsEl, "AGY quota renders");
    assert.ok("flex_none" in limitsEl.props, "the quota pill keeps its full width");
    assert.equal("max_w" in limitsEl.props, false, "no width cap: three buckets never clip");
    assert.equal("min_w" in limitsEl.props, false, "the quota pill never shrinks");
    assert.equal("overflow_hidden" in limitsEl.props, false, "the quota pill does not clip its buckets");
    assert.ok("flex_none" in limitsEl._children[0].props, "the quota icon stays fixed size");
    assert.ok(texts(limitsEl).includes("85%"));
    assert.ok(texts(limitsEl).some((s) => /^\(\d+h \d+m\)$/.test(s)), "a wide bar keeps the countdown even when a git branch is shown");
    assert.ok("on_click" in limitsEl.props);

    const segment = tree.find((n) => n.elementId === "agents");
    assert.ok(segment, "the agents segment renders");
    assert.equal(segment.props.max_w, 260, "the segment is bounded");
    assert.equal(segment.props.min_w, 0, "the segment may shrink instead of clipping");
    assert.ok("on_click" in segment.props, "clicking the segment opens the roster");
    const segmentTexts = texts(segment);
    assert.ok(segmentTexts.includes("2 agents"));
    assert.ok(segmentTexts.includes("· 2 working (2h)"), "working count with the oldest working age");
    assert.equal(tree.some((n) => n.elementId === "needs-jump"), false, "no blocked agents: no needs-you jump");
  }

  // 12b. 5h + Wk + Argon: every bucket renders its reset countdown beside its percentage, and nothing under the pill truncates.
  {
    sharedStore["agy.usage"] = {
      updated_at: Date.now(),
      groups: [
        {
          name: "Gemini",
          buckets: [
            { id: "gemini-5h", name: "5h Remaining", remaining_fraction: 1, reset_time: new Date(Date.now() + 5 * 3_600_000).toISOString() },
            { id: "gemini-weekly", name: "Weekly Remaining", remaining_fraction: 0.75, reset_time: new Date(Date.now() + (2 * 24 + 3) * 3_600_000).toISOString() },
          ],
        },
        { name: "Argon", buckets: [{ id: "argon-credit", name: "Argon Remaining", remaining_fraction: 0.9, reset_time: new Date(Date.now() + 42 * 60_000).toISOString() }] },
      ],
    };
    const tree = collectNodes(statusBar.render(makeCx()));
    const limitsEl = tree.find((n) => n.elementId === "agy-limits");
    const shape = texts(limitsEl).map((s) => (/^\(\d+h \d+m\)$/.test(s) ? "(h m)" : /^\(\d+d \d+h\)$/.test(s) ? "(d h)" : /^\(\d+m\)$/.test(s) ? "(m)" : s));
    assert.deepEqual(shape, ["5h:", "100%", "(h m)", "·", "Wk:", "75%", "(d h)", "·", "Argon:", "90%", "(m)"], "each bucket: label, percentage, then its reset countdown");
    const rows = limitsEl._children.slice(1);
    assert.equal(rows.length, 3, "one row per bucket");
    for (const row of rows) {
      assert.ok("flex_none" in row.props && !("min_w" in row.props), "a bucket row keeps its full width");
      const countdown = row._children[row._children.length - 1];
      assert.ok("flex_none" in countdown.props, "the countdown keeps its full width");
      assert.equal("truncate" in countdown.props, false, "the countdown never truncates");
    }
    assert.equal(collectNodes(limitsEl).some((n) => "truncate" in n.props), false, "nothing under the quota pill truncates");

    // No quota yet: the placeholder keeps the same non-clipping shape.
    sharedStore["agy.usage"] = { updated_at: Date.now(), groups: [] };
    const emptyEl = collectNodes(statusBar.render(makeCx())).find((n) => n.elementId === "agy-limits");
    assert.ok(texts(emptyEl).some((s) => /^AGY/.test(s)), "the placeholder renders");
    assert.equal(collectNodes(emptyEl).some((n) => "truncate" in n.props), false, "the placeholder does not truncate either");
    sharedStore["agy.usage"] = quotaFixture;
  }

  // 13. No branch: the quota countdown stays; blocked agents add a jump-to-first button.
  mockSpaces = [{ ...primarySpace, branch: null }];
  mockAgents = [
    primaryAgent,
    { address: "wsl/t4g", pane: workerPane.pane, space: workerSpace.id, tab: workerPane.tab, status: "working", app: "firstmate-agy", since: Date.now() - 2 * 3_600_000 },
    { address: "wsl/t-blk", pane: "wsl/p-blk", space: primarySpace.id, tab: primaryPane.tab, status: "blocked", app: "pi", since: Date.now() - 10 * 60_000 },
    { address: "wsl/t-done", pane: "wsl/p-done", space: primarySpace.id, tab: primaryPane.tab, status: "done", app: "pi" },
  ];
  mockTerminals = [{ address: "wsl/t-blk", labels: { "firstmate.task": "fix-tests" } }];
  {
    const cx = makeCx();
    const tree = collectNodes(statusBar.render(cx));
    assert.equal(tree.some((n) => n.elementId === "status-branch"), false, "no branch, no branch label");
    assert.ok(texts(tree.find((n) => n.elementId === "agy-limits")).some((s) => /^\(\d+h \d+m\)$/.test(s)), "no branch or badge: the countdown shows");

    const segment = tree.find((n) => n.elementId === "agents");
    const segmentTexts = texts(segment);
    assert.ok(segmentTexts.includes("4 agents"));
    assert.ok(segmentTexts.some((s) => s === "· 1 needs you"), "blocked agents are counted");
    assert.ok(segmentTexts.some((s) => /^· 2 working \(\d+h\)$/.test(s)));
    assert.match(segment.props.tooltip, /4 total · 1 needs you · 2 working/);

    const jump = tree.find((n) => n.elementId === "needs-jump");
    assert.ok(jump, "blocked agents render a direct jump");
    assert.match(jump.props.tooltip, /Focus fix-tests/);
    assert.ok("on_click" in jump.props);
    assert.equal(overlays.length, 0);
    jump.props.on_click({}, cx);
    assert.equal(cx.stopped, 1, "the jump keeps the roster from opening too");
    // vm-realm objects: compare by JSON (deepStrictEqual checks prototypes).
    assert.equal(JSON.stringify(runs.pop()), JSON.stringify(["agent.focus", { terminal: "wsl/t-blk" }]));
    assert.equal(overlays.length, 0);
    segment.props.on_click({}, cx);
    assert.equal(
      JSON.stringify(overlays.pop()),
      JSON.stringify({ mod: "agy-status", kind: "popup", width: 360, height: 420, props: { popup: "roster" } }),
    );
  }

  // 14. Worker pane focused: a task-named WORKER pill, no branch, and the countdown still shows.
  mockSpaces = [{ ...primarySpace, branch: null, active: false }, { ...shortWorkerSpace, active: true }];
  mockPanes = [primaryPane, shortWorkerPane];
  mockFocused = { space: shortWorkerSpace.id, tab: shortWorkerPane.tab, pane: shortWorkerPane.pane, terminal: "wsl/t4s", cwd: shortWorkerPane.cwd };
  {
    const cx = makeCx();
    const tree = collectNodes(statusBar.render(cx));
    const badge = tree.find((n) => n.elementId === "fm-worker-badge");
    assert.ok(badge, "Expected fm-worker-badge to render for worker pane");
    assert.ok(texts(badge).includes("WORKER · fix-tests"), "a short task names the pill");
    assert.match(badge.props.tooltip, /Firstmate worker \(fix-tests\)/);
    assert.equal(badge.props.max_w, 280, "the badge is bounded");
    assert.equal(badge.props.min_w, 0, "the badge may shrink");
    assert.equal("flex_none" in badge.props, false, "the badge is not flex_none");
    assert.equal(tree.some((n) => n.elementId === "status-branch"), false, "the pill names the task: the branch goes");
    const limitsEl = tree.find((n) => n.elementId === "agy-limits");
    assert.ok(limitsEl && "on_click" in limitsEl.props);
    assert.ok(texts(limitsEl).some((s) => /^\(\d+h \d+m\)$/.test(s)), "a worker pane keeps the countdown");
    const paletteEl = tree.find((n) => n.elementId === "palette");
    assert.ok(paletteEl && "flex_none" in paletteEl.props);
    const root = tree[0];
    assert.ok(root && "on_size_change" in root.props, "the bar tracks its own width");
  }
  // A long task keeps the standing warning and keeps the git branch visible so the task name is not lost.
  mockSpaces = [{ ...primarySpace, branch: null, active: false }, { ...workerSpace, active: true }];
  mockPanes = [primaryPane, workerPane];
  mockFocused = { space: workerSpace.id, tab: workerPane.tab, pane: workerPane.pane, terminal: "wsl/t4g", cwd: workerCwd };
  {
    const tree = collectNodes(statusBar.render(makeCx()));
    const badge = tree.find((n) => n.elementId === "fm-worker-badge");
    assert.ok(texts(badge).includes("WORKER · reply in Firstmate"));
    assert.match(badge.props.tooltip, /herdr-worker-badge-and-docs/);
    const branchEl = tree.find((n) => n.elementId === "status-branch");
    assert.ok(branchEl, "fallback worker pill keeps the git branch visible");
    assert.equal(branchEl.props.tooltip, workerSpace.branch);
    assert.ok(texts(tree.find((n) => n.elementId === "agy-limits")).some((s) => /^\(\d+h \d+m\)$/.test(s)), "a long-task worker pane keeps the countdown too");
  }

  // 15. Narrow mode accounts for settings().zoom and updates live when zoom changes without a resize.
  {
    const cx = makeCx();
    mockSettings = { zoom: 1 };
    const tree = collectNodes(statusBar.render(cx));
    const root = tree[0];
    assert.ok(tree.some((n) => n.elementId === "palette"), "a wide bar keeps the palette hint");
    const notifies = cx.notifies;
    root.props.on_size_change({ width: 1400 }, cx);
    assert.equal(cx.notifies, notifies, "staying wide re-renders nothing");
    assert.equal(statusBar.width, 1400);

    // Zooming to 1.5 makes 1400 window px = 933 design px (< 1280) without a resize event.
    mockSettings = { zoom: 1.5 };
    const zoomedNarrowTree = collectNodes(statusBar.render(cx));
    assert.equal(statusBar.narrow, true);
    assert.equal(zoomedNarrowTree.some((n) => n.elementId === "palette"), false, "zoomed narrow drops palette hint");
    assert.ok(texts(zoomedNarrowTree.find((n) => n.elementId === "agy-limits")).some((s) => /^\(\d+h \d+m\)$/.test(s)), "zoomed narrow keeps the countdown");

    // Zooming back to 1.0 restores wide mode on render.
    mockSettings = { zoom: 1 };
    const unzoomedTree = collectNodes(statusBar.render(cx));
    assert.equal(statusBar.narrow, false);
    assert.ok(unzoomedTree.some((n) => n.elementId === "palette"), "zoom reset restores palette hint");

    const beforeNarrow = cx.notifies;
    root.props.on_size_change({ width: worker.NARROW_BAR - 100 }, cx);
    assert.equal(cx.notifies, beforeNarrow + 1, "turning narrow re-renders once");
    assert.equal(statusBar.narrow, true);
    root.props.on_size_change({ width: 900 }, cx);
    assert.equal(cx.notifies, beforeNarrow + 1, "still narrow: no extra re-render");

    const narrowTree = collectNodes(statusBar.render(cx));
    assert.equal(narrowTree.some((n) => n.elementId === "palette"), false, "narrow: no palette hint");
    assert.ok(narrowTree.some((n) => n.elementId === "agy-limits"), "narrow: the quota pill stays");
    const segmentTexts = texts(narrowTree.find((n) => n.elementId === "agents"));
    assert.ok(segmentTexts.some((s) => /^· \d+ working$/.test(s)), "narrow: the working count without its age");
    assert.ok(!segmentTexts.some((s) => /\(\d+h\)/.test(s)));
    const limitsTexts = texts(narrowTree.find((n) => n.elementId === "agy-limits"));
    assert.ok(limitsTexts.some((s) => /^\(\d+h \d+m\)$/.test(s)), "narrow: the countdown stays");
    assert.ok(limitsTexts.includes("85%"), "narrow: the percentages stay");

    // Back to wide, with a branch and no badge: the palette hint returns and the countdown stays.
    mockSpaces = [primarySpace];
    mockPanes = [primaryPane];
    mockFocused = { space: primarySpace.id, tab: primaryPane.tab, pane: primaryPane.pane, terminal: "wsl/t4", cwd: primaryPane.cwd };
    const wideRoot = collectNodes(statusBar.render(cx))[0];
    wideRoot.props.on_size_change({ width: 1600 }, cx);
    assert.equal(statusBar.narrow, false);
    const wideTree = collectNodes(statusBar.render(cx));
    assert.ok(wideTree.some((n) => n.elementId === "palette"));
    assert.ok(texts(wideTree.find((n) => n.elementId === "agy-limits")).some((s) => /^\(\d+h \d+m\)$/.test(s)));
  }

  // 16. The roster popup: groups in order, ages, click-to-focus, Copy roster, bounded height and flex_none rows.
  mockProps = { popup: "roster", overlay: "ov-roster" };
  {
    const cx = makeCx();
    const tree = collectNodes(statusBar.render(cx));
    const root = tree[0];
    assert.equal("size_full" in root.props, false, "roster popup uses definite pixel height instead of indefinite size_full");
    assert.ok("w_full" in root.props);
    assert.equal(typeof root.props.h, "number");
    assert.ok(root.props.h > 0 && root.props.h <= 420, "compact roster stays within popup height");
    assert.ok("flex_none" in root._children[0].props, "roster header does not shrink");
    assert.ok("flex_none" in root._children[2].props, "roster footer stays pinned");
    const listEl = tree.find((n) => n.elementId === "roster-list");
    assert.ok(listEl, "the roster scrolls");
    assert.ok("flex_1" in listEl.props && listEl.props.min_h === 0 && "overflow_y_scrollbar" in listEl.props);
    for (const child of listEl._children) {
      assert.ok("flex_none" in child.props, "roster group headers and rows hold fixed height inside scroll list");
    }

    const all = texts(root);
    assert.ok(all.includes("Agents · 4"), "the header counts every agent");
    assert.ok(all.some((s) => /^1 needs you · 2 working$/.test(s)));
    const headers = all.filter((s) => /^(needs you|working|done|idle) · \d+$/.test(s));
    assert.deepEqual(headers, ["needs you · 1", "working · 2", "done · 1"], "groups in display order, empty ones left out");

    const rows = tree.filter((n) => typeof n.elementId === "string" && /^roster-wsl_/.test(n.elementId));
    // [id, task, age, dot color] in display order: needs you, working, done.
    assert.deepEqual(
      rows.map((r) => [r.elementId, texts(r)[0], texts(r)[1], r._children[0].props.bg]),
      [
        ["roster-wsl_t-blk", "fix-tests", "10m", "#e06c75"],
        ["roster-wsl_t4", "Captain quarters", "", "#e5c07b"],
        ["roster-wsl_t4g", "wsl/t4g", "2h", "#e5c07b"],
        ["roster-wsl_t-done", "wsl/t-done", "", "#98c379"],
      ],
    );
    for (const row of rows) {
      assert.equal(row.props.h, 26);
      assert.ok("flex_none" in row.props);
    }
    assert.match(rows[0].props.tooltip, /Focus fix-tests/);
    assert.match(rows[2].props.tooltip, /Focus wsl\/t4g/, "an unnamed agent shows its address");
    rows[0].props.on_click({}, cx);
    assert.equal(JSON.stringify(runs.pop()), JSON.stringify(["agent.focus", { terminal: "wsl/t-blk" }]));
    assert.deepEqual(closed, ["ov-roster"], "a row closes the popup after focusing");

    const copy = tree.find((n) => n.elementId === "roster-copy");
    assert.ok(copy && texts(copy).includes("Copy roster"));
    assert.ok("flex_none" in copy.props);
    copy.props.on_click({}, cx);
    assert.deepEqual(cx.clipboard[0].split("\n"), [
      "blocked  fix-tests  10m",
      "working  Captain quarters",
      "working  (unnamed)  2h",
      "done  (unnamed)",
    ]);
  }
  // A large fleet clamps the roster popup to 420px so the list scrolls and Copy roster stays visible.
  {
    const agentsBefore = mockAgents;
    const statuses = ["blocked", "working", "done", "idle"];
    mockAgents = Array.from({ length: 20 }, (_, i) => ({
      address: `wsl/t-big-${i}`,
      tab_name: `agent-${i}`,
      status: statuses[i % statuses.length],
      since: Date.now() - (i + 1) * 60_000,
    }));
    const tree = collectNodes(statusBar.render(makeCx()));
    const root = tree[0];
    assert.equal(root.props.h, 420, "overflowing roster clamps to definite 420px popup height");
    assert.equal("size_full" in root.props, false);
    assert.ok("flex_none" in root._children[0].props);
    assert.ok("flex_none" in root._children[2].props);
    const listEl = tree.find((n) => n.elementId === "roster-list");
    assert.ok("flex_1" in listEl.props && listEl.props.min_h === 0 && "overflow_y_scrollbar" in listEl.props);
    assert.equal(listEl._children.length, 24, "4 group headers + 20 rows");
    for (const child of listEl._children) assert.ok("flex_none" in child.props);
    assert.ok(tree.some((n) => n.elementId === "roster-copy"));
    mockAgents = agentsBefore;
  }
  // An empty fleet shows a hint rather than an empty popup.
  {
    const agentsBefore = mockAgents;
    mockAgents = [];
    const tree = collectNodes(statusBar.render(makeCx()));
    assert.ok(tree[0].props.h > 0 && tree[0].props.h <= 420);
    assert.ok(texts(tree[0]).includes("Agents · 0"));
    assert.ok(texts(tree[0]).includes("No agents right now."));
    mockAgents = agentsBefore;
  }

  // 17. The quota popup still renders its buckets, and a bar copy routes popups by props.
  mockProps = { popup: true };
  {
    const tree = collectNodes(statusBar.render(makeCx()));
    assert.ok(texts(tree[0]).includes("Antigravity Limits & Resets"));
    assert.ok(texts(tree[0]).includes("85%"));
    assert.ok(texts(tree[0]).some((s) => s.startsWith("resets in ")));
    assert.equal(tree.some((n) => n.elementId === "roster-copy"), false);
  }
  mockProps = {};

  console.log("agy-status worker indicator checks passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
