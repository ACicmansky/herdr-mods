const MACHINE_PREFIX_RE = /^([^/\\\s]+)\/(.+)$/;
const TREEHOUSE_PATH_RE = /(?:^|[\\/])\.treehouse(?:[\\/]|$)/i;
const WORKER_BRANCH_RE = /^fm\//i;
const WORKER_ID_RE = /^(?:fm-|[a-z0-9][a-z0-9_-]*-fm-)/i;
const STATUS_PREFIX_RE = /^(?:\[\s*[.!]\s*\]\s*|[✋⏳]\uFE0F?\s+|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}/\\."'~`])*/u;
const WORKER_TITLE_PREFIX_RE = /^fm[/-]/i;
const WORKER_APP_RE = /^firstmate-/i;

/**
 * Strip an optional `<machine>/` prefix from a Herdr space/tab/terminal ID.
 * Leaves filesystem paths starting with `/` or drive letters intact.
 */
export function stripMachinePrefix(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed || /^[\\/]/.test(trimmed) || /^[a-zA-Z]:[\\/]/.test(trimmed)) return trimmed;
  const match = MACHINE_PREFIX_RE.exec(trimmed);
  return match ? match[2] : trimmed;
}

export function stripStatusPrefix(text) {
  return typeof text === "string" ? text.trim().replace(STATUS_PREFIX_RE, "") : "";
}

export function isTreehousePath(value) {
  return typeof value === "string" && TREEHOUSE_PATH_RE.test(value.trim());
}

export function isWorkerBranch(branch) {
  return typeof branch === "string" && WORKER_BRANCH_RE.test(branch.trim());
}

export function isWorkerId(id) {
  const bare = stripMachinePrefix(id);
  return Boolean(bare) && WORKER_ID_RE.test(bare);
}

export function isWorkerTitleOrName(text) {
  const cleaned = stripStatusPrefix(text);
  return Boolean(cleaned) && WORKER_TITLE_PREFIX_RE.test(cleaned);
}

export function isWorkerApp(app) {
  return typeof app === "string" && WORKER_APP_RE.test(app.trim());
}

/** The pill's text when the task name is missing or too long to show. */
export const WORKER_BADGE_FALLBACK = "WORKER · reply in Firstmate";
/** Longest task name shown inside the WORKER pill. */
export const WORKER_BADGE_TASK_MAX = 24;
/** Below this bar width (design px) the bar drops countdowns, working ages, and the palette hint. */
export const NARROW_BAR = 1280;
/** Whether a window-px bar width at the current zoom is below NARROW_BAR. */
export function isNarrowBar(width, zoom = 1) {
  if (typeof width !== "number" || !Number.isFinite(width)) return false;
  const scale = typeof zoom === "number" && Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  return width / scale < NARROW_BAR;
}
/** Roster groups in display order: [status, label]. */
export const ROSTER_GROUPS = [
  ["blocked", "needs you"],
  ["working", "working"],
  ["done", "done"],
  ["idle", "idle"],
];

/** An agent's task: Firstmate's `firstmate.task` terminal label, else its pane or tab name. */
export function taskLabelFor(agent, terminals = []) {
  const labeled = terminals.find((t) => t?.address === agent?.address)?.labels?.["firstmate.task"];
  if (typeof labeled === "string" && labeled.trim()) return labeled.trim();
  const named = agent?.pane_name ?? agent?.tab_name;
  return typeof named === "string" ? named : "";
}

