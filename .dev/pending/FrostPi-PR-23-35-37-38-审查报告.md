# FrostPi PR #23、#35、#37、#38 审查报告

审查日期：2026-12-17  
仓库：[frostime/pi-vscode-ui](https://github.com/frostime/pi-vscode-ui)  
执行：GPT-6 Astra，High；ZYP-EEGPC。  
范围：判断四个 PR 的价值、正确性、维护成本及合并条件。**未修改原工作区，未提交、推送、评论或合并 PR。**

## 一、结论

| PR | 审查结论 | 决定性理由 |
|---|---|---|
| [#23](https://github.com/frostime/pi-vscode-ui/pull/23) 大会话近期预览 | **Changes required** | 8 MiB 预算只约束完整行计数，不能限制实际读取和缓存。合法的长图片记录即可突破预算；已用原函数复现。与当前 main 另有源码冲突。 |
| [#35](https://github.com/frostime/pi-vscode-ui/pull/35) 运行中 turn 增量传输 | **代码审查通过，建议作为首个候选** | 未发现需要修改的实质性问题。12 个针对性测试、构建及真实 VS Code Webview 流式交互通过；实际收到 turnPatches。仍须处理文档冲突、检查最终整合 diff。 |
| [#37](https://github.com/frostime/pi-vscode-ui/pull/37) 重启恢复 Session Tabs | **Changes required** | Tab 恢复本身跑通，但自动恢复可见 Tab 会绕过现有 startOnOpen=false。真实 Reload Window 后，Pi 启动次数从 1 增至 2。 |
| [#38](https://github.com/frostime/pi-vscode-ui/pull/38) 独立进程 Fork 等 | **不接受当前核心机制，退回重做范围/设计** | 所有 Fork 都改走没有可交互视图的辅助进程，连原先正常的空闲会话 Fork 也无法完成原生扩展的确认交互。违反项目“不破坏 Pi 原生能力”的边界；按价值审查门禁停止全面深审。 |

这里的“通过”不是 GitHub 当前可以直接点击合并，也不是已经获得合并授权。四个 PR 都已落后当前 main；本报告没有把四项自动组成一个合并批次。

**建议本轮只推进 #35。** #23、#37 有明确修复目标；#38 应先改变核心方案，而不是添加超时或在文档里声明不支持交互。

## 二、审查基线与方法

### 2.1 锁定的提交

以下状态来自本次 GitHub 查询及 Git 引用核验，均为 OPEN、非 Draft，目标分支均为 **main**，不是 quasi-main。

| PR | 已审查 head |
|---|---|
| #23 | `272da120f41343ffadad7c487edc6d9dab8f4835` |
| #35 | `4f018f759daada18ab586dfbd8880fa568856ef0` |
| #37 | `20b36ba673c06aaed4eee8680c951a1c9b511430` |
| #38 | `4a021b870a2c1ba1d02da4f74053b4d34979a06d` |

当前远端 main：`21f8fb1d53912c54818c66a0311b0e3d5066831a`。  
当前远端 quasi-main：`3bff11ce7f03d5f25bfa710609acc6b6ac5419b7`。  
四项共同分叉基点：`6a8807279aeb9f87953b91670fb85551a0b993f6`。当前 main 各有 257 个提交不在这些 PR head 的历史中。

GitHub 返回的 baseRefOid 仍指向旧基点，因此没有把它当作当前 main。当前状态检查列表只有 dependency-review 通过，**不能等同于整套构建、测试及 GUI 检验通过**。

原项目 `H:\SrcCode\playground\FrostPi` 位于 main，工作区干净。本次使用独立临时克隆保存 PR 引用、运行测试，没有切换或修改用户的原工作区。

### 2.2 使用的规则

实际读取了本机 Pi 的 review-code、manage-merge-tasks、review-pr-value、review-code-correctness、review-code-maintainability、write-the-right-tests，以及项目的 AGENTS、贡献约定、Pi parity、双端维护和 VS Code GUI skill。用户所称 manage-merge-task，在本机实际文件名为 **manage-merge-tasks**。

按这些规则，先判断价值和边界，再审代码；影响会话生命周期、协议、持久化或文件读取的改动不能仅按行数归为“小 PR”。因此这四项不适合一次作为同批高风险变更处理。

### 2.3 各项实际改变了什么

| 属性 | #23 | #35 | #37 | #38 |
|---|---|---|---|---|
| 状态/确定性 | 部分历史、完整历史之间增加显式状态 | 增加连接级增量基线和 turn patch 合并 | 增加恢复面板与会话 ID 的绑定 | 增加待完成 Fork 操作及辅助 runtime |
| 执行/并发 | 大文件先解析尾部，再按需完整读取 | 隐藏页面也接收增量；不改变模型执行 | 恢复可见 Tab 可触发启动 Pi | 所有 Fork 都增加独立 Pi 进程 |
| 持久化/生命周期 | 预览不改 Pi 会话文件 | 无新持久化内容 | 保存 Tab 的 sessionId；注册恢复入口 | Fork 成功后才公开新会话 |
| 依赖/契约 | 依赖 JSONL 行、分支 parent 链与活动叶节点 | 主机与 UI 同步扩展桥协议 | 依赖 VS Code serializer/setState | 扩展 Hook、模型状态及会话启动行为参与 Fork |
| 失败语义 | 不能建立可信预览时回退，但预算失效 | 发送失败等场景保留快照恢复 | 丢失会话可关闭恢复 Tab；启动失败被吞掉 | 提供取消，但原生确认请求无法被回答 |
| 资源/规模 | 目标是限制大文件打开成本，现有实现未兑现 | 减少重复序列化/传输，增加少量连接内缓存 | 限前 32 类 Tab 自动恢复，后台 Tab 延迟启动 | 额外进程、启动开销；等待 Hook 时可长期悬挂 |
| 信任/权限 | 读取本地内容，无新增外部权限；不能信任行长度 | 无新外部权限 | 无新外部权限，但启动策略改变 | 无新外部权限；问题在原生交互能力丢失 |

均未发现必须迁移用户会话文件才能回退的设计。不过，#38 的会话操作行为变化明显，不能因为磁盘格式可回退就视为低风险。

## 三、PR #23：预览方向合理，读取预算实现不正确

### 3.1 价值和实现

大文件打开时先展示可信的近期上下文，而不是立即完整装载，是有实际收益的。实现依据活动叶节点及 parent 链选择近期用户轮次，不简单把文件尾部当成活动分支；完整历史和树操作仍走完整加载。这个方向可以继续。

### 3.2 阻断项：预算没有约束物理读取及 carry 大小

**等级：Major。**

固定位置：[historyWindow.ts，第 29–49 行](https://github.com/frostime/pi-vscode-ui/blob/272da120f41343ffadad7c487edc6d9dab8f4835/apps/pi-client/src/core/sessions/historyWindow.ts#L29-L49)。

读取器每次从文件末尾读取 1 MiB，但：
- 外层循环只判断文件前面是否还有内容。
- 遇到尚未完整的 JSONL 行，会把前一个块继续拼接到 carry。
- 预算计数发生在取得完整行之后，而不是 read 之前或 carry 增长时。

因此，单条消息超过预算时，读取器必须先把这一整行读完，才会判定“不能提供预览”。这不是异常文件专属场景：项目默认允许单张 10 MiB 图片，base64 后即可超过 8 MiB；一条消息也可以包含多张图片。

**复现实验：**直接提取 PR 的原函数，使用一个约 12 MiB 的图片 data 字段构造 JSONL，记录文件句柄的实际 read 字节数。该字段解码约 9 MiB，未超过默认单图限制。函数逻辑未修改。

```json
{
  "fileBytes": 12583101,
  "budgetBytes": 8388608,
  "readBytes": 12583101,
  "readCalls": 13,
  "cursor": null
}
```

结果说明：设置为 8 MiB 的预览读取，实际读完了约 12 MiB 的文件，最终仍返回 null。更长的记录会带来更大的读取量和拼接缓存。这个实验只证明预算失效，**没有把单次运行耗时当成界面卡顿或性能基准**。

现有 7 个原始单元测试全部通过，但其小型样本没有跨越真实的 1 MiB 分块边界，也没有断言实际读取字节和 carry 上限，所以无法发现此问题。

### 3.3 建议的最小修法

让预算约束实际读取量和未完成行缓存，而不是仅约束解析完成的行。到预算即停止：预算内能够建立可信游标就返回预览，否则明确回到延迟加载状态。不要为了获得跨预算的上一条记录 ID 而继续无限向前读取。

补两类边界测试即可起步：
1. 一个合法但大于预算的消息行，断言物理读取和缓存都受限。
2. 换行跨越 chunk 边界，预算内仍能恢复正确活动分支。

另外，与当前 main 合成时，`SessionRuntime.ts` 有真实源码冲突。这一部分尚未裁决，**不能把本次针对性测试解释为当前 main 上已完整整合通过**。本次没有运行 #23 的真实 GUI 或完整主机测试。

## 四、PR #35：代码审查通过，当前最适合先推进

### 4.1 改动与价值

它不是改变会话/模型状态，而是在桥接层增加 turnPatches：运行中仅传输改变的 step，UI 合并后保留未变化的对象。隐藏但保留的页面继续接收增量，重新展示不必无条件重发快照。

实现没有把所有恢复场景一并“优化掉”：
- 传输失败不推进成功基线；
- 页面 ready/remount、所有权变化等场景仍走快照；
- 删除或重排不勉强套用普通追加补丁；
- structuredClone 相关测试覆盖了消息跨页面后不共享对象引用的情况。

主要实现参考：[collectionDelta.ts](https://github.com/frostime/pi-vscode-ui/blob/4f018f759daada18ab586dfbd8880fa568856ef0/apps/pi-client/src/host/bridge/collectionDelta.ts)、[WebviewConnection.ts](https://github.com/frostime/pi-vscode-ui/blob/4f018f759daada18ab586dfbd8880fa568856ef0/apps/pi-client/src/host/bridge/WebviewConnection.ts)、[applyHostMessage.ts](https://github.com/frostime/pi-vscode-ui/blob/4f018f759daada18ab586dfbd8880fa568856ef0/apps/pi-client/src/ui/bridge/applyHostMessage.ts)。

### 4.2 本次验证

在“当前 main + #35 自动合成源码”的独立目录中：
- WebviewConnection：**8/8 通过**，含发送失败、隐藏页面及恢复路径。
- collectionDelta：**4/4 通过**。
- `pnpm build:vscode`：通过。
- 通过项目 GUI launcher 启动**真实、隔离的 VS Code**，命令面板创建会话，在 Message Pi 输入框发送 `stream-084`，使用 fake Pi 返回流式响应。
- Webview 展示完整 Streaming response，最终回到 ready；在真实页面的桥消息监听中记录到 **3 次 turnPatches**，不是只验证工具函数。

```json
{
  "realWorkbench": true,
  "fakePi": true,
  "streamedResponseVisible": true,
  "turnPatchesReceived": 3
}
```

没有复用作者声称的字节数或耗时作为本报告实测。未测真实模型服务、Desktop 实际运行、多窗口长时间压力。因此结论是针对已检查逻辑和 VS Code 路径的通过，不是所有宿主和负载的性能保证。

### 4.3 合并前剩余工作

当前 source 自动合成无代码冲突，但 CHANGELOG 和桥协议规格存在冲突。维护者需要裁决文档、版本号，检查最终 diff，再执行对应测试。**目前没有发现要求重构或修补源代码的阻断项。**

GUI 首次查找命令需要 Esc→F1 刷新命令面板，使用了现有 skill 的处理方式。这是已知冷启动命令索引问题，不作为 #35 的缺陷。

## 五、PR #37：恢复能力可用，但自动启动违反现有设置

### 5.1 已确认有效的部分

Tab 的会话 ID 通过 Webview state 持久化；恢复器重新关联已有会话，而不在 Webview 再保存一份对话或草稿。实现为前 32 个 Session Tab 类型注册恢复器；更多 Tab 仍可使用，但不承诺重启恢复。

**真实 VS Code 中单个 Session Tab 在 Reload Window 后恢复成功。** 不是只从 serializer 注册或 mock 测试推断功能可用。

### 5.2 阻断项：startOnOpen=false 仍会启动 Pi

**等级：Major，涉及用户启动策略。**

固定位置：[SessionWebviewCoordinator.ts，第 135–156 行](https://github.com/frostime/pi-vscode-ui/blob/20b36ba673c06aaed4eee8680c951a1c9b511430/apps/vscode/src/extension/webview-host/SessionWebviewCoordinator.ts#L135-L156)。

恢复函数先绑定面板，再无条件构造 `startIfStopped(sessionId)`。面板已经可见就立即启动，否则在首次可见时启动。这条路径没有检查 `frostpi.session.startOnOpen`。

既有设置的描述是：当存在此前选中的会话时，控制 FrostPi 激活时是否启动它的 Pi 进程。原来的初始会话恢复会检查它；`startIfStopped` 本身不检查，因为显式选择/启动本来可以绕过“自动启动”限制。

PR 把**系统自动恢复的可见 Tab**当成用户明确选择会话，新增了一条绕过设置的自动启动入口。

### 5.3 真实重载复现

只在本次测试的隔离配置中设置：
- `frostpi.session.startOnOpen=false`；
- fake Pi 的持久化会话 fixture。

随后：
1. 显式创建会话并发送消息，确保会话已持久化。
2. 从 Session actions 打开编辑器 Tab。
3. 执行 VS Code 的 **Developer: Reload Window**。
4. 核对恢复后的 Tab、设置、进程启动计数和 PID。

结果：

```json
{
  "realWorkbench": true,
  "fakePi": true,
  "restoredTabVisible": true,
  "startOnOpen": false,
  "beforeStarts": 1,
  "afterStarts": 2,
  "processRestarted": true
}
```

因此，“false 时不自动启动”不再成立。原始配置仍为 false，不是测试重载时丢了设置。测试不调用真实模型，不代表产生了真实 API 费用；它证明的是 Pi 进程生命周期变化。

23 个相关测试及 VS Code 构建通过，但它们没有覆盖这个真实启动策略组合。

### 5.4 最小修法与需说明的边界

区分“恢复界面”与“用户明确启动/选择会话”。自动恢复可见 Tab 时应遵守所属工作目录的 startOnOpen 设置；false 时可以恢复一个尚未启动的 Tab，之后用户明确操作再启动。

如果作者确实要定义“只要恢复可见 Tab，就忽略 startOnOpen”，那就是对既有设置语义的改变，需要维护者明确决定并更新描述，不能悄悄作为实现细节进入。**本报告建议保留旧设置语义。**

修复后至少验证 false/true、一个可见 Tab 加后台 Tab 的真实重载。本次没有验证多个编辑器组、32/33 边界的真实重启和用户显式关闭 Tab 后的所有组合，不把单 Tab 成功扩大为这些场景全部通过。

## 六、PR #38：核心机制不应按现状合并

### 6.1 为什么不是“有一个角落待补”

让正在运行的会话 Fork 时不打断原进程，以及在原编辑器组放置新 Tab，都有价值。问题在于，为实现这些目标，它把**所有 Fork，包括空闲会话的普通 Fork**，统一改到暂不公开的辅助 Pi runtime。

项目明确要求兼容 Pi 原生扩展。这一机制使扩展的正常交互变得不可完成，不是增加一条测试或报错就能恢复。

### 6.2 确定的调用链

固定源码：
- [所有 Fork 进入独立进程路径，SessionRegistry.ts 609–621](https://github.com/frostime/pi-vscode-ui/blob/4a021b870a2c1ba1d02da4f74053b4d34979a06d/apps/pi-client/src/host/SessionRegistry.ts#L609-L621)。
- [Fork 完成前的辅助 runtime，644–668](https://github.com/frostime/pi-vscode-ui/blob/4a021b870a2c1ba1d02da4f74053b4d34979a06d/apps/pi-client/src/host/SessionRegistry.ts#L644-L668)。
- [待完成 Fork 的变化和 UI 相关回调被抑制，935–943](https://github.com/frostime/pi-vscode-ui/blob/4a021b870a2c1ba1d02da4f74053b4d34979a06d/apps/pi-client/src/host/SessionRegistry.ts#L935-L943)。

本机安装的官方 Pi 1.10.0 自带 `examples/extensions/confirm-destructive.ts`，其中 `session_before_fork` 会等待 `ctx.ui.select`，让用户选择是否创建 Fork。官方 `docs/rpc-extension-ui.md` 说明 RPC 模式 hasUI 为 true，交互式请求会等待相应的 extension_ui_response。官方项目：[earendil-works/pi](https://github.com/earendil-works/pi)。本次依据的是本机 **1.10.0 随包源码和文档**，不是假设线上 main 与它完全相同。

把这些与 PR 的调用路径对照：
1. 用户在正常的空闲会话上点击 Fork。
2. 辅助 Pi 进程加载同一个扩展，触发 before_fork。
3. 扩展发出确认请求并等待回复。
4. 辅助 runtime 尚未作为会话公开，变化被过滤，没有面板接收并回答这个请求。
5. Fork 无法完成；用户最多取消此次 Fork。

PR 规格本身也承认这段阶段没有用于扩展交互的视图。**这里的缺陷由静态调用链和官方协议共同确认；本次没有执行带该扩展的真实 Pi 端到端 Fork。**

已有忙碌会话的独立进程路径可能已存在类似限制，但这次把限制扩展到了原先可交互的空闲 Fork，因此不能当作完全无关的历史问题。

### 6.3 测试变化不能证明兼容性

对照前后 `SessionRegistry.test.ts`：
- 之前的案例会等待 pendingExtensionUi 出现，再用 respondExtensionUi 回答确认，验证 Fork 完成。
- PR 将这条确认成功路径移除。
- 新案例等待 fork-asked 文件标记，再测试 cancelFork。

新测试证明“等待中的 Fork 可以取消”，不再证明“原生扩展的确认可以回答且 Fork 成功”。因此即使这些测试通过，也不能用于支持原生兼容性未变。

### 6.4 处理建议

**拒绝当前“所有 Fork 都走隐藏辅助进程”的核心方案，不是否定所有子功能。**

最小范围调整是保留已经能正常交互的空闲 Fork 路径。若必须连空闲 Fork 都保持源进程完全不变，应先设计并验证辅助操作拥有的交互请求如何展示、回答及取消，然后再审。不能以自动同意、屏蔽扩展 Hook、短超时或文档提示替代原生能力。

同组打开、运行中消息的 entry 定位、模型与 thinking 状态继承，可以作为明确的独立范围重新评估，但本报告**没有为拆出的实现预先背书**。

按照价值/边界门禁，本次在确认上述不兼容后停止对全部次要改动的全面深审，没有运行 #38 的完整测试和构建。结论不是“只剩这一处问题”，而是当前核心方案已经不满足进入下一阶段的条件。

## 七、合并候选与相关 PR

- **本轮建议候选只有 #35。** 它仍需处理当前 main 的文档冲突并检查最终整合结果。没有执行合并。
- #23 先修读取预算并解决 SessionRuntime 冲突；#37 先解决自动启动语义。这里只列重新审查条件，不把它们排成已批准的后续批次。
- #38 当前方案退回。#36、#39、#40 已关闭并整合到 #38，不是需要先合并的缺失前置项。
- #13 已合并，是现有会话/Fork 基础，不需要重复纳入。
- 未发现四项之间必须依次合并的硬依赖。桥协议版本号不能用作推定合并顺序；当前主线与这些历史 PR 的版本声明需要维护者在实际集成时统一。
- #55、#56、#57 的 GUI/样式/打包工作已在当前基线内，不是本轮待审 PR。

四项都修改了一些贡献约定要求维护者统一处理的发布/CHANGELOG 文本。建议整合时由维护者裁决，避免把历史发布记录直接叠加；这不是上述功能判定的主要依据。

## 八、验证清单与证据

### 8.1 实际完成

| 对象 | 方法 | 结果 |
|---|---|---|
| #23 原函数 | 超预算单行 JSONL，统计实际 fs read | 8 MiB 预算实际读取 12,583,101 B，确认缺陷 |
| #23 原始单元测试 | 提取原 source/test，在隔离最小配置运行 | 7/7 通过，说明原测试未覆盖实际 IO 边界 |
| #35 与当前 main 的自动合成源码 | WebviewConnection、collectionDelta | 8 + 4 测试通过 |
| #35 | pnpm build:vscode | 通过 |
| #35 | 真实隔离 VS Code、Message Pi 输入、fake Pi 流式返回 | UI 完整显示，实际收到 3 次 turnPatches |
| #37 与当前 main 的自动合成源码 | SessionPanelManager、createWebviewHtml、hostBridge、SessionWebviewCoordinator | 23/23 通过 |
| #37 | pnpm build:vscode | 通过 |
| #37 | 真实 Developer: Reload Window | Tab 恢复；false 设置仍触发 Pi 重启，确认缺陷 |
| #38 | PR 路径、前后测试、Pi 1.10.0 官方示例与 RPC UI 协议 | 确认原生确认交互无可完成路径 |

环境：Node v24.12.0，Vitest 4.1.10。依赖在隔离克隆中通过 frozen lockfile、offline、ignore-scripts 安装，复用本地缓存。

**合成源码的含义：**用 Git 对当前 main 和各 PR 做自动三方合成。#35、#37 的源码无冲突，构建及测试针对该源码；文档冲突没有替作者裁决，合成树不是已经完成 rebase 的可提交分支。#23 有源码冲突，所以未作同等级整体运行。

### 8.2 证据位置

本次隔离证据目录：

```text
C:\Users\EEG\AppData\Local\Temp\frostpi-review-ff4a82b1\review-evidence
```

关键文件：
- `pr23-bounded-read.json`、`check-history-budget.mjs`、`pr23-unit-tests.txt`
- `pr35-host-tests.txt`、`pr35-delta-tests.txt`、`pr35-build.txt`、`pr35-gui.mjs`、`pr35-gui.json`
- `pr37-tests.txt`、`pr37-build.txt`、`pr37-gui.mjs`、`pr37-gui.json`

GUI 使用专属临时用户配置和假 Pi，不接管用户日常 VS Code；测试结束均通过 launcher 清理。原仓库工作区复查仍干净。

### 8.3 本报告不声称完成的验证

未运行四个 PR 的全量测试矩阵；未测试真实模型服务或真实 API 费用；未进行 Desktop 原生宿主运行；未为 #23 解决冲突后做全流程验收；未执行 #38 官方确认扩展的端到端实验；未完成多窗口、多编辑器组和长时间压力测试。

这些限制不会削弱已直接复现的 #23、#37 问题，也不把 #38 的确定调用链缺陷降格为随意猜测。但它们限制了“没有发现其他问题”的覆盖范围。
