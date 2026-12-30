# R2 · 扩展插入用户消息后的 Fork 目标身份

## 范围与证据

维护者授权从 `feat/fork-improvements@3be2691` 创建独立分支 `fix/fork-user-entry-alignment`，局部修复正式对账后气泡绑定错误 Pi entry ID 的问题。产品与回归测试提交：`6969048`。纯图片消息的实时 Fork 资格问题已明确降为低优先级，本轮不修；不修改 Fork 协议、辅助进程、源 JSONL、模型策略或正常流式历史刷新频率。

[真实 Pi 探针](../spike/extension-user-message-fork-target.md) 已确认：扩展在 `turn_end` 调用 `pi.sendUserMessage`，随后用户发送 steer，正式对账可能把 steer 气泡关联到扩展消息；实际 Fork 的草稿也随之错误。此前“代码已完成，仅待 GUI 验收”的结论因此不足。没有证据表明这是每次普通聊天都会发生的问题，也没有统计真实用户发生频率。

## 原因与局部修复

`ConversationProjection` 原先只撤销失配后的实时 Fork 资格；`#projectMessageEntry` 仍会按原显示队列认领正式用户 entry。修复单独记录没有新显示槽位的用户交付，让下一次增量认领返回 `reload`，且不修改可见投影。

`SessionRuntime` 继续使用现有的正式历史重建路径：当失配标记已置位时直接读取全量历史，不再先执行冗余增量读取和游标推进。如果快照读取期间又收到用户交付、重新进入 streaming、仍有等待 `api.prompt` 接纳的提交或出现新的乐观提交，则保留失配标记和实时气泡，等下一次正常结束后的安静快照再替换；不会让旧快照清空新气泡或重新放开错误认领，也不会因历史里残留被 `input` 钩子 `{ action: "handled" }` 拦截的 `running` turn 而永久锁死恢复。完整替换后清除失配状态，后续正常消息恢复增量认领。

没有把所有“实时 Fork 暂不可用”的情况都视为消息身份失配。文字转换本身也不证明顺序失配：首次全仓检查发现按内容差异强制重建会改变 OMP 的原命令显示，因此保留基于槽位的判断，既有 OMP 测试不作修改。已接受边界：若扩展插入消息 1:1 抢占已有排队气泡的槽位，且运行在原排队消息送达前提前中止，则在缺少协议关联 ID 时无法与模板/输入转换区分。

## 验证与状态

- 修复前：扩展了原有两项投影测试，均因错误返回 `applied` 失败；新增真实 Pi 回归测试出现重复 steer、扩展消息被错误显示的失败。
- 并发补验：先用真实 Pi 暂缓完整历史结果的消费，再发送新提问；分别覆盖已进入 streaming、仍被真实 `input` 确认钩子阻塞（尚未 `agent_start`），以及确认框点取消返回 `{ action: "handled" }` 后再发正常提问三个窗口。初版静默条件扫描全历史 `turn.status === "running"`，取消窗口实测导致后续正常提问完成后仍拿不到 `sourceEntryId`；改用实时接纳计数与提交序号后，三个并发窗口均验证实时气泡保留、最终用户历史、选中 steer 的草稿及其之前的历史。
- 修复后：`ConversationProjection.test.ts`、`SessionRuntime.test.ts`、`OmpSessionRuntime.test.ts` 共 109/109 通过；真实 Pi 1.11.0 离线集成测试 10/10 通过；聚焦 ESLint 与 `@frostime/pi-client` typecheck 通过（保留既有 Svelte `tabindex` 警告）。
- `6969048` 同树曾通过全仓 `pnpm check`（含双端单测、构建和包体检查）；本次跟进修订已通过上述 `pi-client` 聚焦测试、类型检查、ESLint 及 10/10 真实 Pi 离线验收，不含 Rust/native 或 GUI 验收。
- 尚未合回 `feat/fork-improvements`，未合入 `quasi-main`、未改 `main`、未推送或对外发言。原定双端 GUI 验收仍未完成。
