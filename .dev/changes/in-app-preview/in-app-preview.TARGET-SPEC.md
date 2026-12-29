# In-App Artifact Preview — Target Specification

> 本文件定义稳定目标与硬约束：只要换一种实现方式仍需满足这些要求，就属于本文件；具体技术路线与 Spike 细节见 [in-app-preview.METHOD.md](in-app-preview.METHOD.md)。

## 1. 问题与动机

当前 FrostPi 在点击对话里引用的可视化文件时，存在两处明显体验断层：

1. **Desktop 端每次都会跳去外部程序**：在 `apps/desktop/src/main/openReferencedLocation.ts` 中，`.html`、`.htm`、`.svg` 以及图片文件（`.png` / `.jpg` / `.webp` 等）全部通过 `native.openPath` 交给系统默认浏览器或看图软件打开。用户在查看 Agent 生成的单页报告、可视化图表或 SVG 架构图时，必须频繁切出应用并占用额外桌面窗口。
2. **VS Code 端默认以文本源码打开 `.html` 与 `.svg`**：在 `apps/vscode/src/extension/conversation/openReferencedLocation.ts` 中，`openTextDocument` 会将 `.html` 和 `.svg` 作为文本文件在编辑器里打开源码（虽然较新版 VS Code 对 HTML 提供了编辑器顶栏的 Preview 按钮，但仍需二次点击；`.svg` 默认也只显示 XML 源码）。
3. **为后续“对话内惰性 Canvas”铺路**：未来 FrostPi 计划支持 Agent 在对话中提供可点击展开的只读可视化卡片（类似现有远程 Markdown 图片的惰性占位交互）。本次改动不实现 Agent 侧 Canvas 协议，但应沉淀出干净的“应用内只读预览”入口，避免未来新增触发来源时重写底层预览通道。

## 2. 预期行为与范围

### 2.1 支持的内容类型与展示能力

1. **位图图片与静态 SVG（零脚本媒体）**
   - 支持预览对话内联 Markdown 图片以及本地引用的图片 / `.svg` 文件。
   - 预览视图支持基础检视操作（鼠标滚轮缩放、左键拖拽平移、复位/适应窗口；具体工具栏细节可在实现阶段按现有 UI 风格收敛）。
   - 保持现有 SVG 安全基线：静态 SVG 经既有净化链路去除 `<script>` 后渲染，不直接注入 FrostPi 主对话 DOM。
2. **单页 HTML（允许内部 JS 交互与外部 HTTPS CDN）**
   - 支持预览自包含或引用外部 HTTPS CDN 库（如图表库、样式库）的**单页** HTML 文件。
   - 页面内部允许正常的客户端 JS 交互（图表悬停、Tab 切换、动画、本地页面内状态变化等）。
   - **对 Agent / 会话严格只读**：预览页面的内部状态与交互不会影响 Pi Agent、对话历史或 FrostPi 会话状态；Agent 也不感知预览内部发生了什么。

### 2.2 触发方式与逃生舱

- **按需惰性激活**：仅在用户显式触发时加载并挂载预览内容，关闭即销毁，不在对话消息流中常驻挂载 HTML 渲染实例。
- **右键预览入口**：对话中的可预览文件链接支持通过右键菜单显式选择“在 FrostPi 内预览”。
- **可选的左键行为配置**：允许用户配置点击受支持文件链接时是否走应用内预览（具体默认值与配置键设计见第 6 节待拍板问题）。
- **外部打开逃生舱**：无论当前采用应用内预览与否，预览界面都必须保留直接“用外部程序打开 / 打开源码”的入口，以便用户处理多文件网页、需要完整浏览器 DevTools 或编辑源码的场景。

### 2.3 双端展示形态契约

FrostPi 的两个产品不强行共用同一种物理窗口形态，而是各自顺应宿主工作区习惯（与 `apps/pi-client/src/shared/model/clientUiCapabilities.ts` 的现有能力声明模式一致）：

