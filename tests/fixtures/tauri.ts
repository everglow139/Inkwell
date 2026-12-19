import type { Page } from "@playwright/test";

type Scenario = "assistant" | "editor" | "session";
type Args = {
  id: number;
  text: string;
  session: unknown;
  base: string;
  key?: string;
  remember?: boolean;
  request: { images?: string[]; context: string; instruction: string };
};

// Playwright serializes this callback. Keep mock state inside each page.
export async function installTauri(page: Page, scenario: Scenario) {
  await page.addInitScript((scenario: Scenario) => {
    const file = {
      name: "湖畔手记.md",
      path: scenario === "assistant" ? "demo.md" : "test.md",
      id: 1,
      folder: false,
    };
    const status = new Map<string, string>();
    const entries = ["示例文稿", "湖畔手记.md", "笔记", "长文.md"].map(
      (name, id) => ({ name, id, path: name, folder: id % 2 === 0 }),
    );

    function workspaceCommand(cmd: string, args: Args) {
      switch (cmd) {
        case "load_session": {
          if (!sessionStorage.state) return null;
          const data = JSON.parse(sessionStorage.state);
          for (const k of Object.keys(data.paths)) {
            const id = data.paths[k];
            data.paths[k] = sessionStorage.short && id < 3 ? null : entries[id];
          }
          return data;
        }
        case "save_session":
          sessionStorage.state = JSON.stringify(args.session);
          sessionStorage.written = "yes";
          return;
        case "plugin:window|destroy":
          sessionStorage.closed = sessionStorage.state;
          return;
        case "save_doc":
          return entries[3];
        case "samples":
          sessionStorage.calls = Number(sessionStorage.calls || 0) + 1;
          return entries[0];
        case "pick":
          return entries[2];
        case "children":
          return [entries[args.id + 1]];
        case "read_doc":
          return sessionStorage.short ? "新" : "abcdefghij\n".repeat(400);

        default:
          return 1;
      }
    }
    async function invoke(cmd: string, args: Args) {
      if (scenario === "session") return workspaceCommand(cmd, args);
      switch (cmd) {
        case "load_session":
          return null;
        case "samples":
          return { ...file, folder: true, id: 0 };
        case "children":
          return [file];
        case "read_doc":
          return scenario === "assistant" ? "保留。湖畔" : "# 测试";
        case "save_doc":
          if (scenario === "assistant") localStorage.wrote = "yes";
          else localStorage.saved = args.text;
          return file;
      }
      if (scenario !== "assistant") return 1;
      switch (cmd) {
        case "ai_key_status":
          return status.get(args.base) ?? "empty";
        case "configure_ai_key":
          if (args.key || status.has(args.base))
            status.set(args.base, args.remember ? "saved" : "session");
          return;
        case "forget_ai_key":
          status.delete(args.base);
          return;
        case "ask_ai":
          if ("key" in args.request) throw Error("重复传递密钥");
          sessionStorage.lastContext = args.request.context;
          sessionStorage.imageSize = String(
            args.request.images?.[0]?.length ?? 0,
          );
          if (args.request.instruction.includes("测试排版"))
            return "## 标题\n\n**重点**\n\n![x](https://example.org/image.png)<script>alert(1)</script>";
          if (args.request.instruction.includes("等待"))
            await new Promise((r) => setTimeout(r, 500));
          return "Lakeside";
        case "stop_ai":
          sessionStorage.stopped = "yes";
          return;

        default:
          return 1;
      }
    }
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: "main" } },
        transformCallback: () => 1,
        invoke,
      },
    });
  }, scenario);
}
