# Queue and file references batch

- 状态：integrated on `quasi-main`（三项内部实现均已合入本地 `quasi-main` 并通过全产品 `pnpm check`；尚未合入 `main`、未推送、未发布远端反馈与关闭 PR，待真实宿主手测验收与版本发布时收尾）。
- 创建 / 更新：2026-12-13。
- 遵循 `manage-merge-tasks`、`change-based-development` 与 `git-branch-workflow`。
- 基线与当前集成点：起点 `quasi-main@5011ef5`（`v0.17.5`），规则与追踪记录提交于 `56a6795` / `bd141fb`，三项实现合并后落点为 `quasi-main@f5450c3`。

## 交付项与对应外部 PR

| 内部交付分支（已 `merge --no-ff` 至 `quasi-main`） | 提交与合并点 | 关联外部 PR | 评审/反馈产出 | 状态 |
|---|---|---|---|---|
| `feat/file-reference-tags` | `d5af3d5` → `861d81f` | [PR #47](https://github.com/frostime/pi-vscode-ui/pull/47)（kyuz0，`c758c16`） | [review/pr-47.md](review/pr-47.md)、[feedback/pr-47.DRAFT.md](feedback/pr-47.DRAFT.md) | integrated on `quasi-main` — 丢弃 `package.json` 误回退与已删 `file-mentions.SPEC.md`、同步 `README.zh-CN.md`，修复空格路径不可点击、CommonMark 反引号围栏误判、Windows 尾反斜杠空白标签，抽出单点 `matchPromptReferenceAt` 去掉 Markdown `WeakMap` 重扫 |
| `feat/compaction-prompt-queue` | `a1cdde1` → `c40b2c2` | [PR #19](https://github.com/frostime/pi-vscode-ui/pull/19)（ytskuh，`09aa188`） | [review/pr-19.md](review/pr-19.md)、[feedback/pr-19.DRAFT.md](feedback/pr-19.DRAFT.md) | integrated on `quasi-main` — 保留“手动本地暂存 / 自动直通 Pi”RPC 分流，修复真实 Pi `respond`-先于-`agent_start` 活体轮次颠倒、`abort()` 后 `#abortRequested` 泄漏、串行回放栅栏、`onFailure` 清理、压缩期扩展命令结算与 `Composer.svelte` 控件分离，对齐 `queued-pi.cjs` 真实时序 |
| `feat/compact-pending-queue-panel` | `e878a8c` → `f5450c3` | [PR #30](https://github.com/frostime/pi-vscode-ui/pull/30)（kyuz0，`1d14e7e`，原 PR 不合入） | [feedback/pr-30.DRAFT.md](feedback/pr-30.DRAFT.md) | 原 PR `removed from batch`（不接管 `followUp` 队列）；已自研实现方案 B（输入框上方紧凑停靠式待发区 + 点击 `Pending` 标题折叠整块 + 点击单行展开全文，暂不做 `Alt+↑` 快捷键，复用现有 Pi 原生队列与 `Restore all`） |

## 验证证据（`quasi-main@f5450c3`）

- **全产品 `pnpm check` 通过**（2026-12-13）：
  - Lint：`pi-rpc`、`provider-usage`、`pi-client`、`vscode`、`desktop` 全部 0 warning。
  - Typecheck：全工作区 `tsc` 与 `svelte-check` 0 error。
  - Tests：`pi-rpc` 45 passed、`provider-usage` 162 passed、`pi-client` 510 passed、`vscode` 634 passed (1 skipped)、`desktop` 239 passed（共 186 文件、1,590 用例通过）。
  - Build & Bundle size：`extension.cjs` 1148.1 / 1171.9 KiB、`webview.js` 855.8 / 857.4 KiB（876.35 kB / 878 KB）、`webview.css` 166.6 / 168.0 KiB（170.56 kB / 172 KB），Desktop renderer/backend 构建通过。
  - 注：Webview 系统性减重与预算政策延后至本版本之后单开任务（背景见 `.dev/issues/webview-bundle-size-budget.md`）。

## 发版与关闭远端 PR 前的收尾清单

1. **真实宿主手动验收（自动检查未覆盖真实 Pi 进程与真实 VS Code / Desktop 窗口）**：
   - 在 VS Code / Desktop 中测试含空格文件名与普通文件的编辑器菜单 / `@` 补全引用：确认芯片编辑/删除/撤销、发送后可点击跳转、Raw Copy 保留 `ref:` 原文，以及 CJK IME 输入不跳失。
   - 在真实 Pi 会话中验证手动 `/compact`：压缩期 Composer 解锁（显示 Steer/Queue 与 Stop compaction，模型/思考选择器保持禁用）；依次排入 `[Queue(含 ref: 与图片), Steer]` 确认结束回放顺序无颠倒；验证中止一次 `/compact` 后下一次 `/compact` 暂存仍正常投递；验证手动压缩期带图 Restore all 与紧凑停靠区折叠/单行展开/向上翻历史可见性。
2. **合入 `main`、发版后统一关闭远端 PR**：
   - 审阅并按实际发布版本号微调 3 份草稿：[pr-47.DRAFT.md](feedback/pr-47.DRAFT.md)、[pr-19.DRAFT.md](feedback/pr-19.DRAFT.md)、[pr-30.DRAFT.md](feedback/pr-30.DRAFT.md)，发布评论并关闭三个远端 PR。
   - 发布完成后清理/归档本目录及 `.dev/pending/pr#19_compaction-and-pending-messages_261206.md`。

## 本批未纳入的其余 8 个开放 PR

- `#21`（独立目录 `.dev/changes/pr-21-workspace-file-search/`）、`#49`（`.dev/pending/pr#49_background-workers-and-schedules_261127.md`）、`#25`、`#35`、`#37`、`#38`、`#23`、`#14`。
