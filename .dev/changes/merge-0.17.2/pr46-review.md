# PR #46：对话与模型名可用宽度评审

核对时间：2026-12-01。PR：[Use the available width for conversations and model names](https://github.com/frostime/pi-vscode-ui/pull/46)。审查 head：`324fabc9ccc7d5a2169f8b8aefc018603c6505a5`；基线：`origin/main @ b5b24e918c912d19a7eb5c78ff081783c8bfa022`。当前结论为 **Changes required**。未修改产品代码、未向作者发布反馈、未合并或推送。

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

该最小方案在 Sidebar / Session Tab、280 / 330 / 430px、空闲 / 流式有草稿的 12 组检查中均保留完整操作组，没有引入模型与 thinking 控件重叠。正式修改仍需作者采用、验证，并提供上述窄栏场景的回归证据；不建议恢复任意模型名称固定宽度上限来掩盖布局分配问题。

## Watchpoints 与非问题

- **VS Code 宽度覆盖：通过。** 新样式只从 VS Code Webview 入口导入。所有内容宽度 token 消费者都位于 `.frostpi-root` 内，没有 token 的 JS 数值计算或需要固定长度的消费者。1600px 下，实际对话内层从 960px 扩至 1600px，Composer 与上方 widget 从 960px 扩至 1576px，保留边距。
- **模型名可用空间与完整 ID：部分通过。** 宽窗口中标签从 130px 扩至约 229px，可完整显示受控模型名；触发器 title 仍包含完整 provider/model ID，图标没有被压扁。但窄栏相邻操作组保护失败，见上述 finding。
- **Desktop 所有权：源码检查通过，限定验证范围。** Desktop 未导入 VS Code 新样式；共享 `.chip-text` 的放宽会应用于双端。在保持 Desktop 960px 内容约束的共享 ClientApp 场景中，内容仍为 960px、模型标签可变宽。该场景不是 Desktop 原生窗口或其完整导航外壳验证。
- **维护成本：未发现其他实质问题。** 使用已有 CSS token 和有限宿主样式入口，没有新增兼容层、配置或状态。未把既有重复 CSS 规则列为本 PR 问题。
- **相关 PR：#26 和 #25。** #26 修改输入框上方指标，后续组合时需保留紧凑底栏；#25 涉及提示信息面板。它们共享界面区域或宽度 token，但未发现需要先合并设计或绑定合入的依赖。

## 验证方法与边界

没有建立带依赖 junction 的 review worktree，也没有修改主工作区产品文件。将 PR 的三个运行时文件（Webview `main.ts`、新增 `styles.css`、共享 `pickers.css`）通过 Vite 只读源码覆盖插件加载到当前 main UI 上，输出独立浏览器构建。`git merge-tree` 也确认该 PR 与基线可干净合并，合成 tree 为 `a2f7e51b7d995ddfa7527d3a4dac016bb038722d`。

Chrome 运行真实 ClientApp、Composer、ModelPicker、ThinkingLevelPicker 和流式发送组件；仅宿主快照与草稿为合成数据，无真实模型调用。对照 main 构建、PR 样式构建、仅共享样式且保留 Desktop 宽度约束的场景，在 Sidebar / Session Tab、280 / 330 / 430 / 800 / 1600px、空闲 / 流式有草稿下共检查 60 组。候选出现 4 条右侧组内容超宽断言失败，集中在 280/330px 流式状态。另检查模型菜单打开及搜索聚焦，没有运行时异常。主路径宽度探针也确认 main 会截断长名称，避免将不会失败的验证当作证据。

临时 flex 修正另检查 12 组窄栏组合，均通过。运行脚本和完整矩阵保存在本地忽略目录 `tmp/pr46-review/`：`build.mjs`、`browser-check.mjs`、`browser-results.json`；该 scratch 目录不随 Git 同步，关键结论及截图已保存在本 change。

未运行原生 VS Code Extension Host E2E、Desktop 原生 GUI、真实 Pi 模型请求或 PR 独立 checkout 的全量 `pnpm check`。本次证据确认的是实际共享 UI 的布局和候选入口/CSS 可构建性，不将作者自报测试视为本轮验证。修改完成后需复审更新 head，并在最终集成内容上执行 `pnpm check`。

## 下一步

向维护者汇报上述单一阻塞问题。获得指示后再准备作者反馈或执行维护者修复；当前未获接管、发布反馈、合并或推送授权。修复前不标记为可合并。
