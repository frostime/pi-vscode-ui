# PLAN：merge-0.17.2

更新于 2026-12-02。`main` / `origin/main` 基线为 `b5b24e9`；#28、#44 及维护者补丁已推送，产品版本仍为 0.17.1，未发布 0.17.2。当前 checkout 为 `quasi-main`，已通过 `bed874f` 本地纳入最新 #26 `2f6f073`，尚未推送或同步 main。#46 及维护者补丁仅保留在 `fix/pr46-composer-width @ 1c8d071`，未带入本次合并。

## Mainline

- **已完成：#44 与 #28 评审、集成并同步 main。** 原始 PR 与维护者补丁经 `09abf45` 合入 `main`，之后的 `b5b24e9` 只更新记录。两项不再是待审任务，结果见下方「已完成」。
- **Phase 2：#26、#46 评审与合入** `<< CURRENT`
  - 目标：#26 最新 head `2f6f073` 已复审并获授权，本地合入 `quasi-main @ bed874f`；#46 主问题已在独立分支修复，Steer/Queue 菜单 Minor 待维护者选择是否一并修复。以落定 #28/#44 后的 `main` 为基线协调修改并复审，通过且获授权后在 `quasi-main` 集成，再同步 `main`。
  - 出口门：#26、#46 均经 `review-code` 通过并合入 `main`，最终合并内容通过 `pnpm check`；若某项阻塞，由维护者明确决定是否移出本批。纳入待审范围不代表通过评审或授权合并。
- **Phase 3：发版 0.17.2。** 按 `.dev/docs/release.md` 执行版本设置、CHANGELOG、打包和发布检查，内容以实际落地为准。当前未授权发版。
- **Phase 4：挂起项与下一批。** 完成本批后再讨论 I3、I4，基于新 `main` 重新组合候选，不预排。

## Current Phase：#26 已本地合入 quasi-main，#46 待菜单边界决策

### #46 对话与模型名可用宽度（已审查，需要修改）

