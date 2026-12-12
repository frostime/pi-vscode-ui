# 系统通知：核查证据与实现方法

状态：已实施；自动化及原生验收范围见 §3。目标见同目录 `native-notification-delivery.TARGET-SPEC.md`。路径相对仓库根目录。

## 1. 已确认事实与未验证边界

核查基线：`ef9a693727dbf7766e8a3bf361be62b31d530763`；2026-12-12，Windows/MSYS；核查时产品源码无本地修改。

### 回合错误漏提醒

- `apps/pi-client/src/core/sessions/SessionRuntime.ts`：`#applyConnectionEvent` 在 `agent_settled` 前记住正在收束的回合，在投影后仅对 `settledTurn.status === "completed"` 调用 `onAgentTurnCompleted`。主动中止由 `#abortRequested` 和回合状态排除。
- `apps/pi-client/src/core/sessions/SessionViewState.ts`：`agent_settled` 把 Session 设为 `ready`，不论回合是否为错误。
- `apps/pi-client/src/core/conversation/ConversationProjection.ts`：`#endAgentAttempt` / `#settleAgentTurn` 已拥有尝试、重试和最终 `error` / `completed` / `aborted` 的投影逻辑。
- `apps/pi-client/src/host/SessionRegistry.ts`：`#handleRuntimeChange` 的失败通知只识别 Session 进入 `failed`；`#createRuntime` 的结束 hook 只接正常完成。

一次性复现基于现有 Registry 通知测试，在受控子进程中增加以下事件序列：prompt 被接受 → `agent_start` → assistant `message_end`（`stopReason:"error"`，无敏感内容）→ `agent_settled`，且不退出子进程。通知开启、窗口失焦，先验证回合为 `error`、Session 为 `ready`，再要求通知调用数增加一次。

复现实际输出：

```text
AUDIT { sessionStatus: 'ready', turnStatus: 'error', notificationCount: 2 }
AssertionError: expected "vi.fn()" to be called 3 times, but got 2 times
```

这里的 2 是同一用例此前已有的通知，新增错误回合没有贡献第 3 次调用。临时脚本位于本机 `tmp/notification-audit/`，不作为后续执行的必要资产；新会话可按上述事件序列在现有测试中重新构造。

### Desktop 过早确认成功

依赖由 `apps/desktop/src-tauri/Cargo.lock` 锁定为 `tauri-plugin-notification 2.8.1` → `notify-rust 4.19.0` → `tauri-winrt-notification 0.8.1`。

锁定插件的 `src/desktop.rs` 中，Windows 的普通 `show` 调用 `build()` 后启动异步任务；任务内 `let _ = notification.show()` 丢弃结果，外层立即 `Ok(())`。FrostPi 的 `apps/desktop/src-tauri/src/native.rs` 因而只能捕获准备错误，`apps/desktop/src/main/desktopHost.ts` 随后返回 `true`，Registry 不走备用提示。这是确定的控制流缺口，不是已实测某个 Windows API 错误。

已继续检查下层库：`notify-rust 4.19.0/src/windows.rs::show_notification` 调用 toast 的 `show()` 并传播返回错误；`tauri-winrt-notification 0.8.1/src/lib.rs::Toast::show` 返回 Windows `ToastNotifier.Show` 的调用结果，不等待用户点击或消除通知。直接使用该层能消除插件的后台结果丢弃，但仍不能保证捕获 Windows 后续异步错误或证明横幅显示。

依赖源码可通过 Cargo registry 中上述包/版本定位；本机缓存路径不是实施前提。若锁文件版本发生变化，重新读取对应版本，而非套用上述判断。

### 已有测试与证据范围

以下命令在基线上通过，共 6 个选中的测试：

```bash
pnpm --dir apps/pi-client exec vitest run test/host/SessionRegistry.test.ts -t 'uses experimental notifications'
pnpm --dir apps/desktop exec vitest run test/desktopHost.test.ts test/desktopBackend.test.ts -t 'notification'
pnpm --dir apps/vscode exec vitest run test/unit/showWindowsToast.test.ts
```

它们确认现有完成/输入/进程失败选择、Host 的准备失败映射，以及 Extension 的脚本执行结果；没有覆盖最终回合错误和真实 Windows 投递。这组基线结果不含产品修复后的验证。

## 2. 实现路线

先修已复现的共享漏提醒，再用现有 Windows 库替换过早报告成功的发送路径。OMP 状态问题单独构造最小复现并判断能否局部修正。每项修改必须能指出它消除的具体误报、漏报或交互风险。无需为通知引入重试、持久化、焦点监控或新的后台任务。

### 2.1 Runtime 发布运行结束结果，Registry 决定提醒

