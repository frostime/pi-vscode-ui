# PR #45 评审回复草稿

- 状态：草稿，未发布到 GitHub；处理建议为修改后再审，等待维护者确认。
- 审查对象：<https://github.com/frostime/pi-vscode-ui/pull/45>，head `230515ac1aabbb52ae507882d694e58570e65fe3`（2026-12-07 再次核对，未变化）。
- 独立复核：Sub Agent 已对照同一 PR head 核对三项主张、触发条件及证据范围；已采纳对现有错误日志和保存失败行为的澄清。
- 以下正文供 PR 回复使用，不包含本文件标题和元信息。

---

感谢这个改动。可以保留现有的 VS Code 存储适配方案，合入前请处理以下三个问题。

### 1. 两个扩展实例会争用同一个临时文件

[`WorkspaceFileMemento.ts:58–64`](https://github.com/frostime/pi-vscode-ui/blob/230515ac1aabbb52ae507882d694e58570e65fe3/apps/vscode/src/extension/storage/WorkspaceFileMemento.ts#L58-L64) 固定使用 `frostpi-state.json.tmp`。`#writes` 只串行化同一个实例的保存，无法约束另一个 VS Code 窗口的实例。

两个扩展实例共用一个存储目录时，例如两台电脑同时连接同一远程工作区，可能出现以下顺序：

```text
A 写入临时文件
B 写入同名临时文件
A 将临时文件重命名为正式文件
B 再次重命名时，临时文件已不存在，保存报 FileNotFound
```

建议每次写入使用独立的临时文件名，例如附加随机 UUID，再重命名到同一个正式文件。

现有的并发测试只对同一个实例调用多次 `update`，请补充两个独立实例共用一个存储目录的用例。

### 2. 读取失败时，不应自动用旧状态覆盖现有文件

[`readState():72–89`](https://github.com/frostime/pi-vscode-ui/blob/230515ac1aabbb52ae507882d694e58570e65fe3/apps/vscode/src/extension/storage/WorkspaceFileMemento.ts#L72-L89) 将文件不存在、读取错误和 JSON 损坏都处理为 `{}`；之后 `get()` 会回退到旧 `workspaceState`。

旧状态在迁移后不再更新，因此存在这条路径：

```text
新文件中的清单是 [A, B]，旧 workspaceState 中仍是 [A]
→ 启动时读取新文件失败，回退得到 [A]
→ 后续触发保存，且这次写入成功
→ 新文件被覆盖，清单中的 B 丢失
```

该问题需要“读取失败、随后写入成功”才能发生。

建议只在文件不存在时迁移旧状态。其他读取或解析错误应保留原文件并拒绝写入，可以直接让文件存储初始化失败。

请调整现有的损坏文件测试，并验证读取失败后不会覆盖原文件。

### 3. 切换到文件存储后，关闭路径需要等待保存完成

[`activate.ts:71–74`](https://github.com/frostime/pi-vscode-ui/blob/230515ac1aabbb52ae507882d694e58570e65fe3/apps/vscode/src/extension/activate.ts#L71-L74) 的 `deactivate()` 只等待 `registry.dispose()`。但 [`SessionRegistry.ts:924–936`](https://github.com/frostime/pi-vscode-ui/blob/230515ac1aabbb52ae507882d694e58570e65fe3/apps/pi-client/src/host/SessionRegistry.ts#L924-L936) 中，`dispose()` 只负责停止 Runtime 等清理工作，不等待元数据写入队列；等待写入的是 `flushPersistence()`。Runtime 事件还会以不等待结果的方式触发清单保存。

改为扩展自行写文件后，如果 `dispose()` 结束时还有未完成的保存，`deactivate()` 就会在写入完成前返回。请在 `dispose()` 后等待 `flushPersistence()`，并向调用方报告保存错误。这也是 [`session-lifecycle.SPEC.md`](https://github.com/frostime/pi-vscode-ui/blob/230515ac1aabbb52ae507882d694e58570e65fe3/apps/pi-client/src/host/session-lifecycle.SPEC.md) 对文件存储 Host 的既有要求。
