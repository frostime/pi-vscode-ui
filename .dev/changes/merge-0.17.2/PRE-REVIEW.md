# PRE-REVIEW：merge-0.17.2 粗筛快照

记录基准：`main` @ `910c774`（0.17.1，2026-11-29）。核对日期 2026-11-30。所有结论为**粗筛**（PR 描述 + 变更文件清单 + `git merge-tree` + 关键 diff 抽读），不是正式评审。

**本文件是 2026-11-30 的快照，之后的状态变化只记在 [PLAN.md](PLAN.md)，本文件除勘误外不再更新。**

## 1. 扫描集合（16 个 open PR）

勘误（2026-12-01）：下表列出 16 项，原标题误计为 14；只修正计数，不代表重新扫描或更新 PR 状态。

PR #19–#29 全量，加上与它们功能相关的新 PR（#30–#51 中仍 open 的）。已合入或已关闭的 PR 不进集合：#20 #24 #31 #34 #48 #50 #51 已合入 0.17.1；#22 不存在；#33 #36 #39 #40 已关闭（#36/#39/#40 并入 #38）。

| PR | 主题 | 体量 | 与本批关系 |
|---|---|---|---|
| #19 | compaction 期间排队提交 prompt | 14f +442/−25 | 与 #30 互锁 |
| #21 | @ 提及子串搜索索引 | 9f +527/−38 | 不在本批：已请求修改，3 个策略未定 |
| #23 | 大会话预览 | 15f +511/−48 | 不在本批：候选大改动，一次一个 |
| #25 | Pi prompt 可读性 + 系统提示查看 | 22f +510/−56 | 不在本批：同上 |
| #26 | 流式 token 数与速度 | 10f +209/−17 | **本批** |
| #27 | 工具结果图片 | 10f +149/−17 | 挂起：缺图片预算决策 |
| #28 | 新会话继承模型 | 5f +93/−11 | **本批** |
| #29 | 惰性图片 + 链接确认 | 36f +301/−1176 | 不在本批：已拒收（0.17.1 前反馈已发布），等作者重提 |
| #30 | 可编辑/重排/撤回待发消息 | 16f +451/−96 | 与 #19 互锁 |
| #35 | 轮次增量补丁（bridge 3.7） | 10f +167/−38 | 不在本批：改桥接契约，需先定 bridgeVersion 取号 |
| #38 | fork 改进（含源模型继承） | 22f +401/−311 | 不在本批：#28 的相邻项，下批与 #28 对照 |
| #44 | 结束轮次的步骤折叠 | 9f +47/−11 | 不在本批：已请求修改；#27 的带图例外挂在其上 |
| #45 | Remote SSH 会话列表存 Extension Host | 8f +212/−6 | 不在本批：与 19–29 无功能关联，需真实远程验证 |
| #46 | 对话/模型名可用宽度 | 5f +10/−3 | 不在本批：纯 CSS，随时可插空 |
| #47 | 文件引用渲染成标签 | 24f +511/−37 | 不在本批：#21 的相邻项（@ 提及契约），与 #21 同批 |
| #49 | 后台 worker 与定时任务 | 27f +828/−14 | 不在本批：候选大改动，且需先定支持的扩展事件范围 |

## 2. 批次决策（维护者已定，2026-11-30）

- **前置批**：#26、#28。
- **挂起**：#19 + #30（互锁，需合并为一套机制，放到后面）；#27（等图片预算决策）。
- 其余不在本批，见第 1 节理由。粗筛阶段不预排后续批，前两项落地后重新组合。

## 3. 合并顺序与冲突实测

前置批内部（PR 两两 `git merge-tree`，2026-11-30）：#26 × #28 无共同文件，clean。两个 PR 都相对 `main` 干净或仅 README/测试文本冲突（#26：`README.md` + `ConversationProjection.test.ts`；#28：干净）。

