import { Note } from "../editor/editor";
import { desktop, list, pick, read, samples, type Entry } from "./files";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { loadSession, saveSession } from "./session";
class Workspace {
  tabs: Note[] = [];
  current?: Note;
  root?: Entry;
  folders = new Map<number, Entry[]>();
  expanded = new Set<number>();
  message = "";
  render = () => {};
  private ready = false;
  private timer?: number;
  private exitTab?: Note;
  private closing = false;
  private discarded = new Set<Note>();
  private resumeEditing() {
    this.exitTab = undefined;
    this.discarded.clear();
    this.tabs.forEach((t) => t.pauseAutosave(false));
  }
  notify = () => {
    if (!this.ready) return;
    this.render();
    this.schedule();
  };
  schedule = () => {
    if (!this.ready || this.closing || this.exitTab) return;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.checkpoint(), 300);
  };
  private async checkpoint() {
    clearTimeout(this.timer);
    if (!this.ready || !this.current) return;
    try {
      await saveSession(
        this.root,
        this.tabs,
        this.exitTab?.key ?? this.current.key,
      );
    } catch {
      this.message = "无法保存工作区，下次启动可能无法恢复当前位置";
      this.render();
    }
  }
  messageTimer?: number;
  serial = 0;
  prompt?: { note: Note; exit: boolean };
  report = (message: string) => {
    this.message = message;
    this.notify();
    clearTimeout(this.messageTimer);
    this.messageTimer = window.setTimeout(() => {
      this.message = "";
      this.notify();
    }, 4000);
  };
  async run(fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch (e) {
      this.report(String(e));
    }
  }
  add(file: Entry | null, name: string, text: string) {
    const note = new Note(file, name, text, () => this.notify(), this.report);
    this.tabs.push(note);
    this.select(note);
    return note;
  }
  select(note: Note) {
    this.current = note;
    this.notify();
  }
  create() {
    this.add(null, "未命名 " + ++this.serial + ".md", "");
  }
  async start() {
    const drafts = new Map<string, { name: string; text: string }>();
    const warnings: string[] = [];
    for (const key of Object.keys(localStorage).filter((k) =>
      k.startsWith("draft:"),
    )) {
      try {
        const draft = JSON.parse(localStorage.getItem(key)!);
        if (typeof draft.name !== "string" || typeof draft.text !== "string")
          throw Error();
        drafts.set(key.slice(6), draft);
      } catch {
        warnings.push("有一份草稿无法读取");
      }
    }
    const recovered = drafts.size;
    try {
      const state = await loadSession();
      if (!state) {
        const root = await samples();
        await this.setRoot(root);
        const first = this.folders
          .get(root.id)
          ?.find((f) => f.name === "湖畔手记.md");
        if (first) await this.open(first);
      } else {
        if ("root" in state.paths) {
          try {
            if (!state.paths.root) throw Error();
            await this.setRoot(state.paths.root);
          } catch {
            warnings.push("上次的文件夹无法打开");
          }
        }
        for (const tab of state.tabs) {
          try {
            const draft = drafts.get(tab.key);
            const file = draft ? null : (state.paths[tab.key] ?? null);
            if (!draft && tab.key in state.paths && !file) throw Error();
            const text = draft?.text ?? (file ? await read(file) : "");
            const note = this.add(file, file?.name ?? tab.name, text);
            note.key = tab.key;
            drafts.delete(tab.key);
            note.restore(tab);
          } catch {
            warnings.push("无法恢复 " + tab.name);
          }
        }
        this.current =
          this.tabs.find((t) => t.key === state.active) ?? this.current;
      }
    } catch {
      warnings.push("无法读取上次的工作区");
    }
    for (const [key, { name, text }] of drafts)
      this.add(null, name, text).key = key;
    for (const t of this.tabs)
      this.serial = Math.max(
        this.serial,
        Number(/^未命名 (\d+)\.md$/.exec(t.name)?.[1] ?? 0),
      );
    if (!this.current) this.create();
    this.ready = true;
    this.notify();
    if (recovered) warnings.push("已恢复未保存的草稿，请另存为本地文件");
    if (warnings.length) this.report(warnings.join("，"));
    if (desktop) {
      const win = getCurrentWindow();
      await win.onCloseRequested((event) => {
        event.preventDefault();
        this.exit();
      });
      window.addEventListener("focus", () => void this.check());
    }
    window.addEventListener("pagehide", () => {
      if (this.closing) return;
      this.tabs.forEach((t) => t.backup());
      void this.checkpoint();
    });
  }
  async check() {
    for (const tab of this.tabs) {
      if (!tab.file || tab.busy) continue;
      const file = tab.file;
      try {
        const raw = await read(file);
        if (file === tab.file && !tab.busy) tab.conflict = raw !== tab.baseline;
      } catch {
        if (file === tab.file) tab.conflict = true;
      }
      this.notify();
    }
  }
  async setRoot(folder: Entry) {
    const entries = await list(folder);
    this.root = folder;
    this.expanded.clear();
    this.folders.clear();
    this.folders.set(folder.id, entries);
    this.notify();
  }
  async refresh() {
    if (!this.root) return;
    for (const id of [this.root.id, ...this.expanded]) {
      const dir =
        id === this.root.id
          ? this.root
          : Array.from(this.folders.values())
              .flat()
              .find((e) => e.id === id);
      if (dir) this.folders.set(id, await list(dir));
    }
    this.notify();
  }
  async open(file: Entry) {
    if (file.folder) {
      if (this.expanded.has(file.id)) this.expanded.delete(file.id);
      else {
        this.folders.set(file.id, await list(file));
        this.expanded.add(file.id);
      }
      this.notify();
      return;
    }
    const existing = () => this.tabs.find((t) => t.file?.id === file.id);
    const text = existing() ? "" : await read(file);
    const tab = existing();
    if (tab) this.select(tab);
    else this.add(file, file.name, text);
  }
  choose(folder = false) {
    void this.run(async () => {
      const item = await pick(folder);
      if (item) await (folder ? this.setRoot(item) : this.open(item));
    });
  }
  async save(as = false) {
    if (this.current && (await this.current.save(as)))
      await this.run(() => this.refresh());
  }
  close(note: Note, discard = false) {
    if (note.busy) {
      this.report("正在保存，请稍后再试");
      return;
    }
    if (note.dirty && !discard) {
      note.pauseAutosave(true);
      this.prompt = { note, exit: false };
      this.notify();
      return;
    }
    const i = this.tabs.indexOf(note);
    if (i < 0) return;
    this.tabs.splice(i, 1);
    note.dispose();
    if (this.current === note)
      this.current = this.tabs[Math.min(i, this.tabs.length - 1)];
    if (!this.current) this.create();
    this.notify();
  }
  exit() {
    if (this.prompt || this.closing) return;
    if (this.tabs.some((t) => t.busy)) {
      this.report("正在保存，请稍后再试");
      return;
    }
    const note = this.tabs.find((t) => t.dirty && !this.discarded.has(t));
    if (!note) {
      this.closing = true;
      document.body.inert = true;
      void this.checkpoint()
        .then(() => {
          for (const tab of this.discarded) {
            clearTimeout(tab.analysis);
            localStorage.removeItem("draft:" + tab.key);
          }
          return getCurrentWindow().destroy();
        })
        .catch(() => {
          document.body.inert = false;
          this.closing = false;
          for (const tab of this.discarded) tab.backup();
          this.resumeEditing();
          this.report("无法关闭窗口");
        });
      return;
    }
    this.exitTab ??= this.current;
    this.current = note;
    this.tabs.forEach((t) => t.pauseAutosave(true));
    this.prompt = { note, exit: true };
    this.notify();
  }
  async answer(action: "save" | "discard" | "cancel") {
    const p = this.prompt;
    if (!p) return;
    const { note, exit } = p;
    if (
      action === "save" &&
      !(await note.save(note.conflict || !!note.error))
    ) {
      this.prompt = undefined;
      this.resumeEditing();
      this.select(note);
      return;
    }
    this.prompt = undefined;
    if (action === "cancel") {
      this.resumeEditing();
    } else {
      if (exit && action === "discard" && note.file) {
        // Keep the tab, but reopen the disk version without a draft.
        this.discarded.add(note);
      } else if (!exit || action === "discard") {
        this.close(note, true);
        if (this.exitTab === note) this.exitTab = this.current;
      }
      if (exit) this.exit();
    }
    this.notify();
  }
}
export const book = new Workspace();
