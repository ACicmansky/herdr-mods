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

function stripPlainLocation(text) {
  const frag = parseFragment(text);
  if (frag.line !== null) return frag;
  const m = /:([1-9]\d*)(?::\d+|-([1-9]\d*))?$/.exec(frag.path);
  if (!m) return frag;
  const line = Number(m[1]);
  const end = m[2] === undefined || Number(m[2]) < line ? null : Number(m[2]);
  return { path: frag.path.slice(0, m.index), line, end };
}

function decodeUriPath(encoded) {
  try { return decodeURIComponent(encoded); } catch { return null; }
}

function joinPath(cwd, rel) {
  if (!cwd) return null;
  const unc = /^(\\\\[^\\]+\\[^\\]+)(?:\\(.*))?$/.exec(cwd);
  const drive = !unc && /^([A-Za-z]:)(?:[\\/](.*))?$/.exec(cwd);
  const root = unc ? unc[1] : drive ? drive[1] : cwd.startsWith("/") ? "" : null;
  if (root === null) return null;
  const sep = unc || (drive && cwd.includes("\\")) ? "\\" : "/";
  const base = unc ? (unc[2] ?? "") : drive ? (drive[2] ?? "") : cwd;
  const stack = [];
  for (const part of `${base}/${rel}`.split(/[\\/]/)) {
    if (!part || part === ".") continue;
    if (part === "..") stack.pop();
    else stack.push(part);
  }
  return `${root}${sep}${stack.join(sep)}`;
}

export function resolveTarget(link, source) {
  if (link?.path) return parseFragment(link.path).path || null;
  const raw = (link?.raw ?? "").trim();
  if (!raw) return null;
  if (/^file:\/\//i.test(raw)) {
    const base = raw.replace(/#.*$/, "");
    const wsl = /^file:\/\/(?:wsl\.localhost|wsl\$)\/[^/]+(\/.*)?$/i.exec(base);
    if (wsl) return decodeUriPath(wsl[1] ?? "/");
    const local = /^file:\/\/(?:localhost)?(\/.*)$/i.exec(base);
    if (!local) return null;
    const decoded = decodeUriPath(local[1]);
    return decoded ? decoded.replace(/^\/([A-Za-z]:\/)/, "$1") : null;
  }
  if (/^file:/i.test(raw)) return null;
  const plain = stripPlainLocation(raw).path;
  if (!plain || plain === "~" || plain.startsWith("~/") || plain.startsWith("~\\")) return null;
  if (plain.startsWith("/") || /^[A-Za-z]:[\\/]/.test(plain) || plain.startsWith("\\\\")) return plain;
  return joinPath(source?.cwd, plain);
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

const baseName = (path) => (path ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "";

// The editor's language for a file: its extension, under the names it goes by.
const ALIASES = { ts: "js", tsx: "js", jsx: "js", mjs: "js", cjs: "js", yml: "yaml", toml: "yaml", jsonc: "json", markdown: "md" };
export function languageFor(path) {
  const name = baseName(path).toLowerCase();
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 && dot < name.length - 1 ? name.slice(dot + 1) : "txt";
  return ALIASES[ext] ?? ext;
}

// Tabs showing a file, by [machine, path]: a link clicked again selects that tab
// and moves its highlight instead of opening another. Entries whose tab closed are dropped.
const OPEN = "file-viewer.open";
const JUMP = "file-viewer.jump";
const tabsNow = () => spaces().flatMap((s) => s.tabs ?? []);

export async function handleLink({ link, source }) {
  if (link?.kind !== "file") return "pass";
  const target = resolveTarget(link, source);
  if (!target) return "pass";
  const raw = (link.raw ?? "").trim();
  const found = /^file:/i.test(raw) ? parseFragment(raw) : stripPlainLocation(raw);
  const line = found.line ?? link.line ?? null;
  const end = found.end;
  const machine = source?.machine ?? null;
  let text;
  try {
    text = await readTextFile(target, { on: machine });
  } catch (error) {
    notify({ title: "Could not open file", body: error?.message ?? String(error), level: "warning" });
    return "pass";
  }
  if (text === null) {
    notify({ title: "Not found", body: link.raw, level: "warning" });
    return "pass";
  }
  const open = { ...(shared(OPEN) ?? {}) };
  const live = new Set(tabsNow().map((t) => t.id));
  const key = JSON.stringify([machine, target]);
  if (live.has(open[key])) {
    run("tab.select", { id: open[key] });
    const at = Math.max(Date.now(), (shared(JUMP)?.at ?? 0) + 1);
    setShared(JUMP, { machine, path: target, line, end, at });
    return "handled";
  }
  run("tab.new", { name: baseName(target) || target, space: source?.space, mod: "file-viewer", props: { path: target, line, end, machine } });
  setShared(JUMP, null); // the new tab takes its lines from its props; an earlier jump is not for it
  // The new tab is the one that wasn't there before (commands apply as they return).
  const made = tabsNow().find((t) => !live.has(t.id));
  if (made) {
    for (const [k, id] of Object.entries(open)) if (!live.has(id)) delete open[k];
    open[key] = made.id;
    setShared(OPEN, open);
  }
  return "handled";
}
