import {
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  Fragment,
  type CSSProperties,
} from "react";
import {
  Sparkles,
  PanelLeft,
  Plus,
  FolderOpen,
  Folder,
  FileText,
  ChevronRight,
  Settings2,
  Moon,
  Sun,
  Search,
  Maximize,
  Minimize,
  X,
  Ellipsis,
  Check,
  BookOpen,
  CodeXml,
  PenLine,
  Save,
  FilePlus2,
  FolderInput,
  RefreshCw,
  FileDown,
  AlignLeft,
  ChevronDown,
  CheckCheck,
  type LucideIcon,
} from "lucide-react";
import { EditorView } from "@codemirror/view";
import { openSearchPanel } from "@codemirror/search";
import { book as b } from "./workspace/workspace";
import { desktop, type Entry } from "./workspace/files";
import type { Mode } from "./editor/editor";
import "./styles/global.css";
import Assistant, { initialConfig } from "./ai/Assistant";

function Icon({
  icon: Svg,
  label,
  click,
}: {
  icon: LucideIcon;
  label: string;
  click: () => void;
}) {
  return (
    <button className="icon" title={label} aria-label={label} onClick={click}>
      <Svg />
    </button>
  );
}
function Files({ dir, depth = 0 }: { dir: Entry; depth?: number }) {
  const entries = b.folders.get(dir.id) ?? [];
  return entries.length ? (
    entries.map((f) => {
      const open = b.expanded.has(f.id);
      const Glyph = f.folder ? (open ? FolderOpen : Folder) : FileText;
      return (
        <Fragment key={f.id}>
          <button
            title={f.path}
            style={{ paddingLeft: 12 + depth * 15 }}
            className={"file " + (b.current?.file?.id === f.id ? "active" : "")}
            onClick={() => b.run(() => b.open(f))}
          >
            <Glyph />
            <span>{f.name}</span>
            {f.folder && (open ? <ChevronDown /> : <ChevronRight />)}
          </button>
          {open && <Files dir={f} depth={depth + 1} />}
        </Fragment>
      );
    })
  ) : (
    <small>没有 Markdown 文档</small>
  );
}
const themes = ["纸白", "雪白", "浅褐", "墨黑"];
const modes: [Mode, string, LucideIcon][] = [
  ["live", "即时编辑", PenLine],
  ["source", "源码", CodeXml],
  ["read", "阅读", BookOpen],
];
export default function App() {
  const [, update] = useReducer((i) => i + 1, 0);
  b.render = update;
  const n = b.current;
  const host = useRef<HTMLDivElement>(null);
  const [side, setSide] = useState(true),
    [zen, setZen] = useState(false),
    [popup, setPopup] = useState(""),
    [outline, setOutline] = useState(true),
    [files, setFiles] = useState(true);
  const [theme, setTheme] = useState(Number(localStorage.theme ?? 0)),
    [size, setSize] = useState(Number(localStorage.size ?? 17));
  const [ai, setAi] = useState(false);
  const [config, configure] = useState(initialConfig);
  const [active, setActive] = useState(0);
  useLayoutEffect(() => {
    if (!n || !host.current) return;
    const view = n.view;
    host.current.append(view.dom);
    if (n.mode !== "read") view.focus();
    const savedTop = n.scroll;
    // CodeMirror adjusts its virtual viewport after measuring actual line heights.
    // Apply the saved offset after that pass, unless the user has taken control.
    view.requestMeasure();
    let frame = 0;
    const cancel = () => cancelAnimationFrame(frame);
    const inputs = ["wheel", "pointerdown", "keydown", "touchstart"];
    if (savedTop > 0) {
      for (const event of inputs) window.addEventListener(event, cancel, true);
      frame = requestAnimationFrame(() => {
        view.scrollDOM.scrollTop = savedTop;
        view.requestMeasure();
        frame = requestAnimationFrame(() => {
          view.scrollDOM.scrollTop = savedTop;
        });
      });
    } else view.scrollDOM.scrollTop = 0;
    const track = () => {
      b.schedule();
      const top = view.scrollDOM.scrollTop;
      let pos = 0;
      for (const h of n.headings) {
        if (
          h.pos > view.state.doc.length ||
          view.lineBlockAt(h.pos).top > top + 60
        )
          break;
        pos = h.pos;
      }
      setActive(pos);
    };
    track();
    view.scrollDOM.addEventListener("scroll", track);
    document
      .querySelector(".tab.chosen")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    return () => {
      cancel();
      for (const event of inputs)
        window.removeEventListener(event, cancel, true);
      view.scrollDOM.removeEventListener("scroll", track);
      n.scroll = view.scrollDOM.scrollTop;
      view.dom.remove();
    };
  }, [n]);
  useEffect(() => {
    localStorage.theme = theme;
    localStorage.size = size;
    n?.view.requestMeasure();
  }, [theme, size, side, zen, n, ai]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.isComposing || n?.view.composing) return;
      if (b.prompt) {
        if (e.key === "Escape" && !b.prompt.note.busy) void b.answer("cancel");
        if (e.key !== "Tab" && e.key !== "Enter") e.preventDefault();
        return;
      }
      const k = e.key.toLowerCase();
      if (k === "escape") {
        setPopup("");
        setZen(false);
        return;
      }
      if (k === "f8") {
        e.preventDefault();
        setZen((v) => !v);
        return;
      }
      if (!n || !(e.ctrlKey || e.metaKey)) return;
      if (e.target instanceof Element && e.target.closest(".assistant")) return;
      switch (k) {
        case "s":
          void b.save(e.shiftKey);
          break;
        case "o":
          b.choose(e.shiftKey);
          break;
        case "n":
          b.create();
          break;
        case "w":
          b.close(n);
          break;
        case "/":
          n.switchMode(n.mode === "source" ? "live" : "source");
          break;
        case "f":
          openSearchPanel(n.view);
          break;
        case ",":
          setPopup("prefs");
          break;
        default:
          return;
      }
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [n]);
  if (!n) return <div className="loading">Inkwell</div>;
  const pos = n.view.state.selection.main.head,
    line = n.view.state.doc.lineAt(pos);
  const action = (f: () => unknown) => () => {
    setPopup("");
    f();
  };
  const prefs = popup === "prefs";
  const menu: [LucideIcon, string, string, () => unknown][] = [
    [FilePlus2, "新建文档", "Ctrl N", () => b.create()],
    [FolderInput, "打开文件", "Ctrl O", () => b.choose()],
    [
      FolderOpen,
      desktop ? "打开文件夹" : "示例文稿",
      "Ctrl Shift O",
      () => b.choose(true),
    ],
    [Save, desktop ? "保存" : "下载", "Ctrl S", () => b.save()],
    [FileDown, "另存为", "Ctrl Shift S", () => b.save(true)],
    [RefreshCw, "刷新文件树", "", () => b.run(() => b.refresh())],
    [Sparkles, ai ? "关闭 AI 写作助手" : "AI 写作助手", "", () => setAi(!ai)],
    [Settings2, "外观设置", "Ctrl ,", () => setPopup("prefs")],
  ];
  return (
    <div
      className={"app theme" + theme + (zen ? " zen" : "")}
      style={{ "--size": size + "px" } as CSSProperties}
    >
      {side && !zen && (
        <aside inert={!!b.prompt}>
          <div className="brand">
            <img src="/mark.svg" />
            Inkwell
            <i />
            <Icon
              label="收起侧栏"
              icon={PanelLeft}
              click={() => setSide(false)}
            />
          </div>
          <section className="tree">
            <div className="caption">
              <button onClick={() => setFiles(!files)} title={b.root?.path}>
                {files ? <ChevronDown /> : <ChevronRight />}
                <span>{b.root?.name || "文件"}</span>
              </button>
              <Icon
                icon={FolderOpen}
                label={desktop ? "打开文件夹" : "示例文稿"}
                click={() => b.choose(true)}
              />
              <Icon
                icon={FilePlus2}
                label="新建文档"
                click={() => b.create()}
              />
            </div>
            {files && b.root && (
              <div className="scroll">
                <Files dir={b.root} />
              </div>
            )}
          </section>
          <section className="outline">
            <div className="caption">
              <button onClick={() => setOutline(!outline)}>
                {outline ? <ChevronDown /> : <ChevronRight />}文档大纲
              </button>
              <AlignLeft />
            </div>
            {outline && (
              <div className="scroll">
                {n.headings.length ? (
                  n.headings.map((h) => (
                    <button
                      key={h.pos}
                      style={{ paddingLeft: 16 + (h.level - 1) * 16 }}
                      className={active === h.pos ? "current" : ""}
                      onClick={() => {
                        if (h.pos > n.view.state.doc.length) return;
                        n.view.dispatch({
                          selection: { anchor: h.pos },
                          effects: EditorView.scrollIntoView(h.pos, {
                            y: "start",
                            yMargin: 16,
                          }),
                        });
                        n.view.focus();
                        setActive(h.pos);
                      }}
                    >
                      <span>{h.label || "无标题"}</span>
                    </button>
                  ))
                ) : (
                  <small>还没有标题</small>
                )}
              </div>
            )}
          </section>
          <div className="bottom">
            <button onClick={() => setPopup("prefs")}>
              <Settings2 />
              外观设置
            </button>
            <i />
            <Icon
              label={theme === 3 ? "浅色模式" : "深色模式"}
              icon={theme === 3 ? Sun : Moon}
              click={() => setTheme(theme === 3 ? 0 : 3)}
            />
          </div>
        </aside>
      )}
      <main inert={!!b.prompt}>
        {!zen ? (
          <header>
            {!side && (
              <Icon
                label="展开侧栏"
                icon={PanelLeft}
                click={() => setSide(true)}
              />
            )}
            <div className="tabs">
              {b.tabs.map((t) => (
                <div key={t.key} className={"tab " + (n === t ? "chosen" : "")}>
                  <button
                    onClick={() => b.select(t)}
                    title={t.file?.path ?? t.name}
                  >
                    <FileText />
                    <span>{t.name}</span>
                    {t.dirty && <b>•</b>}
                  </button>
                  <Icon
                    icon={X}
                    label={"关闭 " + t.name}
                    click={() => b.close(t)}
                  />
                </div>
              ))}
            </div>
            <Icon label="新建 (Ctrl N)" icon={Plus} click={() => b.create()} />
            <i />
            <Icon
              label="查找和替换 (Ctrl F)"
              icon={Search}
              click={() => openSearchPanel(n.view)}
            />
            <Icon
              label="专注模式 (F8)"
              icon={Maximize}
              click={() => setZen(true)}
            />
            <Icon
              label="更多操作"
              icon={Ellipsis}
              click={() => setPopup("more")}
            />
          </header>
        ) : (
          <div className="leave">
            <Icon
              icon={Minimize}
              label="退出专注 (Esc)"
              click={() => setZen(false)}
            />
          </div>
        )}
        {(n.error || n.conflict) && (
          <div className="warning">
            {n.error || "文件已被其他程序修改或移动，自动保存已暂停。"}
            <button onClick={() => b.save(true)}>另存副本</button>
          </div>
        )}
        <div className={"page " + n.mode} ref={host} />
        {!zen && (
          <footer>
            <button onClick={() => b.save()} title="保存 (Ctrl S)">
              {n.dirty ? <Save /> : <CheckCheck />}
              {n.busy
                ? "保存中"
                : n.dirty
                  ? "待保存"
                  : !desktop
                    ? "浏览器预览"
                    : n.file
                      ? "已保存"
                      : "新文档"}
            </button>
            <em />
            {n.words} 字<em />第 {line.number} 行，第 {pos - line.from + 1} 列
            <i />
            <span>UTF-8</span>
            <em />
            {modes.map(([id, label, Glyph]) => (
              <button
                key={id}
                className={n.mode === id ? "on" : ""}
                aria-pressed={n.mode === id}
                onClick={() => n.switchMode(id)}
                title={label}
              >
                <Glyph />
                {label}
              </button>
            ))}
          </footer>
        )}
      </main>
      {ai && !zen && (
        <Assistant
          key={n.key}
          note={n}
          config={config}
          configure={configure}
          close={() => {
            setAi(false);
            n.view.focus();
          }}
        />
      )}
      {popup && (
        <div className="shade" onMouseDown={() => setPopup("")}>
          <div
            className={"popup " + (prefs ? "prefs" : "")}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {prefs ? (
              <>
                <strong>外观设置</strong>
                <p>主题</p>
                <div className="choices">
                  {themes.map((title, i) => (
                    <button
                      key={title}
                      className={"theme" + i}
                      onClick={() => setTheme(i)}
                    >
                      {theme === i && <Check />}
                      {title}
                    </button>
                  ))}
                </div>
                <p>正文字号　{size} px</p>
                <input
                  aria-label="正文字号"
                  type="range"
                  min="14"
                  max="24"
                  value={size}
                  onChange={(e) => setSize(+e.target.value)}
                />
              </>
            ) : (
              menu.map(([G, label, k, fn]) => (
                <button key={label} onClick={action(fn)}>
                  <G />
                  {label}
                  <i />
                  <kbd>{k}</kbd>
                </button>
              ))
            )}
          </div>
        </div>
      )}
      {b.prompt && (
        <div className="shade dim">
          <div role="dialog" className="dialog">
            <strong>保存对「{b.prompt.note.name}」的修改？</strong>
            <p>选择不保存将丢弃本次修改和对应草稿。</p>
            <div>
              {(["discard", "cancel", "save"] as const).map((a, i) => (
                <button
                  autoFocus={i === 1}
                  disabled={b.prompt!.note.busy}
                  key={a}
                  onClick={() => b.answer(a)}
                >
                  {["不保存", "取消", "保存"][i]}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {b.message && <div role="status">{b.message}</div>}
    </div>
  );
}
