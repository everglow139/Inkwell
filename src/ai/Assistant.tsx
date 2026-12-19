import { attachments, extractImages, renderReply } from "./markdown";
import { useMemo, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isolateHistory } from "@codemirror/commands";
import { type Text } from "@codemirror/state";
import {
  Check,
  CircleHelp,
  ChevronDown,
  Copy,
  Languages,
  MessageSquareText,
  PenLine,
  Send,
  Settings2,
  Sparkles,
  Square,
  TextAlignStart,
  X,
} from "lucide-react";
import type { Note } from "../editor/editor";
import { desktop, imageURL } from "../workspace/files";
import { book } from "../workspace/workspace";
import "./Assistant.css";

type Config = { base: string; model: string };
type KeyStatus = "saved" | "session" | "empty" | "checking";
type Suggestion = {
  doc: Text;
  from: number;
  to: number;
  question?: string;
  text: string;
};
const actions = [
  {
    label: "协作",
    icon: MessageSquareText,
    hint: "想写什么？也可以请我分析选段、拟提纲或提供修改建议。",
    instruction: "按用户的写作要求提供帮助。",
  },
  {
    label: "翻译",
    icon: Languages,
    hint: "可指定语气、术语或读者，例如保留专业名词的英文缩写。",
    instruction: "只输出译文，保持原文的段落和 Markdown 格式。",
  },
  {
    label: "润色",
    icon: PenLine,
    hint: "可补充要求，例如精简冗余表达，保留原文语气。",
    instruction:
      "润色素材，使语言自然、准确、简洁。保留原意和事实，只输出润色后的正文。",
  },
  {
    label: "摘要",
    icon: TextAlignStart,
    hint: "可指定字数或格式，例如用三条要点概括。",
    instruction: "概括素材中的要点和结论，只输出摘要。",
  },
  {
    label: "问答",
    icon: CircleHelp,
    hint: "输入问题，例如：这段话的核心观点是什么？",
    instruction:
      "请直接回答用户的问题。若附有素材，结合素材作答，区分原文与推断。依据不足时说明，不要编造。默认用提问的语言回答。",
  },
];
export function initialConfig(): Config {
  return {
    base: localStorage.getItem("ai.base") ?? "",
    model: localStorage.getItem("ai.model") ?? "",
  };
}
function validHost(base: string) {
  try {
    const u = new URL(base);
    if (u.username || u.password || u.search || u.hash) return "";
    if (
      u.protocol === "https:" ||
      (u.protocol === "http:" &&
        ["localhost", "[::1]", "127.0.0.1"].includes(u.hostname))
    )
      return u.host;
  } catch {
    /* 配置尚未填完 */
  }
  return "";
}
type Props = {
  note: Note;
  config: Config;
  configure: (cfg: Config) => void;
  close: () => void;
};
export default function Assistant({ note, config, configure, close }: Props) {
  const [settings, setSettings] = useState(!config.base || !config.model);
  const [form, setForm] = useState(config);
  const [keyInput, setKeyInput] = useState("");
  const [remember, setRemember] = useState(true);
  const [status, setStatus] = useState<KeyStatus>("empty");
  useEffect(() => {
    setKeyInput("");
    setRemember(true);
    setStatus("empty");
    if (!settings || !desktop || !validHost(form.base)) return;
    let current = true;
    setStatus("checking");
    const timer = window.setTimeout(() => {
      invoke<KeyStatus>("ai_key_status", { base: form.base })
        .then((value) => {
          if (current) {
            setStatus(value);
            setRemember(value !== "session");
          }
        })
        .catch((e) => {
          if (current) {
            setStatus("empty");
            setError(String(e));
          }
        });
    }, 180);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [settings, form.base]);
  const [mode, setMode] = useState(0);
  const [language, setLanguage] = useState("英语");
  const [scope, setScope] = useState("selection");
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Suggestion>();
  const pending = useRef("");
  const preview = useRef<HTMLDivElement>(null);
  const { doc, selection } = note.view.state;
  const action = actions[mode];
  const qa = action.label === "问答";
  const previous = scope === "previous" ? result : undefined;
  const imageOnly = scope === "images";
  const gallery = useMemo(
    () => (imageOnly ? extractImages(doc.toString()).sources : []),
    [imageOnly, doc, config.base, config.model, note.file],
  );
  const [picked, pick] = useState<{ gallery: string[]; index: number }>();
  const selected = picked?.gallery === gallery ? picked.index : -1;
  const from =
    previous?.from ??
    (scope === "document"
      ? 0
      : scope === "none" || imageOnly
        ? selection.main.head
        : selection.main.from);
  const to =
    previous?.to ??
    (scope === "document"
      ? doc.length
      : scope === "none" || imageOnly
        ? from
        : selection.main.to);
  const material = useMemo(
    () => extractImages(previous?.text ?? doc.sliceString(from, to)),
    [previous, doc, from, to, config.base, config.model, scope],
  );
  const [approved, approve] = useState<typeof material>();
  const include = imageOnly
    ? selected >= 0
    : approved === material && !previous;
  const html = useMemo(
    () => (result ? renderReply(result.text) : ""),
    [result],
  );
  const length = material.context.length;
  const stale = result && !doc.eq(result.doc);
  const readonly = note.mode === "read";
  const host = validHost(config.base);
  const canAsk =
    desktop &&
    host &&
    config.model &&
    !settings &&
    (!imageOnly || include) &&
    (mode === 0 || qa ? prompt.trim() : length > 0 || include) &&
    !(previous && stale);
  function cancel() {
    const id = pending.current;
    pending.current = "";
    if (id) void invoke("stop_ai", { id }).catch(() => {});
  }
  useEffect(() => () => cancel(), []);
  useEffect(() => {
    if (result) preview.current?.scrollIntoView({ block: "nearest" });
  }, [result]);
  async function saveConfig() {
    if (!validHost(form.base) || !form.model.trim()) {
      setError("请填写有效的 HTTPS 或本机 API 地址和模型名称。");
      return;
    }
    const next = {
      base: form.base.trim(),
      model: form.model.trim(),
    };
    setBusy(true);
    try {
      await invoke("configure_ai_key", {
        base: next.base,
        key: keyInput.trim(),
        remember,
      });
      setKeyInput("");
      localStorage.setItem("ai.base", next.base);
      localStorage.setItem("ai.model", next.model);
      configure(next);
      setSettings(false);
      setError("");
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function forget(clear: boolean) {
    setBusy(true);
    try {
      const base = clear ? config.base : form.base;
      if (base && desktop) await invoke("forget_ai_key", { base });
      setKeyInput("");
      setStatus("empty");
      setRemember(true);
      if (clear) {
        localStorage.removeItem("ai.base");
        localStorage.removeItem("ai.model");
        const empty = initialConfig();
        setForm(empty);
        configure(empty);
      }
      setError("");
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function ask() {
    if (!canAsk || pending.current) return;
    const { context, sources } = material;
    const instruction = [
      action.instruction,
      mode === 1 ? "目标语言：" + language : "",
      prompt.trim(),
    ]
      .filter(Boolean)
      .join("\n");
    const id = crypto.randomUUID();
    approve(undefined);
    pick(undefined);
    pending.current = id;
    setBusy(true);
    setError("");
    try {
      const images = include
        ? await attachments(
            imageOnly ? [gallery[selected]] : sources,
            note.file?.id,
          )
        : [];
      if (pending.current !== id) return;
      const text = await invoke<string>("ask_ai", {
        request: { id, ...config, instruction, context, images },
      });
      if (pending.current !== id) return;
      setResult({
        doc,
        from,
        to,
        text,
        question: qa ? prompt.trim() : undefined,
      });
      setPrompt("");
    } catch (e) {
      if (pending.current === id) setError(String(e));
    } finally {
      if (pending.current === id) {
        pending.current = "";
        setBusy(false);
      }
    }
  }
  function apply(replace: boolean) {
    if (
      !result ||
      book.current !== note ||
      note.mode === "read" ||
      note.view.composing ||
      !note.view.state.doc.eq(result.doc)
    )
      return;
    const at = replace ? result.from : result.to;
    const text =
      (!replace && result.to > result.from ? "\n\n" : "") +
      result.text.replace(/\r\n?/g, "\n");
    note.view.dispatch({
      changes: { from: at, to: result.to, insert: text },
      selection: { anchor: at + text.length },
      annotations: isolateHistory.of("full"),
      userEvent: "input.ai",
      scrollIntoView: true,
    });
    note.view.focus();
    setResult(undefined);
    setScope("selection");
  }
  return (
    <div
      className="assistant"
      role="complementary"
      aria-label="AI 写作助手"
      inert={!!book.prompt}
    >
      <div className="ai-title">
        <Sparkles />
        写作助手
        <i />
        <button
          title="接口设置"
          disabled={busy}
          className={settings ? "on" : ""}
          onClick={() => {
            setSettings(!settings);
            setForm(config);
            setError("");
          }}
        >
          <Settings2 />
        </button>
        <button title="关闭写作助手" onClick={close}>
          <X />
        </button>
      </div>
      <div className="ai-body">
        {!desktop && (
          <p className="ai-warn">请在 Inkwell 桌面版连接模型服务。</p>
        )}
        {settings ? (
          <div className="ai-config" inert={busy}>
            <strong>连接模型</strong>
            <p>
              使用兼容 Chat Completions 的服务。可以连接云端
              API，也可以使用本机模型。
            </p>
            <label>
              API 地址
              <input
                type="url"
                autoComplete="off"
                placeholder="https://example.com/v1"
                value={form.base}
                onChange={(e) => {
                  setError("");
                  setForm({ ...form, base: e.target.value });
                }}
              />
            </label>
            <p>本机示例　http://localhost:11434/v1</p>
            <label>
              模型名称
              <input
                placeholder="填写服务提供的模型 ID"
                autoComplete="off"
                value={form.model}
                onChange={(e) => setForm({ ...form, model: e.target.value })}
              />
            </label>
            <label>
              API 密钥（可选）
              <input
                type="password"
                autoComplete="new-password"
                placeholder={
                  status === "saved"
                    ? "已保存，留空沿用原密钥"
                    : status === "session"
                      ? "本次运行有效，留空沿用"
                      : "输入 API 密钥"
                }
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
              />
            </label>
            <div className="ai-row">
              <label className="remember">
                <input
                  type="checkbox"
                  checked={remember}
                  disabled={!desktop || status === "checking"}
                  onChange={(e) => setRemember(e.target.checked)}
                />
                记住密钥
              </label>
              <i />
              {(status === "saved" || status === "session") && (
                <button onClick={() => forget(false)}>删除密钥</button>
              )}
            </div>
            <p>
              {remember
                ? "密钥按接口地址保存到 Windows 凭据管理器，重启后自动使用。"
                : status === "saved"
                  ? "应用后移除已保存的密钥，仅本次运行有效。"
                  : "密钥仅本次运行有效。"}
              点击生成时才发送内容，云端服务可能收费。
            </p>
            <div className="ai-row">
              <button
                className="primary"
                disabled={!desktop || status === "checking"}
                onClick={saveConfig}
              >
                <Check />
                使用此配置
              </button>
              <button
                onClick={() => forget(true)}
                title="删除当前已配置接口的密钥、地址和模型"
              >
                清除配置
              </button>
            </div>
          </div>
        ) : (
          <>
            <button
              className="ai-model"
              disabled={busy}
              onClick={() => {
                setForm(config);
                setSettings(true);
                setError("");
              }}
            >
              <span>{config.model || "设置 API"}</span>
              <ChevronDown />
            </button>
            <div className="ai-modes">
              {actions.map(({ label, icon: G }, i) => (
                <button
                  key={label}
                  disabled={busy}
                  aria-pressed={mode === i}
                  className={mode === i ? "on" : ""}
                  onClick={() => {
                    if (i !== mode && (qa || actions[i].label === "问答")) {
                      setScope(
                        actions[i].label === "问答" ? "none" : "selection",
                      );
                      setPrompt("");
                      setResult(undefined);
                    }
                    setMode(i);
                    setError("");
                  }}
                >
                  <G />
                  {label}
                </button>
              ))}
            </div>
            <label>
              发送范围
              <select
                disabled={busy}
                value={scope}
                onChange={(e) => setScope(e.target.value)}
              >
                <option value="selection">
                  {selection.main.empty
                    ? "选区（未选中，不发送正文）"
                    : "选中文字"}
                </option>
                <option value="none">{qa ? "仅发送问题" : "仅发送要求"}</option>
                <option value="images">仅图片（不发送正文）</option>
                <option value="document">整篇文档</option>
                {result && (
                  <option value="previous">
                    {qa ? "上一条回答" : "上一版结果"}
                  </option>
                )}
              </select>
            </label>
            {imageOnly && (
              <div className="ai-gallery">
                <p>
                  {!gallery.length
                    ? "当前文档没有可识别的 Markdown 图片。请先插入图片。"
                    : selected < 0
                      ? "点击一张图片，仅随本次请求发送。"
                      : "已选择第 " + (selected + 1) + " 张图片，点击可取消。"}
                </p>
                <div>
                  {gallery.map((src, i) => {
                    const url = imageURL(note.file, src);
                    const supported = !!url && !/\.svg$/i.test(src);
                    return (
                      <button
                        type="button"
                        key={i}
                        disabled={busy || !supported}
                        aria-label={"图片 " + (i + 1)}
                        aria-pressed={selected === i}
                        onClick={() =>
                          pick(
                            selected === i ? undefined : { gallery, index: i },
                          )
                        }
                      >
                        {supported ? (
                          <img
                            loading="lazy"
                            src={url}
                            alt={"图片 " + (i + 1)}
                          />
                        ) : (
                          "不支持"
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {!previous && material.sources.length > 0 && (
              <>
                <label className="remember">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={include}
                    onChange={(e) =>
                      approve(e.target.checked ? material : undefined)
                    }
                  />
                  附带 {material.sources.length} 张图片（需视觉模型）
                </label>
                <p style={{ overflowWrap: "anywhere" }}>
                  {material.sources
                    .slice(0, 4)
                    .map((src) =>
                      src.startsWith("data:") ? "内嵌图片" : src.slice(0, 160),
                    )
                    .join("、")}
                </p>
              </>
            )}
            {mode === 1 && (
              <label>
                目标语言
                <select
                  disabled={busy}
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                >
                  {[
                    "英语",
                    "简体中文",
                    "繁体中文",
                    "日语",
                    "韩语",
                    "法语",
                    "德语",
                    "西班牙语",
                    "俄语",
                  ].map((l) => (
                    <option key={l}>{l}</option>
                  ))}
                </select>
              </label>
            )}
            <textarea
              aria-label={qa ? "问题" : "写作要求"}
              value={prompt}
              disabled={busy}
              placeholder={action.hint}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  (e.ctrlKey || e.metaKey) &&
                  !e.nativeEvent.isComposing
                )
                  void ask();
              }}
            />
            <p>
              {host ? "发送至 " + host : "请先设置 API"} ·{" "}
              {imageOnly
                ? include
                  ? "1 张图片，不发送正文"
                  : "未选择图片"
                : length + " 个素材字符"}
            </p>
            {busy ? (
              <button
                className="primary send"
                onClick={() => {
                  cancel();
                  setBusy(false);
                }}
              >
                <Square />
                停止生成
              </button>
            ) : (
              <button className="primary send" disabled={!canAsk} onClick={ask}>
                <Send />
                {qa
                  ? "提问"
                  : "生成" + (mode === 0 ? "建议" : action.label)}{" "}
                <kbd>Ctrl ↵</kbd>
              </button>
            )}
            {!imageOnly && !qa && !length && mode !== 0 && (
              <p>请在编辑器中选中文字，或手动切换发送范围。</p>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="ai-warn">
            {error}
          </p>
        )}
        {result && !settings && (
          <div ref={preview} className="ai-result">
            <div className="ai-row">
              <strong>{result.question ? "AI 回答" : "结果预览"}</strong>
              <i />
              <button
                title="复制结果"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(result.text);
                    book.report("已复制");
                  } catch {
                    setError("复制失败，请选中结果后手动复制");
                  }
                }}
              >
                <Copy />
              </button>
            </div>
            {result.question && (
              <p style={{ overflowWrap: "anywhere" }}>{result.question}</p>
            )}
            <div
              className="ai-markdown"
              dangerouslySetInnerHTML={{ __html: html }}
            />
            {result.question ? null : stale ? (
              <p>原文已更改，请重新生成或复制结果。</p>
            ) : readonly ? (
              <p>切换到编辑模式后可以插入结果。</p>
            ) : (
              <div className="ai-row">
                {result.from !== result.to && (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => apply(true)}
                  >
                    {result.from === 0 && result.to === doc.length
                      ? "替换全文"
                      : "替换选区"}
                  </button>
                )}
                <button disabled={busy} onClick={() => apply(false)}>
                  {result.from === result.to
                    ? "在原光标处插入"
                    : "追加到原文后"}
                </button>
              </div>
            )}
            {!stale && (
              <button
                className="ai-refine"
                disabled={busy}
                onClick={() => {
                  setScope("previous");
                  if (!result.question) setMode(0);
                  setPrompt("");
                  document
                    .querySelector<HTMLTextAreaElement>(".assistant textarea")
                    ?.focus();
                }}
              >
                {result.question ? "基于这条回答追问" : "继续修改这一版"}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
