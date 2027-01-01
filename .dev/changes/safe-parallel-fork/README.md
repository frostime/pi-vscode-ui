# Safe Parallel Fork（忙碌 Fork 隔离、扩展交互修复与进行中消息定位）

- Skill：`change-based-development`
- 状态：`ongoing`。R1 已实施并通过 Windows 自动化与真实 Pi 离线复验，待双端 GUI 和跨平台验收。下一步见 [PLAN](safe-parallel-fork.PLAN.md)。
- 创建 / 更新：2026-12-26 / 2026-12-27
- 基线：`main@b3c3de6` / `origin/quasi-main@b3c3de6`（`0.19.1`）、外部 PR `#38@4a021b8`、Pi `1.11.0`
- 分支：`feat/fork-improvements` 已通过 `--no-ff` 收拢 `feat/safe-parallel-fork`（Phase 1）与 `feat/live-message-fork`（Phase 2 + 复审修复），作为当前唯一主工作分支；本地 `quasi-main@93096bd` 仍仅含 Phase 0.5；`feat/safe-parallel-fork` 与 `feat/live-message-fork` 保留为历史指针。未改 `main`，未推送。

## 目录内容

- [R3 交接](handover/R3-ready-for-gui-acceptance.HANDOVER.md)：当前停点、已验证范围及双端实机验收入口。
- [R1 修订记录](revisions/R1-snapshot-scope-and-fork-regressions.md)：追溯为何收缩快照管理范围、复审发现的回退及验证证据。
- [R2 交接](handover/R2-fork-improvements-consolidation.HANDOVER.md)：已消费，仅追溯开发分支收拢和原始会话。
- [safe-parallel-fork.TARGET-SPEC.md](safe-parallel-fork.TARGET-SPEC.md)：目标契约——用户问题、预期行为、范围红线、已确认的产品取舍、架构与 Pi 兼容约束、验收归属。
- [safe-parallel-fork.METHOD.md](safe-parallel-fork.METHOD.md)：技术路线——空闲原生路径 + 忙碌隔离快照 `T`、`pendingFork` 视图与 `(sourceId, operationId, requestId)` 路由、第二阶段点击时只读 FIFO 定位、实测证据边界、被排除路线及待补验项。
- [safe-parallel-fork.PLAN.md](safe-parallel-fork.PLAN.md)：当前验收步骤、分支与各阶段证据。
- [safe-parallel-fork.MAP.md](safe-parallel-fork.MAP.md)：任务上下文导航地图——Git 基线与历史提交、受影响代码范围与关键符号、Pi 1.11.0 外部运行时关键事实、需同步的 SPEC/文档及验证入口。
- [drafts/github-issue-fork-hardening.md](drafts/github-issue-fork-hardening.md)：已发布的 [Issue #62](https://github.com/frostime/pi-vscode-ui/issues/62) 原文。
- [drafts/pr38-feedback.md](drafts/pr38-feedback.md)：拟发往 PR #38 的中文说明草稿（**注意：仍为旧阶段“整合两项”表述，最终合入前需按“3 项诉求已随安全并行 Fork 落地、仅空闲走第二进程未采用”重写；暂缓发布，待维护者明确授权**）。
