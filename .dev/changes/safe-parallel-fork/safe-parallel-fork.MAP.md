# Safe Parallel Fork — Context Map

面向新接手本 change 的 Agent 的快速定位索引：汇总关键 Git 锚点、FrostPi 代码入口、Pi `1.11.0` 外部运行时契约及验证入口。阅读顺序建议：`TARGET-SPEC` → `METHOD` → `PLAN` → 本文。

---

## 1. Git 基线、PR 与历史提交锚点

- **当前仓库基线**：`main` 与 `quasi-main`（发布前整合分支，发版时同步至 `main`）均在 `b3c3de6`（FrostPi `0.19.1`）。
- **外部 PR `#38`**（原基线 `6a88072`，提交 `a8cc40b`、`4a021b8`）：
  - 合并了四项诉求：进行中消息 Fork（原已关闭 PR `#36`）、空闲也走辅助进程（`#38`）、源模型/思考等级继承（原已关闭 PR `#39`，远端提交 `69dab97` 不在本地对象库，其改动已合并进本地 `4a021b8`）、同组打开分叉标签页（原已关闭 PR `#40`，独立提交 `8c27b34` 本地可见）。
  - 与 `b3c3de6` 自动合并时的已知冲突：5 处文本冲突（`CHANGELOG.md`、`README.md`、`session-lifecycle.SPEC.md`、`webview-bridge.SPEC.md`、`bridgeVersion.ts`）+ 1 处无文本冲突的编译回退（`SessionRegistry.inspectContext` 仍调用被 PR `#38` 删除的 `#assertSessionOutsideFork`）。
- **历史 `#13` 忙碌 Fork 提交**：`f12b5c7`（引入辅助进程忙碌 Fork）、`f660361`（隐藏辅助进程与删除保护）、`2594ae3`（Provisional 语义）；早期空闲消息级 Fork：`58ad1bb`。
- **受控实验基线提示**：早期 stale-leaf 复现基线为 `691331e`（忙碌路径）与 `4a021b8`（PR `#38`）；空闲 `confirm-destructive.ts` 对比基线为 `6a88072` vs `4a021b8`。`691331e..b3c3de6` 的 Runtime 变动为 Context Inspector 准入，未改 Fork 主路径。

---

## 2. FrostPi 受影响代码与关键符号

### Phase 0.5（独立整合分支：模型/思考等级继承 + 同组开页）
- `apps/pi-client/src/core/sessions/SessionRuntime.ts`：
  - `reconcileFork`（当前约 L670–L685）：接收可选源 `{ model, thinkingLevel }` 并在 `setModel` 失败时不修改兜底模型的思考等级；
  - `#loadNewConversation`（约 L590–L598）：注意 `/new` 既有逻辑在 `setModel` 失败时仍可能应用 `thinkingLevel`，若共享 helper 严禁静默改变 `/new` 行为。
- `apps/pi-client/src/host/SessionRegistry.ts`：
  - `forkMessage`（空闲路径，约 L652–L734）与 `#forkInNewProcess`（忙碌路径，约 L749–L796）：在切换 Runtime 前捕获源模型与思考等级并传入 `reconcileFork`；保留空闲路径与 `#assertSessionOutsideFork`。
- `apps/pi-client/src/host/bridge/WebviewActionDispatcher.ts`（`case "forkMessage"` 约 L288–L319）与 `apps/vscode/src/extension/webview-host/SessionWebviewCoordinator.ts`（`openPanel` 约 L111–L131，内部调用已支持 `viewColumn` 的 `apps/vscode/src/extension/webview-host/SessionPanelManager.ts` L104–L114）：
  - 适配引入原 PR `#40` 的 `PanelPlacement`（`sameGroupAs`）与 `openPanel(sessionId, draft, placement)`（`b3c3de6` 当前尚无此参数），保留原有侧栏选择与焦点策略。

