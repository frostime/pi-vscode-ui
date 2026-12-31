# Project Menu Git Status（Desktop 项目菜单 Git 状态与 Worktree 详情）

- Skill：`change-based-development`
- 状态：`ongoing`（已选定三行无边框摘要，产品实现与验证完成，待 PR 审阅）
- 创建 / 更新：2026-12-23 / 2026-12-31
- PR #59：`feat/project-menu-git-status` → `quasi-main`（设计起点 `b9b3013`，实现基线 `b3c3de61`）

## 实现记录

- 2026-12-31 14:48 +08:00 — Pi `01a2cad9-87f2-71f4-b23f-be3a08311f28` — 独立 worktree `feat/desktop-project-git-status`，从干净的 `main@5ffb3c2f` 合入 #59 设计提交（`598e6947`）。实现检查点 `3cde9b90`。每次打开共用一份快照，行数按相对 HEAD 的净变化统计。补查了 Git 退出码为 0 但无法访问忽略文件的情况，明确子模块范围。Desktop 236 项测试、lint、类型检查、完整构建和 `--project-git` 窗口检查通过；共享 UI 有一条既存的 tabindex 警告。

- 2026-12-31 17:08 +08:00 — Pi `01a2cad9-87f2-71f4-b23f-be3a08311f28` — 用户选择三行扁平布局（`cbaa9f58`）。在原 PR 分支同步 `origin/quasi-main` 后仅移植本功能，保留目标分支原有快捷按钮。重新通过 Desktop 236 项测试、19 项相关 DOM 测试、lint、类型检查、构建和 `--project-git` 窗口检查。

## 目录内容

- [最终菜单实机截图](git-menu-preview.png)：深色和窄屏浅色。摘要与菜单文字对齐，仅悬停和键盘聚焦时高亮；下方原型用于说明交互，不代表最终样式。

- [project-menu-git-status.TARGET-SPEC.md](project-menu-git-status.TARGET-SPEC.md)：目标契约——用户问题、范围边界、数据归属与验收条件。
- [project-menu-git-status.METHOD.md](project-menu-git-status.METHOD.md)：实现说明——Desktop Node main 的只读投影、临时标识、菜单快照与验证入口。
- [prototypes/project-menu-git-status-prototype.html](prototypes/project-menu-git-status-prototype.html)：已收干净的单文件 HTML 原型（假数据，仅用于确认信息层次与交互形态，不可直接作为生产代码）。打开后默认显示紧凑项目菜单；点击菜单顶部状态块打开锚定式 Git 详情弹层；点击详情里的 worktree 可预览 dirty、clean 与 rebase 冲突状态。