建议顺序：**#28 → #26**。#28 只动 `SessionRegistry` / `SessionRuntime` 启动链；#26 动投影与指标 UI，两者互不影响，顺序实际不敏感——但先落 #28 可让 #26 评审时 rebase 基准更新一次到位。

挂起项与前两项的相对冲突：#19 × #26、#19 × #28、#30 × #26、#30 × #28 均 clean（#30 与 #26 只在 `ConversationProjection.ts` 相邻但文本可合并）。挂起项恢复时冲突风险低，主要工作是机制合并而非文本解冲突。

## 4. Watchpoints

| 组合 | 触碰点 | 可能的冲突 |
|---|---|---|
| #26 × #30（挂起） | 都往 `ConversationProjection` 加快照字段（#26 `responseMetrics`，#30 `editable` 队列） | 文本可合并；核对投影 SPEC 每节单一归属，指标不渲染在待发气泡上 |
| #28 × #38（下一批） | 都在 `SessionRuntime.start` 的模型选择入口 | #38 的「fork 保留源会话模型」与 #28 的「新会话继承模型」不得互相覆盖；合 #38 时按本批 #28 落定后的实现核对 |
| #27 × #44（挂起 + 下一批） | 都改 `collapseTurnTrace.ts` | #27 让带图工具卡片避开步骤分组与 Worked 摘要；#44 把折叠规则扩到结束后与摘要内部时必须重新确认这条例外 |
| #19/#30 × #38、#49（挂起 + 下一批） | `SessionRuntime` / `SessionRegistry` 队列与注册 API | 恢复后它们必须 rebase 到落定的队列 API，不得各自新增一套 |

## 5. 预审结论（粗筛，2026-11-30）

### #26 流式 token 数与速度 — 可行，无阻塞

- 落点：`ConversationProjection` 加 `responseMetrics` 快照字段 + `SessionMetrics.svelte` 展示；桥接无版本号变化，PC 端与 VS Code 测试各一处。
- `≈` 估算值由流式内容推导，provider 计数到达后替换；error/aborted/deferred 时清除。语义合理。
- 评审时补一条语义断言：待发气泡上不显示速率（投影字段按回复关联，粗筛未见明显冲突，需测试固化）。

### #28 新会话继承模型 — 可行，一处范围核对要补

- 落点：`SessionRuntime.start(sessionFile, inheritedModel?)` + `SessionRegistry.createSession` 取 `source?.view.model`；SPEC 已更新；带显式 `--model/--provider/--api-key` 参数时不继承；Pi 拒绝时回退启动模型。
- 粗筛发现的唯一问题：`source` 取 `workingDirectoryOf ?? 活动会话`，未核对来源会话目录是否等于新会话目标目录，可能从别的 workspace / Project 继承。registry 已有 `#workingDirectoryOfSession` 与 `sameCanonicalPath`，修法约 20 行：先定目录、再挑来源、目录不一致就不继承。规则以维护者决定为准（待定项见第 6 节）。

### #19 + #30 互锁 — 合并为一套机制，先落 #30

- 两个 PR 各自实现同一个概念「本地持有、Pi 从未收到的消息」：#19 用投影的 `#localOnlyQueuedIds` + `holdQueuedPrompt()`；#30 用 `QueuedPromptView.editable` 字段 + `replaceEditableFollowUps()`。后者是 Webview 渲染可编辑队列所必需，**应以 `editable` 为唯一机制，删除 #19 的本地集合**（`#localOnlyQueuedIds`、`holdQueuedPrompt`、recovery 的 `held()`/`releaseHeld()`/`#withdrawHeld()`——#30 的 `recoverEditable` 已覆盖「确定未发出即直接退回」）。
- #19 有三件事 #30 没有，必须保留：(1) `beginCompaction()`——`/compact` 在 `compaction_start` 应答，不再锁 Composer 整个压缩期；(2) 手动压缩期 `#dispatchNextFollowUp` 被 `queueRecoveryAvailability()==="compacting"` 挡住，`compaction_end` 处缺重新触发入口；(3) steer 走 Pi 原生队列，需在压缩窗口拒绝或缓冲。合并净增约 60–100 行 + 测试。
- 顺序必须 **#30 先落**；反向则要先落一套即将被替换的机制。
- 两个作者（ytskuh / kyuz0）在同一文件交接，是否由维护者接管收缩是待定项（第 6 节）。

