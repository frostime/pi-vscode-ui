# Queue and file references batch

- 状态：ongoing（评审完成，维护者已决定由内部直接接手完成全部实现与修复，待全部集成验证后再统一发 feedback 并关闭原 PR）。
- 创建 / 更新：2026-12-13。
- 遵循 `manage-merge-tasks`、`change-based-development` 与 `git-branch-workflow`。
- 规划基线：本地 `quasi-main` 与 `main` @ `5011ef536a8a039011a8bbc1e38a8fa0c91a4b96`（`v0.17.5`）。

## 交付项与对应外部 PR

| 内部交付项（基于 `quasi-main` 分支） | 关联外部 PR | 评审/反馈产出 | 当前状态 |
|---|---|---|---|
| `feat/file-reference-tags` | [PR #47](https://github.com/frostime/pi-vscode-ui/pull/47)（kyuz0，`c758c16`） | [review/pr-47.md](review/pr-47.md) | 待内部接手实施 — 丢弃 `package.json` 误回退与已删 `file-mentions.SPEC.md`、同步 `README.zh-CN.md`，修复空格路径不可点击（M1）、行首三反引号围栏误判（M2）、Windows 尾反斜杠空白标签（M3），抽出单点 `matchPromptReferenceAt` 去掉 Markdown `WeakMap` 整段重扫 |
| `feat/compaction-prompt-queue` | [PR #19](https://github.com/frostime/pi-vscode-ui/pull/19)（ytskuh，`09aa188`） | [review/pr-19.md](review/pr-19.md) | 待内部接手实施 — 保留“手动本地暂存 / 自动直通 Pi”RPC 分流方向，修复真实 Pi 时序活体轮次颠倒（B1）、`abort()` 后 `#abortRequested` 泄漏永久吞消息（B2）及 M1–M5，对齐 `queued-pi.cjs` 真实时序并补真实 Pi / 宿主验收 |
| `feat/compact-pending-queue-panel` | [PR #30](https://github.com/frostime/pi-vscode-ui/pull/30)（kyuz0，`1d14e7e`，原 PR 不合入） | [feedback/pr-30.DRAFT.md](feedback/pr-30.DRAFT.md) | 原 PR `removed from batch`（不接管 `followUp` 队列）；由内部独立实现方案 B（输入框上方紧凑停靠式待发区 + 点击 `Pending` 标题折叠整块 + 点击单行展开全文，暂不做 `Alt+↑` 快捷键，复用现有 Pi 原生队列与 `Restore all`），并在最终关闭反馈中告知与署名致谢 |

## 内部实施与收尾节奏

1. **整理基线**：在 `quasi-main` 先提交已批准的规则更新（`AGENTS.md`）或独立保持干净工作树后再切分支。
2. **按分支逐项实施并合回 `quasi-main`（`merge --no-ff`）**：
   - **Step 1**：`feat/file-reference-tags`（#47 清理重写版）→ 跑单测/DOM 测试 + `pnpm check` → 合入 `quasi-main`。
   - **Step 2**：`feat/compaction-prompt-queue`（#19 修复重构版）→ 跑单测/Host 测试 + 真实 Pi RPC 核验 + `pnpm check` → 合入 `quasi-main`。
   - **Step 3**：`feat/compact-pending-queue-panel`（源自 #30 的纯 UI 紧凑停靠待发区）→ 联合验证与 #47（`ref:` 展示/恢复）及 #19（压缩暂存展示/恢复）的闭环 → 跑 `pnpm check` → 合入 `quasi-main`。
3. **统一收尾反馈**：三项均在 `quasi-main` 完成构建与验收后，整理 `feedback/pr-47.DRAFT.md`、`feedback/pr-19.DRAFT.md` 并回填 `feedback/pr-30.DRAFT.md` 中的最终提交/版本引用，由维护者统一在 GitHub 发 feedback 并关闭三个 PR。

### 批内约束

- **Webview 体积优化延后单列**：本轮只需确认无意外引入重型依赖，按三项合并后的实测结果合理校准 `scripts/check-bundle-size.mjs` 上限并在注释标明增量来源（背景见 `.dev/issues/webview-bundle-size-budget.md`）；系统性减重留待发版后单开任务。
- **其余 8 个开放 PR 不纳入本批**：`#21`（独立目录 `.dev/changes/pr-21-workspace-file-search/`）、`#49`（`.dev/pending/pr#49_background-workers-and-schedules_261127.md`）、`#25`、`#35`、`#37`、`#38`、`#23`、`#14`。

历史暂缓上下文见 `.dev/pending/pr#19_compaction-and-pending-messages_261206.md`。
