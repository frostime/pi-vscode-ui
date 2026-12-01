---
date: 2026-12-01
subject: PR #44 复审（pr#44 步骤折叠）
head: ace11f2（相对 main @ 1341fed：9 files，+228/−47）
kind: reviewer-opinion
---

# PR #44 复审：评审人的主观意见

## 这份文件是什么

这是**一次复审会话的个人判断记录**，不是既定结论，不是维护者决定，也不是 `PLAN.md` 里 I5 的状态回写。文中「我」指该会话的评审人（Agent），不是维护者。凡标 `[意见]` 的段落都可以被推翻；标 `[事实]` 的段落附了可复现的依据；标 `[未知]` 的是我没有验证的内容。

后续会话读这份文件时，请把它当**一个评审人的立场**，而不是「已经查清了」的结论。维护者是否采纳、是否转成对作者的修改要求，由维护者另行决定。

对象是外部 PR #44（分支 `contrib/fold-finished-runs`）。它的目标是让「连续工具调用与思考是否收成一行」由 `frostpi.conversation.collapseRunningTurnTrace` 一处决定，而 `frostpi.conversation.collapseTurnTrace` 只决定轮次结束后是否把最终回复之前的内容收进 **Worked**（折叠摘要行，位于最终回复上方）。

## 1. 我的总体判断

`[意见]` 建议 approve，不在合入前再要改动。

理由：维护者 2026-11-29 复审提出的四项要求，三项已经在 `ace11f2` 里落地；第四项（CHANGELOG）因为 `CONTRIBUTING.md` 的规则变化失去了前提。剩下的问题我都能在 main 上复现同样的写法，属于既有行为，不该借这个 PR 修。

`[意见]` 唯一需要维护者拍板的是作者额外交的 `ace11f2`：它落在复审表格之外。我认为应当保留（见第 6 节），但这属于范围判断，不是技术判断。

## 2. 我核对到的事实

以下在本地检出 `ace11f2` 的 worktree 上逐条执行过：

- `node apps/pi-client/scripts/generate-setting-defaults.mjs --check` 通过：`apps/pi-client/src/shared/configuration/frostPiSettingDefinitions.generated.ts` 与 `apps/vscode/package.json` 逐字一致。
- `apps/vscode` 全量 vitest：75 个测试文件，508 通过 + 1 跳过 = 509，与作者在 PR 描述里的数字一致。
- `apps/vscode/test/unit/collapseTurnTrace.test.ts` 与 `apps/vscode/test/unit/agentTurnFocus.dom.test.ts` 的 eslint（`--max-warnings 0`）通过。
- **新测试确实咬住行为改变**：把 `apps/pi-client/src/ui/features/conversation/collapseTurnTrace.ts` 换回评审过的旧版本 `ca5140e`，这两个测试文件变成 5 failed / 34 passed，失败项是：`finished turn with collapseRunningTurnTrace false and collapseTurnTrace true`、`shows a finished turn with collapseRunningTurnTrace false and collapseTurnTrace true`、`collapses a finished turn above its final reply, with a toggle at both ends`、`keeps a run after the summary's final reply folded, as it was while the turn ran`、`keeps the run after a stopped turn's last reply folded when the turn ends`。与作者声称的「5 个用例失败」吻合。
- 分支内检索不到旧说法：`Inside an opened summary`、`While a turn is still running`、`each run of steps stays folded` 在非测试文件中零命中。
- `CONTRIBUTING.md:39-41` 现在写明：不编辑 `CHANGELOG.md`，把面向用户的建议条目写进 PR 描述。PR 描述里有 `Suggested CHANGELOG entries` 一节，原 `CHANGELOG.md` 改动已撤回（diff 里无该文件）。

## 3. 四项复审要求：我的逐条判断

