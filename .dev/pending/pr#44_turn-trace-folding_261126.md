---
created: 2026-11-26
updated: 2026-12-01
source: https://github.com/frostime/pi-vscode-ui/pull/44
---

# PR #44：运行中和结束后的步骤折叠

- 初评对象（历史）：外部 PR #44 `Keep a finished turn's step runs folded when the Worked summary is off`
- 初评分支 / head：`contrib/fold-finished-runs`，`ca5140e`
- 初评体量：9 files，+47/−11。产品代码只改 `collapseTurnTrace.ts` 的一个分支判断，其余为注释、文档、设置说明、生成文件和测试
- 记录：2026-11-26 初评；2026-11-29 按维护者决定改为请求修改

## 结论

**状态：作者返工后的 `ace11f2` 已复审通过，保留完整 head，经 `80892d7` 集成、`09abf45` 合入 `main`，计划随 0.17.2 发布；全量检查通过。** 当前结论见 `.dev/changes/merge-0.17.2/PLAN.md` 的 I5。以下保留的是 `ca5140e` 的历史初评和 2026-11-29 [修改要求](https://github.com/frostime/pi-vscode-ui/pull/44#issuecomment-7257468440)，不再是待办；其中 CHANGELOG 由维护者发版时处理。

## 决定

- `collapseRunningTurnTrace` 控制连续工具调用和思考步骤是否分组，运行中、结束后以及展开的 Worked 内部都适用；回复仍是分组边界，不并入步骤分组。
- `collapseTurnTrace` 只控制轮次结束后是否把最终回复之前的内容收进外层 Worked 摘要。
- 保留现有优化：Worked 内部只有一段连续步骤时，展开后直接显示各条目，不再套一层重复的 `2 steps`。
- 配置键名不变，不要求迁移设置或修改命令标题，不为旧名称新增用户可见解释；只在 `collapseTurnTrace.ts` 的代码注释中说明两个设置的作用范围。
- 暂不提出无回复占位符、错误报告相关的新要求。

## 这个 PR 改了什么（事实）

`planTurnItems` 中一个分支：

```
结束的轮次如果没有摘要（collapseTurnTrace 关闭，或没有可折叠的内容）
  过去：groups = null            → 平铺
  现在：Focus View 开启 → 沿用运行期的分组（分段 id 仍是每组首个步骤，用户此前点开的分组保持展开）
```

生成 Worked 摘要时，代码仍无条件为摘要内部规划分组（只有折叠内容全是步骤时跳过）。因此 `collapseRunningTurnTrace=false`、`collapseTurnTrace=true` 时，展开摘要一般仍先看到 `2 steps` 等条目。这是要求补上的部分。

摘要开着不保证一定生成摘要：已正常结束但没有回复的轮次没有摘要锚点（`traceAnchorIndex` 对 `completed` 只认最终回复），Focus View 开启时，新分支同样折叠步骤。两个开关都关闭时仍平铺。

无摘要的结束分支本身符合要求：结束后在 `collapseRunningTurnTrace` 开启时保留分组，分段 id 与运行期一致，已展开的分组保持展开。剩余差异只在摘要内部。

PR 同步改了 `.dev/docs/design/ui-spec.md`、两份 README、`package.json` 设置说明、生成文件和 CHANGELOG，并为 planner 层与 DOM 层加了测试。DOM 测试验证运行中点开的分组结束后仍展开、可再折叠；planner 测试断言结束与运行中的分段 id 相同。

## 四种组合

A = `collapseRunningTurnTrace`，B = `collapseTurnTrace`。下表针对已结束且具备摘要条件的轮次；摘要内只有一段连续步骤时，两种设置下都直接显示各条目。

| A | B | quasi-main 现状 | 要求调整后 |
|---|---|---|---|
| 关 | 关 | 平铺 | 平铺 |
| 开 | 关 | 平铺（本 PR 改为折叠） | 折叠连续步骤，回复可见 |
| 关 | 开 | Worked；展开后仍分组 | Worked；展开后平铺（本 PR 缺失的一格） |
| 开 | 开 | Worked；展开后分组 | 同左 |

## 三处折叠位置的归属

| 位置 | quasi-main 现状由谁决定 | 要求调整后 |
|---|---|---|
| 运行中的正文 | `collapseRunningTurnTrace` | 同一个「折叠连续步骤」开关 |
| 展开的 Worked 内部 | 没有开关控制，总是分组 | 同一个「折叠连续步骤」开关 |
| 结束后无摘要的正文 | 没有开关控制，总是平铺 | 同一个「折叠连续步骤」开关（本 PR 的改动） |

## 复审要求

1. 摘要内部也按 `collapseRunningTurnTrace` 分组或平铺；重点核对 A=关、B=开时，展开 Worked 直接显示各工具、思考条目和中间回复。
2. 补齐两个设置四种组合的测试，覆盖展开摘要后的分组；保留运行中已展开的分组结束后仍展开的测试，以及只有一段步骤时不重复内嵌组的测试。
3. 在 CHANGELOG 记录这次行为调整。
4. 核对设置描述和生成文件与新规则一致，不留下摘要内部固定折叠的旧说明；不因此新增对旧键名的用户可见解释。

## 评审检查点

| 检查点 | 结果 | 依据 |
|---|---|---|
| 改动面只在折叠逻辑与其同步文档 | 通过 | `collapseTurnTrace.ts`、`ui-spec.md`、两份 README、`package.json` 描述及其生成文件、CHANGELOG、两处测试 |
| 分段 id 稳定性假设不被破坏 | 通过 | 分段 id 仍取首个步骤 id（`planStepGroups` 未改）；planner 测试断言运行中与已结束的分段 id 相同，DOM 测试断言运行中展开的分段结束后仍展开并可再折叠 |

## 核对到的事实

- 已结束轮次的分组用 `running = false` 计算，因此 `active` 为假、详情为「做了什么」的汇总，不会出现假的进行中状态。
- 折叠消费方 `AgentTurn.svelte` 只按 `plan.groups` 是否存在渲染，不依赖「已结束轮次没有分组」的旧假设。
- 设置描述与生成文件逐字一致，仓库内该生成文件只有一个。
- 测试夹具参数顺序正确：`session(collapseRunningTurnTrace, collapseTurnTrace)`，用例中 `session(true, false)` 确为「Focus View 开、摘要关」。
- 未核：PR 声称的 `node scripts/check.mjs --scope vscode`，评审未在本地检出执行。

## 键名与历史

| 时间 | 版本 / 提交 | 内容 |
|---|---|---|
| 2026-11-13 | `f12b5c7` | 结束的轮次改为按 run 折叠，不再收成一条摘要 |
| 2026-11-19 | `2e9760d` | 恢复 Worked 摘要，按 run 折叠只留给运行中的轮次；`focusView` 改名为 `collapseRunningTurnTrace`，摘要内部开始由 `planStepGroups` 分组，未接线到任一设置 |
| 2026-11-25 | 0.17.0 | 发布撤销按 run 折叠后的状态 |

`collapseRunningTurnTrace` 中的 “Running” 来自 2026-11-19 那次划分，只解释名称来源。维护者现已决定把该开关扩展到结束后和摘要内部，键名保留，作用范围以代码注释为准。

## 与工具图片的关系

[#27](pr%2327_tool-result-images_261125.md) 也改 `collapseTurnTrace.ts`。它让带图工具卡片避开步骤分组与 Worked 摘要，以便缩略图始终可见。分组规则变化后，需要明确是否保留这条例外，并一起验证折叠状态下的图片入口。
