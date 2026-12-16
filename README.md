# Inkwell 0.4.0

面向 Windows x64 的本地 Markdown 编辑器。Tauri 2 提供桌面窗口和 Rust 文件操作，React 负责界面，CodeMirror 6 维护各标签页的文本、选区和撤销历史。

## 开始写作

本次构建的免安装版在 `release/0.4.0/Inkwell.exe`，需要 Windows WebView2 运行时。也可运行同目录中的 x64 安装程序。构建产物未签名。

第一次启动会在 `%LOCALAPPDATA%\app.inkwell.editor\示例文稿` 下补齐缺失的示例文档和插图。这里的示例是可编辑的本地文件。点击右上角的更多菜单打开个人文件，或在侧栏选择工作目录。

此后启动时会重新打开上次的工作目录和标签页，恢复当前文档、各页的编辑模式、光标或选区及纵向滚动位置。关闭最后一个标签后会保留空白页。升级前的版本没有记录会话，因此升级后首次启动仍显示示例。

桌面版将路径和位置保存在 `%LOCALAPPDATA%\app.inkwell.editor\session-v1.json`，不在该文件中保存正文。恢复时读取磁盘上的最新内容，跳过无法打开的路径并提示。退出时选“不保存”会丢弃修改，已保存过的文件下次仍从磁盘打开。浏览器预览只能重新读取示例文件。

| 快捷键 | 操作 |
| --- | --- |
| Ctrl + N / O | 新建 / 打开文档 |
| Ctrl + Shift + O | 打开文件夹 |
| Ctrl + S / Ctrl + Shift + S | 保存 / 另存为 |
| Ctrl + W | 关闭当前文档 |
| Ctrl + / | 切换源码与即时编辑 |
| Ctrl + F | 查找与替换 |
| Ctrl + B / I | 加粗 / 斜体 |
| Ctrl + , | 外观设置 |
| Ctrl + Enter | 在写作要求输入框中生成结果 |
| F8 / Esc | 切换专注模式 / 退出专注 |

用右下角的按钮进入阅读模式。即时编辑会隐藏格式标记，需要精确控制标记或修改 YAML 时请切换到源码。文档大纲按井号标题生成。默认禁用外部链接跳转和远程图片加载。可引用当前文档目录及子目录的本地图片，另存到别处时需相应迁移图片。粘贴的图片默认以内嵌数据保存。

## LaTeX 命令补全和公式片段

在即时编辑或源码模式下输入反斜杠和命令开头，例如 `\alp`。用 ↑ 或 ↓ 选择候选，Tab 或 Enter 确认，Esc 取消。正文中确认后自动包裹一对 `$`。已有 `$…$` 或 `$$…$$` 公式内只插入命令。点击已渲染的公式可继续编辑，把光标移出公式后恢复排版。代码块和行内代码不触发补全。

| 输入 | 用途 |
| --- | --- |
| `\frac`、`\sqrt` | 分式、平方根 |
| `\int`、`\sum`、`\prod`、`\lim` | 定积分、求和、连乘、极限 |
| `\matrix`、`\pmatrix`、`\bmatrix` | 2 × 2 矩阵，无括号、圆括号或方括号 |
| `\cases` | 分段函数 |

插入片段后直接输入即可覆盖选中的示例值。Tab 切到下一处，Shift + Tab 返回上一处。补全在本机运行，无需配置 AI。

## AI 写作助手

点击桌面版右上角的「更多操作」→「AI 写作助手」打开侧栏。不配置接口也能正常离线写作。浏览器预览不连接模型。

1. 填写兼容 Chat Completions 的 API 地址和服务端提供的模型 ID。支持带版本号的基础地址，例如 `https://example.com/v1`，也可填写完整的 `/chat/completions` 端点。本机服务可用 `http://localhost:11434/v1`，请按本机实际配置修改。应用不包含模型。
2. 如服务需要认证，输入 API 密钥并点“使用此配置”。Windows 桌面版默认勾选“记住密钥”，重启后会自动使用该接口的密钥。旧版没有保存密钥，升级后首次配置仍需输入一次。保存设置不会发起网络请求。
3. 选中文本后使用协作、翻译、润色或摘要。协作也可仅发送写作要求，例如“拟一份三段式提纲”。点击生成前核对接收服务和发送范围。整篇文档需手动选择，包含文档头、代码和内嵌数据。云端服务可能收费，请避免提交敏感素材。
4. 预览后可复制、替换、追加或插入。点击“继续修改这一版”后输入新要求，下一次请求以此前结果为素材。助手不保留完整对话。切换文档、关闭侧栏或进入专注模式会清空当前预览并停止等待响应。停止请求不保证上游停止计费。
5. 插入和替换可以用 Ctrl + Z 一次撤销。原文变化后无法直接写回旧结果。提交的素材与指令合计上限 512 KiB，响应超时为 120 秒。

### 管理密钥

