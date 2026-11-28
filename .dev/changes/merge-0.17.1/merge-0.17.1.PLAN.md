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
- #29 正在专项重新评估。维护者已接受对话网址统一显示完整 URL 并确认，但要求一次打开只询问一次；图片加载保留。当前实现的双重确认已用真实 VS Code 1.143.0 API 最小复现，1.147.0 完成源码核对但 GUI 被更新锁阻止。单次确认路线待验证，未开始产品实现；[旧反馈草稿](feedback/pr-29.md)确认策略段已失效，不得发布。证据见[专项记录](review/pr-20-29.md)。
- #22 已合入与验证的证据保留在 I4 和[目标与结果](issue-22.TARGET-SPEC.md)，不重复执行。
- I6 已按维护者授权合入本地 `quasi-main`（`ea31da0`，源分支 `ae85e64`）。合并无冲突，产品源码与已验收分支一致；合入后单 worker 重跑 31 项聚焦测试通过。保留功能分支/worktree，不推送；#29 确认策略未改。详见下方 I6。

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

**状态：#44 草稿待过目；#29 旧草稿待重写，均未发布。** #44 仍为 Revision，草稿见 [feedback/pr-44.md](feedback/pr-44.md)，依据 head `ca5140e`，本轮不改。

#29 head `2c72788` 未变，但维护者已重新接受统一外链确认的方向，并要求只询问一次、保留 Markdown 图片加载。旧草稿中“只保留原生确认”的理由已失效。当前实现存在已复现的双重确认，路线与拆分范围待继续讨论；不得直接发布 [feedback/pr-29.md](feedback/pr-29.md)。发布任何反馈均需维护者过目并授权。

### I6 · Desktop：补齐链接右键菜单

**状态：已按维护者授权合入本地 `quasi-main`（`ea31da0`）。** 源分支 `feat/desktop-link-context-menu` @ `ae85e64` 与 worktree `.worktrees/261128_desktop-link-context-menu` 保留，原基线 `2752d73`。合入前主分支仅比该基线多任务文档，合并无冲突；主 Agent 已确认合并后产品源码与通过下列检查的源分支一致。菜单已使用中性的 `transcriptLinkMenu.ts`，当前仍只有两个复制项，不含新打开操作或通用框架。

- **范围：** 对话中的网页链接提供 **Copy Link Address**，文件链接提供 **Copy Path**。复制目标与链接预览保持一致；文件路径按当前显示会话的 cwd 解析，并保留行、列等位置。
- **边界：** 复用共享目标解析。共享 UI 提供一个轻量对话链接菜单，当前只有两个复制项；模块使用 `transcriptLinkMenu.ts` 与 `TranscriptLinkTarget` 等中性命名。`displayText` 只用于预览/复制，不作为导航参数；原有打开链路继续使用原始路径与行列信息，不解析复制文本，不预建未使用的打开字段或动作注册框架。通过现有有限 UI 能力声明区分宿主原生菜单与共享菜单；VS Code 保留原生菜单，Desktop 沿用 `copyText` 和现有系统剪贴板适配。不新增 IPC、Rust 接口、依赖或通用菜单框架；不解析 VS Code 专用 DOM 属性来驱动 Desktop。不改变普通链接打开、图片或外链确认策略，也不实现独立 issue 中的“在 VS Code 中打开”。
- **自动检查：** 在 `ae85e64` 上，主 Agent 的 `tmp/parent-focused-neutral.log` 记录 5 个文件/31 项通过；`tmp/pnpm-check-rename-final.log` 有 `[check] complete`，包含 Desktop typecheck 与 229 项测试，五包共 1378 项通过、1 项跳过。原有 9 项菜单行为测试均保留；生命周期回归用例先在旧实现失败再修复通过。合入 `ea31da0` 后，主工作区默认并行聚焦检查在启动阶段 100 秒超时，未记为通过；使用 `--maxWorkers=1 --no-file-parallelism` 重跑同一组 5 文件/31 项全部通过，证据为主工作区 `tmp/i6-postmerge-focused-serial.log`。
- **已修复的生命周期：** 菜单模块持有自己的消息 owner 与 Session id/cwd，并仅在菜单打开期间订阅一次。无关消息挂载/卸载或流式更新不关闭有效菜单；自身 owner 卸载、实际 Session id/cwd 改变时关闭。主 Agent 先补失败测试再验证修复，原始复现日志为 worktree `tmp/menu-remount-probe.log`。
- **原生构建：** worktree 根目录 `pnpm build:desktop` 通过（`tmp/build-desktop-rename-final.log`）；exe SHA256 为 `01eaf8528845dcaa9fdd4d70e1d44f7152e127c572b117f9a77cef24879a2f87`，主 Agent 已复核哈希；相邻 backend/Pi extensions 已由构建脚本复制。
- **Desktop GUI：** 主 Agent 从 worktree 的 `apps/desktop` 执行 `node scripts/smoke.mjs --native-clipboard`，退出 0 且报告 `ok:true`。结果在 `C:/Users/EEG/AppData/Local/Temp/frostpi-tauri-smoke-kDkSTz/result.json`，运行日志在 worktree `tmp/i6-gui-smoke-neutral.log`。真实 CDP 右键事件打开一个 body-mounted 菜单，焦点、视口边界和两种标签正确；真实点击写入预期 URL 及按显示会话 cwd 计算的 `src/menu-copy-target.ts:7-9`。`clipboard-probe.ps1` 确认 OS 剪贴板结果并恢复原有格式，不输出原内容。主 Agent 已查看同目录 `link-copy-web-menu.png` 与 `link-copy-file-menu.png`，未见页面布局问题；受控测试进程已结束。
- **证据限制：** 页面截图不包含系统原生菜单层，仍未人工确认 WebView2 原生菜单绝不叠加；实际事件的 `isTrusted/defaultPrevented` 与真实复制已验证。未重跑 VS Code 原生菜单 GUI，也未测试托盘手动 Exit；不将这些项标为通过。此次不跑旧 `--native-dialogs`：其 Project 移除断言仍期待移除带会话的 Project，与已合入 #22 冲突；该脚本专项不在 I6 中修写。
