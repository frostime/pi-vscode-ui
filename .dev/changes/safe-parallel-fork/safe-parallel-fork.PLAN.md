# Safe Parallel Fork — Execution Plan

[目标与验收](safe-parallel-fork.TARGET-SPEC.md) · [方案与验证边界](safe-parallel-fork.METHOD.md) · [代码入口](safe-parallel-fork.MAP.md)

## Mainline

1. **开发版已收拢**：已发 [Issue #62](https://github.com/frostime/pi-vscode-ui/issues/62)。Phase 0.5（`10afbd8`，模型与同组开页）已入本地 `quasi-main@93096bd`。Phase 1（隔离辅助进程）与 Phase 2（进行中消息）及复审修复分别经 `9cd14a7`、`a0eb839` 汇入 `feat/fork-improvements`。`0c0c333` 与合并点同树，已过 lint、类型检查、双端单测及构建；不代表 GUI 验收通过。
2. **R1 已实施**：`8e1436a` 简化快照；`3e0a066` 恢复树操作；`ad7e4de`、`c679279` 修正模型提问的归属与取消时机。见 [R1 证据与取舍](revisions/R1-snapshot-scope-and-fork-regressions.md)。
3. **集成前验收** `<< CURRENT`：按 TARGET-SPEC §1.5 和 METHOD §4 补验双端及跨平台行为。
4. **维护者授权后整合**：计划在 `quasi-main` 执行 `git merge --no-ff feat/fork-improvements`。不直接合 [PR #38](https://github.com/frostime/pi-vscode-ui/pull/38)，保留贡献署名。核对 PR 最新状态，合入后再将[旧草稿](drafts/pr38-feedback.md)改为三项落地、空闲原进程保活未采用。未经明确授权不合入、不改 `main`、不推送、不对外回复或关闭 PR。

## Current Phase

**Now:** `c679279` 已通过 Windows 全仓检查和真实 Pi 离线验收，尚未合入。下一步在隔离环境或由维护者进行 GUI 验收。

1. VS Code：侧栏切走后不抢选中；Tab 同组开页、关闭后不弹页、重建后可取消；确认扩展交互及 B 的树操作。
2. Desktop：核对切换 Project 后完成的 Fork 归属、扩展确认、取消和退出提示。
3. 按 METHOD §4 补验或记录跨平台及交叉场景。区分通过、失败和未测，交维护者决定合入时机。

## Issues

- **I8 · done**：Windows 不再启动 PowerShell；异常回收使用宿主归属、退出状态与宽限期，不凭年龄删除。
- **I9 · done**：先发现适配器再发布 B 的树操作状态，适配器缺失时仍禁用。
- **I10 · done**：模型恢复提问可通过源界面答复，不提前开放 B，不接受 Pi 提交后的迟到取消。
