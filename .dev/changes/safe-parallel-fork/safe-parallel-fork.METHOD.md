# Safe Parallel Fork — Technical Method & Evidence

本文记录满足 [safe-parallel-fork.TARGET-SPEC.md](safe-parallel-fork.TARGET-SPEC.md) 的当前选定技术路线、已验证证据边界、被排除方案及实现期必须补验的未知项。若后续实测推翻某项前提，应修改本文并在 [safe-parallel-fork.PLAN.md](safe-parallel-fork.PLAN.md) 激活对应退路，不静默放宽 `TARGET-SPEC`。

---

## 1. 选定技术路线：非对称双路径 + 点击时只读 FIFO 定位

### 1.1 空闲原生 Fork

在原实例执行 `executeFork`，保留原生扩展状态与否决能力。成功后热进程跟随 B，A 以 stopped 身份保留并按需恢复。两路径均在切换前捕获源模型；恢复被拒时不改兜底模型的思考等级。

Pi 确认提交后停止接受取消，继续通过 A 的界面回答 `model_select`。`reconcileFork` 完成异步请求后才交接 FrostPi 身份，再发布 B 的状态与草稿。两条路径都先从命令列表发现适配器，再更新会话树可用性。

Pi 1.11.0 的 TUI 在流式输入排队前处理 `/fork`，可从已入库的用户提问选择分叉点。TUI 和 RPC `fork` 都调用 `AgentSessionRuntime.fork`，切换时 `teardownCurrent` 会 `abort()` 原回复。能在回复中触发 Fork 不等于 A 能继续工作。CLI `--fork` 的区别见 §3。

### 1.2 忙碌 Fork

- Registry 在异步工作前登记操作，不长期持有新建锁。源会话仍可对话、停止回复、回答自身的扩展请求；禁止会导致源被替换或移除的操作。避免在等待中再次进入空闲 Fork。
- `forkSnapshot.ts` 固定打开时的源长度，流式复制到最后完整换行，只重写 v3 首行的 id 与 cwd。副本 T 不使用 `.jsonl` 后缀，防止会话扫描误收。辅助 Pi 可以写 T，不能写 A 的源文件 S。正常路径在 Pi 已切换或辅助进程终止后清理，按已知文件名删除，不递归清空未知目录。目录与异常回收的修订方案见 §1.4。
- `ParallelFork` 在独立 Runtime 上打开 T，验证身份、加载完整历史并调用 Pi 原生 Fork。仅 `cancelled: false` 为确认提交，随后先读实时状态验证 B 的路径与身份，再命名和恢复模型。第一条消息分叉时 B 可能只有路径。失败不删除 Pi 的目标文件。B 未登记前用 `parentSession` 拒绝提前 Resume；T 删除后 Pi 写入的父路径不回填。
- `pendingFork` 与 A 的待答请求分开显示，按源、操作与请求 ID 回答。取消基于源和操作 ID。首次启动限制见 §2.3；分叉前和重新绑定时的提问均由辅助实例接收答复。侧栏在用户切去其他会话时不覆盖当前选中；Session Tab 发起的 Fork 在源 Tab 仍打开时仍在源组打开并切入，源 Tab 已关闭时仅保留在会话列表。

### 1.3 进行中消息定位

仅收到 `message_start` 不够。Pi 发出用户 `message_end` 后同步追加 entry，FrostPi 仅在交付顺序完整、对应气泡与交付内容一致时标记 `forkEligible`。内容仅用于拒绝不一致，不用于选取目标。缺口、队列恢复或无法对齐的用户事件会暂停实时定位，等待下一次可靠对账。

点击时在源 Runtime 只读查询 `get_entries(cursor)`，要求全部增量组成接续原叶的单一有序路径，按交付序号选取用户 entry。进程、会话、历史索引或交付队列漂移时拒绝，请用户重试。查找不推进游标、不改变常规流式刷新频率。

### 1.4 R1 快照目录与异常回收（`8e1436a`）

Windows 在当前用户的 `LOCALAPPDATA` 下使用 `FrostPi-ForkSnapshots`，沿用系统目录权限，不启动 PowerShell。不接受缺失或非绝对路径，不回退到共享目录或双开源文件。POSIX 保留按用户隔离的临时目录、权限和归属检查。根目录和单次操作目录均不接受符号链接。

