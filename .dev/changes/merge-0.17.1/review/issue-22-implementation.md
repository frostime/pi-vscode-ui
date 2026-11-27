# #22 实现独立审查

对象：独立分支 `feat/session-close-confirmation` 的实现，起点 `4fc5b23`。审查时在 `wip/session-close-confirmation` 工作树，包含新增的命令测试。subagent 使用零会话上下文，只接收最终需求、基线和代码入口，未改文件或运行测试；主 Agent 已复核主要结论。

## 结论

**无实质性新缺陷。** 符合最终约定：单目标管理命令复用协调器；Close 每次具名确认；Delete 永久删除回退也显示同一标题；Desktop Project 存在任何归属的注册会话就拒绝移除，不批量关闭。没有新增确认绕过开关、Host 能力、持久化状态或全局协调。

已核对的行为与边界：

- 命令只解析一次 id，Registry 按捕获目标关闭，确认期间选中项变化不会转移目标。
- Close 的取消在 dispose／移除前返回；Stop／Restart／内部退出清理不继承新增确认。
- Delete 的第一次确认、停止、回收站失败后的永久删除授权和失败保留路径未重写。
- Desktop 的会话检查在任何导航修改前拒绝；新建和恢复准入仍由既有 `#opening`／`#removing` 管理，没有新增重复状态。
- Desktop 移除不再关闭会话，因此删除其旧批量确认、关闭循环和隐式关闭后的草稿释放是必要清理。空 Project 只移除元数据，不动目录或其他 Project 的前台会话。
- 标签页联动沿用已有单会话关闭，取消后不重建标签页；没有将 Runtime 销毁移交给视图。
- 无人值守 E2E 不伪称验证原生确认，结果明确标注 `confirmedSessionClose: "not-exercised"`。

审查未要求处理未被本次修改的启动／关闭实现细节，也未扩大到批量标签页协调或回滚机制。

## 证据与缺口

主 Agent 完成局部测试、全仓 `pnpm check` 完成日志复核及隔离 Extension Host E2E；具体命令、计数和产物位置见 `.dev/changes/merge-0.17.1/issue-22.METHOD.md`。E2E 后额外核对受控 Pi 已随宿主退出。

真实 Close 原生确认的点击接受／取消及 Desktop 系统弹窗仍需人工／原生驱动验证。静态审查与 mock 通过不等于这些交互已验证。实现 `b641c25` 已按维护者后续授权合入本地 `quasi-main`，未推送；该授权不改变上述验证缺口。
