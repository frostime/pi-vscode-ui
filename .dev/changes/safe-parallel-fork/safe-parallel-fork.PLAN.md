# Safe Parallel Fork — Execution Plan

[目标与验收](safe-parallel-fork.TARGET-SPEC.md) · [方案与验证边界](safe-parallel-fork.METHOD.md) · [代码入口](safe-parallel-fork.MAP.md)

## Mainline

1. **开发版已收拢**：已发 [Issue #62](https://github.com/frostime/pi-vscode-ui/issues/62)。Phase 0.5（`10afbd8`，模型与同组开页）已入本地 `quasi-main@93096bd`。Phase 1（隔离辅助进程）与 Phase 2（进行中消息）及复审修复分别经 `9cd14a7`、`a0eb839` 汇入 `feat/fork-improvements`。`0c0c333` 与合并点同树，已过 lint、类型检查、双端单测及构建；不代表 GUI 验收通过。
2. **R1 · 简化快照、修复新会话回退** `<< CURRENT`：解决 [I8]、[I9]，验证 [I10] 能否局部修复。此前的测试不能替代修改后复验。
3. **集成前验收**：按 TARGET-SPEC §1.5 和 METHOD §4 补验双端及跨平台行为，区分通过、失败和未测。
4. **维护者授权后整合**：计划在 `quasi-main` 执行 `git merge --no-ff feat/fork-improvements`。不直接合 [PR #38](https://github.com/frostime/pi-vscode-ui/pull/38)，保留贡献署名。核对 PR 最新状态，合入后再将[旧草稿](drafts/pr38-feedback.md)改为三项落地、空闲原进程保活未采用。未经明确授权不合入、不改 `main`、不推送、不对外回复或关闭 PR。

## Current Phase

**Now:** `fc69e9f` 独立复审完成；本次仅修订 change，尚未实施以下改动。详见 [R1 证据与取舍](revisions/R1-snapshot-scope-and-fork-regressions.md)。

1. [I8] 先移除 Windows PowerShell 依赖，保留正常清理，复测等待提问的用例。再判断能否简化异常回收；分别验证，避免将性能收益归给未测的方案。
2. [I9] 在真实 Pi 离线用例中加载随包适配器，复现后修正 B 的能力状态。与快照改动分开提交。
3. [I10] 用两个模型和阻塞式 `model_select` 确认重现；若需改变首条发送时机或新建交互协议，先报告取舍，不自行放宽目标。
4. **退出条件**：快照及树操作回归通过；模型交互有可验证修复或维护者明确处置；实际变更同步模块 SPEC、`PRIVACY.md` 和本次 revision 的实现提交。复跑相关单测、`parallelFork.real.test.ts` 与 `pnpm check`，记录仍未验证的项。

## Issues

### I8 · Windows 快照准备慢，异常回收责任过重（权限简化 ready；回收方案待验证）

现有 `snapshotRoot` 为检查目录权限单独启动 PowerShell；双 PID 登记还把快照归属带入 Runtime 启动。验收：Windows 启动清扫和忙碌 Fork 不再调用 PowerShell；成功、取消、失败后清理，跨窗口不误扫，宿主崩溃遗留可在后续启动回收。兼顾已存在的旧目录；不得删除不明文件。若不能区分存活窗口和废弃副本，保留现有必要判断，不用单一过期时间代替归属。

### I9 · 忙碌 Fork 后 B 的树操作被禁用（ready）

辅助启动跳过普通命令发现，`reconcileFork` 在发现扩展前读取可用性。随包适配器已加载时，无须重启、`/reload` 或点 Check Pi Integration，B 即可从已有提问 Branch here；有分支时能切换。扩展缺失时不能假报可用。

### I10 · 空闲 Session Tab Fork 恢复模型时可能看不到提问（需验证局部修法）

B 尚未开页，A 已换成 stopped Runtime。恢复模型触发扩展确认时，局部修复应让用户在可见界面答复；源组开页、侧栏选择、模型明确拒绝与超时的区别不能丢失。`session_before_fork` 和 `session_start(reason: "fork")` 的现有确认能力不能回退。
