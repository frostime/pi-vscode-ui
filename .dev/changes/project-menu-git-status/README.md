# Project Menu Git Status（Desktop 项目菜单 Git 状态与 Worktree 详情）

- Skill：`change-based-development`
- 状态：`ongoing`（已选定“紧凑菜单 + 锚定式详情弹层”的 D 方向；目标与数据流已形成初稿，尚未进入产品代码实现；`TARGET-SPEC.md` 第 5 节保留两处待确认的默认边界）
- 创建 / 更新：2026-12-23
- 分支：`feat/project-menu-git-status`（基于 `quasi-main@b9b3013`）

## 目录内容

- [project-menu-git-status.TARGET-SPEC.md](project-menu-git-status.TARGET-SPEC.md)：目标契约——用户问题、菜单与详情弹层的预期行为、只读与非目标边界、数据归属与质量约束、验收归属及待确认边界。
- [project-menu-git-status.METHOD.md](project-menu-git-status.METHOD.md)：技术路线草稿——Desktop Node main 的只读投影、有限桥接通道、Git 采集方式、缓存与刷新、拟改动文件及被排除方案。
- [prototypes/project-menu-git-status-prototype.html](prototypes/project-menu-git-status-prototype.html)：已收干净的单文件 HTML 原型（假数据，仅用于确认信息层次与交互形态，不可直接作为生产代码）。打开后默认显示紧凑项目菜单；点击菜单顶部状态块打开锚定式 Git 详情弹层；点击详情里的 worktree 可预览 dirty、clean 与 rebase 冲突状态。
