# merge-0.17.1 接手入口

> 更新：2026-11-29。本单元记录 0.17.1 的本地发布准备和主线集成。未推送、未打标签、未发布。

## 当前工作

维护者要求整理版本、CHANGELOG、说明文档和验证结果，检查通过后将 `quasi-main` 合入 `main`，再回到 `quasi-main` 并快进到 `main`。版本范围、关闭清单及检查证据集中在[发布清单](release-0.17.1.md)，推进约束见 [PLAN](merge-0.17.1.PLAN.md)。

**先检查是否已完成，不重复合并：** 若产品版本为 `0.17.1`、`git rev-parse main` 与 `git rev-parse quasi-main` 相同、当前在 `quasi-main` 且工作区干净，本轮本地分支工作已完成。此时只等待维护者对后续发布的授权，不因远端尚未更新而重新执行整批合入。

产品源码已包含 #20、#31、#48、#50、#51、Pi 1.6.1 设置兼容、#22 的限定范围、Desktop 链接右键菜单和目录链接空白窗口修复。不要因远端 PR 仍 OPEN 而再次合入。#22 的具体目标和结果由 [TARGET-SPEC](issue-22.TARGET-SPEC.md) 管理。

## 已定的 PR 去向

- **#29：拒绝当前整包，不进入 0.17.1。** 保留本地/远程 Markdown 图片，不接受本 PR 的 `href` 移除。欢迎作者在 0.17.1 合并发版后，用聚焦 PR 重提 HTTP(S) URL 校验和 Mermaid 链接校验/确认路由。有效[反馈草稿](feedback/pr-29.md)已写，未发布；[旧稿](archive/feedback/pr-29.superseded.md)仅供追溯。完整 URL 和单次确认的技术限制保留在[链接专项](review/pr-20-29.md)，不是本版发布的待决策阻塞。
- **#44：请求修改，暂不合入。** `collapseRunningTurnTrace` 控制连续工具/思考是否收在 `2 steps` 等条目中，运行中、结束后、展开 Worked 内部均适用；`collapseTurnTrace` 只控制结束后的外层 Worked。需要补充的是前一个设置关闭时，打开 Worked 后直接显示各工具/思考条目。键名不变，仅在代码注释说明作用范围；本次不要求改命令标题、迁移或新增用户可见的旧名称解释，也不附加异常结束/占位符需求。依据 head `ca5140e` 的[中文反馈与配图](feedback/pr-44.md)已写，未发布。

## 当前产品实际行为

| 场景 | 0.17.1 已集成的行为 |
|---|---|
| VS Code 点击对话网页链接 | 只走 FrostPi 的宿主打开路径；`env.openExternal` 按 VS Code 信任策略决定是否询问，可信网址可直接打开 |
| Desktop 点击对话网页链接 | 沿用系统浏览器打开；未加入每次确认 |
| VS Code / Desktop 右键网页、文件链接 | Copy Link Address / Copy Path；复制与预览一致的目标，不激活链接 |
| Desktop 点击 `dir/` 等目录链接 | 使用正常的本地路径打开方式；窗口不能导航到其他应用文档路径 |
| Markdown 图片 | 本地加载与远程 HTTPS 的显式 Load image 保留；工具结果图片 #27 未合入 |
| 轮次折叠 | 沿用现有产品行为；本轮 #44 只是反馈，不改变两个设置的运行逻辑 |

## 验证与后续操作边界

- 新的自动检查、版本和产物信息以[发布清单](release-0.17.1.md)及其引用的日志/报告为准。历史通过记录不是新产物的验证结果。
- #20 完整的真实 VS Code 侧栏/标签页链接、文件导航和复制检查尚未全做；“在 VS Code 中打开”仍是[独立待办](../../issues/link-context-menu-open-in-vscode.md)。
- #22 的 VS Code 具名确认已由维护者 F5 验证；Desktop 具名系统弹窗仍未验。若运行 `--native-dialogs`，先按新契约修正仍期待“移除有会话 Project”的旧断言；常规打包 smoke 不替代这项检查。
- I6 的真实复制已有证据，但原生菜单层是否叠加、托盘手动 Exit 仍需按[测试文档](../../docs/testing.md)单独记录。MSI 的真实两版本升级也不能用 ZIP smoke 代替。
- 保留已有功能分支和 worktree，包括 `.worktrees/261128_desktop-link-context-menu`。本轮不清理它们。
- **不得擅自推送、打标签、发布、回复或关闭 GitHub 条目。** 后续发布需维护者另行授权，并按[发布流程](../../docs/release.md)核对被发布的实际源码和产物。
