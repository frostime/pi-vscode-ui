# merge-0.17.1 总入口

> 本文是本 change 的第一入口。候选状态入口是 [README.md](README.md)，推进计划是 [merge-0.17.1.PLAN.md](merge-0.17.1.PLAN.md)。
> 最近整合：2026-11-27，整合对象为 v0.17.0 发布后的全部会话与提交。

## 一、全局导览

**我们在做什么。** FrostPi 是 Pi（`pi-coding-agent`）的 VS Code 扩展与 Desktop 应用。2026-11-25 发布 0.17.0（`v0.17.0` = `69af21e`）之后，维护者决定用一个小补丁版本 0.17.1 收拢当时积压的外部 PR 与 issue：先在 `.dev/changes/merge-0.17.1/` 建候选集，逐项审查、与作者沟通、合入本地 `quasi-main`，最后统一发布。验收标准是：候选表中每项要么带着验证记录合入，要么带着审查材料移入 `.dev/pending/`；产品改动都有 `pnpm check:vscode`（涉及共享端或 Desktop 时加 Desktop typecheck）和对应行为验证。

**为什么是现在这样。** 批次初期的候选范围比现在大，中途经历了三轮收敛。第一轮，逐项审查发现 #21（文件搜索索引）把无状态模块改成了常驻缓存模块，量级超出补丁版本，移入 pending。第二轮，整批 PR 逐个过审后按维护者决策分流：#48/#50/#51/#31（经作者更新）合入，#22（issue）由维护者拍板纳入并在本 change 内自行实现；#27/#28/#29/#44/#45/#49 与 #21 一起归入 `.dev/pending/`。第三轮，#22 的设计经独立审查推翻了「移除 Project 时批量弹 N+1 次确认」的首版方案，改为「Project 下仍有会话时禁止移除」，实现落在独立分支 `feat/session-close-confirmation` 后合入。此外贯穿全批的两个前提：仓库 CI 只剩手动触发，「CI 绿」不作为合入证据；外部 PR 反馈只写本地草稿给维护者过目，不经授权不发布、不推送。

**当前在哪、从哪接手。** 本地 `quasi-main` @ `80ea825`，领先 `origin/quasi-main` 21 个提交，未推送。已合入：Pi 1.6.1 兼容修复（`f2d3243`）、#48（`e8a456e`）、#50（`6c6a490`）、#51（`9e2c0ef`）、#31（`a285e01`）、#22（`80ea825`）；CHANGELOG 的 Unreleased 段已含全部条目。剩余三件事，按 [PLAN](merge-0.17.1.PLAN.md) 的 Current Phase 执行：① #20（链接路由）的真实 VS Code 验证专项，见 [review/pr-20-29.md](review/pr-20-29.md)；② 向已审查但不合入的 #29、#44 发出作者反馈，草稿见 [feedback/](feedback/)，待维护者过目授权；③ 推送与 0.17.1 发布，需维护者另行授权，按 [.dev/docs/release.md](../../docs/release.md) 复核。#22 已实现并合入，VS Code 部分由维护者 F5 人工验证（2026-11-27，具名确认接受／取消通过，结果见 [issue-22.TARGET-SPEC.md](issue-22.TARGET-SPEC.md)），仅剩 Desktop 系统弹窗冒烟未做；GitHub issue #22 仍开着，因为 Ctrl+F 会话检索未实现、属后续功能。新会话第一步：读 [README.md](README.md) 的候选集和 [PLAN](merge-0.17.1.PLAN.md) 的 Current Phase，然后从上述①②③中按维护者指令推进。

## 二、维护者拍板的核心要求

以下均为跨会话讨论中维护者明确做出的决定，附出处会话；执行与本批相关工作时必须遵守。