宿主在复制前写入操作 ID、主机范围（Linux 含 PID 命名空间）和宿主 PID。正常结束立即清理。启动清扫只处理本环境中可确认归属、宿主已退出、归属记录与副本均至少 24 小时未改动的遗留目录。旧记录若记有子 PID，仍检查其是否退出；新操作不再登记子 PID。24 小时是宽限期，不保证届时删除，也不能证明孤儿进程已经退出；首次启动阻塞时 Pi 可能还没监听 stdin。这里保护的是存活窗口的操作，不为宿主消失后的孤儿 Fork 提供恢复能力。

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

### 2.4 已接入产品代码的验证

Windows、Pi 1.11.0、`feat/live-message-fork@73b2bb2`：`parallelFork.real.test.ts` 通过 6 项。使用真实 Registry、Runtime、RPC 和合成扩展，替换网络模型与原生界面。验证 B 在 A 仍流式输出时完成回答、旧叶退出写入不改变 A、删副本后重开、扩展否决、启动阻塞取消、首次提问带图片且 B 尚无实体文件、从正在回复的提问直接分叉。重新绑定时确认目标已出现并拒绝重复 Resume。

受控子进程另验证同内容同时间戳、steer、未落盘、额外用户 entry、分支偏移与对账竞态。真实 Pi 下的 GUI 体验和跨平台回收不能由这些结果推断。

### 2.5 R2 交接后复验（Windows，Pi 1.11.0，`fc69e9f`）

真实离线 6/6 通过，但额外加载随包会话树适配器后发现 B 的树操作不可用。用两个模型和阻塞式 `model_select` 扩展复现了空闲标签页的提问错位。现有 Windows 快照根目录只读检查约 1.7 秒，不能据此断言端到端提速或测试超时的唯一原因。详见 [R1](revisions/R1-snapshot-scope-and-fork-regressions.md)。

### 2.6 R1 修复后（Windows，Pi 1.11.0，`c679279`）

`pnpm check`、真实离线 6/6 及两个额外真实 Pi 探针通过：B 在 A 运行时分支并切回；空闲标签页通过 A 回答模型恢复提问。双进程清扫实验与快照耗时见 [R1](revisions/R1-snapshot-scope-and-fork-regressions.md)。未用真实 GUI 操作。

### 2.7 R2 用户消息身份修复（独立分支，Windows，Pi 1.11.0）

`fix/fork-user-entry-alignment` 基于 `3be2691` 补上正式对账的用户 FIFO 失配保护：缺失显示槽位时拒绝增量认领，直接复用正常对账的完整历史读取；若期间有新输入、恢复 streaming 或仍有等待 `api.prompt` 接纳的提交，保留实时投影及失配状态，延后到安静快照再替换（不扫描历史 turn 状态，避免被 `input` 钩子取消后永久锁死）。没有改变流式历史刷新频率、Fork 协议或源文件。

投影、Runtime、OMP 聚焦测试 109/109 与真实 Pi 离线 10/10 通过。真实 Pi 新增扩展自动插入用户消息后再发送 steer，以及读取修复快照期间再次发送提问的 streaming、输入确认通过与输入确认取消三种并发窗口；均核对最终气泡、实际 Fork 草稿和历史边界。完整验收与提交状态见 [R2](revisions/R2-user-entry-alignment.md)。这些仍不是 GUI 或跨平台验收。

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

## 4. 合入前待补验项

1. VS Code 侧栏与 Session Tab、Desktop 真实窗口：切换、焦点、Project 归属、重建页面后取消及扩展交互。
2. POSIX 权限及跨窗口回收、完整宿主崩溃重启、排队取消和初始化故障组合尚未实测。Windows 已用两个 Node 进程验证清扫条件。
3. 真实 Pi 已测确认、否决与启动阻塞取消。真实扩展的多行编辑、自动超时与运行中 steer 等交叉场景尚未逐一实测。
4. 在真实界面确认 B 可直接使用 Branch here 和切换分支，空闲 Session Tab 的模型恢复提问可在 A 里回答，Pi 提交后不再显示取消入口。
