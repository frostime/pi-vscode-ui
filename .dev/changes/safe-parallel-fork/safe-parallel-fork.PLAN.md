# Safe Parallel Fork — Execution Plan

关联文档：[safe-parallel-fork.TARGET-SPEC.md](safe-parallel-fork.TARGET-SPEC.md) | [safe-parallel-fork.METHOD.md](safe-parallel-fork.METHOD.md) | [Issue 草稿](drafts/github-issue-fork-hardening.md) | [PR #38 告知草稿](drafts/pr38-feedback.md)。

---

## Current Phase

**2026-12-27 · 开发版待实机验收。** 完整代码在 `feat/live-message-fork`。本轮按维护者授权走 Fast Pass：可以交付开发版，不代表已通过发布验收。暂缓向 PR #38 留言；未获授权推送、发 PR 或合入 `main`。为控制额度，后续默认由主 Agent 独立推进。

| 阶段 | 当前结果 |
|---|---|
| Phase 0 · I1 | 已发布 [Issue #62](https://github.com/frostime/pi-vscode-ui/issues/62)。[PR 回复](drafts/pr38-feedback.md)仍为草稿，发言前复核 GitHub 最新状态。 |
| Phase 0.5 · I7 | `10afbd8` 吸收模型/思考等级继承和同组开页，保留原作者署名；本地 `quasi-main@93096bd` 已整合。空闲 Fork 仍在原进程执行，未改变 `/new`。 |
| Phase 1 · I2–I5 | `feat/safe-parallel-fork@83e802f` 包含私有快照、扩展 UI、取消和并发保护、隐私说明、焦点保护及离线集成测试。未合入 `quasi-main`。 |
| Phase 2 · I6 | `feat/live-message-fork` 已同步 Phase 1，`0541420` 实现定位，`6964592` 接入 Host 和 UI，`73b2bb2` 补首条消息附件回归。无需再开分支或重复整合。 |

## 验证与剩余工作

- 完整开发版 `73b2bb2` 的 `pnpm check` 已通过（含两端 JS 构建及体积预算）。使用本机 Pi 1.11.0 单独运行了 6 个离线集成用例，覆盖范围见 [METHOD §2.4](safe-parallel-fork.METHOD.md)。这些检查不包含原生 GUI。
- 下一步按 [TARGET-SPEC §1.5](safe-parallel-fork.TARGET-SPEC.md) 验收 VS Code 侧栏、Session Tab 与 Desktop Project。还需核对 [METHOD §4](safe-parallel-fork.METHOD.md) 的剩余验证项。不要将未验证项改写成通过。
- 获准整合后先合 Phase 1，再合 Phase 2。不要直接合整个 #38。若发现消息身份不可靠，收窄实时入口，不能按时间戳或文本猜测；若快照不可用，不能回退到同文件双开。
- 长期可向 Pi 提议不切换源实例的指定节点分叉 RPC。仅允许指定 `parentSession` 不能取代隔离快照。
