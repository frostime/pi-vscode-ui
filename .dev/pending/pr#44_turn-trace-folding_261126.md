---
created: 2026-11-26
updated: 2026-11-27
source: https://github.com/frostime/pi-vscode-ui/pull/44
---

# PR #44：运行中和结束后的步骤折叠

- 对象：外部 PR #44 `Keep a finished turn's step runs folded when the Worked summary is off`
- 分支 / head：`contrib/fold-finished-runs`（评审基于 `gh pr diff` 展示的头提交内容）
- 体量：9 files，+47/−11（逻辑改动 3 行，其余为文档、设置描述、生成文件与测试）
- 记录日期：2026-11-26（第一版：代码审查；同日更新：整体评估两个折叠开关的分工）
- 采用 SKILL：`review-code-correctness`、`review-code-maintainability`

## 结论

**状态：移出 0.17.1，暂缓专项评审。** #44 解决的是轮次结束时连续步骤突然展开的问题，但也改变了 0.17.0 中 Focus View 只管运行中轮次的规则。当前 PR 只改了没有生成摘要的分支，未统一展开摘要后的行为。

维护者提出的方案是：Focus View 控制连续工具和思考步骤的折叠，运行中和结束后都适用；Worked 摘要决定是否在结束后收起最终回复之前的内容。重新评估时，先决定是否采用这套分工，并核对摘要内外、没有最终回复和工具带图的场景。设置键名迁移与无回复占位符分别评估。本记录未作最终取舍，未回复作者。

## 这个 PR 改了什么（事实）

`planTurnItems` 中一个分支：

```
结束的轮次如果没有摘要（摘要设置关闭，或这轮没有可锚定的回复前内容）
  过去：groups = null      → 平铺
  现在：Focus View 开启 → 沿用运行期的分组（分段 id 仍是每组首个步骤，用户此前点开的分组保持展开）
```

实际生成 **Worked** 摘要时，展开摘要内部的折叠行为不变。摘要开着不保证一定生成摘要：例如已正常结束但没有回复的轮次，Focus View 开启时，新分支也会折叠步骤。两个开关都关闭时仍平铺。

文档与测试同步做到了：`ui-spec.md`、两份 README、`package.json` 设置说明、生成文件、CHANGELOG 一致，仓内已无「两个设置相互独立，一个管运行、一个管结束」的旧说法；planner 层与 DOM 层都有新测试，DOM 测试验证了「运行中点开的分组结束后仍展开、可再折叠」。

## 历史（决定本 PR 的性质）

| 时间 | 版本 / 提交 | 内容 |
|---|---|---|
| 2026-07-20 | 0.6.0 | 首次出现「Worked 摘要」：结束轮次的工具、推理与中间回复收成一条摘要，最后回复前有 Reply 分隔 |
| 2026-11-13 | `f12b5c7` | 结束的轮次改为**按 run 折叠**，不再收成一条摘要 |
| 2026-11-19 | `2e9760d` | 撤销上一条：*"Only the last reply of a turn is the model's answer; the text between tool runs is mostly thinking out loud."* 同一提交把 `frostpi.conversation.focusView` 改名为 `collapseRunningTurnTrace`，理由写明 *"Per-run folding applies to running turns only, and the setting is named for what it does"* |
| 2026-11-25 | 0.17.0 | 发布的是撤销后的状态（两个提交都在 0.17.0 内，净效果为撤销） |

因此：`collapseRunningTurnTrace` 的「Running」是那次决定的产物，不是历史遗留的措辞问题；本 PR 等于重新打开这个问题，但只覆盖「没有摘要」这一种情形。

## 两处开关的四种组合

A = 折叠连续步骤（现名 `collapseRunningTurnTrace`），B = 只保留最终回复（现名 `collapseTurnTrace`）。下表针对已结束且具备摘要条件的轮次；无最终回复的情形见上文。

| A | B | 现状 | 按「折叠与阶段无关」的模型 |
|---|---|---|---|
| 关 | 关 | 平铺 | 平铺 |
| 开 | 关 | 平铺（本 PR 改为折叠） | 折叠连续步骤 + 回复可见 |
| 关 | 开 | 摘要行；**打开后仍折叠** | 摘要行；打开后**平铺** |
| 开 | 开 | 摘要行；打开后折叠 | 同左 |

第三行是需要额外改动的一格：摘要内部的折叠今天不受任何开关控制（0.6.0 起如此，`ui-spec` 有明文），本 PR 未涉及。