### Phase 1（忙碌 Fork 隔离快照、`pendingFork` UI、锁与取消加固）
- `apps/pi-client/src/host/forkSnapshot.ts`（新建）：独占私有目录创建、写入归属元信息（Host PID + 辅助 Pi PID）、按打开时观测字节上限流式复制至最后完整 `\n`、仅改写受支持 v3 首行 `id`（新 UUID）与 `cwd`、脱敏错误日志、已退出 PID 遗留清扫。
- `apps/pi-client/src/host/SessionRegistry.ts`：
  - `forkMessage`（所有入口先按源防重再分流空闲/忙碌，同步前置登记）、`#forkInNewProcess`（移出 `#withSessionCreation`，接入快照 `T`，`#startQueue` 复查取消，先 `getState()` 核验目标独立于 `S`/`T` 再进 `reconcileFork`，提交前后均清理 `T`）；
  - `sessionView` / `snapshot`（挂独立 `pendingFork` 视图，不混入 A 的 `pendingExtensionUi`；`SessionSummaryView.requiresUserInput` 需纳入 `pendingFork.pendingExtensionUi.length > 0`）；
  - `cancelFork`（按 `(sessionId, operationId)` 校验，空闲与忙碌统一）、`respondExtensionUi`（按 `(sessionId, operationId, requestId)` 严格路由；`respondQuestion` 不受影响，因辅助进程 `P` 不执行 Agent 轮次）；
  - 冲突操作门禁：`closeSession`、`deleteSession`、`stopSession`、`retrySession`、`restartAllSessions`、`startNewConversation`、`branchHere`、`switchBranch`（含确认对话框返回后复查；区分 `abort` 与 `stopSession`）。
- `apps/pi-client/src/core/sessions/SessionRuntime.ts`：
  - `executeFork`（约 L627–L668，注意 RPC `success: true` 仍可能返回 `cancelled: true`）；
  - `reconcileFork`（当前先调 `setSessionName`，核验目标身份须前置到 `getState()`）；
  - `customLaunchArguments`（约 L132、L970，存在时忙碌 Fork 显式拒绝）。
- `apps/pi-client/src/core/extension-ui/ExtensionUiCoordinator.ts`（`handle`、`respond`、`cancelAll`、`timeout` 定时器）。
- `apps/pi-client/src/shared/model/sessionViewModel.ts`、`apps/pi-client/src/shared/bridge/webviewToHost.ts`（当前 `cancelFork` 约 L131 仅含 `sessionId`，Phase 1 须加 `operationId` 并扩展 `pendingFork` 回答消息）、`apps/pi-client/src/shared/bridge/bridgeVersion.ts`。
- `apps/pi-client/src/host/bridge/WebviewActionDispatcher.ts`（`case "forkMessage"` 约 L288–L319：防止用户切走后结果标签页无条件打开抢焦点）。
- `apps/pi-client/src/ui/shell/SessionInteraction.svelte`（常规分支与 `{#if review}` 批注审查分支均须展示 `pendingFork` 待答卡片）、`apps/pi-client/src/ui/features/extension-ui/ExtensionUiHost.svelte`、`apps/pi-client/src/ui/features/extension-ui/ExtensionUiRequestCard.svelte`（需支持携带 `operationId` 路由辅助进程扩展回答）、`apps/pi-client/src/ui/features/composer/Composer.svelte`（约 L255 空闲 Cancel Fork 同步携带 `operationId`）、`apps/pi-client/src/ui/features/conversation/UserMessage.svelte`、`apps/pi-client/src/ui/features/conversation/forkMessageClient.ts`。
- `apps/desktop/src/main/createDesktopBackend.ts`（`onSessionOpened: (id, sourceId) => navigation.sessionOpened(id, sourceId)`：确保后台 Fork 完成时保留源会话原 Project 归属）。

### Phase 2（进行中消息 U2 安全定位，`#36`）
- `apps/pi-client/src/core/sessions/SessionEntryState.ts`：`continuedActivePath`（约 L126–L144）、`buildActivePath`（约 L105–L124）、`leafId`、`cursor`。
- `apps/pi-client/src/core/conversation/ConversationProjection.ts`：`#markLiveTurnEligible` / `#eligibleLiveTurnIds` / `#eligibleLiveTurnIdSet`（约 L806–L907）、`userMessage`、`reconcileEntries`。
- `apps/pi-client/src/shared/model/conversationModel.ts`（`ConversationMessageView` 增 `forkEligible?: true`）。
- `apps/pi-client/src/shared/bridge/webviewToHost.ts`（`forkMessage` 支持 `{ entryId } | { messageId }`）。

