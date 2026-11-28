# 链接右键菜单：在 VS Code 中打开

- 创建：2026-11-28；状态更新：2026-11-29。
- 状态：已记录，尚未实施；没有因 #20 或 I6 合入而完成。
- 相关：PR #20（head `077d529`）已本地合入 `9609d5d`，合入前验证代码为 `03594b6`；当前推进与证据见[链接专项](../changes/merge-0.17.1/review/pr-20-29.md)。完整 VS Code 原生链接/菜单 GUI 验收仍未全做。

## 目标

为对话中的网页链接增加右键菜单项 **在 VS Code 中打开（Open in VS Code）**，让用户显式选择在 VS Code 内置浏览器标签页中打开目标，包括 localhost 网页。这里指网页浏览，不是文件链接的编辑器导航。

保留 #20 的 Copy Link Address / Copy Path。新增菜单不应恢复重复打开路径，也不应顺带更改图片加载或增加产品自己的外链确认框。普通点击的默认打开位置与显式菜单动作分开处理；本需求不等于要求所有网页都默认在 VS Code 内打开。

## 背景与已核对事实

维护者观察：localhost 链接以前有时在 VS Code 内部打开，集成 #20 后不再如此。尚未对该历史场景做前后 GUI 对照。

对照本机 VS Code `1.147.0`（`8a14f0cc1b08d531eb83255ea3764ae22aa932b5`）对应的上游源码，已确认两条打开路径的选项不同：

- `mainThreadWebviews.ts` 的默认 Webview 链接处理使用 `allowContributedOpeners: true`，允许内置浏览器等 opener 接管。
- FrostPi 的 `apps/vscode/src/extension/clientHost.ts` 调用 `vscode.env.openExternal(vscode.Uri.parse(url, true))`，没有传入该选项。
- #20 对已处理链接调用 `stopPropagation()`，移除了默认 Webview 路径，只保留 FrostPi 的宿主路径。VS Code 的 `workbench.browser.openLocalhostLinks` 与内置浏览器选择有关，因此这项路由调整可能改变 localhost 的打开位置。

上述源码差异能解释观察，但不等于已经完成真实环境复现。实施前须核对当前 VS Code 支持的稳定 API：允许 opener 接管不等于强制在内置浏览器打开，不能仅凭该选项认定新菜单满足目标。在已核对的 1.147.0 中，`env.openExternal` 稳定声明只有 URI 参数，`allowContributedOpeners` 仍属 proposed API；不能直接把未支持选项作为现成路线。此处的内置浏览器目标也不能与 #29 的系统浏览器确认方案混为一谈。

## 验收

- 在侧栏和会话标签页中，右键网页链接可见新菜单；选择后在 VS Code 内置浏览器打开正确目标。
- 验证普通 HTTP(S) 与 localhost；一次菜单动作只打开一次，不额外启动系统浏览器。
- 原有复制菜单与文件链接导航保持正常。
- 以真实 VS Code 操作验证实际打开位置；DOM 测试或命令注册检查不能替代此项。

Desktop 右键复制已由 I6 合入 `ea31da0`（源分支 `ae85e64`），自动 GUI/系统剪贴板证据见 [PLAN I6](../changes/merge-0.17.1/merge-0.17.1.PLAN.md)。其 `transcriptLinkMenu.ts` 当前仍只有两个复制项，没有实现本 issue 的打开动作或新确认框。本记录不要求为 Desktop 新增“跨应用调用 VS Code 浏览器”的能力。
