# PR #45 评审回复草稿

- 状态：草稿，未发布到 GitHub；处理建议为修改后再审，等待维护者确认。
- 审查对象：<https://github.com/frostime/pi-vscode-ui/pull/45>，head `230515ac1aabbb52ae507882d694e58570e65fe3`（2026-12-07 再次核对，未变化）。
- 复核范围：临时文件争用和关闭排空的源码判断已由独立 Sub Agent 复核。第 2 项按维护者随后确认的“清单读写失败不阻断业务”要求重写，尚未对新版做独立复核。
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

### 2. 清单保存失败不能阻断会话操作

[`WorkspaceFileMemento.ts:49–67`](https://github.com/frostime/pi-vscode-ui/blob/230515ac1aabbb52ae507882d694e58570e65fe3/apps/vscode/src/extension/storage/WorkspaceFileMemento.ts#L49-L67) 会将写入失败向上传递。而 [`SessionRegistry.ts:310–318`](https://github.com/frostime/pi-vscode-ui/blob/230515ac1aabbb52ae507882d694e58570e65fe3/apps/pi-client/src/host/SessionRegistry.ts#L310-L318) 和 [`348–365`](https://github.com/frostime/pi-vscode-ui/blob/230515ac1aabbb52ae507882d694e58570e65fe3/apps/pi-client/src/host/SessionRegistry.ts#L348-L365) 中，Resume、新建会话都先等待清单保存，再启动 Pi。清单保存失败会使操作在启动 Pi 前中断。

我认为我们应该把清单定位为一种辅助性功能糖，而非阻塞扩展核心功能的要素。只将其用于恢复上次打开的会话列表，而不得因为他的原因让 PI 无法正常启动。

读取或解析失败时，可以忽略清单或沿用现有的旧版本回退，后续保存允许重建文件。写入失败应记录错误，最多给一次警告，不应使新建、Resume 或切换会话失败。请在 VS Code 的清单存储边界处理这类失败，不要改变共享 Registry 或 Desktop 的错误处理。

请验证读取或解析失败时扩展仍能启动，以及清单写入失败时新建和 Resume 仍能启动 Pi。

### 3. 切换到文件存储后，关闭路径需要等待保存完成

[`activate.ts:71–74`](https://github.com/frostime/pi-vscode-ui/blob/230515ac1aabbb52ae507882d694e58570e65fe3/apps/vscode/src/extension/activate.ts#L71-L74) 的 `deactivate()` 只等待 `registry.dispose()`。但 [`SessionRegistry.ts:924–936`](https://github.com/frostime/pi-vscode-ui/blob/230515ac1aabbb52ae507882d694e58570e65fe3/apps/pi-client/src/host/SessionRegistry.ts#L924-L936) 中，`dispose()` 只负责停止 Runtime 等清理工作，不等待元数据写入队列；等待写入的是 `flushPersistence()`。Runtime 事件还会以不等待结果的方式触发清单保存。

改为扩展自行写文件后，如果 `dispose()` 结束时还有未完成的保存，`deactivate()` 就会在写入完成前返回。请在 `dispose()` 后等待 `flushPersistence()`；清单保存失败按第 2 项记录错误，不阻断正常关闭。这也是 [`session-lifecycle.SPEC.md`](https://github.com/frostime/pi-vscode-ui/blob/230515ac1aabbb52ae507882d694e58570e65fe3/apps/pi-client/src/host/session-lifecycle.SPEC.md) 对文件存储 Host 的既有要求。
