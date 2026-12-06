# PR #45 评审回复草稿

- 状态：草稿，未发布到 GitHub；处理建议为修改后再审，等待维护者确认。
- 审查对象：<https://github.com/frostime/pi-vscode-ui/pull/45>，head `230515ac1aabbb52ae507882d694e58570e65fe3`（2026-12-07 再次核对，未变化）。
- 独立复核：Sub Agent 已对照同一 PR head 核对三项主张、触发条件及证据范围；已采纳对现有错误日志和保存失败行为的澄清。
- 以下正文供 PR 回复使用，不包含本文件标题和元信息。

---

感谢这个改动。将清单存储留在 VS Code 适配层、复用现有 `HostMemento`，不改共享会话逻辑和 Desktop，这个方向可以保留。当前实现还有三个需要在合入前解决的问题；不需要扩展成实时同步，也不要求合并多个客户端的旧清单。

### 1. 两个扩展实例会争用同一个临时文件

[`WorkspaceFileMemento.ts:58–64`](https://github.com/frostime/pi-vscode-ui/blob/230515ac1aabbb52ae507882d694e58570e65fe3/apps/vscode/src/extension/storage/WorkspaceFileMemento.ts#L58-L64) 固定使用 `frostpi-state.json.tmp`。`#writes` 只串行化同一个实例的保存，无法约束另一个 VS Code 窗口的实例。

例如，两台电脑的 VS Code 同时连接同一远程工作区，且两者使用同一个存储目录时，存在以下执行顺序。触发条件是两个独立扩展实例共用存储目录，并不取决于是否使用 Remote SSH：

```text
A 写入临时文件
B 写入同名临时文件
A 将临时文件重命名为正式文件
B 再次重命名时，临时文件已不存在，保存报 FileNotFound
```

这不是已经说明的“最后保存覆盖前一次保存”，而是保存额外报错。我用两个存储实例复现了这一点，也在真实本地文件系统上通过控制上述执行顺序复现；尚未在真实 Remote SSH 中复现。

请为每次写入使用独立的临时文件名，例如附加随机 UUID，再重命名到同一个正式文件。workspace ID 不能保证独立，因为两个实例可能打开的就是同一个 workspace。这里不需要新增跨进程锁或清单合并。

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

这里影响的是 FrostPi 的清单元数据，不是 Pi 的对话 JSONL。该问题需要“读取失败、随后写入成功”才能发生；并不是正常读取或每次连接远程都会触发。我通过注入读取错误复现了覆盖路径，没有测量真实环境中的发生频率。

这里已经调用了 `logger.error`，缺口是报错后仍返回空对象并允许后续覆盖。请区分首次迁移与读取失败：文件不存在时可以迁移旧状态；其他读取或解析失败时，应保留原文件，拒绝在未成功读取的基础上继续保存，例如直接让该文件存储的初始化失败。修复文件或访问问题后重新初始化即可，不需要增加自动重试。请相应调整现有损坏文件用例，并验证读取失败后不会被后续保存覆盖。

### 3. 切换到文件存储后，关闭路径需要等待保存完成

[`activate.ts:71–74`](https://github.com/frostime/pi-vscode-ui/blob/230515ac1aabbb52ae507882d694e58570e65fe3/apps/vscode/src/extension/activate.ts#L71-L74) 的 `deactivate()` 只等待 `registry.dispose()`。但 [`SessionRegistry.ts:924–936`](https://github.com/frostime/pi-vscode-ui/blob/230515ac1aabbb52ae507882d694e58570e65fe3/apps/pi-client/src/host/SessionRegistry.ts#L924-L936) 中 `dispose()` 不等待元数据写入队列，排空队列由单独的 `flushPersistence()` 负责。Runtime 事件还会以不等待结果的方式触发清单保存。

以前写入由 VS Code 的状态服务接管；现在扩展自己执行异步文件写入，不能把 Runtime 已停止当成最后一次保存已完成。请在停止 Runtime 后调用已有的 `flushPersistence()`，并让保存失败保持可观察。这也是本 PR 基线中 [`session-lifecycle.SPEC.md`](https://github.com/frostime/pi-vscode-ui/blob/230515ac1aabbb52ae507882d694e58570e65fe3/apps/pi-client/src/host/session-lifecycle.SPEC.md) 对文件存储 Host 的既有要求。

这一项根据关闭调用链与既有契约确认，尚未做真实 Extension Host 关闭期间丢失保存的复现。请补一个保存仍未完成时开始关闭、关闭必须等待保存结果的用例。

### 后续验证

原 PR 新增的三个存储测试已通过；上述错误处理和双实例场景需要补充覆盖。真实 Remote SSH 的跨客户端效果仍未验证：请用相同 SSH 主机别名、同一远程工作区，在两台电脑上核对实际存储位置、旧清单迁移，以及 A 保存后 B 重新打开工作区能否恢复清单。这里只验证重新打开后的读取，不要求已打开窗口实时刷新。

建议保留当前存储方案，完成这三项局部修正后再复审，无需为此引入新的存储框架、数据库或自动合并策略。
