# 0.17.1 合入计划

更新：2026-11-29。结果总表见 [README](README.md)，首次接手见 [__entry__](__entry__.md)。代码已集成本地 `quasi-main`；本计划不授权推送、发布或对外回帖。

## Mainline

1. **候选分流与首批合入（完成）**：Pi 1.6.1 兼容、#48/#50/#51/#31 和 #22 的限定范围已合入。其他暂缓项维持原去向，不自动重启。
2. **链接路由与 Desktop 菜单（完成本地合入）**：#20 为 `9609d5d`；I6 为 `ea31da0`，源分支 `ae85e64`。自动检查与 Desktop GUI 证据已记录，未验项不因合入而变成通过。
3. **#29 策略与反馈收口 `<< CURRENT`**：先解决 I7 的确认策略取舍，再确定拆分范围与 I5 的作者反馈。若维护者选择继续暂缓，保留需求和证据，不为合入原整包扩展本批。
4. **发布前复核（未启动）**：需维护者另行授权。按 `.dev/docs/release.md` 核对实际发布范围、未验项处置、版本和产物；本地合入不等于已满足发布门槛。

## Current Phase

**Now：I7 等待维护者决定。** #29 未合入、未开始产品实现；#20 与 I6 已合入。当前没有后台实施任务。

- **待回答的问题：** 是否允许 VS Code 沿用原生信任策略，让可信网址免询问，而 Desktop 单独确认？这是 Agent 提议，尚未批准；它会放宽“每次网址都询问”的要求。
- **已确定的边界：** 保留本地/远程 Markdown 图片；一次打开只询问一次。不接受把 #29 的产品确认直接叠到 VS Code 原生确认之上，也不改用户信任列表或从远端进程错误地打开远端浏览器。
- **推进条件：** 策略达成明确共识后，再决定是否实施 URL 校验、Mermaid 路由或确认改动。实施前锁定真实宿主的验证场景，不能仅以 DOM/mock 通过认定确认次数正确。
- **对外反馈：** #29 暂无有效新稿；旧稿已归档。#44 草稿保留，但本轮不重做其评审。任何回帖、推送、标签、发布均需新授权。
- **不在当前阶段：** #47/#37 等关联 PR 的正式评审、新菜单打开动作、发布、清理已保留的功能分支/worktree。链接关联线索和 #20 待补检查见[专项记录](review/pr-20-29.md)。

本阶段以维护者明确选择继续实施的策略/范围，或明确继续暂缓 #29 为出口；不由 Agent 擅自将原生信任例外视为已接受。

## Issues

### I1 · #50：跨平台夹具保持测试语义

**已合入 `6c6a490`。** 停止确认仍走 `followUp`；维护者接受夹具对 `steer` 的简化和额外 `setThinkingLevel()` 往返，不追加修改。Windows `pnpm check:vscode`、当时 Desktop 225 项测试与 typecheck 通过；非 Windows 结果仅有作者报告。

### I2 · #51：中断状态与原错误保留

**已合入 `9e2c0ef`。** 工具中断显示 Stopped，普通 provider 失败仍保留原错误。维护者接受“provider 先失败、随后取消重试”时实时可为 Stopped、历史仍为 Failed 的差异，不为标题一致增加状态。合入前 `check:vscode` 与 Desktop typecheck 通过。

### I3 · #31 / #32：可选 Enter 发送不改变默认键位

**已合入 `a285e01`，PR head `6551889`。** `sendOnEnter` 默认 `false`，组合键和提示同步。补全菜单短窗口误发送可由自动化触发，但维护者 F5 未复现并同意不阻塞；仅解决 CHANGELOG 冲突。`check:vscode`、Desktop 设置测试 8 项与 typecheck 通过。

### I4 · #22：Close 命令与具名确认

**已合入 `80ea825`，源提交 `b641c25`。** 目标规则、统一 Close/Delete 具名确认和“Project 有注册会话则拒绝移除”已落实；无默认快捷键或新增菜单。契约与验证由 [issue-22.TARGET-SPEC.md](issue-22.TARGET-SPEC.md) 管理。

