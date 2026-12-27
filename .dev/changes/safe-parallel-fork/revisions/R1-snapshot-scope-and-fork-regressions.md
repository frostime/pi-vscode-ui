# R1 · 缩小快照管理范围，补验 Fork 后的新会话

2026-12-27 · 审查基线 `feat/fork-improvements@fc69e9f`（产品代码同 `a0eb839`）。这是 [R2 交接](../handover/R2-fork-improvements-consolidation.HANDOVER.md) 后的第一次 revision，两个序号独立。**本次提交修订目标、方案与验收计划，未修改产品；实现状态见 [PLAN](../safe-parallel-fork.PLAN.md)。** 本地追溯：Pi `01a2b70b-f4d9-7710-8a54-a7e9a82472f8`，Neon High 独立审查 `8396b9bd-03b5-4110-9384-abf63941ab1c`。

## 为什么修订

原始讨论与 [PR #38](https://github.com/frostime/pi-vscode-ui/pull/38) 的共同目标是让 A 不停工，B 从所选提问之前开始独立工作。Pi 1.11.0 允许回复中触发 `/fork`，但成功切换会中止 A；另起 CLI `--fork` 又只能复制整份历史。因此保留忙碌隔离、空闲原生两条路径。**空闲也保留原进程**是作者明确提出、我们明确不做的一项需求，不能把按需重启说成已经满足。

维护者确认以个人项目的正常使用、误操作和常见异常为准，不为恶意本机攻击引入企业级检查。此前文档把一些实现选择写成了验收目标。此次保留用户数据隔离、源文件完整性和日常清理；不要求自建 Windows 权限审计，也不把第三方扩展输出中的临时路径一律消失作为交付条件。

## 发现、依据和处置

1. **Windows 等待成本。** `forkSnapshot.ts::snapshotRoot` 在启动清扫和每次忙碌 Fork 都启动 PowerShell。现有根目录的只读检查耗时 1723/1774/1722 ms，空进程对照 1464/1457 ms。启动清扫是异步的，Fork 会等待；这些是本机分项耗时，不是整体加速承诺。去掉 PowerShell 和专用 DACL 检查，使用当前用户的 LocalAppData；不放宽对源文件和删除范围的限制。
2. **崩溃回收。** 辅助进程 PID 登记侵入 `SessionRuntime.start`，登记窗口崩溃留下的 `childPid: null` 又无法自动回收。优先评估宿主退出且副本过期的简化方案。24 小时是候选值；Pi 首次启动钩子可能先于 stdin 监听阻塞，不能把宿主退出等同于子进程已退出。保留多窗口隔离，不能只按文件年龄删除。
3. **新会话的树操作被禁用。** 真实 Pi 加载随包 `session-tree.js` 后，A 的 `sessionTreeAvailable` 为真，忙碌 Fork 生成的 B 为假，B 完成一轮后仍为假。`reconcileFork` 在发现适配器之前就发布可用性。调整发现与状态更新顺序，覆盖 `Branch here` 和已有分支切换。原六项离线用例未加载该适配器。
4. **空闲标签页恢复模型时提问错位。** 受控 `model_select` 扩展等待确认时，A/B 待答数分别为 0/1；B 标签页尚未打开，普通激活 B 又被 Fork 锁拒绝。优先验证局部调整交互归属或交接时机；不能让用户在模型未确认时误发首条消息。没有常见扩展受影响的频率证据，不为此预设新的跨页协议。
5. **辅助进程 stderr。** 合成扩展主动打印快照路径后，B 的后续 RPC 失败经 `redactError()` 仍含该路径。只证明本地错误文本可能残留路径，未证明会话内容外传。无需专门建设过滤机制；保留项目对日志、索引和诊断的既有要求。

## 证据与提交

Windows + Pi 1.11.0，`fc69e9f`：真实离线 6/6，VS Code 聚焦 31/31；pi-client 聚焦 211/212，`sessionCommands.test.ts:399` 等待辅助提问超过 4 秒，单跑约 2.7 秒通过。未证明超时完全由 PowerShell 导致。上述额外实验为一次性探针，非已入库回归。双端 GUI、POSIX 未验收。

修订 checkpoint 由本文件的新增提交定位：`git log -1 --diff-filter=A --oneline -- .dev/changes/safe-parallel-fork/revisions/R1-snapshot-scope-and-fork-regressions.md`。产品修复提交待实施后回填。