### 须同步更新的持久化文档与模块 SPEC
- `PRIVACY.md`（说明忙碌 Fork 短暂私有临时副本及异常退出暂留边界）
- `apps/pi-client/src/host/session-lifecycle.SPEC.md`
- `apps/pi-client/src/shared/bridge/webview-bridge.SPEC.md`
- `apps/pi-client/src/core/conversation/conversation-projection.SPEC.md`

---

## 3. Pi `1.11.0` 外部运行时关键事实（核对入口）

安装位置通常在 `$(npm root -g)/@earendil-works/pi-coding-agent/dist/`：

- **`core/agent-session-runtime.js`**（`AgentSessionRuntime.fork`，约 L202–L260）：
  - 默认 `position: "before"`：先 `emitBeforeFork(entryId)`，再取 `targetLeafId = selectedEntry.parentId`；
  - `!targetLeafId`（首条消息 U1）：调用 `SessionManager.create(cwd, sessionDir)` + `newSession({ parentSession })`，此时 `flushed = false`（磁盘尚无实体文件，仅内存有 `sessionFile` 路径）；
  - `targetLeafId` 存在：打开当前文件调用 `createBranchedSession(targetLeafId)`；
  - 随后必然执行 `teardownCurrent("fork")` → `session.abort()` → `session_shutdown(reason: "fork")` → `session.dispose()` → 重载扩展并触发 `session_start(reason: "fork", previousSessionFile)`。
- **`core/session-manager.js`**：
  - `SessionManager.open(path, customSessionDir)`（约 L664–L674、L1384–L1405）：`this.sessionDir` 取自 `customSessionDir ?? getDefaultSessionDirPath(header.cwd)`，与 `path` 所在临时目录无关；
  - `loadEntriesFromFile`（约 L354–L382）：跳过格式不完整的残行；
  - `createBranchedSession(leafId)`（约 L1257–L1338）：提取 `root..leafId` 与解析后的 labels，将 `header.parentSession` 写入为 `this.sessionFile`；
  - `SessionManager.forkFrom`（约 L1424–L1470）：直接把全历史中间文件写进真实 `sessionDir`（故排除 `--fork S`）。
- **`core/agent-session.js`**：
  - `_handleAgentEvent`（约 L858–L876）：先同步发出 `message_end`，同一 tick 内紧接着 `sessionManager.appendMessage(event.message)` 并同步落盘；
  - `dispose()`（约 L1135）：调用进程内 `cleanupSessionResources(this.sessionId)`。
- **`modes/interactive/components/session-selector.js`**（约 L153–L185）：`buildSessionTree` 按 `parentSessionPath` 匹配已有会话路径，未命中则归入顶层 `roots`。

---

## 4. 关键规范与验证入口

- 必读仓库规范：`AGENTS.md`、`.agents/skills/pi-parity-check/SKILL.md`、`.agents/skills/dual-maintenance/SKILL.md`、`.agents/skills/contribution-preflight/SKILL.md`。
- 关键单测与集成测试位置：
  - `apps/pi-client/test/host/SessionRegistry.test.ts`
  - `apps/pi-client/test/unit/SessionRuntime.test.ts`
  - `apps/pi-client/test/unit/ExtensionUiCoordinator.test.ts`
  - `apps/pi-client/test/host/WebviewActionDispatcher.test.ts`
  - `apps/vscode/test/unit/SessionWebviewCoordinator.test.ts`
  - `apps/vscode/test/unit/webviewBridgeSchema.test.ts`
  - `apps/vscode/test/unit/busyForkCancel.dom.test.ts`（Phase 1 更新 `cancelFork` / `pendingFork` 时须同步适配）
  - `apps/vscode/test/unit/extensionUiRequestCard.dom.test.ts`（Phase 1 复用卡片与 `operationId` 路由回归）
  - `apps/vscode/test/unit/userMessageFork.dom.test.ts`（PR `#38` 新增，当前 `b3c3de6` 尚不存在；Phase 2 新建参考）
- 注意：修改 `apps/pi-client` 桥接协议或共享模型时，按 `dual-maintenance` 同步检查 VS Code 与 Desktop 的类型检查与适配。
