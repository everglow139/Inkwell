import { Note } from "./editor";
import { desktop, list, pick, read, samples, type Entry } from "./files";
import { getCurrentWindow } from "@tauri-apps/api/window";
class Workspace {
  tabs: Note[] = [];
  current?: Note;
  root?: Entry;
  folders = new Map<number, Entry[]>();
  expanded = new Set<number>();
  message = "";
  notify = () => {};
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
    const keys = Object.keys(localStorage).filter((k) =>
      k.startsWith("draft:"),
    );
    for (const key of keys) {
      try {
        const { name, text } = JSON.parse(localStorage.getItem(key)!);
        const note = this.add(null, name, text);
        note.key = key.slice(6);
        if (!note.dirty) note.backup();
      } catch {
        this.report("有一份草稿无法读取");
      }
    }
    await this.run(async () => {
      const root = await samples();
      await this.setRoot(root);
      if (!this.current) {
        const first = this.folders
          .get(root.id)
          ?.find((f) => f.name === "湖畔手记.md");
        if (first) await this.open(first);
      }
    });
    if (!this.current) this.create();
    if (keys.length) this.report("已恢复未保存的草稿，请另存为本地文件");
    if (desktop) {
      const win = getCurrentWindow();
      await win.onCloseRequested((event) => {
        event.preventDefault();
        this.exit();
      });
      window.addEventListener("focus", () => void this.check());
    }
    window.addEventListener("pagehide", () =>
      this.tabs.forEach((t) => t.backup()),
    );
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
    if (this.prompt) return;
    if (this.tabs.some((t) => t.busy)) {
      this.report("正在保存，请稍后再试");
      return;
    }
    const note = this.tabs.find((t) => t.dirty);
    if (!note) {
      void getCurrentWindow().destroy();
      return;
    }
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
      this.tabs.forEach((t) => t.pauseAutosave(false));
      this.select(note);
      return;
    }
    this.prompt = undefined;
    if (action === "cancel") {
      this.tabs.forEach((t) => t.pauseAutosave(false));
    } else {
      this.close(note, true);
      if (exit) this.exit();
    }
    this.notify();
  }
}
export const book = new Workspace();
