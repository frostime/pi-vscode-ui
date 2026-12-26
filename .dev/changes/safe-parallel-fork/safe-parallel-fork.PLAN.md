# Safe Parallel Fork — Execution Plan

关联文档：[safe-parallel-fork.TARGET-SPEC.md](safe-parallel-fork.TARGET-SPEC.md) | [safe-parallel-fork.METHOD.md](safe-parallel-fork.METHOD.md) | [Issue 草稿](drafts/github-issue-fork-hardening.md) | [PR #38 告知草稿](drafts/pr38-feedback.md)。

---

## Mainline

- **Phase 0 (`<< CURRENT`) — 文档定稿与待维护者审批（不发言、不改代码）**
  - 解决：`[I1]`（Issue 与 PR #38 告知草稿最终确认）。
  - 退出门禁：维护者审阅确认本 change 与两份对外草稿。**本阶段通过仅代表文档就绪，不等同于授权发帖或启动代码实施**；须在维护者明确授权后再分别执行“对外发布”与“切分支编码”。
- **Phase 0.5（并行独立整合分支）— 从 `quasi-main` 切分支整合 PR `#38` 贡献（保留署名）**
  - 解决：`[I7]`（模型/思考等级继承 + 同组开页）。
  - 做法：从 `quasi-main` 切独立整合分支（如 `feat/fork-improvements`），在该分支吸收 PR `#38`（或结合其原独立提交保留署名），保留模型/思考等级继承（修好 `setModel` 失败回退且不改变 `/new`）与同组开页、恢复当前空闲进程内 Fork 与 `#assertSessionOutsideFork`、撤回时间戳反查，**验证全绿后再合入 `quasi-main`**，避免 `quasi-main` 出现不可编译或已知严重回归的中间态。
  - 退出门禁：两路径模型恢复、失败回退、`/new` 不变、同组开页/侧栏选择、既有确认/取消/保护用例全绿，干净合入 `quasi-main`。
- **Phase 1 — 忙碌 Fork 隔离止血（在 `feat/safe-parallel-fork` 或独立分支实施，待维护者授权启动；发版节奏由维护者另行决定）**
  - 解决：`[I2]`（隔离快照 `T` 与归属清理）、`[I3]`（独立 `pendingFork` Webview UI 投影、路由与 Phase 1 桥接协议更新）、`[I4]`（按源防重、移出全局新建锁、`(sourceId, operationId)` 取消、冲突操作与焦点/Project 保护）、`[I5]`（`PRIVACY.md` 与 `session-lifecycle.SPEC.md` / `webview-bridge.SPEC.md` 更新）。
  - *分支基线约定*：因 Phase 0.5 与 Phase 1 均会改动 `SessionRuntime.reconcileFork`、`SessionRegistry.forkMessage/#forkInNewProcess` 与 `WebviewActionDispatcher.ts`，建议待 Phase 0.5 合入 `quasi-main` 后再以更新后的 `quasi-main` 同步/变基 `feat/safe-parallel-fork` 推进 Phase 1（若提前并行编码，则以 `quasi-main` 合入 Phase 0.5 后执行一次 rebase 再合回）。
  - 退出门禁：四项底线验收全绿（`P` 不写 `S` 且重开 A 见回答 2；辅助进程首次启动受阻时提示并安全退出，就绪后支持扩展确认/否决/超时/多行；取消/崩溃清理及不阻塞其他会话 `New`/`Resume`；同源转空闲防重入、乱序取消与不抢焦点），VS Code 与 Desktop 构建及实机核心路径验收通过。
  - *分支预案*：若某项实测暴露快照复制或 UI 边界无法可靠收口，先收窄或禁用对应忙碌入口，**绝不回退为同文件双开**。
- **Phase 2 — 进行中消息 U2 安全 Fork（`#36`，独立分支/PR）**
  - 解决：`[I6]`（点击时只读 FIFO 定位与防误选门禁）。
  - 依赖：Phase 1 合入稳定（提供同步前置防重、操作登记与统一忙碌生命周期）。
  - 退出门禁：同时间戳 `[e1, e2]`、被拒气泡、steer、扩展插入未对齐用户消息及对账竞态测试全绿，同步 `webview-bridge.SPEC.md` 与 `conversation-projection.SPEC.md`；未达标则保持无 ID 气泡不可点，不阻塞也不回退 Phase 1。
- **Phase 3（可选 / 长期）— Pi 上游能力提案**
  - 向 Pi 上游提出“不切换源实例的指定 entry 分叉”RPC（注：仅增加显式 `parentSession` 参数只能修父链、不能去掉副本 `T`），消除新忙碌 Fork 的临时副本与 TUI 缩进差异；**不阻塞以上任何阶段**。

---

## Current Phase

### Phase 0 · 文档定稿与待维护者审批

- **目标与边界**：按维护者最终确认的方案定稿——Issue 定位为记录现有 Fork 底层问题与后续重构方向；PR #38 留言定位为礼貌告知维护者将自行在独立分支整合贡献（不要求作者继续拆改，不提前宣称已合并）。本阶段**严禁修改产品源码、严禁向 GitHub 发 Issue 或评论、严禁合入分支**。
- **执行流**：
  1. 维护者审阅并确认 [github-issue-fork-hardening.md](drafts/github-issue-fork-hardening.md) 与 [pr38-feedback.md](drafts/pr38-feedback.md)；
  2. 获授权后：先发布 GitHub Issue 拿到真实编号，再填入 PR #38 告知文案发布；
  3. 获授权后：从 `quasi-main` 切独立整合分支完成 Phase 0.5（整合模型继承与同组开页并保持 `quasi-main` 始终可构建、无回归），同时并行推进 Phase 1（隔离快照 + `pendingFork` UI + 生命周期加固）。
- **退出门禁**：维护者确认草稿并分别给出“对外发布”与“启动整合/实现”的明确指令。
- **Now:** change 与草稿已在 `feat/safe-parallel-fork` 提交。维护者已确认辅助进程首次启动受阻时的兼容性边界（[TARGET-SPEC §1.4](safe-parallel-fork.TARGET-SPEC.md)）。仍待确认对外草稿，并分别授权发布与代码工作。

---

## Issues

### I1 · 问题跟踪 Issue 与 PR #38 告知文案定稿
- **Status**: `in progress`
- **Causal context**: 维护者已确认不再要求 PR #38 作者手工拆分，而由维护者在 `quasi-main` 的独立分支自行整合模型继承与同组开页（保留署名），并用公开 Issue 记录审查中发现的 `#13` 底层并发写入/扩展交互风险与实时消息定位重构方向供参考。
- **Resolution**: 英文 Issue 与中文 PR 告知草稿获维护者确认并在获授权后发布；发布后关闭本 issue。

### I2 · 忙碌 Fork 同文件写入与共享 `sessionId` 风险（`#13` 遗留）
- **Status**: `ready`（待维护者授权启动 Phase 1）
- **Causal context**: `main` 的 `#forkInNewProcess` 直接用 `--session S` 启动辅助进程 `P`，受控时序下已复现 `session_shutdown -> pi.appendEntry` 在旧叶写兄弟分支掩盖 A 新回复，且共享 `sessionId` 可能令按会话 ID 管理外部状态的扩展混淆两实例（详见 [METHOD.md §1.2(b)](safe-parallel-fork.METHOD.md)）。
- **Blocked by**: 仅等待维护者授权启动 Phase 1。
- **Resolution**: 落地私有临时快照 `T`（按打开时观测长度流式复制完整记录、仅改写 `T` 首行 `id` 与 `cwd`）、先 `getState()` 核验再 `reconcileFork`、全分支与已退出 PID 归属清理、自定义启动参数显式拒绝，并通过真实 Pi 集成测试与合成 `sessionId` 隔离测试。

### I3 · 忙碌 Fork 扩展交互隐藏与 Phase 1 桥接协议更新（`#13` 遗留）
- **Status**: `ready`（待维护者授权启动 Phase 1）
- **Causal context**: 辅助进程 `P` 不在 `#runtimes` 中且 `onChange` 被丢弃，导致启动期与 `session_before_fork` 的阻塞式扩展请求无处展示；且 `cancelFork` 当前桥接仅传 `sessionId`，缺少 `operationId` 易引发旧页面迟到取消误杀下一次 Fork（详见 [METHOD.md §1.2(c)](safe-parallel-fork.METHOD.md)）。
- **Blocked by**: 仅等待维护者授权启动 Phase 1。
- **Resolution**: 在源会话 `SessionViewModel` 上增加独立 `pendingFork` 字段（不混入 A 的 `pendingExtensionUi`），复用 `ExtensionUiHost.svelte` 渲染并按 `(sourceId, operationId, requestId)` 路由，Phase 1 同步更新 `webviewToHost`、`bridgeVersion` 与 `webview-bridge.SPEC.md`，覆盖就绪后的确认/否决/`timeout`/多行 `editor`。首次启动被扩展提问阻塞时，验证提示、取消及启动超时清理，不以展示卡片作为答复成功的证据（[METHOD §2.3](safe-parallel-fork.METHOD.md)）。

### I4 · 忙碌 Fork 防重入、锁解耦、冲突操作与焦点/Project 保护
- **Status**: `ready`（待维护者授权启动 Phase 1）
- **Causal context**: 移出 `#withSessionCreation` 后，若 A 在后台 Fork 期间转空闲，须防止再次点击 A 滑入空闲路径；此外 `#startQueue` 排队后取消仍可能启动 Pi，关闭/删除/停止进程/重启/`/new`/切分支存在竞态，且 `WebviewActionDispatcher` 当前无条件打开结果标签页可能抢焦点（详见 [METHOD.md §1.2](safe-parallel-fork.METHOD.md)）。
- **Blocked by**: `[I2]`、`[I3]`（共享操作登记与视图模型）。
- **Resolution**: 所有 Fork 入口先按源防重再分流、移出 `#withSessionCreation`、`#startQueue` 复查取消、保护 `closeSession`/`deleteSession`/`stopSession`/`retrySession`/`restartAllSessions`/`/new`/切分支及确认框后竞态、区分 `abort` 与 `stopSession`、切走后不抢焦点且保留 Desktop Project 归属；覆盖乱序取消与转空闲重入单测。另验证 Pi 已生成目标文件但 FrostPi 尚未登记时，`Resume` 是否可能重复打开该文件（[METHOD §4](safe-parallel-fork.METHOD.md)，尚未复现）。

### I5 · 隐私声明与模块 SPEC 同步
- **Status**: `ready`（待维护者授权启动 Phase 1）
- **Causal context**: 临时快照 `T` 会在私有临时目录短暂保存完整会话副本（崩溃可能暂留），且忙碌 Fork 产出的 `B.parentSession` 指向 `T`；须同步更新 [PRIVACY.md](../../../PRIVACY.md) 与受影响 SPEC，并确保清理失败日志脱敏。
- **Blocked by**: `[I2]`、`[I3]`、`[I4]`（随 Phase 1 同一 PR 同步合入）。
- **Resolution**: 更新 `PRIVACY.md`、`session-lifecycle.SPEC.md`、`webview-bridge.SPEC.md`，措辞与实际代码和边界一致。

### I6 · 进行中消息（U2 / steer）安全定位（`#36`）
- **Status**: `ready`（排在 Phase 2）
- **Causal context**: 运行中轮次的用户消息在 `agent_settled` 前可能尚无持久化 `sourceEntryId`，用户无法在长任务期间直接从当前提问 U2 分叉；PR `#38` 的时间戳反查在受控反例中碰撞误选并暴露失败气泡按钮（详见 [METHOD.md §1.3](safe-parallel-fork.METHOD.md)）。
- **Blocked by**: `[I4]`（依赖 Phase 1 的同步前置防重与操作登记）。
- **Resolution**: 仅对 `#markLiveTurnEligible`（Pi 已发出 user 事件）标记 `forkEligible: true`，点击时只读查询 `get_entries(cursor)` + 活动路径新增 user 第 `k` 项定位 + 源/代次/游标/队列无漂移复核（不推进常规 `cursor`、不改流式投影），无法证明唯一性则拒绝；通过同时间戳、被拒输入、steer、外部注入及对账竞态测试。

### I7 · 在独立整合分支吸收 PR `#38` 贡献（模型继承 + 同组开页）
- **Status**: `ready`（待维护者授权启动 Phase 0.5）
- **Causal context**: 由维护者从 `quasi-main` 切独立整合分支吸收 PR `#38` 贡献（保留作者提交/署名），保留模型/思考等级继承（切换前捕获、两路径应用、`setModel` 失败不改兜底模型思考等级且不改变 `/new`）与同组开页，恢复空闲原生 Fork 与 `#assertSessionOutsideFork`，撤回时间戳反查，验证通过后再合入 `quasi-main`；GitHub 上 PR `#38` 的最终状态按实际同步到 `main` 的 Git 历史处理。
- **Blocked by**: 仅等待维护者授权启动 Phase 0.5（与 Phase 1 可并行准备）。
- **Resolution**: 整合分支全部测试与构建通过并合入 `quasi-main`（无不可编译中间态），PR `#38` 获礼貌告知并最终按 `main` 同步状态收口。
