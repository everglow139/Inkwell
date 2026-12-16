import { EditorView, keymap, lineNumbers, placeholder } from "@codemirror/view";
import { EditorState, Compartment, Text } from "@codemirror/state";
import {
  history,
  defaultKeymap,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import {
  syntaxHighlighting,
  defaultHighlightStyle,
  syntaxTree,
} from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { search, searchKeymap } from "@codemirror/search";
import {
  markdownDecorationsPlugin,
  mergeExtensions,
} from "@latentic/live-markdown-core";
import {
  builtInModules,
  editingSurface,
  documentFacets,
  hostSeams,
} from "@latentic/live-markdown-core/editorSurface";
import { drawnCaret } from "@latentic/live-markdown-core/codemirror/caretLayer";
import { mathPlugin } from "@latentic/live-markdown-core/codemirror/math/mathPlugin";
import { latexCompletion, editableMath } from "./latex";
import { imageURL, desktop, write, type Entry } from "../workspace/files";
export type Mode = "live" | "source" | "read";
type Heading = { level: number; label: string; pos: number };
const modes = new Compartment();
const rich = mergeExtensions(builtInModules());
const commonSearch = [
  search({ top: true }),
  keymap.of(searchKeymap),
  EditorState.phrases.of({
    Find: "查找",
    Replace: "替换",
    next: "下一处",
    previous: "上一处",
    all: "全部",
    "match case": "区分大小写",
    "by word": "全词",
    regexp: "正则",
    replace: "替换",
    "replace all": "全部替换",
    close: "关闭",
    "current match": "当前匹配",
    "replaced $ matches": "替换了 $ 处",
  }),
];
function surface(mode: Mode) {
  if (mode === "source")
    return [
      latexCompletion,
      markdown({ base: markdownLanguage }),
      syntaxHighlighting(defaultHighlightStyle),
      lineNumbers(),
      history(),
      keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
      EditorView.lineWrapping,
    ];
  return [
    mode === "live" ? latexCompletion : [],
    // 与源码模式共用系统原生光标，保留独立的选区绘制层。
    editingSurface(rich.grammar).filter(
      (extension) => extension !== drawnCaret,
    ),
    markdownDecorationsPlugin,
    mode === "live"
      ? rich.extensions.map((ext) => (ext === mathPlugin ? editableMath : ext))
      : rich.extensions,
    mode === "read"
      ? [
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          EditorState.changeFilter.of((tr) => !tr.docChanged),
        ]
      : [],
  ];
}

export class Note {
  view: EditorView;
  mode: Mode = "live";
  key: string = crypto.randomUUID();
  dirty = false;
  busy = false;
  error = "";
  conflict = false;
  words = 0;
  headings: Heading[] = [];
  timer?: number;
  analysis?: number;
  scroll = 0;
  bom: string;
  eol: string;
  baseline: string;
  private savedDoc: Text = Text.empty;
  constructor(
    public file: Entry | null,
    public name: string,
    raw: string,
    private changed: () => void,
    private report: (msg: string) => void,
  ) {
    this.bom = raw.startsWith("\uFEFF") ? "\uFEFF" : "";
    this.eol = raw.match(/\r\n|\n|\r/)?.[0] ?? "\n";
    this.baseline = raw;
    this.view = new EditorView({
      state: EditorState.create({
        doc: raw.slice(this.bom.length).replace(/\r\n?/g, "\n"),
        extensions: [
          history(),
          commonSearch,
          placeholder("从这里开始写作…"),
          documentFacets({}, file?.path),
          hostSeams(() => ({
            resolveImageSrc: (src) => imageURL(this.file, src),
            onOpenExternalUrl: () =>
              report("外部链接已禁用，可在源码模式复制地址"),
          })),
          modes.of(surface(this.mode)),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) {
              this.dirty = !u.state.doc.eq(this.savedDoc);
              if (!this.dirty) {
                this.error = "";
                this.backup();
              }
              clearTimeout(this.analysis);
              this.analysis = window.setTimeout(() => {
                this.analyze();
                this.backup();
                changed();
              }, 180);
              this.schedule();
            }
            if (u.docChanged || u.selectionSet) changed();
          }),
        ],
      }),
    });
    if (file) this.savedDoc = this.view.state.doc;
    this.dirty = !this.savedDoc.eq(this.view.state.doc);
    this.analyze();
  }
  get text() {
    return this.bom + this.view.state.doc.sliceString(0, undefined, this.eol);
  }
  analyze() {
    const state = this.view.state;
    const text = state.doc.toString().replace(/!\[[^\]]*\]\([^)]*\)/g, "");
    this.words =
      text.match(
        /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[a-zA-Z\d]+/gu,
      )?.length ?? 0;
    this.headings = [];
    syntaxTree(state).iterate({
      enter: (n) => {
        if (/^ATXHeading[1-6]$/.test(n.name)) {
          const label = state.doc
            .lineAt(n.from)
            .text.replace(/^\s*#+\s*/, "")
            .replace(/\s+#+\s*$/, "");
          this.headings.push({
            level: Number(n.name.slice(-1)),
            label,
            pos: n.from,
          });
        }
      },
    });
  }
  backup() {
    try {
      if (this.dirty)
        localStorage.setItem(
          "draft:" + this.key,
          JSON.stringify({ name: this.name, text: this.text }),
        );
      else localStorage.removeItem("draft:" + this.key);
    } catch {
      this.report("草稿存储空间不足，请及时手动保存");
    }
  }
  paused = false;
  pauseAutosave(paused: boolean) {
    this.paused = paused;
    if (paused) clearTimeout(this.timer);
    else if (this.dirty) this.schedule();
  }
  schedule() {
    clearTimeout(this.timer);
    if (
      desktop &&
      this.dirty &&
      !this.paused &&
      this.file &&
      !this.conflict &&
      !this.error
    )
      this.timer = window.setTimeout(() => void this.save(), 1400);
  }
  async save(as = false) {
    if (this.busy) return false;
    if (this.view.composing) {
      this.schedule();
      return false;
    }
    clearTimeout(this.timer);
    this.busy = true;
    this.changed();
    const snapshot = this.view.state.doc;
    const text =
      snapshot.toString() ===
      this.baseline.slice(this.bom.length).replace(/\r\n?/g, "\n")
        ? this.baseline
        : this.text;
    try {
      const file = await write(
        as ? null : this.file,
        this.name,
        text,
        this.baseline,
      );
      if (!file) return false;
      this.file = file;
      this.name = file.name;
      this.baseline = text;
      this.savedDoc = snapshot;
      clearTimeout(this.timer);
      this.conflict = false;
      this.error = "";
      this.dirty = !snapshot.eq(this.view.state.doc);
      this.backup();
      if (this.dirty) this.schedule();
      return !this.dirty;
    } catch (e) {
      this.error = String(e);
      this.backup();
      return false;
    } finally {
      this.busy = false;
      this.changed();
    }
  }
  restore({
    mode,
    anchor,
    head,
    scroll,
  }: {
    mode: Mode;
    anchor: number;
    head: number;
    scroll: number;
  }) {
    const limit = (p: number) =>
      Math.max(0, Math.min(p, this.view.state.doc.length));
    this.mode = mode === "read" || mode === "source" ? mode : "live";
    this.view.dispatch({
      selection: { anchor: limit(anchor), head: limit(head) },
      effects: modes.reconfigure(surface(this.mode)),
    });
    this.scroll = scroll;
    this.analyze();
  }
  switchMode(mode: Mode) {
    if (mode === this.mode) return;
    const view = this.view,
      anchor = view.state.selection.main.head;
    const pos = view.lineBlockAtHeight(view.scrollDOM.scrollTop).from;
    const offset = view.scrollDOM.scrollTop - view.lineBlockAt(pos).top;
    this.mode = mode;
    view.dispatch({ effects: modes.reconfigure(surface(mode)) });
    this.analyze();
    view.requestMeasure({
      read: (v) => v.lineBlockAt(Math.min(v.state.doc.length, pos)).top,
      write: (top) => {
        view.scrollDOM.scrollTop = top + offset;
      },
    });
    if (mode !== "read" && anchor <= view.state.doc.length) view.focus();
    this.changed();
  }
  dispose() {
    clearTimeout(this.timer);
    clearTimeout(this.analysis);
    this.view.destroy();
    localStorage.removeItem("draft:" + this.key);
  }
}
