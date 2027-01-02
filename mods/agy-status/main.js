import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spaces, agents, panes, terminals, focused, theme, run, window, keys, exec, shared, setShared, openOverlay, closeOverlay, props, appHome, checking, settings } from "herdr";
import * as fs from "fs/promises";
import { resolveActiveContext, detectWorkerContext, summarizeAgents, groupAgents, rosterText, workerBadgeLabel, barLayout, isNarrowBar } from "./worker.js";

function fmtCountdown(iso) {
  if (!iso) return "";
  const sec = Math.max(0, Math.floor((new Date(iso).getTime() - Date.now()) / 1000));
  if (sec <= 0) return "now";
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function fmtLocalReset(iso) {
  if (!iso) return "";
  const dt = new Date(iso);
  const diffH = (dt.getTime() - Date.now()) / 3600000;
  const hh = String(dt.getHours()).padStart(2, "0");
  const mm = String(dt.getMinutes()).padStart(2, "0");
  if (diffH < 24) return `${hh}:${mm}`;
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return `${days[dt.getDay()]} ${hh}:${mm}`;
}

function pctColor(t, pct) {
  if (pct <= 15) return t.blocked;
  if (pct <= 30) return t.working;
  return t.foreground;
}

function withAlpha(color, alphaHex) {
  if (typeof color === "string" && color.startsWith("#") && color.length >= 7) {
    return color.slice(0, 7) + alphaHex;
  }
  return color;
}

// The roster's dot for an agent status.
function statusColor(t, status) {
  if (status === "blocked") return t.blocked;
  if (status === "working") return t.working;
  if (status === "done") return t.done ?? t.ansi2;
  return t.idle ?? t.dim;
}

const ROSTER_MAX_HEIGHT = 420;

// An element id that keeps addresses such as "wsl/t4g" to safe characters.
function safeId(value) {
  return String(value ?? "").replace(/[^a-zA-Z0-9_-]/g, "_");
}

export default class AgyStatus extends View {
  init(_p, cx) {
    this.loading = false;
    this.width = null;
    this.narrow = false;
    if (props()?.popup || checking?.()) return;
    this.refresh(cx);
    cx.timer.every(120000, (cx) => this.refresh(cx));
    cx.timer.every(30000, (cx) => {
      const hasUsage = !shared("agy.missing") && Boolean(shared("agy.usage"));
      const hasWorkingAge = agents().some((a) => a.status === "working" && typeof a.since === "number" && Number.isFinite(a.since));
      if (hasUsage || hasWorkingAge) cx.notify();
    });
  }

  refresh(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.notify();
    cx.spawn(async (cx) => {
      // exec rejects when agy is not installed (remember so the pill can go); ignore timeouts so cached quota stays.
      let r = null;
      let timedOut = false;
      try {
        r = await exec("agy", ["-p", "/usage", "--output-format", "json"], { timeout: 25000 });
      } catch (err) {
        timedOut = /timed?\s*out/i.test(`${err?.message ?? ""} ${err?.code ?? ""} ${String(err ?? "")}`);
      }
      if (!timedOut) {
        const missing = r === null;
        if (missing !== Boolean(shared("agy.missing"))) setShared("agy.missing", missing);
      }
      if (r) {
        try {
          const line = r.code === 0 && r.stdout ? r.stdout.trim().split("\n").find((l) => l.startsWith("{")) : null;
          const groups = line ? JSON.parse(line)?.command?.data?.groups : null;
          if (Array.isArray(groups)) {
            const payload = { updated_at: Date.now(), groups };
            setShared("agy.usage", payload);
            try {
              await fs.mkdir(`${appHome()}/data`, { recursive: true });
              await fs.writeFile(`${appHome()}/data/agy-quota.json`, JSON.stringify(payload, null, 2));
            } catch {}
          }
        } catch {}
      }
      this.loading = false;
      cx.notify();
    });
  }

  hint() {
    const mac = window()?.platform === "macos";
    const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
    const b = keys().find((k) => k.section === "global" && k.action === "app.palette");
    const parts = b && b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b?.keys.split("-");
    const key = parts && parts.map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("");
    return key ? `${key}  commands` : "commands";
  }

  renderPopup(t, cx) {
    const data = shared("agy.usage");
    const groups = data?.groups ?? [];
    return v_flex().size_full().p(12).gap(10).bg(t.popover).text_size(12).text_color(t.foreground)
      .child(
        h_flex().items_center().justify_between()
          .child(
            h_flex().gap(7).items_center()
              .child(image("icons/antigravity.svg").w(14).h(14))
              .child(div().font_semibold().text_size(12.5).child("Antigravity Limits & Resets"))
          )
          .child(
            div().id("agy-refresh").px(7).py(2).rounded(5).bg(t.surface).border(1).border_color(t.border)
              .text_size(11).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click((_e, cx) => this.refresh(cx))
              .child(this.loading ? "Refreshing…" : "Refresh")
          )
      )
      .when(groups.length === 0, (el) =>
        el.child(div().py(16).text_color(t.dim).child(this.loading ? "Fetching live quota from agy…" : "No quota data yet. Click Refresh."))
      )
      .children(
        groups.map((g) =>
          v_flex().gap(6).p(8).rounded(7).bg(t.surface).border(1).border_color(t.border)
            .child(div().font_semibold().text_size(11.5).text_color(t.muted).child(g.name))
            .children(
              (g.buckets ?? []).map((b) => {
                const pct = Math.round((b.remaining_fraction ?? 0) * 100);
                const col = pctColor(t, pct);
                const cd = fmtCountdown(b.reset_time);
                const at = fmtLocalReset(b.reset_time);
                const barW = Math.max(4, Math.round((pct / 100) * 290));
                return v_flex().gap(3)
                  .child(
                    h_flex().items_center().justify_between().text_size(11.5)
                      .child(div().text_color(t.foreground).child(b.name.replace(" Remaining", "")))
                      .child(
                        h_flex().gap(6).items_center()
                          .child(div().font_semibold().text_color(col).child(`${pct}%`))
                          .when(Boolean(cd), (el) => el.child(div().text_size(10.8).text_color(t.dim).child(`resets in ${cd} (${at})`)))
                      )
                  )
                  .child(
                    div().w(290).h(5).rounded(3).bg(t.border)
                      .child(div().w(barW).h(5).rounded(3).bg(pct <= 15 ? t.blocked : pct <= 30 ? t.working : t.accent))
                  );
              })
            )
        )
      );
  }

  // One agent in the roster: status dot, task, age; a click focuses it.
  rosterRow(t, row) {
    const a = row.agent;
    return h_flex().id(`roster-${safeId(a.address)}`).h(26).flex_none().px(8).gap(8).items_center().rounded(6).cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .tooltip(`Focus ${row.task || a.address}`)
      .on_click((_e, _cx) => {
        if (props()?.overlay) closeOverlay(props().overlay);
        run("agent.focus", { terminal: a.address });
      })
      .child(div().size(7).rounded(4).flex_none().bg(statusColor(t, a.status)))
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(row.task || a.address))
      .child(div().flex_none().text_size(10.8).text_color(t.dim).child(row.age));
  }

  // The fleet at a glance: needs you, working, done, idle; click a row to focus it.
  renderRoster(t, _cx) {
    const groups = groupAgents(agents(), terminals());
    const summary = summarizeAgents(agents(), terminals());
    const rowCount = groups.reduce((n, g) => n + g.rows.length, 0);
    const height = Math.min(ROSTER_MAX_HEIGHT, 84 + (groups.length === 0 ? 52 : groups.length * 28 + rowCount * 26));
    return v_flex().w_full().h(height).min_h(0).bg(t.popover).text_size(12).text_color(t.foreground)
      .child(
        h_flex().flex_none().items_center().justify_between().px(12).pt(10).pb(6)
          .child(
            h_flex().gap(7).items_center()
              .child(div().size(7).rounded(4).flex_none().bg(summary.needs > 0 ? t.blocked : t.dim))
              .child(div().font_semibold().text_size(12.5).child(`Agents · ${summary.total}`))
          )
          .child(div().flex_none().text_size(11).text_color(t.dim).child(`${summary.needs} needs you · ${summary.working} working`))
      )
      .child(
        v_flex().id("roster-list").flex_1().min_h(0).px(6).pb(6).overflow_y_scrollbar()
          .when(groups.length === 0, (el) => el.child(div().flex_none().px(8).py(16).text_color(t.dim).child("No agents right now.")))
          .children(
            groups.flatMap((g) => [
              div().flex_none().px(8).pt(8).pb(2).text_size(10.5).font_semibold().text_color(t.muted).child(`${g.label} · ${g.rows.length}`),
              ...g.rows.map((row) => this.rosterRow(t, row)),
            ])
          )
      )
      .child(
        h_flex().flex_none().items_center().justify_between().px(12).py(8).border_t(1).border_color(t.border)
          .child(div().text_size(11).text_color(t.dim).child("Click an agent to focus it"))
          .child(
            div().id("roster-copy").flex_none().px(7).py(2).rounded(5).bg(t.surface).border(1).border_color(t.border)
              .text_size(11).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click((_e, cx) => cx.write_to_clipboard(rosterText(groupAgents(agents(), terminals()))))
              .child("Copy roster")
          )
      );
  }

  render(cx) {
    const t = theme();
    const p = props();
    if (p?.popup === "roster") return this.renderRoster(t, cx);
    if (p?.popup) return this.renderPopup(t, cx);
    const spaceList = spaces();
    const list = agents();
    const paneList = panes();
    const terminalList = terminals();
    const currentFocus = focused();
    const activeCtx = resolveActiveContext({
      spaces: spaceList,
      panes: paneList,
      agents: list,
      terminals: terminalList,
      focused: currentFocus,
    });
    const space = activeCtx.space ?? spaceList.find((s) => s.active);
    const workerState = detectWorkerContext(activeCtx);
    const warnColor = t.working ?? t.ansi3 ?? "#e5c07b";
    const workerTooltip = workerState.taskName
      ? `Firstmate worker (${workerState.taskName}) — do not type chat replies here; reply in Firstmate`
      : "Firstmate worker pane — do not type chat replies here; reply in Firstmate";
    const summary = summarizeAgents(list, terminalList);
    const narrow = isNarrowBar(this.width, settings?.()?.zoom);
    this.narrow = narrow;
    const layout = barLayout({ narrow, branch: space?.branch, isWorker: workerState.isWorker, taskName: workerState.taskName });
    const missing = Boolean(shared("agy.missing"));

    const label = (icon, text) => h_flex().gap(6).items_center().min_w(0).max_w(160)
      .child(svg(`mods/workspace-chrome/${icon}.svg`).size(13).flex_none())
      .child(div().min_w(0).truncate().child(text));

    const data = shared("agy.usage");
    const buckets = (data?.groups ?? []).flatMap((g) => g.buckets ?? []);
    const b5h = buckets.find((b) => b.id === "gemini-5h");
    const bWk = buckets.find((b) => b.id === "gemini-weekly");
    const bArgon = buckets.find((b) => b.id?.includes("argon"));
    const quota = [
      b5h && { label: "5h", b: b5h },
      bWk && { label: "Wk", b: bWk },
      bArgon && { label: "Argon", b: bArgon },
    ].filter(Boolean);

    // The agents segment opens the roster; "needs you" jumps straight to the first blocked agent.
    const agentsSegment = h_flex().id("agents").gap(6).items_center().min_w(0).max_w(260).cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .tooltip(`Agents: ${summary.total} total · ${summary.needs} needs you · ${summary.working} working. Click for the roster.`)
      .on_click(() => openOverlay({ mod: "agy-status", kind: "popup", width: 360, height: ROSTER_MAX_HEIGHT, props: { popup: "roster" } }))
      .child(div().size(6).rounded(3).flex_none().bg(summary.needs > 0 ? t.blocked : t.dim))
      .child(div().min_w(0).truncate().child(`${summary.total} agents`))
      .when(summary.needs > 0, (el) =>
        el.child(
          div().id("needs-jump").min_w(0).truncate().text_color(t.blocked)
            .hover((s) => s.underline())
            .tooltip(`Focus ${summary.firstBlockedTask || summary.firstBlocked || "the first blocked agent"}`)
            .on_click((_e, cx) => {
              cx.stop_propagation();
              if (summary.firstBlocked) run("agent.focus", { terminal: summary.firstBlocked });
            })
            .child(`· ${summary.needs} needs you`)
        )
      )
      .when(summary.working > 0, (el) =>
        el.child(
          div().min_w(0).truncate()
            .child(`· ${summary.working} working${layout.showWorkingAge && summary.oldestWorkingAge ? ` (${summary.oldestWorkingAge})` : ""}`)
        )
      );

    const workerBadge = h_flex().id("fm-worker-badge").h(20).px(8).gap(6).items_center().min_w(0).max_w(280).rounded(5)
      .bg(withAlpha(warnColor, "26")).border(1).border_color(warnColor)
      .tooltip(workerTooltip)
      .child(div().size(7).rounded(4).flex_none().bg(warnColor))
      .child(div().min_w(0).truncate().font_semibold().text_size(11).text_color(warnColor).child(workerBadgeLabel(workerState.taskName)));

    // The pill keeps its full width so every bucket's reset countdown stays whole; the shrinkable
    // items on the left and the flex_1 spacer absorb a tight bar instead.
    const limitsPill = h_flex().id("agy-limits").gap(8).px(8).h(22).rounded(5).items_center().flex_none().cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .tooltip("Click for Antigravity limits & reset times")
      .on_click(() => openOverlay({ mod: "agy-status", kind: "popup", width: 340, height: 310, props: { popup: true } }))
      .child(image("icons/antigravity.svg").w(13).h(13).flex_none())
      .when(quota.length === 0, (el) => el.child(div().flex_none().text_color(t.dim).child(this.loading ? "AGY…" : "AGY limits")))
      .children(
        quota.map(({ label: lbl, b }, i) => {
          const pct = Math.round((b.remaining_fraction ?? 0) * 100);
          const cd = layout.showCountdown ? fmtCountdown(b.reset_time) : "";
          return h_flex().gap(4).items_center().flex_none()
            .when(i > 0, (el) => el.child(div().flex_none().text_color(t.dim).child("·")))
            .child(div().flex_none().text_color(t.muted).child(`${lbl}:`))
            .child(div().flex_none().font_medium().text_color(pctColor(t, pct)).child(`${pct}%`))
            .when(Boolean(cd), (el) => el.child(div().flex_none().text_size(10.8).text_color(t.dim).child(`(${cd})`)));
        })
      );

    return h_flex().size_full().min_w(0).px(12).gap(12).items_center().bg(t.chrome).border_t(1).border_color(t.border).text_size(11.8).text_color(t.muted)
      .on_size_change(({ width }, cx) => {
        this.width = width;
        const nextNarrow = isNarrowBar(width, settings?.()?.zoom);
        if (nextNarrow === this.narrow) return;
        this.narrow = nextNarrow;
        cx.notify();
      })
      .child(label(space?.machine ? "server" : "monitor", space?.machine ?? "This computer"))
      .when(layout.showBranch, (el) =>
        el.child(
          h_flex().id("status-branch").gap(6).items_center().min_w(0).max_w(180).tooltip(space.branch)
            .child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none())
            .child(div().min_w(0).truncate().child(space.branch))
        )
      )
      .child(agentsSegment)
      .when(workerState.isWorker, (el) => el.child(workerBadge))
      .child(div().flex_1().min_w(0))
      .when(!missing, (el) => el.child(limitsPill))
      .when(layout.showPaletteHint, (el) =>
        el.child(div().id("palette").flex_none().text_color(t.dim).cursor_pointer().on_click(() => run("app.palette")).child(this.hint()))
      );
  }
}
