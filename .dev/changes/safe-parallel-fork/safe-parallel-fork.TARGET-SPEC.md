# Safe Parallel Fork — Target Specification

基线：`main@b3c3de6`（FrostPi `0.19.1`）、Pi `1.11.0`、PR `#38@4a021b8`。本文定义本变更必须满足的**稳定目标、行为边界与架构质量约束**；具体实现路线、实测范围与技术假设见 [safe-parallel-fork.METHOD.md](safe-parallel-fork.METHOD.md)。

---

## 1. 用户目标与预期行为

### 1.1 问题与动机

用户在会话 A 发送消息 `U2` 后，Agent 可能需要持续工作数十分钟。用户希望在不打断 A 的前提下，从 `U2`（或更早的任意已确认用户消息）Fork 出新会话 B，把所选消息带回 B 的草稿箱编辑并立即在 B 中发送，让 A 和 B 各自继续工作：

```text
A：U1 → 回答1 → U2 → 思考、工具、回答2……（仍在增长）
                ↑ 用户点击此处 Fork
B 的历史：U1 → 回答1          B 的草稿：U2（尚未发送）
```

当前主线与 PR `#38@4a021b8` 存在三类需要解决的风险与能力缺口：
1. **忙碌 Fork 同文件写入与共享会话身份风险（`#13` 遗留）**：忙碌路径启动的辅助 Pi 实例直接打开 A 的真实 JSONL 文件 `S` 且沿用 A 的 `sessionId`。在受控时序下（`691331e` 忙碌分支与 `4a021b8` 已实测复现），若辅助实例在 `session_shutdown(reason: "fork")` 等钩子中调用 `pi.appendEntry`，会基于旧叶节点与 A 刚写入的回复形成兄弟分支，导致 A 的回复虽仍在文件中但重开后落入辅助分支而不再显示；同时按 `sessionId` 管理外部状态的扩展可能混淆正在运行的 A 与临时辅助实例。
2. **忙碌 Fork 扩展交互不可见与生命周期缺陷（`#13` 遗留，PR `#38` 将其扩大到空闲路径）**：辅助实例被隐藏在 `#runtimes` 之外且状态变更被抑制，其阻塞式扩展请求（如 `session_before_fork` 中的 `ctx.ui.select`，已在空闲 `6a88072` vs `4a021b8` 实测对照）无法展示给用户；在请求无 `timeout` 且未取消时会一直挂起，并因占住 `#withSessionCreation` 导致其他会话无法 `New Session`。同时，当前取消入口仅保存在易失的前端气泡状态中，页面重建后丢失。
3. **进行中消息不可 Fork（`#36` 需求缺口）**：运行中轮次的 `U2`（或中途追加的 steer）在 `agent_settled` 前可能尚无持久化 `sourceEntryId`，无法点击 Fork；PR `#38` 的时间戳反查在受控同时间戳反例中会误选，且会给被拒/失败的乐观气泡露出入口。

### 1.2 预期行为与场景边界

| 场景 | 预期结果 |
|---|---|
| **空闲 A，点击已保存消息** | 保持原生进程内 Fork：由 A 现有 Pi 实例执行 `session_before_fork` 确认/否决与分叉；成功后当前热进程跟随 B，A 保留为 `stopped` 条目，切回或发消息时按现有机制重启。**暂不做后台常驻预热**。 |
| **忙碌 A，点击已有可靠 ID 的消息** | A 的回复、工具与队列不被中断。A 的界面显示可跨页面重建恢复的后台 Fork 进度与“取消 Fork”入口（不锁 Composer）。辅助实例就绪后，`session_before_fork` 和 `session_start(reason: "fork")` 等钩子发出的扩展请求均可见、可答复，且与 A 自身的请求分开显示和处理。首次启动受阻时按 §1.4 第 3 项处理。提交成功后 B 作为 Provisional 会话打开，用户无需等待 A 完成即可在 B 编辑并发送。 |
| **忙碌 A，点击正在回复的 U2 或中途 steer（Phase 2）** | 分叉点严格为所选用户 entry 的父节点（不擅自退回上一完整任务），U2 及之后内容不进入 B 的历史，U2 文本与有效附件进入 B 的草稿箱。仅对 Pi 已发出用户事件确认的消息开放入口；被拒或失败的乐观气泡绝不开放 Fork；无法唯一确认身份时拒绝并提示，绝不按时间戳或文本猜测。 |
| **不满足忙碌 Fork 前置条件** | 当 A 带有本次专用启动参数（`customLaunchArguments`，如一次性 `-e`）、临时会话（Ephemeral）、历史未完整加载、正在压缩或切换分支、源会话格式不受支持或不可可靠读取时，显式拒绝并说明原因——绝不静默跳过 `-e`、绝不复制任意自定义启动参数、绝不回退到同文件双开。 |
| **取消、失败与冲突操作** | 未提交前取消或失败不留僵尸子进程、清理本次临时副本、不误删 A 的源文件 `S`、也不擅删 Pi 可能已生成的目标文件；忙碌 Fork 不长期持有全局新建会话锁（`#withSessionCreation`），期间与取消后允许其他会话发起 `New`/`Resume`（启动与历史队列仍遵循现有排队机制）。忙碌 Fork 进行中，对源会话 A 的 `closeSession`、`deleteSession`、`stopSession`、`retrySession`、`restartAllSessions`、`/new`、切分支应明确阻塞提示先取消或等待，防止丢失 Desktop 的 Project 归属；A 的“停止回复”（`abort`）不误杀后台 Fork，取消 Fork 不中断 A。若 B 完成时用户在侧栏已切到其他会话，不覆盖当前侧栏选择；Session Tab 发起的 Fork 在源 Tab 仍打开时于源组自动打开并切入 B，源 Tab 已关闭时仅保留在会话列表中。 |

