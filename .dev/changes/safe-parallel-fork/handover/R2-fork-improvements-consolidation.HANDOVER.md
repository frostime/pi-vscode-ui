---
title: Safe Parallel Fork｜双会话收口与 feat/fork-improvements 核查交接
created: 2026-12-27T17:52:54+08:00
consumed: false # Reader: set to true once you have read this. Questions about missing context go under "Clarifications".
---

## Assume Reader

接手者是全新的核查/收尾 Agent，拥有 FrostPi 仓库与 `AGENTS.md`，没有此前两段历史对话记忆。

- **起点分支**：`feat/fork-improvements`（代码基线 `a0eb839`，随后仅追加本次文档同步与本交接文件提交；工作树干净）。
- **先读顺序**：本文件 → [README.md](../README.md) → [safe-parallel-fork.TARGET-SPEC.md](../safe-parallel-fork.TARGET-SPEC.md) → [safe-parallel-fork.METHOD.md](../safe-parallel-fork.METHOD.md) → [safe-parallel-fork.PLAN.md](../safe-parallel-fork.PLAN.md)。需要定位具体代码符号时再打开 [safe-parallel-fork.MAP.md](../safe-parallel-fork.MAP.md)。
- 历史交接 [R1-pr38-integration.HANDOVER.md](R1-pr38-integration.HANDOVER.md) 已被消费，仅供追溯更早背景，不代表当前分支或待办。

## Source Session

本任务在 `R1` 之后先后经历了两段本地会话（第一段在 Pi 完成开发，第二段在 Antigravity 完成独立复审、局部修复与分支收拢）。正常核查无需翻阅原始记录；需要核对用户原话、推演过程或工具调用证据时，可分别用 `read-pi-session-history` 与 `read-antigravity-session-history` 只读检索：

1. **Pi 开发会话（Phase 0.5 / Phase 1 / Phase 2 主体实现）**
   - 存档路径：`C:\Users\EEG\.pi\agent\sessions\--h--SrcCode-playground-FrostPi--\2026-12-26T15-23-55-763Z_01a2b2f3-8df2-76ed-9e1b-a9b17afc4e54.jsonl`
   - 使用 `read-pi-session-history` 检索锚点：
     - `启动期扩展交互`：发现并向用户确认 Pi `1.11.0` 首次启动阻塞式扩展无法接收 RPC 答复的兼容性边界。
     - `Fast Pass`：用户授权 Fast Pass 推进开发版，后期因额度消耗约定由主 Agent 独立收尾、不再启 Codex subagent。
     - `emit UTF-8` / `超出预算`：VS Code 扩展包超体积预算 ~9.9 KB，通过 `apps/vscode/build.mjs` 设置 `charset: "utf8"` 降至 ~1.16 MB 解决。
     - `你有把 PR 38 合并进来吗`：末尾讨论为何未将 PR `#38` 原始提交直接 `git merge` 进分支。
   - 更早的 Phase 0 / 探针实验 Pi 存档（由 `R1` 记录）：`C:\Users\EEG\.pi\agent\sessions\--h--SrcCode-playground-FrostPi--\2026-12-25T11-29-42-728Z_01a2acf6-c347-7081-bcd6-025c3d18d46d.jsonl`。

2. **Antigravity 复审与收口会话（本交接作者）**
   - Conversation ID：`a85b0855-0764-464a-8ae1-d41b8250f1b0`
   - 完整记录路径：`C:\Users\EEG\.gemini\antigravity-cli\brain\a85b0855-0764-464a-8ae1-d41b8250f1b0\.system_generated\logs\transcript_full.jsonl`
   - 使用 `read-antigravity-session-history` 检索锚点：
     - `是否满足了 PR 作者`：逐项对照 PR `#38` 的 4 项原始诉求与当前实现，明确得出不直接 `git merge` PR `#38`、采纳我方实现并保留署名的结论。
     - `自动切过去会比较合理吧`：用户确认 Session Tab Fork 完成后只要源 Tab 仍打开就应在源组自动开页并切入，修正原 `96e037e` 过紧的焦点拦截。
     - `unhandledRejection` / `ParallelFork`：发现并修复 `ParallelFork.#resolveLiveEntry` 与 `#queued` 取消竞态及新增回归单测。
     - `合并到 fork improvement 分支`：用户决定将 Phase 1 / Phase 2 以 `--no-ff` 收拢进 `feat/fork-improvements`，并交由新会话核查。

## Background & User Guidance

