# Desktop MSI 升级重启后 Pi 启动失败（spawn EINVAL）

- Skill：`change-based-development`
- 状态：`ongoing`（修复与自动检查已完成，待评审及真实 MSI 升级 e2e 确认）
- 创建 / 更新：2026-12-15
- 分支：`fix/desktop-relaunch-pi-env`（基于 `quasi-main@736460c`）
- 现象：Desktop 升级安装后，由 MSI 自动拉起的实例中新建会话报 `Pi could not start / spawn EINVAL`；`Retry` 无效，必须完全退出后从开始菜单重开才恢复。

## 目录内容

- [desktop-msi-relaunch-env.TARGET-SPEC.md](desktop-msi-relaunch-env.TARGET-SPEC.md)：目标契约——用户问题、预期行为、范围红线、架构与验收约束。
- [desktop-msi-relaunch-env.METHOD.md](desktop-msi-relaunch-env.METHOD.md)：已实测的根因证据链、选定方案、被排除路线、风险与验证记录。
- [desktop-msi-relaunch-env.PLAN.md](desktop-msi-relaunch-env.PLAN.md)：实施与验证清单。