- **Desktop 端**：在主窗口内部以**居中悬浮模态窗**（与对话滚动区解耦，带背景遮罩，支持 `Esc` 或点击遮罩快速关闭）统一承接图片、静态 SVG 与单页 HTML 预览，避免打开外部浏览器。
  - 交互形态已通过 [prototypes/preview-overlay-prototype.html](prototypes/preview-overlay-prototype.html) 的 A/B/C 对比评审，确认第一版采用 **A（居中悬浮模态窗）**。该确认覆盖弹出位置、阻断式快速检视手感与触发入口，不锁定原型中的文案、像素尺寸或视觉样式细节。
- **VS Code Extension 端**：考虑到 FrostPi 聊天视图常驻于较窄的侧边栏，单页 HTML 与 SVG 预览不在侧边栏内硬塞窄模态窗，而是在 **VS Code 编辑区独立 Tab** 中打开；Markdown 内联图片继续沿用共享的悬浮放大模态窗，二进制图片链接可保留 VS Code 原生看图打开行为。

### 2.4 明确的非目标（Non-Goals）

本次改动**不做**以下内容：

- **不做对话流内自动嵌入的常驻 Canvas / iframe**，也不设计 Agent 输出 Canvas 的 Markdown 特殊语法、提示词约定或 Pi Extension Tool 协议。
- **不做预览到 Agent 的双向通信**（不引入组件回传消息、事件回调或通用外部 Component 插件注册机制）。
- **不做多文件本地网页托管与复杂路由**（不启动本地静态文件服务器来解析 `./app.js` / `./style.css` 等同目录多文件相对依赖，不支持 SPA 多页路由）。
- **不做 Desktop 右侧分屏面板或窗内可拖拽浮窗**（第一版锁定居中模态窗；仅在结构上避免把预览内容区与外层模态壳死绑，保留未来按需增加“停靠右侧”切换的余地）。

## 3. 架构、安全与双端维护约束

任何可接受的实现都必须同时满足以下约束：

1. **主对话文档 CSP 红线不可削弱**
   - 依据 `apps/pi-client/src/ui/features/conversation/markdown/markdown.SPEC.md`，主对话文档（Mermaid 与 Markdown 自动渲染面）必须继续保持严格的 `script-src`（禁止 `'unsafe-inline'`），并且不得对主文档放开远程 `img-src`、`font-src`、`style-src`、`connect-src` 或任意远程 `frame-src`。
   - 预览单页 HTML 所需的宽松执行策略（允许内联脚本与外部 HTTPS CDN）必须被严格限制在与主对话隔离的独立源或独立 Webview 上下文中。
2. **预览沙盒与宿主完全隔离**
   - 预览中的任意 HTML/JS 不得读取或修改 FrostPi 主对话 DOM，不得访问 `acquireVsCodeApi`、Tauri 后端 IPC（如 `desktop_request` / `desktop_connect`）或任何宿主原生操作，也不得借预览通道读取未经本次显式授权的任意本地文件。
   - 不得仅依赖单层浏览器约束来防守后端 IPC；宿主后端必须独立拒绝来自非授权调用源的请求。