### 1.3 明确非目标（Non-Goals）

- 不提供 Git 工作区隔离或文件内容回滚（分叉仅针对对话上下文树）。
- 不修改、拦截或事后改写 Pi 拥有的真实源文件 `S` 或目标文件 `B`（包括不为修复 TUI 缩进而改写 `B` 的首行 `parentSession`）。
- 不重做常规流式消息投影或引入全局 Agent 串行化。
- 不依赖尚不存在的 Pi 上游 RPC 作为当前交付前提（上游非破坏性 Fork 仅作为长期优化项）。
- 不把模型/思考等级继承与同标签组开页强行耦合进隔离快照主线补丁——二者由维护者在独立整合分支吸收 PR `#38` 贡献并保留署名后合入 `quasi-main`，与 `safe-parallel-fork` 底层重构并行衔接。

### 1.4 已获维护者确认的产品取舍（基于 Pi 1.11.0 现实边界）

前两项取舍源于 Pi `1.11.0` 尚无“不切换当前实例即可按指定 entry 分叉”的原生 RPC；维护者已明确确认接受以保留并行忙碌 Fork（未来若 Pi 上游提供该能力，新产生的忙碌 Fork 可不再依赖临时副本，但**历史上已创建的 B 文件其 `parentSession` 不会被自动改写**）：

1. **短生命周期本机临时副本与隐私声明**：允许在运行 Pi 的主机私有临时目录中短暂保存一份完整会话副本（含历史、工具输出、图片与非当前分支），必须确保正常完成、取消、失败及异常退出后可安全清理、不持续堆积，并同步更新 [PRIVACY.md](../../../PRIVACY.md) 诚实说明该临时落盘与异常暂留边界。
2. **忙碌 Fork 的 `parentSession` 指向临时副本**：接受 Pi 在忙碌 Fork 产出的 B 中将 `header.parentSession` 记录为该临时副本路径（删除副本后，在 Pi 原生 TUI `/resume` 树视图中 B 显示为顶层会话而非缩进挂在 A 下，依赖父路径的扩展亦可能受影响）；空闲 Fork 保持原生父子关系不变。
3. **辅助进程首次启动时的阻塞式提问**：Pi 1.11.0 在首次 `session_start` 结束后才开始读取 RPC 答复。若扩展必须等用户回答才能完成启动，允许本次忙碌 Fork 失败。FrostPi 须说明限制、允许取消并安全清理，不得代答、绕过扩展或中断 A。此例外不适用于启动后的分叉确认和切换到 B 时的扩展交互。

### 1.5 验收标准与验证归属

