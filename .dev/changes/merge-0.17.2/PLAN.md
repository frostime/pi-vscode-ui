# PLAN：merge-0.17.2

批次划定与预审结论的依据见 [PRE-REVIEW.md](PRE-REVIEW.md)（2026-11-30 粗筛快照，含扫描集合、冲突实测、watchpoints、待定决策 D1–D3）。本文件承载阶段推进与问题状态。

## Mainline

- **基线（已完成）**：0.17.1 发版（`main` @ `910c774`，2026-11-29）。PR #19–#29 及相关新 PR 粗筛完成，批次划定：前置 #26、#28；挂起 #19+#30（互锁）、#27（预算未定）。证据：PRE-REVIEW 第 1–5 节。残余约束：后续阶段不得引入与挂起项冲突的第二套队列/继承机制（watchpoints 见 PRE-REVIEW 第 4 节）。
- **Phase 2：前置批评审与合入（#28、#44、#26）** `<< CURRENT`
  - 目标：把 #28、#44、#26 评审到可合入，先集成到 `quasi-main`，最终合入 `main`。解决 [I1]、[I2]、[I5]。维护者已决定先合 #44（`quasi-main` @ `80892d7`），#28、#26 继续推进；最终 `main` 出口门不变。
  - 出口门（exit gate）：三个 PR 经 `review-code` 评审通过、（如需）修改完成，合入后的 `main` 上 `pnpm check` 通过。
  - 分支预案：若正式评审发现超出粗筛判断的结构性问题 → 该 PR 转 `blocked` 并从本批移除（记一行原因），Phase 3 改为按剩余内容由维护者决定是否发版；其余项不受阻。
- **Phase 3：发版 0.17.2**
  - 目标：按 `.dev/docs/release.md` 发 0.17.2：`pnpm version:set`、CHANGELOG 记录两项特性、打包与发布检查。
  - 出口门：release 文档要求的检查全部通过。
  - 下游保持粗略：内容以 Phase 2 实际落地为准。
- **Phase 4：挂起项去向与下一批**
  - 目标：解决 [I3]、[I4]，重新扫描并组合下一批（用户已定「推进时再说」，不预排）。
  - Blocked by: [I3]、[I4]（决策），以及 Phase 2/3 完成后的新 `main` 基线。

## Current Phase（Phase 2）

**目标与边界**：只推进 #28、#44、#26 的评审与合入；不碰挂起项（#19/#30/#27）和其余候选，不为下一批预排。本阶段解决 [I1]（#28 的评审要求前提）、[I5]（#44 复审）与 [I2]（#26 评审）。

**执行流**：

1. 维护者拍板 [I1]，据此产出 #28 的评审要求清单（含 PRE-REVIEW 第 5 节指出的继承范围核对修改点）。
2. 独立会话分别对 #28、#44、#26 跑 `review-code`，各自只带 PRE-REVIEW 中该 PR 的 watchpoints 与待定项；三项评审无共享文件域，可并行。
3. 评审通过后：需要修改的，把要求发布给外部作者（ytskuh / kyuz0）；若要维护者接管收尾，属新增工作，届时单独确认（粗筛阶段未定接管）。#44 已复审通过；按当前 `CONTRIBUTING.md`，CHANGELOG 由维护者在发版时维护，作者已在 PR 描述提供建议条目，不要求补改 release 文件。
4. 先在 `quasi-main` 集成：#44 已合入（`80892d7`，保留完整 head `ace11f2`），合并内容的全量 `pnpm check` 通过。后续推进 #28，再处理 #26 的 rebase 与评审；冲突需基于届时基线重新核对。每次集成后跑 `pnpm check`，本批完成后再合入 `main`。

**出口门**：#28、#44、#26 均合入 `main`，合并后 `pnpm check` 通过。

**Now:** #44 已合入本地 `quasi-main`，未推送、未合入 `main`；等待维护者决定 [I1]（#28 继承范围），[I2]（#26 rebase + 评审）也可推进。

## Issues

### I1 · #28 继承范围规则未定

