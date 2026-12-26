# In-App File Preview — Technical Method & Spike Notes

> 本文件记录为满足 [in-app-preview.TARGET-SPEC.md](in-app-preview.TARGET-SPEC.md) 当前选定的技术路线、已验证的运行期证据、尚未验证的风险点及被排除的替代方案。若后续验证发现路线受阻，可调整本文件，但不得静默放宽 `TARGET-SPEC.md`。

## 1. 整体分层与共享边界

将“触发意图”与“宿主展示载体”解耦，避免为了形式统一把图片、静态 SVG 和可执行 HTML 塞进同一个重型引擎：

1. **共享层（`apps/pi-client`）**
   - 统一预览意图与触发入口：文件链接右键菜单（Desktop 扩展现有 `apps/pi-client/src/ui/features/conversation/markdown/transcriptLinkMenu.ts`；VS Code 通过 `webview/context` 菜单命令透传）以及可选的左键路由，统一指向显式预览动作。
   - 通过 `apps/pi-client/src/shared/model/clientUiCapabilities.ts` 声明宿主支持的预览能力（区分“窗内 HTML 模态预览”与“宿主独立面板预览”），不在共享 UI 中按产品名写条件分支。
   - 文件预览在 `ClientApp` 顶层按需挂载。图片与静态 SVG 复用 `ImageLightbox`、Host 字节加载与 `sanitizeMarkdownSvg`。代码预览复用 Composer 已依赖的 CodeMirror 6，不复用输入框的编辑状态、补全和提交快捷键。只在查看源码时加载查看器和查找功能。高亮复用 Markdown 代码块的语法库，原文只作为文本显示。
   - 预览按链接指定的路径读取，不做模糊文件搜索。Host 按当前 Session 授权，限制文件类型、体积与编码；文本不进入会话、日志或持久化。Desktop 仅加载白名单内的普通 UTF-8 文本（上限 1 MiB，不含点文件、PDF 或二进制），超过 64 Ki 字符只显示原文和行号。
2. **Desktop 端（`apps/desktop`）**
   - 代码与图片共用居中模态窗。下述 HTML 方案尚未接入：必须先满足 §2.3，才能在窗口内启用沙盒 `<iframe>`。
   - 预览 HTML 内容通过 Rust 自定义协议提供（见第 2 节），避免走 32 MiB JSON IPC 传输大文本，同时获得与主窗口彻底分离的响应头 CSP。
3. **VS Code 端（`apps/vscode`）**
   - 图片内联预览共用共享层模态窗；文件链接的 `.html` 与 `.svg` 预览路由到 Extension Host 新增的轻量 `FilePreviewPanel`（基于 `vscode.window.createWebviewPanel`），在编辑区独立 Tab 打开并复用单一面板实例（与现有 `apps/vscode/src/extension/webview-host/SessionPanelManager.ts` 模式一致）。
   - Extension Host 按显示会话的工作目录解析链接，检查实际路径和类型，再通过 `vscode.workspace.fs.readFile` 读取文件。预览页用自己的 CSP，不修改主聊天 Webview 的 `apps/vscode/src/extension/webview-host/createWebviewHtml.ts`。HTML 只进入 `sandbox="allow-scripts"` 的 iframe；静态 SVG 复用原有 SVG 净化和 `<img>` 渲染。可信工具栏只接受当前文档的刷新和打开源码操作，不暴露 Agent / 会话的消息桥接。
   - 不开放文件夹。HTML 的经典 `script[src]` 和 `link[rel=stylesheet]` 可以引用同级普通 `.js` / `.css` 文件；在 Extension Host 校验真实文件仍在同级目录后，只把该资源作为数据传入隔离页。不会解析模块、`fetch`、CSS 的额外本地依赖或目录子路径；不启动服务器。刷新会重新读取主文件和同级资源。主文件和每个同级文件分别限 4 MiB，内嵌资源的 data URL 合计限 8 MiB，重复引用按出现次数计。

## 2. Desktop 端 HTML 隔离通道设计（Rust 自定义协议 + 沙盒 iframe）

