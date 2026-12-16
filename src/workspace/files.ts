import { invoke, isTauri, convertFileSrc } from "@tauri-apps/api/core";
export type Entry = { id: number; name: string; path: string; folder: boolean };
export const desktop = isTauri();
const examples = ["湖畔手记.md", "写作指南.md", "Markdown 速查.md"].map(
  (name, id) => ({ id, name, path: name, folder: false }),
);
export const samples = () =>
  desktop
    ? invoke<Entry>("samples")
    : Promise.resolve({ id: -1, name: "示例文稿", path: "", folder: true });
export async function list(dir: Entry) {
  const entries = desktop
    ? await invoke<Entry[]>("children", { id: dir.id })
    : examples;
  return entries.sort(
    (a, b) =>
      Number(b.folder) - Number(a.folder) ||
      a.name.localeCompare(b.name, "zh-CN", { numeric: true }),
  );
}
const webFiles = new Map<number, string>();
export async function pick(folder: boolean): Promise<Entry | null> {
  if (desktop) return invoke("pick", { folder });
  if (folder) return samples();
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".md,.markdown,.mdown";
  const file = await new Promise<File | undefined>((resolve) => {
    input.onchange = () => resolve(input.files?.[0]);
    input.oncancel = () => resolve(undefined);
    input.click();
  });
  if (!file) return null;
  const id = 100 + webFiles.size;
  webFiles.set(
    id,
    new TextDecoder("utf8", { fatal: true, ignoreBOM: true }).decode(
      await file.arrayBuffer(),
    ),
  );
  return { id, name: file.name, path: file.name, folder: false };
}
export async function read(entry: Entry) {
  if (desktop) return invoke<string>("read_doc", { id: entry.id });
  return (
    webFiles.get(entry.id) ?? (await fetch("/samples/" + entry.name)).text()
  );
}
export async function write(
  file: Entry | null,
  name: string,
  text: string,
  expected: string,
) {
  if (desktop)
    return invoke<Entry | null>("save_doc", {
      id: file?.id ?? null,
      name,
      text,
      expected,
    });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  const id = file?.id ?? 100 + webFiles.size;
  webFiles.set(id, text);
  return { id, name, path: name, folder: false };
}
export function imageURL(file: Entry | null, src: string) {
  if (/^data:image\/(png|jpeg|webp|gif);base64,/i.test(src)) return src;
  if (!file || /^(?:[a-z]+:|[\\/])/i.test(src)) return "";
  if (!desktop) return src === "lake.svg" ? "/samples/lake.svg" : "";
  let relative = src;
  try {
    relative = decodeURIComponent(src);
  } catch {
    /* literal % */
  }
  return (
    convertFileSrc("", "inkimg") +
    "?" +
    new URLSearchParams({ id: String(file.id), src: relative })
  );
}
