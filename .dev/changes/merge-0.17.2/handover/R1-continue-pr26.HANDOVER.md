---
title: 0.17.2 PR 批次交接：继续审查 #26
created: 2026-12-01T18:06:30+08:00
consumed: false # Reader: set to true once you have read this. Questions about missing context go under "Clarifications".
---

## Assume Reader

读者是本地新 Pi 会话，没有本会话记忆。请先读本文件，再读 `.dev/changes/merge-0.17.2/PLAN.md`。当前任务是继续 FrostPi 0.17.2 批次，下一项为 **#26 流式 token 数与速度的正式评审**，不是重审已完成的 #28/#44，也不是立即发版。

起点分支为 `quasi-main`。产品源码与已推送的 `main @ b5b24e9` 一致；本次文档整理和本交接会作为其后的一个本地提交保存，实际提交号请用 `git log -1` 核对。

## Source Session

仅在需要查验原话或未预见细节时读取；正常接手不需要重读原始会话。

`C:/Users/EEG/.pi/agent/sessions/--H--SrcCode-playground-FrostPi--/2026-12-01T06-19-57-055Z_01a23042-8afe-7076-9113-1e4516023710.jsonl`

检索锚点：`multi root`（继承范围取舍）、`PiRpcCommandError`（拒绝、超时和 stderr）、`不阻塞合并`（#44 后续备忘）、`b5b24e9`（同步 main 和返回 quasi-main）。

## Background & User Guidance

本批原定推进 #28、#44、#26。用户先完成 #44 与 #28 的审查、维护者收尾和 main 同步，再要求整理文档、换新 session。批次边界和仍挂起的事项以 PLAN 为准，不提前组合下一批。

- 用户对模型继承的取舍是“**不主动增加复杂度**”。已落实为 VS Code 单根继承、multi-root 跳过，而非实现跨根来源匹配；Desktop 继续按选中 Project 的活动会话继承。不要重新扩大这个已定范围。
- 用户要求 #44 的旧显示问题“**做一个备忘即可；不阻塞合并**”。它已记录在本地 backlog，不是本批合并或 #26 评审的前置修复。
- 用户授权我们接管 #28 的小修，并已向作者反馈“无需再改，计划纳入 0.17.2”。这不是对 #26 或其他外部 PR 的通用接管授权。发布反馈、修改贡献者分支、推送代码和发版仍按届时授权执行。

## Trajectory

1. **#44（已验证并合并）：** 重新核对 `ace11f2` 的代码、设置和四种组合测试，保留作者额外的停止后步骤分组处理。原评审提到的结构性分隔点问题在 main 和 PR 上结果相同，确认是既有问题，留作非阻塞备忘。PR 最初通过 `80892d7` 集成。
2. **#28（已验证并合并）：** 双端调用链审查确认 VS Code 的目录锚点与侧栏来源可以不同，而 Desktop 导航已有 Project 选择约束。用户决定只支持 VS Code 单根继承。后续又用真实受控 RPC 子进程复现 stderr 包装丢失错误类型，以及切换超时被吞掉后迟到生效的问题；维护者补丁已加有限宿主策略、错误原因分类和启动失败子进程清理，回归测试先失败后通过。两个修复提交为 `46304b9`、`f49f614`，独立复核未发现本次补丁的阻塞问题。作者反馈链接在 PLAN。
3. **同步 main（已完成）：** 两项 PR 及补丁经 `09abf45` 合入 main，在该合并点重跑全量 `pnpm check` 通过；`b5b24e9` 只更新记录，已推送到 `origin/main`。GitHub 两个 PR 均显示 MERGED，然后本地 `quasi-main` 快进回 main。
4. **本次整理：** 将结果折入 PLAN，清掉已完成 #28 收尾 change、#28/#44 pending 和旧 #44 个人评审意见，修复相关入口链接。旧内容仍可从 `b5b24e9` 或更早 Git 提交恢复。PRE-REVIEW 保留为历史快照，只把表列 16 项误写 14 的计数更正，未重新扫描候选。未更改产品源码。

## Current Status

- 编写交接前核对：`main`、`origin/main`、`quasi-main` 均为 `b5b24e9`；待提交内容仅为本次 `.dev/` 文档整理。交付时整理提交只留在 `quasi-main`，不再推送；源码应仍与 main 一致，工作区应干净。
- 本轮创建的两个 detached review worktree 已移除，先安全移除了其依赖 junction，原工作区 `node_modules` 保留。仅剩主工作区，没有本会话留下的运行中测试任务；已合并的正式分支保留。
- 全量检查在 `f49f614`、`09abf45` 均通过：lint、类型、包测试、两产品 JS 构建和 bundle 预算。包测试为 RPC 45、provider usage 162、pi-client 468、VS Code 508 通过/1 跳过、Desktop 229。没有真实 GUI/native 验证；本次纯文档整理不重跑产品测试。
- `.dev/pending/` 仅保留 #21、#27、#29、#45、#49；没有重审这些 PR。#19+#30 的挂起方案由 PLAN 的 I4 承载。
- `.dev/backlog/pr44-summary-step-group-boundaries.md` 已保留。backlog 默认被 Git 忽略，不随推送同步；`asq file-tree` 可能不显示它，应直接按路径读取。其他 backlog 和非本轮创建的 tmp 材料未清理。
- 产品版本仍为 **0.17.1**。没有打标签、打包发布或发布 0.17.2。

## Pending and Next

1. 先核对物理状态，不直接切换或重置分支：
   ```bash
   git status --short
   git branch --show-current
   git log -1 --oneline
   git diff main..HEAD -- apps packages scripts
   ```
   预期在 `quasi-main`，源码差异为空；HEAD 比 main 多一个本次整理的文档提交。
2. 加载 `review-code`，核对 #26 的最新 head、描述和相对最新 main 的实际 diff。例如先运行 `gh pr view 26 --json headRefOid,headRefName,baseRefName,body` 并刷新远端。**本会话没有正式审查 #26**；粗筛时它基于 0.17.0、存在 README/投影测试冲突，今天是否仍如此尚未核对。
3. 只读 PRE-REVIEW 第 4、5 节中与 #26 相关的 watchpoints，重点保护待发气泡不显示回复速率，以及未来 #30 editable 队列与指标快照的归属。按 `review-code` 完成范围、正确性、可维护性和相称验证，再向用户汇报是否可合并及作者需改什么。
4. 若需 rebase、维护者接管或发布作者反馈，先明确操作方式；不要强推贡献者分支。不要因 #28 已接管就自动替 #26 收尾。
5. #19+#30、#27 仍不在当前阶段。队列合并方案、修改归属、图片预算尚未获最终确认；留到本批完成后讨论。0.17.2 发版还需单独按 `.dev/docs/release.md` 执行和获得授权。
