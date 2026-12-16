import { installTauri } from "./fixtures/tauri";
import { test, expect } from "@playwright/test";
test.beforeEach(async ({ page: p }) => {
  await installTauri(p, "assistant");
  await p.goto("/");
  await expect(p.locator(".cm-content")).toHaveText("保留。湖畔");
  await p.keyboard.press("Control+End");
  await p.keyboard.press("Shift+ArrowLeft");
  await p.keyboard.press("Shift+ArrowLeft");
  await p.getByTitle("更多操作").click();
  await p.getByRole("button", { name: "AI 写作助手", exact: true }).click();
  await p.getByLabel("API 地址").fill("http://localhost:11434/v1");
  await p.getByLabel("模型名称").fill("example");
  await p.getByLabel("API 密钥").fill("placeholder-test-value");
  await p.getByText("使用此配置").click();
});
test("只发送选区，翻译可预览、继续修改、替换和一次撤销", async ({
  page: p,
}) => {
  expect(await p.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    "placeholder-test-value",
  );
  await p.getByRole("button", { name: "翻译", exact: true }).click();
  await p.getByText("生成翻译").click();
  await expect(p.locator(".ai-result pre")).toHaveText("Lakeside");
  expect(await p.evaluate(() => sessionStorage.lastContext)).toBe("湖畔");
  await expect(p.locator(".cm-content")).toHaveText("保留。湖畔");
  await p.getByText("继续修改这一版").click();
  await p.getByLabel("写作要求").fill("更简短");
  await p.getByText("生成建议").click();
  await expect
    .poll(() => p.evaluate(() => sessionStorage.lastContext))
    .toBe("Lakeside");
  await p.getByText("替换选区").click();
  await expect(p.locator(".cm-content")).toHaveText("保留。Lakeside");
  await p.keyboard.press("Control+z");
  await expect(p.locator(".cm-content")).toHaveText("保留。湖畔");
  await expect(p.locator(".chosen b")).toHaveCount(0);
  await p.waitForTimeout(1600);
  expect(await p.evaluate(() => localStorage.wrote)).toBeUndefined();
});
test("停止请求后忽略迟到的结果，修改原文后禁止覆盖", async ({ page: p }) => {
  await p.getByLabel("写作要求").fill("等待");
  await p.getByText("生成建议").click();
  await p.getByText("停止生成").click();
  await p.waitForTimeout(650);
  expect(await p.evaluate(() => sessionStorage.stopped)).toBe("yes");
  await expect(p.locator(".ai-result")).toHaveCount(0);
  await p.getByText("生成建议").click();
  await p.locator(".cm-content").click();
  await p.keyboard.insertText("新");
  await expect(p.getByText(/原文已更改/)).toBeVisible();
  await expect(p.getByText("替换选区")).toHaveCount(0);
});
test("仅发送要求，结果可插入，切换地址清空密钥", async ({ page: p }) => {
  await p.getByLabel("发送范围").selectOption("none");
  await p.getByLabel("写作要求").fill("给一个标题");
  await p.getByText("生成建议").click();
  await p.getByText("在原光标处插入").click();
  expect(await p.evaluate(() => sessionStorage.lastContext)).toBe("");
  await expect(p.locator(".cm-content")).toHaveText("保留。Lakeside湖畔");
  await p.getByTitle("接口设置").click();
  await p.getByLabel("API 地址").fill("https://example.com/v1");
  await expect(p.getByLabel("API 密钥")).toHaveValue("");
});

test("默认记住密钥，设置不回显，切换会话保存和删除", async ({ page: p }) => {
  await p.getByTitle("接口设置").click();
  await expect(p.getByPlaceholder("已保存，留空沿用原密钥")).toHaveValue("");
  await expect(p.getByLabel("记住密钥")).toBeChecked();
  await p.getByLabel("模型名称").fill("another");
  await p.getByLabel("记住密钥").uncheck();
  await p.getByText("使用此配置").click();
  await p.getByTitle("接口设置").click();
  await expect(p.getByPlaceholder("本次运行有效，留空沿用")).toHaveValue("");
  await expect(p.getByLabel("记住密钥")).not.toBeChecked();
  await p.getByText("删除密钥").click();
  await expect(p.getByPlaceholder("输入 API 密钥")).toHaveValue("");
  await p.getByText("清除配置").click();
  await expect(p.getByLabel("API 地址")).toHaveValue("");
});