在 `SessionRuntimeHooks` 中，用携带结果的运行结束 hook 替换成功专用的 `onAgentTurnCompleted`：

```ts
onAgentRunSettled?(runtime: SessionRuntime, outcome: "completed" | "error"): void;
```

这里的运行结束指公共 `agent_settled` 边界，不是每个 prompt 的结束。参数是最后收束回合的结果，不是对本次连续执行所有回合的汇总。名称和注释必须让调用者看到这个粒度。

在 `#applyConnectionEvent` 现有收束位置，保留“收束前正在 streaming 的最后回合 id”与主动 abort 判断；投影结束后，若该回合最终为 `completed` 或 `error`，发布对应结果。不要在 `message_end`、`agent_end`、普通 OMP `prompt_result` 或自动重试失败事件上提前通知。沿用现有生命周期状态避免重复通知，不增加另一套已通知回合集合。

Registry 的 `#createRuntime` 绑定新 hook，保留未纳入集合的 process Fork 屏蔽。`#showSystemNotification` 区分回合错误与进程失败，回合错误沿用当前/后台会话两种通用文案，不含原始错误。两种失败的备用提示都走错误级别。保留现有开关、两次焦点检查、输入和进程失败触发条件。同步更新 Runtime 与 OMP 测试中的 hook。

### 2.2 OMP：只修正明确归属的终态

`SessionRuntime.ts` 在排队时经 `OmpPromptCompatibility.track` 登记请求与 `queuedId`。`ConversationProjection.ts` 的 `#promoteNextQueuedPrompt` 和 `#tryPromoteQueuedUserMessage` 消费队列项后会创建新回合。此后若只有 `prompt_result` 报错误或中止，Runtime 仍尝试删除原队列项，未将结果写入新回合。随后的公共收束可能把仍在运行的回合判成完成。源码可推导这条路径，尚未实测真实 OMP 是否产生该序列。

先用现有 `OmpSessionRuntime.test.ts` 复现 A16：A 运行时排入 B，A 完成，B 经 `agent_start` 提升；不发送 assistant 终态消息，仅返回 B 的 `prompt_result { agentInvoked:true, status:"error" | "aborted", sessionSettled:true }`。分别验证 B 的状态和提醒。另测未提升就被恢复移除的 B 迟到返回中止、`sessionSettled:false`，A 必须继续运行。

受控 OMP 已复现。两条正常提升路径都让回合沿用原队列项的唯一 ID，Runtime 只对同一 ID 调用 `completeTurn`，无需另建映射。恢复期间仅用于更新队列显示的消耗不转移身份。`removeQueuedPrompt() === false` 也可能源于 abort 或恢复，不能据此改写活跃回合。

仅 `sessionSettled:true` 或独立 `session_settled` 进入公共收束路径。保留现有“三个成功回合仅提醒一次”的测试。A13–A14 覆盖普通 assistant 终态与混合结果；准入失败或被丢弃的请求不产生额外通知。

### 2.3 Desktop：在现有原生线程直接提交

推荐在 `apps/desktop/src-tauri/Cargo.toml` 的 Windows 依赖中直接使用已锁定的 `tauri-winrt-notification = "=0.8.1"`。在 `native.rs` 的 `systemToast` 分支用 `Toast::new(app_id).title(title).text1(body).sound(None).show()`。这条路径只需显示静音通知，不需要 `notify-rust` 注册的点击/消除回调和接收通道。先做最小编译验证，不引入其他发送库。

`main.rs` 已在独立线程执行 native 操作。直接传播 `show()` 的同步结果，成功返回 `Ok(Value::Null)`，错误使用固定脱敏文案。沿用 `nativeResult` → `backend.ts` Promise → `desktopHost.ts` 的布尔结果；将 `shown` 等名称改为表达提交成功。不改变 Extension 发送路径，不增加 IPC。

- MSI 使用 `app.config().identifier`（当前 `io.github.frostime.frostpi`），核对新构建的开始菜单快捷方式 `System.AppUserModel.ID`，不拿旧 probe 产物作证。保留现有 `target/debug`、`target/release` 开发路径的 `Toast::POWERSHELL_APP_ID`，不扩展 ZIP 支持。
- 移除不用的通知插件注册及依赖，更新 Cargo.lock，不升级无关包。`apps/desktop/scripts/native-notices.mjs` 的 `nativeNoticesText()` 通过 `cargo metadata --locked --offline` 动态生成许可清单；验证生成即可，不手改产物。updater 仍需要 `tauri-plugin-2.7.2.txt`。
- `apps/desktop/scripts/smoke.mjs` 的 Renderer 直调测试只接受明确的权限拒绝或命令不存在，不能将任意异常算通过。

### 2.4 仅对通知备用框检查可见性