### 2.1 机制要点

- **Rust 侧注册只读自定义协议**（如 `frostpi-preview`）：在 Windows WebView2（Tauri v2 默认 HTTP scheme 映射）下对应源 `http://frostpi-preview.localhost`。
- **一次性 / 短生命周期授权令牌**：
  - 用户显式触发预览时，Node 后端按当前显示会话的 `cwd` 完成路径解析、白名单、`realpath`、UNC/设备路径拒绝对齐及体积校验后，向 Rust 登记本次预览条目（分配随机不可预测的 token，绑定单次或当前预览会话生命周期，关闭预览或切换预览时即吊销）。
  - 渲染进程拿到 `http://frostpi-preview.localhost/<token>` 后挂载 `<iframe sandbox="allow-scripts" src="...">`（**严禁**加 `allow-same-origin`，保证 iframe 落入 opaque `"null"` origin）。
  - Rust 协议处理器仅对有效 token 返回 HTML 字节与独立的预览响应头 CSP：
    ```text
    Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' https:; style-src 'unsafe-inline' https:; img-src data: blob: https:; font-src data: https:; connect-src https:;
    ```
  - **关键安全约束**：上述预览 CSP 的 `connect-src` 绝不能包含 `http:` 或 `ipc:`（防止访问 `http://ipc.localhost`）。
- **主文档两处 CSP 同步最小放宽**：
  - `apps/desktop/src-tauri/tauri.conf.json` 与 `apps/desktop/src/renderer/index.html` 的 `<meta http-equiv="Content-Security-Policy">` 均保持 `script-src 'self'`、`img-src`、`connect-src` 等指令不动，仅将 `frame-src` 精准设为 `http://frostpi-preview.localhost frostpi-preview:`（绝不放行 `https:` 或任意外部域）。

### 2.2 已完成的 WebView2 CSP Spike 实测证据

- **测试基线**：`quasi-main@276a562`，`tauri = ~2.12.5`，Windows x64 WebView2，通过 CDP 连接真实打包后的 `frostpi-desktop.exe` 执行自动化探针（实验脚本留存于会话 scratch，代码改动已全部回退）。
- **已验证事实**：
  1. **对照组 `srcdoc` 确认不可行**：`<iframe sandbox="allow-scripts" srcdoc="...">` 继承父文档 `script-src 'self'`，内联 `<script>` 被直接拦截（未收到任何回传消息）。
  2. **自定义协议独立 CSP 生效**：`http://frostpi-preview.localhost/page` 在 `<iframe sandbox="allow-scripts">` 中成功执行内联 `<script>` 与 `onclick` 事件，并成功加载真实外网 HTTPS 脚本（`https://cdn.jsdelivr.net/npm/ms@2.1.3/index.js`），零 CSP 报错。
  3. **Origin 与父 DOM 隔离成立**：iframe 内 `window.origin === "null"`，访问 `window.parent.document.title` 抛出 `SecurityError`。
  4. **主文档 CSP 防线完好**：主文档内尝试注入内联 `<script>`、`<img src="https://example.com/...">` 与 `<iframe src="https://example.com/">` 均继续被拦截（触发 `securitypolicyviolation`）。
  5. **双 CSP 陷阱已定位**：`apps/desktop/src/renderer/index.html` 存在独立于 `tauri.conf.json` 的 `<meta http-equiv="Content-Security-Policy">`（含 `default-src 'none'` 且无 `frame-src`），仅改 `tauri.conf.json` 会被 `<meta>` 拦住。
  6. **Tauri IPC 注入发现**：Tauri v2 初始化脚本会向子 iframe 注入 `window.__TAURI_INTERNALS__`。在 iframe 内主动调用 `window.__TAURI_INTERNALS__.invoke("desktop_request", ...)` 时，Tauri 试图请求 `http://ipc.localhost/desktop_request`，被预览 CSP 的 `connect-src https:;` 在浏览器层拦截（未到达后端）。

### 2.3 实现前必须补完的未验证安全项