/** How long an agent has been in its state: "<1m", "12m", "3h", "2d"; "" without `since`. */
export function fmtAge(since, now = Date.now()) {
  if (typeof since !== "number" || !Number.isFinite(since)) return "";
  const m = Math.floor((now - since) / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

/** Agents grouped by status for the roster popup, empty groups left out. */
export function groupAgents(agents = [], terminals = [], now = Date.now()) {
  const rows = agents.map((agent) => ({
    agent,
    task: taskLabelFor(agent, terminals),
    age: fmtAge(agent?.since, now),
  }));
  return ROSTER_GROUPS
    .map(([status, label]) => ({ status, label, rows: rows.filter((r) => r.agent?.status === status) }))
    .filter((g) => g.rows.length > 0);
}

/** The roster as plain text, one agent per line, for pasting into Firstmate. */
export function rosterText(groups = []) {
  return groups
    .flatMap((g) => g.rows.map((r) => `${g.status}  ${r.task || "(unnamed)"}${r.age ? `  ${r.age}` : ""}`))
    .join("\n");
}

/** What the status bar's agents segment shows: counts, the first blocked agent, the oldest working age. */
export function summarizeAgents(agents = [], terminals = [], now = Date.now()) {
  const needs = agents.filter((a) => a.status === "blocked");
  const working = agents.filter((a) => a.status === "working");
  const oldest = working.reduce(
    (min, a) => (typeof a.since === "number" && Number.isFinite(a.since) && (min === null || a.since < min) ? a.since : min),
    null,
  );
  return {
    total: agents.length,
    needs: needs.length,
    firstBlocked: needs[0]?.address ?? null,
    firstBlockedTask: needs[0] ? taskLabelFor(needs[0], terminals) : null,
    working: working.length,
    oldestWorkingAge: fmtAge(oldest, now),
  };
}

function workerBadgeTask(taskName, max = WORKER_BADGE_TASK_MAX) {
  const task = typeof taskName === "string" ? taskName.trim() : "";
  return task && task.length <= max ? task : "";
}

/** The WORKER pill names the task when it is short; otherwise it keeps the standing warning. */
export function workerBadgeLabel(taskName, max = WORKER_BADGE_TASK_MAX) {
  const task = workerBadgeTask(taskName, max);
  return task ? `WORKER · ${task}` : WORKER_BADGE_FALLBACK;
}

/**
 * What the status bar shows. When the WORKER pill displays the task name, the branch is hidden;
 * the quota countdown is hidden on worker or narrow bars, and a narrow bar (NARROW_BAR) also
 * drops working ages and the palette hint.
 */
export function barLayout({ narrow = false, branch = null, isWorker = false, taskName = null } = {}) {
  const workerNamesTask = Boolean(isWorker) && Boolean(workerBadgeTask(taskName));
  return {
    narrow: Boolean(narrow),
    showBranch: Boolean(branch) && !workerNamesTask,
    showCountdown: !narrow && !isWorker,
    showWorkingAge: !narrow,
    showPaletteHint: !narrow,
  };
}

function isWorkerLabels(labels) {
  if (!labels || typeof labels !== "object") return false;
  return isWorkerId(labels["herdr.tab"]) || isWorkerId(labels["herdr.space"]);
}

export function extractWorkerTaskName({ branches = [], tabIds = [], names = [], titles = [] } = {}) {
  for (const branch of branches) {
    if (!isWorkerBranch(branch)) continue;
    const task = branch.trim().replace(WORKER_BRANCH_RE, "").trim();
    if (task) return task;
  }
  for (const candidate of tabIds) {
    if (!isWorkerId(candidate)) continue;
    const bare = stripMachinePrefix(candidate);
    if (/^fm-/i.test(bare)) {
      const task = bare.slice(3).trim();
      if (task) return task;
    }
    const marker = bare.toLowerCase().indexOf("-fm-");
    if (marker > 0) {
      const task = bare.slice(marker + 4).trim();
      if (task) return task;
    }
  }
  for (const text of [...names, ...titles]) {
    if (!isWorkerTitleOrName(text)) continue;
    const task = stripStatusPrefix(text).replace(WORKER_TITLE_PREFIX_RE, "").trim();
    if (task) return task;
  }
  return null;
}

/**
 * Inspect the active space/tab/pane/agent/terminal/focused snapshot and determine
 * whether the focused target belongs to a spawned Firstmate worker.
 */
export function detectWorkerContext(ctx = {}) {
  const { space, tab, pane, agent, terminal, focused } = ctx;
  const reasons = [];

  const pathCandidates = [
    ["pane.cwd", pane?.cwd],
    ["terminal.cwd", terminal?.cwd],
    ["focused.cwd", focused?.cwd],
    ["space.folder", space?.folder],
  ];
  for (const [source, value] of pathCandidates) {
    if (isTreehousePath(value)) reasons.push(source);
  }

  if (isWorkerBranch(pane?.branch)) reasons.push("pane.branch");

  if (isWorkerLabels(terminal?.labels)) reasons.push("terminal.labels");

  const idCandidates = [
    ["tab.id", tab?.id],
    ["space.id", space?.id],
    ["pane.tab", pane?.tab],
    ["agent.tab", agent?.tab],
    ["agent.space", agent?.space],
  ];
  for (const [source, value] of idCandidates) {
    if (isWorkerId(value)) reasons.push(source);
  }

  const nameCandidates = [
    ["pane.name", pane?.name],
    ["pane.title", pane?.title],
    ["agent.pane_name", agent?.pane_name],
    ["agent.title", agent?.title],
    ["terminal.name", terminal?.name],
    ["terminal.title", terminal?.title],
    ["tab.name", tab?.name],
  ];
  for (const [source, value] of nameCandidates) {
    if (isWorkerTitleOrName(value)) reasons.push(source);
  }

  if (isWorkerApp(pane?.app)) reasons.push("pane.app");
  if (isWorkerApp(agent?.app)) reasons.push("agent.app");
  if (isWorkerApp(terminal?.report?.app)) reasons.push("terminal.report.app");

  const taskName = reasons.length > 0
    ? extractWorkerTaskName({
        branches: [pane?.branch],
        tabIds: [terminal?.labels?.["herdr.tab"], tab?.id, pane?.tab, agent?.tab],
        names: [pane?.name, agent?.pane_name, terminal?.name, tab?.name],
        titles: [pane?.title, agent?.title, terminal?.title],
      })
    : null;

  return {
    isWorker: reasons.length > 0,
    reasons,
    taskName: taskName || null,
  };
}

/**
 * Resolve the currently focused space, tab, pane, agent, and terminal from Herdr live state.
 */
export function resolveActiveContext({ spaces = [], panes = [], agents = [], terminals = [], focused = null } = {}) {
  const isStandalone = Boolean(focused && !focused.pane && (focused.terminal || focused.agent));
  const isShownReplacement = Boolean(focused?.shown && focused.shown !== focused.terminal);
  if (isStandalone || isShownReplacement) {
    const addr = focused?.shown || focused?.terminal || focused?.agent || null;
    const terminal = addr ? (terminals.find((t) => t.address === addr) ?? null) : null;
    const agent = addr ? (agents.find((a) => a.address === addr) ?? null) : null;
    return { space: null, tab: null, pane: null, agent, terminal, focused: isShownReplacement ? null : focused };
  }

  const space = focused?.space
    ? (spaces.find((s) => s.id === focused.space) ?? null)
    : (spaces.find((s) => s.active) ?? null);
  const spaceTabs = space?.tabs ?? [];
  const tab = focused?.tab
    ? (spaceTabs.find((t) => t.id === focused.tab) ?? null)
    : (spaceTabs.find((t) => t.active) ?? null);
  const pane = focused
    ? (focused.pane ? (panes.find((p) => p.pane === focused.pane) ?? null) : null)
    : (tab ? (panes.find((p) => p.tab === tab.id && p.focused) ?? panes.find((p) => p.tab === tab.id) ?? null) : null);
  const addr = focused?.terminal ?? pane?.terminal ?? null;
  const terminal = addr ? (terminals.find((t) => t.address === addr) ?? null) : null;
  let agent = null;
  if (addr) {
    agent = agents.find((a) => a.address === addr) ?? null;
  } else if (pane) {
    agent = agents.find((a) => a.pane === pane.pane) ?? null;
  } else if (!focused) {
    agent = agents.find((a) => (tab ? a.tab === tab.id && a.focused : space ? a.space === space.id && a.focused : a.focused)) ?? null;
  }

  return { space, tab, pane, agent, terminal, focused };
}
