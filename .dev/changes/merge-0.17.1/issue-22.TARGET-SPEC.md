# #22：Close Session 命令与具名确认

状态：已实现并合入本地 `quasi-main`（源提交 `feat/session-close-confirmation` @ `b641c25`，合并提交 `80ea825`），结果见文末「实现结果」。过程记录（设计审查、实现审查、验证明细）已退役，原文在 Git 历史（`4fc5b23` 前后）可查。起点：`quasi-main` @ `4fc5b23`。

## 目标与范围

Issue #22 请求可绑定的 Rename／Close 命令和聊天搜索。Rename 已存在；本次新增 VS Code 的 **FrostPi: Close Session** 命令，并统一 Close／Delete 的具名确认。命令和鼠标关闭均确认。聊天搜索、输入框的 `/close`、默认快捷键和新增菜单入口不在范围内。

## 目标会话

- Rename、Stop Pi Process、Close Session、Delete Session 的窗口级命令使用同一规则：活动编辑器是会话标签页时操作该会话；否则操作侧栏选中的会话。不额外弹选择器。
- 鼠标行按钮或菜单操作使用明确的会话 id，不被活动标签页覆盖。
- 命令没有可用目标时只提示先打开会话，不选另一个或关闭全部。
- 确认期间固定目标 id；标题用于展示，不用于查找目标。确认后不重新按当前选择取目标。
- 插入文件／选中文本时选择投递目的地的既有交互不变。

## Close／Delete 确认

每次合法的用户 Close 或 Delete 请求均展示动作和会话标题，由用户确认或取消。VS Code 使用原生模态确认；Desktop 沿用已有系统确认适配。

- Close 停止进程、从打开列表移除会话，丢弃草稿，但保留已有 Pi 历史。临时会话明确警告对话不可恢复；普通会话不暗示尚无文件的会话一定可以 Resume。
- 初次确认前不停止进程、不移除会话、不删文件；取消或关闭弹窗不执行该动作。
- Delete 保留既有文件校验、回收站和删除失败规则。回收站失败后的永久删除授权仍单独确认，并显示同一目标标题。取消这次额外授权时，文件和已停止会话保留，不恢复先前运行状态。
- 不在命令和 Registry 分别弹重复确认。Fork 等前置限制保持，已被拒绝的动作不先弹无意义确认。
- Stop／Restart 的确认时机、内部清理和应用退出不变。

## Desktop Project 移除

维护者选择收窄行为以消除批量关闭复杂度：**只允许移除没有任何打开会话的 Project**。

- 只要还有归属该 Project 的注册会话，就拒绝移除，提示先关闭全部会话。停止、失败、空闲和临时会话同样计入，不仅检查正在生成的会话。
- 正在 New／Resume 也阻止移除，保留既有创建准入规则。
- 移除不隐式关闭会话，不提供强制或批量关闭，不再弹 Project 关闭确认。
- 空 Project 移除只修改导航元数据，不删除目录和历史文件，不影响其他 Project 的会话。

## 标签页联动

`frostpi.session.closeWithEditorTab` 默认仍关闭：关标签只关视图，不请求 Close。开启后，每个标签关闭沿用单会话具名确认；取消保留会话，不自动恢复已关闭标签。关闭多个标签页仍可能逐个确认，维护者已接受本次不新增批量协调机制。

## 架构约束与验收

VS Code 既有协调器负责命令目标解析；共享 Registry 负责确认和关闭；ClientHost 负责产品原生适配。Desktop Navigation 负责 Project 归属和空项目检查，不自行清理 Runtime。不新增批量关闭 API、跳过确认选项、状态缓存、全局锁、配置、持久化字段或桥接消息。

验收由 Agent 负责：命令接线和共同目标规则；空闲／运行中／临时会话每次具名确认，取消保留会话，确认保留已有文件；确认期间切换选择不改变目标；Delete 的回收站二次授权；Project 所有注册状态均阻止移除且无关闭副作用，空项目正常移除；标签页设置及既有自动清理边界保持。真实宿主弹窗和受控 Pi 的证据单独标记，不能用 mock 或默认标签页关闭测试冒充已验证确认通过。

## 实现结果（2026-11-27）

已按上述范围实现：`frostpi.closeSession` 登记于 `apps/vscode/package.json`（标题 FrostPi: Close Session，无默认快捷键）；命令层沿用 Stop／Delete 的目标解析，关闭确认统一收在共享 `SessionRegistry`（`apps/pi-client/src/host/SessionRegistry.ts` 的 `confirmClose`，含空闲、空临时会话与 Delete 回收站失败的具名二次授权）；Desktop 移除有注册会话的 Project 会被拒绝，旧的批量关闭循环已删除。模块契约同步：`apps/pi-client/src/host/session-lifecycle.SPEC.md`、`apps/desktop/SPEC.md`，以及 CHANGELOG 与两份 README。

验证结果：目标行为用例（Close／Delete 具名确认、目标固定、临时会话警告、Project 拒绝移除等）先行失败后通过；`pnpm check` 全仓通过（脚本 13、pi-rpc 44、provider-usage 162、共享客户端 457、VS Code 469+1 跳过、Desktop 229 项）；隔离 Extension Host E2E 通过，明确记录 `confirmedSessionClose: "not-exercised"`；独立代码审查无实质新缺陷。维护者 F5 人工验证 Rename、Close 等命令及具名确认的接受／取消路径（2026-11-27）通过。**仍未验证：Desktop 系统弹窗冒烟**（Close 确认与拒绝移除 Project），需要另跑 Desktop 应用；issue #22 的 Ctrl+F 会话检索不在本范围，GitHub issue 因此保持开启。

状态复核（2026-11-29）：I6 的 Desktop GUI/剪贴板自动检查不覆盖本节的具名弹窗，不能据此将 #22 改为已验。复用现有 smoke 的 `--native-dialogs` 前须先修正旧 Project 移除断言：它仍期待通过确认移除带注册会话的 Project，与本 SPEC 的拒绝移除规则相反。该测试修正尚未实施，见 [PLAN I4](merge-0.17.1.PLAN.md)。
