# 0.17.1 合入计划

[批次表](README.md) 是候选状态的入口。本计划说明尚未具备合入条件的事项由谁推进、需要什么证据。维护者于 2026-11-28 指定本轮专注 #20、#29：#20 按[链接专项记录](review/pr-20-29.md)准备集成与真实 VS Code 验证；#29 仅复查既定边界与反馈，不整份合入。[其他已暂缓事项](../../pending/README.md) 不回到本批。

## Mainline

1. **候选分流与低风险合入（完成）**：`124b200` 归置暂缓项。#48（`e8a456e`）和 #50（`6c6a490`）已合入本地 `quasi-main`，验证通过。
2. **独立评审与取舍（完成）**：#51（I2，`9e2c0ef`）和 #31（I3，`a285e01`）已验证并合入本地 `quasi-main`。#22（I4，源提交 `b641c25`）已按维护者授权合入本地 `quasi-main`；自动检查、独立代码审查与维护者 F5 人工验证（具名确认接受／取消）均通过。本阶段不要求所有候选都合入。
3. **合入与发布前复核 `<< CURRENT`**：只合入达到条件的项，不设固定顺序。每次按最新 `quasi-main` 和已评审的 PR head 复查冲突并记录验证结果。发版收口时，仍拿不到所需证据或上游更新的项保留记录，不为它们延长本批。

## Current Phase

**Now:** #20 已按维护者授权合入本地 `quasi-main`（`9609d5d`，PR head `077d529`）。合入前再次确认 head 未变，合并后产品代码与通过 `pnpm check` 的 `03594b6` 一致；独立分支 `fix/pr20-link-routing` 保留。维护者在已知 localhost 打开位置差异、完整原生 GUI 验收未完成的前提下允许先合入；不把未完成验收记成通过。#29 head `2c72788` 未变，维持不整份合入。#44、推送和发布不在本轮执行范围。

- #20 仅 CHANGELOG 文本冲突，已保留双方条目。代码复查未发现阻塞问题，#22 的 Close 注册保留；聚焦测试 3 文件/12 项与 `pnpm check` 通过。临时移除 `stopPropagation()` 能触发两项回归失败，恢复后 12 项再次通过；未保留临时源文件改动。
- **待补证据：** 真实 VS Code 侧栏/标签页的完整确认、单次打开、文件导航与复制验收仍未完成；清单保留在[链接专项记录](review/pr-20-29.md)，不再作为本次本地合入的门槛。localhost 内部打开变化及“在 VS Code 中打开”菜单需求见 [issue](../../issues/link-context-menu-open-in-vscode.md)。
- #29 的 [反馈草稿](feedback/pr-29.md)已纠正“仅 HTTPS”及“原生框保证完整 URL”两处说法，仍未发布。本轮未自行移植 URL 校验；如要实现，另行确认独立改动范围。
- #22 已合入与验证的证据保留在 I4 和[目标与结果](issue-22.TARGET-SPEC.md)，不重复执行。
- I6 已获维护者授权并派发子 Agent #3，在独立 worktree 实施；主工作区继续用于讨论，不自动合入 I6。详见下方 I6。

## Issues

### I1 · #50：跨平台夹具是否保持测试语义

**状态：已合入（`6c6a490`）。** 该 PR 仅改测试夹具与配置。停止确认测试只走 `followUp`；夹具对 `steer` 的简化与额外的 `setThinkingLevel()` 往返不影响该场景的断言，维护者同意不为这两点要求修改。

Windows 本地 `pnpm check:vscode` 通过，Desktop 225 项测试和 typecheck 通过。非 Windows 结果由作者报告，未本地复跑。

### I2 · #51：停止与失败会不会互相掩盖

**状态：已合入（`9e2c0ef`）。** 同一组模拟输入在合入前后的实际投影代码上运行：Pi 把工具中断记为 `This operation was aborted` 时，#51 将实时和重开后的轮次从 Failed 改为 Stopped；未中断的普通 provider 错误仍显示原错误。

模拟的「provider 先失败、用户随后取消重试」中，实时可显示 Stopped，而仅含原错误的历史显示 Failed；两边保留原错误。维护者接受这个边界，不要求为标题一致新增处理。`pnpm check:vscode` 和 Desktop typecheck 通过。