- **WebView2 原生 `postMessage` IPC 旁路验证**：上述 Spike 证实了 Tauri 默认 `http://ipc.localhost` 传输被预览 CSP 拦住，但**尚未实测**恶意页面绕开 `__TAURI_INTERNALS__.invoke` 直接调用 `window.chrome.webview.postMessage(...)` 时，Rust 侧是否能触达 `desktop_request` 或 `desktop_connect`（`apps/desktop/src-tauri/src/main.rs` 现有 `authorize(&window)` 检查的是顶层 `window.label() == "main"` 与顶层 `window.url()`，并未单独检查子 frame 来源）。
- **行动要求**：在实现 Rust 自定义协议之前，先用最小探针验证直接 `window.chrome.webview.postMessage` 的行为，并确认 Tauri v2 的 IPC Origin 校验或 Rust 侧请求头/来源检查会**独立拒绝**来自 `Origin: null` 或 `frostpi-preview` 的任何调用，确保不单点依赖预览 CSP。

## 3. VS Code 端 API 调研结论

- 早期 `vscode.previewHtml` 命令已废弃移除，官方替代 API 为 `vscode.window.createWebviewPanel`。
- 新版 VS Code 内置 Integrated Browser 提供 `workbench.action.browser.open` 命令（支持传入 URL / `file://` URI），微软官方扩展 Live Preview 提供 `livePreview.start.preview.atFile`。
- 本路线**不以 `workbench.action.browser.open` 作为主路径**，原因有三：
  1. FrostPi 的 `apps/vscode/package.json` 声明 `engines.vscode: "^1.99.0"`，较老版本 VS Code 与部分第三方 Fork 未必具备该命令；
  2. Remote SSH / WSL 下本机 `file://` 路径交给集成浏览器存在路径与访问差异；
  3. 未来支持对话内惰性 Canvas（内存 HTML 字符串，无磁盘文件）时，Integrated Browser 无法直接消费，而自建 `PreviewPanel` 可零改造复用。

## 4. 已排除的候选方案（防重复走弯路）

- **把图片、静态 SVG、HTML 与未来组件揉进同一个通用渲染引擎**：图片与静态 SVG 已有零脚本 `Blob URL` + `<img>` 链路，塞进 iframe 既重又慢，还会把不同安全等级和生命周期的分支耦合在同一个容器里。
- **在 Desktop 使用 `<iframe srcdoc>` 或 `blob:` URL 渲染带 JS 的 HTML**：已通过实测证实会继承父文档 `script-src 'self'` 导致内联脚本失效；而为了预览去放宽主文档 `script-src` 会破坏 Mermaid/Markdown 防 XSS 红线。
- **在 Desktop 使用 Tauri v2 `multiwebview`（单窗口多原生子 WebView）**：依赖 `unstable` feature，且 Windows WebView2 下原生子视图存在永远压住 HTML DOM 浮层、坐标与缩放同步复杂等问题，维护成本过高。
- **Desktop 第一版采用右侧分屏面板（原型方案 B）或窗内可拖拽浮窗（原型方案 C）**：
  - 原型评审结论（基于默认 `1100px` 窗口宽度与“快速查看产出、不跳外部浏览器”的核心诉求）：右侧分屏会显著挤压左侧聊天区代码块/表格，且图片与 HTML 形态分裂；可拖拽浮窗操作负担高于模态窗。
  - 若未来在 Desktop 中出现高频“边看 HTML 边在下方输入修改指令”的需求，由于预览内容组件与外层模态壳解耦，后续可在模态窗顶栏追加“停靠右侧”切换，无需推翻第一版。
- **Desktop 端用独立 OS 子窗口（`WebviewWindow`）承载 HTML 预览**：虽然隔离彻底且无需改动主文档 `frame-src`，但用户明确偏好窗内一体化悬浮模态体验（避免再多出一个独立窗口），且自定义协议方案已在 WebView2 上跑通。仅在 2.3 节安全补测若暴露无法在 Rust 侧封堵的同 WebView2 子 frame IPC 旁路时，才将独立 `WebviewWindow` 重新拉回作为兜底方案。
