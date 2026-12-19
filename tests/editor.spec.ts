import { installTauri } from "./fixtures/tauri";
import { test, expect } from "@playwright/test";
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".cm-heading--1")).toHaveText("湖畔手记");
});
test("示例、插图、大纲、数学公式与搜索", async ({ page: p }) => {
  await expect
    .poll(() =>
      p
        .locator(".cm-image-widget")
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBe(1440);
  await p.locator(".outline").getByText("归途").click();
  await expect(p.locator(".cm-heading--2").last()).toBeInViewport();
  await p.getByText("Markdown 速查.md").click();
  await expect(p.locator(".katex").first()).toBeAttached();
  await p.keyboard.press("Control+f");
  await expect(p.locator(".cm-search")).toBeVisible();
  await p.keyboard.press("Escape");
  await p.locator(".tab").first().getByText("湖畔手记.md").click();
  await expect(p.locator(".cm-heading--2").last()).toBeInViewport();
});
test("输入法组合、模式切换、撤销和只读", async ({ page: p }) => {
  await p.keyboard.press("Control+n");
  const editor = p.locator(".cm-content");
  await expect(editor).toBeFocused();
  await p.keyboard.type("# ");
  const cdp = await p.context().newCDPSession(p);
  await cdp.send("Input.imeSetComposition", {
    text: "zhongwen",
    selectionStart: 8,
    selectionEnd: 8,
  });
  await cdp.send("Input.insertText", { text: "中文" });
  await expect(p.locator(".cm-heading--1")).toHaveText("中文");
  await p.keyboard.press("Enter");
  await p.keyboard.insertText("正文");
  await p.getByTitle("源码", { exact: true }).click();
  await expect(editor).toContainText("# 中文");
  await p.keyboard.press("Control+z");
  await expect(editor).not.toContainText("正文");
  await p.keyboard.press("Control+y");
  await expect(editor).toContainText("正文");
  await p.getByTitle("阅读", { exact: true }).click();
  await expect(editor).toHaveAttribute("contenteditable", "false");
  await p.getByTitle("即时编辑", { exact: true }).click();
  await expect(editor).toContainText("正文");
});
test("文档头、空行、下载、关闭与草稿恢复", async ({ page: p }) => {
  await p.keyboard.press("Control+n");
  await p.keyboard.press("Control+/");
  const raw = "---\ntitle: 校验\n---\n\n# 草稿\n\n**保留**  \n";
  await p.locator(".cm-content").click();
  await p.keyboard.insertText(raw);
  await p.keyboard.press("Control+/");
  await p.waitForTimeout(300);
  await p.reload();
  await expect(p.locator(".cm-content")).toContainText("保留");
  await p.keyboard.press("Control+w");
  await p.getByText("取消", { exact: true }).click();
  const download = p.waitForEvent("download");
  await p.keyboard.press("Control+s");
  const file = await download;
  const stream = await file.createReadStream();
  let saved = "";
  for await (const data of stream) saved += data.toString();
  expect(saved).toBe(raw);
});

test("关闭确认期间暂停自动保存，取消关闭后恢复", async ({ page: p }) => {
  await installTauri(p, "editor");
  await p.reload();
  await expect(p.locator(".cm-heading--1")).toHaveText("测试");
  await p.keyboard.press("Control+End");
  await p.keyboard.insertText("内容");
  await p.keyboard.press("Control+w");
  await expect(p.getByRole("dialog")).toBeVisible();
  await p.waitForTimeout(1700);
  expect(await p.evaluate(() => localStorage.saved)).toBeUndefined();
  await p.getByText("取消", { exact: true }).click();
  await expect
    .poll(() => p.evaluate(() => localStorage.saved))
    .toBe("# 测试内容");
});

test("空白、删空、模式切换都只用一个原生光标", async ({ page: p }) => {
  await p.keyboard.press("Control+n");
  const content = p.locator(".cm-content");
  async function singleCaret() {
    await expect(content).toBeFocused();
    await expect(content).not.toHaveCSS("caret-color", "rgba(0, 0, 0, 0)");
    await expect(p.locator(".cm-cursorLayer, .cm-cursor")).toHaveCount(0);
    expect(await p.evaluate(() => window.getSelection()?.isCollapsed)).toBe(
      true,
    );
  }
  await singleCaret();
  await p.keyboard.insertText("字");
  await singleCaret();
  await p.keyboard.press("Backspace");
  await singleCaret();
  await p.keyboard.press("Control+/");
  await singleCaret();
  await p.keyboard.press("Control+/");
  await singleCaret();
  await p.getByTitle("阅读", { exact: true }).click();
  await expect(content).toHaveCSS("caret-color", "rgba(0, 0, 0, 0)");
});

test("仅从更多操作打开 AI 写作助手", async ({ page: p }) => {
  await p.keyboard.press("Control+j");
  await expect(p.locator(".assistant, header .lucide-sparkles")).toHaveCount(0);
  await p.getByTitle("更多操作").click();
  await p.getByText("AI 写作助手", { exact: true }).click();
  await expect(p.locator(".assistant")).toBeVisible();
  await p.keyboard.press("Control+j");
  await expect(p.locator(".assistant")).toBeVisible();
  await p.getByTitle("更多操作").click();
  await p.getByText("关闭 AI 写作助手", { exact: true }).click();
  await expect(p.locator(".assistant")).toHaveCount(0);
});

test("删空或撤销至原文后清除待保存状态和草稿，重做重新标记", async ({
  page: p,
}) => {
  const dirty = p.locator(".chosen b");
  await p.keyboard.press("Control+n");
  await p.keyboard.insertText("字");
  await expect(dirty).toHaveCount(1);
  await expect
    .poll(() =>
      p.evaluate(() =>
        Object.keys(localStorage).some((k) => k.startsWith("draft:")),
      ),
    )
    .toBe(true);
  await p.keyboard.press("Backspace");
  await expect(dirty).toHaveCount(0);
  expect(
    await p.evaluate(() =>
      Object.keys(localStorage).some((k) => k.startsWith("draft:")),
    ),
  ).toBe(false);
  await p.keyboard.press("Control+w");
  await expect(p.locator(".tab")).toHaveCount(1);
  await p.keyboard.press("Control+End");
  await p.keyboard.insertText("改");
  await p.keyboard.press("Control+z");
  await expect(dirty).toHaveCount(0);
  await p.keyboard.press("Control+y");
  await expect(dirty).toHaveCount(1);
});

test("正文跟随编辑区宽度，阅读与编辑居中且源码独立", async ({ page: p }) => {
  const check = async () => {
    await expect
      .poll(() =>
        p.locator(".cm-scroller").evaluate((s) => {
          const c = s.querySelector(".cm-content")!.getBoundingClientRect();
          const page = s.closest(".page")!.getBoundingClientRect();
          const pad = Math.max(20, Math.min(64, page.width * 0.04));
          const width = Math.min(1400, s.clientWidth - pad * 2);
          return Math.max(
            Math.abs(parseFloat(getComputedStyle(s).paddingLeft) - pad),
            Math.abs(c.width - width),
            Math.abs(
              c.left -
                s.getBoundingClientRect().left -
                (s.clientWidth - width) / 2,
            ),
            s.scrollWidth - s.clientWidth,
          );
        }),
      )
      .toBeLessThan(2);
  };
  await check();
  await p.getByTitle("收起侧栏").click();
  await check();
  await p.setViewportSize({ width: 1920, height: 900 });
  await expect
    .poll(() =>
      p
        .locator(".cm-image-widget")
        .evaluate((e) => e.getBoundingClientRect().width),
    )
    .toBeGreaterThan(780);
  await check();
  await p.getByTitle("阅读", { exact: true }).click();
  await check();
  await p.getByTitle("展开侧栏").click();
  await p.getByText("Markdown 速查.md").click();
  await expect(p.locator(".katex").first()).toBeAttached();
  await p.setViewportSize({ width: 1320, height: 850 });
  await check();
  await p.getByTitle("更多操作").click();
  await p.getByText("AI 写作助手", { exact: true }).click();
  await check();
  await p.setViewportSize({ width: 760, height: 810 });
  await check();
  await p.keyboard.press("F8");
  await expect(p.locator("footer")).toBeHidden();
  await check();
  await p.keyboard.press("Escape");
  await p.getByTitle("源码", { exact: true }).click();
  await expect(p.locator(".cm-scroller")).toHaveCSS("padding-left", "20px");
  await expect(p.locator(".cm-content")).toHaveCSS("max-width", "none");
});
