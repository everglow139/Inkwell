import { marked } from "marked";
import DOMPurify from "dompurify";
import { invoke } from "@tauri-apps/api/core";

export function renderReply(text: string) {
  const renderer = new marked.Renderer();
  renderer.html = () => "";
  renderer.image = () => "[图片]";
  const html = marked.parse(text, {
    async: false,
    gfm: true,
    renderer,
  });
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      "p",
      "br",
      "strong",
      "em",
      "del",
      "code",
      "pre",
      "blockquote",
      "ul",
      "ol",
      "li",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "hr",
      "table",
      "thead",
      "tbody",
      "tr",
      "th",
      "td",
    ],
    ALLOWED_ATTR: [],
  });
}

export function extractImages(raw: string) {
  const sources: string[] = [];
  const context = raw
    .replace(
      /!\[[^\]\n]*\]\(\s*(?:<([^>\n]+)>|([^()\n]+?))\s*\)/g,
      (_, angle, plain) => {
        sources.push((angle ?? plain).trim().replace(/\s+"[^"]*"$/, ""));
        return "[图片 " + sources.length + "]";
      },
    )
    .replace(/data:image\/[\w+.-]+;base64,[\w+/=]+/gi, "[内嵌图片已省略]");
  return { context, sources };
}
export async function attachments(sources: string[], id?: number) {
  if (sources.length > 4) throw Error("一次最多附带 4 张图片，请缩小选区");
  const images: string[] = [];
  let total = 0;
  for (const src of sources) {
    let data = src;
    if (!/^data:image\/(png|jpeg|gif|webp);base64,/i.test(src)) {
      if (id === undefined || /^(?:[\w+.-]+:|[\\/])/.test(src))
        throw Error("仅支持内嵌图片或文档目录内的本地图片，不会下载网络图片");
      data = await invoke<string>("ai_image", {
        id,
        relative: decodeURIComponent(src),
      });
    }
    total += data.length;
    if (total > 16 * 1024 * 1024)
      throw Error("图片编码后合计超过 16 MiB，请缩小图片");
    images.push(data);
  }
  return images;
}
