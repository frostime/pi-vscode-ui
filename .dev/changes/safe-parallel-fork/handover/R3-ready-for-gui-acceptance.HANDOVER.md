---
title: Safe Parallel Fork｜R1 修订已实现，暂停在双端实机验收前
created: 2026-12-27T21:05:09+08:00
consumed: false # Reader: set to true once you have read this. Questions about missing context go under "Clarifications".
---

## Assume Reader

面向只持有仓库和 `AGENTS.md` 的新会话。起点为 `feat/fork-improvements`，产品代码以 `c679279` 为准，`33b1e2b` 和本交接提交只改 change 文档。先读 [PLAN · Current Phase](../safe-parallel-fork.PLAN.md#current-phase)，再按 [TARGET-SPEC §1.5](../safe-parallel-fork.TARGET-SPEC.md) 和 [METHOD §4](../safe-parallel-fork.METHOD.md) 验收。需要定位代码时查 [MAP](../safe-parallel-fork.MAP.md)。R1、R2 交接已消费；[R1 revision](../revisions/R1-snapshot-scope-and-fork-regressions.md) 是本轮复审和修复记录，不是旧交接。

## Source Session

本地 Pi：`C:/Users/EEG/.pi/agent/sessions/--H--SrcCode-playground-FrostPi--/2026-12-27T10-29-03-833Z_01a2b70b-f4d9-7710-8a54-a7e9a82472f8.jsonl`。如需核对原话，用 `read-pi-session-history` 搜索：

- `底层的意图`：维护者目标与 PR 作者诉求的区别。
- `企业级安全风险`：Windows 权限检查的取舍和简化范围。
- `beforePublish`：为什么最终实现与 Neon 的 I10 初版不同。
- `代码层面的事情算是弄完了`：维护者确认停点，随后要求写交接并暂停。

## Background & User Guidance

**用户要求“编写一份 Handover 文档暂停吧”。当前范围内没有已知的待开发阻塞项，尚未完成集成验收。** 不因读到旧文档中的待办而重新开发、启动代理或操作用户桌面。恢复时先看用户的新指示；未经明确授权不合入 `quasi-main`、不改 `main`、不推送、不向 GitHub 发言或关闭 PR。

用户要在 A 长时间工作时，从已确认的提问另开 B。B 只继承该提问之前的历史，提问和附件回到草稿；用户可以马上编辑、发送，A 不停工。Pi 1.11.0 的 `/fork` 能在回复中触发，但切换时会中止原回复；CLI `--fork` 复制完整历史。保留忙碌时独立快照与辅助进程、空闲时原进程 Fork 的两条路径。不能回退为双开源文件或按时间戳猜消息。

维护者重视实际收益，不为低频假设另建复杂机制。保留正常清理、跨窗口隔离和项目日志约束，不再把第三方扩展打印的临时路径必须从所有本地错误中消失当作交付条件。首次启动钩子阻塞、一次性启动参数及临时父链的已接受限制见 TARGET-SPEC §1.2、§1.4。

## Trajectory

- `df46989` 确定修订范围。Neon High（Antigravity `8396b9bd-03b5-4110-9384-abf63941ab1c`）独立审查后按授权实现 I8–I10；主代理复核并验收。
- `8e1436a`：Windows 改用当前用户 LocalAppData，移除 PowerShell/DACL 审计及新操作的子 PID 登记。正常结束立即清理；启动清扫须验证同一宿主环境、创建者已退出、记录和副本至少 24 小时未修改。旧记录仍尊重已知存活子 PID。24 小时不是删除期限。1 MiB 合成会话的快照创建中位数从 1665 ms 降到 8 ms，不是整个 Fork 的耗时。
- `3e0a066`：先发现会话树适配器，再发布 B 的可用性。`ad7e4de` → `c679279`：Pi 确认提交即停止接受取消；模型恢复期间仍在 A 的界面处理扩展提问，准备发布 B 时才移交身份。不要恢复初版“提交后还可取消”的行为，也不要先开放 B 再后台切模型。

## Current Status

- 写交接前 `HEAD=33b1e2b`，单一 worktree，暂存、未暂存及未跟踪变更均为空。`quasi-main@93096bd` 仅含 Phase 0.5；`main@b3c3de6` 未动。历史阶段分支已收拢，无须再合并它们。
- Windows、Pi 1.11.0、最终产品代码 `c679279`：`pnpm check`（含双端 JS 构建与包体检查）、聚焦 85/85、真实离线 `parallelFork.real.test.ts` 6/6 均通过。保留既有 Svelte `tabindex` 警告。额外真实 Pi 探针验证 B 的 Branch here、另发消息、切回原分支，以及空闲标签页通过 A 回答 `model_select`。另用两个 Node 进程验证跨进程清扫。**这些不是实机 GUI、POSIX 或原生打包验收。**
- Pueue #10 已结束，无需恢复。外层标记 `Failed: 1`，但 AGY 末条结果为 `SUCCESS`，三个提交均已核实，以上验收由主代理另跑。本机忽略目录 `tmp/agy-fork-r2-check/`、`tmp/fork-r1-accept/` 留有日志和一次性探针，不是必需输入，不提交。
- **旧产物注意**：本机 `apps/desktop/src-tauri/target/release/frostpi-desktop.exe` 的时间早于 R1 修复。不能沿用 R2 所说的“已就绪”来判断当前测试版本。实机测试须确认加载当前构建的客户端与适配器。

## Pending and Next

1. 现在暂停。用户恢复验收后，先运行 `git status -sb`、`git log -5 --oneline`，核对与上述基线的差异。按 [testing.md](../../../docs/testing.md) 选隔离环境，VS Code 参照 `frostpi-vscode-gui`；若用 Desktop release 产物，先从当前分支 `pnpm build:desktop`。不要用真实用户会话做删除或崩溃测试。
2. **VS Code**：侧栏切走不覆盖选中；Session Tab 发起后即使切去别组，源 Tab 仍开就同组开 B 并切入，关闭后只留列表。重建页面可继续回答或取消未提交的 Fork。确认实时提问、附件草稿、树操作及模型恢复提问。
3. **Desktop**：切换 Project 后后台完成的 B 仍归源 Project；核验确认卡片、取消和退出提示。按 METHOD §4 记录 POSIX、完整宿主崩溃重启及扩展交叉场景的通过、失败或未测状态。若发现回退，再针对实际问题修复。
4. **授权后才整合**：计划 `quasi-main` 上 `git merge --no-ff feat/fork-improvements`。不直接合 [PR #38](https://github.com/frostime/pi-vscode-ui/pull/38) 原始提交，保留署名。回复前重新核对远端状态并重写[旧草稿](../drafts/pr38-feedback.md)：进行中提问 Fork、模型/思考等级继承、同组开页三项已实现；作者另有“空闲 A 原进程保活”的明确诉求，本次未采纳。不要将本地完成写成已发布。相关 [Issue #62](https://github.com/frostime/pi-vscode-ui/issues/62) 已发布。
