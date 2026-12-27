# Safe Parallel Fork（忙碌 Fork 隔离、扩展交互修复与进行中消息定位）

- Skill：`change-based-development`
- 状态：`ongoing`（Phase 0.5、1、2 已本地实现，完整验收版本在 `feat/live-message-fork`；待双端 GUI 验收和维护者决定合入时机）
- 创建 / 更新：2026-12-26 / 2026-12-27
- 基线：`main@b3c3de6` / `quasi-main@b3c3de6`（`0.19.1`）、外部 PR `#38@4a021b8`、Pi `1.11.0`
- 分支：本地 `quasi-main` 已整合 Phase 0.5；`feat/safe-parallel-fork` 增加 Phase 1；`feat/live-message-fork` 包含前两阶段与 Phase 2。未改 `main`，未推送。

## 目录内容

- [safe-parallel-fork.TARGET-SPEC.md](safe-parallel-fork.TARGET-SPEC.md)：目标契约——用户问题、预期行为、范围红线、已确认的产品取舍、架构与 Pi 兼容约束、验收归属。
- [safe-parallel-fork.METHOD.md](safe-parallel-fork.METHOD.md)：技术路线——空闲原生路径 + 忙碌隔离快照 `T`、`pendingFork` 视图与 `(sourceId, operationId, requestId)` 路由、第二阶段点击时只读 FIFO 定位、实测证据边界、被排除路线及待补验项。
- [safe-parallel-fork.PLAN.md](safe-parallel-fork.PLAN.md)：当前验收步骤、分支与各阶段证据。
- [safe-parallel-fork.MAP.md](safe-parallel-fork.MAP.md)：任务上下文导航地图——Git 基线与历史提交、受影响代码范围与关键符号、Pi 1.11.0 外部运行时关键事实、需同步的 SPEC/文档及验证入口。
- [drafts/github-issue-fork-hardening.md](drafts/github-issue-fork-hardening.md)：已发布的 [Issue #62](https://github.com/frostime/pi-vscode-ui/issues/62) 原文。
- [drafts/pr38-feedback.md](drafts/pr38-feedback.md)：拟发往 PR #38 的告知说明草稿（中文，不要求作者再拆分，已填入 #62；暂缓发布，待维护者明确授权）。
