// Terminal file links (file:///…/a.rs#L161-L200, src/a.rs:12) open in a read-only
// viewer tab (main.js) at the lines the link names. A handler starts without a
// view and shares `shared` with the viewers; it answers within 30 seconds.
import { readTextFile, run, shared, setShared, notify, spaces } from "herdr";

// `#L10`, `#L10-L20` or `#L10-20` at the end of a link: the lines it names
// (1-based; `end` inclusive, null for one line) and the text before it. Only at
// the end, so a name that merely contains "#L1" keeps its own.
export function parseFragment(text) {
  const value = text ?? "";
  const m = /#L(\d+)(?:-L?(\d+))?$/i.exec(value);
  if (!m) return { path: value, line: null, end: null };
  const line = Number(m[1]);
  const end = m[2] === undefined || Number(m[2]) < line ? null : Number(m[2]);
  return { path: value.slice(0, m.index), line, end };
}

// Where lines `line`..`end` of `text` are, as UTF-16 offsets (what the editor
// and TextView take): the start of `line` to the end of `end`, its line break
// included, so a whole line shows selected. Lines past the end mean the last one.
export function lineRangeToOffsets(text, line, end = line) {
  if (!line) return null;
  const lines = text.split("\n");
  const count = Math.max(1, lines.length - (text.endsWith("\n") ? 1 : 0)); // a final break ends the last line, it doesn't start one
  const first = Math.min(Math.max(1, line), count);
  const last = Math.min(Math.max(first, end ?? first), count);
  let start = 0;
  for (let i = 1; i < first; i++) start += lines[i - 1].length + 1;
  let at = start;
  for (let i = first; i <= last; i++) at += lines[i - 1].length + 1;
  return { start, end: Math.min(at, text.length) };
}

// The editor's language for a file: its extension, under the names it goes by.
const ALIASES = { ts: "js", tsx: "js", jsx: "js", mjs: "js", cjs: "js", yml: "yaml", toml: "yaml", jsonc: "json", markdown: "md" };
export function languageFor(path) {
  const name = (path ?? "").toLowerCase();
  const ext = name.includes(".") ? name.split(".").pop() : "txt";
  return ALIASES[ext] ?? ext;
}

// Tabs showing a file, by path: a link clicked again selects that tab and moves
// its highlight instead of opening another. Entries whose tab closed are dropped.
const OPEN = "file-viewer.open";
const JUMP = "file-viewer.jump";
const tabsNow = () => spaces().flatMap((s) => s.tabs ?? []);

export async function handleLink({ link, source }) {
  if (link?.kind !== "file") return "pass";
  // Herdr hands over a Linux path for WSL files and a null for remote or unresolved ones.
  const target = parseFragment(link.path ?? "").path;
  const found = parseFragment(link.raw ?? "");
  const line = found.line ?? link.line ?? null;
  const end = found.end;
  const text = target ? await readTextFile(target, { on: source?.machine }) : null;
  if (text === null) {
    notify({ title: "Not found", body: link.raw, level: "warning" });
    return "pass";
  }
  const open = shared(OPEN) ?? {};
  const live = new Set(tabsNow().map((t) => t.id));
  if (live.has(open[target])) {
    run("tab.select", { id: open[target] });
    setShared(JUMP, { path: target, line, end, at: Date.now() });
    return "handled";
  }
  run("tab.new", { name: target.split("/").pop(), space: source?.space, mod: "file-viewer", props: { path: target, line, end, machine: source?.machine ?? null } });
  setShared(JUMP, null); // the new tab takes its lines from its props; an earlier jump is not for it
  // The new tab is the one that wasn't there before (commands apply as they return).
  const made = tabsNow().find((t) => !live.has(t.id));
  if (made) {
    for (const [path, id] of Object.entries(open)) if (!live.has(id)) delete open[path];
    open[target] = made.id;
    setShared(OPEN, open);
  }
  return "handled";
}
