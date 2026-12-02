# Usage 自动刷新：本地改动审查

审查日期：2026-12-02。维护者要求审查本地 worktree 的 usage 功能，通过后合入 quasi-main。源为 `feat/usage-auto-refresh @ ae4dea21ec474312233c81ac88c216928138bbbc`，基线为 `quasi-main/main @ 50c7776`；原 worktree 保持干净，未改写作者提交。

**结论：Ready to merge。** 未发现需要修改的缺陷或未决范围问题。已通过 `58f2053` 本地合入 quasi-main，文件树与受检集成候选 `0a04496` 完全一致。没有将这个新增功能同步到 main、推送或发版。

## 范围与 Stage 0

这是本地自编写改动，按 `review-code` 完成 Stage 0、`review-code-correctness` 和 `review-code-maintainability`，不重复挑战源提交/SPEC 明确的功能目标。另委托独立只读 reviewer；其线索由主 Agent 对照实际代码和验证复核。

声明与实际 delta 一致：首次打开 Usage 激活所选范围的后台刷新，关闭弹层保留状态和刷新任务，销毁界面结束生命周期。实际六文件 +277/−22，涉及两个共享 UI 组件、其 SPEC、三个 DOM 测试文件；无 Host、凭据引擎或依赖变化。

| Property Shift | 位置、前后变化与影响 |
| --- | --- |
| 状态与确定性 | SessionMetrics 增加 `usageStarted`；弹层关闭后不再销毁，保留选择/结果；新请求调度依赖时间。关闭不再意味着状态重置。 |
| 执行与并发 | ProviderUsagePanel 增加每次尝试完成后等待五分钟的 timeout。首次点击后，隐藏也会继续发现 Provider/请求所选范围；一个面板只保留一条活动请求链和一个待执行 timer。 |
| 持久化与生命周期 | 无磁盘/浏览器持久化；内存生命周期从弹层开关延长到已激活的 Metrics。销毁后停止，UI 重载需重新点击。 |
| 依赖与契约 | Panel 新增可选 `open` prop，默认 true；close 只隐藏，不再取消。已有 safe source/bridge/Host 查询边界不变，两产品共用实现。 |
| 失败语义 | 失败显式显示通用错误，之后等待完整间隔再尝试；没有立即重试、错误吞成成功或旧成功复活。 |
| 资源与规模 | 从手动请求变为每个已激活 presentation 独立轮询；总请求频率随已激活视图数量增长。不是全局 Host 服务，浏览器挂起可推迟调度。没有无界缓存/队列。 |
| 信任与权限 | 已有 Provider 查询能力由点击触发改为激活后自动重复；没有新增端点能力、凭据存储、OAuth 登录/刷新或子进程。浏览器仍只得到安全描述符/报告。 |

这些变化直接服务于用户编写的功能及更新后的 owning SPEC，没有额外责任扩张。改动可逆，无新公共持久化格式或单向门。

## Watchpoints：全部通过

- 激活前无请求；关闭后继续更新，重新打开保持所选范围、显示最新结果，不额外查询。
- 完成后才安排下一次，慢请求不重叠。失败也等待完整间隔；手动 Refresh 替换背景请求，迟到旧结果不覆盖当前视图。
- 只刷新当前 scope，包括 `all`。Provider 切换销毁旧面板/请求/定时器；不存在或凭据不可用时仅重新发现，恢复后正常查询。
- refresh 绕过既有缓存并先清除旧结果；缓存只保留成功结果，发现凭据来源变化/不可用时失效。保持现有 safe source 与 Host 取消路径，不让 UI 读取凭据。
- 隐藏 dialog 无 `open`，显式 `display: none`；键盘、外部 pointer 和 focus effect 均由可见状态约束。真实浏览器确认隐藏刷新不抢外部输入焦点、不消费 Escape；Provider picker、Response/Context 弹层交互正常。
- 定时器和取消同归 Panel 所有；原有 source per-mount cache 仍是唯一缓存所有者。没有新配置、重试层或分散的 begin/finish 协调。

## 集成冲突与验证

源分支基于旧 `1c8d071`，与 #26 公共指标样式有两处文字冲突。在独立 `test/usage-auto-refresh-review` 创建 `0a04496`，仅合并双方需求：SessionMetrics 保留 `metrics-trigger` class 和 ResponseMetrics，同时采用新激活逻辑；ProviderUsagePanel 同时保留 `metrics-popover` class、`{open}` 及隐藏样式。没有修改原功能算法。

- 四个定向 DOM 文件共 **57 项通过**。六条新增测试实际覆盖激活、隐藏刷新、复用状态、完整间隔、取消/迟到结果、scope/Provider 切换、失败恢复及凭据消失/恢复；既有测试的 close 语义修改与 owning SPEC 一致，不是掩盖未支持行为。
- **完整 `pnpm check`：1452 通过/1 跳过。** 包含 13 项工程脚本测试；RPC 45、provider usage 162、pi-client 478、VS Code 525 通过/1 跳过、Desktop 229。版本策略、lint、全产品类型、构建和 bundle 预算通过。仅保留既有 a11y warning 与构建 advisory。
- **Debug build 通过**：`FROSTPI_SOURCEMAP=1 pnpm build:vscode`，source maps 就绪。
- **真实 Chrome 八组检查通过**：Sidebar/Session Tab × 280/330/430/1280px。使用真实 ClientApp 与桥接源，合成 Host 回复；只手动释放五分钟 timeout，间隔数值由假时钟 DOM 测试验证。确认隐藏刷新/焦点/Escape/重开结果、picker、Response/Context 和弹层边界，无运行时异常。[280px 重新打开的最新结果](evidence/sidebar-280.png)为合成数据。

没有真实 Provider/凭据请求、原生 VS Code Extension Host、Desktop 原生 GUI 或打包验证；没有待用户执行的手动验收门槛。最新可复查材料在忽略目录 `tmp/usage-auto-refresh-review/`，包含 `targeted-dom.log`、`check.log`、`debug-build.log`、`browser-check.mjs`、`browser-results.json`；该目录不随 Git 同步。

当前仅 quasi-main 纳入此新功能，main 保留 `50c7776`，origin/main 保留 `b5b24e9`。后续同步 main、推送或确定发布批次由维护者决定。
