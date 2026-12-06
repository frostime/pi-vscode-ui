# Remote session list batch

- 状态：ongoing；维护者已授权专门审查 #45；尚未授权修改产品源码、合并或发布评审回复。
- 创建 / 更新：2026-12-07。
- 使用 `manage-merge-tasks` 与 `change-based-development`。
- 规划基线：本地 `quasi-main@6e8ddb7b0d87a2eeee94fce5216dd4bffd464873`；已核对的远端 `main@f39355722541e44b7135264f09f4b93dcdfbd7a2`。恢复任务时先检查基线及 PR head 是否变化。

## 已确认候选

| 项目 | 范围 | 状态 |
|---|---|---|
| [PR #45](https://github.com/frostime/pi-vscode-ui/pull/45)，head `230515ac1aabbb52ae507882d694e58570e65fe3` | VS Code 的会话清单存储后端改为 `storageUri/frostpi-state.json`；含旧状态读取与迁移，不改变 Pi JSONL、Resume 扫描和 Desktop | 审查完成；建议修改后复审，反馈草稿待维护者确认；尚未合入 |

维护者已确认 #45 纳入本版本候选；尚未评审通过或合入。它是本批主要风险项，来自外部作者 ytskuh；若作者停止跟进，维护者可能需要接手收尾。其他 PR / issue 须经维护者另行确认后才加入本表。

## 顺序与交叉检查点

当前仅确认 #45，没有批内顺序依赖，也没有其他候选之间的交叉检查点。新项获批或评审导致范围扩大时，再核对最终改动边界和顺序。

## #45 专项评审与后续验证

2026-12-07 已按 `review-code` 审查 `230515a`，并核对本地 `quasi-main@482988b` 的整合路径。建议修复固定临时文件名的双实例争用、读取失败后旧清单覆盖现有文件、关闭时未等待写入队列三个问题。给贡献者的具体要求及证据范围见 `.dev/changes/remote-session-list-batch/pr-45-feedback.DRAFT.md`；该草稿已由独立 Sub Agent 复核，未发布。维护者仍需确认正式处理决定。

原 PR 的三个新增存储测试和当前基线两个相关 Registry 关闭测试通过；一次性复现位于忽略的 `tmp/pr45-review/`，验证了双实例临时文件争用及注入读取错误后的覆盖。未运行整套 PR 构建，未完成真实 Remote SSH 和 Extension Host 关闭丢失保存的复现。

后续保留以下范围与验证约束：

- 实现替换所有有 `storageUri` 的 VS Code 工作区存储，不仅是 Remote SSH；需要检查本地工作区和无目录窗口的行为。
- 新文件缺少键时读取当前客户端 `workspaceState`，下一次保存写入新文件；不合并不同客户端的旧清单。
- 每个实例启动时读取缓存，多个窗口保存整份状态，最后写入覆盖；它不是实时同步，不共享 Pi 进程。
- 作者未验证真实 Remote SSH：需核对 `workspaceState` / `storageUri` 的实际落点、两个客户端能否命中同一目录、旧状态迁移，以及不同 SSH 主机别名的影响。不能只根据注释认定跨客户端效果成立。
- GitHub 绿色检查只有 Dependency review。对 `482988b` 与 PR head 执行 `git merge-tree --write-tree`，仅 `CHANGELOG.md` 有文本冲突；源码无文本冲突不等于构建或行为通过。修订后重新核对基线、冲突及测试，不能据此标记 ready to merge。

历史接手上下文见 `.dev/pending/pr#45_remote-session-list-storage_261127.md`。#19、#30、#47 和 #21 不纳入本轮；#23 未获纳入确认，不预排后续批次。
