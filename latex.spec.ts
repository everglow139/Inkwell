import { test, expect, type Page } from "@playwright/test";
test.beforeEach(async ({ page: p }) => {
  await p.goto("/");
  await expect(p.locator(".cm-heading--1")).toBeVisible();
  await p.keyboard.press("Control+n");
  await expect(p.locator(".cm-content")).toBeFocused();
});
async function choose(p: Page, cmd: string, label: string, key = "Tab") {
  await p.keyboard.type("\\" + cmd);
  await expect(
    p.locator(
      ".cm-tooltip-autocomplete [aria-selected=true] .cm-completionLabel",
    ),
  ).toHaveText("\\" + label);
  await p.keyboard.press(key);
}
async function source(p: Page) {
  if (!(await p.locator(".source").count()))
    await p.keyboard.press("Control+/");
  return p.locator(".cm-content").innerText();
}
test("命令补全自动补一对行内定界符，点击公式可继续输入", async ({
  page: p,
}) => {
  await choose(p, "alp", "alpha", "Enter");
  await expect(p.locator(".katex")).toBeVisible();
  await p.locator(".katex").click();
  await expect(p.locator(".cm-content")).toContainText("\\alpha");
  await p.keyboard.type("+");
  await choose(p, "bet", "beta");
  await p.keyboard.press("ArrowRight");
  await expect(p.locator(".katex")).toBeVisible();
  expect((await source(p)).trim()).toBe("$\\alpha+\\beta$");
});
test("分式跳转、回退和替换，公式内不重复添加定界符", async ({ page: p }) => {
  await p.keyboard.type("$");
  await choose(p, "fra", "frac");
  await p.keyboard.type("x");
  await p.keyboard.press("Tab");
  await p.keyboard.press("Shift+Tab");
  await p.keyboard.type("z");
  await p.keyboard.press("Tab");
  await p.keyboard.type("y");
  await p.keyboard.press("Tab");
  await p.keyboard.type("$");
  await expect(p.locator(".katex .mfrac")).toBeVisible();
  expect((await source(p)).trim()).toBe("$\\frac{z}{y}$");
});
test("直接插入矩阵并跳过四个元素", async ({ page: p }) => {
  await choose(p, "bmat", "bmatrix");
  for (const c of "1234") {
    await p.keyboard.type(c);
    await p.keyboard.press("Tab");
  }
  await expect(p.locator(".katex")).toBeVisible();
  expect((await source(p)).trim()).toBe(
    "$\\begin{bmatrix} 1 & 2 \\\\ 3 & 4 \\end{bmatrix}$",
  );
});
test("源码模式的多行独立公式，替换积分上下限", async ({ page: p }) => {
  await p.keyboard.press("Control+/");
  await p.keyboard.insertText("$$\n\n$$");
  await p.keyboard.press("ArrowUp");
  await choose(p, "int", "int");
  for (const c of ["0", "1", "g(t)", "t"]) {
    await p.keyboard.type(c);
    await p.keyboard.press("Tab");
  }
  expect((await source(p)).trim()).toBe(
    "$$\n\\int_{0}^{1} g(t)\\,\\mathrm{d}t\n$$",
  );
  await p.keyboard.press("Control+End");
  await p.keyboard.press("Control+/");
  await expect(p.locator(".katex")).toBeVisible();
});
test("代码和路径不弹窗，取消补全保留输入", async ({ page: p }) => {
  await p.keyboard.press("Control+/");
  for (const s of ["C:\\alp", "$$ \\alpha $$ ", "\x60code\x60"]) {
    await p.keyboard.press("Control+a");
    await p.keyboard.insertText(s);
    if (s.startsWith("\x60")) {
      await p.keyboard.press("ArrowLeft");
      await p.keyboard.type("\\alp");
    } else if (s.startsWith("C")) await p.keyboard.type("h");
    else {
      await p.keyboard.type("\\alp");
      await expect(p.locator(".cm-tooltip-autocomplete")).toBeVisible();
      await p.keyboard.press("Escape");
    }
    await p.waitForTimeout(250);
    await expect(p.locator(".cm-tooltip-autocomplete")).toHaveCount(0);
  }
  await p.keyboard.press("Control+a");
  await p.keyboard.insertText("\x60\x60\x60js\n\n\x60\x60\x60");
  await p.keyboard.press("ArrowUp");
  await p.keyboard.type("\\alp");
  await p.waitForTimeout(250);
  await expect(p.locator(".cm-tooltip-autocomplete")).toHaveCount(0);
});

test("撤销一次恢复补全前的命令", async ({ page: p }) => {
  await choose(p, "sqr", "sqrt");
  await p.keyboard.press("Control+z");
  await expect(p.locator(".cm-content")).toHaveText("\\sqr");
});
test("点击多行独立公式后在结束标记前补全", async ({ page: p }) => {
  await p.keyboard.insertText("$$\nx\n$$\n");
  await p.locator(".katex").click();
  await p.keyboard.type("+");
  await choose(p, "alp", "alpha");
  expect((await source(p)).trim()).toBe("$$\nx+\\alpha\n$$");
});
