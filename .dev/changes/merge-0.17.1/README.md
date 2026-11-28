# merge-0.17.1

> 本 change 遵循 `change-based-development`、`manage-merge-tasks`。
> **状态：进行中（协调批次）。** 创建：2026-11-25；更新：2026-11-28。

协调 0.17.1 补丁版本的候选 PR。进入本表表示值得在本版审查，不承诺合入。具体 review 在独立会话进行，本目录不改产品源码。

- 计划基线：`main` @ `6a88072`（0.17.0）。合入前按实际目标分支和各 PR 的最新 head 复查。
- 暂缓记录按事项放在 [`.dev/pending`](../../pending/README.md)。历史的跨 PR 重叠见[预扫描备忘](../../issues/open-pr-conflicts.md)。

## 候选集

| 项 | 内容 | 状态与合入前检查 |
|---|---|---|
| #48 | 统一 Restart Pi Process 文案 | 已合入本地 `quasi-main`（`e8a456e`），含 CHANGELOG。`pnpm check:vscode` 和 Desktop typecheck 通过。 |
| #20 | 链接只由 FrostPi 路由，复用 VS Code 确认，保留右键复制 | 已按维护者授权合入本地 `quasi-main`（`9609d5d`，PR head `077d529`），保留独立分支 `fix/pr20-link-routing`。代码复查、12 项聚焦测试与 `pnpm check` 通过；完整原生 GUI 验收未完成，不标记通过。localhost 内部打开差异另记 issue；Desktop 菜单已另由 I6 合入（`ea31da0`），自动 GUI/剪贴板与合入后 31 项聚焦测试通过，见 PLAN I6。见 [链接专项记录](review/pr-20-29.md)。 |
| #50 | 跨平台测试夹具与测试配置 | 已按原提交合入本地 `quasi-main`（`6c6a490`）。`pnpm check:vscode`、Desktop 225 项测试和 Desktop typecheck 均通过。 |
| #51 | 中断的回复显示为 stopped | 已按原实现合入本地 `quasi-main`（`9e2c0ef`），补 CHANGELOG 和投影 SPEC。`pnpm check:vscode` 与 Desktop typecheck 通过。 |
| #31 + issue #32 | 可选 Enter 发送 | 作者调整为默认关闭后，已合入本地 `quasi-main`（`a285e01`）。`pnpm check:vscode`、Desktop 设置测试和 Desktop typecheck 通过；键位契约与验证结论见 [PLAN I3](merge-0.17.1.PLAN.md)。 |
| Issue #22（Close 与确认） | 新增可绑定的 `frostpi.closeSession`，统一 Close／Delete 具名确认 | 已由 `feat/session-close-confirmation`（`b641c25`）合入本地 `quasi-main`。自动检查、独立代码审查、隔离 Extension Host E2E 与维护者 F5 人工验证（具名确认接受／取消）均通过；仅 Desktop 系统弹窗冒烟未做。见[目标与结果](issue-22.TARGET-SPEC.md)。 |

## 本批不处理

| 项 | 理由与接手材料 |
|---|---|
| [#21 文件搜索索引](../../pending/pr%2321_workspace-file-search-index_261126.md) | 从逐次查询改为持有清单，缓存生命周期和资源成本需单独决策。 |
| [#27 工具结果图片](../../pending/pr%2327_tool-result-images_261125.md) | 图片累计体积可能超过 Desktop 消息上限；与 #44 一起核对折叠规则。 |
| [#28 同工作区继承模型](../../pending/pr%2328_inherit-workspace-model_261125.md) | 需先限定继承来源，避免跨工作区或 Project 取模型。 |
| [#29 Markdown 图片与外链确认](../../pending/pr%2329_inert-markdown-images_261127.md) | head `2c72788` 未变，当前整包不合入。专项重新评估中：保留图片，已接受统一确认方向，但必须只询问一次；现实现的双重确认已复现，稳定 API 下的方案取舍待定。[旧反馈草稿](feedback/pr-29.md)已失效，不得发布，最新依据见 [专项记录](review/pr-20-29.md)。 |
| [#44 结束轮次的步骤折叠](../../pending/pr%2344_turn-trace-folding_261126.md) | 分工模型已定（步骤折叠不分阶段、摘要只管收拢）；已向作者提出按新模型补全，[反馈草稿](feedback/pr-44.md)待过目后发出。 |
| [#45 远程会话列表迁移](../../pending/pr%2345_remote-session-list-storage_261127.md) | 改变工作区存储与迁移行为，需真实远程环境验证。 |
| [#49 后台 worker 与定时任务](../../pending/pr%2349_background-workers-and-schedules_261127.md) | 新功能，涉及 Pi RPC 与 Host–Webview 契约，需单独评审。 |

#46（用满可用宽度）涉及 VS Code 布局与共享 picker 样式，需核对侧栏、标签页和 Desktop。#47（文件引用标签）是新的编辑与渲染行为，与 #31 的 Composer 交互评审重叠。两项仅记录初筛结果，不立专项任务。其余批外 PR 不在此表排期。

## 合入与验证

- [合入计划](merge-0.17.1.PLAN.md) 记录当前阶段的推进顺序、责任人和验收条件。候选独立过审，不设固定合并顺序。
- 检查 PR 不以 Dependency Review 代替产品验证。仓库 CI 当前只保留手动触发；合入前本地跑 `pnpm check:vscode`，涉及共享端或 Desktop 时再跑 Desktop typecheck，并补对应的行为验证。