3. **文件解析与路径安全沿用现有基线**
   - 相对路径仅基于当前显示会话的 `cwd` 解析（不读取前台 Project 或进程 `cwd`）。
   - 必须保留符号链接 `realpath` 校验、允许文件类型校验、Windows UNC 共享路径与设备命名空间（`\\?\`、`\\.\`）拒绝策略，以及明确的文件体积上限（Desktop 端需避免触发 32 MiB JSON 传输上限，见 `apps/desktop/SPEC.md`）。
4. **双端共享边界与独立开发原则**
   - 遵守 `AGENTS.md` 与 `apps/pi-client/SPEC.md`：`apps/pi-client/src/core`、`src/host`、`src/ui` 不得直接导入 VS Code、Tauri 或产品入口模块；双端差异仅通过 `ClientHost` 与 `ClientUiCapabilities` 显式声明。
   - 开发、构建或验证 VS Code 插件侧预览功能不得依赖构建或运行 Desktop 应用。
   - 新增或修改 FrostPi 设置项时，定义与默认值归属 `apps/vscode/package.json`，并同步运行 `node apps/pi-client/scripts/generate-setting-defaults.mjs`。

## 4. 验收标准与验证归属

### 4.1 Agent 负责的客观验证

- **功能通路**：
  - Desktop 与 VS Code 端分别能通过右键菜单触发 `.html`、`.svg` 文件的应用内预览；点击“外部打开 / 打开源码”逃生舱按既有链路正常工作。
  - Desktop 模态窗打开与关闭（`Esc`、点击遮罩、关闭按钮）后正确销毁预览实例并恢复焦点；切换会话时不串显示旧会话的未授权预览。
  - 媒体预览（图片与静态 SVG）支持缩放、平移与复位，且继续经由既有 SVG 净化逻辑剥离脚本。
  - 单页 HTML 预览内联脚本与事件交互可执行；在允许联网环境下可加载外部 HTTPS 资源。
- **安全与边界回归**：
  - 主对话文档仍阻止内联 `<script>`、远程 `<img>` 与远程 `<iframe>`（触发 CSP 拦截）。
  - 预览 HTML 内访问父文档 DOM 被拒（`SecurityError`），尝试调用宿主 IPC / 后端命令被明确拒绝。
  - 越界路径、非法协议、符号链接指向不允许类型、Windows UNC / 设备命名空间路径及超大文件均明确失败并给出可见错误反馈，不静默白屏。
- **双端工程门槛**：对应包的类型检查、单元测试、`pnpm check` 以及 Desktop 打包后的真实 WebView2 烟测（针对预览与安全隔离项）通过。

### 4.2 用户负责的人工验收

- Desktop 端居中悬浮模态窗的弹出动画、视口占比、图片/SVG 缩放平移手感以及关闭后回到对话的顺畅度。
- VS Code 端从侧边栏或编辑区会话触发 HTML/SVG 预览 Tab 时的列位置与切换体验。

## 5. 待拍板问题（实现前需与用户确认）

以下产品细节在前期讨论中尚未敲定，实现前需明确，不得自行臆造：

1. **左键点击的默认行为与设置粒度**：
   - Desktop 端默认左键点击 `.html` / `.svg` / 图片文件链接时，是**保持现状（外部打开）并把内部预览作为可选开关**，还是**默认开启内部预览、提供切回外部打开的开关**？
   - VS Code 端是否共用同一个开关，还是默认仅在右键提供 `Preview in FrostPi`（左键维持现有打开源码/原图）？
2. **静态 SVG 与交互式 SVG 的分流策略**：
   - `.svg` 文件默认走零脚本媒体管线（`sanitizeMarkdownSvg` + `<img>` + 缩放平移）。如果遇到依赖内部 `<script>` 或复杂 CSS 交互的 SVG，是否需要提供“以沙盒 HTML 方式打开”的切换，还是第一版统一按静态 SVG 处理？
3. **单页 HTML 预览的体积上限与刷新语义**：
   - 文件体积上限取多少（例如 2 MiB / 5 MiB / 10 MiB）？
   - 预览窗打开期间磁盘上的 `.html` 被 Agent 修改后，是仅提供手动“刷新”按钮重新读取，还是需要自动监听文件变更？（按最小复杂度倾向手动刷新，待确认。）
4. **VS Code 端是否需要探测 `workbench.action.browser.open`**：
   - 当前路线建议 VS Code 统一使用插件自建 `WebviewPanel`（兼顾 `vscode >= 1.99.0`、Fork、Remote SSH 及未来内存 Canvas）；需确认是否无需引入“有新版 Integrated Browser 时优先委托原生浏览器”的分支。
