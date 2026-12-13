---
created: 2026-12-06
updated: 2026-12-13
source: https://github.com/frostime/pi-vscode-ui/pull/19
---

# PR #19、#30、#47：消息队列与文件引用

**状态：已恢复处理，维护者确认纳入本轮候选批次，尚未评审通过或合入。** 后续状态、当前基线（`main@5011ef5`）与分项评审关注点以 [`.dev/changes/queue-and-references-batch/README.md`](../changes/queue-and-references-batch/README.md) 为准。以下保留 2026-12-06 暂缓时的初筛上下文。

## 待处理范围

| PR | 作者 | 改动目标 | 本次查看的 head |
|---|---|---|---|
| [#19](https://github.com/frostime/pi-vscode-ui/pull/19) | ytskuh（谷语清） | 压缩期间允许提交消息；手动压缩时暂存，结束后投递，并支持 Restore all | `09aa188` |
| [#30](https://github.com/frostime/pi-vscode-ui/pull/30) | kyuz0 | 编辑、重排、删除待发送消息，或将单条消息作为 Steer 发送 | `1d14e7e` |
| [#47](https://github.com/frostime/pi-vscode-ui/pull/47) | kyuz0 | 将文件和选区引用显示为可编辑标签及消息链接，保留完整路径和行号 | `c758c16` |

## 恢复处理时

按 `manage-merge-tasks` 重新核对候选和基线，再用 `review-code` 分别评审。上述 head 仅用于标识初筛范围；本次未做逐行评审或组合验证。初筛时远端 `main` 为 `f393557`，GitHub 检查仅显示 Dependency review 成功，不代表构建和测试通过。

- **#19 与 #30 必须联合核对队列行为。** 两者都修改 `apps/pi-client/src/core/sessions/SessionRuntime.ts`、`QueuedPromptRecovery.ts` 及会话投影。需要确认手动压缩期间暂存的消息如何编辑、重排、删除和转为 Steer，以及 Restore all 与单条操作如何避免重复投递或取回已投递消息。
- **#47 需要与 #19、#30 做交叉验证。** 文件引用经过暂存、队列编辑、投递和恢复后，完整路径、行号及标签展示须保持一致。
- 重新检查实际冲突和最终改动边界，不沿用初筛时的 GitHub 合并状态。`.dev/issues/open-pr-conflicts.md` 第 1 节保存了 #19 与 #30 的历史冲突记录，但其旧基线上的判断不能直接作为当前结论。

这里只批准将三个 PR 留待同组处理；#19 与 #30 的具体整合方式、合并顺序以及验证范围仍需在恢复时确定。