- 密钥由 Rust 端通过 keyring 存入 Windows 凭据管理器。前端只记住接口地址和模型名称。请勿把密钥拼进地址或模型名称。
- 密钥按完整的请求端点区分，切换同一接口的模型无需重新输入。更换接口时原接口的密钥继续保留，切回对应地址即可复用。输入框留空会沿用已保存的密钥，填入新值后应用即可替换。
- 取消勾选“记住密钥”并应用后，会删除该接口已保存的密钥，仅在当前会话使用。关闭应用或切换至其他接口会清除临时密钥。
- “删除密钥”立即删除输入框中接口地址对应的密钥。“清除配置”一并删除当前已配置接口的密钥、地址和模型。若不再使用某个服务，可在切换前先删除密钥。

## 保存与恢复

- 新文档删回空白、已有文档撤销至上次保存的原文时，清除待保存标记、恢复草稿与自动保存计时器。
- 首次保存新文档时选择位置。已有文件停止输入约 1.4 秒后自动写回。关闭确认时暂停自动保存，选择“不保存”只丢弃尚未写入磁盘的修改。
- 仅支持 UTF-8 文档。保留 BOM 和常规 LF、CRLF 或 CR 换行。混合换行的文件编辑后会采用第一处换行风格。
- 应用重新获得焦点时检查磁盘内容。写入时在同目录暂存并同步，替换前比对原文。检测到冲突时请另存副本，再重新打开原文件。比对和替换之间仍存在短暂的并发写入窗口。
- 草稿在停止输入约 180 毫秒后暂存于本机 WebView 存储，恢复时作为独立的未命名副本打开，需自行选择保存位置。存储空间有限，超大文档和内嵌图片可能超出配额。草稿不能替代备份或版本历史。

## 开发与验证

Windows 开发环境使用 Node.js 24、npm、Rust stable MSVC、Visual Studio C++ 工具、Windows SDK 和 WebView2。交互测试使用本机 Edge。首次运行脚本自动执行 npm ci。本机 Rust 安装在用户目录，脚本仅为当前进程配置 PATH 和 npm 缓存。

在项目根目录打开 PowerShell 7，按需执行下列命令。

```powershell
./Inkwell.ps1 dev
./Inkwell.ps1 test
./Inkwell.ps1 build
./Inkwell.ps1 package
```

- dev 启动桌面开发环境。单独运行 npm run dev 可查看浏览器预览，保存操作会下载副本。
- test 运行 TypeScript 检查、前端生产构建、Playwright 和 Rust 测试。输入法测试使用 Chromium 组合事件模拟。
- build 生成 `src-tauri/target/release/inkwell.exe`。package 还会在 `src-tauri/target/release/bundle/nsis` 下生成安装程序。release 目录是本次交付的快照。
- 正式发布前需在真实输入法和不同 Windows 缩放比例下复核，并验证安装、升级和卸载。

## 持续集成

`.github/workflows/ci.yml` 在推送和拉取请求时自动运行。两个 Windows 任务分别执行 npm 锁定安装、TypeScript 检查、Vite 构建及 Edge 交互测试，以及 Rust 格式检查和锁定依赖的单元测试。AI 测试使用模拟接口，不需要 API 密钥。CI 不发布安装包。

## 代码导航

| 位置 | 职责 |
| --- | --- |
| src/editor/latex.ts | 公式补全、片段与即时编辑 |
| src/editor/editor.ts | CodeMirror 扩展、视图切换、字数与大纲、草稿和保存队列 |
| src/workspace/workspace.ts | 标签页、打开目录、恢复、冲突与关闭流程 |
| src/workspace/files.ts | Tauri 命令及浏览器预览适配 |
| src/App.tsx、src/styles/global.css | 中文界面、快捷键、排版与四套主题 |
| src-tauri/src/lib.rs | Rust 文件选择、受限图片协议、写入与测试 |
| public/mark.svg、public/samples/ | 图标、示例文稿、原创湖景 SVG |
| src/workspace/session.ts、src-tauri/src/session.rs | 会话保存与恢复 |
| src/ai/Assistant.tsx、src/ai/Assistant.css | AI 侧栏、预览与受控写回 |
| src-tauri/src/credentials.rs | 密钥保存、按端点读取与删除 |
| src-tauri/src/ai.rs | 模型请求、取消、接口地址与响应校验 |
| `tests/fixtures/tauri.ts` | 浏览器测试共用的 Tauri 模拟环境 |
| `tests/` | Playwright 回归测试，覆盖编辑器、AI、LaTeX 和会话恢复 |

## 组件与范围

项目使用官方 create-tauri-app 模板。[Live Markdown Core](https://github.com/getlatentic/live-markdown) 采用 MIT 许可，提供 CodeMirror 6 的即时渲染、表格、数学公式等扩展。Inkwell 使用底层编辑扩展并固定其版本，升级时需验证 editorSurface 子模块。视图通过 Compartment 重新配置，原文和撤销栈保持在同一个编辑器状态中。原生对话框使用 rfd，文件暂存使用 tempfile。前端依赖许可在构建后写入 dist/THIRD-PARTY.md。

本版以单机编辑为主。未实现跨文件搜索、历史版本管理、独立图片资源管理、PDF 和 Word 导出。未加入 Git、双链管理或文献管理。
