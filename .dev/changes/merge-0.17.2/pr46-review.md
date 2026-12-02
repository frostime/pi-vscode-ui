# PR #46：可用宽度与维护者布局修复

核对时间：2026-12-02。PR：[Use the available width for conversations and model names](https://github.com/frostime/pi-vscode-ui/pull/46)。作者 head 为 `324fabc9ccc7d5a2169f8b8aefc018603c6505a5`。结论为 **Ready to merge**；经维护者授权，两处附加修复已通过 `1a66c5e` 本地合入 `quasi-main`，包含最新 #26 `2f6f073` 的组合检查通过。随后已按授权通过 `002db65` 同步本地 main，文件树与 quasi-main `da50209` 一致，当前 checkout 为 main。`origin/main` 仍为 `b5b24e9`，未推送或发版。

## 范围与结构判断

按 `review-code` 完成 Stage 0、价值、正确性及可维护性审查，方向由维护者确认。作者的五文件 +10/−3 改动让 VS Code 对话、Composer 和支持面板填满可用宽度，并取消模型名称的固定截断上限。维护者保留作者全部提交，另修复右侧操作组收缩与窄栏菜单边界；最终相对原 quasi-main `211d38b` 为七文件 +13/−5。

Stage 0 的七个轴：

| 轴 | 变化 |
| --- | --- |
| 状态与确定性 | None；没有新运行时状态或时钟依赖。 |
| 执行与并发 | None；没有新任务、timer 或监听器。 |
| 持久化与生命周期 | None。 |
| 依赖与契约 | 展示契约变化：VS Code 内容从 960px 上限变为填满窗口；共享模型名从固定宽度上限变为占用相邻控件之外的空间。无新 API、配置或依赖。 |
| 失败语义 | None。 |
| 资源与规模 | None。 |
| 信任与权限 | None。 |

改动可逆。VS Code 的宽度覆盖仅由其 Webview 入口导入；Desktop 保留独立 960px 内容约束。共享布局修复位于 `composer.css` 与 `StreamingSendButton.svelte`，没有复制宿主样式或增加适配开关。

## 两处维护者修正

### 右侧发送/停止控件保持完整宽度

原始 PR 取消模型名上限后，`.composer-toolbar-right` 仍允许收缩。280/330px、长模型名、流式回复且有草稿时，split Send 与 Stop 同时出现，右侧组被压缩；280px 下 Stop 被裁切。

`48a265b` 在共享 `apps/pi-client/src/ui/styles/composer.css` 给 `.composer-toolbar-right` 增加 `flex-shrink: 0`。右侧操作组保持完整宽度，模型名称消费剩余空间并显示省略号。没有恢复固定名称上限。原问题的受控截图：[main](pr46-layout-evidence/main-280-streaming.png)、[原始 PR](pr46-layout-evidence/pr46-280-streaming.png)。

### Steer/Queue 菜单给尾部 Stop 预留空间

保护操作组后，Stop 恢复完整 27px，split Send 的右对齐菜单锚点左移。仅第一处修复时，280px 下原 245px 菜单为 `left: -6px, right: 239px`；选项仍可操作，但左外框被裁切。

维护者明确授权一起修复。`474d673` 将 `apps/pi-client/src/ui/features/composer/StreamingSendButton.svelte` 的菜单宽度改为 `min(245px, calc(100vw - 50px))`，在已有窗口边距之外给尾部 Stop 和 3px 间距多留 30px，并在源码说明原因。280px 下菜单宽 230px、左边界 9px，完整位于窗口内；宽窗口仍保持 245px。

实测对照：[仅操作组修复时的菜单](pr46-layout-evidence/fixed-280-menu.png)、[两处修复后的菜单](pr46-layout-evidence/final-280-menu.png)。没有未解决的菜单边界或其他阻塞项。

## Watchpoints 与非问题

- **宽度覆盖：通过。** `.frostpi-root` 的 `--content-max-width: 100%` 只在 VS Code 入口声明；所有 token 消费者均位于其子树，包括对话、Composer、SessionMetrics、widget、extension input、Question 和 annotation workspace。没有需要固定数值的 JS 消费者。
- **名称与相邻控件：通过。** 模型名使用剩余宽度，窄栏截断、宽栏完整展示；模型图标不收缩，title 保留 provider/full model ID。thinking、Send、Stop 不重叠，操作按钮保持完整宽度及点击区域。
- **Desktop 隔离：源码与受限共享 ClientApp 通过。** Desktop 不导入 VS Code 覆盖。保留 960px 约束的共享 UI 验证正常，不将它等同于 Desktop 原生外壳验证。
- **所有权与维护性：通过。** 宿主宽度归产品入口，共享工具栏和菜单各自拥有布局修正；没有新配置、兼容层或状态。既有重复 CSS 不在本轮清理范围。
- **相关 PR：#26、#25。** #26 最新节流已包含在最终组合；#25 也消费宽度 token，但不构成本 PR 的前置依赖。#27、#19/#30 仍按 PLAN 挂起，不扩批。

## 验证与证据边界

浏览器使用真实 ClientApp、Composer、模型/thinking picker、split Send 和 Stop，宿主快照与草稿为合成数据，没有真实模型调用。布局测量禁用动画，避免采样 120ms 入场动画的中间帧。无依赖 junction 或额外 worktree。

- **480 组布局：** 四种构建/约束（原 quasi-main `211d38b`、含 #26 与第一处修复的 `21b473e`、两处修复的 `474d673`、后者保留 Desktop 960px 约束）× Sidebar/Session Tab × 280/330/430/800/1600px × 13/16px 字号 × idle/streaming-empty/streaming-draft × reasoning 开/关。修复后页面溢出、控件重叠、图标、按钮宽度和点击命中断言全部通过。
- **160 组菜单：** 对四种构建/约束的每个 streaming-draft 场景检查菜单。第一处修复版本有八组 280px 越界，最终两个修复后构建/约束共 80 组全部通过，证明检查能区分修复前后。选项没有内部水平溢出，点击命中正常。
- **交互：** 每种构建检查模型菜单打开/搜索聚焦，280px 下检查 Queue 选择、发送和 Stop 的 bridge 动作。没有捕获到运行时异常。宽窗口对话/Composer/widget 展开与完整名称探针通过。
- **已有 DOM 测试：** `chatHostInputs.dom.test.ts` 与 `providerUsagePanel.dom.test.ts` 共 41 项通过。CSS 几何回归用真实浏览器测量，不新增不能计算布局的 JSDOM 样式断言。
- **完整 `pnpm check`：** 在 `474d673` 通过版本策略、lint、全产品类型、测试、两产品 JS 构建与 bundle 预算。13 项工程脚本测试；五包 RPC 45、provider usage 162、pi-client 478、VS Code 519 通过/1 跳过、Desktop 229；合计 1446 通过/1 跳过。保留既有 ExtensionUiRequestCard a11y warning 与构建 advisory，没有错误。
- **F5/debug 构建：** `FROSTPI_SOURCEMAP=1 pnpm build:vscode` 通过，source maps 就绪。最终合并提交 `1a66c5e` 文件树与受检 `474d673` 完全一致；后续提交只更新 `.dev/` 记录和截图。

没有执行 #46 的原生 VS Code Extension Host E2E、Desktop 原生 GUI、真实 Pi 模型请求或打包；不将作者自报检查作为本轮证据。上述验证足以确认此展示层修改，不另设原生手动验收为合入门槛。

最新本地材料在忽略目录 `tmp/pr46-merge/`：`browser-check.mjs`、`fixed-browser-results.json`、`check.log`、`targeted-dom.log`、`debug-build.log` 及快照/构建；旧原始 PR 复现材料在 `tmp/pr46-r2/`。这些目录不随 Git 同步，本报告保留关键事实与截图。

## 集成与作者告知

原始作者提交通过 `4a1d461` 纳入维护者分支；`21b473e` 将含 #26 的最新 quasi-main 合入验证分支，产品自动合并干净，只对两份任务记录选取较新的 quasi-main 版本。最终经 `1a66c5e` 本地合入 quasi-main，保留两处修复提交和贡献者历史。

已按维护者要求以 `frostime` 账号[告知作者](https://github.com/frostime/pi-vscode-ui/pull/46#issuecomment-7334331229)：本地集成、两处布局修正、组合检查通过，无需作者继续修改，main 同步仍待进行。不要重复发布。本地 main 已按授权同步，但远端尚未推送，PR 仍为 OPEN；推送和发版仍需维护者授权。