本次工作围绕 **Safe Parallel Fork**（修复 `#13` 遗留的忙碌 Fork 同文件双写与扩展 UI 不可见问题，并安全实现 `#36` 进行中消息直接 Fork）以及对外部 **PR `#38`（`4a021b8`，合并了原 `#36`/`#38`/`#39`/`#40`）** 的处置展开。此前两段会话与多个阶段分支并存导致状态分散，因此先将全部成果收口到单一分支 `feat/fork-improvements`，再由新会话做独立核查与实机验收。

**已拍板的用户要求与硬边界（不得擅自反转）：**

1. **PR `#38` 处理方式（不再纠结 Git merge）**：用户明确表示“关键的是问题而不是实际代码，如果我们的是更优秀的那不合并而是直接采纳我们自己的也行”。最终定论为：**不把 PR `#38` 的原始提交 `a8cc40b`/`4a021b8` 直接 `git merge` 进主线**，直接采纳我方实现并在相关提交保留原作者 `Co-authored-by` 署名；待验收合入后再在 PR `#38` 下诚实说明并关闭。
2. **对 PR `#38` 四项诉求的最终取舍**：
   - 模型/思考等级继承（原 `#39`）：✅ 已实现并修正了模型被拒误改思考等级的问题。
   - Session Tab 同编辑器组开页（原 `#40`）：✅ 已实现；用户在本会话明确拍板“既然是要 Fork，那 Fork 完了之后应该自动切过去会比较合理吧”，因此 **Session Tab 发起的 Fork 只要源 Tab 仍打开，无论等待期间焦点是否移到其他编辑器组，完成后都在源组打开并切入 B；仅当源 Tab 已被关闭时才留在侧栏列表**（Sidebar 仍保持：仅在用户主动切去其他会话时不覆盖选中）。
   - 正在回复的消息直接 Fork（原 `#36`）：✅ 已通过只读 FIFO 增量链校验实现（弃用时间戳反查）。
   - 空闲 Fork 也改走第二进程不停止原会话（原 `#38` 主体）：❌ 刻意不采用；空闲保持 Pi 原生进程内 Fork，避免把临时副本、父链断层、自定义 `-e` 受限与启动期扩展限制扩散到空闲路径。
3. **Pi `1.11.0` 现实边界已获维护者确认**：接受忙碌路径的短生命周期私有临时副本（须可靠清理并在 `PRIVACY.md` 披露）、接受 `B.parentSession` 指向临时副本且绝不事后篡改 Pi 正式文件、接受辅助进程首次启动阶段阻塞式扩展弹窗导致本次忙碌 Fork 失败并可安全取消。
4. **权限红线**：**未经用户明确授权，不得推送任何分支到远端、不得合入 `quasi-main` 或修改 `main`、不得在 GitHub PR `#38` 下发评论或关闭 PR。**

## Trajectory