`apps/desktop/src-tauri/src/main.rs::publish_window_state` 已将隐藏和最小化都标为不可见。Node 已有 `DesktopTransport.visible()`。建议由 `createDesktopBackend.ts` 把这个实时查询传给 Desktop Host，在现有 `HostWindowService` 加一个仅供通知回退使用的可选判断（如 `canShowNotificationFallback()`，省略表示沿用原行为）。Registry 仅在提交失败且仍失焦时读取它。无需新缓存或窗口监听；不能将不可见伪装成聚焦、将失败伪装成成功，也不能全局屏蔽普通消息。

Desktop 的 `native.message` 是异步操作。对备用提示所用的非等待调用，在适配层就地处理 rejection，沿用固定脱敏错误报告，不重试、不再弹框。保持用户确认操作的返回值和错误语义不变。

## 3. 验证结果与复查方法

2026-12-12，`fix/native-notification-delivery`，文档提交 `86969e0` 上的实现工作区：

- 修复前受控用例确认：Pi 重试耗尽不提醒，OMP 排队回合仅收到错误或中止终态时被判为完成。修复后相关用例通过，包括恢复后迟到的中止不影响其他回合。未连接真实 OMP 或模型。
- `pnpm check` 全量通过（Vitest 1526 通过、1 跳过；工程脚本 13 通过）。锁定依赖 Rust 检查及测试通过（9 项）。`pnpm package:desktop` 与 `verifyArchive` 清单/哈希检查通过；本次 ZIP SHA-256 为 `d34918957eb4c8d6d12080257a184273d6b97212ff1fa0e04d1e98794ec9af56`。
- Desktop Host 的提交失败、重新聚焦、隐藏与备用消息失败由受控测试覆盖。原生同步错误回传已核对调用链，未向 Windows 注入真实提交故障。未操作 GUI，A12 的 smoke 断言未实跑；未安装 MSI，A11 Windows 横幅显示未验证。

复用现有 Registry 通知测试，先按 §1 加入 A1，观察基线失败。用现有受控 Pi 重试和 abort 测试覆盖 A2–A7，按 §2.2 补 OMP。不要连接真实模型或读取用户设置。

在 Desktop 现有组装测试中让提交延后返回、失败或成功，验证 A8–A10、A15 的提示次数、级别、焦点及可见性，覆盖备用消息自身失败。Rust 侧核对实际 `show()` 返回后才发送 `nativeResult`；优先用已有测试边界或一次性受控错误验证，不为模拟 Windows 故障引入产品级注入框架。明确分开“Host 映射通过”和“原生提交已验证”。

建议集中运行：

```bash
pnpm --dir apps/pi-client exec vitest run test/host/SessionRegistry.test.ts test/unit/SessionRuntime.test.ts test/unit/OmpSessionRuntime.test.ts
pnpm --dir apps/desktop exec vitest run test/desktopHost.test.ts test/desktopBackend.test.ts
pnpm --dir apps/vscode exec vitest run test/unit/showWindowsToast.test.ts
pnpm check
cargo check --locked --manifest-path apps/desktop/src-tauri/Cargo.toml
cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --features custom-protocol
```

按 `.dev/docs/testing.md` 准备 JS/renderer 资源。更新 `apps/pi-client/src/host/clientHost.ts`、`apps/pi-client/src/host/session-lifecycle.SPEC.md`、`apps/desktop/SPEC.md` 的受影响契约。同步调整 `apps/vscode/package.json` 和 `apps/desktop/src/renderer/settingsPresentation.ts` 的通知说明，明确包含回合错误，不改变开关或默认值。运行 `node apps/pi-client/scripts/generate-setting-defaults.mjs`，纳入实际生成差异。

### Windows 原生验收

沿用完整 Desktop 构建、打包和 GUI smoke 流程；操作可见窗口或安装测试 MSI 前获得许可。用独立 MSI 身份、安装目录和测试 profile，不触碰正常安装或真实会话。核对快捷方式与发送身份；ZIP 验证不能代替 MSI。

在通知和横幅已开启、勿扰关闭的测试桌面，开启 FrostPi 通知。用受控 Pi 让成功和最终错误分别在窗口失焦后发生，见证横幅、确认文案不泄漏正文，并验证回合错误后仍可继续工作。记录构建身份和观察结果。受限时标明未验证，不修改用户 OS 设置或搭建横幅监控。

## 4. 停止条件

若后续仍需维护第三方补丁、追踪长期历史或修改协议才能处理，先报告实际收益与额外成本，停止扩张。若 MSI 正常完成仍偶发漏弹，先查当次窗口状态、发送身份与 API 返回值。Node 初始聚焦值、首次显示后的状态发布和 Focused 事件中的重新查询只是排查线索，没有复现证据不改焦点链路。
