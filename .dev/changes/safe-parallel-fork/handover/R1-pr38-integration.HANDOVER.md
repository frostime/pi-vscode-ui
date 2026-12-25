---
title: Safe Parallel Fork｜PR #38 对外沟通与维护者整合交接
created: 2026-12-26T02:35:29+08:00
consumed: false # Reader: set to true once you have read this. Questions about missing context go under "Clarifications".
---

## Assume Reader

接手者是能访问 FrostPi 仓库、没有此前对话的新 Agent。不需要联系 Gemini 或重做最初的方案讨论。先读 [README](../README.md) 和 [PLAN 的 Current Phase](../safe-parallel-fork.PLAN.md#current-phase)。仅处理对外沟通时，接着看下面两份草稿即可。开始代码工作前再读 [TARGET-SPEC](../safe-parallel-fork.TARGET-SPEC.md)、[METHOD](../safe-parallel-fork.METHOD.md) 和 [MAP](../safe-parallel-fork.MAP.md)，按仓库 `AGENTS.md` 进入对应模块。

## Source Session

本机 Pi 存档：`~/.pi/agent/sessions/<FrostPi 工作区>/2026-12-25T11-29-42-728Z_01a2acf6-c347-7081-bcd6-025c3d18d46d.jsonl`。仅需核实原话时使用 `read-pi-session-history`，不作为开工依赖。可搜索：

- `往回思考的时候可以充分`：追溯根因不等于从根上重写，按实际收益选择改动层级。
- `新的 sessino 最后落到`：用户纠正 Fork 的历史边界，以及后续真实流式复核。
- `我不喜欢过度被这个 PR 阻塞`：不得让修复进度依赖贡献者返工。
- `feedback 可以直接用中文`：最近一次草稿修订要求。

## Background & User Guidance

用户希望从某条提问开始另一项独立工作，同时让原 Agent 继续运行。已选择空闲时保留原生 Fork 和按需恢复；忙碌时由辅助 Pi 打开私有临时快照，不再打开正在写入的源文件。已接受临时落盘和 Pi 父链指向临时路径的取舍，前提是可靠清理、披露隐私边界。不要把“只影响 TUI 缩进”当成对所有第三方扩展的保证。

**最终协作决定：维护者自行整合，不要求作者再拆 PR、变基或补底层机制。** 先保留模型/思考等级继承和同编辑器组开页，并保留作者署名；不采用把空闲 Fork 全改走辅助进程的实现，也不采用时间戳反查。跟踪 Issue 用于分享问题、证据及改进方向，PR 回复是友好告知，不是派工或宣称已经合入。更早的“Request changes、让作者只保留两项”及 `tmp/PR38-reply.md` 等旧建议已被替代。

## Trajectory

- 分叉点是所选用户 entry 的**父节点**。提问回到草稿，进行中的后续内容不进新会话。等待 `agent_settled` 并非确定历史所需；问题在于原生 `fork` 会切换执行实例并中止它正在做的工作。不要重新围绕等待整个任务、暂停在 `turn_end` 设计。
- #13 已发布的忙碌路径让辅助 Pi 也打开原文件。受控实验中，源先完成回复，辅助实例后在 `session_shutdown` 保存状态，重开源会话走到了兄弟分支。**回复仍在文件里**。辅助进程的阻塞式扩展请求还可能不可见。#38 扩大了这些风险；按时间戳定位错误则是 PR 新引入的独立问题。
- 已在 Windows、Pi 1.11.0 上用合成历史和离线流式 provider 验证隔离快照：新会话回答完成时源仍在输出；受控旧叶写入不再污染源；删除快照后可重开；官方确认扩展可否决。详见 [METHOD §2](../safe-parallel-fork.METHOD.md#2-已验证的证据边界锚定版本与范围)。这是 RPC 探针，不是已实现的产品补丁。生产级复制、崩溃回收、Webview 交互、双端体验及实时目标定位仍待验证。

## Current Status

交接时 `feat/safe-parallel-fork` 位于 `6c326f0`，在 `main` / `quasi-main` 的 `b3c3de6`（0.19.1）之上仅一个文档提交。该提交已含 7 份 change 文件；PLAN `Now` 中“准备提交”是提交前的快照，不要重复建分支。只有一个 Git 工作树。独立整合分支 `feat/fork-improvements` 尚未创建，没有需要接管的后台作业。

**注意暂存区**：交接前已有 4 份文件暂存、未提交：`README.md`、`safe-parallel-fork.PLAN.md`（均在本 change 目录中）、[英文 Issue](../drafts/github-issue-fork-hardening.md) 和 [中文 PR 回复](../drafts/pr38-feedback.md)。最新草稿在索引和工作树里，**不是 HEAD 中的旧版本**。当时无其他未暂存改动；本交接文件是随后新增的。不要重置、覆盖、擅自提交或把这些文件带入产品整合分支。

[PR #38](https://github.com/frostime/pi-vscode-ui/pull/38) 检查时 OPEN，目标 `main`，审查版本 `4a021b8`。尚未由本次任务发布 Issue、评论、推送、合并或改产品代码。用户允许修改草稿，并未因此授权上述动作。旧版实验材料包不是本 change 最新状态。

## Pending and Next

1. **先核对状态与本轮授权**：运行 `git status -sb`、`git diff --cached --stat`、`git diff --stat` 和 `gh pr view 38 --json state,headRefOid,baseRefName,comments`。若提交或作者反馈有变，先核对差异。仅收到“继续交接”而无操作授权时，报告当前步骤即可，不替用户执行发布或编码。
2. **若获准发布**：先查重。用英文草稿首个 H1 作标题、其余内容作正文，获真实 Issue 编号后将中文草稿的 `<TRACKING_ISSUE_REF>` 替换成 `#实际编号`，复核无占位符再评论。若只获准发 Issue 就停在那里。记录两条 URL；失败重试前先看远端，避免重复发言。不要发旧版拆分请求。
3. **若获准整合（Phase 0.5）**：从 `quasi-main` 起独立分支，不从本 change 分支直接合完整 #38。若此工作树仍有暂存内容，优先用仓库 `.worktrees/` 下的独立 worktree。参照 [MAP §1–2](../safe-parallel-fork.MAP.md) 和 PLAN I7 保留可用改动、原作者署名与原生确认测试。切换前捕获源模型；恢复失败不改兜底模型的思考等级，也不改变 `/new`。注意自动合并会留下 `inspectContext` 调用已删私有方法的问题。测试、合并、推送各按获准范围执行，不能把进入 `quasi-main` 称为已进入 `main`。
4. **若获准实施**：Phase 1 在 `feat/safe-parallel-fork` 修复忙碌路径；与 Phase 0.5 可并行准备，共享文件按 PLAN 的基线约定同步。Phase 2 再独立处理实时消息身份，无法证明唯一性时不开放。不要为了后者拖延主线已有风险的修复。

## Key Information

本机可选复核：仓库根执行 `node tmp/38-snapshot-test.mjs current parallel`、`node tmp/38-snapshot-test.mjs current stale`、`node tmp/38-snapshot-test.mjs prior parallel custom`、`node tmp/38-snapshot-test.mjs veto parallel`。脚本依赖本机 Pi 安装和 `tmp/pr38-deep` 隔离构建，均未入库；缺失不影响按 METHOD 设计正式测试。不要提交临时目录、会话文件或本机路径。
