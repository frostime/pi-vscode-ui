# PLAN：merge-0.17.2

更新于 2026-12-03。本轮 fetch 确认 `origin/main` 已为 `50c7776`，包含 #26、#46 及布局补丁；下方 12-02 集成记录中的“未推送”是当时状态。产品版本仍为 0.17.1。当前 checkout 为 quasi-main，受检基线为 `f2fe3d0`，包含通过 `58f2053` 纳入的 Usage 自动刷新；该功能尚未同步 main。#27 最新 `580955c` 已复审通过，并按维护者授权通过 `3ceb4e1` 合入 quasi-main；合并后除评审文档外的全部文件与受检 tree `bd1178d` 一致。本轮没有推送或发版。

## Mainline

- **已完成：#44 与 #28 评审、集成并同步 main。** 原始 PR 与维护者补丁经 `09abf45` 合入 `main`，之后的 `b5b24e9` 只更新记录。两项不再是待审任务，结果见下方「已完成」。
- **Phase 2：#26、#46 评审与合入** `<< CURRENT`
  - 目标：#26 最新 head `2f6f073` 已复审并获授权，本地合入 `quasi-main @ bed874f`；#46 两处维护者修复已获授权、验证通过，并经 `1a66c5e` 本地合入 quasi-main。以落定 #28/#44 后的 `main` 为基线协调修改并复审，通过且获授权后在 `quasi-main` 集成，再同步 `main`。
  - 出口门：#26、#46 均经 `review-code` 通过并合入 `main`，最终合并内容通过 `pnpm check`；若某项阻塞，由维护者明确决定是否移出本批。纳入待审范围不代表通过评审或授权合并。
- **Phase 3：发版 0.17.2。** 按 `.dev/docs/release.md` 执行版本设置、CHANGELOG、打包和发布检查，内容以实际落地为准。当前未授权发版。
- **Phase 4：挂起项与下一批。** I3（#27）已复审通过并合入 quasi-main，main 同步及发行批次待授权；I4 仍挂起，基于新 `main` 重新组合候选，不预排。维护者于 2026-12-02 明确 #21 不纳入 0.17.2；这不等同于关闭或拒绝该 PR。

## Current Phase：quasi-main 继续开发；#27 已本地合入

### 新增本地工作：Usage 自动刷新（已审查并合入 quasi-main）

维护者明确选择先继续开发，审查本地 `feat/usage-auto-refresh @ ae4dea2`，通过后合入。首次点击 Usage 后后台刷新所选范围，关闭保留状态/任务，销毁停止。已审查通过，经 `58f2053` 合入 quasi-main；与现有 #26/#46 的两个文字冲突仅合并双方行为。57 项定向 DOM、完整检查 1452 通过/1 跳过、debug 构建和八组真实浏览器检查通过。原 worktree 干净且未改写。详见 [独立审查](../usage-auto-refresh/REVIEW.md)。main 仍为 `50c7776`；该功能的 main 同步、推送和发布批次尚未决定。

### #46 对话与模型名可用宽度（已修复并同步本地 main）