全仓检查、独立代码审查、隔离 Extension Host E2E，以及维护者 F5 的 VS Code 确认接受/取消通过。Desktop Close/Project 拒绝移除的具名系统弹窗仍未验；I6 smoke 没有替代它。现有 `verifyNativeDialogs()` 仍期待移除带会话的 Project，与 #22 新契约冲突；后续做该专项时须先修正测试，不能把这条旧断言当产品失败。GitHub issue 的 Ctrl+F 检索不在已实现范围。

### I5 · #29 / #44：有效且获授权的作者反馈

- **#29：等待 I7，暂无可发布新稿。** [旧稿](archive/feedback/pr-29.superseded.md)只保留历史，不得直接发布；策略和拆分范围确定后按 `write-pr-feedback` 重写，再由维护者过目授权。
- **#44：草稿待过目。** [feedback/pr-44.md](feedback/pr-44.md)依据 head `ca5140e`，本次未复查其最新 head、未改草稿。重新启动时先核对实际 diff。

### I6 · Desktop：链接右键菜单

**已合入 `ea31da0`，源分支 `feat/desktop-link-context-menu` @ `ae85e64`。** 分支和 worktree `.worktrees/261128_desktop-link-context-menu` 保留。主 Agent 已核对合并后产品源码与已验证分支一致；没有合并 #29。

- **交付：** 网页链接右键 Copy Link Address；文件链接右键 Copy Path，值与预览一致、按显示会话 cwd 解析并带位置。没有常驻 Menu 按钮或打开选项，普通点击行为不变。
- **结构：** `transcriptLinkMenu.ts` 管一个文档级菜单及其 owner/Session 生命周期。`displayText` 仅用于显示/复制；导航仍使用原始引用。VS Code 保留原生菜单，Desktop 用共享菜单和已有 `copyText`，无新 IPC、Rust 接口、依赖或通用动作框架。长期契约在 Markdown SPEC 与 Desktop SPEC。
- **自动证据：** 源分支 `pnpm check` 通过（五包 1378 项通过、1 项跳过）；主 Agent 重跑 5 文件/31 项通过。合入后并行检查在启动阶段超时，未计通过；以 `--maxWorkers=1 --no-file-parallelism` 重跑同组 31 项通过，主工作区日志 `tmp/i6-postmerge-focused-serial.log`。
- **原生证据：** worktree 的 `pnpm build:desktop` 与从 `apps/desktop` 执行的 `node scripts/smoke.mjs --native-clipboard` 通过。真实右键事件、菜单焦点/视口边界、URL 与合成文件链接 `src/menu-copy-target.ts#L7-L9` 按会话 cwd 解析后的 OS 剪贴板复制值已验（该路径仅为 smoke 夹具，不验证文件存在或打开）；原剪贴板格式恢复，未记录原内容。结果：`C:/Users/EEG/AppData/Local/Temp/frostpi-tauri-smoke-kDkSTz/result.json`；主 Agent 已查看同目录两张菜单截图。
- **产物锚点：** worktree exe SHA256 `01eaf8528845dcaa9fdd4d70e1d44f7152e127c572b117f9a77cef24879a2f87`。日志位于 worktree `tmp/parent-focused-neutral.log`、`pnpm-check-rename-final.log`、`build-desktop-rename-final.log`、`i6-gui-smoke-neutral.log`。主工作区源码合入不代表已安装 Desktop 自动更新。
- **未验：** 系统原生菜单层是否叠加的人工观察、VS Code 原生菜单 GUI、托盘手动 Exit。页面截图不包含 OS 菜单层，不将这些项标为通过。此次未跑 `--native-dialogs`，原因见 I4。

### I7 · #29：完整 URL、逐次确认与单次询问能否同时满足

**需要维护者决策；技术约束已核对，未实施。** 需求与证据集中在[链接专项](review/pr-20-29.md)，不再把“只保留原生确认”当作已定的新策略。

#29 的产品确认后仍调用 `env.openExternal`；未信任目标会再经过 VS Code 确认，已在 1.143.0 做真实 API 最小复现。核对版本 1.147.0 的稳定 API 没有“已确认”参数，`vscode.open` 也不绕过该检查。I7 以明确可接受的宿主行为和可验证路线为解决条件；未经批准不放宽可信网址的询问要求，不移植整包图片移除、无 href 链接等行为。
