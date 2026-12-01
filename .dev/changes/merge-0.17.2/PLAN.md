# PLAN：merge-0.17.2

更新于 2026-12-02。`main` / `origin/main` 基线为 `b5b24e9`；#28、#44 及维护者补丁已推送，产品版本仍为 0.17.1，未发布 0.17.2。文档整理继续在 `quasi-main`，不改变产品源码。

## Mainline

- **已完成：#44 与 #28 评审、集成并同步 main。** 原始 PR 与维护者补丁经 `09abf45` 合入 `main`，之后的 `b5b24e9` 只更新记录。两项不再是待审任务，结果见下方「已完成」。
- **Phase 2：#26、#46 评审与合入** `<< CURRENT`
  - 目标：#26 的反馈已由维护者账号发布，新 head 待复审；#46 评审完成、需要修改，反馈或接管方式待定。以落定 #28/#44 后的 `main` 为基线协调修改并复审，通过后在 `quasi-main` 集成，再同步 `main`。
  - 出口门：#26、#46 均经 `review-code` 通过并合入 `main`，最终合并内容通过 `pnpm check`；若某项阻塞，由维护者明确决定是否移出本批。纳入待审范围不代表通过评审或授权合并。
- **Phase 3：发版 0.17.2。** 按 `.dev/docs/release.md` 执行版本设置、CHANGELOG、打包和发布检查，内容以实际落地为准。当前未授权发版。
- **Phase 4：挂起项与下一批。** 完成本批后再讨论 I3、I4，基于新 `main` 重新组合候选，不预排。

## Current Phase：#26 新 head 待复审，#46 待处理

### #46 对话与模型名可用宽度（已审查，需要修改）

