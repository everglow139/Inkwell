import { invoke } from "@tauri-apps/api/core";
import { desktop, list, samples, type Entry } from "./files";
import type { Note, Mode } from "../editor/editor";

type Session<T> = {
  active: string;
  paths: Record<string, T>;
  tabs: {
    key: string;
    name: string;
    mode: Mode;
    anchor: number;
    head: number;
    scroll: number;
  }[];
};
const key = "inkwell.session.v1";
export async function loadSession(): Promise<Session<Entry | null> | null> {
  if (desktop) return invoke("load_session");
  const raw = localStorage.getItem(key);
  if (!raw) return null;
  const saved: Session<number> = JSON.parse(raw);
  const root = await samples();
  const entries = [root, ...(await list(root))];
  return {
    ...saved,
    paths: Object.fromEntries(
      Object.entries(saved.paths).map(([k, id]) => [
        k,
        entries.find((e) => e.id === id) ?? null,
      ]),
    ),
  };
}

let pending = Promise.resolve();
export function saveSession(
  root: Entry | undefined,
  notes: Note[],
  active: string,
) {
  const paths: Record<string, number> = {};
  if (root) paths.root = root.id;
  const tabs = notes.map(({ key, name, mode, file, view, scroll }) => {
    if (file) paths[key] = file.id;
    const { anchor, head } = view.state.selection.main;
    if (view.dom.isConnected) scroll = view.scrollDOM.scrollTop;
    return { key, name, mode, anchor, head, scroll };
  });
  const session: Session<number> = { active, paths, tabs };
  if (!desktop) {
    localStorage.setItem(key, JSON.stringify(session));
    return Promise.resolve();
  }
  // An older checkpoint must never finish after the final close snapshot.
  const write = pending.then(() => invoke<void>("save_session", { session }));
  pending = write.catch(() => {});
  return write;
}
