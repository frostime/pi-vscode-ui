# PR #46：对话与模型名可用宽度评审

核对时间：2026-12-02。PR：[Use the available width for conversations and model names](https://github.com/frostime/pi-vscode-ui/pull/46)。审查 head：`324fabc9ccc7d5a2169f8b8aefc018603c6505a5`；基线：`origin/main @ b5b24e918c912d19a7eb5c78ff081783c8bfa022`。原始 PR 仍为 **Changes required**。已在 `fix/pr46-composer-width @ 48a265b` 加入维护者一行补丁，主问题解决且完整检查通过；补丁后的 Steer/Queue 菜单有一项非阻塞窄栏越界，待维护者决定是否一并修复。没有合入 `quasi-main`/`main`、向作者发布反馈或推送。

## 范围与结构判断

按 `review-code` 完成 Stage 0、`review-pr-value`、`review-code-correctness` 和 `review-code-maintainability`。方向已获维护者确认；Stage 1 允许进入深入评审。

作者目标是让 VS Code 对话使用可用宽度，并使模型名称仅在实际空间不足时截断。实际 diff 为 5 个文件、+10/−3：VS Code Webview 入口新增局部样式，将 `.frostpi-root` 的 `--content-max-width` 从共享默认 960px 覆盖为 100%；共享 `pickers.css` 移除 `.chip-text` 的 130px 与窄屏 70/92px 上限，增加 `min-width: 0`，并禁止模型选择器图标收缩；相邻 UI 指引与模型选择器 SPEC 同步更新。

作者目标的前后对比见 [UI 方案示意图](pr46-layout-evidence/pr46-ui-comparison.svg)。这张图仅解释宽度调整，不是产品截图；窄栏回归的实测截图见下节。

Stage 0 的七个轴中，只有展示契约变化：VS Code 从固定最大内容宽度变为填满窗口，双端共享的模型名称从固定上限变为使用工具栏可用空间。状态与确定性、执行与并发、持久化与生命周期、失败语义、资源规模、信任与权限均无新增结构变化。没有新 API、设置或持久化格式，改动可逆。

## Findings

### 🟡 Major：长模型名会挤压窄栏中的发送与停止控件

定位：PR 中 `apps/pi-client/src/ui/styles/pickers.css:24–27` 取消名称上限；相邻布局所有者为 `apps/pi-client/src/ui/styles/composer.css` 的 `.composer-toolbar-left` / `.composer-toolbar-right`。右侧组仍使用默认 `flex-shrink: 1`，且 `min-width: 0`，因此并不是模型名称独自让出空间。

已用真实 ClientApp 组件和受控宿主消息复现：窗口为 280px 或 330px，模型显示名为 `Claude Sonnet 4.5 (long-context thinking)`，正在流式输出，Composer 中已有待发送文字。此时流式发送的分段按钮与 Stop 同时出现。PR 的更长模型名称使右侧组被压窄，子控件溢出组宽；280px 下 Stop 会被窗口边缘裁切。main 在相同输入下没有该回归。Sidebar 和 Session Tab 均触发。

一次完整矩阵中的右侧组宽度记录如下；字体布局有亚像素差异，因此以同次运行的对照和截图为依据：

| 受控场景 | main 组 client / scroll 宽度 | PR 组 client / scroll 宽度 |
|---|---:|---:|
| Session Tab，280px，流式且有草稿 | 51 / 51px | 34 / 46px |
| Session Tab，330px，流式且有草稿 | 57 / 57px | 41 / 46px |

截图均裁取同一个 280px 页面区域，并以相同倍率导出：

- [main：控件位于窗口内](pr46-layout-evidence/main-280-streaming.png)
- [PR：停止控件被右边缘裁切](pr46-layout-evidence/pr46-280-streaming.png)
- [临时 flex 修正：模型名称收缩，右侧控件完整](pr46-layout-evidence/proposed-fix-280-streaming.png)

建议在工具栏布局所有者处保护右侧操作组，再让模型名称消费剩余空间。只在测试页面注入以下规则，未修改源码：

```css
.composer-toolbar-right { flex-shrink: 0; }
```

此规则已作为维护者补丁 `48a265b` 加入共享 `composer.css`，没有恢复固定模型名称宽度上限。实际源码构建的验证确认右侧操作组保留完整宽度、模型名称让出剩余空间；菜单的独立边界见下节。

## 维护者补丁复核与待决 Minor

维护者授权：若确认主问题、仅需小修且有高把握，由维护者拉取并修复，不再要求作者来回修改，实际合入后在 PR 告知。当前分支从 `quasi-main @ a61e361` 创建；`4a1d461` 纳入精确 PR #46 `324fabc9`，`48a265b` 只增加 `.composer-toolbar-right` 的 `flex-shrink: 0`。尚未合入主线。

复核采用分别构建的真实源码：main `b5b24e9`、未补丁集成点 `4a1d461`、实际补丁 `48a265b`，另检查保留 Desktop 960px 约束的共享 ClientApp，以及仅用于验证的 #26 + #46 + 补丁合成 tree `4ef2e8d0556f6654b1c8e4b5636414375ff65314`。没有切换/合并 #26 测试分支或建立依赖 junction。Chrome 实际渲染组件，宿主快照与输入是合成数据；布局测量禁用动画，避免测到 120ms 入场动画的中间帧。

- 共 600 组：五种构建/约束 × Sidebar/Session Tab × 280/330/430/800/1600px × 13/16px 字号 × idle/streaming-empty/streaming-draft × reasoning 开/关。补丁、Desktop 约束、#26 合成各 120 组的按钮宽度、点击命中、相邻控件重叠、图标和页面溢出断言均通过；未补丁候选有 108 条失败断言，证明检查可捕获回归。没有运行时异常。
- 宽窗口对话/Composer/widget 填满、模型名可完整显示及 full ID title 均通过。每种构建检查模型菜单及搜索聚焦；280px 下检查 Steer/Queue 菜单、Queue 发送与 Stop 的 bridge 动作。独立只读复审未提出其他阻塞项；主 Agent 另查到了下述菜单边界，不能把静态复审当作 GUI 通过。
- `pnpm check` 在 `48a265b` 全部通过：版本策略、lint、全产品类型、五包 1412 项测试通过/1 跳过、另 13 项工程脚本测试通过、两产品 JS 构建和 bundle 预算。随后 `FROSTPI_SOURCEMAP=1 pnpm build:vscode` 通过；源码与分支未变。既有 a11y warning 与 build advisory 保留。没有原生 GUI、真实 Pi 模型调用或重新打包。

### 🔵 Minor：补丁后 280px 的 Steer/Queue 菜单左边越界 6px

定位：`apps/pi-client/src/ui/features/composer/StreamingSendButton.svelte` 的 `.streaming-send-panel` 按自身 split Send 按钮右对齐，宽度为 `min(245px, calc(100vw - 20px))`。保护整个操作组后，Stop 恢复完整 27px，split Send 菜单锚点相应左移；280px 下弹层为 `left: -6px, right: 239px`。相同场景 main 为 `left: 5.30px`，未补丁候选为 `25.23px`。这是维护者一行补丁引入的边界变化，不是原始 PR 的第二个独立缺陷。

选项文本和点击仍正常，但弹层左外框被裁切：[补丁后菜单](pr46-layout-evidence/fixed-280-menu.png)；对照 [main 菜单](pr46-layout-evidence/main-280-menu.png)。严重度为 Minor，不自动升级成合入阻塞；但维护者的接管条件包含“只改这一处即可”，因此尚未自行合入。建议一并限制弹层在窄栏中的宽度，给尾部 Stop 预留空间；具体修复和验证未执行，等待维护者选择是否接受该小边界或授权一起修。

最新脚本、矩阵和日志在 `tmp/pr46-r2/`：`fixed-browser-check.mjs`、`fixed-browser-results.json`、`resumed-check.log`、`resumed-debug-build.log`；快照与构建也在该目录。它们不随 Git 同步，本报告保留结论与截图。先前中断的 `check.log` 不作通过证据。

## Watchpoints 与非问题

- **VS Code 宽度覆盖：通过。** 新样式只从 VS Code Webview 入口导入。所有内容宽度 token 消费者都位于 `.frostpi-root` 内，没有 token 的 JS 数值计算或需要固定长度的消费者。1600px 下，实际对话内层从 960px 扩至 1600px，Composer 与上方 widget 从 960px 扩至 1576px，保留边距。
- **模型名可用空间与完整 ID：部分通过。** 宽窗口中标签从 130px 扩至约 229px，可完整显示受控模型名；触发器 title 仍包含完整 provider/model ID，图标没有被压扁。但窄栏相邻操作组保护失败，见上述 finding。
- **Desktop 所有权：源码检查通过，限定验证范围。** Desktop 未导入 VS Code 新样式；共享 `.chip-text` 的放宽会应用于双端。在保持 Desktop 960px 内容约束的共享 ClientApp 场景中，内容仍为 960px、模型标签可变宽。该场景不是 Desktop 原生窗口或其完整导航外壳验证。
- **维护成本：未发现其他实质问题。** 使用已有 CSS token 和有限宿主样式入口，没有新增兼容层、配置或状态。未把既有重复 CSS 规则列为本 PR 问题。
- **相关 PR：#26 和 #25。** #26 修改输入框上方指标，后续组合时需保留紧凑底栏；#25 涉及提示信息面板。它们共享界面区域或宽度 token，但未发现需要先合并设计或绑定合入的依赖。

## 初次审查的验证方法与边界

没有建立带依赖 junction 的 review worktree，也没有修改主工作区产品文件。将 PR 的三个运行时文件（Webview `main.ts`、新增 `styles.css`、共享 `pickers.css`）通过 Vite 只读源码覆盖插件加载到当前 main UI 上，输出独立浏览器构建。`git merge-tree` 也确认该 PR 与基线可干净合并，合成 tree 为 `a2f7e51b7d995ddfa7527d3a4dac016bb038722d`。

Chrome 运行真实 ClientApp、Composer、ModelPicker、ThinkingLevelPicker 和流式发送组件；仅宿主快照与草稿为合成数据，无真实模型调用。对照 main 构建、PR 样式构建、仅共享样式且保留 Desktop 宽度约束的场景，在 Sidebar / Session Tab、280 / 330 / 430 / 800 / 1600px、空闲 / 流式有草稿下共检查 60 组。候选出现 4 条右侧组内容超宽断言失败，集中在 280/330px 流式状态。另检查模型菜单打开及搜索聚焦，没有运行时异常。主路径宽度探针也确认 main 会截断长名称，避免将不会失败的验证当作证据。

临时 flex 修正另检查 12 组窄栏组合，均通过。运行脚本和完整矩阵保存在本地忽略目录 `tmp/pr46-review/`：`build.mjs`、`browser-check.mjs`、`browser-results.json`；该 scratch 目录不随 Git 同步，关键结论及截图已保存在本 change。

初次审查未运行原生 VS Code Extension Host E2E、Desktop 原生 GUI、真实 Pi 模型请求或独立 checkout 的全量 `pnpm check`。后续维护者补丁已在 `48a265b` 完成全量检查，见上节；原生 GUI/模型调用仍未验证。若继续修改菜单，需对后续补丁重新检查，不将作者自报测试作为证据。

## 下一步

主问题在本地补丁中已解决。维护者决定是否接受 Steer/Queue 菜单外框的 6px 越界，或一并授权修复；决定后完成对应验证，再本地集成。实际合入后才在 PR 告知维护者附加修正，不发布要求作者返工的反馈。维护者补丁与复查记录保存在 `fix/pr46-composer-width @ 1c8d071`。当前 checkout 为 quasi-main，已单独通过 `bed874f` 合入最新 #26 `2f6f073`，没有带入 #46；`main`/`origin/main` 仍为 `b5b24e9`，未推送。后续处理 #46 需基于新的 quasi-main 验证最终组合。
