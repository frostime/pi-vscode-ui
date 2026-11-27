# Issue #22 审查素材（可绑键的 Rename / Close 命令 + Ctrl+F 搜索）

- 来源：issue #22 `Add bindable Rename and Close Session commands and Ctrl+F transcript search`，作者 cash-flow-king，状态 open
- 批次定位：本批只做「前半」= 新增可绑键的 `Close Session` 命令；Rename 半已由 #13 解决；Ctrl+F 搜索不在本批
- 基线：`main` @ `6a88072`（0.17.0）
- 记录日期：2026-11-26
- **本文件是 `6a88072` 的整体过审素材快照**，不含实现。后续维护者已要求统一目标规则、Close／Delete 具名确认，并同意鼠标 Close 也每次确认；当前状态以[目标](../issue-22.TARGET-SPEC.md)与[设计、自审](../issue-22.METHOD.md)为准，不再以本文的初审开项作为当前状态。

## issue 提出的三件事与当前状态

| 需求 | 当前状态 |
|---|---|
| 可绑键的 **Rename Current Session** | **已存在**：`frostpi.renameSession`（标题 “FrostPi: Rename Session”），由 #13 引入，走 `coordinator.commandTargetSessionId()` + `vscode.window.showInputBox`，无默认快捷键 |
| 可绑键的 **Close Current Session** | **缺失**。关闭动作只存在于界面侧：`SessionHeader.svelte:99` 发 `closeSession` 消息 → `WebviewActionDispatcher.ts:212` → `SessionRegistry.closeSession()`；编辑器标签关闭也走同一方法（`SessionWebviewCoordinator.ts:123`）。没有对应的 VS Code 命令 |
| 聊天内 `Ctrl+F` 搜索 transcript（侧栏 + 标签页，可跳转匹配） | 未实现，属独立功能，不在本批（需要搜索 UI、匹配高亮、跳转，以及不与 VS Code 自带 Find 冲突的设计） |

issue 给出的对照：`frostpi.stopSession`（“FrostPi: Stop Pi Process”）可绑键，但它只停进程、不关闭会话；用户要的是关掉会话（保留文件，可再 Resume）。

## 相关既有实现事实

- **Close 与 Delete / Stop 的区别已经明确**：
  - `SessionRegistry.closeSession()`：停进程 + 从列表移除，**保留** Pi 会话文件。
  - `SessionRegistry.stopSession()`：只停进程，会话留在列表，可重开。
  - `SessionRegistry.deleteSession()`：停进程 + 删除会话文件（VS Code 端优先进回收站）。
- **确认逻辑已内置**：`closeSession()` 调用 `confirmClose()`（`SessionRegistry.ts:1424`）。只在三种情况下弹确认——临时会话且已有用户发言、正在流式输出、有挂起的扩展交互；其余情况直接关闭。命令复用该方法即自动获得同样行为，不需要另写确认。
- **fork 限制已内置**：`closeSession()` 首行 `assertSessionOutsideFork()`，落在 fork 上的会话会被拒绝并报错；命令侧用既有的 `reportFailure` 包装即可显示。
- **目标会话解析已有统一入口**：`SessionWebviewCoordinator.commandTargetSessionId()`（`:158`）= 活动标签页会话 ?? 侧栏选中会话；`renameSession`、`stopSession`、`deleteSession` 都这样取目标。命令加入后行为与现有命令一致。
- **不需要默认快捷键**：issue 明确只要可自行绑定；`package.json` 的 `contributes.keybindings` 当前为空，本批不需要新增。
- **没有命令注册的测试基线**：`apps/vscode/test/unit/` 中没有任何文件导入 `registerCommands.ts`；`frostPiCommands.test.ts` 测的是 composer 的斜杠命令，不是 VS Code 命令注册。因此批次早前“3–4 files 含 1 个测试”的估算需要修正：要么新增 vscode + coordinator + registry 的 mock 基线，要么把目标会话解析与「无会话时提示」抽成可测的小函数。
- **文档落点**：`README.md:173/175` 与 `apps/vscode/README.md:155/157` 目前描述了 Rename / Stop / Delete 的命令入口，但没有 Close 命令；新增后需要各加一句。CHANGELOG 需一条 `Added`。

## 最小实现形状（供后续专项 session）

| 文件 | 改动 |
|---|---|
| `apps/vscode/package.json` | 新命令 `frostpi.closeSession`，标题与既有词表一致；`activationEvents` 加 `onCommand:frostpi.closeSession` |
| `apps/vscode/src/extension/commands/registerCommands.ts` | 8 行左右：取 `commandTargetSessionId()`，无会话时 `showInformationMessage("Open a FrostPi session first.")`，否则 `registry.closeSession(sessionId)`，`reportFailure` 包装 |
| 测试 | 视专项决定：新增 mock 基线，或先抽纯函数再测目标解析与无会话分支 |
| `README.md`、`apps/vscode/README.md` | 在 Stop / Delete 段落旁补一句 Close 命令 |
| `CHANGELOG.md` | `Unreleased`/`Added` |

Desktop 不涉及：Desktop 没有 VS Code 的命令面板，同一个关闭动作由界面按钮触发。

## 待决定的问题

1. **命令标题**：issue 写 “Close Current Session”，现有命令词表是 “FrostPi: Rename Session / Stop Pi Process / Delete Session”。建议 “FrostPi: Close Session”（与列表菜单里的 “Close session” 对齐，并保持与 `deleteSession` 的措辞区分）。
2. **是否同时放进编辑器标签页的 `…` 菜单**（Stop / Delete 在那里有入口）：issue 只要求可绑键命令，菜单入口是额外的一致性改动。
3. **测试策略**：为 `registerCommands.ts` 建 mock 基线，还是把目标会话解析抽成纯函数后测。
4. **Ctrl+F 搜索**：是否在回复 issue 时明确说明「不在本批」，以及是否愿意接收该功能的独立实现提案。

## 给 issue 的回复要点（供后续撰写）

- Rename 已可作为命令绑键：`frostpi.renameSession`（0.17.0 已发布）。
- Close 命令是 0.17.1 的自研候选，未承诺版本。若实现，复用侧栏 `…` 菜单的 Close session 行为（停进程、保留会话文件，可 Resume），不加默认快捷键。
- Ctrl+F transcript 搜索与另外两项是不同量级的功能，需要单独讨论；当前界面内搜索可用 VS Code 的 Find（标签页）或打开会话文件。
