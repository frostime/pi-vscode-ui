# PR #21: Workspace File Search & Optional Index Cache

- Skill：`change-based-development`
- 状态：`ongoing`（评审反馈草稿已就绪，待维护者审阅/复审确认；尚未发布评审回复，尚未修改产品代码或合并 PR）
- 创建 / 更新：2026-12-11
- 目标对象：[PR #21](https://github.com/frostime/pi-vscode-ui/pull/21)（分支 `contrib/file-mention-substring`，已审查 head `b87b0aaecb3ce6b03746f4dc8e690ecc9becbf97`）
- 仓库基线：`quasi-main@f49c6d40b256926f82b61b499f960188bcbeaede`（实验记录跑在 `cd16c42336eb8fc0feaee11cf560b6d02089bb9f`，与当前 `quasi-main` 文件搜索运行逻辑一致）
- 关联暂缓记录：[pr#21_workspace-file-search-index_261126.md](../../pending/pr%2321_workspace-file-search-index_261126.md)、[pr#21_shared-file-index_261211.SHAPE.md](../../pending/pr%2321_shared-file-index_261211.SHAPE.md)（历史参考，未随最新反馈草稿同步修改）

## 目录内容

- [pr-21-feedback.DRAFT.md](pr-21-feedback.DRAFT.md)：**自包含**的中文 PR 评审回复草稿（覆盖实证数据、默认关闭的可选开关、宿主级共享清单架构、容量与流式构建、TTL 与两段式 0 命中兜底以及验收重点；可供进一步复审或译作正式回复）。
- [spikes/](spikes/README.md)：本轮评审期间的 Spike 实测报告与数据归档（人工 40 万树、本地真实小型项目、真实 VS Code 源码仓漏查/加速/多连接内存/同步解析延迟）。
