// Run with: node mods/personal-menu/test.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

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
// The menu row (mi-N) showing a label.
const rowByLabel = (tree, label) => tree.find((n) => typeof n.elementId === "string" && n.elementId.startsWith("mi-") && texts(n).includes(label));

// A cx for init()/handlers: focus, timers, spawns and the clipboard are recorded.
function makeCx() {
  const cx = {
    clipboard: [],
    notifies: 0,
    stopped: 0,
    spawns: [],
    focus_handle: () => ({ focus() { cx.focused = (cx.focused ?? 0) + 1; } }),
    spawn(body) {
      const task = Promise.resolve(body(cx));
      cx.spawns.push(task);
      return task;
    },
    notify() {
      cx.notifies++;
    },
    stop_propagation() {
      cx.stopped++;
    },
    write_to_clipboard(text) {
      cx.clipboard.push(text);
    },
  };
  return cx;
}

const json = (value) => JSON.stringify(value);

async function main() {
  // Fixtures: one Firstmate home space with a fleet of tabs in every state.
  const space = {
    id: "wsl/fm-home",
    name: "herdr-mods",
    folder: "/home/dev/src/fm-home",
    machine: "wsl",
    branch: "fm/herdr-mods",
    active: true,
    tabs: [
      { id: "tb-done", name: "1", status: "done", active: false },
      { id: "tb-working", name: "2", status: "working", active: true },
      { id: "tb-idle", name: "3", status: "idle", active: false },
      { id: "tb-blocked", name: "4", status: "blocked", active: false },
      { id: "tb-shell", name: "5", status: null, active: false },
      { id: "tb-done-2", name: "6", status: "done", active: false },
    ],
  };
  const otherSpace = { id: "wsl/other", name: "notes", folder: "/home/dev/notes", machine: null, branch: null, active: false, tabs: [{ id: "tb-notes", name: "1", status: "working", active: true }] };
  const themeList = [
    { name: "graphite", light: false, colors: {} },
    { name: "paper", light: true, colors: {} },
    { name: "atom-one-dark", light: false, colors: {} },
    { name: "win98", light: false, colors: {} },
    { name: "world-of-codecraft", light: false, colors: {} },
  ];
  const liveCwd = "/home/dev/.treehouse/herdr-mods-1a2b3c/1/herdr-mods";

  let mockSpaces = [space, otherSpace];
  let mockPanes = [{ pane: "p-working", tab: "tb-working", cwd: liveCwd, status: "working" }];
  let mockAgents = [];
  let mockTerminals = [];
  const scrolledTo = [];
  let mockThemes = themeList;
  let mockSettings = { dark: true, theme_dark: "win98", theme_light: "paper" };
  let mockKeys = [
    { section: "global", keys: "ctrl-shift-p", action: "app.palette" },
    { section: "global", keys: "alt-]", action: "pane.split:right" },
    { section: "global", keys: "ctrl-w", action: "tab.close" },
    { section: "global", keys: "ctrl-shift-n", action: "space.new" },
    { section: "layout:main", keys: "f9", action: "tab.close" },
    { section: "global", keys: "f2", action: "tab.rename:tb-done" },
    { section: "global", keys: "shift-f2", action: "space.rename" },
    { section: "global", keys: "ctrl-shift-w", action: "space.close" },
  ];
  let mockPlatform = "windows";
  let mockProps = { tab: "global", target: {}, overlay: "ov-menu" };
  const runs = [];
  const overlays = [];
  const closed = [];
  let execCalls = 0;

  const context = {
    View: class {},
    div: () => createElementStub("div"),
    svg: (name) => { const el = createElementStub("svg"); el.props.src = name; return el; },
    h_flex: () => createElementStub("h_flex"),
    v_flex: () => createElementStub("v_flex"),
    ScrollHandle: { new: () => ({ scroll_to_item: (index) => scrolledTo.push(index) }) },
    // vm-realm args: record plain copies so deepStrictEqual compares structure only.
    run: (name, args) => runs.push(JSON.parse(json([name, args]))),
    props: () => mockProps,
    closeOverlay: (id) => closed.push(id),
    openOverlay: (spec) => { overlays.push(spec); return `ov${overlays.length + 1}`; },
    theme: () => ({ popover: "#111", border: "#222", foreground: "#eee", muted: "#999", dim: "#666", selected: "#333", hover: "#2a2a2a", raised: "#1a1a1a", input: "#444", solid: "#fff", solid_foreground: "#000" }),
    keys: () => mockKeys,
    window: () => (mockPlatform ? { platform: mockPlatform } : null),
    terminals: () => mockTerminals,
    spaces: () => mockSpaces,
    panes: () => mockPanes,
    agents: () => mockAgents,
    themes: () => mockThemes,
    settings: () => mockSettings,
    exec: async () => { execCalls++; return { code: 1, stdout: "", stderr: "" }; },
  };
  vm.createContext(context);
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, "main.js"), "utf8")
      .replace(/^import .*;\r?$/gm, "")
      .replace("export default class Menu", "globalThis.Menu = class Menu")
      .replace(/^export /gm, ""),
    context
  );
  // vm-realm objects: compare through JSON (deepStrictEqual checks prototypes).
  const plain = (value) => JSON.parse(json(value));
  // A top-level `const` lives in the script's lexical scope, not on the global.
  const CONFIRM_ABOVE = vm.runInContext("CONFIRM_ABOVE", context);
  const MENU_MAX_HEIGHT = vm.runInContext("MENU_MAX_HEIGHT", context);

  // 1. Shortcut hints read like the shipped menu's (cherry-picked formatShortcut).
  for (const [keys, expected] of [
    ["ctrl-shift-p", "Ctrl ⇧ P"],
    ["ctrl-w", "Ctrl W"],
    ["alt-]", "Alt ]"],
    ["alt-h", "Alt H"],
    ["shift-f2", "⇧ F2"],
    ["f2", "F2"],
    ["ctrl-tab", "Ctrl Tab"],
    ["pageup", "Page Up"],
    ["escape", "Esc"],
    ["secondary-o", "Ctrl O"],
    ["ctrl--", "Ctrl -"],
    ["ctrl-]", "Ctrl ]"],
    ["shift", "⇧"], // a modifier-only stroke names the modifier
    ["ctrl", "Ctrl"],
    ["ctrl-shift-p alt-h", "Ctrl ⇧ P, Alt H"],
    ["", ""],
    [undefined, ""],
    ["ctrl-alt--", "Ctrl Alt -"],
  ]) {
    assert.equal(context.formatShortcut(keys, false), expected, `formatShortcut(${keys})`);
  }
  for (const [keys, expected] of [
    ["cmd-p", "⌘P"],
    ["cmd-shift-p", "⇧⌘P"], // modifiers in GPUI's order: control, alt, shift, platform
    ["ctrl-alt-delete", "⌃⌥Delete"],
    ["secondary-o", "⌘O"],
    ["alt-h", "⌥H"],
  ]) {
    assert.equal(context.formatShortcut(keys, true), expected, `mac formatShortcut(${keys})`);
  }
  // A malformed stroke passes through untouched rather than guessing.
  assert.equal(context.formatShortcut("ctrl-foo-bar", false), "ctrl-foo-bar");

  assert.equal(context.shortcut("app.palette"), "Ctrl ⇧ P");
  assert.equal(context.shortcut("pane.split", { direction: "right" }), "Alt ]");
  assert.equal(context.shortcut("pane.split", { direction: "down" }), "", "only pane.split:right is bound");
  assert.equal(context.shortcut("tab.close"), "Ctrl W", "global bindings only, not a layout's");
  assert.equal(context.shortcut("tab.rename", { id: "tb-done" }), "F2", "a value-bound rename");
  assert.equal(context.shortcut("tab.rename", { id: "tb-other" }), "");
  assert.equal(context.shortcut("app.theme", { name: "win98" }), "", "unbound commands show no hint");
  mockPlatform = "macos";
  assert.equal(context.shortcut("app.palette"), "⌃⇧P", "mac hints on a mac (ctrl is ⌃, cmd is ⌘)");
  mockPlatform = "windows";
  context.window = () => null; // `herdr-app check` has no window
  assert.equal(context.shortcut("app.palette"), "Ctrl ⇧ P");
  context.window = () => ({ platform: mockPlatform });

  // 2. Themes come from themes(), the current one marked.
  assert.equal(context.currentTheme({ dark: true, theme_dark: "win98", theme_light: "paper" }), "win98");
  assert.equal(context.currentTheme({ dark: false, theme_dark: "win98", theme_light: "paper" }), "paper");
  assert.equal(context.currentTheme({ theme: "graphite" }), "graphite", "a single-theme layout");
  assert.equal(context.currentTheme({}), null);
  assert.equal(context.currentTheme(undefined), null);
  assert.deepEqual(
    plain(context.themeItems(themeList, "win98")),
    [
      ["Theme: graphite", "app.theme", { name: "graphite" }],
      ["Theme: paper", "app.theme", { name: "paper" }],
      ["Theme: atom one dark", "app.theme", { name: "atom-one-dark" }],
      ["● Theme: win98", "app.theme", { name: "win98" }],
      ["Theme: world of codecraft", "app.theme", { name: "world-of-codecraft" }],
    ],
  );
  assert.deepEqual(plain(context.themeItems([], "graphite")), []);
  assert.deepEqual(plain(context.themeItems(undefined, null)), []);

  {
    const globalItems = plain(context.items({ tab: "global" }, null));
    assert.deepEqual(globalItems.slice(0, 2), [
      ["New space", "space.new", {}],
      ["Keybinds", "app.help", {}],
    ]);
    assert.deepEqual(globalItems.slice(2), plain(context.themeItems(themeList, "win98")));
    assert.ok(globalItems.some((it) => it[1] === "app.theme" && it[2].name === "win98"), "a themes/*.json theme such as win98 is reachable");
    // A new theme file shows up on the next render without a code change.
    mockThemes = [...themeList, { name: "violet-ember", light: false, colors: {} }];
    assert.ok(plain(context.items({ tab: "global" }, null)).some((it) => it[2]?.name === "violet-ember"));
    mockSettings = { dark: false, theme_dark: "win98", theme_light: "paper" };
    assert.ok(plain(context.items({ tab: "global" }, null)).some((it) => it[0] === "● Theme: paper"));
    mockThemes = themeList;
    mockSettings = { dark: true, theme_dark: "win98", theme_light: "paper" };
  }

  // 3. Finished tabs: done or idle with no live working/blocked pane or agent; never plain shells.
  assert.deepEqual(plain(context.finishedTabs(space).map((t) => t.id)), ["tb-done", "tb-idle", "tb-done-2"]);
  assert.deepEqual(plain(context.finishedTabs(otherSpace)), []);
  assert.deepEqual(plain(context.finishedTabs({ tabs: [] })), []);
  assert.deepEqual(plain(context.finishedTabs(null)), []);
  assert.deepEqual(plain(context.finishedTabs({ tabs: [{ id: "a", status: "done" }, { status: "idle" }, null, { id: "b" }] }).map((t) => t?.id ?? null)), ["a", null]);
  // Multi-pane tab reporting status "done" (precedence: blocked > done > working > idle) must be excluded if any pane or agent is working or blocked.
  assert.deepEqual(
    plain(
      context.finishedTabs(
        space,
        [
          { pane: "p-done", tab: "tb-done", status: "done" },
          { pane: "p-work-in-done", tab: "tb-done", status: "working" },
          { pane: "p-blk-in-idle", tab: "tb-idle", status: "blocked" },
        ],
        [],
      ).map((t) => t.id),
    ),
    ["tb-done-2"],
  );
  assert.deepEqual(
    plain(
      context.finishedTabs(
        space,
        [],
        [
          { address: "t1", tab: "tb-done", status: "working" },
          { address: "t2", tab: "tb-done-2", status: "blocked" },
        ],
      ).map((t) => t.id),
    ),
    ["tb-idle"],
  );
  assert.equal(context.closeFinishedLabel(1), "Close 1 finished tab in this space");
  assert.equal(context.closeFinishedLabel(3), "Close 3 finished tabs in this space");
  assert.equal(CONFIRM_ABOVE, 3);

  {
    const tabItems = plain(context.items({ tab: "tab", target: { id: "tb-working", space: space.id } }, null));
    assert.deepEqual(tabItems, [
      ["Rename", "tab.rename", { id: "tb-working" }],
      ["New tab", "tab.new", { space: space.id }],
      ["Close 3 finished tabs in this space", "closeFinished", { ids: ["tb-done", "tb-idle", "tb-done-2"] }],
      ["Close", "tab.close", { id: "tb-working" }],
    ]);
    // The tab's own space is found through the tab id when the target lacks `space`.
    const byTabId = plain(context.items({ tab: "tab", target: { id: "tb-working" } }, null));
    assert.equal(byTabId[2][2].ids.length, 3);
    // A right-clicked finished tab counts too.
    assert.deepEqual(plain(context.items({ tab: "tab", target: { id: "tb-done", space: space.id } }, null))[2][2], { ids: ["tb-done", "tb-idle", "tb-done-2"] });
    // Nothing finished: no cleanup item, the rest of the menu unchanged.
    const noneItems = plain(context.items({ tab: "tab", target: { id: "tb-notes", space: otherSpace.id } }, null));
    assert.deepEqual(noneItems, [
      ["Rename", "tab.rename", { id: "tb-notes" }],
      ["New tab", "tab.new", { space: otherSpace.id }],
      ["Close", "tab.close", { id: "tb-notes" }],
    ]);
    // One finished tab: singular.
    const single = { ...otherSpace, tabs: [{ id: "tb-notes", name: "1", status: "idle", active: true }, { id: "tb-notes-2", name: "2", status: "working", active: false }] };
    mockSpaces = [space, single];
    assert.equal(plain(context.items({ tab: "tab", target: { id: "tb-notes-2", space: single.id } }, null))[2][0], "Close 1 finished tab in this space");
    mockSpaces = [space, otherSpace];
  }

  // 4. Space menu: copy the name and where the space is now.
  {
    const spaceItems = plain(context.items({ tab: "space", target: { id: space.id } }, "linked"));
    assert.deepEqual(spaceItems, [
      ["Rename", "space.rename", { id: space.id }],
      ["Remove worktree", "worktree", { space: space.id, action: "remove" }],
      ["Copy space name", "copy", { text: "herdr-mods" }],
      ["Copy path", "copy", { text: liveCwd }],
      ["Close", "space.close", { id: space.id }],
    ]);
    // Without a live pane folder, the path is where the space was made.
    mockPanes = [];
    assert.deepEqual(plain(context.items({ tab: "space", target: { id: space.id } }, null)).filter((it) => it[1] === "copy"), [
      ["Copy space name", "copy", { text: "herdr-mods" }],
      ["Copy path", "copy", { text: space.folder }],
    ]);
    mockPanes = [{ pane: "p-working", tab: "tb-working", cwd: liveCwd }];
    // A folderless space offers only its name; an unknown target nothing.
    assert.deepEqual(plain(context.items({ tab: "space", target: { id: "wsl/gone" } }, null)).filter((it) => it[1] === "copy"), []);
    const bare = { id: "wsl/bare", name: "~", folder: "", tabs: [] };
    mockSpaces = [...mockSpaces, bare];
    assert.deepEqual(plain(context.items({ tab: "space", target: { id: bare.id } }, null)).filter((it) => it[1] === "copy"), [["Copy space name", "copy", { text: "~" }]]);
    mockSpaces = [space, otherSpace];
  }

  // 5. Icons and rules.
  assert.equal(context.menuIcon("closeFinished"), "mods/workspace-chrome/circle-check.svg");
  assert.equal(context.menuIcon("copy"), "mods/workspace-chrome/layers.svg");
  assert.equal(context.menuIcon("tab.close"), "mods/workspace-chrome/x.svg");
  assert.equal(context.menuIcon("space.rename"), "mods/workspace-chrome/square-pen.svg");
  assert.equal(context.menuIcon("tab.new"), "mods/workspace-chrome/plus.svg");
  assert.equal(context.menuIcon("app.theme"), "mods/workspace-chrome/settings.svg");
  assert.equal(context.menuIcon("pane.split", { direction: "down" }), "mods/workspace-chrome/panel-bottom.svg");
  assert.equal(context.menuIcon("worktree"), "mods/workspace-chrome/git-branch.svg");

  const item = (label, cmd) => [label, cmd, {}];
  for (const [item_, prev, expected] of [
    [item("Close", "tab.close"), item("Rename", "tab.rename"), true],
    [item("Close", "space.close"), item("Copy path", "copy"), true],
    [item("Keybinds", "app.help"), item("New space", "space.new"), true],
    [item("Close 4 finished tabs in this space", "closeFinished"), item("New tab", "tab.new"), true],
    [item("Copy space name", "copy"), item("Rename", "space.rename"), true],
    [item("Copy path", "copy"), item("Copy space name", "copy"), false],
    [item("Theme: graphite", "app.theme"), item("Keybinds", "app.help"), true],
    [item("Theme: ink", "app.theme"), item("Theme: graphite", "app.theme"), false],
    [item("Rename", "tab.rename"), item("New tab", "tab.new"), false],
    [item("Rename", "tab.rename"), undefined, false],
    [undefined, item("Close", "tab.close"), false],
  ]) {
    assert.equal(context.separatorBefore(item_, prev), expected, `separatorBefore(${item_?.[0]}, ${prev?.[0]})`);
  }

  // 6. The rendered menu: rows, rules, hints, and the empty-list guard.
  const menu = new context.Menu();
  {
    const cx = makeCx();
    mockProps = { tab: "space", target: { id: space.id }, overlay: "ov-menu" };
    menu.init({}, cx);
    assert.equal(cx.focused, 1, "the menu takes the keyboard");
    assert.equal(cx.spawns.length, 1, "a space menu checks its checkout");
    await Promise.all(cx.spawns);
    assert.equal(execCalls, 2, "two git calls: toplevel and common dir");
    assert.equal(menu.git, null, "git failed: not linked");
    const tree = collectNodes(menu.render(cx));
    const root = tree[0];
    assert.equal(root.elementId, "menu");
    assert.equal("overflow_y_scrollbar" in root.props, false, "short menu sizes naturally without mounting a scrollbar");
    assert.equal("h" in root.props, false, "short menu omits fixed pixel height");
    assert.equal("max_h_full" in root.props, false, "popup does not rely on indefinite percentage max_h_full");
    assert.equal("track_scroll" in root.props, false, "short menu does not track scroll");
    assert.equal(root.props.min_h, 0);
    const rows = tree.filter((n) => typeof n.elementId === "string" && n.elementId.startsWith("mi-"));
    assert.deepEqual(rows.map((r) => texts(r)[0]), ["Rename", "Copy space name", "Copy path", "Close"]);
    for (const row of rows) {
      assert.ok("flex_none" in row.props, "menu rows keep fixed height");
      assert.equal(row._children[1].props.min_w, 0, "menu label shrinks inside fixed-height row");
      assert.ok("truncate" in row._children[1].props, "menu label truncates instead of wrapping");
      assert.equal(row._children[1].props.tooltip, texts(row)[0], "truncated menu label exposes full tooltip");
      assert.ok("flex_none" in row._children[2].props, "shortcut hint does not shrink");
    }
    for (const wrapper of root._children) {
      assert.ok("flex_none" in wrapper.props, "row wrappers keep fixed height inside scroll area");
    }
    // One rule above the first copy item and one above Close.
    const rules = tree.filter((n) => n.tag === "div" && n.props.h === 1 && "bg" in n.props);
    assert.equal(rules.length, 2);
    for (const rule of rules) assert.ok("flex_none" in rule.props);
    assert.deepEqual(rows.map((r) => texts(r)[1]), ["⇧ F2", "", "", "Ctrl ⇧ W"], "pretty hints: rename and close are bound, copying is not");

    // The empty-list guard: no NaN, Esc still closes, Enter does nothing.
    const originalItems = context.items;
    context.items = () => [];
    try {
      const emptyTree = collectNodes(menu.render(cx));
      const notifies = cx.notifies;
      emptyTree[0].props.on_key_down({ key: "down" }, cx);
      emptyTree[0].props.on_key_down({ key: "up" }, cx);
      assert.equal(menu.at, 0, "no modulo by zero: the cursor stays put");
      assert.equal(cx.notifies, notifies, "nothing moved: nothing re-rendered");
      emptyTree[0].props.on_key_down({ key: "enter" }, cx);
      assert.equal(runs.length, 0, "Enter on an empty menu runs nothing");
      emptyTree[0].props.on_key_down({ key: "escape" }, cx);
      assert.deepEqual(closed, ["ov-menu"], "Esc still closes an empty menu");
    } finally {
      context.items = originalItems;
    }
    // On a short menu: down/up wrap without scrolling, and Enter runs the highlighted item.
    menu.at = 0;
    scrolledTo.length = 0;
    const wrapped = collectNodes(menu.render(cx));
    wrapped[0].props.on_key_down({ key: "up" }, cx);
    assert.equal(menu.at, 3, "up from the first row wraps to the last");
    wrapped[0].props.on_key_down({ key: "down" }, cx);
    assert.equal(menu.at, 0);
    assert.deepEqual(scrolledTo, [], "short non-overflowing menu does not invoke scroll_to_item");
    runs.length = 0;
    wrapped[0].props.on_key_down({ key: "enter" }, cx);
    assert.deepEqual(runs, [["space.rename", { id: space.id }]]);

    // Overflowing global theme list (>260px, e.g. 14 themes -> 16 items = 524px): explicit 260px scrolling viewport.
    const manyThemes = [
      ...Array.from({ length: 13 }, (_, idx) => ({ name: `theme-${String(idx + 1).padStart(2, "0")}`, light: false, colors: {} })),
      { name: "win98", light: false, colors: {} },
    ];
    mockThemes = manyThemes;
    mockProps = { tab: "global", target: {}, overlay: "ov-menu" };
    menu.at = 0;
    scrolledTo.length = 0;
    runs.length = 0;
    assert.equal(MENU_MAX_HEIGHT, 260);
    assert.equal(context.menuContentHeight(context.items(mockProps, null)), 10 + 16 * 31 + 2 * 9);
    const themeTree = collectNodes(menu.render(cx));
    const themeRoot = themeTree[0];
    assert.equal(themeRoot.props.h, 260, "overflowing theme menu sets definite pixel height capped at popup height");
    assert.equal("max_h_full" in themeRoot.props, false);
    assert.ok("overflow_y_scrollbar" in themeRoot.props, "overflowing theme menu enables vertical scrolling");
    assert.ok("track_scroll" in themeRoot.props, "overflowing theme menu binds scroll handle");
    const themeRows = themeTree.filter((n) => typeof n.elementId === "string" && n.elementId.startsWith("mi-"));
    assert.equal(themeRows.length, 16);
    assert.equal(texts(themeRows[15])[0], "● Theme: win98", "last alphabetical theme is rendered in scrollable list");
    for (const wrapper of themeRoot._children) assert.ok("flex_none" in wrapper.props);
    for (const row of themeRows) {
      assert.ok("flex_none" in row.props);
      assert.equal(row.props.h, 31);
    }
    themeRoot.props.on_key_down({ key: "up" }, cx);
    assert.equal(menu.at, 15, "up wraps to last theme (win98)");
    themeRoot.props.on_key_down({ key: "enter" }, cx);
    assert.deepEqual(runs, [["app.theme", { name: "win98" }]]);
    themeRoot.props.on_key_down({ key: "down" }, cx);
    assert.equal(menu.at, 0);
    assert.deepEqual(scrolledTo, [15, 0], "arrow navigation scrolls overflowing menu");

    // Threshold boundary: 5 themes (7 items + 2 rules = 245px <= 260px) fits; 6 themes (8 items + 2 rules = 276px > 260px) scrolls.
    mockThemes = manyThemes.slice(0, 5);
    const fitsRoot = collectNodes(menu.render(cx))[0];
    assert.equal("h" in fitsRoot.props, false);
    assert.equal("overflow_y_scrollbar" in fitsRoot.props, false);
    mockThemes = manyThemes.slice(0, 6);
    const spillsRoot = collectNodes(menu.render(cx))[0];
    assert.equal(spillsRoot.props.h, 260);
    assert.ok("overflow_y_scrollbar" in spillsRoot.props);
    mockThemes = themeList;
    menu.at = 0;
  }

  // 7. choose(): copy items, the fleet cleanup with and without the ask, plain commands.
  {
    const cx = makeCx();
    mockProps = { tab: "space", target: { id: space.id }, overlay: "ov-menu" };
    menu.git = null;
    closed.length = 0;
    const tree = collectNodes(menu.render(cx));
    const rows = tree.filter((n) => typeof n.elementId === "string" && n.elementId.startsWith("mi-"));
    rows[1].props.on_click({}, cx);
    assert.deepEqual(cx.clipboard, ["herdr-mods"]);
    rows[2].props.on_click({}, cx);
    assert.deepEqual(cx.clipboard, ["herdr-mods", liveCwd]);
    assert.deepEqual(closed, ["ov-menu", "ov-menu"], "each choice closes the menu");
    runs.length = 0;
    rows[0].props.on_click({}, cx);
    assert.deepEqual(runs, [["space.rename", { id: space.id }]]);
  }
  {
    const cx = makeCx();
    // Three finished tabs: closed at once, no dialog.
    mockProps = { tab: "tab", target: { id: "tb-working", space: space.id }, overlay: "ov-menu" };
    closed.length = 0;
    overlays.length = 0;
    runs.length = 0;
    const tree = collectNodes(menu.render(cx));
    const cleanup = rowByLabel(tree, "Close 3 finished tabs in this space");
    assert.ok(cleanup, "the tab menu offers the cleanup");
    cleanup.props.on_click({}, cx);
    assert.deepEqual(closed, ["ov-menu"]);
    assert.equal(overlays.length, 0, "three or fewer close without asking");
    assert.deepEqual(runs, [["tab.close", { id: "tb-done" }], ["tab.close", { id: "tb-idle" }], ["tab.close", { id: "tb-done-2" }]]);

    // Four: the menu closes and a dialog asks; nothing closes until confirmed.
    const big = { ...space, tabs: [...space.tabs, { id: "tb-idle-2", name: "7", status: "idle", active: false }] };
    mockSpaces = [big, otherSpace];
    runs.length = 0;
    const bigTree = collectNodes(menu.render(cx));
    rowByLabel(bigTree, "Close 4 finished tabs in this space").props.on_click({}, cx);
    assert.deepEqual(runs, [], "nothing closes before the person confirms");
    assert.equal(overlays.length, 1);
    assert.equal(json(overlays[0]), json({ mod: "personal-menu", kind: "dialog", width: 440, height: 180, props: { dialog: "close-finished", count: 4, ids: ["tb-done", "tb-idle", "tb-done-2", "tb-idle-2"] } }));

    // The dialog copy: Cancel only closes; Confirm and Enter close tabs that are still finished.
    const dialog = new context.Menu();
    const dcx = makeCx();
    mockProps = { dialog: "close-finished", count: 4, ids: ["tb-done", "tb-idle", "tb-done-2", "tb-idle-2"], overlay: "ov-dialog" };
    dialog.init({}, dcx);
    assert.equal(dcx.spawns.length, 0, "the dialog copy never checks a checkout");
    const dialogTree = collectNodes(dialog.render(dcx));
    const all = texts(dialogTree[0]);
    assert.ok(all.includes("Close 4 finished tabs?"));
    assert.ok(all.some((s) => s.startsWith("Closes the tabs in this space whose agents are all done or idle")));
    const byId = (id) => dialogTree.find((n) => n.elementId === id);
    assert.ok(texts(byId("no")).includes("Cancel") && texts(byId("yes")).includes("Confirm"));
    byId("no").props.on_click({}, dcx);
    assert.deepEqual(closed.slice(-1), ["ov-dialog"]);
    assert.deepEqual(runs, []);
    byId("yes").props.on_click({}, dcx);
    assert.deepEqual(closed.slice(-1), ["ov-dialog"]);
    assert.deepEqual(runs, [["tab.close", { id: "tb-done" }], ["tab.close", { id: "tb-idle" }], ["tab.close", { id: "tb-done-2" }], ["tab.close", { id: "tb-idle-2" }]]);
    runs.length = 0;
    dialogTree[0].props.on_key_down({ key: "enter" }, dcx);
    assert.equal(runs.length, 4, "Enter confirms");
    assert.equal(dcx.stopped, 1);

    // Live re-check at confirm time: tabs that turned working/blocked or vanished while the dialog was open are skipped.
    runs.length = 0;
    mockSpaces = [
      {
        ...big,
        tabs: [
          { id: "tb-done", name: "1", status: "done", active: false },
          { id: "tb-idle", name: "3", status: "working", active: false },
          { id: "tb-done-2", name: "6", status: "done", active: false },
        ],
      },
      otherSpace,
    ];
    mockPanes = [
      { pane: "p-working", tab: "tb-working", cwd: liveCwd, status: "working" },
      { pane: "p-restarted", tab: "tb-done-2", cwd: liveCwd, status: "working" },
    ];
    mockAgents = [{ address: "t-blk", tab: "tb-done", status: "blocked" }];
    byId("yes").props.on_click({}, dcx);
    assert.deepEqual(runs, [], "all four snapshotted tabs became working, blocked, or gone");
    mockAgents = [];
    dialogTree[0].props.on_key_down({ key: "enter" }, dcx);
    assert.deepEqual(runs, [["tab.close", { id: "tb-done" }]], "Enter closes only tabs still finished right now");
    mockSpaces = [space, otherSpace];
    mockPanes = [{ pane: "p-working", tab: "tb-working", cwd: liveCwd, status: "working" }];

    runs.length = 0;
    const stops = dcx.stopped;
    dialogTree[0].props.on_key_down({ key: "escape" }, dcx);
    assert.deepEqual(runs, [], "Esc cancels");
    assert.equal(dcx.stopped, stops + 1, "Esc is consumed");
    dialogTree[0].props.on_key_down({ key: "x" }, dcx);
    assert.equal(dcx.stopped, stops + 1, "other keys are left alone");
    // A singular ask for one tab.
    mockProps = { dialog: "close-finished", ids: ["tb-done"], overlay: "ov-dialog" };
    assert.ok(texts(collectNodes(dialog.render(dcx))[0]).includes("Close 1 finished tab?"));
  }

  // 7b. Stale-index protection: click and Enter execute the rendered item tuple rather than re-indexing live items().
  {
    const cx = makeCx();
    const oneFinishedSpace = {
      ...space,
      tabs: [
        { id: "tb-done", name: "1", status: "done", active: false },
        { id: "tb-working", name: "2", status: "working", active: true },
      ],
    };
    mockSpaces = [oneFinishedSpace, otherSpace];
    mockProps = { tab: "tab", target: { id: "tb-working", space: space.id }, overlay: "ov-menu" };
    menu.at = 2;
    const tree = collectNodes(menu.render(cx));
    const cleanupRow = rowByLabel(tree, "Close 1 finished tab in this space");
    assert.equal(cleanupRow.elementId, "mi-2");

    // Before click/Enter dispatches, the finished tab turns working so live index 2 shifts to Close (tb-working).
    mockSpaces = [
      {
        ...space,
        tabs: [
          { id: "tb-done", name: "1", status: "working", active: false },
          { id: "tb-working", name: "2", status: "working", active: true },
        ],
      },
      otherSpace,
    ];
    runs.length = 0;
    overlays.length = 0;
    cleanupRow.props.on_click({}, cx);
    assert.deepEqual(runs, [], "stale click on vanished closeFinished row must not execute shifted tab.close");
    tree[0].props.on_key_down({ key: "enter" }, cx);
    assert.deepEqual(runs, [], "stale Enter on vanished closeFinished row must not execute shifted tab.close");

    // Same for >3 finished tabs turning working before click: no phantom confirmation dialog either.
    const fourFinished = {
      ...space,
      tabs: [
        { id: "tb-done", name: "1", status: "done", active: false },
        { id: "tb-working", name: "2", status: "working", active: true },
        { id: "tb-idle", name: "3", status: "idle", active: false },
        { id: "tb-done-2", name: "6", status: "done", active: false },
        { id: "tb-idle-2", name: "7", status: "idle", active: false },
      ],
    };
    mockSpaces = [fourFinished, otherSpace];
    const fourTree = collectNodes(menu.render(cx));
    const fourCleanup = rowByLabel(fourTree, "Close 4 finished tabs in this space");
    mockSpaces = [
      { ...fourFinished, tabs: fourFinished.tabs.map((tab) => ({ ...tab, status: "working" })) },
      otherSpace,
    ];
    runs.length = 0;
    overlays.length = 0;
    fourCleanup.props.on_click({}, cx);
    assert.deepEqual(runs, []);
    assert.deepEqual(overlays, [], "all finished tabs became working: no stale confirm dialog opens");

    // Sibling space menu: async checkout flips menu.git to "linked" between render and click/Enter.
    mockSpaces = [space, otherSpace];
    mockProps = { tab: "space", target: { id: space.id }, overlay: "ov-menu" };
    menu.git = null;
    menu.at = 1;
    const spaceTree = collectNodes(menu.render(cx));
    const copyNameRow = rowByLabel(spaceTree, "Copy space name");
    assert.equal(copyNameRow.elementId, "mi-1");
    menu.git = "linked";
    cx.clipboard.length = 0;
    overlays.length = 0;
    runs.length = 0;
    copyNameRow.props.on_click({}, cx);
    assert.deepEqual(cx.clipboard, ["herdr-mods"], "stale click runs rendered Copy space name, not shifted Remove worktree");
    assert.deepEqual(overlays, []);
    assert.deepEqual(runs, []);
    spaceTree[0].props.on_key_down({ key: "enter" }, cx);
    assert.deepEqual(cx.clipboard, ["herdr-mods", "herdr-mods"], "stale Enter runs rendered Copy space name");
    assert.deepEqual(overlays, []);
    menu.git = null;
    menu.at = 0;

    // Across-frame list shrink: cursor at the last row stays clamped in bounds on re-render.
    mockSpaces = [oneFinishedSpace, otherSpace];
    mockProps = { tab: "tab", target: { id: "tb-working", space: space.id }, overlay: "ov-menu" };
    menu.at = 0;
    collectNodes(menu.render(cx))[0].props.on_key_down({ key: "up" }, cx);
    assert.equal(menu.at, 3, "up from 0 highlights Close at index 3");
    mockSpaces = [
      {
        ...space,
        tabs: [
          { id: "tb-done", name: "1", status: "working", active: false },
          { id: "tb-working", name: "2", status: "working", active: true },
        ],
      },
      otherSpace,
    ];
    const shrunkTree = collectNodes(menu.render(cx));
    assert.equal(menu.at, 2, "cursor clamps to new last index when live list shrinks");
    const shrunkRows = shrunkTree.filter((n) => typeof n.elementId === "string" && n.elementId.startsWith("mi-"));
    assert.equal(shrunkRows.length, 3);
    assert.equal(shrunkRows[2].props.bg, "#333", "clamped last row (Close) stays highlighted");
    assert.equal("bg" in shrunkRows[0].props, false);
    assert.equal("bg" in shrunkRows[1].props, false);
    shrunkTree[0].props.on_key_down({ key: "down" }, cx);
    assert.equal(menu.at, 0, "down from clamped last row wraps to row 0 (Rename), not row 1");
    menu.at = 3;
    const shrunkEnterTree = collectNodes(menu.render(cx));
    assert.equal(menu.at, 2);
    runs.length = 0;
    shrunkEnterTree[0].props.on_key_down({ key: "enter" }, cx);
    assert.deepEqual(runs, [["tab.close", { id: "tb-working" }]], "Enter activates clamped Close row instead of silently no-oping");
    const savedItems = context.items;
    context.items = () => [];
    try {
      menu.render(cx);
      assert.equal(menu.at, 0, "cursor resets to 0 when list shrinks to empty");
    } finally {
      context.items = savedItems;
    }
    mockSpaces = [space, otherSpace];
    menu.at = 0;
  }

  // 8. The tab menu renders the cleanup item with its rule, icon and no shortcut hint.
  {
    const cx = makeCx();
    mockProps = { tab: "tab", target: { id: "tb-working", space: space.id }, overlay: "ov-menu" };
    const tree = collectNodes(menu.render(cx));
    const rows = tree.filter((n) => typeof n.elementId === "string" && n.elementId.startsWith("mi-"));
    assert.deepEqual(rows.map((r) => texts(r)[0]), ["Rename", "New tab", "Close 3 finished tabs in this space", "Close"]);
    const rules = tree.filter((n) => n.tag === "div" && n.props.h === 1 && "bg" in n.props);
    assert.equal(rules.length, 2, "a rule above the cleanup and above Close");
    assert.equal(rows[2]._children[0].props.src, "mods/workspace-chrome/circle-check.svg");
    assert.equal(texts(rows[2])[1], "", "no key is bound to the cleanup");
    assert.equal(texts(rows[3])[1], "Ctrl W");
  }

  // 9. The pane menu is unchanged (regression): a pane in a tab with a kept sub-agent.
  {
    mockTerminals = [{ address: "t7", parent: "t1" }, { address: "t1", name: "shell" }];
    mockPanes = [{ pane: "p1" }];
    const paneItems = plain(context.items({ tab: "pane", target: { pane: "p1", terminal: "t7" } }, null));
    assert.deepEqual(paneItems, [
      ["Rename", "pane.rename", { pane: "p1" }],
      ["Split right", "pane.split", { direction: "right", pane: "p1" }],
      ["Split down", "pane.split", { direction: "down", pane: "p1" }],
      ["Zoom", "pane.zoom", { pane: "p1" }],
      ["Send right-clicks to pane", "terminal.right_click", { terminal: "t7", to: "program" }],
      ["Send back to shell", "terminal.park", { terminal: "t7" }],
      ["Close pane", "pane.close", { pane: "p1" }],
    ]);
    mockTerminals = [];
    mockPanes = [{ pane: "p-working", tab: "tb-working", cwd: liveCwd, status: "working" }];
  }

  console.log("personal-menu checks passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