- 维护者于 2026-12-01 确认纳入 0.17.2。已核对 [PR #46](https://github.com/frostime/pi-vscode-ui/pull/46) 仍为 OPEN，head 为 `324fabc9ccc7d5a2169f8b8aefc018603c6505a5`，目标分支为 `main`。
- 实际 diff 为 5 个文件、+10/−3：共享 `pickers.css`、VS Code Webview 的 `main.ts` 与新增 `styles.css`，以及 UI 指引和模型选择器 SPEC。已按 `review-code` 完成方向、正确性和可维护性审查，结论为 **Changes required**；详见 [pr46-review.md](pr46-review.md)。相对 `main @ b5b24e9` 可干净合并。
- 确认 Major：280/330px、流式且有草稿时，长模型名挤压右侧发送/停止控件。独立分支 `fix/pr46-composer-width` 用 `4a1d461` 纳入 PR，再以 `48a265b` 在共享 `composer.css` 加 `flex-shrink: 0`；主问题已解决，完整检查与调试构建通过。五包测试 1412 通过/1 跳过，另 13 项工程脚本测试通过。
- 600 组实际 ClientApp 合成宿主浏览器检查覆盖 main、未补丁候选、实际补丁、Desktop 宽度约束与 #26 合成；三个修复后构建/约束共 360 组主要布局断言通过。没有原生 Desktop 外壳或真实 Pi 验证。矩阵、截图和完整日志见报告与 `tmp/pr46-r2/`。
- 待决 Minor：一行补丁保护 Stop 后，280px 的 Steer/Queue 菜单左外框越界约 6px，选项和操作仍正常。维护者的接管条件是“仅需这一处且高把握则自行修复合入”，因此先等待其选择接受这个小边界或授权一起修复。`1c8d071` 保留补丁与审查记录，未合入 `quasi-main`/`main`、发布反馈或推送；实际合入后才在 PR 告知维护者补丁，不要求作者返工。
- #26 的反馈和修改可独立推进，不要求等待 #46；最终合入两项后的组合内容仍需检查。不要将 #46 的小体量或作者自报验证等同于评审通过。

### #26 流式 token 数与速度（已本地合入 quasi-main）

1. 完整复审 `345bbb5` 与增量复审 `2f6f0733a5d53629870c4071df5c07072f8a4094` 均通过；基线为 `origin/main @ b5b24e9`。维护者明确授权只将 #26 合入 `quasi-main`，已通过 `bed874f` 完成本地合并，保留作者全部提交。没有纳入 #46、同步 `main` 或推送。完整报告见 [pr26-rereview.md](pr26-rereview.md)。
2. 已落实公开反馈中的紧凑 UI：badge 位于 Usage 左边；waiting 为 `---`，整数/K 级速度向下截断，badge 不含 `≈`；详情保留标题/关闭按钮及平均速度、输出 token、耗时三行。作者将原型闪电换为开口仪表盘图标，供维护者判断外观。280/330/430/1280px、Sidebar/Session Tab、四种计量状态共 32 组实际 ClientApp 受控渲染检查通过，弹层和 Escape/焦点返回通过。`345bbb5` 的布局方向参考为 [pr26-response-metrics.PROTOTYPE.html](pr26-response-metrics.PROTOTYPE.html)；实测截图和版本边界见报告。
3. 非零初始 usage 冻结问题已修复并新增回归测试。完整复审 `345bbb5` 时独立回放累计 message 和当前 Pi 的 indexed delta-only 两种事件形式：usage 保持 `1`，正文 400 → 4,000 字符时估算为 100 → 1,000 tokens；结束采用正式 `937` 与 `2500ms`。新增的 `turn_start` 等待、steer delivery 保留、请求时间戳及输出到达采样回归测试通过；还验证了 queue 隔离、deferred 清理及 opening fragment 重放。Pi 仍拥有正式计数和会话文件，未新增队列机制。
4. 维护者已 F5 测试 `345bbb5`，确认行为正常，仅觉得底栏 speed 跳变频繁；维护者已[发布节流建议](https://github.com/frostime/pi-vscode-ui/pull/26#issuecomment-7322086487)。作者以 `2f6f073` 限制底栏 badge/title/aria-label 每秒最多刷新一次，首个有效值/完成结果立即发布；详情和底层计量保持实时。维护者明确接受仅底栏节流，不要求详情同步。新增两个参数化 DOM 回归覆盖此契约。
5. 最新候选本地合并点 `test/pr26-f5 @ c0f60e2` 的两个相关 DOM 文件共 41 项通过；完整 `pnpm check` 共 1446 项通过（含 13 项工程脚本测试）/1 跳过，调试构建通过。最终 `quasi-main @ bed874f` 的文件树与受检 `c0f60e2` 完全一致。日志在 `tmp/pr26-merge/`。32 组布局截图与独立 RPC 回放对应 `345bbb5`，未声称对新增节流提交重跑原生 GUI。既知 notice CRLF 和 opening replay 可选补测不阻塞合并。
6. 首轮[公开反馈](https://github.com/frostime/pi-vscode-ui/pull/26#issuecomment-7315415895)与节流建议均由维护者发布，不要重复发送。Agent 未发布评论/review、修改贡献者分支、推送或发版。下一步处理 #46 菜单边界；同步 main 与推送仍需授权。

## 交接入口与操作安全

- 接续交接 [handover/R2-continue-pr26-pr46.HANDOVER.md](handover/R2-continue-pr26-pr46.HANDOVER.md) 已读取；当前进度以本 PLAN 与 [pr26-rereview.md](pr26-rereview.md) 为准。#26 已本地合入 quasi-main；#46 菜单边界的处理仍待维护者决定，无需重读旧会话。
- #26 最新 `2f6f073` 的完整检查材料在 `tmp/pr26-merge/`；`tmp/pr26-r3/` 的源码快照/布局与回放仅对应较早 `345bbb5`，`tmp/pr26-r2/` 对应 `c31efe3`。验证没有新增 worktree 或依赖 junction。
- 本轮曾因 Windows review worktree 的依赖 junction 未先解除，清理时误删主工作区文件及部分依赖。已从原 HEAD 恢复 tracked 文件，离线重装依赖，当时恢复后完整 `pnpm check` 通过，恢复时产品源码与 main 一致。该检查不是两项 PR 的集成验证。
- `tmp/pr26-review/leftover-checkout/` 是移到忽略目录的残留，交接前无跟随链接扫描发现仍有 3 个 reparse points。不要直接递归删除它，也不要删除仍带依赖 junction 的 worktree，以免再次沿 pnpm workspace 链接触及主工作区。当前没有额外 worktree；#46 验证采用只读 Vite 源码覆盖，未复用 junction 路线。其余 tmp 不在本轮清理范围。

## Issues

### I2 · #26 已本地合入 quasi-main

- **Status:** integrated-quasi-main；最新 `2f6f073` 经 `bed874f` 纳入本地 quasi-main，完整检查通过，未推送或同步 main。
- **待解决：** 后续加入 #46 时检查最终组合；main 同步与推送仍需授权。公开评论及验证边界见上方 Current Phase 与 `pr26-rereview.md`。
- **完成判据：** 修改后正式评审通过、合入 `main` 且最终内容通过检查；或维护者决定移出本批并记录原因。

### I6 · #46 窄栏操作组收缩导致裁切

- **Status:** maintainer-fix-verified / awaiting-minor-decision；主问题已在独立 `fix/pr46-composer-width @ 48a265b` 解决且完整检查通过；未合入主线。
- **待解决：** 维护者选择接受 Steer/Queue 菜单左外框 6px 越界，或授权一起修复，然后对应验证并集成。复现、截图和检查见 [pr46-review.md](pr46-review.md)。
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
