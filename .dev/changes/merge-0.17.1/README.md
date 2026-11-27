# merge-0.17.1

> 本 change 遵循 `change-based-development`、`manage-merge-tasks`。
> **状态：进行中（协调批次）。** 创建：2026-11-25；更新：2026-11-27。

协调 0.17.1 补丁版本的候选 PR。进入本表表示值得在本版审查，不承诺合入。具体 review 在独立会话进行，本目录不改产品源码。

- 计划基线：`main` @ `6a88072`（0.17.0）。合入前按实际目标分支和各 PR 的最新 head 复查。
- 暂缓记录按事项放在 [`.dev/pending`](../../pending/README.md)。历史的跨 PR 重叠见[预扫描备忘](../../issues/open-pr-conflicts.md)。

## 候选集

| 项 | 内容 | 状态与合入前检查 |
|---|---|---|
| #48 | 统一 Restart Pi Process 文案 | `ready to merge`：命令 ID 不变。补 CHANGELOG，跑常规验证。 |
| #20 | 链接只由 FrostPi 路由，复用 VS Code 确认，保留右键复制 | 方向已定，待实际 VS Code 验证；核对外链只打开一次、文件链接不滚顶、侧栏与会话标签页都能右键复制。URL 校验另作小项。见 [链接审查](review/pr-20-29.md)。 |
| #50 | 跨平台测试夹具与测试配置 | `pending review`：确认夹具分别表达 `steer` 和 `followUp` 的投递语义，计数包括两者；核对额外 RPC 同步点是否有必要。作者的非 Windows 结果未独立复跑。 |
| #51 | 中断的回复显示为 stopped | `pending review`：分别验证实时 `agent_settled.aborted` 和历史重放；尤其检查 provider 失败后、重试期间按 Stop 的表现。 |
| #31 + issue #32 | 可选 Enter 发送 | 方向已定，待修改：以 #31 为基底，默认 Enter 换行、Ctrl/Cmd+Enter 发送；开启 Enter 发送后，Ctrl/Cmd+Enter 仍发送。见 [键位审查](review/pr-31-32.md)。 |
| Issue #22（仅 Close） | 新增可绑定的 `frostpi.closeSession` | 可选自研：复用现有关闭逻辑，不加默认快捷键。Rename 已有；聊天搜索不在本批。见 [issue 记录](review/issue-22.md)。 |

## 本批不处理

| 项 | 理由与接手材料 |
|---|---|
| [#21 文件搜索索引](../../pending/pr%2321_workspace-file-search-index_261126.md) | 从逐次查询改为持有清单，缓存生命周期和资源成本需单独决策。 |
| [#27 工具结果图片](../../pending/pr%2327_tool-result-images_261125.md) | 图片累计体积可能超过 Desktop 消息上限；与 #44 一起核对折叠规则。 |
| [#28 同工作区继承模型](../../pending/pr%2328_inherit-workspace-model_261125.md) | 需先限定继承来源，避免跨工作区或 Project 取模型。 |
| [#29 Markdown 图片与外链确认](../../pending/pr%2329_inert-markdown-images_261127.md) | 初筛倾向不采纳整份 PR，留待维护者专项复查，不作最终拒绝。 |
| [#44 结束轮次的步骤折叠](../../pending/pr%2344_turn-trace-folding_261126.md) | 需统一 Focus View 与 Worked 摘要的分工，再确定无回复和工具带图时的表现。 |
| [#45 远程会话列表迁移](../../pending/pr%2345_remote-session-list-storage_261127.md) | 改变工作区存储与迁移行为，需真实远程环境验证。 |
| [#49 后台 worker 与定时任务](../../pending/pr%2349_background-workers-and-schedules_261127.md) | 新功能，涉及 Pi RPC 与 Host–Webview 契约，需单独评审。 |

#46（用满可用宽度）涉及 VS Code 布局与共享 picker 样式，需核对侧栏、标签页和 Desktop。#47（文件引用标签）是新的编辑与渲染行为，与 #31 的 Composer 交互评审重叠。两项仅记录初筛结果，不立专项任务。其余批外 PR 不在此表排期。

## 合入与验证

- 优先处理 #48 和 #20。其余候选独立过审后再安排，不设固定合并顺序。
- #20 与当前 `quasi-main`（`fd8d687`）实测在 `CHANGELOG.md` 有文本冲突。#20 与 #22 的拟议实现都涉及命令注册，落地 #22 时按届时基线检查。#31 改设置定义后重跑 `node apps/pi-client/scripts/generate-setting-defaults.mjs`。
- 检查 PR 不以 Dependency Review 代替产品验证。仓库 CI 当前只保留手动触发；合入前本地跑 `pnpm check:vscode`，涉及共享端或 Desktop 时再跑 Desktop typecheck，并补对应的行为验证。