1. **批次定位是收口，不是清空开放 PR。** 在会话 3 收尾阶段，维护者说「如果不是很重要，不处理，直接合并也行」；本批不再为低影响问题要求作者修改或阻塞合并（例：#31 补全菜单短窗口误发送、#50 测试夹具的简化，均按原样合入）。[`session 01a21b2a`]
2. **对外反馈必须先草稿后授权。** 会话 3 中 Agent 准备直接写 GitHub 评论时被叫停（「你不要擅自写草稿发布！」），随后明确流程：「你写草稿，写到 change 单元下，给我看一眼」。#31/#32 的正式回复由维护者亲自发出。推送、发布、发标签均需单独授权。[session 01a21b2a]
3. **统一目标解析 + 破坏性操作具名确认。** 对 #22，维护者要求「统一做法，不要不同地方不同做法」，并且「Close / Delete 等带有破坏性的，加一个 VS Code 的 Confirm，明确告知你要 \<action\> Session \<Title\>」。这成为 #22 的最终范围。[session 01a21b2a]
4. **#20 后续单独处理。** 链接行为方向已定（路由只由 FrostPi 处理、确认交给 VS Code 原生对话框、保留右键复制），但维护者要求「这个记录，后续单独处理」，不并入批次收尾；见 [review/pr-20-29.md](review/pr-20-29.md)。[session 01a21b2a]
5. **Markdown 图片能力保留（约束 #29 复查）。** 维护者自述会在对话中嵌入 `![](...)`，因此 #29 把本地和远程 Markdown 图一律变占位符的做法被一票否决；`read` 工具返回的图片显示能力（属于 #27）则值得保留。复查 #29 时这是产品约束。[session 01a21794]
6. **#44 的折叠分工讨论本批只记录不推进。** 维护者倾向的新模型（Focus View 管连续步骤折叠、与阶段无关；Worked 摘要管只留最后回复；改名单独排期）已写入 [`.dev/pending/pr#44_turn-trace-folding_261126.md`](../../pending/pr#44_turn-trace-folding_261126.md)，重新激活时从该文件接手。[session 01a21794]
7. **阶段性产物按去向归档。** 已审查但暂缓的 PR 移入 `.dev/pending/`（维护者建立该目录并要求把「显然不可能在本版处理」的事项放进去）；跨 PR 冲突备忘留在 `.dev/issues/open-pr-conflicts.md`。[session 01a21b2a]

## 三、会话黑箱索引（v0.17.0 发布后）

以下会话已完成使命，结论均已落入本 change 的活跃文档；需要原始依据时再按指针开箱。

| 会话 | 时间（本地） | 路径与终点 | 检索关键词 | 承接与产出 |
|---|---|---|---|---|
| 评估PR与0.17.1周边改动 | 11-25 21:51 → 23:26 | `C:/Users/EEG/.pi/agent/sessions/--h--SrcCode-playground-FrostPi--/2026-11-25T13-51-00-851Z_01a212f9-58f2-7713-a4d8-8d7df65cae97.jsonl`，主干 leaf `895763d6` | `candidate set`、`#21 审查`、`体量` | 承接 0.17.0 发布后的空档。创建本 change 的 tracker（README 候选集），标注各 PR 体量与冲突备忘（`.dev/issues/open-pr-conflicts.md`），提交 `aed2f7e`；完成 #21 首轮审查（Changes required）。 |
| Pi1.6.1破坏性变更对FrostPi影响核查 | 11-26 19:23 → 11-27 11:58 | 同目录 `2026-11-26T11-19-19-045Z_01a21794-d304-705d-b421-dbdb90dddf3e.jsonl`，主干 leaf `8eb04218`；旁支 leaf `f96bddf0` 仅为一问一答（curl+hunk 看远端 diff 命令），已被 `/tree` 弃用，无决策内容 | `BREAKING CHANGE`、`openExternal 确认`、`Worked 摘要`、`全部讨论汇总` | 承接会话 1 的候选集。核查 Pi 1.6.1 唯一破坏性变更并落地 `f2d3243`（键存在性判断 + 就地注释）；逐项过审 #21/#44/#20/#29/#22/#31/#32 并写入 review/；扫描新 PR 纳入 #48/#50/#51；结尾产出「全部讨论汇总」（entry `3d981c1a`）。该汇总的已知遗漏（#44 提案细节、#29 图片归属）由下一会话修正。 |
| 核对会话记录与PRdiff意见 | 11-27 12:09 → 11-28 00:35 | 同目录 `2026-11-27T04-01-52-894Z_01a21b2a-b2fd-7662-b4b1-eae6662a3ac9.jsonl`，主干 leaf `782ddf38` | `核对会话记录`、`收口`、`Close Session`、`handover` | 承接会话 2 的汇总。核对原始会话与实际 diff 后修正遗漏；建立 `.dev/pending/` 并迁入 7 个暂缓项（`124b200`）；按维护者指示用 PLAN 形式重写推进计划；合入 #48/#50/#51/#31；实施并合入 #22（独立分支 `feat/session-close-confirmation` @ `b641c25`，合并提交 `80ea825`，文档检查点 `4fc5b23`）；写下又消费了 handover 交接文档（已删除）。结尾回答了 `.worktrees/261127_pr31-enter-completion` 残留目录可删。 |

