import { installTauri } from "./fixtures/tauri";
import { test, expect } from "@playwright/test";

async function mockDesktop(p: import("@playwright/test").Page) {
  await installTauri(p, "session");
  await p.goto("/");
  await expect(p.locator(".tab")).toHaveCount(1);
}
test("恢复工作目录、标签顺序、选区和独立滚动位置，跳过失效路径", async ({
  page: p,
}) => {
  await mockDesktop(p);
  await p.keyboard.press("ArrowRight");
  await p.locator(".tree [title='打开文件夹']").click();
  await p.getByText("长文.md").click();
  await p.keyboard.press("Control+/");
  await p.keyboard.press("Control+Home");
  await p.keyboard.press("Shift+End");
  const scroller = p.locator(".cm-scroller");
  await expect(p.getByText(/第 1 行，第 11 列/)).toBeVisible();
  await scroller.evaluate((e) => (e.scrollTop = 1280));
  const top = () => scroller.evaluate((e) => e.scrollTop);
  await expect
    .poll(() =>
      p.evaluate(
        () => JSON.parse(sessionStorage.state || "{}").tabs?.[1]?.scroll,
      ),
    )
    .toBeGreaterThan(1000);
  const saved = await top();
  await p.evaluate(() => sessionStorage.removeItem("written"));
  await p.reload();
  await expect(p.locator(".tab.chosen")).toContainText("长文.md");
  await expect(p.locator(".tree")).toContainText("笔记");
  await expect.poll(() => p.evaluate(() => sessionStorage.written)).toBe("yes");
  await expect.poll(top).toBe(saved);
  await expect
    .poll(() => p.evaluate(() => getSelection()?.toString()))
    .toBe("abcdefghij");
  await p.locator(".tab").first().click();
  await expect(p.getByText(/第 1 行，第 2 列/)).toBeVisible();
  await expect.poll(top).toBe(0);
  await p.locator(".tab").last().click();
  await expect.poll(top).toBe(saved);
  await p.evaluate(() => (sessionStorage.short = "1"));
  await p.reload();
  await expect(p.locator(".tab")).toHaveCount(1);
  await expect(p.locator(".cm-content")).toHaveText("新");
  await expect(p.getByText(/第 1 行，第 2 列/)).toBeVisible();
  await expect(p.getByText(/无法恢复 湖畔手记/)).toBeVisible();
  expect(await p.evaluate(() => sessionStorage.calls)).toBe("1");
});

test("主动关闭示例后下次启动保留空白标签", async ({ page: p }) => {
  await p.goto("/");
  await expect(p.locator(".tab")).toContainText("湖畔手记");
  await p.keyboard.press("Control+w");
  await expect(p.locator(".tab")).toContainText("未命名");
  await p.reload();
  await expect(p.locator(".tab")).toContainText("未命名");
  await p.keyboard.press("Control+n");
  await expect(p.locator(".tab.chosen")).toContainText("未命名 2");
});

test("退出保存新文档并放弃已有文件的修改，重启仍保留两个标签", async ({
  page: p,
}) => {
  await mockDesktop(p);
  await p.keyboard.insertText("放弃修改");
  await p.keyboard.press("Control+n");
  await p.keyboard.insertText("新建");
  await p.evaluate(async () => {
    const path = "/src/workspace/workspace.ts";
    (await import(path)).book.exit();
  });
  await p.getByRole("button", { name: "不保存", exact: true }).click();
  await p.getByRole("button", { name: "保存", exact: true }).click();
  await expect.poll(() => p.evaluate(() => !!sessionStorage.closed)).toBe(true);
  const saved = await p.evaluate(() => JSON.parse(sessionStorage.closed));
  expect(saved.tabs.map((t: { name: string }) => t.name)).toEqual([
    "湖畔手记.md",
    "长文.md",
  ]);
  expect(saved.active).toBe(saved.tabs[1].key);
  await p.reload();
  await expect(p.locator(".tab")).toHaveCount(2);
  await expect(p.locator(".tab.chosen")).toContainText("长文.md");
  await p.locator(".tab").first().click();
  await expect(p.locator(".cm-content")).not.toContainText("放弃修改");
});
