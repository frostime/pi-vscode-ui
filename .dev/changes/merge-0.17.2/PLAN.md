# PLAN：merge-0.17.2

更新于 2026-12-01。`main` / `origin/main` 基线为 `b5b24e9`；#28、#44 及维护者补丁已推送，产品版本仍为 0.17.1，未发布 0.17.2。文档整理继续在 `quasi-main`，不改变产品源码。

## Mainline

- **已完成：#44 与 #28 评审、集成并同步 main。** 原始 PR 与维护者补丁经 `09abf45` 合入 `main`，之后的 `b5b24e9` 只更新记录。两项不再是待审任务，结果见下方「已完成」。
- **Phase 2：#26 评审与合入** `<< CURRENT`
  - 目标：核对最新 head，以落定 #28/#44 后的 `main` 为基线完成正式评审，按需协调作者修改，先在 `quasi-main` 集成，再同步 `main`。
  - 出口门：#26 经 `review-code` 通过并合入 `main`，最终合并内容通过 `pnpm check`。若发现结构性阻塞，记录原因并交维护者决定是否移出本批，不自动扩大收尾范围。
- **Phase 3：发版 0.17.2。** 按 `.dev/docs/release.md` 执行版本设置、CHANGELOG、打包和发布检查，内容以实际落地为准。当前未授权发版。
- **Phase 4：挂起项与下一批。** 完成本批后再讨论 I3、I4，基于新 `main` 重新组合候选，不预排。

## Current Phase：#26 流式 token 数与速度

1. 先核对 Git 状态、远端 `main` 和 PR #26 最新 head / 描述，再读取实际 diff。`PRE-REVIEW.md` 第 5 节只是粗筛，不替代 `review-code` 的方向、正确性和可维护性审查。
2. 粗筛时 #26 基于 0.17.0，并有 README / 投影测试文本冲突；此事实截至 2026-11-30。当前是否已 rebase、是否仍冲突必须重测，不能照旧记录直接解冲突。
3. 带入 watchpoint：指标不显示在待发气泡上；#30 恢复时不得把 `responseMetrics` 与 editable 队列混成第二套投影机制。相关快照见 `PRE-REVIEW.md` 第 4、5 节。
4. 需要作者修改时，先向维护者汇报并确定交接方式。#28 的本地接管授权不适用于 #26，也不授权改写或强推贡献者分支。
5. 通过后在 `quasi-main` 集成并运行适当检查，准备同步 `main`。推送、打标签、发版应分别依据届时授权，不沿用本轮一次性同步 main 的指令。

## Issues

### I2 · #26 正式评审未执行

- **Status:** ready。
- **待解决：** 最新 head、rebase/冲突状态和实际行为尚未正式核对。粗筛未发现阻塞不等于评审通过。
- **完成判据：** 正式评审通过、必要修改完成、合入 `main` 且检查通过；或维护者决定移出本批并记录原因。

### I3 · #27 工具结果图片预算未定

- **Status:** needs-discussion；仍挂起，不阻塞 #26。
- **原因：** 粗筛中的 dataUrl 图片内联方案缺少足够的总预算约束，可能超过 Desktop 32 MiB 帧上限，阻断对话更新。预算数值和最终取图方案尚未决定。
- **后续：** 维护者先定范围/预算，再核对最新 PR。#27 还需适配已落地 #44 的多区段分组，并保留带图工具不进入步骤组和 Worked 的例外。详见 `PRE-REVIEW.md` 与 `.dev/pending/pr#27_tool-result-images_261125.md`。

### I4 · #19+#30 单一队列机制与收尾归属未定

- **Status:** needs-discussion；等待本批完成后再推进。
- **原因：** 两个 PR 对本地未提交消息各有一套实现。粗筛建议以 #30 的 `editable` 为唯一机制，再保留 #19 的压缩开始/结束入口和 steer 压缩窗口处理；这仍是待确认的方案，不是已定实现。
- **后续：** 维护者确认方案及由作者还是维护者收尾，再按新基线开工。需验证 Restore all 撤回、`/compact` 应答时点、压缩中扩展消息触发运行、abort/stop/失败丢弃。细节在 `PRE-REVIEW.md` 第 5、6 节。

## 已完成

### I1 · #28 新会话继承模型

- **Status:** done，已合入 `main`；计划随 0.17.2 发布。
- 原 head `c341889` 合并于 `7c65ca0`。维护者补丁 `46304b9` 限定宿主范围，`f49f614` 修复 RPC 失败语义，经 `c0c3d3b` 集成，再随 `09abf45` 同步到 `main`。
- 已定规则：VS Code 单根 workspace（含授权 worktree）支持继承，multi-root 的普通和标签页新建均跳过；Desktop 从选中 Project 的活动会话继承，不按注册 Project 总数禁用。显式参数、自定义启动、Resume 与非 Pi runtime 的既有行为保持不变。只在 Pi 明确拒绝模型时回退，超时则终止该次启动及其子进程，避免迟到切换。
- 契约和实现见 `apps/pi-client/src/host/session-lifecycle.SPEC.md`、`apps/pi-client/src/host/SessionRegistry.ts`、`apps/pi-client/src/core/sessions/SessionRuntime.ts` 和 `packages/pi-rpc/src/protocol/protocolErrors.ts`；对应回归测试已保留。
- 已[告知作者无需再改](https://github.com/frostime/pi-vscode-ui/pull/28#issuecomment-7306496780)。#38 后续合入时仍需核对 fork 的源模型选择与新建继承互不覆盖。

### I5 · #44 结束轮次的步骤折叠

- **Status:** done，已合入 `main`；计划随 0.17.2 发布。
- 保留完整 head `ace11f2`（包括停止后回复下方步骤保持分组），通过 `80892d7` 集成，再随 `09abf45` 同步到 `main`。两个设置各管步骤分组和 Worked 摘要，行为已落到代码、设置说明、UI SPEC 和测试。
- 既有的「摘要内分组丢失结构性分隔点」问题仍留待后续处理，维护者明确不阻塞 #44。备忘为 `.dev/backlog/pr44-summary-step-group-boundaries.md`；backlog 默认被 Git 忽略，该文件是本地备忘，已保留但未推送。

## 验证与版本状态

全量 `pnpm check` 在补丁提交 `f49f614` 和 `main` 合并点 `09abf45` 均通过，覆盖 lint、类型、测试、两产品 JS 构建和 bundle 预算。包测试分别为 RPC 45、provider usage 162、pi-client 468、VS Code 508 通过/1 跳过、Desktop 229；未运行真实 GUI/native 检查。独立复核未发现本次补丁的阻塞问题。

CHANGELOG、版本号和发布由维护者在 Phase 3 处理；不能把代码已进 `main` 视为 0.17.2 已发布。已完成的收尾文档和旧 pending 不再保留为活动入口，必要时可从 `b5b24e9` 或更早提交查询。
