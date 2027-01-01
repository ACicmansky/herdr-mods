// Read-only file viewer tab, opened by link.js: code and text with line numbers,
// Markdown rendered, the lines a link named selected and brought into view.
import { View, div } from "gpui-kit";
import { h_flex, v_flex, Editor, EditorState, TextView } from "gpui-base";
import { theme, props, shared, settings, readTextFile, checking } from "herdr";
import { lineRangeToOffsets, languageFor } from "./link.js";

// Longer files show their start; the editor stays quick below this.
const LIMIT = 400000;
// Theme colors by syntax class, so both light and dark themes read well.
const SYNTAX = { keyword: "ansi5", string: "ansi2", comment: "dim", function: "ansi4", type: "ansi3", number: "ansi1", constant: "ansi6" };

export default class Viewer extends View {
  init(_props, cx) {
    this.path = null;
    this.machine = null;
    this.line = null;
    this.end = null;
    this.markdown = false;
    this.text = "";
    this.code = null;
    this.error = null;
    this.copied = false;
    this.jumpAt = null;
    this.showed = null;
    if (checking?.()) { this.set(""); return; } // a check only renders: a read here would leave a task behind
    this.load(cx);
  }

  // What to show comes from props(): given with tab.new, or a moment after init on a cold restart.
  load(cx) {
    const { path, line = null, end = null, machine = null } = props() ?? {};
    if (!path || (path === this.path && machine === this.machine)) return;
    this.path = path;
    this.machine = machine;
    this.line = line;
    this.end = end;
    this.markdown = languageFor(path) === "md";
    this.text = "";
    this.code?.release();
    this.code = null;
    this.error = null;
    this.copied = false;
    this.showed = null;
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(path, { on: machine });
        if (this.path !== path || this.machine !== machine) return;
        if (text === null) this.error = "Not found";
        else if (text.includes("\0")) this.error = "Binary file · no text preview";
        else this.set(text);
      } catch (error) {
        if (this.path !== path || this.machine !== machine) return;
        this.error = error.message ?? String(error);
      }
      cx.notify();
    });
  }

  set(text) {
    this.text = text.length > LIMIT ? text.slice(0, LIMIT) + "\n… (file truncated)" : text;
    if (this.markdown) return;
    const t = theme();
    const syntax = Object.fromEntries(Object.entries(SYNTAX).map(([kind, color]) => [kind, t[color]]));
    this.code = EditorState.new({ language: languageFor(this.path), value: this.text, readonly: true, syntax });
  }

  render(cx) {
    const t = theme();
    const wanted = props();
    if (wanted?.path && (wanted.path !== this.path || (wanted.machine ?? null) !== this.machine)) this.load(cx);
    // A link clicked again (link.js) moves the highlight in the tab already showing the file.
    const jump = shared("file-viewer.jump");
    if (this.path && jump?.path === this.path && (jump.machine ?? null) === (this.machine ?? null) && jump.at !== this.jumpAt) {
      this.jumpAt = jump.at;
      this.line = jump.line;
      this.end = jump.end;
      this.showed = null;
    }
    const range = this.line ? lineRangeToOffsets(this.text, this.line, this.end) : null;
    if (this.code && range && this.showed !== `${range.start}:${range.end}`) {
      this.code.set_selected_range(range); // the editor brings a settled selection into view
      this.showed = `${range.start}:${range.end}`;
    }
    const font = settings();
    const body = this.error
      ? div().p(12).text_color(t.blocked).child(this.error)
      : this.markdown
        ? TextView.markdown("file-viewer", this.text).flex_1().min_h(0)
          .when(range, (el) => el.highlight_range(range.start, range.end, t.selected))
        : this.code
          ? Editor.new(this.code).font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0)
          : div().p(12).text_color(t.dim).child("Loading…");
    const range_ = this.end && this.end !== this.line ? `${this.line}-${this.end}` : this.line;
    return v_flex().size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13)
      .child(h_flex().h(32).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().min_w(0).truncate().tooltip(this.path ?? "").text_color(t.muted).child(this.path ?? "No file"))
        .when(Boolean(this.line), (el) => el.child(div().flex_none().text_color(t.dim).child(`:${range_}`)))
        .when(Boolean(this.path), (el) => el.child(div().id("file-viewer-copy").px(6).py(3).rounded(5).text_size(11.5)
          .text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { cx.write_to_clipboard(this.path); this.copied = true; cx.notify(); })
          .child(this.copied ? "Copied" : "Copy path"))))
      .child(body);
  }
}
