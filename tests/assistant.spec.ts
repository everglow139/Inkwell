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
  await expect(p.locator(".ai-markdown")).toHaveText("Lakeside");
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

test("问答默认只发送问题，可选择原文并基于回答追问", async ({ page: p }) => {
  await p.getByRole("button", { name: "问答", exact: true }).click();
  const send = p.locator(".assistant .send");
  const input = p.getByLabel("问题", { exact: true });
  await expect(send).toBeDisabled();
  await input.fill("湖畔是什么意思？");
  await send.click();
  await expect(p.getByText("AI 回答", { exact: true })).toBeVisible();
  expect(await p.evaluate(() => sessionStorage.lastContext)).toBe("");
  await expect(p.locator(".ai-markdown")).toHaveText("Lakeside");
  await expect(p.locator(".ai-result").getByText(/替换|插入|追加/)).toHaveCount(
    0,
  );
  await p.getByLabel("发送范围").selectOption("selection");
  await input.fill("选中了什么？");
  await send.click();
  await expect
    .poll(() => p.evaluate(() => sessionStorage.lastContext))
    .toBe("湖畔");
  await p.getByText("基于这条回答追问").click();
  await expect(input).toHaveValue("");
  await input.fill("举个例子");
  await send.click();
  await expect
    .poll(() => p.evaluate(() => sessionStorage.lastContext))
    .toBe("Lakeside");
  await expect(p.locator(".cm-content")).toHaveText("保留。湖畔");
});

test("问答渲染 Markdown 并将大图从文字中分离，附图需明确选择", async ({
  page: p,
}) => {
  await p.getByRole("button", { name: "问答", exact: true }).click();
  await p.evaluate(async () => {
    const path = "/src/workspace/workspace.ts";
    const view = (await import(path)).book.current.view;
    const insert = "![图](data:image/png;base64," + "A".repeat(540000) + ")";
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert },
      selection: { anchor: 0, head: insert.length },
    });
  });
  await p.getByLabel("发送范围").selectOption("selection");
  const check = p.getByRole("checkbox", { name: /附带 1 张图片/ });
  await expect(check).not.toBeChecked();
  const input = p.getByLabel("问题", { exact: true });
  await input.fill("测试排版");
  await p.locator(".assistant .send").click();
  await expect(p.locator(".ai-markdown h2")).toHaveText("标题");
  await expect(p.locator(".ai-markdown strong")).toHaveText("重点");
  await expect(p.locator(".ai-markdown img,.ai-markdown script")).toHaveCount(
    0,
  );
  expect(await p.evaluate(() => sessionStorage.imageSize)).toBe("0");
  await check.check();
  await input.fill("这是什么图？");
  await p.locator(".assistant .send").click();
  await expect
    .poll(() => p.evaluate(() => Number(sessionStorage.imageSize)))
    .toBeGreaterThan(524288);
  expect(await p.evaluate(() => sessionStorage.lastContext)).toBe("[图片 1]");
});

test("无选区也能点选文档缩略图，只发送本次所选图片", async ({ page: p }) => {
  await p.locator(".cm-content").click();
  await p.keyboard.press("Control+End");
  await p.keyboard.insertText(
    "\n\n![图](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=)\n\n结尾",
  );
  await p.getByRole("button", { name: "问答", exact: true }).click();
  await p.getByLabel("发送范围").selectOption("images");
  const item = p.getByRole("button", { name: "图片 1", exact: true });
  await expect
    .poll(() =>
      item.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBe(1);
  await p.getByLabel("问题", { exact: true }).fill("描述图片");
  const send = p.locator(".assistant .send");
  await expect(send).toBeDisabled();
  await item.click();
  await expect(item).toHaveAttribute("aria-pressed", "true");
  await send.click();
  await expect(p.locator(".ai-markdown")).toHaveText("Lakeside");
  expect(await p.evaluate(() => sessionStorage.lastContext)).toBe("");
  expect(
    await p.evaluate(() => Number(sessionStorage.imageSize)),
  ).toBeGreaterThan(0);
  await expect(item).toHaveAttribute("aria-pressed", "false");
});
