# #22 方法独立审查

对象：`.dev/changes/merge-0.17.1/issue-22.TARGET-SPEC.md` 与 `issue-22.METHOD.md` 的首版，以及“移除 Project 只确认一次”的口头替代提案。基线：`quasi-main` @ `4fc5b23`。审查时没有产品实现。

**后续状态：** 维护者最终选择禁止移除仍有注册会话的 Project，先手动关闭各会话；因此没有实现下文建议的批量关闭入口。当前行为与验证以 TARGET-SPEC 和 METHOD 为准，下文保留首版审查证据。

用户要求 subagent 独立审查行为与架构。审查者使用零会话上下文，只接收用户要求、候选材料位置和代码入口；未修改文件、运行测试或启动 GUI。主 Agent 复核了 Project 关闭循环、归属变更测试、标签页关闭事件与协调器回调，采纳以下结论。

## 结论

**首版方法需要修改，不能按当前文档直接批准实施。** 单会话命令复用目标解析、Registry 负责生命周期、Host 负责原生弹窗的归属合理；批量关闭的授权边界尚未设计好。一次 Project 确认是可行方向，不等于已有完整技术方案。

## 必须修正

### 1. Project 移除会出现 N+1 次确认

首版要求所有 `closeSession(id)` 必定确认，同时保留 Project 的确认和逐会话调用。

- `apps/desktop/src/main/createDesktopBackend.ts:270` 已确认移除 Project 和关闭其会话。
- `apps/desktop/src/main/DesktopProjectNavigation.ts:123-131` 确认后循环调用 `registry.closeSession(id)`，目标仍存在就停止。
- `apps/pi-client/src/host/SessionRegistry.ts:401-405` 是单会话确认和执行的入口。

移除三个空闲会话所在的 Project 将弹四次确认。接受第一个会话、取消第二个时，会留下仍存在的 Project 和已部分关闭的会话。现有实现已可能对繁忙或临时会话追加确认；首版把这种交互扩展到了全部会话。

应按一次用户操作确认，而不是按循环次数确认。Project 的一次确认覆盖会话清单和关闭后果，取消初次确认时全部不执行。

### 2. 替代提案需要改变关闭执行接口，不能只改弹窗文案

单会话 `closeSession(id)` 总是确认，与 Project 顺序调用它但只确认一次的承诺相矛盾。Desktop 也不能绕过 Registry 自己 dispose Runtime、删集合或写元数据，违反 `apps/pi-client/SPEC.md` 的生命周期所有权。

需要在 Registry 内保留共同关闭执行，并为已经过 Project 批量授权的操作设计明确入口。具体 API 尚待下一轮方法修订；“不新增 API”或“绝不允许表达已授权操作”只是首版作者的工程选择，不是用户约束。不要用调用层重复弹窗来维护这个选择，也不要引入全局跳过确认设置或通用确认管理器。

### 3. 批量确认后的执行不得关闭已转属其他 Project 的会话

当前 `DesktopProjectNavigation.ts:127-128` 在确认返回后检查会话是否仍归属该 Project、是否仍存在。`apps/desktop/test/desktopProjectNavigation.test.ts:567` 已覆盖确认期间另一 Project 的 Resume 将会话重新归属的情况。

替代方案若直接关闭弹框前捕获的所有 id，会回归已有保护。Navigation 继续拥有 Project 归属，执行时只能缩小授权集合，不能追加未展示的新目标。Registry 不应因此了解 Project 数据。

这不是要求新增缓存或锁，而是保留现有边界及测试。

## 已有依据支持的设计

- 管理命令继续采用活动会话标签页优先、否则侧栏选中会话。鼠标行操作使用明确 id，不重新套窗口级目标规则。
- Delete 的回收站失败后二次确认不可省略：永久删除是不同的授权后果。补充目标标题即可，不重写删除流程。
- 标签页已经关闭后，取消 Close 只保留 Session，不自动恢复标签页；这符合现有生命周期。应用退出及内部清理不经过用户 Close，不新增确认。
- 复用现有 ClientHost 原生弹窗，无须扩展 Host 接口、桥接消息、持久化状态或焦点追踪。

## 还需明确的行为

1. **执行失败不等于取消。** 一次 Project 确认被取消，应完全不执行；确认后关闭第几个会话发生实际错误，保留 Project 并报告，不能承诺自动恢复此前已关闭的会话。一次授权不提供事务回滚。
2. **VS Code 关闭全部标签页。** 开启 `closeWithEditorTab` 后，`SessionPanelManager.ts:169-178` 会分别触发每个会话的关闭，`SessionWebviewCoordinator.ts:70` 分别处理。首版每次确认也会把空闲会话加入逐个确认。独立审查建议将这一真实交互影响单列供维护者判断，不默认增加一套标签页批量协调系统。本轮未在真实宿主验证弹窗数量或排队表现。

## 验证要求

保留首版的单目标确认、取消、文件保留、删除回收站失败和目标稳定性测试。补齐 Project 多会话仅确认一次、取消无副作用、执行错误保留 Project，以及确认期间归属变化的已有测试。标签页联动需区分单个与全部关闭，不能只测单标签。

现有 `apps/vscode/test/e2e/suite/index.cjs:verifyCloseWithEditorTab` 没有确认框驱动，新增确认会使其等待进程退出超时。需要真实驱动或如实标注人工证据，不得禁用产品确认或假报退出已覆盖。

本轮是静态方法审查，不构成测试通过或原生交互验证。下一步先修订方法，再请维护者确认行为边界；产品代码仍等待授权。
