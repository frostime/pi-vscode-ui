---
title: FrostPi 0.17.1 批次收尾交接
created: 2026-11-27T20:15:47+08:00
consumed: false # Reader: set to true once you have read this. Questions about missing context go under "Clarifications".
---

## Assume Reader

给上下文压缩后接手的 Agent。工作目录是 FrostPi 仓库根目录，交接时位于本地 `quasi-main`，`HEAD` 为 `a285e01`。先读[批次表](../README.md)掌握纳入范围，再读[合入计划](../merge-0.17.1.PLAN.md)的 `Current Phase`。这两份文档是状态入口；不需要回读会话才能继续。

## Source Session

`C:/Users/EEG/.pi/agent/sessions/--H--SrcCode-playground-FrostPi--/2026-11-27T04-01-52-894Z_01a21b2a-b2fd-7662-b4b1-eae6662a3ac9.jsonl`

需要核对原话时，用 `read-pi-session-history` 搜索：`后续单独处理`（#20 的安排）、`你写草稿，写到 change 单元下`（外部回复边界）、`实际操作无法出发，忽略，可以合并`（#31 的最终决定）、`Close 命令`（#22 的剩余范围）。

## Background & User Guidance

目标是收口 FrostPi 0.17.1 的小批次，不是清空开放 PR。用户要求「如果不是很重要，不处理，直接合并也行」；本批不再为已接受的低影响问题要求作者修改。#20 的链接修复保留为候选，但用户要求后续单独处理，不要顺手加入当前工作。用户对反馈说的是「你写草稿，写到 change 单元下，给我看一眼」；除非另有明确授权，Agent 只写本地草稿，不代发评论、不推送、不发布。

## Trajectory

- **确认与分流。** `f2d3243` 已处理 Pi 1.6.1 的 cache-miss 通知设置更名，按键形状兼容新旧配置。`124b200` 把 #21、#27、#28、#29、#44、#45、#49 归入[暂缓区](../../../pending/README.md)，不是后续版本承诺。#29 仅初筛倾向不采纳整份 PR，留待维护者专项复查；显示 `read` 返回图片的是 #27，不依赖 #29。
- **已合入本地。** #48 重启文案（`e8a456e`）、#50 跨平台测试夹具（`6c6a490`）、#51 把中断显示为停止（`9e2c0ef`）、#31 可选 Enter 发送（`a285e01`）。不再追补 #50 的测试细节或 #51 的实时／历史标题差异；相应决定和各自的验证记在 PLAN。
- **#31 已收口。** 维护者已亲自回复 #32 和 #31；实际评论链接见 PLAN 的 I3。本地已合入作者更新 `6551889`：默认 Enter 换行，开启 `sendOnEnter` 后裸 Enter 发送，原有组合键不变。自动化能在菜单刚打开的短窗口触发误发送，用户 F5 未复现并明确允许原样合入；不要在本版重新开启这个问题。合并只解决了 CHANGELOG 冲突，`pnpm check:vscode`、Desktop 设置测试 8 项和 Desktop typecheck 均通过。

## Current Status

- 主工作区：`quasi-main` @ `a285e01`，较 `origin/quasi-main` 多 18 个提交；未推送，无进行中的 merge。暂存区已有 5 份未提交的批次文档：`README.md`、`merge-0.17.1.PLAN.md`、`feedback/pr-31.md`、`review/pr-20-29.md`、`review/pr-31-32.md`（均位于 `.dev/changes/merge-0.17.1/`）。它们是完整的状态记录，不是未完成的产品改动；保留现有暂存状态，不要混进后续 PR 合并提交。本交接文件新建、未暂存。
- F5 工作区：`.worktrees/261127_pr31-enter-completion`，分支 `test/pr31-enter-completion` @ `6551889`。工作区干净，依赖已装，**Run FrostPi Extension** 的调试构建通过。它只用于 #31 的实际试用；不要自动关闭用户窗口或移除工作区。

## Pending and Next

1. **先问维护者是否把 #22 的 Close Session 命令纳入 0.17.1。** 读 [#22 审查记录](../review/issue-22.md)。Rename 已有，聊天搜索不在本批。若同意，新增一个无默认键位的 VS Code 命令，沿用现有目标会话解析并复用 `SessionRegistry.closeSession()`；不增加菜单入口或独立确认。若不同意，只在批次表和 PLAN 更新决定，不动源码。
2. **等维护者恢复 #20 的专项。** [链接专项记录](../review/pr-20-29.md#合入前验证)写明合入前证据：真实 VS Code 的侧栏和会话标签页均只打开一次外链、文件链接不滚顶、右键复制值正确。对最新基线复查 CHANGELOG 重叠。URL 校验是独立小项，不挡 #20。当前还没有完成这些真实宿主验证，也没有合入 #20。
3. **得到收尾指令后再走发布。** 按 [release 指南](../../../docs/release.md)复核最终范围。工作流只保留手动触发，Dependency Review 绿不代表产品验证；以实际目标提交的本地检查为准。未授权时不推送或打发布标签。
