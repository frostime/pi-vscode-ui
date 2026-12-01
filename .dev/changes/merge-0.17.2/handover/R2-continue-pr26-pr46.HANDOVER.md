---
title: 0.17.2 交接：复审 #26 新提交，继续处理 #46
created: 2026-12-02T01:29:36+08:00
consumed: false # Reader: set to true once you have read this. Questions about missing context go under "Clarifications".
---

## Assume Reader

读者是本地新 Pi 会话，有仓库与 `AGENTS.md`，没有本会话记忆。先读本文件，再读 `.dev/changes/merge-0.17.2/PLAN.md`。正常接手不需要重读 R1 或原始会话。

从 `quasi-main` 继续，不要自动切分支或 reset。编写本交接前的 HEAD 为 `683b5d8`；交付时会在其后增加本次交接及状态更新的本地提交，实际 HEAD 请用 `git log -1` 核对。`main`、本地远端跟踪引用 `origin/main` 均为 `b5b24e9`；产品源码与 main 一致，本轮只提交了 `.dev/` 材料。

**交接前刚出现重要更新：#26 的反馈已经由维护者账号发布，且 PR 已有未审查的新 head。不要按旧文档中的“草稿尚未发送”继续，更不要重复发反馈。** #46 已正式评审、发现一个布局回归，但后续反馈或接管方式尚未获决定。

## Source Session

仅用于查验原话或未预见细节，不是正常接手的前置阅读：

`C:/Users/EEG/.pi/agent/sessions/--H--SrcCode-playground-FrostPi--/2026-12-01T10-22-50-405Z_01a23120-ea24-75da-b6e2-4ad50da7ac6e.jsonl`

检索锚点：`output_tokens = 1`（#26 官方证据与事件回放）、`去掉无意义无实质信息量的二级标签`（指标窗格设计取舍）、`flex-shrink: 0`（#46 窄栏问题与修复实验）、`leftover-checkout`（Windows junction 操作失误与残留安全）。

## Background & User Guidance

本批 0.17.2 已合入 #28、#44；本会话完成 #26 的首次正式评审、反馈草稿和 UI 原型，随后用户明确“好，请纳入 46”，再完成 #46 评审。用户最后要求换新 session，而非继续修复、发反馈或合并。#27、#19+#30 仍按 PLAN 挂起，不因换会话自动扩批。

- 用户曾明确：“**注意我没有要求，我是在提问和讨论。可能有我不知道的限制约束。**” 讨论位置和实现取舍，不等于授权修改贡献者分支。#28 曾获接管授权，不适用于 #26 或 #46。
- #26 UI 的最终参考是 `.dev/changes/merge-0.17.2/pr26-response-metrics.PROTOTYPE.html`。用户要求英文、紧凑布局，并指出“**去掉无意义无实质信息量的二级标签**”。详情只保留对齐的平均速度、输出量和耗时，不要恢复占空间的状态副标题、MEASUREMENT 分组或大段解释。其他最终规则已折入 PLAN、原型和公开反馈，不必逐轮还原原型演变。
- 用户要求 UI 解释“**你直接写 SVG 图片，然后用 ![] 在回复中引用即可**”。#46 作者方案示意已保存在 `pr46-layout-evidence/pr46-ui-comparison.svg`。它不是实测截图，不能拿来证明没有窄栏回归。
- 用户已理解 #46 主要放宽 VS Code 内容最大宽度和模型名称固定截断上限；问题在后者的空间分配。准确机制是名称已被截断时，右侧操作组仍一起收缩，而不是模型名坚持完整显示。用户确认理解不等于授权执行所建议的修复。

## Trajectory

1. **#26 首次正式评审（旧 head 已验证，不能套用新 head）：** 审查 `8575bceb839e0c8fef102083c8eb38b765a06954`，发现正数初始 `usage.output` 会压过字符估算。Anthropic 官方流式示例给出初始 `output_tokens=1`、随后文本 delta 不含新 usage、最后更新计数的合法序列；Pi v1.7.0 保存并转发这个初值，不是 Pi 硬编码一个假值。构造 RPC 事件回放复现正文增长而计数停在 1，结束才恢复。四个相关测试文件共 81 项通过，却没有覆盖该场景；这不是实际账号联网请求记录。公开源码链接和复现描述均在本地反馈稿与已发布评论里。
2. **#26 UI 方向与反馈（原型完成，反馈后来已公开）：** 维护者选择右侧、Usage 左边的紧凑速度 badge，点击查看与现有 Usage/Context 同风格的三行详情。最终英文稿和独立 HTML 已保存并提交。交接前刷新 GitHub 才确认：账号 `frostime` 已于 2026-12-01T23:08:36+08:00 [发布反馈并附上原型及截图](https://github.com/frostime/pi-vscode-ui/pull/26#issuecomment-7315415895)。这是维护者账号的外部动作，不是本 Agent 发布。本地 `pr26-feedback.DRAFT.md` 保留原稿，元数据已更新为已发布留档。
3. **#46 正式评审（确认需要修改）：** head 为 `324fabc9ccc7d5a2169f8b8aefc018603c6505a5`，相对 `main @ b5b24e9` 可干净合并。宽窗口填满与长模型名展开符合目标，但在 280/330px、流式且有待发草稿时，右侧发送/停止操作组被压缩；280px 下 Stop 被边缘裁切，main 相同场景正常。通过只读 Vite 源码覆盖构建，Chrome 的真实 ClientApp 配受控宿主消息完成 60 组对照；临时注入 `.composer-toolbar-right { flex-shrink: 0; }` 的 12 组检查均通过。没有落地产品修复，完整报告、边界和截图见 `.dev/changes/merge-0.17.2/pr46-review.md`。
4. **#26 在交接前更新（只核对元数据，未复审）：** 最新 head 为 `c31efe3fc4ed009244da993ebd9cae7931d93058`；最新提交标题 `Keep response metrics compact and estimate throughout streaming`，提交时间为 2026-12-02T01:00:38+08:00。只读到了 head、提交标题和公开评论，没有读取新 diff、运行新版本测试或认定问题已修复。它现在是待复审，不是待首次反馈。
5. **执行事故与恢复（已恢复，保留安全约束）：** #26 验证曾给 review worktree 建依赖 junction。解除步骤因 Python API 不可用而失败，随后仍执行 `git worktree remove`，沿依赖/workspace 链接误删了主工作区 tracked 文件和部分依赖。已从审查前干净 HEAD 恢复文件，离线重装依赖，并在原产品基线上完整 `pnpm check` 通过；之后产品源码始终与 main 一致。#46 改用只读源码覆盖，没有再建带 junction 的 worktree。不要重复有风险的清理路线。

