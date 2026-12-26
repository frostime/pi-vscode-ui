# In-App File Preview — Target Specification

> 本文件定义稳定目标与硬约束：只要换一种实现方式仍需满足这些要求，就属于本文件；具体技术路线与 Spike 细节见 [in-app-preview.METHOD.md](in-app-preview.METHOD.md)。

## 1. 问题与动机

在对话里点击 Agent 引用的文件时，用户往往只想看一眼结果或核对几行源码，然后继续提问。Desktop 不应为此要求启动 VS Code、浏览器或看图程序。VS Code 已有源码编辑器，需要补的是 HTML 与 SVG 渲染视图。入口面向文件链接，不要求文件由 Agent 创建，也不把查看行为发送给 Agent。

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

3. **代码与文本（Desktop 只读）**
   - 支持常见源码、配置、Markdown 源文和纯文本。显示行号，支持选择复制、查找（Ctrl+F）、切换换行、常见语言高亮。无高亮时仍能阅读原文；不渲染 Markdown，不执行源码。
   - 打开 `src/runtime.ts:128-145` 时定位并高亮对应范围。保留列位置；刷新后行号越界时定位到可用范围。关闭查找后再按 Esc 关闭预览。
   - 不提供编辑、保存、语言服务、文件树、多标签管理或 Diff。VS Code 仍由原生编辑器处理源码。

### 2.2 对话链接和设置

- 只在用户操作后加载。设置 `frostpi.conversation.fileLinkOpenMode` 只决定普通点击。默认 Desktop 优先预览，VS Code 沿用原方式；不支持的类型照常打开。Desktop 的 **File links** 只显示 **Preview in FrostPi** 和 **Open externally** 两项，导入的默认值等价于前者。
- 右键 **Preview in FrostPi** 或指定打开方式只影响这一次。Desktop 代码用 **Open in VS Code**，文档和图片用 **Open with Default App**；VS Code 提供 **Open Source**。预览出错直接提示，不自动跳到其他程序。
- 带行号的代码链接在 Desktop 遵循打开偏好，在 VS Code 仍定位源码；带行号的 HTML、SVG 普通点击定位源码，不渲染页面或图像。
- 工具栏显示文件名；代码查看器标明 **Read-only**。**Refresh** 手动重读磁盘，保留预览窗口，不监听文件系统。保留按原方式打开的入口。

### 2.3 双端展示

- Desktop 采用[评审原型 A](prototypes/preview-overlay-prototype.html)：主窗口内居中模态窗，脱离对话滚动区。Esc、遮罩、关闭按钮均可关闭。关闭销毁预览并恢复焦点；切换会话清除预览，迟到的读取结果不得重开。
- VS Code 在编辑区复用独立 Tab 预览 HTML 与静态 SVG，位图链接继续使用原生查看器。两端内联图片沿用放大浮层。SVG 统一按静态图片处理，不增加脚本模式。

### 2.4 明确的非目标（Non-Goals）

本次改动**不做**以下内容：

- **不做对话流内自动嵌入的常驻 Canvas / iframe**，也不设计 Agent 输出 Canvas 的 Markdown 特殊语法、提示词约定或 Pi Extension Tool 协议。
- **不做预览到 Agent 的双向通信**（不引入组件回传消息、事件回调或通用外部 Component 插件注册机制）。
- **不做多文件本地网页托管与复杂路由**（不启动本地静态文件服务器，不支持 SPA 多页路由）。同级经典脚本与样式的普通相对引用不等于托管网站；先验证能否通过范围受限的资源通道支持，不据此扩展到模块、`fetch` 或其他本地资源。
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
  - Desktop 普通点击、右键一次性选择和外部打开能正确处理源码行列、范围与偏好；刷新能看到磁盘修改，预览本身不写入文件。非文本、超限与无法读取的文件明确报错。VS Code 源码链接不进入 FrostPi 预览。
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

- Desktop 端用代码行范围链接核对定位、选择复制、查找、换行及刷新体验。
