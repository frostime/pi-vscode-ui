---
created: 2026-11-27
updated: 2026-12-07
source: https://github.com/frostime/pi-vscode-ui/pull/45
---

# PR #45：在 Extension Host 侧保存会话列表

**状态：已恢复处理，维护者确认纳入本轮版本候选，尚未评审通过或合入。** 后续状态以 `.dev/changes/remote-session-list-batch/README.md` 为准。以下保留初筛上下文；VS Code 存储的实际落点仍需真实 Remote SSH 验证。

按 PR 描述，在远程工作区中，现有会话列表保存在打开工作区的 VS Code 客户端一侧。#45（`230515a`）把列表元数据改存到 Extension Host 的 `storageUri`，使使用同一存储目录的客户端可读取同一列表。它不迁移 Pi 会话文件，也不改变 Desktop。

如果新文件没有对应键，实现会读取当前客户端的 `workspaceState`，首次保存后转用新文件；它不会合并不同客户端各自保存的旧列表。同一存储目录由多个窗口写入时，最后一次写入生效。PR 报告有单测，尚未验证真实 Remote SSH 环境。

**评审与验证前置事项：** 在真实远程工作区验证旧列表迁移、两个客户端读取和写入同一列表的结果，以及不同 SSH 主机别名是否导致分开的存储目录。先决定是否接受不合并旧列表和最后写入覆盖的行为。
