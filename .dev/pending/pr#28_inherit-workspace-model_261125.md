---
created: 2026-11-25
updated: 2026-12-01
source: https://github.com/frostime/pi-vscode-ui/pull/28
---

# PR #28：继承模型的范围限制已处理

**状态：已解除挂起，维护者收尾已合入本地 `quasi-main`，计划纳入 0.17.2；尚未进入 `main`。**

VS Code 单根 workspace 支持模型继承（含该根授权的 worktree），multi-root 的普通和标签页新建均跳过继承，保留 Pi 的启动选择。Desktop 从选中 Project 的活动会话继承，不按注册 Project 总数禁用。没有来源模型时保留 Pi 的启动选择；显式启动配置优先，不新增项目模型偏好，不改变 Resume 或 `/new`。

原 PR 合并提交 `7c65ca0`；范围与启动失败处理补丁经 `c0c3d3b` 集成，全量检查通过。维护者已[告知作者无需再修改](https://github.com/frostime/pi-vscode-ui/pull/28#issuecomment-7306496780)。批次当前状态见 `.dev/changes/merge-0.17.2/PLAN.md` 的 I1，实施证据见 `.dev/changes/pr28-model-inheritance/README.md`。
