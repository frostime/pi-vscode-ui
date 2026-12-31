<p align="center">
  <img src="assets/branding/hero-icon.jpg" alt="FrostPi" width="140">
</p>

<h1 align="center">Pi VS Code UI — FrostPi</h1>

<p align="center">
  <strong>Pi Coding Agent 的 VS Code 图形界面，直接使用你已有的 Pi 配置与工作流。</strong>
</p>

<p align="center">
  <a href="README.md">English</a> · 简体中文
</p>

FrostPi 将你现有的 Pi Coding Agent 工作流带入 VS Code，同时保留你的配置、扩展、模型和会话。

<p align="center">
  <img src="assets/screenshots/preview.png" alt="FrostPi 会话视图" width="430">
</p>

本扩展已发布到 **[VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=frostime.frostpi)** 和 **[Open VSX](https://open-vsx.org/extension/frostime/frostpi)**。

如果你的网络环境无法访问扩展市场，也可以从 [GitHub Releases](https://github.com/frostime/pi-vscode-ui/releases) 下载 `.vsix` 文件并手动安装。

另有[实验性的 Windows Desktop 版](#desktop实验性windows)，可在 VS Code 之外使用。

## 为什么选择 FrostPi

如果你已经在使用 Pi，并围绕它建立了自己的工作流，那么获得一个图形界面不应该意味着改用另一套工作流。

FrostPi 使用**你的 Pi、你的配置、你的扩展、你的模型和你的会话**。它不会维护一套并行的 Pi 配置，不会注入系统提示词，也不会试图替你管理工作流。

**FrostPi 负责图形界面，Pi 继续掌控一切。**

## 亮点

**尽力在 GUI 中提供完整的 Pi 体验。**

FrostPi 致力于让 Pi 的功能性工作流都能在图形界面中使用：扩展命令、提示词模板、技能、模型选择、思考级别、Resume、`/compact`、树摘要、自定义扩展消息等。

会话渲染支持有序的思考过程、工具活动、命令输出、错误、图片、包含 Mermaid 的富 Markdown、压缩记录、分支摘要以及扩展定义的自定义消息。打开工具卡片的 **Images** 标签即可查看 Pi 收到的图片；多张图片按需逐张加载。

<table>
  <tr>
    <td width="50%" align="center">
      <img src="assets/screenshots/model-picker.png" alt="模型选择器" width="440">
      <br>
      <sub>模型和思考控制</sub>
    </td>
    <td width="50%" align="center">
      <img src="assets/screenshots/at-file.png" alt="工作区引用" width="440">
      <br>
      <sub>工作区感知的提示词</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="assets/screenshots/slash-command.png" alt="斜杠命令" width="440">
      <br>
      <sub>扩展命令、提示词和技能</sub>
    </td>
    <td width="50%" align="center">
      <img src="assets/screenshots/compact.png" alt="压缩" width="440">
      <br>
      <sub>原生压缩消息</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="assets/screenshots/steer+queue.png" alt="Steer 和队列控制" width="440">
      <br>
      <sub>Steer 和队列控制</sub>
    </td>
    <td width="50%" align="center">
      <img src="assets/screenshots/context-usage.png" alt="上下文和成本详情" width="280">
      <br>
      <sub>上下文、Token 使用量和预计会话成本</sub>
    </td>
  </tr>
</table>

**在图形界面中直接使用 Pi 的会话树。**

Pi 会话是树，而不只是线性的聊天记录。FrostPi 将 Pi 原生的树工作流以图形化控件呈现：从较早的提示词创建分支、在已有路径之间切换，并可选择通过分支摘要保留上下文。

<p align="center">
  <img src="assets/screenshots/tree-button.png" alt="FrostPi 中的 Pi 会话树" width="900">
</p>

**需要另一个会话时再 Fork。**

树导航会停留在当前 Pi 会话和会话文件中。Fork 则有意采用不同的机制：它会创建独立的 Pi 会话和 FrostPi 会话，让后续流程可以独立运行并持久保存。

**并行运行 Pi——包括跨 Git worktree。**

创建、恢复、切换、重命名并并行运行多个独立的 Pi 会话。如果工作区属于包含 Git worktree 的仓库，FrostPi 也可以从这些 worktree 中启动或恢复会话。

<table>
  <tr>
    <td width="50%" align="center">
      <img src="assets/screenshots/multi-session.png" alt="多个 Pi 会话" width="440">
      <br>
      <sub>独立的并行会话</sub>
    </td>
    <td width="50%" align="center">
      <img src="assets/screenshots/support-worktree.png" alt="Git worktree 会话" width="440">
      <br>
      <sub>跨 Git worktree 的会话</sub>
    </td>
  </tr>
</table>

**对话渲染，而不是压成纯文本。**

Agent 的输出保持可读，不会退化成一堆纯文本：

- 完整 **Markdown**：经过消毒处理，代码围栏带语法高亮。
- **链接目标**——悬停或聚焦链接即可预览其目标，再决定是否打开。
- **Mermaid** 图表——流式输出期间未完成的围栏保持源码显示，完整后才渲染为图表。
- **数学公式**：基于 KaTeX，支持行内 `$...$` 与块级 `$$...$$`。
- **嵌入图片**——PNG、JPEG、WebP、GIF、AVIF、BMP、SVG，带标题、共享 Lightbox、本地图片懒加载，远程 HTTPS 图片需点击加载。
- **Diff 展示**——`diff`/`patch` 围栏与工具 diff 采用 VS Code diff 配色，并可深入到行内逐词标注增删。

<p align="center">
  <img src="assets/screenshots/RenderMD.webp" alt="FrostPi 实时渲染的 Markdown" width="640">
  <br>
  <sub>一条助手消息的实时渲染</sub>
</p>

## 开始使用

### 环境要求

- VS Code 1.99 或更高版本。
- 受信任的文件系统工作区。
- 在 VS Code Extension Host 所在的同一环境中安装并配置 Pi。
- Pi 可以通过 `PATH` 中的 `pi` 使用，或者通过 `frostpi.pi.executable` 配置。
- 建议在 Extension Host 的 `PATH` 中安装 `fd` 和 `rg`。

Remote SSH、WSL 和 Dev Container 工作区会在远程工作区 Extension Host 中运行 FrostPi 和 Pi。FrostPi 不会把本地 Pi 进程桥接到远程文件系统。

### 设置

1. 在 VS Code 中安装 FrostPi。
2. 打开一个受信任的工作区。
3. 从 Activity Bar 打开 FrostPi。
4. 启动新会话、恢复已有 Pi 会话，或将提示词粘贴到编辑框中。
5. 如果 Pi 不在 `PATH` 中，请运行 **FrostPi: Configure Pi Executable**。

## 参考

### 提示词与工作区上下文

可以直接将 PNG、JPEG 或 WebP 图片粘贴到编辑框中。

通过编辑器菜单或 `@` 补全插入的文件引用会在输入框中显示为可编辑标签，发送后在消息中显示为文件链接。悬停可查看完整路径；在输入框中点击文件名可编辑原文，点击 `×` 可移除。Pi 只会收到完整路径和行号，不会读取或注入文件内容；普通反引号代码保持原样。

使用 `/` 补全来查找 Pi 扩展命令、提示词模板、技能和 FrostPi 本地操作。

使用 `@Selection`、`@CurrentFile` 或 `@path/to/file` 引用工作区内容。

在底部上下文浮层中点击 **Inspect context**（或在会话菜单中选择 **Inspect session context**）可只读查看当前运行中 Pi 会话的系统提示词、已注册工具和已加载 Skills。

### 对话命令

FrostPi 自己应答少量斜杠命令；它们优先于同名的 Pi 扩展命令或提示词模板。

- `/compact [instructions]` —— 执行 Pi 的上下文压缩。
- `/new` —— 在同一会话中开始新对话；旧对话仍可通过 **Resume session** 打开。
- `/name <name>` —— 重命名会话（`/alias` 同义；不带名称时 FrostPi 会询问）。
- `/reload` —— 不重启会话，重新加载 Pi 的扩展、技能、提示词模板、主题和上下文文件。
- `/btw <question>` —— 在 Composer 上方的卡片中提一个旁支问题，Pi 工作时也可使用。回答不会保存，也不能使用工具。它通过 Pi 面向扩展的模型 API 额外发送一次请求，因此其他扩展的 `context`、`before_provider_request` 和 `before_provider_headers` 钩子不会对它生效；如果你依赖这类扩展来脱敏上下文或添加网关请求头，请不要使用它。

`/new`、`/reload` 和 `/btw` 需要 Pi。在 `oh-my-pi` 兼容模式下 FrostPi 不提供它们，此类文本原样传给运行时。

### Pi 会话树与 Fork

FrostPi 为 Pi 的会话树工作流提供图形界面：

- **Branch here**：跳转到较早的用户提示词，恢复到 Composer，并在同一个 Pi 会话和会话文件中继续为另一条路径。
- **Switch branch**：打开可搜索的原生 VS Code 选择器来选择已有路径。路径行会显示消息数量、最后更新时间和结束上下文。离开当前路径时，可以不使用摘要、使用 Pi 默认的分支摘要，或提供自定义的摘要重点说明。
- **Fork**：创建独立的 Pi 会话和 FrostPi 会话。

### 问题工具

FrostPi 提供一个可选的 `question` 工具，可以直接在 Webview 中回答 agent 的问题。该功能**默认禁用**；启用 `frostpi.questionTool.enabled` 并重启运行中的会话即可生效。

它刻意做成可选，是因为与树适配器不同，它会注册一个模型可见的 Pi 工具。Pi 会先加载项目级和全局扩展，然后加载 FrostPi 内置的扩展，因此已有的 `question` 注册保持优先。

### 注入的环境变量

FrostPi 启动的每个 Pi 子进程都会收到：

```text
PI_INSIDE_FROSTPI=1
PI_INSIDE_FROSTPI_VERSION=<extension version>
```

第三方 Pi 扩展可以读取这些变量，以检测自己是否在 FrostPi 下运行，以及启动它们的 FrostPi 版本。例如，第三方 question 扩展可以在用户偏好使用 FrostPi Webview 问题工具时，有条件地跳过自身注册。

### Provider 用量

点击 **Usage** 旁的速度表图标，可以查看当前或上一次回复的平均输出速度、输出 Token 数和耗时。流式输出期间的估算值以 `≈` 标记。

侧栏的 **Usage** 视图展示受支持 Provider 的额度、余额和积分；当前 Provider 可用时会自动查询。

该功能读取 Pi 的 `auth.json`、Provider 级 `models.json` 和 workspace Extension Host 环境。它不刷新令牌、不登录，也不读取模型级或扩展注入的认证。这些文件只在每次查询时临时读入内存；凭据不会被存储、发送到别处或记录。仅支持少数 Provider，例如 `openai-codex` 和 `opencode-go`。

### 网络与诊断

FrostPi 为 Pi 子进程支持继承、VS Code、自定义和直连代理模式。

自定义代理模式接受：

- `host:port`
- `http://...` 或 `https://...`
- `socks5://...`

代理用户名和密码会存储在 VS Code SecretStorage 中，而不是 `settings.json` 中。修改只对新启动的会话生效；运行中的会话会显示 `restart required`，直到被重启。使用 **FrostPi: Configure Network Proxy** 或会话菜单选择 User/Workspace 作用域，并配置当前代理模式。

### 设置

常用设置包括：

- `frostpi.pi.executable`
- `frostpi.pi.runtimeCompatibility` — 选择有限的 Pi 或 Oh My Pi 兼容契约；这不代表启用 OMP 的全部专属功能。
- `frostpi.pi.arguments`
- `frostpi.session.startOnOpen`
- `frostpi.session.closeWithEditorTab`
- `frostpi.composer.sendOnEnter`
- `frostpi.composer.streamingBehavior`
- `frostpi.conversation.collapseTurnTrace`
- `frostpi.conversation.collapseRunningTurnTrace`
- `frostpi.conversation.maxWidth`
- `frostpi.composer.fileMentions.respectSearchExclude`
- `frostpi.composer.fileMentions.respectIgnoreFiles`
- `frostpi.composer.fileMentions.followSymlinks`
- `frostpi.composer.fileMentions.indexCache`
- `frostpi.attachments.maxImageBytes`
- `frostpi.questionTool.enabled`
- `frostpi.network.proxy.mode`
- `frostpi.network.proxy.endpoint`
- `frostpi.network.proxy.noProxy`
- `frostpi.diagnostics.level`

### 字体

FrostPi 会在这些 VS Code Chat 设置发生变化后立即跟随它们：

- `chat.fontFamily` — 渲染后的 Markdown 消息文本。
- `chat.fontSize` — 渲染后的消息和代码块大小。
- `chat.editor.fontFamily` — Composer 和 Markdown 代码块字体。
- `chat.editor.fontSize` — Composer 大小。

### 对 `oh-my-pi` 的有限兼容

从 v0.15.0 起，FrostPi 对 `oh-my-pi` 做了有限的兼容。在 VS Code 设置中将 `FrostPi: Pi Runtime Compatibility` 设置为 `oh-my-pi`，或在 `settings.json` 中配置：

```json
{
  "frostpi.pi.runtimeCompatibility": "oh-my-pi"
}
```

切换后，FrostPi 默认使用 `omp` 而非 `pi`，并默认从 `.omp/sessions` 读取会话历史。如果 `omp` 不在 `PATH` 中，请配置 `frostpi.pi.executable`；如果使用自定义会话目录或模型范围，请通过 `frostpi.pi.arguments` 传入 `--session-dir`。

兼容层是最小化的：在 OMP 基础契约下支持基本对话、工具调用、模型切换，以及会话的发现与恢复。由于 omp 的 RPC 格式在某些方面并不兼容，树、Fork 等高级功能在 omp 会话中同样被禁用，待后续集成。`/` 斜杠命令只支持 OMP 的 command 文件（`.omp/commands/*.md`，暂不支持 `prompts/*.md`）和 skill 命令（`/skill:<名称>`）。

### Desktop（实验性，Windows）

在一个窗口里，为不同项目新建、恢复和切换 Pi 会话。你可以让一个项目里的 Pi 改功能，同时让另一个项目里的 Pi 整理文档；切换项目不会停止原来的任务。日常用法就像在终端里多开几个 Pi，只是换成了图形界面。

Desktop 沿用你已有的 Pi 配置、扩展和会话历史，提供项目和会话管理。需要打开文件仔细看代码、编辑或调试时，仍然用你熟悉的 IDE；我们不打算把另一套开发环境塞进这个窗口。

侧栏列出跨项目的会话，选中即可切换到对应的项目和对话。

移除项目前先关闭项目中的所有会话；移除项目不会删除其目录或已保存的对话文件。

<p align="center">
  <img src="assets/screenshots/desktop-preview.png" alt="FrostPi Desktop：左侧切换项目，右侧查看 Pi 对话，另一个项目的会话在后台运行" width="960">
  <br>
  <sub>演示项目与对话：切换项目时，其他会话继续在后台运行。</sub>
</p>

当前支持 **Windows x64**，需要 **Node.js 22.19+、Pi 和 WebView2**。FrostPi Desktop 以 MSI 形式发布，为所有用户安装并需要管理员批准。源码构建与启动方式见[开发指南](.dev/docs/development.md#product-local-work)；发布构建的 MSI 签名配置见 [MSI signing setup](.dev/docs/release.md#msi-and-update-signing)。普通源码构建无需签名密钥，且网络更新保持禁用。

### 开发

```bash
pnpm install --frozen-lockfile
pnpm check
pnpm package:vsix
pnpm verify:vsix
```

工作区包含：

- `packages/pi-rpc` — Pi 子进程传输和类型化 RPC API。
- `packages/provider-usage` — Provider 用量查询。
- `apps/pi-client` — 共享的 Pi 交互、会话管理和 Svelte UI。
- `apps/vscode` — VS Code 扩展和编辑器集成。
- `apps/desktop` — Windows 桌面程序和多项目管理。
- `.dev/docs` — 架构、协议、UI、测试和发布文档。

请从 [`.dev/docs/index.md`](.dev/docs/index.md) 开始。行为兼容性契约位于各模块旁边的 `*.SPEC.md` 或 `SPEC.md` 文件中。

### 隐私与许可证

FrostPi 不包含遥测、远程服务或其他自有的在线服务。提示词和图片会传递给本地启动的 Pi 进程。

详情请参阅 [`PRIVACY.md`](PRIVACY.md) 和 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。

FrostPi 采用 **AGPL-3.0-only** 许可证。

FrostPi 是独立的客户端，并非 Pi 的官方发行版。

## 常见问题

### 既然定位 `non-intrusive`，为什么还提供 `question` 工具

我们尽量不去触碰用户 Pi 运行时内部，但：

- Question/Ask 工具是 Agentic Coding 必要的工具。
- 常见的 Question/Ask 类工具依赖复杂 TUI，无法在 GUI 中生效。

因此，我们将其作为少数例外，以可选的方式提供；建议启用者禁用本地的其他 question 类工具避免冲突。

### 对 Pi 运行时实际做了哪些影响

影响有限，抛开默认禁用的 question 工具外。

如果你配置了 Proxy，会在启动时设置代理环境变量。

同时 FrostPi 会注入一个 `session-tree-adapter` 扩展用来在 GUI 中支持 Pi 的 tree 功能——但请放心，这个扩展不会写入 Pi 家目录中，也不会干扰 Agent 运行的上下文。对用户来说它是无感运行的。

### 为什么要求安装 `fd` 和 `rg`

并非强制要求，没有安装也不会造成实质性影响。

但 FrostPi 的 `@` 补全文件功能底层依赖 `fd`，session resume 功能会利用 `rg` 来加速解析 session file。安装二者对使用体验有帮助。

### 会提供和 `vscode` 集成的 Pi 扩展工具吗？

当下没有。但可能在未来集成读取 VS Code Workspace 状态的工具。我们会以克制的方式引入，且所有新引入的扩展类功能，总是默认禁用。

### Write 工具只显示了 `+<lines>`，没有像 `edit` 那样同时显示文件增减，这是为什么

详情请见 GitHub issue [#6](https://github.com/frostime/pi-vscode-ui/issues/6)。

TL;DR：Pi 内置 write 工具只返回更改后的结果，不返回 diff，FrostPi 无法获取实际变更信息。

但 FrostPi 会把所有 details 中返回 `diff` 的工具当做 `edit` 类工具处理，你可以自己开发扩展实现。例如可使用如下 Prompt 发给 Agent：

> 请在 Pi 家目录中实现一个 extension，效果是覆盖 Pi 内置 `write` 工具，让 details 中返回类似 `edit` 工具的 `diff: string` 内容。允许简单地把 `-oldcontent` 和 `+newcontent` 拼接起来，只需要确保反映实际的变更行数即可，无需做精准的 hunk position 匹配。

FrostPi 不会帮你实现这个 extension，我们尽量避免和用户自己的扩展冲突，更不会偷偷在内部变更 Pi 的执行行为。