## Current Status

- 编写交接前工作区干净；当前待提交内容仅本次交接和 `.dev/` 状态修正，交付时会 checkpoint 并再次确认干净。本会话已有提交为 `761e104`（#26 稿与原型）、`9f80ad0`（纳入 #46）、`8430c91`（#46 评审）、`683b5d8`（#46 SVG）。它们都只在本地 `quasi-main`，未推送。
- 2026-12-02 GitHub 查询：#26 OPEN，head `c31efe3`，1 条维护者评论、0 个正式 review；#46 OPEN，head `324fabc`，0 评论、0 正式 review。本 Agent 没有发布评论/review，也没修改、合并或推送 PR。
- 仅有主 worktree。两个子 Agent 已完成，没有运行中的子任务；按本轮 scratch 路径过滤 Chrome/Node，未发现遗留测试进程。没有本轮正在运行的 HTTP 测试服务。
- **危险残留：** `tmp/pr26-review/leftover-checkout/` 仍存在。无跟随链接扫描发现 268 个普通文件和 3 个 reparse points；它是移动保存的残留，不是注册 worktree。不要对它直接递归删除。tmp 默认忽略，既不要把它当权威源码，也不要在无核验、无授权时顺手清理。
- 有用的本地 scratch 仍在：`tmp/pr26-review/probe.mjs` 为已打包的事件回放，原 `.ts` 引用旧 worktree，不能直接重建；`tmp/pr26-badge/verify.mjs` 验证独立原型；`tmp/pr46-review/build.mjs`、`browser-check.mjs`、`browser-results.json` 保留布局验证。#46 脚本固定了旧 head，复核新提交前要更新版本与基线，不要把一次旧结果复用成新版本通过。
- tracked 的权威材料为 PLAN、#26 原稿和最终 HTML、#46 报告及四张图。`tmp/pr26-ui/` 是较早的原 PR 对比原型，不是最终紧凑 badge 方案；其他 tmp 不在本轮清理范围。
- 恢复后完整检查日志为 `tmp/pr26-review/workspace-restore-check.log`；它验证的是 main 产品基线恢复，不是 #26/#46 合并后的检查。没有做新 #26 真实模型 GUI 或 #46 原生宿主验证。产品版本仍为 0.17.1，未打标签、打包或发布 0.17.2。

## Pending and Next

1. **先核对物理状态和远端事实，不 reset：**
   ```bash
   git status --short
   git branch --show-current
   git log -1 --oneline
   git diff main..HEAD --stat -- apps packages scripts
   gh pr view 26 --json headRefOid,state,comments,reviews
   gh pr view 46 --json headRefOid,state,comments,reviews
   ```
   预期仍在 quasi-main，产品源码差异为空。遇到新更新，以实际 head 和公开评论为准，并更新 PLAN。
2. **建议优先复审 #26 新 head：** 读取公开反馈、本地最终原型，加载 `review-code`；刷新 origin/main 并获取 `pull/26/head`，按当前 main 的实际 diff 重做审查。检查新代码是否落实紧凑 UI、初始 usage 的估算策略与回归测试，以及新基线冲突。不要仅凭最新提交标题宣布修复，也不要把旧 head 的 81 个测试当新版本结果。
3. **#46 仍需维护者决定反馈或修复方式：** 用户只要求了审查和理解方案，尚未要求写 #46 反馈，也未授权接管。默认可建议先用 `write-pr-feedback` 准备英文修改意见和实测对照图供用户确认；若用户选择维护者修复，再执行最小布局调整，并验证空闲/流式有草稿、长短名称、280/330px 及宽窗口。不要改回固定模型名上限来掩盖控件收缩。
4. 两项在新 head 上审查通过后，才按届时授权集成到 quasi-main，在最终组合内容上跑 `pnpm check`，再准备同步 main。推送、公开反馈、正式 review、合并和发版仍需对应授权。#27 图片预算和 #19+#30 队列方案继续挂起，#28/#44 不重审。

## Key Information

- 对用户解释 UI 时先说明“屏幕上哪块变了、会怎样影响操作”，不要只给 CSS 术语。需要视觉对比时直接在回复中嵌入 SVG/图片，区分目标示意、独立原型与真实组件受控渲染证据。
- #26 的最终 badge 规则：图标和值整体居中、间距小、waiting 为 `---`，正常整数，1K 至 10K 截断为一位小数 K，10K 起截断为整 K；badge 不带 `≈`，详情估算速度和输出量带 `≈`，正式计数和耗时可用后去掉。新 PR 是否逐项实现仍须复审。
- 正式读者只需本交接和已提交材料。忽略目录的实验可以帮助重跑，但不能成为理解核心结论的必需前提；不要让新会话去翻 JSONL 代替正常接手。