## 三处折叠位置的归属

| 位置 | 现状由谁决定 | 按新模型 |
|---|---|---|
| 运行中的正文 | Focus View | 同一个「折叠连续步骤」开关 |
| 打开的工作摘要内部 | 无人控制，总是折叠 | 同一个开关 |
| 结束后无摘要的正文 | 无人控制，总是平铺 | 同一个开关（本 PR 的改动） |

## 批次 watchpoints 检查

| watchpoint | 结果 | 依据 |
|---|---|---|
| 只核对 `collapseTurnTrace.ts` 与设置说明 | 通过 | 改动面正是该文件、`ui-spec.md`、两份 README、`package.json` 描述及其生成文件、两处测试 |
| 分段 id 稳定性假设不被破坏 | 通过 | 分段 id 仍取首个步骤 id（`planStepGroups` 未改）；planner 测试断言运行中与已结束的分段 id 相同，DOM 测试断言运行中展开的分段结束后仍展开并可再折叠 |

## 核对到的事实

- 已结束轮次的分组用 `running = false` 计算，因此 `active` 为假、详情为「做了什么」的汇总，不会出现假的进行中状态。
- 折叠消费方 `AgentTurn.svelte` 只按 `plan.groups` 是否存在渲染，不依赖「已结束轮次没有分组」的旧假设。
- 设置描述与生成文件逐字一致，仓库内该生成文件只有一个。
- 测试夹具参数顺序正确：`session(collapseRunningTurnTrace, collapseTurnTrace)`，用例中 `session(true, false)` 确为「Focus View 开、摘要关」。
- 未核：PR 声称的 `node scripts/check.mjs --scope vscode`（评审未切分支执行）。

## Minor 建议项

- **命名与作用面不一致**：命令标题 `FrostPi: Toggle Running-Turn Collapse (Focus View)` 与键名仍限定「运行中」，而按此 PR，设置也会影响结束且未生成摘要的轮次。命令标题是纯文案、不影响用户绑定，可先改；键名改动另议。
- **`collapseTurnTrace` 自身描述未更新**：关闭它过去等价于「已结束轮次平铺」，现在仅在另一个开关关闭时成立，读该键描述的用户拿不到这条信息。
- **函数注释首句精度**：`One setting per phase of a turn` 与第三条要点的跨阶段影响不一致。

## 待维护者决定

1. **是否覆盖 11/19 的决定**：结束轮次是否也应保持「连续步骤折叠」。选否则本 PR 应关闭或改为新增独立设置。
2. **摘要内部是否也听同一个开关**：建议听。这是本次整理唯一能减少规则的改动，未做则仍留下「摘要内另有规矩」。
3. **改名**（另排期）：
   - 名字候选应描述「连续步骤」，而非单指推理，如 `foldStepRuns` / `collapseStepRuns`；
   - 若保留旧键作为兼容入口，先定义显式设置、默认值和各作用域之间的优先级，再决定如何弃用旧键；
   - 共享层 `HostConfiguration` 只有 `get()`，没有 `inspect()`。VS Code 会给未声明 `default` 的布尔键补 `false`，因此不能靠省略默认值来区分「未设置」与「显式关闭」；
   - 不建议一次性改写用户的 `settings.json`（需处理 user / workspace / folder 三种作用域，并触发 Settings Sync）；
   - 落点约 12 处：`readConfiguration`、`configurationTypes`、`SessionRuntime`、`SessionViewState`、`sessionViewModel`、`AgentTurn.svelte`、`registerCommands`、Desktop `settingsPresentation`、`package.json`、两份 README、`ui-spec`、两个生成文件，另加测试。
   - 「Focus View」这一产品词是否保留需一并决定。
4. **无回复占位符**（独立项）：给没有最终回复的轮次造一个虚拟落点。要求：只存在于界面计划，不得进入会话数据或导出；不与摘要头的 Stopped / Failed 重复表达；明确它是否取代现有的 "Last step" 锚点。

## 与工具图片的关系

[#27](pr%2327_tool-result-images_261125.md) 也改 `collapseTurnTrace.ts`。它让带图工具卡片避开步骤分组与 Worked 摘要，以便缩略图始终可见。若采用 Worked 摘要只露出最终回复的规则，需要明确是否保留这条例外，并一起验证折叠状态下的图片入口。