当前整合会话（consolidate）：核对上述三个会话、Git 区间 `v0.17.0..80ea825` 与全部活跃文档后清理过期材料，产出本文件。

## 四、活跃文档导航

| 文档 | 内容与阅读时机 |
|---|---|
| [README.md](README.md) | 候选集总表：每项 PR/issue 的当前状态与合入前检查。接手任何 PR 相关工作先读这里。 |
| [merge-0.17.1.PLAN.md](merge-0.17.1.PLAN.md) | 推进顺序、当前阶段（`<< CURRENT`）与 I1–I4 各项验证记录。判断「下一步做什么、差什么证据」时读。 |
| [issue-22.TARGET-SPEC.md](issue-22.TARGET-SPEC.md) | #22 的最终范围、行为约束与实现结果。改 Close/Delete/Project 移除相关代码前必读。 |
| [review/pr-20-29.md](review/pr-20-29.md) | #20 专项的唯一接手材料：已定链接行为、图片约束与「合入前验证」清单。其余审查过程记录已退役，原文在 Git 历史可查。 |
| [`.dev/pending/`](../../pending/README.md) | 7 个暂缓 PR/issue 的专项记录，每个文件自带「重新评估前」条件。重新激活任一暂缓项时读对应文件。 |

## 五、下一步行动

1. **#20 真实 VS Code 验证专项**（维护者启动时）：按 [review/pr-20-29.md](review/pr-20-29.md) 的「合入前验证」清单，在真实 VS Code 里验证侧栏与会话标签页的外链只打开一次、文件链接不滚顶、右键复制值正确；对最新 `quasi-main` 复查 CHANGELOG 冲突后合入。
2. **发出 #29 / #44 的作者反馈**（需维护者过目授权）：过目 [feedback/pr-29.md](feedback/pr-29.md) 与 [feedback/pr-44.md](feedback/pr-44.md)，确认后由维护者亲自发布到对应 PR；#44 若作者再更新，先对新 head 复查 diff 再回。发出后更新 pending 记录与 PLAN I5 状态。
3. **#22 收尾两小项**：可选的 Desktop 系统弹窗冒烟（Close 确认、「Project 下仍有会话时拒绝移除」，结果补记到 [issue-22.TARGET-SPEC.md](issue-22.TARGET-SPEC.md) 的实现结果段）；GitHub issue #22 的回复——Rename 与 Close 已在 0.17.1 落地，Ctrl+F 检索留作后续，是否回帖由维护者定。
4. **推送与发布**（需维护者授权）：`quasi-main` 领先远端多个提交；发布前按 [.dev/docs/release.md](../../docs/release.md) 复核最终范围，CHANGELOG Unreleased 段改为版本号。
