# merge-0.17.1

> 遵循 `change-based-development`、`manage-merge-tasks`。
> **状态：进行中。已完成本轮本地合入，#29 待策略决策；未推送、未发布。** 创建：2026-11-25；状态整理：2026-11-29。

从 [__entry__.md](__entry__.md) 接手；[PLAN](merge-0.17.1.PLAN.md) 管当前推进与问题状态，[链接专项](review/pr-20-29.md) 管 #20/#29 的行为、证据和待决策点。本目录记录任务，不代替代码旁的模块契约。

- 初始审查基线：`main` @ `6a88072`。本次整理基线：本地 `quasi-main` @ `463de95`；后续文档提交不改变已集成的产品源码。
- 合入、验证、发布分别记状态。未做的 GUI 检查不因代码合入而改为通过；推送、发布、GitHub 评论均需维护者另行授权。

## 已合入本地 `quasi-main`

| 项 | 结果 | 合入锚点与证据入口 |
|---|---|---|
| Pi 1.6.1 兼容 | 支持 `notices.cacheMisses`，保留旧键兼容 | `f2d3243` |
| #48 | 统一 Restart Pi Process 文案 | `e8a456e`；此前 `check:vscode`、Desktop typecheck 通过 |
| #50 | 跨平台测试夹具 | `6c6a490`；[PLAN I1](merge-0.17.1.PLAN.md) |
| #51 | 中断回复显示 Stopped | `9e2c0ef`；[PLAN I2](merge-0.17.1.PLAN.md) |
| #31 / issue #32 | 默认关闭的 Enter 发送选项 | `a285e01`，PR head `6551889`；[PLAN I3](merge-0.17.1.PLAN.md) |
| Issue #22 部分范围 | Close 命令、统一具名确认、禁止移除仍有会话的 Desktop Project | `80ea825`，源提交 `b641c25`；[目标与结果](issue-22.TARGET-SPEC.md) |
| #20 | 单一路由与 VS Code 链接右键复制 | `9609d5d`，PR head `077d529`；[链接专项](review/pr-20-29.md) |
| I6（本地实现） | Desktop 链接右键复制菜单，使用中性的 `transcriptLinkMenu` 模块 | `ea31da0`，源分支 `ae85e64`；[PLAN I6](merge-0.17.1.PLAN.md) |

远端 PR 仍可能显示 OPEN：这些结果是本地集成，不能据远端状态重复合入。

## 当前专项：#29

head `2c72788`，截至本次整理仍 OPEN，未合入、未移植产品代码。维护者要求保留本地/远程 Markdown 图片；接受每次打开对话网址前显示完整 URL 并确认，但必须只询问一次。现实现的双重确认已在 1.143.0 复现；已核对的 1.147.0 稳定 VS Code 打开 API 没有“已确认”参数通道。

“VS Code 沿用原生策略、可信网址可免确认，Desktop 单独确认”仅是 Agent 提议，**尚未获维护者批准**。先解决该取舍，再确定拆分范围与作者反馈；不将旧预筛结论当专项定论。见[专项记录](review/pr-20-29.md)。旧反馈已[归档](archive/feedback/pr-29.superseded.md)，暂无可发布的新稿。

## 其他暂缓项

不因 #20/I6 合入自动重启这些 PR：

| 项 | 去向与未解决的问题 |
|---|---|
| [#21](../../pending/pr%2321_workspace-file-search-index_261126.md) | 常驻文件索引的生命周期与资源成本 |
| [#27](../../pending/pr%2327_tool-result-images_261125.md) | 工具结果图片、Desktop 消息上限及折叠规则 |
| [#28](../../pending/pr%2328_inherit-workspace-model_261125.md) | 模型继承来源与工作区边界 |
| [#44](../../pending/pr%2344_turn-trace-folding_261126.md) | 折叠模型；[本地反馈草稿](feedback/pr-44.md)待过目，发布前须复查 head |
| [#45](../../pending/pr%2345_remote-session-list-storage_261127.md) | 远程存储与迁移验证 |
| [#49](../../pending/pr%2349_background-workers-and-schedules_261127.md) | 新的 worker/定时任务与 RPC/桥接契约 |

#47、#37 等与 #20 的关联仅完成预筛，未排期，见[链接专项](review/pr-20-29.md)；“在 VS Code 中打开”另见[独立 issue](../../issues/link-context-menu-open-in-vscode.md)。未验项、反馈及发版前事项以 PLAN 为准。