| # | 要求 | 我的判断 | 依据 |
|---|---|---|---|
| 1 | 摘要内部也按 `collapseRunningTurnTrace` 分组或平铺；重点核对「该设置关、摘要开」时展开 Worked 直接显示各条目 | 已解决 `[事实]` | `planTurnItems` 里 `if (!collapseRunningTurnTrace) return { trace, groups: null }` 在摘要分支之前；DOM 用例断言该组合下展开后 `.turn-step-group` 为 0、四个工具行全部显示 |
| 2 | 四种组合的测试，覆盖展开摘要后的分组；保留「运行中已展开的分段结束后仍展开」与「只有一段步骤时不重复内嵌」 | 已解决 `[事实]` | 规划层与 DOM 层各有一组四组合用例；两条旧用例保留；新增「运行中展开的分段在展开的 Worked 里仍展开」 |
| 3 | CHANGELOG 记录行为调整 | 前提消失 `[事实]` | `CONTRIBUTING.md:39-41` 已改为贡献者不编辑 CHANGELOG、由维护者拥有措辞与版本；作者改为在 PR 描述给建议条目。合并时由维护者落笔即可 |
| 4 | 设置描述与生成文件与新规则一致，不留下「摘要内部固定折叠」的旧说明，也不为旧键名加用户可见解释 | 已解决 `[事实]` | `apps/vscode/package.json`、生成文件、`apps/desktop/src/renderer/settingsPresentation.ts`、`apps/pi-client/src/shared/model/sessionViewModel.ts` 的注释、`.dev/docs/design/ui-spec.md` 都改到新说法；README 只列键名不含描述，无需改 |

## 4. 代码走查：我认为成立的部分

`[意见]` 以下几条我认为可以成立，没有发现逻辑缺陷。

`planTurnItems` 现在有三条出口：`collapseRunningTurnTrace` 关 → 只返回摘要；没有摘要 → 整轮按 `running` 状态分组；有摘要 → 折叠范围内的条目与锚点之后的条目分为两段（`planStepGroups` 在段尾强制断段），所以不会把摘要里的步骤和锚点后的步骤并成一段。结束的轮次一律传 `running = false`，不会出现假的「进行中」脉冲。分段 id 仍取首个步骤的 id，运行中展开的分段结束后仍是同一个组——DOM 用例验证了「结束前后都保持展开、可再收起」。摘要是单一段步骤时跳过多余内嵌的规则也保留了。

`AgentTurn.svelte` 没有改动，且它只按 `plan.groups` 是否存在渲染，不依赖「结束轮次没有分组」的旧假设，因此这次改动不需要渲染层配合。

## 5. 我认为存在、但不该在本 PR 修的问题

以下四项我都不建议作为合入条件。前两项同源。

### 5.1 用空数组表示「这一段不参与分组」

`[事实]` 摘要是单一段步骤时，代码写成 `planStepGroups([onlySteps ? [] : traced, afterAnchor], false)`——`[]` 表达的不是「一组空条目」，而是「摘要这一段不要分组」，读者要先反推 `onlySteps` 的意图才能读懂这一行。

`[意见]` 这更像接口设计问题而不是格式问题：「单段不嵌套」这条规则住在调用点，通过传空数组来编码，而不是让分组函数或一个具名参数承载。

`[意见]` 但代价只落在读代码的人身上，行为零影响，而且只有这一个调用方、有测试盯着。为它再走一轮复审不划算；如果 `#27`（工具结果图片，见第 7 节）反正要改这段，可以在那时顺手换成具名结构。

`[把握]` 高——这是代码事实加一个可争议的价值判断，不是推理。

### 5.2 摘要内的分段会跨过结构性条目

`[事实]` 摘要内用于分组的条目是「折叠范围再按 `collapsedItemIds` 过滤」得到的列表，而折叠集合本身就排除了 `compaction`（上下文压缩记录）、`branchControl`（分支切换控制）这类结构性条目。分组函数因此看不到它们，两侧的步骤在它眼里相邻，会被并成一段；渲染时结构条目仍在原位置显示，于是可能出现一个折叠的 `2 steps` 行，其中一个步骤在压缩块之上、另一个在之下。

`[事实]` `.dev/docs/design/ui-spec.md` 写的规则是「结构性标记是分段边界」。

`[事实]` 这个排列不是纯假想：`ConversationProjection.#applyLiveCompaction` 在压缩结束时把压缩项交给 `ConversationItemStore.placeCompaction({ turnId: this.#activeTurnId, ... })`，而 `#publishOwnedAnnotation` 在没有既有位置时把条目 `splice` 到该轮 `items` 的**末尾**。也就是说，轮次运行中发生自动压缩，压缩项会落在当前已有的步骤之后；若这轮之后还有步骤，它就站在两段步骤中间。`apps/vscode/test/unit/collapseTurnTrace.test.ts` 里已有的用例也构造了轮次内的压缩项。

`[未知]` 我没有在实际会话里观察到这种排列，频率未知。

`[意见]` 这是「折叠后的分组和展开后的内容顺序对不上」的观感问题，与两个设置的语义无关。它是 main 上已有的写法（`ca5140e` 同样先过滤再分组），本 PR 没有引入也没有扩大，因此不该在这里修。

`[意见]` 如果要修，正确做法是把摘要区间的**原始条目序列**交给分组函数（它本来就会在结构条目处断段），而不是先过滤再分组。