| 维度 | 必须通过的条件 | 验证归属 |
|---|---|---|
| **源历史与文件完整性** | 忙碌 A 正在写入回答 2、辅助实例退出扩展调用 `pi.appendEntry` 时，辅助实例绝不写入 `S`，重开 A 完整可见回答 2；`S` 与 Pi 目标产物不被误删。 | Agent（真实 Pi 集成测试） |
| **扩展确认、否决、多行与超时** | 空闲与忙碌路径下，`session_before_fork` 与 `session_start(reason: "fork")` 的 `select`/`confirm`/`input`/多行 `editor` 均可展示和答复；尊重分叉前的否决及 Pi 的超时处理；A 的 `abort` 不误杀 Fork，取消 Fork 不影响 A；合成扩展按 `sessionId` 记录两侧状态时，辅助实例与 A 的 ID 互不混淆。 | Agent（单测 + 真实 Pi 集成测试） |
| **辅助进程首次启动受阻** | 扩展等待回答时说明限制，用户可取消；无人操作时也有启动期限。取消或启动失败后，辅助进程退出、临时副本清理、启动队列释放，A 继续运行。 | Agent（真实 Pi 集成测试） |
| **身份准确性（Phase 2）** | 同时间戳两条用户消息严格各自定位正确 entry；被拒/失败气泡无入口；中途分支变动、扩展插入未对齐用户消息或对账竞态时拒绝而不误选。 | Agent（单测 + 受控 RPC 集成测试） |
| **取消、清理与并发可用性** | 在排队启动、快照准备、历史加载、扩展确认等待及 `reconcileFork` 失败各阶段取消/失败后，无残留子进程，本次临时副本被清理；崩溃存活进程不被误扫、已退出遗留可在下次安全启动回收；期间与取消后不阻塞其他会话 `New`/`Resume`。 | Agent（单测 + 集成测试） |
| **双端实际 GUI 体感** | VS Code（侧栏、Session Tab、关闭/重开 Tab 恢复取消入口、源 Tab 仍开时同组切入 B / 源 Tab 关闭后不弹页、侧栏切走不覆盖选中）与 Desktop（Project 归属、取消与确认卡片交互）实操验收。 | 维护者 / 集成前 GUI 检查 |

---

## 2. 架构与质量约束

任何可接受的实现都必须遵守以下硬边界（源自 [AGENTS.md](../../../AGENTS.md)、[pi-parity-check](../../../.agents/skills/pi-parity-check/SKILL.md) 与 [session-lifecycle.SPEC.md](../../../apps/pi-client/src/host/session-lifecycle.SPEC.md)）：

1. **宿主与分层边界**：`apps/pi-client/src/core` 与 `src/host` 禁止导入 `vscode`、Electron 或具体产品入口；所有宿主服务经有限的 `ClientHost` 接口提供；`src/shared` 保持纯可序列化契约；`src/ui` 保持纯浏览器侧且只消费投影模型，不直接消费原始 Pi 事件。VS Code 侧开发与测试不得依赖构建或运行 Desktop；Desktop 的 `onSessionOpened(forkId, sourceId)` Project 归属语义必须保持完整。
2. **Pi 原生所有权与对等底线**：一个 `SessionRuntime` 仅拥有一个 Pi 子进程；Pi 负责执行、会话树构建与持久化文件写入，FrostPi 不得自行重建 Pi 的树/label/compaction 结构去伪造目标 JSONL，也不得破坏在 Pi 原生 TUI 中正常工作的空闲 Fork 流程或现实用户扩展。
3. **状态隔离与所有权清晰**：辅助进程在 Pi 明确提交（`cancelled: false`）并完成目标核验前，严禁进入 `#runtimes`、`#records` 或持久化索引；辅助进程的待答扩展请求在数据模型上必须独立于源会话 A 自身的 `pendingExtensionUi`，取消与回答请求均须校验 `(sourceId, operationId)`。
4. **最小化常规路径扰动**：支持进行中消息 Fork（`#36`）不得改变正常流式回复期间的历史刷新频率、不得提前推进常规 `#entries.cursor`，也不得在流式期间触发破坏活跃流的全量 `replaceEntries`。
5. **日志与隐私脱敏**：临时副本路径（且路径中不含源会话标题或项目名）及其中包含的提示词、响应、图片、工具输出与自定义启动参数严禁写入 FrostPi 自身的会话索引、日志或诊断导出（与 Pi 自身在 `B.jsonl` 首行持久化 `parentSession = T` 明确区分）；清理失败日志只记录脱敏错误类别，禁止输出含路径的原始 `fs` 异常文本。
6. **文档与 SPEC 同步**：实现合入时同步更新受影响的模块 SPEC（`session-lifecycle.SPEC.md`、`webview-bridge.SPEC.md`、`conversation-projection.SPEC.md`）与根目录 `PRIVACY.md`。
