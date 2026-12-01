# PLAN：merge-0.17.2

批次划定与预审结论的依据见 [PRE-REVIEW.md](PRE-REVIEW.md)（2026-11-30 粗筛快照，含扫描集合、冲突实测、watchpoints、待定决策 D1–D3）。本文件承载阶段推进与问题状态。

## Mainline

- **基线（已完成）**：0.17.1 发版（`main` @ `910c774`，2026-11-29）。PR #19–#29 及相关新 PR 粗筛完成，批次划定：前置 #26、#28；挂起 #19+#30（互锁）、#27（预算未定）。证据：PRE-REVIEW 第 1–5 节。残余约束：后续阶段不得引入与挂起项冲突的第二套队列/继承机制（watchpoints 见 PRE-REVIEW 第 4 节）。
- **Phase 2：前置批评审与合入（#28、#44、#26）** `<< CURRENT`
  - 目标：把 #28、#44、#26 评审到可合入，先集成到 `quasi-main`，最终合入 `main`。解决 [I1]、[I2]、[I5]。#44 与 #28（含维护者收尾）已通过 `09abf45` 合入 `main` 并通过全量检查，剩余 #26；本批最终出口门不变。
  - 出口门（exit gate）：三个 PR 经 `review-code` 评审通过、（如需）修改完成，合入后的 `main` 上 `pnpm check` 通过。
  - 分支预案：若正式评审发现超出粗筛判断的结构性问题 → 该 PR 转 `blocked` 并从本批移除（记一行原因），Phase 3 改为按剩余内容由维护者决定是否发版；其余项不受阻。
- **Phase 3：发版 0.17.2**
  - 目标：按 `.dev/docs/release.md` 发 0.17.2：`pnpm version:set`、CHANGELOG 记录实际落地内容、打包与发布检查。
  - 出口门：release 文档要求的检查全部通过。
  - 下游保持粗略：内容以 Phase 2 实际落地为准。
- **Phase 4：挂起项去向与下一批**
  - 目标：解决 [I3]、[I4]，重新扫描并组合下一批（用户已定「推进时再说」，不预排）。
  - Blocked by: [I3]、[I4]（决策），以及 Phase 2/3 完成后的新 `main` 基线。

## Current Phase（Phase 2）

**目标与边界**：只推进 #28、#44、#26 的评审与合入；不碰挂起项（#19/#30/#27）和其余候选，不为下一批预排。本阶段解决 [I1]（#28 的评审要求前提）、[I5]（#44 复审）与 [I2]（#26 评审）。

**执行流**：

1. [I1] 已定并落实：VS Code 单根继承、多根跳过；Desktop 从选中 Project 的活动会话继承。维护者接管 #28 的范围限制与两处启动错误处理，未要求作者返工。
2. #28、#44 已完成评审，#28 的维护者补丁另经独立复核；剩余 #26 使用 `review-code`，带入 PRE-REVIEW 的相关 watchpoints。
3. #28 已留言告知作者无需再改，计划随 0.17.2 发布。#26 若需作者修改，发布要求后再决定是否接管，不沿用 #28 的接管授权。CHANGELOG 由维护者在发版时编写。
4. #44（`80892d7`）、#28（`7c65ca0`）及 #28 收尾（`c0c3d3b`）已通过 `09abf45` 同步到 `main`，该合并内容的全量检查通过。维护者选择先同步这两项，再回 `quasi-main` 处理 #26；其 rebase 与冲突需按新基线重新核对，合入后仍执行本批最终出口检查。

**出口门**：#28、#44、#26 均合入 `main`，合并后 `pnpm check` 通过。

**Now:** #28、#44 及维护者补丁已合入 `main`（`09abf45`，全量 `pnpm check` 通过）；在 `quasi-main` 继续 [I2]（#26 rebase + 评审）。当前版本仍为 0.17.1，0.17.2 尚未发布。

## Issues

### I1 · #28 范围已定，维护者收尾已合入 main

- **Status:** done（已合入 `main`，计划随 0.17.2 发布）
- **Causal context:** 维护者选择限制支持范围而非实现多根匹配：VS Code 只有一个 workspace folder 时继承（含授权 worktree），multi-root 的普通和标签页新建均跳过；Desktop 保持选中 Project 的活动会话来源，不按注册 Project 总数禁用。深审另复现 stderr 包装丢失错误类型、模型切换超时被吞掉后迟到生效两项问题，维护者授权本地修复。
- **Blocked by:** 无。
- **Resolution:** 已经 `09abf45` 合入 `main` 并通过该合并点的全量检查。原 head `c341889` 合并于 `7c65ca0`；范围补丁 `46304b9`、RPC 失败语义补丁 `f49f614` 经 `c0c3d3b` 合回 `quasi-main`。全量 `pnpm check` 在 `f49f614` 通过，最终合并的 `apps/`、`packages/` 内容与该检查点一致；独立复核未发现本次补丁的阻塞问题，未运行真实 GUI/native 检查。相对原 PR 的补丁涉及预定 9 个源码/测试/SPEC 文件，无结构性 SHAPE 漂移。已向作者反馈无需再改，计划纳入 0.17.2：[PR 留言](https://github.com/frostime/pi-vscode-ui/pull/28#issuecomment-7306496780)。实施与证据见 `.dev/changes/pr28-model-inheritance/README.md`。#38 后续合入时仍需核对 fork 的源模型选择与新建继承互不覆盖。

### I5 · #44 复审通过，已合入 main

- **Status:** done（已合入 `main`，计划随 0.17.2 发布）
- **Causal context:** 已核对 #44 head `ace11f2` 相对 `main @ 1341fed` 的完整 diff（9 文件 +228/−47）、规划逻辑、渲染组件和测试。两个设置的分工、四种组合、展开状态保持及停止后回复下方步骤的分组均符合目标。维护者同意合并，保留额外提交 `ace11f2`。
- **Blocked by:** 无。
- **Resolution:** 以 `--no-ff` 合入 `quasi-main`，合并提交 `80892d7`（父提交 `1341fed`、`ace11f2`），后经 `09abf45` 同步到 `main`。合并内容的全量 `pnpm check` 通过，覆盖 lint、类型检查、测试、两产品 JS 构建及 bundle 预算；未运行真实 GUI/native 检查。摘要分组丢失结构性分隔点的已有问题已记入 `.dev/backlog/pr44-summary-step-group-boundaries.md`，维护者明确不阻塞合并。#27 恢复时需适配 `planStepGroups` 的多区段输入并保留带图工具例外。CHANGELOG 留待维护者发版时编写。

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
