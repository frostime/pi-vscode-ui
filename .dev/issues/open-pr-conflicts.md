# 开放 PR 之间的已知冲突与待决策点

**用途：记录跨 PR 重叠，不作为批次清单。** 初扫基于 `main` @ `6a88072`（2026-11-25），使用 `git merge-tree` 和文件比对；重新评审时以最新 PR 为准。当前候选见 [0.17.1 批次表](../changes/merge-0.17.1/README.md)，暂缓事项见 [`.dev/pending`](../pending/README.md)。

## 1. #19 × #30：同一队列语义，两个实现

- #19（Queue prompts while Pi compacts）与 #30（Edit, reorder, and steer queued messages）都改 `SessionRuntime` 与 `QueuedPromptRecovery`，`git merge-tree` 确认直接冲突。
- 两者不是补丁关系，是对"Pi 忙时消息排队"的两次独立设计。先合哪个，另一个基本要重写。
- 需要先决策：保留哪条队列语义（#19 的 compaction 期间持有提交，还是 #30 的可编辑队列），或要求作者基于另一方重做。

## 2. #20 × #29：链接确认的两种取向

- 两个 PR 都改了 `MarkdownHtml.svelte`、`markdown.SPEC.md`、`markdownLinkClick.dom.test.ts`，初扫确认存在文本冲突。#20 的链接修复复用 VS Code 原生确认；#29 增加产品确认框，并移除本地和远程 Markdown 引用图的加载能力。
- 0.17.1 的链接选择见 [#20 审查记录](../changes/merge-0.17.1/review/pr-20-29.md)。[#29 暂缓专项复查](../pending/pr%2329_inert-markdown-images_261127.md)，初筛结论不等于最终拒绝。

## 3. Bridge 版本号竞争：#35（3.7）× #14（3.6）× main（3.5）

- main 现为 `BRIDGE_VERSION = "3.5"`。#35 声明 3.7，#14 声明 3.6，两者都改 `bridgeVersion.ts`。
- 谁先落地谁生效，后合者必须重取号并确认协议兼容，否则页面与 Host 互相拒绝消息。合入任一 bridge PR 前检查此文件。

## 4. 基于 #13 的堆叠分支全部未 rebase

- #36、#37、#38、#39、#40、#23、#14 都基于 0.16.7（`80ccbe8`），落后 39 个提交。当前 diff 混入 #13 的全部改动（#37 甚至把 main 上已有的测试显示为删除），**真实规模与冲突在 rebase 前无法评估**。
- 这些分支都是 fork/会话生命周期核心能力，不会进补丁版本；但在下一轮排期前，需要作者（或维护者接手）先 rebase 到 main，再按真实 diff 分批。

## 5. #45 更换会话列表存储位置

- #45 迁移工作区会话列表，详见 [#45 待复查记录](../pending/pr%2345_remote-session-list-storage_261127.md)。#37 的标签页恢复若写入工作区持久化状态，应通过 `HostMemento`，避免与 #45 新旧两套存储分离。

## 6. #44 × #27：`collapseTurnTrace.ts` 的相邻改动

- [#44 折叠规则](../pending/pr%2344_turn-trace-folding_261126.md) 与 [#27 工具结果图片](../pending/pr%2327_tool-result-images_261125.md) 都改 `apps/pi-client/src/ui/features/conversation/collapseTurnTrace.ts`，初扫时文本可合并。#27 让有图的工具卡片留在摘要和分组外，重新评审任一项时核对这一例外。
