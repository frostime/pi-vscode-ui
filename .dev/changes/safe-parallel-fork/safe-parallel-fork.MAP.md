# Safe Parallel Fork — Context Map

面向新接手本 change 的 Agent 的快速定位索引：汇总关键 Git 锚点、FrostPi 代码入口、Pi `1.11.0` 外部运行时契约及验证入口。阅读顺序建议：`TARGET-SPEC` → `METHOD` → `PLAN` → 本文。

---

## 1. Git 基线、PR 与历史提交锚点

- **开发前基线**：`main` 与 `quasi-main`（发布前整合分支，发版时同步至 `main`）均在 `b3c3de6`（FrostPi `0.19.1`）。
- **外部 PR `#38`**（原基线 `6a88072`，提交 `a8cc40b`、`4a021b8`）：
  - 合并了四项诉求：进行中消息 Fork（原已关闭 PR `#36`）、空闲也走辅助进程（`#38`）、源模型/思考等级继承（原已关闭 PR `#39`，远端提交 `69dab97` 不在本地对象库，其改动已合并进本地 `4a021b8`）、同组打开分叉标签页（原已关闭 PR `#40`，独立提交 `8c27b34` 本地可见）。
  - 与 `b3c3de6` 自动合并时的已知冲突：5 处文本冲突（`CHANGELOG.md`、`README.md`、`session-lifecycle.SPEC.md`、`webview-bridge.SPEC.md`、`bridgeVersion.ts`）+ 1 处无文本冲突的编译回退（`SessionRegistry.inspectContext` 仍调用被 PR `#38` 删除的 `#assertSessionOutsideFork`）。
- **历史 `#13` 忙碌 Fork 提交**：`f12b5c7`（引入辅助进程忙碌 Fork）、`f660361`（隐藏辅助进程与删除保护）、`2594ae3`（Provisional 语义）；早期空闲消息级 Fork：`58ad1bb`。
- **受控实验基线提示**：早期 stale-leaf 复现基线为 `691331e`（忙碌路径）与 `4a021b8`（PR `#38`）；空闲 `confirm-destructive.ts` 对比基线为 `6a88072` vs `4a021b8`。`691331e..b3c3de6` 的 Runtime 变动为 Context Inspector 准入，未改 Fork 主路径。

---

## 2. FrostPi 受影响代码与关键符号

路径以 `apps/pi-client/src/` 为根，除非另行说明。当前分支及验证结果见 [PLAN](safe-parallel-fork.PLAN.md)。

- Phase 0.5：`core/sessions/SessionRuntime.ts` 的 `keepForkModelChoice` 与 `reconcileFork`；`host/bridge/WebviewActionDispatcher.ts` 的 `PanelPlacement`；`apps/vscode/src/extension/webview-host/SessionWebviewCoordinator.ts` 的 `openPanel`。
- Phase 1：`host/SessionRegistry.ts` 的 `forkMessage` 同步登记操作并区分两条路径；`host/ParallelFork.ts` 管理辅助进程生命周期，`host/forkSnapshot.ts` 管理文件与回收。提前 Resume 的保护在 `SessionRegistry.#openSession` 与 `host/catalog/SessionCatalog.ts`。Desktop 通过 `apps/desktop/src/main/DesktopProjectNavigation.ts` 的 `sessionOpened` 继承 Project。
- 交互：`shared/model/sessionViewModel.ts`、`shared/bridge/webviewToHost.ts`、`core/extension-ui/ExtensionUiCoordinator.ts`、`ui/shell/SessionInteraction.svelte`、`ui/features/extension-ui/` 和 `ui/features/composer/Composer.svelte`。跨页恢复以 Registry 投影为准。
- Phase 2：`core/conversation/ConversationProjection.ts` 的 `liveForkTarget`、`core/sessions/SessionRuntime.ts` 的 `resolveLiveForkEntry`、`core/sessions/SessionEntryState.ts` 的 `liveForkUserEntries`。入口为 `ui/features/conversation/UserMessage.svelte` 与 `forkMessageClient.ts`。
- 契约：`host/session-lifecycle.SPEC.md`、`shared/bridge/webview-bridge.SPEC.md`、`core/conversation/conversation-projection.SPEC.md`、根目录 `PRIVACY.md`。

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
- 真实 Pi：`apps/pi-client/test/host/parallelFork.real.test.ts`，按 `.dev/docs/testing.md` 的 `FROSTPI_REAL_PI_CLI` 说明单独启用。
- 受控测试：`apps/pi-client/test/host/` 中的 `sessionCommands`、`forkSnapshot`、`SessionRegistry`、`WebviewActionDispatcher`，及 `apps/pi-client/test/unit/` 的 `SessionRuntime`、`SessionEntryState`、`ConversationProjection`。
- GUI 相关：`apps/vscode/test/unit/` 的 `busyForkCancel.dom`、`extensionUiRequestCard.dom`、`webviewBridgeSchema`、`SessionWebviewCoordinator` 和 `apps/desktop/test/desktopProjectNavigation.test.ts`。