1. **Pi 开发会话完成三阶段实现（`R1` 之后）**：
   - 核对本机 Pi `1.11.0` `dist/modes/rpc/rpc-mode.js`（先完成初始 `session_start` 绑定再 `attachJsonlLineReader`），确认首次启动期扩展阻塞无法接收 RPC 答复，经用户确认写入 `TARGET-SPEC`/`METHOD` 并发布 [Issue #62](https://github.com/frostime/pi-vscode-ui/issues/62)。
   - **Phase 0.5（`feat/fork-improvements@10afbd8` → `quasi-main@93096bd`）**：吸收模型/思考等级继承（`keepForkModelChoice`）与同组开页（`PanelPlacement`），保留原作者署名。
   - **Phase 1（`feat/safe-parallel-fork@83e802f`）**：新增 `apps/pi-client/src/host/forkSnapshot.ts`（私有目录、Windows PowerShell DACL 校验 / POSIX 权限校验、流式复制截断至最后换行、仅重写 v3 首行新 UUID 与 `cwd`、`owner.json` 双进程退出安全回收）、`apps/pi-client/src/host/ParallelFork.ts`、`SessionRegistry` 并发保护与提前 Resume 拦截（`SessionCatalog.readSessionParent`）、Webview `pendingFork` 独立扩展 UI 路由与跨页可恢复取消、`PRIVACY.md` 更新，以及 `apps/vscode/build.mjs` 的 `charset: "utf8"` 体积优化（修复 VS Code 扩展包超预算 ~9.9 KB）。在 `feat/live-message-fork@73b2bb2` 跑通 `pnpm check` 与 6/6 本机真实 Pi `1.11.0` 离线集成测试（`apps/pi-client/test/host/parallelFork.real.test.ts`）。
   - **Phase 2（`feat/live-message-fork@4d1b4d6`）**：在 `ConversationProjection` 维护 `forkEligible`（要求 `message_start` → `message_end` 顺序完整、内容核验一致、无缺口），在 `SessionEntryState.liveForkUserEntries` + `SessionRuntime.resolveLiveForkEntry` 实现点击时只读增量链 FIFO 定位，并补首条带图消息分叉测试与文档。
2. **Antigravity 复审会话发现两处具体问题并完成修复**：
   - **修正过紧的焦点守卫（`044f66f`）**：原 Phase 1 提交 `96e037e` 在 `apps/vscode/src/extension/webview-host/SessionWebviewCoordinator.ts` 判断 `this.#panels.activeSessionId() !== placement.sameGroupAs` 即直接 `return`，导致用户等待 2–4 秒切去看旁边代码时不仅不开新 Tab 且无任何提示，也使 Phase 0.5 的 `sameGroupAs` 同组开页事实失效。经用户确认后改为 `!this.#panels.has(placement.sameGroupAs)`（源 Tab 仍打开即在源组开页并切入，关闭后仅留列表），同步更新 `SessionWebviewCoordinator.test.ts`、`webview-bridge.SPEC.md`、`TARGET-SPEC.md`。
   - **修复 `ParallelFork` 取消竞态（`0c0c333`）**：`ParallelFork.#resolveLiveEntry` 与 `#queued` 在 `Promise.race` 因取消提前退出时未给后台 Promise 挂 `.catch(() => undefined)` 且未在 `finally` 移除 `abort` 监听，可能导致 `unhandledRejection`。已修复并新增 `apps/pi-client/test/host/ParallelFork.test.ts`。
   - **验证记录（针对 `0c0c333`，与合并后 `a0eb839` 代码树完全一致）**：全仓 `eslint --max-warnings 0`、`tsc` + `svelte-check`、聚焦测试（`ParallelFork.test.ts` 1/1、`SessionWebviewCoordinator.test.ts` 8/8、`sessionCommands.test.ts` 39/39）、`apps/vscode` 全量单测、`apps/desktop` 全量单测、`pnpm build:vscode`、`pnpm build:desktop`（含 `apps/desktop/src-tauri/target/release/frostpi-desktop.exe`）均通过。**注意**：在 `044f66f`/`0c0c333` 之后尚未重跑 `parallelFork.real.test.ts`（上次 6/6 通过于 `73b2bb2`）；且 `sessionCommands.test.ts` 第 399 行在 Windows 全量并发跑 54 个测试文件时曾出现 1 次 4s 超时抖动（单跑 2.6s 通过）。
3. **分支收拢（`9cd14a7`、`a0eb839`）**：
   - 按用户要求在 `feat/fork-improvements` 依次执行 `git merge --no-ff feat/safe-parallel-fork`（`9cd14a7`）与 `git merge --no-ff feat/live-message-fork`（`a0eb839`），零冲突，且 `git diff feat/live-message-fork..feat/fork-improvements` 为空。

## Current Status

- **当前分支**：`feat/fork-improvements`（代码收口点 `a0eb839`，本交接提交紧随其后，仅修改 `.dev/changes/safe-parallel-fork/` 下的文档，工作树干净，无未跟踪文件、无后台任务、仅单一主工作树）。
- **分支拓扑与远端状态**：
  ```text
  main / origin/main / origin/quasi-main   b3c3de6  (v0.19.1，未动)
   └─ quasi-main                           93096bd  本地下版本分支（仅含 Phase 0.5，未推送）
   └─ feat/fork-improvements               a0eb839+ ★ 当前唯一主工作分支（Phase 0.5 + 1 + 2 + 复审修复 + 本次文档收口）
        ├─ feat/safe-parallel-fork         83e802f  历史阶段分支（已 --no-ff 合入，按规范保留）
        └─ feat/live-message-fork          0c0c333  历史阶段分支（已 --no-ff 合入，按规范保留）
  ```
- **已知滞后点（刻意留待核查后更新）**：
  - [drafts/pr38-feedback.md](../drafts/pr38-feedback.md) 仍写着“整合了两项改进”，这是早期 Phase 0.5 口径；当前实际已有 3 项诉求落地（含进行中消息 Fork），待最终确定合入内容并获准回复前须重写该草稿。
  - 真实双端 GUI（VS Code 与 Desktop）及 [METHOD §4](../safe-parallel-fork.METHOD.md) 所列跨平台/交叉场景尚未实测。
- **已就绪构建产物**：`apps/desktop/src-tauri/target/release/frostpi-desktop.exe` 与 VS Code 扩展 `dist/` 已基于 `0c0c333`/`a0eb839` 代码树构建完成（未入库）。

## Pending and Next

1. **新会话首要任务：核查收敛结果与状态一致性（只读优先）**：
   - 运行 `git status -sb`、`git log --graph --decorate --oneline main..HEAD`，核对代码基线、变更范围与 [TARGET-SPEC](../safe-parallel-fork.TARGET-SPEC.md) / [METHOD](../safe-parallel-fork.METHOD.md) / 三个模块 SPEC（`session-lifecycle.SPEC.md`、`webview-bridge.SPEC.md`、`conversation-projection.SPEC.md`）是否一致。
   - 如需补充自动化信心，在最新 `feat/fork-improvements` 上复跑一次 `pnpm check` 与本机真实 Pi 集成测试 `parallelFork.real.test.ts`（同时留意 `sessionCommands.test.ts` L399 的 4s 超时在 Windows 并发下是否需要适当放宽）。
2. **双端实机 GUI 验收（需配合用户或在隔离环境执行，参考 `frostpi-vscode-gui`）**：
   - **VS Code**：侧栏 Fork（普通与切走其他会话后不覆盖选中）、Session Tab Fork（切去其他代码组后仍在源组开页并切入、关闭源 Tab 后仅留列表）、关闭重开 Tab 恢复后台 Fork 进度与“Cancel Fork”、忙碌 Fork 的 `session_before_fork` 扩展确认/否决弹窗、正在回复中的消息直接 Fork。
   - **Desktop**：Project 归属继承（含切去其他 Project 后后台完成）、忙碌 Fork 取消与扩展确认卡片、退出确认弹窗。
   - **按需核查 [METHOD §4](../safe-parallel-fork.METHOD.md)** 的剩余验证项（POSIX 权限/崩溃回收、真实扩展多行 `editor`、自动超时与运行中 steer 交叉场景）。
3. **最终合入与 PR `#38` 收尾（均须先获用户明确授权）**：
   - 在 `quasi-main` 执行 `git merge --no-ff feat/fork-improvements`；若决定发版再按 `.dev/docs/release.md` 同步 `main`。
   - 先运行 `gh pr view 38 --json state,headRefOid,comments` 确认远端无新动态，再将 [drafts/pr38-feedback.md](../drafts/pr38-feedback.md) 改写为准确口径（3 项功能已随安全并行 Fork 落地并保留署名、仅空闲走第二进程未采用、附 [Issue #62](https://github.com/frostime/pi-vscode-ui/issues/62)），获准后回复并关闭 PR `#38`。

## Key Information

- **本机 Pi `1.11.0` CLI 路径（供离线真实 Pi 集成测试使用）**：
  - `C:\Users\EEG\AppData\Roaming\npm\node_modules\@earendil-works\pi-coding-agent\dist\cli.js`
  - 运行命令（PowerShell）：
    ```powershell
    $env:FROSTPI_REAL_PI_CLI = "C:\Users\EEG\AppData\Roaming\npm\node_modules\@earendil-works\pi-coding-agent\dist\cli.js"
    pnpm --filter @frostime/pi-client test -- test/host/parallelFork.real.test.ts
    ```
- **关键改动代码入口**：
  - 私有快照与回收：`apps/pi-client/src/host/forkSnapshot.ts`
  - 并行 Fork 状态机：`apps/pi-client/src/host/ParallelFork.ts`
  - 会话注册与路由：`apps/pi-client/src/host/SessionRegistry.ts`、`apps/pi-client/src/host/catalog/SessionCatalog.ts`
  - 实时消息 FIFO 定位：`apps/pi-client/src/core/conversation/ConversationProjection.ts`、`apps/pi-client/src/core/sessions/SessionEntryState.ts`、`apps/pi-client/src/core/sessions/SessionRuntime.ts`
  - UI 与 VS Code Tab 落位：`apps/pi-client/src/ui/features/extension-ui/ExtensionUiHost.svelte`、`apps/pi-client/src/ui/features/conversation/UserMessage.svelte`、`apps/vscode/src/extension/webview-host/SessionWebviewCoordinator.ts`
