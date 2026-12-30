# 扩展插入用户消息后，Fork 目标错配的真实 Pi 验证

## 结论与边界

在 `feat/fork-improvements@3be2691`（产品代码 `c679279`）、Windows、Pi 1.11.0 上，使用真实 SessionRegistry、SessionRuntime、RPC、Pi Agent 循环与会话文件复现了错误关联，并实际执行 Fork 得到了错误草稿。没有操作真实 GUI；网络模型替换为本地离线 provider，扩展和历史均为合成测试材料。没有修改产品代码，也没有证明真实用户发生频率或某个已安装扩展必定触发。

这份记录只确认缺陷可达性，不授权修复、合并或对外发言。

## 具体触发过程

以 `apps/pi-client/test/host/parallelFork.real.test.ts` 的隔离 launcher、测试 Host、种子历史及离线 provider 为基础运行一次性探针：

1. A 发送 `Hold the source reply`，provider 暂停完成回复，让 A 保持 streaming。
2. 在结束这次回复之前启用扩展的一次性 `turn_end` 处理器。处理器通过公开 API 自动提交消息：
   ```ts
   pi.on("turn_end", () => {
     if (!injected) {
       injected = true;
       pi.sendUserMessage("extension injected", { deliverAs: "steer" });
     }
   });
   ```
3. 放行 A 的第一条回复，等待扩展消息真正进入下一轮模型调用。第二次模型调用暂不完成，给用户补充要求留出确定的操作窗口。
4. 通过 `registry.sendPrompt(sourceId, "my steer", [], "steer")` 发送普通 steer，再放行第二条回复，等待整个 Agent 运行结束和正式历史对账。
5. 读取真实源 JSONL，并核对每个用户气泡的 `sourceEntryId`。使用错误气泡实际携带的 ID 调用 `registry.forkMessage`，按正常扩展确认流程答复并读取 B 草稿。

文件门闩仅控制离线模型回复结束的时机，没有伪造 RPC 消息、修改 Pi 历史或直接调用投影内部函数。

## 实测结果

| 气泡文字 | 关联 ID 对应的真实 Pi 消息文字 |
|---|---|
| `Hold the source reply` | `Hold the source reply` |
| `my steer` | `extension injected`（错误） |
| `my steer`（重复气泡） | `my steer` |

选择前一个 `my steer` 气泡的 ID 实际执行 Fork 后，B 的草稿为 `extension injected`；B 历史止于扩展消息之前，而不是用户补充要求之前。

第二次运行单独写出并核对了上述映射和实际 Fork 结果；第一次只有测试通过摘要，不作为独立复现证据。第二次运行约 3 秒，不涉及 GUI 或在线模型调用。合成会话及一次性运行器、原始日志已清理。

## 代码位置与后续判断

`apps/pi-client/src/core/conversation/ConversationProjection.ts` 的 `#disarmLiveForkTracking` 能关闭不可靠的实时 Fork 资格，但 `#projectMessageEntry` 仍通过 `#takeEligibleLiveTurnId` 按显示队列认领正式用户 entry，没有在失配后拒绝认领。`apps/pi-client/src/ui/features/conversation/forkMessageClient.ts` 随后优先发送该 `sourceEntryId`，绕过实时查找保护。

维护者随后授权在独立分支做局部修复，复用正常对账点的权威全量重建，不新增流式期间的刷新；实现和验收见 [R2](../revisions/R2-user-entry-alignment.md)。纯图片实时 Fork 的另一项审查发现已被维护者降为低优先级，不作为其 GUI 验收阻塞项。