- 维护者于 2026-12-01 确认纳入 0.17.2。已核对 [PR #46](https://github.com/frostime/pi-vscode-ui/pull/46) 仍为 OPEN，head 为 `324fabc9ccc7d5a2169f8b8aefc018603c6505a5`，目标分支为 `main`。
- 实际 diff 为 5 个文件、+10/−3：共享 `pickers.css`、VS Code Webview 的 `main.ts` 与新增 `styles.css`，以及 UI 指引和模型选择器 SPEC。已按 `review-code` 完成方向、正确性和可维护性审查；附加两处维护者修复后结论为 **Ready to merge**，已本地集成。详见 [pr46-review.md](pr46-review.md)。
- 确认 Major：280/330px、流式且有草稿时，长模型名挤压右侧发送/停止控件。独立分支 `fix/pr46-composer-width` 用 `4a1d461` 纳入 PR，再以 `48a265b` 在共享 `composer.css` 加 `flex-shrink: 0`；主问题已解决，完整检查与调试构建通过。五包测试 1412 通过/1 跳过，另 13 项工程脚本测试通过。
- 维护者明确授权一并修复菜单边界。`21b473e` 合入含 #26 最新节流的 quasi-main，产品无冲突；仅两份任务记录选取较新的 quasi-main 版本。`474d673` 将菜单宽度从 `min(245px, calc(100vw - 20px))` 调整为 `min(245px, calc(100vw - 50px))`，为尾部 Stop/间距预留 30px；280px 下菜单左边界从 -6px 变为 9px。
- 最新 480 组真实 ClientApp 合成宿主布局和 160 组菜单检查覆盖两端共享约束、两 surface、五宽度、13/16px、三状态和 reasoning 开/关；修复后全部通过，菜单修复前八组越界证明检查可捕获回归。模型/Queue/Stop 交互通过，无运行时异常。41 项相关 DOM 测试、完整 `pnpm check`（1446 通过/1 跳过）及 debug 构建通过。没有原生 Desktop 外壳、真实 Pi 或打包验证；证据在 `tmp/pr46-merge/`，关键截图随报告保留。
- 已通过 `1a66c5e` 本地合入 quasi-main，文件树与受检 `474d673` 一致，保留贡献者历史及两处补丁。已[告知作者](https://github.com/frostime/pi-vscode-ui/pull/46#issuecomment-7334331229)本地集成、两处修正及无需继续修改，明确 main 同步待进行；不要重复发送。后续已通过 `002db65` 同步本地 main；尚未推送，PR 仍 OPEN。
- #26 的反馈和修改可独立推进，不要求等待 #46；最终合入两项后的组合内容仍需检查。不要将 #46 的小体量或作者自报验证等同于评审通过。

### #26 流式 token 数与速度（已同步本地 main）

1. 完整复审 `345bbb5` 与增量复审 `2f6f0733a5d53629870c4071df5c07072f8a4094` 均通过；基线为 `origin/main @ b5b24e9`。维护者明确授权只将 #26 合入 `quasi-main`，已通过 `bed874f` 完成本地合并，保留作者全部提交。该次合并未带入 #46；随后两项经 `002db65` 同步本地 main，尚未推送。完整报告见 [pr26-rereview.md](pr26-rereview.md)。
2. 已落实公开反馈中的紧凑 UI：badge 位于 Usage 左边；waiting 为 `---`，整数/K 级速度向下截断，badge 不含 `≈`；详情保留标题/关闭按钮及平均速度、输出 token、耗时三行。作者将原型闪电换为开口仪表盘图标，供维护者判断外观。280/330/430/1280px、Sidebar/Session Tab、四种计量状态共 32 组实际 ClientApp 受控渲染检查通过，弹层和 Escape/焦点返回通过。`345bbb5` 的布局方向参考为 [pr26-response-metrics.PROTOTYPE.html](pr26-response-metrics.PROTOTYPE.html)；实测截图和版本边界见报告。
3. 非零初始 usage 冻结问题已修复并新增回归测试。完整复审 `345bbb5` 时独立回放累计 message 和当前 Pi 的 indexed delta-only 两种事件形式：usage 保持 `1`，正文 400 → 4,000 字符时估算为 100 → 1,000 tokens；结束采用正式 `937` 与 `2500ms`。新增的 `turn_start` 等待、steer delivery 保留、请求时间戳及输出到达采样回归测试通过；还验证了 queue 隔离、deferred 清理及 opening fragment 重放。Pi 仍拥有正式计数和会话文件，未新增队列机制。
4. 维护者已 F5 测试 `345bbb5`，确认行为正常，仅觉得底栏 speed 跳变频繁；维护者已[发布节流建议](https://github.com/frostime/pi-vscode-ui/pull/26#issuecomment-7322086487)。作者以 `2f6f073` 限制底栏 badge/title/aria-label 每秒最多刷新一次，首个有效值/完成结果立即发布；详情和底层计量保持实时。维护者明确接受仅底栏节流，不要求详情同步。新增两个参数化 DOM 回归覆盖此契约。
5. 最新候选本地合并点 `test/pr26-f5 @ c0f60e2` 的两个相关 DOM 文件共 41 项通过；完整 `pnpm check` 共 1446 项通过（含 13 项工程脚本测试）/1 跳过，调试构建通过。最终 `quasi-main @ bed874f` 的文件树与受检 `c0f60e2` 完全一致。日志在 `tmp/pr26-merge/`。32 组布局截图与独立 RPC 回放对应 `345bbb5`，未声称对新增节流提交重跑原生 GUI。既知 notice CRLF 和 opening replay 可选补测不阻塞合并。
6. 首轮[公开反馈](https://github.com/frostime/pi-vscode-ui/pull/26#issuecomment-7315415895)与节流建议均由维护者发布，不要重复发送。Agent 没有代发 #26 评论/review、修改贡献者分支、推送或发版；#46 的维护者告知见上节。#46 也已完成修复与本地集成；本地 main 已按授权同步；推送仍需授权。

## 交接入口与操作安全

- 接续交接 [handover/R2-continue-pr26-pr46.HANDOVER.md](handover/R2-continue-pr26-pr46.HANDOVER.md) 已读取；当前进度以本 PLAN 与 [pr26-rereview.md](pr26-rereview.md) 为准。#26、#46 均已本地合入 quasi-main，最终组合完整检查通过；无需重读旧会话。
- #26 最新 `2f6f073` 的完整检查材料在 `tmp/pr26-merge/`；`tmp/pr26-r3/` 的源码快照/布局与回放仅对应较早 `345bbb5`，`tmp/pr26-r2/` 对应 `c31efe3`。验证没有新增 worktree 或依赖 junction。
- 本轮曾因 Windows review worktree 的依赖 junction 未先解除，清理时误删主工作区文件及部分依赖。已从原 HEAD 恢复 tracked 文件，离线重装依赖，当时恢复后完整 `pnpm check` 通过，恢复时产品源码与 main 一致。该检查不是两项 PR 的集成验证。
- `tmp/pr26-review/leftover-checkout/` 是移到忽略目录的残留，交接前无跟随链接扫描发现仍有 3 个 reparse points。不要直接递归删除它，也不要删除仍带依赖 junction 的 worktree，以免再次沿 pnpm workspace 链接触及主工作区。当前没有额外 worktree；#46 验证采用只读 Vite 源码覆盖，未复用 junction 路线。其余 tmp 不在本轮清理范围。

## Issues

### I2 · #26 已同步本地 main

- **Status:** integrated-main-local / awaiting-push；最新 `2f6f073` 经 `bed874f` 纳入 quasi-main，再经 `002db65` 同步本地 main，完整组合检查通过，未推送。
- **待解决：** 远端推送授权；与 #46 的组合证据见 `474d673`。公开评论及验证边界见上方 Current Phase 与 `pr26-rereview.md`。
- **完成判据：** 修改后正式评审通过、合入 `main` 且最终内容通过检查；或维护者决定移出本批并记录原因。

### I6 · #46 窄栏操作组收缩导致裁切

- **Status:** integrated-main-local / awaiting-push；原始 `324fabc9`、操作组修复 `48a265b` 和菜单修复 `474d673` 经 `1a66c5e` 纳入 quasi-main，再经 `002db65` 同步本地 main，组合检查通过，已告知作者无需继续修改。
- **待解决：** 远端推送授权。复现、截图和组合检查见 [pr46-review.md](pr46-review.md)。
- **完成判据：** 正式评审通过、必要修改完成、合入 `main` 且最终内容通过检查；或维护者决定移出本批并记录原因。

### I3 · #27 工具结果图片按需查看（已合入 quasi-main）

- **Status:** integrated-quasi-main。最新 head `580955cbab269035ebd28abcf5ae336a7714e221` 已按 `review-code` 复审通过；维护者随后明确要求合并，已通过 `3ceb4e1` 以 `--no-ff` 纳入 quasi-main，保留作者全部提交。
- **已定需求：** 维护者已于 2026-12-02 [发布反馈](https://github.com/frostime/pi-vscode-ui/pull/27#issuecomment-7346739079)并附[按需查看原型](pr27-tool-images.PROPOSAL.html)。普通对话只传图片引用，卡片内 Images/Input/Output，逐张加载 Pi 记录图片，离开 Images 或折叠即释放前端资源，遵循 #44 普通分组与 Worked。不要再沿用旧 PRE-REVIEW 的预算待定或带图工具不折叠要求，也不要重复发布反馈。
- **复审结果：** 上述要求均落实，未发现阻塞项。与 quasi-main `f2fe3d0` 试合并无冲突，完整组合 tree `bd1178d` 在隔离副本上 `pnpm check` 通过：1474 项通过、1 跳过（含 13 项工程脚本测试），两产品 JS 构建和预算通过。生产 webview + 受控宿主的真实浏览器检查通过，覆盖 280/430/1280px、切图、标签、折叠、迟到响应、放大/Escape 和资源释放。没有真实 Pi、原生 Desktop GUI 或本轮打包验证。
- **合并验证与后续：** 实际合并无冲突，`3ceb4e1` 除 `.dev/` 评审记录外的全部文件与受检 tree `bd1178d` 一致，因此沿用该组合的完整检查及浏览器证据，没有重复运行相同源码的检查。main 同步、推送和发行批次尚未授权。完整范围、证据和边界见 [pr27-rereview.md](pr27-rereview.md)。
- **历史材料：** [旧实现 HTML](pr27-tool-images.PROTOTYPE.html)和[伪代码](pr27-tool-images.LOGIC.md)仅解释原始 `4fcbb39`，不是新 head 的实现或验收标准。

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

当前 #26 + #46 + 两处布局补丁的最终源码在 `474d673` 完整 `pnpm check` 通过（1446 测试通过/1 跳过，含 13 项工程脚本测试），debug 构建通过；quasi-main 合并点 `1a66c5e` 的文件树与它一致。本地 main 合并点 `002db65` 与 quasi-main `da50209` 文件树一致；后续记录提交只修改 `.dev/`。最新证据在 `tmp/pr46-merge/`，未运行原生 GUI 或打包。

全量 `pnpm check` 在补丁提交 `f49f614` 和 `main` 合并点 `09abf45` 均通过，覆盖 lint、类型、测试、两产品 JS 构建和 bundle 预算。包测试分别为 RPC 45、provider usage 162、pi-client 468、VS Code 508 通过/1 跳过、Desktop 229；未运行真实 GUI/native 检查。独立复核未发现本次补丁的阻塞问题。

CHANGELOG、版本号和发布由维护者在 Phase 3 处理；不能把代码已进 `main` 视为 0.17.2 已发布。已完成的收尾文档和旧 pending 不再保留为活动入口，必要时可从 `b5b24e9` 或更早提交查询。