### 5.3 `onlySteps` 的条件比文档承诺宽

`[事实]` 文档写「摘要里只有一段连续步骤时，展开后直接显示各条目」；代码的条件是「折叠集合里每一项都是工具或思考」。

`[意见]` 如果结构条目把折叠集合里的步骤切成两段，条件仍成立，摘要内就完全不分组——用户看到的是平铺的步骤，而按 `ui-spec.md` 的边界规则这里应该有两条 `N steps`。这一格比 5.2 温和：只是少折了一层，不会错位或重复。

`[意见]` 它和 5.2 必须一起判断——两者都来自「摘要内分组的数据源是过滤后的列表」。单独修 5.3 没有意义。

### 5.4 锚点找不到时会静默退化成「整轮」

`[事实]` 计算锚点之后的条目时用 `turn.items.findIndex(...)`，找不到返回 -1，`slice(-1 + 1)` 即 `slice(0)`，结果是整轮条目被当作「锚点之后」，摘要里的步骤被第二次喂进分段。失败形态是**静默给出位置错误的分组**，不是抛异常。

`[事实]` 锚点 id 来自同一份 `turn.items`（`planTurnTrace` 直接取 `turn.items[anchorIndex]`），所以这个分支实际不可达。

`[意见]` 不值得为它加判断或抛错：项目规则是不为内部不可达状态加防御，加了等于为不可能发生的状态增加代码、测试和维护负担。知道它的失败形态是「静默错结果」而不是「崩溃」就足够。

## 6. 对 `ace11f2`（复审表格之外那一格）的立场

`[事实]` 这个提交让「锚点之后、即最终回复之后仍有步骤」的情况也按 `collapseRunningTurnTrace` 分组。典型场景：中间回复之后正在调用工具时点了停止，轮次被锚定在那条中间回复上，工具步骤位于摘要下方。改动前这些步骤无论设置如何都平铺。

`[意见]` 我认为应当保留。理由是它修的是同一类跳变：默认设置（两项都开）下，运行中的 `N steps` 会在停止瞬间展开成工具列表，而「结束后不再跳变」正是这个 PR 原本的目标。保留之后，「该设置在所有位置生效」这句话才没有例外，也不需要为用户新增任何解释。

`[意见]` 它还带来一个预期内的表现：这种情况下会同时看到「Worked 摘要」和摘要下方另一个 `N steps` 行，因为摘要只统计锚点之前的内容。DOM 用例已覆盖，我认为可接受。

`[意见]` 如果维护者判定范围超界，去掉这个提交即可：`a1b0e87`（复审要求的改动）单独也是自洽的，不需要连带修改。

`[待维护者决定]` 保留还是去掉 `ace11f2`。

## 7. 与 #27 的相互作用

`[事实]` #27（工具结果图片）仍处挂起状态。它计划让带图工具卡片避开步骤分组与 Worked 摘要，同样改 `collapseTurnTrace.ts`。本 PR 把 `planStepGroups` 的入参从一个条目数组改成「若干区段」，段与段之间强制断段。

`[意见]` 这不阻塞本 PR；但 #27 恢复时必须按区段处理，不要退回单数组，否则它会与本次语义悄悄冲突。合并顺序上先落 #44，会让 #27 多一次适配。

## 8. 我没有验证的部分

- 没有在真实 VS Code 窗口里操作，也没有运行 Desktop；交互结论全部来自渲染真实 `AgentTurn` 组件的 DOM 测试。
- 没有跑 `apps/pi-client` 的测试套件。本 PR 在 `apps/pi-client` 里只改了注释与设置定义的说明文字，我跑的是 `apps/vscode` 的全量测试。
- 没有执行作者声称的整链 `node scripts/check.mjs --scope vscode`（含版本策略、构建、bundle 体积预算）；我单独跑的是 vitest、两个测试文件的 eslint、生成文件的 `--check`。
- 第 5.2 节的排列在真实会话中的出现频率：未知（机制可达，已在上文给出代码路径）。

## 9. 后续会话怎么用这份文件

- 不要把这里任何 `[意见]` 当成立项事实转述给作者或写进 PLAN；`PLAN.md` 的 I5 状态应另行回写。
- 若决定 approve：本条无待办，进度写回 `PLAN.md` 即可。
- 若决定为 5.2 / 5.3 开 issue：根因写成「摘要内分组的数据源是过滤后的列表」，把「组跨结构条目」和「单段判定过宽」作为同一根因的两种表现，不要拆成两个独立缺陷。
