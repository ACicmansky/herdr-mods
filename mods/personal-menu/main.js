// Context menus (Herdr's items). Opened as a popup with
// props { tab: "pane" | "tab" | "space" | "global", target }, or as a dialog
// with props { dialog: "close-finished", count, ids } asking before a fleet cleanup.
// ↑/↓ move, Enter runs, Esc closes. An item is [label, command, args];
// a command "worktree" opens the worktree dialog instead, "closeFinished"
// closes the finished tabs (asking first above CONFIRM_ABOVE) and "copy" puts
// args.text on the clipboard.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { run, props, closeOverlay, openOverlay, theme, keys, window, terminals, spaces, panes, agents, themes, settings, exec } from "herdr";

// More finished tabs than this to close at once: the person confirms first.
export const CONFIRM_ABOVE = 3;
export const MENU_MAX_HEIGHT = 260;

// Where a space is now: its first terminal's live folder, else where it was made.
function place(s) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

// A space's checkout: "main" (a repo's own), "linked" (a worktree), or null.
async function checkout(folder, on) {
  const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: folder, on });
  const common = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: folder, on });
  if (top.code !== 0 || common.code !== 0) return null;
  return common.stdout.trim() === `${top.stdout.trim()}/.git` ? "main" : "linked";
}

// The tabs of a space whose agents are all done or idle; tabs with any live
// working or blocked pane/agent, or tabs without agents (null), are left alone.
export function finishedTabs(space, paneList = panes(), agentList = agents()) {
  const activeTabs = new Set();
  for (const p of paneList ?? []) {
    if (p?.tab && (p.status === "working" || p.status === "blocked")) activeTabs.add(p.tab);
  }
  for (const a of agentList ?? []) {
    if (a?.tab && (a.status === "working" || a.status === "blocked")) activeTabs.add(a.tab);
  }
  return ((space && space.tabs) || []).filter(
    (tab) => tab && (tab.status === "done" || tab.status === "idle") && !activeTabs.has(tab.id),
  );
}

function liveFinishedIds(ids) {
  const paneList = panes();
  const agentList = agents();
  const live = new Set(spaces().flatMap((s) => finishedTabs(s, paneList, agentList)).map((tab) => tab.id).filter(Boolean));
  return [...new Set(ids ?? [])].filter((id) => live.has(id));
}

export function closeFinishedLabel(count) {
  return `Close ${count} finished tab${count === 1 ? "" : "s"} in this space`;
}

// The theme in use: the half of the person's pair for the appearance now.
export function currentTheme(s = {}) {
  return (s.dark ? s.theme_dark : s.theme_light) ?? s.theme ?? null;
}

// Every theme `app.theme` takes, the current one marked with a dot (as shipped menus mark state).
export function themeItems(list, current) {
  return (list ?? []).map(({ name }) => [
    `${name === current ? "● " : ""}Theme: ${name.replace(/-/g, " ")}`,
    "app.theme",
    { name },
  ]);
}

export function items(p, git) {
  p = p ?? {};
  const tg = p.target ?? {};
  switch (p.tab) {
    case "pane": {
      // A kept sub-agent can go back under its parent, still running.
      const all = terminals();
      const term = all.find((t) => t.address === tg.terminal);
      const parent = term?.parent && all.find((t) => t.address === term.parent);
      // Once they go to the program, Shift+right-click still opens this menu.
      const toProgram = term?.labels?.["herdr.right-click"] === "program";
      // A terminal shown outside a tab (a layout terminal block, a window) has
      // no pane to split, zoom or close: its pane is the block's id.
      const inTab = panes().some((pane) => pane.pane === tg.pane);
      return [
        ...(inTab
          ? [
              ["Rename", "pane.rename", { pane: tg.pane }],
              ["Split right", "pane.split", { direction: "right", pane: tg.pane }],
              ["Split down", "pane.split", { direction: "down", pane: tg.pane }],
              ["Zoom", "pane.zoom", { pane: tg.pane }],
            ]
          : []),
        ...(term
          ? [
              toProgram
                ? ["Use Herdr right-click menu", "terminal.right_click", { terminal: term.address, to: "menu" }]
                : ["Send right-clicks to pane", "terminal.right_click", { terminal: term.address, to: "program" }],
            ]
          : []),
        ...(parent ? [[`Send back to ${parent.name || parent.address}`, "terminal.park", { terminal: term.address }]] : []),
        ...(inTab ? [["Close pane", "pane.close", { pane: tg.pane }]] : []),
      ];
    }
    case "tab": {
      const space = spaces().find((s) => s.id === tg.space) ?? spaces().find((s) => (s.tabs ?? []).some((c) => c.id === tg.id));
      const finished = finishedTabs(space);
      return [
        ["Rename", "tab.rename", { id: tg.id }],
        ["New tab", "tab.new", { space: tg.space }],
        ...(finished.length ? [[closeFinishedLabel(finished.length), "closeFinished", { ids: finished.map((c) => c.id) }]] : []),
        ["Close", "tab.close", { id: tg.id }],
      ];
    }
    case "space": {
      const space = spaces().find((s) => s.id === tg.id);
      const path = space && place(space);
      return [
        ["Rename", "space.rename", { id: tg.id }],
        ...(git === "linked" ? [["Remove worktree", "worktree", { space: tg.id, action: "remove" }]] : []),
        ...(space ? [["Copy space name", "copy", { text: space.name ?? "" }]] : []),
        ...(path ? [["Copy path", "copy", { text: path }]] : []),
        ["Close", "space.close", { id: tg.id }],
      ];
    }
    default:
      return [
        ["New space", "space.new", {}],
        ["Keybinds", "app.help", {}],
        ...themeItems(themes(), currentTheme(settings())),
      ];
  }
}

