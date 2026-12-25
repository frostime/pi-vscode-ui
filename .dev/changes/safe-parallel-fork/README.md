# Safe Parallel Fork（忙碌 Fork 隔离、扩展交互修复与进行中消息定位）

- Skill：`change-based-development`
- 状态：`ongoing`（已完成方案设计、双 Agent 交叉复核、Pi 1.11.0 隔离快照底层 RPC 探针与部分扩展静态抽查；待维护者审阅确认，**尚未获授权向 GitHub 发言或修改产品代码**）
- 创建 / 更新：2026-12-26
- 基线：`main@b3c3de6` / `quasi-main@b3c3de6`（`0.19.1`）、外部 PR `#38@4a021b8`、Pi `1.11.0`
- 分支：`feat/safe-parallel-fork`（基于 `quasi-main@b3c3de6` 承载本 change 文档与后续 Phase 1 实现；Phase 0.5 整合 PR `#38` 与 Phase 2 实时定位各按计划使用独立分支/PR）
- 代码状态：仅包含本 change 文档与对外草稿，未修改产品源码、未向 GitHub 发言、未合并

## 目录内容

- [safe-parallel-fork.TARGET-SPEC.md](safe-parallel-fork.TARGET-SPEC.md)：目标契约——用户问题、预期行为、范围红线、已确认的产品取舍、架构与 Pi 兼容约束、验收归属。
- [safe-parallel-fork.METHOD.md](safe-parallel-fork.METHOD.md)：技术路线——空闲原生路径 + 忙碌隔离快照 `T`、`pendingFork` 视图与 `(sourceId, operationId, requestId)` 路由、第二阶段点击时只读 FIFO 定位、实测证据边界、被排除路线及实现前待补验项。
- [safe-parallel-fork.PLAN.md](safe-parallel-fork.PLAN.md)：分阶段推进主线、当前阶段（Phase 0：文档定稿与待维护者审批）及问题清单（`I1`–`I7`）。
- [safe-parallel-fork.MAP.md](safe-parallel-fork.MAP.md)：任务上下文导航地图——Git 基线与历史提交、受影响代码范围与关键符号、Pi 1.11.0 外部运行时关键事实、需同步的 SPEC/文档及验证入口。
- [drafts/github-issue-fork-hardening.md](drafts/github-issue-fork-hardening.md)：拟发布的 GitHub 问题记录与重构方向 Issue 草稿（英文，待维护者批准后发布）。
- [drafts/pr38-feedback.md](drafts/pr38-feedback.md)：拟发往 PR #38 的告知说明草稿（英文，不要求作者再拆分，告知将由维护者在开发分支整合贡献并附 Issue 供参考；发布前需填入真实 Issue 编号并经维护者批准）。
