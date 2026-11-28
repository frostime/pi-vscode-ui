# merge-0.17.1 接手入口

> 更新：2026-11-29。本单元仍进行中；本轮代码已本地合入，未推送、未发布。整理基线为 `quasi-main` @ `463de95`。

## 当前结论

- **#20 已合入**：`9609d5d`，PR head `077d529`。修复普通 Markdown 链接的重复路由，增加 VS Code 右键复制。维护者允许在完整原生 GUI 检查未完成、localhost 打开位置差异已记录的前提下先合入。
- **I6 已合入**：`ea31da0`，源分支 `feat/desktop-link-context-menu` @ `ae85e64`。Desktop 链接右键菜单只有 Copy Link Address / Copy Path，没有常驻 Menu 按钮或新增打开选项。中性的 `transcriptLinkMenu.ts` 负责菜单生命周期；`displayText` 仅用于显示/复制，不作为导航参数。
- **#29 待决策，未实施**：head `2c72788`。当前整包不合入，专项重新评估不沿用旧预筛结论。已确认的需求和 API 限制见下文及[链接专项](review/pr-20-29.md)。
- Pi 1.6.1 兼容、#48/#50/#51/#31 与 #22 的限定范围此前已合入，见 [README](README.md) 的结果表。不重做已完成项。

## 当前产品实际行为

| 场景 | 已合入代码的行为 |
|---|---|
| VS Code 点击对话网页链接 | 调用 `env.openExternal`，是否询问由 VS Code 信任策略决定；可信目标可直接打开 |
| Desktop 点击对话网页链接 | 沿用系统浏览器打开路径；I6 没有新增外链确认 |
| Desktop 右键网页/文件链接 | 显示对应复制菜单；不激活该链接 |
| Markdown 图片 | 保留本地加载与远程 HTTPS 的显式 Load image；未采用 #29 的能力移除 |

## #29：下一步先讨论的取舍

维护者接受在每次打开对话网址前显示完整 URL 并确认，包括可信域名；同时要求**一次打开只询问一次**，并保留本地/远程 Markdown 图片。

#29 当前做法是“产品确认 → `env.openExternal` → VS Code 信任检查”。未信任目标出现两个独立确认框已在真实 VS Code 1.143.0 API 最小复现中观察到。1.147.0 对应源码也保留该检查；其稳定扩展 API 没有可传递的“已确认/跳过检查”参数。

Agent 提议的“VS Code 只用原生确认、可信网址可免询问；Desktop 单独确认”**尚未获维护者批准**。不能擅自放宽每次确认要求，也不能以修改用户信任设置或从 Remote Extension Host 直接启动远端浏览器代替正确实现。确认策略定下来后，再决定 URL 校验、Mermaid 路由等独立改动的范围。

暂无可发布的 #29 新反馈；[旧稿已归档](archive/feedback/pr-29.superseded.md)，不得直接发给作者。#44 的既有草稿保持不动，发布前另行复查 head 并获授权。

## 验证状态与边界

- #20：代码复查、12 项聚焦测试、`pnpm check` 通过；完整 VS Code 侧栏/标签页的链接确认、打开次数、文件导航和复制未全做。清单见[链接专项](review/pr-20-29.md)。
- I6：源分支全仓检查、原生构建、真实 Desktop 右键/系统剪贴板自动验收通过；合入后串行重跑 31 项聚焦测试通过。原生菜单叠加的人工观察、VS Code 原生菜单实测仍未做。产物哈希与报告见 [PLAN I6](merge-0.17.1.PLAN.md)。
- #22：维护者 F5 验证 VS Code 具名确认接受/取消通过；Desktop 具名弹窗仍未验。I6 的 GUI smoke 没有替代它，旧 `--native-dialogs` 的 Project 移除断言还需按 #22 契约修正。
- “在 VS Code 中打开”仍是[独立待办](../../issues/link-context-menu-open-in-vscode.md)，I6 没有实现。localhost 打开位置变化有源码解释，但未做前后 GUI 对照。

## 接手顺序与约束

1. 读 [PLAN](merge-0.17.1.PLAN.md) 的 Current Phase；讨论 #29 前读[链接专项](review/pr-20-29.md)，不要把 Agent 提议当维护者决定。
2. 保持补丁批次范围，不清空开放 PR；#47/#37 等目前只有关联预筛，不自动纳入本批。
3. 已合入分支保留；I6 worktree 为 `.worktrees/261128_desktop-link-context-menu`，当前没有后台实施任务。若要运行主工作区的新 Desktop，按 `.dev/docs/development.md` 重新构建；已安装旧版不会因 Git 合并自动更新。
4. 不推送、不发布、不发标签或 GitHub 评论，除非维护者另行授权。发布前按 `.dev/docs/release.md` 复核，不将本地合入等同于可发布。

#22 的范围/结果由 [issue-22.TARGET-SPEC.md](issue-22.TARGET-SPEC.md) 管理；其他暂缓项见 [`.dev/pending/`](../../pending/README.md)。早期三个会话的历史索引已从活跃入口移出；需要追溯时读 `git show 463de95:.dev/changes/merge-0.17.1/__entry__.md`，不要把其中历史策略当当前决定。