### #27 工具结果图片 — 有预算阻塞

- 图片以 dataUrl 内联进 `BoundToolCallView.images`，单结果上限 12 张 × 每张 10 MiB，**合计无上限**；Desktop 单帧上限 `DESKTOP_MESSAGE_LIMIT_BYTES = 32 MiB`（`apps/desktop/src/shared/desktopTransport.ts`），超限后 `DesktopWire` 丢帧，整份对话更新送不到页面。
- #27 已有「N 张图片无法显示」降级文案，最小修法是给工具结果加总预算，超出走该文案。**预算数值未定（第 6 节），定下前不推进。**

## 6. 待维护者决定（阻塞项）

| 编号 | 决定 | 阻塞 |
|---|---|---|
| D1 | #28 继承范围：VS Code 只从同一 workspace folder 的会话继承（会话标签发起时以源标签为准）；Desktop 只从目标 Project 当前选中的会话继承？ | #28 评审要求清单 |
| D2 | #27 工具结果图片总预算（如「每结果 ≤4 张且总计 ≤8 MiB」） | #27 能否进 0.17.2 |
| D3 | #19 收缩由作者（ytskuh）改，还是维护者接管 | #19+#30 恢复时的交接方式 |

## 7. 使用说明

- 本文件只承载粗筛结论与 watchpoints，供正式评审引用；PR 的当前状态、阶段推进与问题清单见 [PLAN.md](PLAN.md)。
- 每个 PR 的正式评审在独立会话用 `review-code`，只带本文件中该 PR 的 watchpoints 与待定项；评审结果回写 PLAN。
- 涉及外部作者的修改要求发布到对应 PR；`.dev/pending/` 仍按其自身规范维护，本单元不重复记录。

## 8. 追加（2026-11-30 晚）：#44 纳入本批

维护者决定把 #44 加入前置批（上游已按 2026-11-29 复审要求返工，维护者粗扫判断 OK）。以下为本次补充核对，同为粗筛。

- **作者自改范围**：rebase 合入 0.17.1 后的 `main`，自身改动 9 个文件 +195/−46：`collapseTurnTrace.ts` 重写、planner 与 DOM 两层测试、设置描述及生成文件、`ui-spec.md` / `feature-map.md`。体量可控，无额外模块。
- **复审四项要求逐条粗核**：(1) 摘要内部改由 `collapseRunningTurnTrace` 控制分组，`collapseTurnTrace` 只管是否生成摘要——planner 已按 sections 重写，注释说明键名保留但含义扩展；(2) 测试补齐——planner 层 `collapseRunningTurnTrace and collapseTurnTrace, in each combination` 两组 `it.each`，DOM 层覆盖运行中打开的分组结束后保持、单 run 不重复内嵌、停止后无回复轮次等；(3) 设置描述与生成文件一致——已核对；(4) **CHANGELOG 未记——rebase 后 `[Unreleased]` 为空，复审要求第 3 条未满足**，需作者补或合并时补。
- **基线更新**：rebase 目标为 `main` @ `1341fed`（910c774 之后仅一个 docs 提交「update contribute」）。`main` 已前进到 `1341fed`；本单元第 1 节的基线 `910c774` 相应顺延，不影响结论。
- **冲突实测**：#44 × `main`（1341fed）clean；#44 × #28 clean；#44 × #26 在 `README.md` 与 `ConversationProjection.test.ts` 文本冲突——#26 本身基于 0.17.0，落地前必须 rebase，rebase 时顺带解决。
- **建议顺序**：#28 → #44 → #26（两个 clean 项先落，#26 rebase 后收尾）。
