---
created: 2026-12-04
updated: 2026-12-04
---

# Task：会话内容最大宽度设置

**状态：设计已定，留待下一批次实现；不进 0.17.2。** 维护者于 2026-12-04 确定以下三项决策，实现时不得重新讨论。

## 背景

#46（已合入 `main`）把 VS Code Webview 的 `--content-max-width` 固定为 `100%`（`apps/vscode/src/webview/styles.css` 静态覆盖），无任何设置项。共享变量控制对话区、Composer、SessionMetrics、extension widgets、question tool、annotation workspace 全部内容列；Desktop 保持 `960px`。放开后在超宽屏上有行宽过长的实际问题，需要一个可调上限。

## 已定设计

- **设置名**：`frostpi.conversation.maxWidth`，类型 string，默认 `"100%"`。描述写明作用域为对话视图全部内容列（对话区、Composer 与辅助面板共用一个变量），避免"只调对话区"的误解。
- **取值**：仅接受 `<int|float>%`、`px`、`em`、`rem` 四种模式；边界处用正则 `^\d+(\.\d+)?(%|px|em|rem)$` 校验，不合法回退默认值，不得把自由 CSS（`calc()`、`var()`、`url()` 等）透传进样式。这是第一个自由格式样式值设置，此前设置均为布尔/枚举。
- **两个宿主都消费**：Desktop 也读取该设置（经共享设置投影），不再固定 960px。实现时同步修订 `.dev/docs/design/ui-spec.md` 中 "the shared Desktop content width remains independent" 一句。
- 实现：移除 `apps/vscode/src/webview/styles.css` 的静态覆盖，改为共享客户端按设置动态写 `.frostpi-root` 的 `--content-max-width`（单一所有者）。改 `apps/vscode/package.json` 后必须运行 `node apps/pi-client/scripts/generate-setting-defaults.mjs` 并提交生成文件。
- 验证：DOM 测试覆盖合法值应用与非法值回退；设置说明与 ui-spec 同步更新。

## 重新激活条件

下一批次（0.17.3 或类似）规划时纳入；实现前确认届时 `main` 基线与 `--content-max-width` 引用点没有漂移（当前 7 处引用，见 `apps/pi-client/src/ui` 的 `rg "content-max-width"`）。