### I3 · #31 / #32：默认键位不能改变

**状态：已合入（`a285e01`，PR head `6551889`）。** 维护者[回复 #32](https://github.com/frostime/pi-vscode-ui/issues/32#issuecomment-7216243058)并[向 #31 提出修改](https://github.com/frostime/pi-vscode-ui/pull/31#issuecomment-7216251871)。作者已将 `sendOnEnter` 默认改为 `false`，保留组合键并补齐提示、文档与测试。

自动化测试能在补全菜单刚出现的短窗口触发误发送，但维护者在 F5 实测未复现，决定不为此追加修改，按 PR 原实现合入。合入只解决 CHANGELOG 文本冲突；`pnpm check:vscode`、Desktop 设置测试 8 项及 Desktop typecheck 均通过。

### I4 · #22：Close 命令与具名确认

**状态：已合入本地 `quasi-main`（源提交 `b641c25`）。** 维护者已确认统一目标规则、Close／Delete 原生具名确认、无默认快捷键或新增菜单。独立设计审查发现 Project 批量确认不合理后，维护者选择禁止移除仍有注册会话的 Project，用户先自行关闭会话。标签页逐会话确认保持，不增加批量协调。

[目标与结果](issue-22.TARGET-SPEC.md)记录最终范围与实现、验证结果；过程记录（设计／实现审查、验证明细）已退役，原文在 Git 历史可查。独立分支保留；全仓检查、独立代码审查、隔离 Extension Host E2E 与维护者 F5 人工验证（具名确认接受／取消）通过，Desktop 系统弹窗冒烟未做。

### I5 · #29 / #44：向作者发出审查反馈

**状态：草稿待维护者过目。** 两项 PR 均不合入本批，但已做实质审查，按 `write-pr-feedback` 向作者回信：#44 为 Revision（接受方向，要求按已定的折叠分工模型改写文档、让摘要内部听同一个开关、改命令标题；键名不动，改名另排期），草稿见 [feedback/pr-44.md](feedback/pr-44.md)，依据作者已变基的 head `ca5140e`；#29 为 Reject 整份 PR + 欢迎拆出 URL 硬校验与 Enter 激活重提，草稿见 [feedback/pr-29.md](feedback/pr-29.md)，依据 head `2c72788`，2026-11-28 复查无更新。该草稿现准确描述 HTTP(S) 校验，不再承诺原生对话框完整显示长 URL；先测 #20 普通 anchor 的 Enter，再判断键盘处理是否需要改动。发布反馈需维护者亲自过目并授权，不经授权不代发。

### I6 · Desktop：补齐链接右键菜单

**状态：实施中，独立分支 `feat/desktop-link-context-menu`；尚未合入。** 维护者于 2026-11-28 授权在实现简单、架构清楚的前提下委派。已创建 worktree `.worktrees/261128_desktop-link-context-menu`，基线 `2752d73`，由后台子 Agent #3（worker）实施；主 Agent 负责复查与后续合入。#20 已合入 `quasi-main`（`9609d5d`），前置依赖已满足。

- **范围：** 对话中的网页链接提供 **Copy Link Address**，文件链接提供 **Copy Path**。复制目标与链接预览保持一致；文件路径按当前显示会话的 cwd 解析，并保留行、列等位置。
- **边界：** 复用共享目标解析。共享 UI 提供一个轻量链接复制菜单，通过现有有限 UI 能力声明区分宿主原生菜单与共享菜单；VS Code 保留原生菜单，Desktop 沿用 `copyText` 和现有系统剪贴板适配。不新增 IPC、Rust 接口、依赖或通用菜单框架；不解析 VS Code 专用 DOM 属性来驱动 Desktop。不改变普通链接打开、图片或外链确认策略，也不实现独立 issue 中的“在 VS Code 中打开”。
- **验收：** 补共享 UI DOM 测试，覆盖实际 Markdown 网页/文件目标、cwd 与位置后缀、VS Code 不出现第二套菜单、菜单关闭与非链接右键不受影响；运行 PR20 既有测试、Desktop 检查与 `pnpm check`。子 Agent 不开 GUI、不自动合并。主 Agent 复查后另安排真实 Desktop 验收，检查实际菜单及系统剪贴板，不把 DOM 通过记成原生验收通过。
