# Safe Parallel Fork — Technical Method & Evidence

本文记录满足 [safe-parallel-fork.TARGET-SPEC.md](safe-parallel-fork.TARGET-SPEC.md) 的当前选定技术路线、已验证证据边界、被排除方案及实现期必须补验的未知项。若后续实测推翻某项前提，应修改本文并在 [safe-parallel-fork.PLAN.md](safe-parallel-fork.PLAN.md) 激活对应退路，不静默放宽 `TARGET-SPEC`。

---

## 1. 选定技术路线：非对称双路径 + 点击时只读 FIFO 定位

### 1.1 空闲路径（保持原生进程内 Fork）

- 沿用 `main@b3c3de6` 的 `SessionRegistry.forkMessage` 空闲分支（[SessionRegistry.ts](../../../apps/pi-client/src/host/SessionRegistry.ts#L652-L734)）：继续在源会话 A 的当前 Pi 进程内执行 `runtime.executeFork(entryId)`，保留 `#forkOperation` 与 `#assertSessionOutsideFork`（保证 `main` 上的 `inspectContext` 等调用方继续受保护）。
- Pi 提交后热进程随 B 走，A 保留为 `stopped` Runtime 并在选回或发送时按需重启；不增加后台自动预热。空闲路径下原有扩展钩子由原实例处理，但不承诺 B 继承任意进程内存。
- 并行接口衔接：与原 PR `#39`（模型/思考等级继承，已并入 PR `#38`）对接时，源模型与思考等级必须在 Fork 切换 Runtime 前捕获并在 `reconcileFork` 阶段应用。

### 1.2 忙碌路径（Phase 1：隔离快照 `T` + 独立 `pendingFork` 视图）

#### (a) 入口防重、操作登记与前置门禁
- **所有 Fork 入口先按源会话防重，再分流空闲/忙碌**：移除全局 `#withSessionCreation` 锁后，A 可能在辅助进程 `P` 执行期间转为空闲；若此时用户再次点击 A，绝不能滑入空闲路径与进行中的 `P` 并发。因此必须在分流 `forkNeedsOwnProcess(runtime)` 之前先检查该 `sourceId` 是否已有活跃 `#forkOperation` 或 `#processForks`（以及已开始的 `/new` 或切树交互）。
- **第一个 `await` 之前同步登记操作**：记录 `operationId`、`sourceId`、`forkId`、`target`、`resultSelection`、`phase`、`cancelRequested` 等元数据，并立即推送视图变更。一旦进入忙碌路径，即使 A 随后转为空闲，本次操作也绝不中途切换策略。
- **显式拒绝不支持的前置条件**（首版收窄范围，不静默降级）：
  - `runtime.customLaunchArguments.length > 0`（不复制任意自定义参数，也不无声跳过 `-e` 扩展）；
  - Ephemeral 会话、`oh-my-pi`（OMP）兼容模式不满足能力、历史未 `loaded`、源正在 `isCompacting` 或 `isNavigatingTree`；
  - 已有未完成忙碌 Fork（第一阶段先维持一次只允许一个后台忙碌 Fork，但移出 `#withSessionCreation`，不阻塞其他会话的 `New`/`Resume`，同时诚实保留现有 `#startQueue`/`#historyQueue` 排队语义）。

#### (b) 隔离临时快照 `T`（`apps/pi-client/src/host/forkSnapshot.ts`）
- **为什么只用 `--session T`**：
  - `SessionManager.open(T, customSessionDir)`（Pi `session-manager.js:664-674, 1388-1405`）按 `header.cwd` 或 `customSessionDir` 计算 `this.sessionDir`，因此 `T` 放在私有临时目录时，`createBranchedSession` 仍直接把目标 `B_file` 写进 A 的真实 `sessionDir`，且辅助进程 `P` 从始至终不打开 `S`。
- **构造规则**：
  1. 在运行 Pi 的 Host 私有目录下独占创建本次操作目录与文件 `T`（路径仅含随机操作 ID，**不含源会话标题或项目名**）；POSIX 使用 `0o700` 校验目录归属与权限，Windows 不得仅凭 `%TEMP%` 名称断言私有，须核验当前用户目录/独占创建边界。
  2. **先写入归属元信息，再写入任何对话字节**：记录当前 Host `pid`（并在辅助 Pi 启动后补充其 `childPid`）与操作 ID，绝不写入 FrostPi 会话索引、日志或诊断导出。
  3. 只读打开真实源文件 `S`，校验首行是受支持的 Pi 会话头（`type === "session"`、`version === 3`）且与预期源会话身份一致；固定本次打开时观测到的文件字节长度，流式复制到最后一条完整换行符 `\n` 之前（若末尾存在 A 并发追加中的不足一行残片，直接截断丢弃，绝不把残行当作已保存目标）。
  4. **仅在 `T` 的首行改写两个字段**：`id` 改为新 `randomUUID()`（隔离按 `sessionId` 管理外部状态的扩展）；`cwd` 对齐为 A 的规范 `spawnCwd`。其余所有 entry 字节原样流式复制，FrostPi 不解析、不重建 Pi 的树/label/compaction。
  5. 任意读取失败、格式不兼容、首行不匹配或源已更换立即中止并清理，**绝不回退到 `--session S`**。
- **启动、提交边界与清理规则**：
  1. `P` 经 `#startQueue` 启动 `--session T`；队列轮到时先复查 `cancelRequested || #disposed`，命中直接退出不拉起子进程。首次启动期间保留取消入口和有限的启动期限（当前 `SessionRuntime` 为 45 秒）。若收到阻塞式提问，提示 Pi 可能尚不能读取答复，不得把写入 stdin 视为用户选择已生效。取消或启动失败时停止 `P`、释放队列并清理 `T`（见 §2.3）。启动后核验 `P` 实际打开的是 `T` 与预期临时 `sessionId`。
  2. **第一阶段保留 `P` 现有的 `loadHistory(true)` 与 `SessionRuntime.executeFork(entryId)` 预检**（确保选中 entry 在活动路径内且草稿图片取自权威投影，不在止血补丁中重写历史和附件逻辑；后续视大文件性能证据再单独优化）。
  3. **精确提交判定**：Pi 的 `fork` RPC 即使返回 `success: true`，结果仍可能带 `cancelled: true`（见 [SessionRuntime.ts](../../../apps/pi-client/src/core/sessions/SessionRuntime.ts#L654-L661)）。**只有明确返回 `cancelled: false` 才算已提交**；明确返回 `cancelled: true` 走未提交清理。若发出 `fork` 后失联、超时或被停止，无法证明磁盘没有产物，绝不擅删任何目标文件。一旦已提交，提交结果优先于迟到的取消请求；即便尚未登记入列表也要做好收尾。
  4. **先 `getState()` 核验目标，再 `reconcileFork`**：提交后必须先向 `P` 调 `getState()` 核验新的 `sessionFile` 与 `sessionId` 均已独立于 `S` 和 `T`、且 `B_file` 不在待删临时目录内，**严禁使用缓存的 `T` 身份或先调用 `set_session_name` 再核验**（当前 `reconcileFork` 第一步就是 `api.setSessionName`，必须前置校验）。注意首条消息 U1 分叉时 `B_file` 仅有独立路径、磁盘可能尚无实体文件，不能以 `existsSync(B_file)` 作为通用成功条件。
  5. **全路径清理与异常退出回收**：
     - 清理必须覆盖所有分支：快照写到一半失败、排队取消、启动失败、历史加载失败、预检失败、扩展否决、目标核验失败、`reconcileFork` 失败、用户取消以及 `Registry.dispose()`。
     - 成功提交并经 `getState()` 确认 `P` 已离开 `T` 后立即释放本次临时目录；未提交分支则先 `P.stop()` 再删 `T`。删除失败仅记脱敏错误类别（不输出含路径的原始 `fs` 异常文本），且不得把已成功 Fork 伪装成失败。
     - 异常退出遗留回收：仅在下次安全启动时清扫本应用私有父目录下带合法归属元信息、且**确认 Host PID 与辅助 Pi PID（若有）均已退出**的目录；权限不足或状态不确定时一律按“可能存活”跳过，绝不盲扫公共临时目录或仅凭 mtime 删除；不承诺崩溃瞬间零残件。
  6. **注册与焦点保护**：只有 `reconcileFork` 成功且结果可用时才将 B 以 Provisional 登记入 `#runtimes`/`#records` 并调用 `onSessionOpened(forkId, sourceId)`（Desktop 保留原 Project 归属）。若用户期间已切走，**不仅 Registry 不切换 `#activeSessionId`，`WebviewActionDispatcher`（[WebviewActionDispatcher.ts](../../../apps/pi-client/src/host/bridge/WebviewActionDispatcher.ts#L288-L319)）也须检查焦点/来源上下文，避免无条件打开新标签页抢焦点**（Phase 1 负责焦点策略，原 PR `#40` 同组开页仅负责新开结果标签页的列位置）。提交后若 `reconcileFork` 失败，不删 `B_file`，明确告知“分叉已创建但未能打开”，不报作“已取消”。

#### (c) 复用现有 Webview 卡片、独立 `pendingFork` 模型与 Phase 1 桥接更新
- 辅助进程 `P` 继续由自身的 `ExtensionUiCoordinator` 持有待答请求与 `timeout` 定时器。就绪后，`session_before_fork` 和 `session_start(reason: "fork")` 的提问都走同一条回答路径。后者发生在 Pi 切换会话后、`fork` RPC 返回前，此时 `P` 仍未登记为正式会话。
- `SessionViewModel` 新增独立的只读字段 `pendingFork?: PendingProcessForkView`（含 `operationId`、`phase`、`targetKey`、`pendingExtensionUi: PendingExtensionUiView[]`），**不把 `P` 的请求混入 A 自身的 `pendingExtensionUi`**；但 `SessionSummaryView.requiresUserInput`（`SessionRegistry.snapshot()`，驱动侧栏提示红点、后台通知及 Desktop `waitingSessionIds`）应计算为 `view.pendingExtensionUi.length > 0 || (pendingFork?.pendingExtensionUi.length ?? 0) > 0`，确保用户切走时仍能收到后台 Fork 待答提醒。
- `SessionInteraction.svelte`（**包括常规视图与 `{#if review}` 批注审查分支**，保持“批注审查绝不隐藏阻塞式宿主扩展 UI”的既有契约）与 `ExtensionUiHost.svelte` 复用现有 `ExtensionUiRequestCard.svelte` 渲染 `session.pendingFork.pendingExtensionUi`（标注“并行 Fork”，并支持透传 `operationId` 以区别于普通请求），同时在操作区提供绑定到 `operationId` 的 **Cancel Fork** 入口（页面/标签页重建后自动从 Host 视图恢复，不含宿主重启恢复）。
- **Phase 1 即更新 `webviewToHost` 协议、`bridgeVersion` 与 `webview-bridge.SPEC.md`**（不等 Phase 2）：
  - `cancelFork` 须统一携带 `(sessionId, operationId)`（当前 [webviewToHost.ts](../../../apps/pi-client/src/shared/bridge/webviewToHost.ts#L131) 仅有 `sessionId`）：空闲 `#forkOperation` 同样分配 `operationId` 并暴露给 `Composer.svelte`（L255 空闲 Cancel Fork），忙碌 `#processForks` 经 `session.pendingFork.operationId` 传出，防止旧页面迟到的取消停掉下一次 Fork；
  - 辅助进程扩展 UI 回答显式携带 `(sessionId, operationId, requestId, response)`（不靠字符串前缀猜测），Host 严格校验三者匹配且请求仍在 `P` 待答队列中（`respondQuestion` 不受影响，因辅助进程 `P` 永不执行 Agent 轮次）。
- **冲突操作保护**：
  - 区分 A 的 `abort`（Stop response，不取消 `P`）与 `stopSession`（Stop Pi process，忙碌 Fork 期间阻塞）；取消 Fork 不中断 A。
  - 忙碌 Fork 进行中，对 A 的 `closeSession`、`deleteSession`、`stopSession`、`retrySession`、`restartAllSessions`、`/new`、切分支均阻塞提示先取消或等待，且在确认对话框返回后再次校验并发状态。

### 1.3 进行中消息定位（Phase 2：交付 `#36`，点击时只读 FIFO 定位）

- **不改变常规流式刷新节奏，不推进 `#entries.cursor`，不触发流式期全量替换**。
- `ConversationProjection` 仅在 `#markLiveTurnEligible`（Pi 已发出该用户消息事件；注意**资格表示 Pi 已发出 user 事件，不等于已确认落盘**）时给该 `userMessage` 标记 `forkEligible: true`；对账采纳真实 `sourceEntryId` 后清除。
- `webviewToHost.ts` 的 `forkMessage` 在 Phase 2 扩展为 `{ entryId: string } | { messageId: string }`（与 `#39`/`#40` 解耦）。
- 点击 `messageId` 时，先在 `SessionRegistry.forkMessage` 同步防重并登记操作，再执行只读定位：
  1. 同步捕获源实例引用、投影代次、`baseLeafId = #entries.leafId`、`cursor = #entries.cursor`、目标在 `#eligibleLiveTurnIds` 有效序列中的 0-based 下标 `k` 及序列快照；若此时已因对账拥有 `sourceEntryId`，直接采用。
  2. 只读调用 `api.getEntries(cursor)`，用 `SessionEntryState` 的活动路径接续校验提取新增 `user` entry，取下标 `k` 对应的候选 entry。
  3. 异步返回后**复核源实例、投影代次、游标与合格队列未发生漂移**；若中途已发生正常对账，允许按原 view id 重新读取已采纳的 `sourceEntryId`；若 `k` 尚未落盘、分支跳转、路径无法接续、新增持久化用户数与合格队列不一致或检测到未对齐的外部扩展注入用户消息，**一律拒绝**（同时间戳本身不必拒绝，由 FIFO 区分；数量相等本身亦不作为唯一性证明，绝不按时间戳或文本猜）。Phase 2 若未通过全部竞态验证则暂不放开无 ID 气泡入口，不阻塞 Phase 1。

---

## 2. 已验证的证据边界（锚定版本与范围）

### 2.1 Pi 1.11.0 隔离快照底层探针（前期离线复现记录）
- **实测范围与限定**：使用 Pi `1.11.0`、Windows、Node `24.12.0`、本地离线流式 provider 与 Pi 官方 `examples/extensions/confirm-destructive.ts`，在隔离目录内通过**直接调用 RPC 客户端**完成（一次性探针脚本不入库；**不是** `b3c3de6` 的完整 `SessionRegistry` 端到端，也**未**实现生产级流式复制，未覆盖完整 GUI）。
- **实测结果**：
  - `current parallel`：快照 `T` 换新 UUID；U2 草稿与前缀历史正确；B 发送并完成新回复时 A 仍在 streaming；删 `T` 后 A、B 均可重开并继续对话（再 Fork、所有扩展及整个恢复界面未穷尽验证）。
  - `current stale`：A 写完回答 2 后、`P` 在 `session_shutdown` 写 `pi.appendEntry`，校验在 `P` 退出写入窗口前后 `S` 字节未受 `P` 改动，重开 A 仍见回答 2。
  - `prior parallel custom`：U1 在自定义 `--session-dir` 下产出独立目标路径（初始尚无实体文件），发送后落盘并可重开。
  - `veto parallel`：对辅助实例的官方 `select` 回答 No 后 Pi 否决，A 正常完成。
  - **已证实代价**：Pi 将 `B.parentSession` 写入为被删的 `T` 路径；除 Pi 原生 TUI `/resume` 树缩进外，依赖父路径的扩展亦可能受影响。

### 2.2 扩展静态抽查（非穷尽，不能外推到所有第三方扩展）
- 对 Pi 官方 `examples/extensions/` 及若干常用用户扩展做了静态抽查：
  - 抽查样本中未见读取 `header.parentSession` 或 `event.previousSessionFile` 的逻辑（官方 `handoff.ts` 仅在新建会话时写入）；
  - 静态可见部分扩展会按 `ctx.sessionManager.getSessionId()` 管理外部会话状态并在 `session_shutdown` 执行清理——虽然未实测复现外部状态被误删，但已足以说明快照 `T` 必须使用独立 UUID，以避免辅助实例与运行中 A 混淆身份（实现期可补一个合成扩展测试验证两侧 `sessionId` 隔离）。

---

### 2.3 Pi 1.11.0 首次启动与 Fork 后重新绑定的区别

- **调用顺序**：`dist/modes/rpc/rpc-mode.js` 的 `runRpcMode` 先 `await rebindSession()`，再用 `attachJsonlLineReader` 监听 stdin。`dist/core/agent-session.js` 的 `bindExtensions` 会等待 `session_start` 处理器返回。首次启动时若处理器等待用户答复，Pi 能发出问题，却无法在等待期间读取答复。Fork 后重新绑定时监听器已经就绪。
- **最小对照**：Windows 上运行真实 `runRpcMode`，用模拟 Session 在首次绑定和 Fork 重新绑定时分别调用 `uiContext.confirm`（超时 1 秒）。客户端两次都立即回复 `confirmed: true`。首次约 1007 ms 后返回默认值 `false`，重新绑定约 1 ms 后返回 `true`。只验证了 RPC 收发顺序，未覆盖真实扩展、Registry 或 GUI。
- **适用范围**：维护者接受首次启动受阻时本次 Fork 可失败。不能仅凭收到早期请求就断言扩展一定在等待；保留正常启动机会，不自动作答、不无限延长启动期限。若上游改为先监听 stdin，再复核该例外。

## 3. 已排除路线与继续有效的因果记录

| 被排除方案 | 排除原因（防止后续重复踩坑） |
|---|---|
| **PR `#38`：空闲路径也切辅助进程** | 隐藏 `session_before_fork` 确认 UI、使无 timeout 请求挂死并占住 `#withSessionCreation`、失去空闲原生扩展内存态与 `-e`、扩大同文件双写风险，且删除 `#assertSessionOutsideFork` 造成合并后 `inspectContext` 构建回退。 |
| **辅助进程直接 `--session S`** | 双进程共享同一 JSONL 与同一 `sessionId`，受控时序下已复现 `session_shutdown -> pi.appendEntry` 旧叶分支掩盖 A 新回复，且按 `sessionId` 管理外部状态的扩展可能混淆两实例。 |
| **CLI `--fork S` 或 `--no-session`** | `--fork S` 在 Pi 真实 `sessionDir` 落地全历史中间文件，崩溃/取消污染 `/resume` 且 `parentSession` 仍指中间文件；`--no-session` 为内存态，`fork` 不落盘。 |
| **Fork 完后手动改写 `B.jsonl` 首行** | 与活着的 `P` 并发写冲突；先停 `P` 再改写再重启无法覆盖未落盘的 U1、多付一次冷启动与重复生命周期钩子，并违反不篡改 Pi 正式会话文件红线。 |
| **用 `ClientHost.window` 弹窗承接辅助进程 UI** | 缺 `timeout` 自动关闭与多行 `editor`，重复维护第二套残缺问答 UI；复用现有 Webview `ExtensionUiHost` 语义更完整。 |
| **常规 `message_end(user)` 主动刷 `getEntries` 推进 `cursor`** | 侵入每轮正常流式路径；改为点击时只读定位可做到常规流式零额外开销。 |
| **上游只加显式 `parentSession` 参数** | 仅能修父链，无法避免双写或去掉临时副本 `T`；要去掉 `T` 还需 Pi 上游提供不切换源实例的指定节点分叉能力。 |

---

## 4. 实现与合入前待补验项

1. **生产级流式快照拷贝**：大文件、并发追加末尾半行截断、首行改写与 Windows 文件访问表现。
2. **首条消息 U1 + 图片附件**：在 Phase 1 保留预加载与 Phase 2 实时定位下的端到端验证。
3. **归属校验与崩溃清理**：活窗口与存活 `P` 绝不被清扫；崩溃遗留（宿主与子进程均退出）下次安全启动可回收；删除失败日志不含路径。
4. **完整 `pendingFork` UI 与并发控制**：用真实扩展分别验证首次启动受阻时的提示、取消与启动超时清理，以及就绪后分叉确认和重新绑定时的回答/否决/`timeout`/多行 `editor`；`(sourceId, operationId)` 乱序取消；A 在 U2 等待期间 settle 后再次点击 A 防重入；`New`/`Resume` 切走后再完成不抢焦点；关闭/重开标签页恢复 Cancel Fork；共享启动队列不被启动期扩展 UI 长期卡死。
5. **合成 `sessionId` 隔离测试**：用合成扩展分别记录 A 与辅助实例的 `sessionId`，验证二者隔离且辅助退出不触发 A 身份清理。
6. **Phase 2 `#36` 竞态验证**：同时间戳 `[e1, e2]`、被拒输入、steer、扩展插入未对齐用户消息、点击与 `agent_settled` 对账竞态。
7. **目标文件提前可见（待验证）**：若分叉前缀已有对话，Pi 的 `createBranchedSession` 可在 `fork` RPC 返回前写出 B。用扩展在 `session_start(reason: "fork")` 暂停，检查 `SessionCatalog.discoverPiSessions` 能否发现 B，以及 `SessionRegistry.#openSession` 能否在 B 登记前再次打开它。若能复现，防止同一目标被两个进程同时打开，不阻塞无关会话的 Resume。
8. **实机双端验收**：真实 VS Code（侧栏 + Session Tab）与 Desktop（Project 归属 + 切换视图）手动回归。
