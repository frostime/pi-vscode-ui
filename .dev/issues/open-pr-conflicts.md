# 开放 PR 之间的已知冲突与待决策点

**历史记录：不作为当前 PR 状态或批次清单。** 各节保留原初扫日期的事实，基线为 `main` @ `6a88072`（2026-11-25），部分内容于 2026-11-29 更新；其中分支、版本、OPEN 状态和冲突都需重新核对。当前批次与较新的 watchpoints 见 [0.17.2 PLAN](../changes/merge-0.17.2/PLAN.md) 和 [粗筛快照](../changes/merge-0.17.2/PRE-REVIEW.md)，暂缓事项见 [`.dev/pending`](../pending/README.md)。

## 1. #19 × #30：同一队列语义，两个实现

- #19（Queue prompts while Pi compacts）与 #30（Edit, reorder, and steer queued messages）都改 `SessionRuntime` 与 `QueuedPromptRecovery`，`git merge-tree` 确认直接冲突。
- 两者不是补丁关系，是对"Pi 忙时消息排队"的两次独立设计。先合哪个，另一个基本要重写。
- 需要先决策：保留哪条队列语义（#19 的 compaction 期间持有提交，还是 #30 的可编辑队列），或要求作者基于另一方重做。

## 2. #20 已合入，#29 专项待决策（2026-11-29 更新）

- #20 head `077d529` 已合入本地 `quasi-main`（`9609d5d`）；Desktop 链接复制菜单另由 I6 合入（`ea31da0`）。#29 head `2c72788` 仍 OPEN，未合入。原来的 `MarkdownHtml.svelte`/SPEC 重叠及同名新增 `markdownLinkClick.dom.test.ts` 冲突不能按旧基线直接忽略；#29 需基于当前集成代码重审。
- #29 的普通链接去重已被 #20 覆盖，但 URL 校验、产品确认、Mermaid 路由、href/协议策略和图片移除是不同事项。维护者要求保留图片，接受统一确认方向但一次打开只能问一次；产品确认后再触发原生确认已在 VS Code 1.143.0 做真实 API 最小复现。
- 是否允许 VS Code 可信网址免询问仍是未获批的提议，不将旧“只保留原生确认”当当前决定。后续状态与证据从 [#29 接手记录](../pending/pr%2329_inert-markdown-images_261127.md) 接续；旧作者反馈已归档，不可发布。其他章节保持各自初扫时间的快照，不等于本次重新评审。

## 3. Bridge 版本号竞争：#35（3.7）× #14（3.6）× main（3.5）

- main 现为 `BRIDGE_VERSION = "3.5"`。#35 声明 3.7，#14 声明 3.6，两者都改 `bridgeVersion.ts`。
- 谁先落地谁生效，后合者必须重取号并确认协议兼容，否则页面与 Host 互相拒绝消息。合入任一 bridge PR 前检查此文件。

## 4. 基于 #13 的堆叠分支全部未 rebase

- #36、#37、#38、#39、#40、#23、#14 都基于 0.16.7（`80ccbe8`），落后 39 个提交。当前 diff 混入 #13 的全部改动（#37 甚至把 main 上已有的测试显示为删除），**真实规模与冲突在 rebase 前无法评估**。
- 这些分支都是 fork/会话生命周期核心能力，不会进补丁版本；但在下一轮排期前，需要作者（或维护者接手）先 rebase 到 main，再按真实 diff 分批。

## 5. #45 更换会话列表存储位置

- #45 迁移工作区会话列表，详见 [#45 待复查记录](../pending/pr%2345_remote-session-list-storage_261127.md)。#37 的标签页恢复若写入工作区持久化状态，应通过 `HostMemento`，避免与 #45 新旧两套存储分离。

## 6. #44 × #27：`collapseTurnTrace.ts` 的相邻改动

- #44 已合入 `main`，[当前折叠规则](../docs/design/ui-spec.md)与 [#27 工具结果图片](../pending/pr%2327_tool-result-images_261125.md) 都涉及 `apps/pi-client/src/ui/features/conversation/collapseTurnTrace.ts`。恢复 #27 时需基于已落地的多区段分组核对带图卡片不进入摘要和分组的例外，不能沿用初扫时的文本合并结论。