export function menuIcon(command, args) {
  const name = command === "closeFinished" ? "circle-check" : command === "copy" ? "layers" : command.endsWith(".close") ? "x" : command.endsWith(".rename") ? "square-pen" : command.endsWith(".new") ? "plus" : command === "worktree" ? "git-branch" : command === "app.help" ? "terminal" : command === "app.theme" ? "settings" : command === "pane.split" ? (args?.direction === "down" ? "panel-bottom" : "panel-right") : command === "pane.zoom" ? "square" : "terminal";
  return `mods/workspace-chrome/${name}.svg`;
}

// Whether a rule goes above an item: close items, bulk cleanup, the first copy item, app-wide items, and the first theme.
export function separatorBefore(item, prev) {
  if (!item || !prev) return false;
  const cmd = item[1];
  return cmd.endsWith(".close") || cmd === "app.help" || cmd === "closeFinished" || (cmd === "copy" && prev[1] !== "copy") || (cmd === "app.theme" && prev[1] !== "app.theme");
}

export function menuContentHeight(list) {
  const rows = list ?? [];
  let height = 10 + rows.length * 31;
  for (let i = 1; i < rows.length; i++) {
    if (separatorBefore(rows[i], rows[i - 1])) height += 9;
  }
  return height;
}

export function formatShortcut(keys, mac) {
  const labels = mac
    ? { control: "⌃", alt: "⌥", shift: "⇧", platform: "⌘", function: "Fn" }
    : { control: "Ctrl", alt: "Alt", shift: "⇧", platform: "Super", function: "Fn" };
  const modifier = new Map([
    ["ctrl", "control"], ["alt", "alt"], ["shift", "shift"], ["fn", "function"],
    ["cmd", "platform"], ["super", "platform"], ["win", "platform"],
    ["secondary", mac ? "platform" : "control"],
  ]);
  const keyLabels = new Map([...Object.entries(labels), ["escape", "Esc"], ["pageup", "Page Up"], ["pagedown", "Page Down"]]);
  const lowerAscii = text => text.replace(/[A-Z]/g, letter => letter.toLowerCase());

  return (keys ?? "").split(/\p{White_Space}+/u).filter(Boolean).map(stroke => {
    const parts = stroke.split("-");
    const held = new Set();
    let key;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const lower = lowerAscii(part);
      const mod = modifier.get(lower);
      if (mod) {
        held.add(mod);
      } else if (i === parts.length - 1) {
        if (/^[A-Z]$/.test(part)) held.add("shift");
        key = lower;
      } else if (parts[i + 1] === "" && stroke.endsWith("-")) {
        key = "-";
        break;
      } else if (parts[i + 1].length > 1 && parts[i + 1].startsWith(">")) {
        key = part;
        i++;
      } else {
        return stroke;
      }
    }
    // A modifier-only stroke presses the first held key in GPUI's priority order.
    if (key === undefined) {
      key = ["shift", "control", "alt", "platform", "function"].find(mod => held.has(mod));
      if (key === undefined) return stroke;
      held.delete(key);
    }
    const first = [...key][0] ?? "";
    const label = keyLabels.get(key) ?? first.toUpperCase() + key.slice(first.length);
    return [...Object.keys(labels).filter(mod => held.has(mod)).map(mod => labels[mod]), label].join(mac ? "" : " ");
  }).join(", ");
}

// The key bound to a command, for the hint on the right.
export function shortcut(name, args) {
  // `pane.split:right` binds pane.split with { direction: "right" }.
  const value = args && Object.values(args)[0];
  const k = keys().find((b) => b.section === "global" && (b.action === name || b.action === `${name}:${value}`));
  return formatShortcut(k?.keys, window()?.platform === "macos");
}

export default class Menu extends View {
  init(_props, cx) {
    this.at = 0;
    this.git = null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.scroll = ScrollHandle.new();
    const p = props();
    const space = p?.tab === "space" && spaces().find((s) => s.id === p.target?.id);
    const folder = space && place(space);
    if (folder)
      cx.spawn(async (cx) => {
        this.git = await checkout(folder, space.machine).catch(() => null);
        cx.notify();
      });
  }

