# PR #26：紧凑速度 badge 与计数修复复审

核对时间：2026-12-02。PR：[Show live response speed in a compact footer badge](https://github.com/frostime/pi-vscode-ui/pull/26)。审查 head：`2f6f0733a5d53629870c4071df5c07072f8a4094`（含底栏节流）；基线：`origin/main @ b5b24e918c912d19a7eb5c78ff081783c8bfa022`。完整复审 `345bbb5` 与新增节流的增量复审均通过，没有阻塞问题。维护者已 F5 验收原功能并明确授权合入 quasi-main，已通过本地 merge commit `bed874f` 纳入最新 head，随后通过 `002db65` 按授权同步本地 main，当前 checkout 为 `main`，`origin/main` 仍为 `b5b24e9`。没有修改贡献者代码、代发 #26 评论/review 或推送。

## 范围与结构判断

按 `review-code` 完成 Stage 0、`review-pr-value`、`review-code-correctness` 和 `review-code-maintainability`。方向已由维护者确认，复审以[公开反馈](https://github.com/frostime/pi-vscode-ui/pull/26#issuecomment-7315415895)与 `.dev/changes/merge-0.17.2/pr26-response-metrics.PROTOTYPE.html` 为准。另委托只读子 Agent 检查后端与契约；本报告中的结论已由主 Agent 对照源码、测试或回放复核，不直接采用子 Agent 的判断。

作者目标是紧凑展示单次模型回复的速度，并修复初始 usage 冻结计数的问题。最新实际 diff 为 18 个文件、+601/−74：投影新增回复计量与 `turn_start` 等待状态，共享视图传递数据，UI 新增 badge/详情并抽取三个指标弹层的公共样式；另调整 opening fragment 装配、更新测试、SPEC、三个 README 和图标 attribution 的生成路径。PR 已重基到当前 main。最新作者 head 已在测试分支经 `c0f60e2` 纳入、验证，再以 `bed874f` 合入 quasi-main；两提交文件树完全一致。

Stage 0 的七个轴：

| 轴 | 变化与需核对的假设 |
| --- | --- |
| 状态与确定性 | `ConversationProjection` 新增当前/上次回复的内存指标，含 `turn_start` 后尚无 assistant identity 的等待状态；耗时后备值依赖 `Date.now()`。 |
| 执行与并发 | `ResponseMetrics.svelte` 新增 250ms UI 时钟及打开弹层时的监听器；结束、切换 Session 和卸载必须清理。没有新增后端任务。 |
| 持久化与生命周期 | 无持久化变化。计量不写入 Pi 会话文件；分支切换/完整替换清空。 |
| 依赖与契约 | `SessionViewModel` 新增可选、可序列化的 `responseMetrics`，由共享投影产生；三个指标弹层共用样式。两产品消费同一实现，无新宿主接口或配置。图标采用内联 Lucide Gauge SVG，无新 npm 依赖；notice 生成器开始从 root notice 读取手写 attribution 段落。 |
| 失败语义 | 无主流程错误语义变化。失败、取消和 deferred 回复不保留活动计量，也不掩盖原有会话错误。 |
| 资源与规模 | 新增每次流式更新的内容计数与当前消息的 opening 索引集合；无跨请求无界缓存、队列或热路径 I/O。 |
| 信任与权限 | 无新文件写入、子进程、网络或凭据能力。 |

改动可逆，没有新公共配置或持久化格式。Stage 1 允许深入审查；公共样式提取服务于已确认的弹层一致性要求，没有发现无关功能扩张。

## 重点核对结果

- **初始正数 usage：通过。** 流式分支始终对已装配的 text、thinking、tool arguments 估算，不再优先使用中间 usage。新回归测试覆盖非零初值不变的场景。另用实际 `ConversationProjection` 构造两种 RPC 输入：累计 `message` 与当前 Pi 的 indexed delta-only 更新。两者均在 usage 一直为 `1` 时，随 400 → 4,000 个字符得到 100 → 1,000 个估算 tokens；完成后采用正式计数 `937` 和 `2500ms`，并去掉估算标记。
- **RPC 边界：通过。** 本地 Pi v1.7.0 的 `dist/modes/json-event.js` 在 `message_update` 序列化时保留 `usage` 与去掉 `partial` 的 `assistantMessageEvent`，不转发累计 `message`。本轮验证包含这条实际 wire 路径。
- **计时和生命周期：通过。** `turn_start` 先替换上一次测量并显示等待；首次 assistant 到达后采用 Pi 请求时间戳，保留真实请求等待而排除此前准备时间。等待状态可跨普通/恢复中的 steer delivery，失败、取消、process finalize 和分支替换清理。输出到达时即时刷新 UI 时间，不需等下一个 250ms tick，新增 DOM 测试覆盖该采样。流式不足一秒显示 `---`，完成后冻结；已检查/测试 retry、settled、Session 切换及迟到旧 identity 不覆盖新回复。另回放确认 deferred 清理、队列不携带计量，以及 opening fragment 重放不重复装配。没有把队列改造带入本 PR。
- **紧凑 UI：通过。** badge 位于 Usage 左边，waiting 为 `---`；正常整数，1K–10K 保留一位小数 K，10K 起整 K，均向下截断；badge 不含 `≈`。详情只显示标题/关闭按钮与 Average speed、Output tokens、Elapsed 三行，估算速度和数量含 `≈`，最终正式计数去掉。没有恢复额外状态副标题或分组标签。可见差异是作者将反馈原型中的闪电改为开口仪表盘图标；其选择仍可由维护者调整，不影响计量或交互正确性。
- **窄栏与交互：通过受控浏览器验证。** 280/330/430/1280px、Sidebar/Session Tab、waiting/streaming/completed/K-rate 共 32 组。长扩展 status 保持单行并让出空间，badge 和弹层在窗口内。每组检查 Escape 关闭及焦点返回；另检查外部焦点、Usage/Context 切换和清空计量。真实组件渲染的 [280px 流式截图](pr26-review-evidence/response-280.png) 使用合成数据，不是实际模型请求。
- **公共样式与所有权：通过。** Response/Usage/Context 使用同一公共指标样式，独立组件保留私有布局；计数/结束状态归投影，UI 只推导活动耗时与速度。共享 TypeScript/UI 检查和候选 Webview 构建通过，无需 Desktop 专有适配。
- **图标与 attribution：许可内容核对通过，生成器有非阻塞细节。** 用 GitHub API 核对 Lucide `icons/gauge.svg` 与上游 LICENSE；路径和 ISC 版权/许可与 PR 一致。root 与 VS Code notice 已含 attribution。生成器保留这段文本，行尾筛选问题见下节。

## 底栏节流增量复审与本地集成

维护者已[发布底栏速度跳变过频的建议](https://github.com/frostime/pi-vscode-ui/pull/26#issuecomment-7322086487)，并确认只需底栏 label 不频繁更新，详情面板可以实时刷新。作者以 `2f6f073` 修改 `ResponseMetrics.svelte` 和 `chatHostInputs.dom.test.ts`，相对 `345bbb5` 为两文件 +58/−2。

- 新增 `badgeRate`、采样请求时间和下次发布时间，仅由 UI 拥有显示快照；沿用现有时钟，没有新 timer、宿主接口、配置或后端状态。底栏 badge、title 和 aria-label 每秒最多发布一次；首个有效值、最终值和新请求重置立即发布。
- 详情继续使用实时 `rate`，没有改变 token 计量或速度公式。流式期间 badge 可滞后一秒、与详情不完全相同，符合维护者明确要求。完成后同步最终值。
- 已核对两个新增参数化测试：live badge/title/aria-label 保持不变，详情继续更新，时间门到达才发布下一值；正式/估算最终结果立即显示，时钟清理，新请求恢复 `---`。最新两个 DOM 文件共 41 项通过。
- `pnpm check` 在 `test/pr26-f5 @ c0f60e2` 全部通过：13 项工程脚本测试，五包 RPC 45、provider usage 162、pi-client 478、VS Code 519 通过/1 跳过、Desktop 229，总计 1446 通过/1 跳过；lint、全产品类型、两产品 JS 构建和 bundle 预算通过。`FROSTPI_SOURCEMAP=1 pnpm build:vscode` 也通过。
- 已按维护者授权通过 `bed874f` 本地合入 quasi-main，合并树与受检 `c0f60e2` 完全一致，未纳入 #46 的代码或补丁，未同步 main、推送或发版。最新日志在 `tmp/pr26-merge/targeted-dom.log`、`check.log`、`debug-build.log`。

下方 32 组浏览器布局、独立 RPC 回放和截图对应 `345bbb5`；节流增量的验证是最新回归/完整检查，不声称已重跑原生 GUI。

## Findings 与非阻塞建议

未发现 Major/Blocker 或未决范围问题。维护者授权合入后已完成本地 quasi-main 集成，下列 Minor 保留，不扩大本轮修改。

- **🔵 Minor：notice 生成器的行尾匹配。** `scripts/generate-notices.mjs:26` 的 Desktop theme 标题过滤固定要求 LF，但候选实际 root notice 使用 CRLF。隔离执行完整生成器（只替换 pnpm license 列表这个外部边界）确认：LF 输入正确排除该段，实际 CRLF 输入则把 Desktop theme 段也复制进 VS Code notice。Lucide 和其他必要 attribution 均保留，没有缺失许可，因此不阻塞合并。最小改进是先统一行尾或让标题匹配同时接受 CRLF。
- **可选测试建议：** `PiAssistantMessageAdapter.ts` 新增的非空 opening fragment → indexed start → 相同 delta 重放逻辑，本次独立回放已通过，但作者没有为该分支保留自动回归测试。可在现有 adapter 测试中补一条；不将它升级为合入阻塞。

相关项：#46 与本 PR 共享 Composer 附近的界面，最终组合仍需检查；#19/#30 的队列归属仍单独挂起。针对 open PR/issue 的 `metrics OR speed OR token` 搜索未发现直接竞争实现；#14 的侧问功能不是本 PR 的前置条件。

## 初次完整复审的验证与边界（345bbb5）

从精确 `345bbb5` 用 `git archive` 导出普通文件到忽略目录 `tmp/pr26-r3/source/`，复用主仓库已安装依赖的向上解析，没有创建依赖 junction、切换分支或修改产品文件。以下结果均在 `345bbb5` 重跑，不复用 `c31efe3` 的旧结果。

| 本轮实际执行 | 结果 |
| --- | --- |
| `ConversationProjection`、`PiAssistantMessageAdapter`、`SessionViewState` 三个测试文件 | 76 项通过 |
| `chatHostInputs.dom`、`providerUsagePanel.dom` 两个测试文件 | 39 项通过 |
| shared core/shared TypeScript 检查 | 通过，零诊断 |
| shared UI `svelte-check` | 0 errors；1 项既有 `ExtensionUiRequestCard.svelte` a11y warning，不在 diff 中 |
| 精确候选 VS Code Webview Vite build | 通过；保留工具的 chunk-size advisory，未据此认定产品 bundle gate 通过 |
| 新 head 的构造 RPC 回放 | 两种流式事件形式、final count、settle/reset、opening replay、队列隔离、deferred 清理通过 |
| Chrome 实际 ClientApp + 受控宿主 snapshot | 32 组布局/状态检查，零布局断言失败；弹层/键盘检查通过；无捕获到的运行时异常 |
| notice 生成器隔离执行 | 必要 attribution 保留；确认 CRLF 输入多带 Desktop theme 段的 Minor |

复审阶段的证据不包含原生 VS Code Extension Host、Desktop GUI、真实模型请求、重新打包或原生主题验收。浏览器截图使用默认暗色样式；浅色/高对比原生宿主未复验，新增样式沿用语义变量。作者自报的全量检查和打包结果不计入本轮证据。后续本地测试分支的完整 `pnpm check` 已通过，见下节；加入其他 PR 后仍须验证最终组合内容。

`345bbb5` 的本地运行材料在 `tmp/pr26-r3/`：`core-tests.log`、`dom-tests.log`、`core-typecheck.log`、`shared-typecheck.log`、`ui-typecheck.log`、`webview-build.log`、`probe.ts`、`replay.log`、`browser-check.mjs`、`browser-results.json`、`notices-probe.mjs` 和 `notices-results.json`。这些文件不随 Git 同步；本报告和保留截图已包含审查结论所需事实。

## 本地 F5 验收

原功能的 F5 测试分支从 `quasi-main @ a61e361` 创建，通过 merge commit `8658c74` 纳入精确 #26 `345bbb5`；当时产品源码与该候选一致，未纳入 #46。维护者已使用此版本 F5，确认行为正常，并提出底栏刷新频率的体验建议。

`pnpm check` 在 `8658c74` 全部通过：版本策略、lint、全产品类型检查、测试、两产品 JS 构建和 bundle 预算。五个包的测试分别为 RPC 45、provider usage 162、pi-client 478、VS Code 517 通过/1 跳过、Desktop 229；另有 13 项工程脚本测试通过。保留既有 ExtensionUiRequestCard a11y warning 和构建 advisory，没有错误。随后执行与 F5 prelaunch 相同的 `FROSTPI_SOURCEMAP=1 pnpm build:vscode`，成功产出调试 bundle/source maps。检查及构建后工作区干净；日志为 `tmp/pr26-f5/check.log` 和 `tmp/pr26-f5/debug-build.log`。

维护者已完成原功能手动验收；Agent 没有代为启动 GUI。后续如需复测，可在当前 quasi-main 按 F5 → **Run FrostPi Extension**，既有 `build:debug` prelaunch 会再次构建。以下是可复用的验收步骤，不是待决合入门槛：

1. 在调试窗口中用新建或 Temporary Session 发一条正常请求。等待时显示 `---`，输出后速度随内容变化；结束后数值稳定，provider 提供正式计数时详情去掉 `≈`。
2. 点击 Usage 左边的仪表盘 badge，确认 Average speed、Output tokens、Elapsed 三行可读。按 Escape 关闭，再检查 Usage/Context 弹层没有异常。
3. 缩窄侧栏至约 280px，确认指标保持单行、弹层不越界、输入框可用。
4. 在一次流式回复中按 Stop，确认计量清除；再次发送后正常从等待状态开始。

## 下一步

#26 已按授权合入本地 quasi-main，不重复发送其公开反馈。维护者随后明确授权 #46 的两处布局修复，#46 已通过 `1a66c5e` 本地合入 quasi-main；最终 #26 + #46 组合在 `474d673` 完整检查通过，菜单边界已修复。详见 `.dev/changes/merge-0.17.2/pr46-review.md`。本地 main 已按授权通过 `002db65` 同步，文件树与 quasi-main `da50209` 一致；推送仍需维护者授权。
