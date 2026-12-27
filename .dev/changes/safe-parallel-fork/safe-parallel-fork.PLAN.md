# Safe Parallel Fork — Execution Plan

关联文档：[safe-parallel-fork.TARGET-SPEC.md](safe-parallel-fork.TARGET-SPEC.md) | [safe-parallel-fork.METHOD.md](safe-parallel-fork.METHOD.md) | [Issue 草稿](drafts/github-issue-fork-hardening.md) | [PR #38 告知草稿](drafts/pr38-feedback.md)。

---

## Current Phase

**2026-12-27 · 已收拢至 `feat/fork-improvements`，待新会话核查与双端实机验收。** 完整开发版与复审修复已通过 `--no-ff` 收拢至 `feat/fork-improvements`（代码基线 `a0eb839`），详见 [R2 交接文档](handover/R2-fork-improvements-consolidation.HANDOVER.md)。本轮按维护者授权走 Fast Pass，交付开发版不代表已通过发布验收。已确认不直接 `git merge` PR #38，而是采纳我们自己的更优实现并保留作者 `Co-authored-by` 署名；暂缓向 PR #38 留言；未获授权推送、合入 `quasi-main` 或修改 `main`。

| 阶段 | 当前结果 |
|---|---|
| Phase 0 · I1 | 已发布 [Issue #62](https://github.com/frostime/pi-vscode-ui/issues/62)。[PR 回复](drafts/pr38-feedback.md)仍为旧阶段草稿，发言前须重写为“3 项诉求已落地、仅空闲走辅助进程未采用”并复核 GitHub 最新状态。 |
| Phase 0.5 · I7 | `10afbd8` 吸收模型/思考等级继承和同组开页，保留原作者署名；本地 `quasi-main@93096bd` 已整合。空闲 Fork 仍在原进程执行，未改变 `/new`。 |
| Phase 1 · I2–I5 | `feat/safe-parallel-fork@83e802f` 包含私有快照、扩展 UI、取消和并发保护、隐私说明、焦点保护、UTF-8 扩展包体积优化及离线集成测试；已通过 `9cd14a7`（`--no-ff`）合入 `feat/fork-improvements`。 |
| Phase 2 · I6 & 复审修复 | `feat/live-message-fork@0c0c333` 实现只读 FIFO 实时定位、首条消息附件回归，并追加 `044f66f`（源 Tab 仍打开时保持同组自动切入，关闭后仅留列表）与 `0c0c333`（取消时消除潜在未捕获 Promise rejection）；已通过 `a0eb839`（`--no-ff`）合入 `feat/fork-improvements`。 |

## 验证与剩余工作

- 合并前基线 `0c0c333`（与 `feat/fork-improvements@a0eb839` 代码树字节级一致）已完成全仓 Lint、Typecheck、`apps/vscode` 与 `apps/desktop` 全量单测、聚焦 `ParallelFork.test.ts` / `SessionWebviewCoordinator.test.ts` / `sessionCommands.test.ts`（39/39；注：`sessionCommands.test.ts` L399 在 Windows 全量并发下偶发 4s 超时抖动，单跑通过），以及 `pnpm build:vscode` 和 `pnpm build:desktop`（含 `frostpi-desktop.exe`）。真实本机 Pi 1.11.0 离线集成测试 6/6 已在 `73b2bb2` 通过（覆盖范围见 [METHOD §2.4](safe-parallel-fork.METHOD.md)）。这些检查不包含原生 GUI。
- 下一步由新会话先核查 `feat/fork-improvements` 一致性（并按需在最新代码上复跑一次真实 Pi 集成测试），再按 [TARGET-SPEC §1.5](safe-parallel-fork.TARGET-SPEC.md) 验收 VS Code 侧栏、Session Tab 与 Desktop Project，同时核对 [METHOD §4](safe-parallel-fork.METHOD.md) 的剩余验证项。不要将未验证项改写成通过。
- 获准整合后，在 `quasi-main` 执行一次 `git merge --no-ff feat/fork-improvements`（保留其内部 Phase 1 / Phase 2 的 `--no-ff` 边界）。不直接合 PR #38。若发现消息身份不可靠，收窄实时入口，不能按时间戳或文本猜测；若快照不可用，不能回退到同文件双开。
- 长期可向 Pi 提议不切换源实例的指定节点分叉 RPC。仅允许指定 `parentSession` 不能取代隔离快照。