  // Finished tabs go at once; more than CONFIRM_ABOVE and a dialog asks first.
  // (The shipped `confirm` runs a single command, and no Herdr command closes
  // several tabs, so the ask is this mod's own dialog copy.)
  closeFinished(ids) {
    const live = liveFinishedIds(ids);
    if (!live.length) return;
    if (live.length > CONFIRM_ABOVE) {
      openOverlay({ mod: "personal-menu", kind: "dialog", width: 440, height: 180, props: { dialog: "close-finished", count: live.length, ids: live } });
      return;
    }
    this.closeTabs(live);
  }

  closeTabs(ids) {
    // No `confirmed`: closing a space's last tab still asks, as Herdr does.
    for (const id of liveFinishedIds(ids)) {
      run("tab.close", { id });
    }
  }

  choose(it, cx) {
    if (!it) return;
    closeOverlay(props()?.overlay);
    if (it[1] === "worktree") openOverlay({ mod: "worktree", kind: "dialog", ...(it[2].action === "open" ? { width: 560, height: 480 } : { width: 440, height: 260 }), props: it[2] });
    else if (it[1] === "copy") cx.write_to_clipboard(it[2].text);
    else if (it[1] === "closeFinished") this.closeFinished(it[2].ids);
    else run(it[1], it[2]);
  }

  render(cx) {
    const t = theme();
    if (props()?.dialog) return this.renderDialog(t);
    const list = items(props(), this.git);
    this.at = list.length ? Math.min(this.at, list.length - 1) : 0;
    const overflows = menuContentHeight(list) > MENU_MAX_HEIGHT;
    return v_flex()
      .id("menu")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .when(overflows, (el) =>
        el.h(MENU_MAX_HEIGHT).overflow_y_scrollbar().when(Boolean(this.scroll), (s) => s.track_scroll(this.scroll)),
      )
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "escape") closeOverlay(props().overlay);
        else if (e.key === "enter") this.choose(list[this.at], cx);
        else if (e.key === "down" || e.key === "up") {
          if (!list.length) return; // a stale target: nothing to move over (and no NaN from % 0)
          this.at = e.key === "down" ? (this.at + 1) % list.length : (this.at + list.length - 1) % list.length;
          if (overflows) this.scroll?.scroll_to_item(this.at);
        } else return;
        cx.notify();
      })
      .children(
        list.map((it, i) =>
          v_flex()
            .flex_none()
            .when(separatorBefore(it, list[i - 1]), el => el.child(div().flex_none().mx(7).my(4).h(1).bg(t.border)))
            .child(h_flex()
            .id(`mi-${i}`)
            .h(31)
            .flex_none()
            .px(8)
            .gap(9)
            .rounded(7)
            .items_center()
            .justify_between()
            .text_color(t.foreground)
            .when(i === this.at, (el) => el.bg(t.selected))
            .hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => this.choose(it, cx))
            .child(svg(menuIcon(it[1], it[2])).size(14).flex_none().text_color(t.muted))
            .child(div().flex_1().min_w(0).truncate().tooltip(it[0]).child(it[0]))
            .child(div().flex_none().text_size(11).text_color(t.dim).child(shortcut(it[1], it[2])))),
        ),
      );
  }

  // Asks before closing many finished tabs at once (Enter confirms, Esc cancels).
  renderDialog(t) {
    const p = props() ?? {};
    const n = p.count ?? (p.ids ?? []).length;
    const button = (id, label, bg, fg, onClick) =>
      h_flex().id(id).h(32).px(14).items_center().rounded(8).border_1().border_color(id === "no" ? t.input : bg).bg(bg).text_color(fg).cursor_pointer().hover((s) => s.opacity(0.88)).on_click(onClick).child(label);
    const cancel = () => closeOverlay(p.overlay);
    return v_flex()
      .id("confirm")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "enter") { closeOverlay(p.overlay); this.closeTabs(p.ids); }
        else if (e.key === "escape") cancel();
        else return;
        cx.stop_propagation();
      })
      .size_full()
      .min_h(0)
      .p(18)
      .gap(12)
      .rounded(8)
      .bg(t.popover)
      .text_size(13)
      .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child(`Close ${n} finished ${n === 1 ? "tab" : "tabs"}?`)).child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().flex_1().min_h(0).text_color(t.muted).child(`Closes the ${n === 1 ? "tab" : "tabs"} in this space whose agents are all done or idle. Working or blocked tabs stay.`))
      .child(
        h_flex()
          .justify_end()
          .gap(8)
          .text_size(12)
          .child(button("no", "Cancel", t.raised, t.foreground, cancel))
          .child(button("yes", "Confirm", t.solid, t.solid_foreground, () => { closeOverlay(p.overlay); this.closeTabs(p.ids); })),
      );
  }
}