- 维护者于 2026-12-01 确认纳入 0.17.2。已核对 [PR #46](https://github.com/frostime/pi-vscode-ui/pull/46) 仍为 OPEN，head 为 `324fabc9ccc7d5a2169f8b8aefc018603c6505a5`，目标分支为 `main`。
- 实际 diff 为 5 个文件、+10/−3：共享 `pickers.css`、VS Code Webview 的 `main.ts` 与新增 `styles.css`，以及 UI 指引和模型选择器 SPEC。已按 `review-code` 完成方向、正确性和可维护性审查，结论为 **Changes required**；详见 [pr46-review.md](pr46-review.md)。相对 `main @ b5b24e9` 可干净合并。
- 确认一处 Major：取消模型名称上限后，右侧操作组仍可收缩；280/330px、流式且有待发草稿时，长模型名会挤压发送/停止控件，280px 下 Stop 被窗口边缘裁切。main 的相同场景没有该回归。浏览器临时注入 `.composer-toolbar-right { flex-shrink: 0; }` 后窄栏复核通过；这是修复建议，没有修改产品源码。
- 验证为候选入口/CSS 在当前 main UI 上的独立构建，以及 Chrome 真实 ClientApp 配受控宿主消息的 60 组对照；另做 12 组最小修复实验。宽窗口填满、完整模型名、菜单和完整 ID 提示符合目标；Desktop 宽度覆盖隔离通过源码和受限共享组件检查，未运行其原生外壳或真实 Pi。截图已随评审报告保存在 change；未把作者自报检查或本次浏览器探针视为最终 `pnpm check`。
- 下一步由维护者决定反馈方式或是否接管修复。尚未向作者发布 #46 反馈，没有修改其分支、合并或推送授权。
- #26 的反馈和修改可独立推进，不要求等待 #46；最终合入两项后的组合内容仍需检查。不要将 #46 的小体量或作者自报验证等同于评审通过。

### #26 流式 token 数与速度（反馈已发布，新 head 待复审）

1. 已按 `review-code` 审查的旧 head 为 `8575bceb839e0c8fef102083c8eb38b765a06954`，基线为 `main @ b5b24e9`，当时结论为需要修改。2026-12-02 交接前刷新 GitHub，PR 仍为 OPEN，但 head 已变为 `c31efe3fc4ed009244da993ebd9cae7931d93058`；新提交标题为 `Keep response metrics compact and estimate throughout streaming`。本轮只核对了元数据，没有读取或验证新 diff，不能据标题认定 UI 或计数问题已修复。旧 head 相对该基线的 README / 投影测试冲突也须按新 head 重测。
2. 维护者确认的 UI 方向：左侧保留 Pi 扩展 status，FrostPi 指标放到右侧、Usage 左边；单行紧凑 badge 显示整数或 K 级速度，waiting 为 `---`。图标与数值紧邻并整体居中。点击后用与 Usage/Context 一致的窗格展示平均速度、输出 token 和耗时；`≈` 仅标记详情中的估算值。最终交互参考为 [pr26-response-metrics.PROTOTYPE.html](pr26-response-metrics.PROTOTYPE.html)，不是待移植的产品代码。
3. 在旧 head 确认一处计数 bug：正数初始 `usage.output` 会优先于字符估算，导致 Anthropic 合法事件序列下的计数停在初值，直到后续 usage 到达。证据为 Anthropic 官方流式示例、Pi v1.7.0 源码和构造 RPC 事件回放，不是真实账号线上日志。出处、修复建议和补测要求见 [pr26-feedback.DRAFT.md](pr26-feedback.DRAFT.md)。流式期间始终估算、完成后采用正式计数是建议方案，不预设作者的具体实现。
4. GitHub 已核实维护者账号 `frostime` 于 2026-12-01T23:08:36+08:00 [发布反馈](https://github.com/frostime/pi-vscode-ui/pull/26#issuecomment-7315415895)，并附上可下载的 HTML 原型和截图。该动作不是本 Agent 执行；本地 `pr26-feedback.DRAFT.md` 保留为原稿留档，已标注公开评论和附件链接，不要重复发布或上传。当前没有正式 GitHub review，也没有本地接管、修改贡献者分支、推送或合并授权。
5. 在旧 head `8575bce` 上运行的四个相关测试文件共 81 项通过，但未覆盖上述非零初值场景；另以事件回放确认计数缺陷、队列隔离、deferred 清理和首片段重放。待发气泡没有附带指标；当前改动没有新增队列机制，#30 恢复时仍须复核归属。原型已在 Chrome 检查播放、弹层、两位/三位/K 数值、280/360px 窄栏和大字号；这些不是产品真实模型 GUI 验证。
6. 下一步按 `review-code` 复审新 head `c31efe3`，核对公开反馈的落实、provider 初始 usage 场景、测试及相对当前 main 的冲突。不要再从准备首轮反馈开始。通过后才在 `quasi-main` 集成并重跑 `pnpm check`；接管、推送、打标签和发版仍需分别授权。

## 交接入口与操作安全

- 最新交接为 [handover/R2-continue-pr26-pr46.HANDOVER.md](handover/R2-continue-pr26-pr46.HANDOVER.md)。新会话先核对物理状态和 GitHub 更新，再继续 #26 复审及 #46 的后续决策；无需重读旧会话才能开展正常工作。
- 本轮曾因 Windows review worktree 的依赖 junction 未先解除，清理时误删主工作区文件及部分依赖。已从原 HEAD 恢复 tracked 文件，离线重装依赖，恢复后完整 `pnpm check` 通过，产品源码仍与 main 一致。该检查不是两项 PR 的集成验证。
- `tmp/pr26-review/leftover-checkout/` 是移到忽略目录的残留，交接前无跟随链接扫描发现仍有 3 个 reparse points。不要直接递归删除它，也不要删除仍带依赖 junction 的 worktree，以免再次沿 pnpm workspace 链接触及主工作区。当前没有额外 worktree；#46 验证采用只读 Vite 源码覆盖，未复用 junction 路线。其余 tmp 不在本轮清理范围。

## Issues

### I2 · #26 新 head 待复审，反馈已发布

- **Status:** needs-review；旧 head 的问题已反馈，新 head `c31efe3` 未评审。
- **待解决：** 对照公开评论和最终原型核查修改、计数回归测试及新基线冲突。公开评论及版本边界见上方 Current Phase。
- **完成判据：** 修改后正式评审通过、合入 `main` 且最终内容通过检查；或维护者决定移出本批并记录原因。

### I6 · #46 窄栏操作组收缩导致裁切

- **Status:** needs-revision；正式评审完成，尚未向作者反馈或执行修复。
- **待解决：** 在工具栏布局所有者处保护右侧操作组，让模型名按剩余空间截断，并补窄栏流式有草稿场景的验证。复现、截图和最小修复实验见 [pr46-review.md](pr46-review.md)。
- **完成判据：** 正式评审通过、必要修改完成、合入 `main` 且最终内容通过检查；或维护者决定移出本批并记录原因。

### I3 · #27 工具结果图片预算未定

- **Status:** needs-discussion；仍挂起，不阻塞 #26。
- **原因：** 粗筛中的 dataUrl 图片内联方案缺少足够的总预算约束，可能超过 Desktop 32 MiB 帧上限，阻断对话更新。预算数值和最终取图方案尚未决定。
- **后续：** 维护者先定范围/预算，再核对最新 PR。#27 还需适配已落地 #44 的多区段分组，并保留带图工具不进入步骤组和 Worked 的例外。详见 `PRE-REVIEW.md` 与 `.dev/pending/pr#27_tool-result-images_261125.md`。

### I4 · #19+#30 单一队列机制与收尾归属未定

- **Status:** needs-discussion；等待本批完成后再推进。
- **原因：** 两个 PR 对本地未提交消息各有一套实现。粗筛建议以 #30 的 `editable` 为唯一机制，再保留 #19 的压缩开始/结束入口和 steer 压缩窗口处理；这仍是待确认的方案，不是已定实现。
- **后续：** 维护者确认方案及由作者还是维护者收尾，再按新基线开工。需验证 Restore all 撤回、`/compact` 应答时点、压缩中扩展消息触发运行、abort/stop/失败丢弃。细节在 `PRE-REVIEW.md` 第 5、6 节。

## 已完成

### I1 · #28 新会话继承模型

- **Status:** done，已合入 `main`；计划随 0.17.2 发布。
- 原 head `c341889` 合并于 `7c65ca0`。维护者补丁 `46304b9` 限定宿主范围，`f49f614` 修复 RPC 失败语义，经 `c0c3d3b` 集成，再随 `09abf45` 同步到 `main`。
- 已定规则：VS Code 单根 workspace（含授权 worktree）支持继承，multi-root 的普通和标签页新建均跳过；Desktop 从选中 Project 的活动会话继承，不按注册 Project 总数禁用。显式参数、自定义启动、Resume 与非 Pi runtime 的既有行为保持不变。只在 Pi 明确拒绝模型时回退，超时则终止该次启动及其子进程，避免迟到切换。
- 契约和实现见 `apps/pi-client/src/host/session-lifecycle.SPEC.md`、`apps/pi-client/src/host/SessionRegistry.ts`、`apps/pi-client/src/core/sessions/SessionRuntime.ts` 和 `packages/pi-rpc/src/protocol/protocolErrors.ts`；对应回归测试已保留。
- 已[告知作者无需再改](https://github.com/frostime/pi-vscode-ui/pull/28#issuecomment-7306496780)。#38 后续合入时仍需核对 fork 的源模型选择与新建继承互不覆盖。

### I5 · #44 结束轮次的步骤折叠

- **Status:** done，已合入 `main`；计划随 0.17.2 发布。
- 保留完整 head `ace11f2`（包括停止后回复下方步骤保持分组），通过 `80892d7` 集成，再随 `09abf45` 同步到 `main`。两个设置各管步骤分组和 Worked 摘要，行为已落到代码、设置说明、UI SPEC 和测试。
- 既有的「摘要内分组丢失结构性分隔点」问题仍留待后续处理，维护者明确不阻塞 #44。备忘为 `.dev/backlog/pr44-summary-step-group-boundaries.md`；backlog 默认被 Git 忽略，该文件是本地备忘，已保留但未推送。

## 验证与版本状态

全量 `pnpm check` 在补丁提交 `f49f614` 和 `main` 合并点 `09abf45` 均通过，覆盖 lint、类型、测试、两产品 JS 构建和 bundle 预算。包测试分别为 RPC 45、provider usage 162、pi-client 468、VS Code 508 通过/1 跳过、Desktop 229；未运行真实 GUI/native 检查。独立复核未发现本次补丁的阻塞问题。

CHANGELOG、版本号和发布由维护者在 Phase 3 处理；不能把代码已进 `main` 视为 0.17.2 已发布。已完成的收尾文档和旧 pending 不再保留为活动入口，必要时可从 `b5b24e9` 或更早提交查询。