- **Status:** needs-discussion（维护者决策，对应 PRE-REVIEW D1）
- **Causal context:** 粗筛发现 #28 从 `workingDirectoryOf ?? 活动会话` 取继承来源，未核对来源会话目录与新会话目标目录是否一致，可能跨 workspace / Project 继承模型。范围如何限定是产品决策，不是 PR 内可自行确定的实现细节。
- **Blocked by:** 无（等待维护者在 PRE-REVIEW 第 6 节 D1 的选项中选定）。
- **Resolution:** 维护者确认继承范围规则 → 写入 #28 评审要求 → 评审时验证实现符合该规则并有测试固化。完成判据：规则成文 + #28 合入。

### I5 · #44 复审通过，已合入 quasi-main

- **Status:** integrated（本地 `quasi-main` 已合入；等待批次进入 `main`）
- **Causal context:** 已核对 #44 head `ace11f2` 相对 `main @ 1341fed` 的完整 diff（9 文件 +228/−47）、规划逻辑、渲染组件和测试。两个设置的分工、四种组合、展开状态保持及停止后回复下方步骤的分组均符合目标。维护者同意合并，保留额外提交 `ace11f2`。
- **Blocked by:** 本批其余 PR 完成后进入 `main`；无 #44 自身阻塞项。
- **Resolution:** 以 `--no-ff` 合入 `quasi-main`，合并提交 `80892d7`（父提交 `1341fed`、`ace11f2`），未推送。合并内容的全量 `pnpm check` 通过，覆盖 lint、类型检查、测试、两产品 JS 构建及 bundle 预算；未运行真实 GUI/native 检查。摘要分组丢失结构性分隔点的已有问题已记入 `.dev/backlog/pr44-summary-step-group-boundaries.md`，维护者明确不阻塞合并。#27 恢复时需适配 `planStepGroups` 的多区段输入并保留带图工具例外。CHANGELOG 留待维护者发版时编写。

### I2 · #26 正式评审未执行

- **Status:** ready
- **Causal context:** 粗筛（PR 描述 + diff 抽读）未发现阻塞，但粗筛不能替代评审；正确性与可维护性结论需要 `review-code` 全流程。
- **Blocked by:** 无。
- **Resolution:** 评审通过并合入 `main`；或发现阻塞项 → 转 `blocked`，在 PLAN 记录原因并决定是否移出本批。

### I3 · #27 工具结果图片总预算未定

- **Status:** needs-discussion（维护者决策，对应 PRE-REVIEW D2）
- **Causal context:** 图片以 dataUrl 内联进视图，单结果 12 张 × 10 MiB 且合计无上限；超 Desktop 32 MiB 帧上限会丢帧，整份对话更新送不到页面（PRE-REVIEW 第 5 节 #27）。预算数值是产品决策，定下前无法写出可执行的修改要求。
- **Blocked by:** 无上游依赖；仅影响 Phase 4 的 #27 去向。
- **Resolution:** 维护者确定总预算（每结果张数 + 总字节数）→ 据此产出 #27 修改要求 → 作为下一批候选重评。

### I4 · #19+#30 合并方案与收缩归属未定

- **Status:** needs-discussion（方案确认 + PRE-REVIEW D3）
- **Causal context:** 两个 PR 是同一概念的两份实现。粗筛结论：以 #30 的 `editable` 为唯一持有机制、先落 #30、保留 #19 的三件事（`beginCompaction`、`compaction_end` 重触发入口、steer 的压缩窗口处理），细节见 PRE-REVIEW 第 5 节。该方案尚待确认；由外部作者（ytskuh）收缩还是维护者接管影响交接与返工成本。
- **Blocked by:** Phase 2/3 完成（在落地前置批后的新 `main` 上开工，避免与 #26/#28 的合入叠加）。
- **Resolution:** 确认合并方案与归属 → 执行合并重写 → 按 PRE-REVIEW 列的四点重验（Restore all 撤回、`/compact` 应答时点、压缩中扩展消息触发运行、abort/stop/失败丢弃）。完成判据：单一机制落地 + 四点测试覆盖。
