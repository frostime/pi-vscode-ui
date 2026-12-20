Created: 2026-12-15

# 开放 PR 之间的冲突

快照：2026-12-15，基线 `main` @ `fda6ce9`（0.18.0）。直接冲突用 `git merge-tree --write-tree` 实测（对 main 和各 PR 两两计算），隐式冲突按改动文件的重叠模块归并。PR 更新后需重扫。

## 基线落差

除 #54 外，开放 PR 的 merge-base 都是 `6a88072`（0.17.0 的 main），落后当前 main 233 个提交。下表冲突只针对旧基线与现状；PR rebase 后结论会变化。

| PR | 分支 head | 改动文件 | 与 main 的代码冲突 |
|---|---|---|---|
| #14 | `contrib/optional-side-question` @ `3f072c7`（draft） | 43 | `SessionRuntime.ts` |
| #21 | `contrib/file-mention-substring` @ `b87b0aa` | 12 | 无 |
| #23 | `contrib/large-session-preview` @ `272da12` | 15 | `SessionRuntime.ts` |
| #25 | `codex/frostpi-readable-prompts` @ `011edae` | 23 | `ExtensionUiRequestCard.svelte` |
| #35 | `contrib/bridge-turn-patches` @ `4f018f7` | 10 | 无 |
| #37 | `contrib/restore-session-tabs` @ `20b36ba` | 13 | 无 |
| #38 | `contrib/fork-keeps-source-running` @ `4a021b8` | 22 | 无 |
| #49 | `codex/frostpi-worker-activity` @ `e104036` | 25 | `WebviewActionDispatcher.ts`、`Composer.svelte`、`scripts/check-bundle-size.mjs` |
| #54 | `codex/wait-for-compaction-summary` @ `a5b5744` | 1 | 无（基于当前 main，仅测试） |

其余与 main 的冲突只在文档：`CHANGELOG.md`（全部 PR）、`README.md` / `apps/vscode/README.md`（#14、#23、#25、#37、#38）、`.dev/docs/feature-map.md`（#14、#23）、`.dev/docs/design/ui-spec.md`（#23）、`apps/pi-client/SPEC.md`（#14）、各模块 `SPEC.md`（#14、#21、#23、#25、#35、#37、#38、#49）、`apps/desktop/scripts/packaging.mjs`（#14）。

## 直接冲突（开放 PR 两两之间）

只列代码文件；`CHANGELOG.md`、`.dev/docs/feature-map.md` 的冲突各组合普遍存在，省略。

- #14 × #38：`apps/pi-client/src/core/sessions/SessionRuntime.ts`、`apps/pi-client/src/shared/bridge/bridgeVersion.ts`
- #14 × #49：`apps/pi-client/src/ui/shell/SessionInteraction.svelte`
- #23 × #38：`apps/pi-client/src/host/SessionRegistry.ts`
- #25 × #49：`apps/pi-client/src/core/extension-ui/ExtensionUiCoordinator.ts`、`apps/pi-client/src/core/sessions/SessionRuntime.ts`、`apps/pi-client/src/host/SessionRegistry.ts`、`apps/pi-client/src/shared/bridge/webviewToHost.ts`
- #35 × #49：`apps/pi-client/src/shared/bridge/hostToWebview.ts`
- bridge 版本号：`bridgeVersion.ts` 由 #14、#35、#38 同时修改（见下节）

## Bridge 版本号与消息表

main 现为 `BRIDGE_VERSION = "3.5"`。

| PR | `bridgeVersion.ts` | 新增或修改的 bridge 消息 |
|---|---|---|
| #14 | 3.6 | `dismissSideQuestion` 命令 |
| #35 | 3.7 | `ConversationDelta.turnPatches`（`TurnPatch`），运行中轮次只发变化字段和步骤 |
| #38 | 3.8 | `forkMessage` 命令 |
| #25 | 3.5（未改） | `showSystemPrompt` 命令 |
| #49 | 3.5（未改） | `stopBackgroundWorkers`、`inspectSubagent` 命令，`subagentTranscriptResult` 消息，`CustomMessageView.scheduledTaskName` |

#21、#23、#37、#54 不改版本，也不新增消息。先落地的版本号生效；后合者需要重取号并核对协议兼容。#14、#35、#38 都直接改这一行，互相冲突。

## 隐式重叠（同文件、无当前 git 冲突，或跨文件共用一条逻辑链）

**会话生命周期与命令分发**（`SessionRuntime.ts`、`SessionRegistry.ts`、`WebviewActionDispatcher.ts`、session commands）：

- #14：`/btw` 侧问题（`SideQuestionExtensionBridge`、`sessionViewModel`、`SessionInteraction.svelte`）
- #23：8 MiB 以上会话的预览游标与分支回溯（`historyWindow.ts`、`SessionEntryState.ts`、`SessionViewState.ts`）
- #25：session header 与系统提示（`sessionStatusLabel.ts`、`SessionHeader.svelte`、`SessionRuntime.ts`）
- #38：fork 运行中消息、源会话保持运行、继承模型与标签组（`ConversationProjection.ts`、`forkMessageClient.ts`、`UserMessage.svelte`）
- #49：后台 worker、subagent 转录、计划任务（`SubagentTranscriptPanel.svelte`、`PiRpcApi.ts`、`ExtensionWidgets.svelte`）

重叠组合：#14 × #23、#14 × #25、#23 × #25、#23 × #49、#25 × #38、#38 × #49 都改 `SessionRuntime.ts` 和 `SessionRegistry.ts`；其中 #23 × #38（`SessionRegistry.ts`）、#25 × #49、#14 × #38 另有直接冲突。

**Bridge 消息表与 webview 消息处理**（`webviewToHost.ts`、`hostToWebview.ts`、`applyHostMessage.ts`、`ConversationProjection.ts`）：

- #35 的轮次补丁只重发变化的字段和步骤；#49 新增的 subagent 结果和 `scheduledTaskName` 走同一投影与投递路径。
- #14、#25、#38、#49 各自新增消息类型，共享 `webviewToHost.ts` 的 schema 表和版本号检查。

**Extension UI 投影**（`ExtensionUiCoordinator.ts`、`extensionUiModel.ts`、`ExtensionUiRequestCard.svelte`）：

- #25：提示可读性、`matchQuestionSelect.ts`、`showSystemPrompt`。
- #49：`extensionWidgetLines.ts`、`subagentTranscript.ts`、`SubagentActivity.svelte`。

**VS Code 标签页与面板层**：

- #37：每个会话标签页使用独立 Webview 类型 `frostpi.session.<n>`，重启后按序号恢复（`SessionPanelManager.ts`、`SessionWebviewCoordinator.ts`、`createWebviewHtml.ts`、`vscodeBridge.ts`、`apps/vscode/package.json` 的 activation events）。
- #38：`SessionWebviewCoordinator.ts` 的 `openPanel` 传入 `PanelPlacement`，把 fork 的标签页放到源标签页所在编辑组。
- 两者都改 `SessionWebviewCoordinator.ts` 的会话标签创建路径，当前合并无 git 冲突；#14 与 #37 都改 `apps/vscode/src/extension/activate.ts`。

**其他共享文件**：

- `scripts/check-bundle-size.mjs`：#14 × #49（#49 为直接冲突）。
- `apps/pi-client/src/host/index.ts`：#21 × #35。
- `apps/vscode/test/unit/sessionTabChrome.dom.test.ts`：#14 × #25。
