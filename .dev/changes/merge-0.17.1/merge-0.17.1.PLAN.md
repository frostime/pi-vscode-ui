# 0.17.1 合入计划

[批次表](README.md) 是候选状态的入口。本计划说明尚未具备合入条件的事项由谁推进、需要什么证据。#20 保留在候选表，后续按[链接专项记录](review/pr-20-29.md#合入前验证)单独处理，不作为当前阶段任务。[已暂缓的事项](../../pending/README.md) 不回到本批。

## Mainline

1. **候选分流与低风险合入（完成）**：`124b200` 归置暂缓项。#48（`e8a456e`）和 #50（`6c6a490`）已合入本地 `quasi-main`，验证通过。
2. **独立评审与取舍 `<< CURRENT`**：#51（I2，`9e2c0ef`）和 #31（I3，`a285e01`）已验证并合入本地 `quasi-main`。#22（I4）由维护者决定是否做。本阶段不要求所有候选都合入。
3. **合入与发布前复核**：只合入达到条件的项，不设固定顺序。每次按最新 `quasi-main` 和已评审的 PR head 复查冲突并记录验证结果。发版收口时，仍拿不到所需证据或上游更新的项保留记录，不为它们延长本批。

## Current Phase

**Now:** #31 已合入；本阶段只剩 #22 的 Close 命令待决定。#20 仍单独处理。

- 维护者决定 #22 是否纳入本版；未决定前不开始实现。
- **退出条件**：#22 确定做或不做，并将结论回填[批次表](README.md)。

## Issues

### I1 · #50：跨平台夹具是否保持测试语义

**状态：已合入（`6c6a490`）。** 该 PR 仅改测试夹具与配置。停止确认测试只走 `followUp`；夹具对 `steer` 的简化与额外的 `setThinkingLevel()` 往返不影响该场景的断言，维护者同意不为这两点要求修改。

Windows 本地 `pnpm check:vscode` 通过，Desktop 225 项测试和 typecheck 通过。非 Windows 结果由作者报告，未本地复跑。

### I2 · #51：停止与失败会不会互相掩盖

**状态：已合入（`9e2c0ef`）。** 同一组模拟输入在合入前后的实际投影代码上运行：Pi 把工具中断记为 `This operation was aborted` 时，#51 将实时和重开后的轮次从 Failed 改为 Stopped；未中断的普通 provider 错误仍显示原错误。

模拟的「provider 先失败、用户随后取消重试」中，实时可显示 Stopped，而仅含原错误的历史显示 Failed；两边保留原错误。维护者接受这个边界，不要求为标题一致新增处理。`pnpm check:vscode` 和 Desktop typecheck 通过。

### I3 · #31 / #32：默认键位不能改变

**状态：已合入（`a285e01`，PR head `6551889`）。** 维护者[回复 #32](https://github.com/frostime/pi-vscode-ui/issues/32#issuecomment-7216243058)并[向 #31 提出修改](https://github.com/frostime/pi-vscode-ui/pull/31#issuecomment-7216251871)。作者已将 `sendOnEnter` 默认改为 `false`，保留组合键并补齐提示、文档与测试。

自动化测试能在补全菜单刚出现的短窗口触发误发送，但维护者在 F5 实测未复现，决定不为此追加修改，按 PR 原实现合入。合入只解决 CHANGELOG 文本冲突；`pnpm check:vscode`、Desktop 设置测试 8 项及 Desktop typecheck 均通过。

### I4 · #22：是否在本版增加 Close 命令

**状态：待维护者决定。** Issue #22 中 Rename 已有，聊天搜索不在本批。剩下的 Close 是可选自研，不是本版发布前必须补齐的缺陷。

**推进条件：** 维护者明确纳入后，按 [#22 审查记录](review/issue-22.md)只实现可绑定的 VS Code 命令。目标会话沿用 Rename / Stop 的解析，实际关闭复用 `SessionRegistry.closeSession()`，保留既有确认与会话文件；不加默认键位或额外菜单入口。未决定或明确不纳入时，不动代码。
