# #22 实现方法与验证记录

目标见 `.dev/changes/merge-0.17.1/issue-22.TARGET-SPEC.md`。基线 `4fc5b23`；实现提交为 `feat/session-close-confirmation` @ `b641c25`。开发检查点已 squash 并删除临时 wip 分支；维护者已授权合入本地 `quasi-main`，未推送。以下路径均相对仓库根目录。

## 实现归属

1. `apps/vscode/package.json` 登记 `frostpi.closeSession` 和激活项，标题 **FrostPi: Close Session**；不增加快捷键、菜单或设置。
2. `apps/vscode/src/extension/commands/registerCommands.ts` 沿用 Stop／Delete 的形状：取一次 `commandTargetSessionId()`；无目标提示，有目标调用 `registry.closeSession(id)`，沿用 `reportFailure`。命令层不弹第二次确认。
3. `apps/pi-client/src/host/SessionRegistry.ts` 的 `confirmClose` 对每个合法 Close 展示标题和后果，包括空闲和空临时会话；只按是否临时区分历史后果。既有 Close／Delete 的执行和取消路径不变。Delete 捕获标题，并传给现有私有文件删除方法，用于回收站失败后的永久删除确认。
4. `ClientHost.window.showWarningDialog` 及两个产品的原生适配不变。窗口级命令用活动会话标签页优先、否则侧栏选择；鼠标动作和标签关闭携带明确 id，不重新解析窗口目标。
5. Desktop 的 `DesktopProjectNavigation.removeProject(projectId)` 在任何变更前检查待创建请求和归属该 Project 的注册会话；有会话就拒绝。删除旧关闭循环和确认回调；`createDesktopBackend` 不再弹批量关闭确认或释放隐式关闭的草稿。空 Project 只移除导航元数据，继续保留准入和持久化约束。

这使确认和生命周期继续归 Registry，Project 归属继续归 Navigation，没有批量关闭授权协议、绕过确认标志、新接口或新增状态。自动退出、Provisional 丢弃、Fork 恢复仍直接走内部清理，不新增弹窗。

## 标签页与原生验证边界

在隔离 VS Code 1.147.0、临时扩展和三个合成标签页上实测 `workbench.action.closeAllEditors`：宿主逐个发送关闭事件，没有批次标识。维护者接受本次不加入批量协调；开启 `closeWithEditorTab` 后保持逐会话确认，默认关闭该设置时只关视图。取消确认不会自动重建标签页。

一次性实验代码和结果在忽略的 `tmp/session-close-spike/`；它不属于产品或长期测试，不能证明真实 FrostPi 的弹窗接受／取消路径已验证。此次实验也没有找到可用的宿主模态确认命令。

现有无人值守 Extension Host E2E 无确认框驱动。更新 `apps/vscode/test/e2e/suite/index.cjs`：检查新命令已注册，并验证默认关标签后受控 Pi 仍存活；移除原先隐含无确认的进程退出断言。结果明确写 `confirmedSessionClose: "not-exercised"`，不伪称确认后关闭已验证。`.dev/docs/testing.md` 同步调整证据边界。

## 验证

已执行的局部检查（开发工作树）：

- 新的 Close／删除标题用例在改动前失败，暴露空闲关闭无确认、已有确认无标题和删除回退无标题。
- `pnpm --dir apps/pi-client exec vitest run test/host/sessionCommands.test.ts test/host/SessionRegistry.test.ts`：56 项通过。新增 Close 的确认／取消、目标在选择变化后仍稳定、运行中取消不打断、空临时会话警告；保留 Delete 及回收站失败的数据安全断言。
- `pnpm --dir apps/vscode exec vitest run test/unit/registerCommands.test.ts test/unit/clientHostCapabilities.test.ts test/unit/SessionWebviewCoordinator.test.ts test/unit/SessionPanelManager.test.ts`：20 项通过。外部 VS Code API mock 之外使用真实命令接线及 Host 适配；协调器和面板的既有目标／生命周期用例保留。
- Desktop 针对性测试 `test/desktopProjectNavigation.test.ts`：20 项通过。每个注册状态单独验证，且保留 Project 归属与 cwd 不一致、New／Resume 准入的覆盖；Desktop typecheck 通过。
- `pnpm check` 完成：脚本 13 项、pi-rpc 44 项、provider-usage 162 项、共享客户端 457 项、VS Code 469 项（另 1 项跳过）、Desktop 229 项。类型检查、两个产品 JS 构建和包体预算通过。检查子 Agent 的回传连接中断，但主 Agent 已复核 `/tmp/close-session-check-NgnXTOWz.log` 的各检查和 `[check] complete` 标记；不是产品检查失败。
- `FROSTPI_VSCODE_EXECUTABLE='G:/Development/Microsoft VS Code/Code.exe' node apps/vscode/test/e2e/runTest.cjs`：退出码 0，`ok`／`suiteCompleted` 均 true，VS Code 1.147.0。命令注册、New／Stop、默认关标签不停止受控 Pi 均通过；退出宿主后另核对受控 Pi 已停止。产物在 `C:/Users/EEG/AppData/Local/Temp/FrostPi extension E2E fUkOVK/`，项目内忽略日志 `tmp/session-close-e2e.log`。
- 独立代码审查无实质性新缺陷；主 Agent 回查了关闭目标、Desktop 拒绝路径和旧清理删除的依据。结论见 `.dev/changes/merge-0.17.1/review/issue-22-implementation.md`。

**未验证：** 真实产品 Close 原生确认的点击接受／取消，以及 Desktop 系统弹窗冒烟。E2E 明确返回 `confirmedSessionClose: "not-exercised"`。自动化测试和适配检查不能代替该证据。全仓检查存在非阻塞的 Svelte 可访问性、构建体积提示及工具弃用告警，本次未做批外清理。

人工检查只使用合成会话和临时历史文件：侧栏 A 与活动标签 B 同时存在时执行 Close，确认标题为 B；取消后 B 保留；鼠标关闭 A 确认标题为 A；普通关闭保留历史，临时关闭提示不可恢复。标签页联动关闭设置的开／关分别检查，取消后会话仍在侧栏。Desktop 检查存在停止会话时移除 Project 被拒绝，手动关闭后可移除，目录和其他 Project 不受影响。

## 审查与文档

首版独立方法审查保存在 `.dev/changes/merge-0.17.1/review/issue-22-design.md`，只作为原方案的审查证据。当前方法已按维护者要求将 Project 移除改成空项目约束，不实现原先 N+1 次确认或新的批量授权 API。

模块契约更新 `apps/pi-client/src/host/session-lifecycle.SPEC.md` 与 `apps/desktop/SPEC.md`；两份 README 和 CHANGELOG 描述命令、目标和确认变化。没有改设置定义，无需生成设置默认值。本次不处理批外 PR、发布和真实模型交互。
