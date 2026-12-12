# 系统通知方案独立审查报告

- 审查对象：`.dev/changes/native-notification-delivery/native-notification-delivery.TARGET-SPEC.md` 与 `native-notification-delivery.METHOD.md`
- 核查基线：`quasi-main@ef9a693727dbf7766e8a3bf361be62b31d530763`（产品源码无本地修改），核查范围包含共享 `pi-client`、`packages/pi-rpc`、VS Code 适配层、Desktop Rust/Node/打包与 smoke 脚本，以及 `apps/desktop/src-tauri/Cargo.lock` 锁定的 `tauri-plugin-notification 2.8.1`、`notify-rust 4.19.0` 与 `tauri-winrt-notification 0.8.1` 源码。
- 审查范围边界（已由用户确认）：仅面向 Windows MSI 安装场景，不考虑便携 ZIP 版的通知行为；仅输出独立审查结论，不修改产品代码或原方案文档。
- 时间：2026-12-12

## 1. 总体评价

原方案对两个核心问题的定位与仓库现状一致：

1. **最终回合错误漏提醒**：`apps/pi-client/src/core/sessions/SessionRuntime.ts` 在 `agent_settled` 分支只对 `settledTurn.status === "completed"` 调用 `onAgentTurnCompleted`，而 `SessionViewState.ts` 在 `agent_settled` 时将 Session 恢复为 `ready`，`SessionRegistry.ts` 的失败通知只监听 Session 状态进入 `failed`。当最后收束回合为 `error` 且 Pi 进程存活时，确实不会触发任何系统通知。
2. **Desktop 过早确认成功**：锁定源码 `tauri-plugin-notification 2.8.1/src/desktop.rs` 在 Windows 普通 `show()` 中完成 `build()` 后启动后台异步任务并执行 `let _ = notification.show()`，外层立即返回 `Ok(())`。因此 `apps/desktop/src-tauri/src/native.rs` 只能捕获准备错误，`apps/desktop/src/main/desktopHost.ts` 随后返回 `true`，现有 `nativeResult` 通道无法将同步提交错误回传给 `SessionRegistry`。
3. **架构边界与验证分层**：Runtime 负责回合生命周期与结果、Registry 负责通知策略/焦点抑制/文案、Desktop Rust 负责 Windows 通知提交与发送身份，不引入通知队列、重试器或横幅可见性探测，符合 `AGENTS.md`、`apps/pi-client/src/host/session-lifecycle.SPEC.md` 和 `apps/desktop/SPEC.md` 的约束。证据按共享事件、Desktop native/IPC、测试 MSI 身份与真实横幅见证分层，也是合理的。

实施前需要补齐以下问题和取舍，避免引入新的边界缺陷或未预期的桌面端交互问题。

## 2. 已确认的产品边界与审查发现处理

以下方向已与用户对齐，实施和修订方案时直接按此执行：

- **仅覆盖 MSI 安装**：便携 ZIP 版不提供原生通知保证，也不因 ZIP 未注册 AUMID 调整本方案。
- **声音要求**：不要求通知发声，保持静音可接受。
- **OMP 通知粒度与排队终态修正**：保留 `TARGET-SPEC` 的保守粒度（OMP 连续队列全部工作结束后，只按最后收束回合结果通知一次，不追溯汇总早期回合错误）；同时一并修复下文第 3.1 节指出的 OMP 已提升排队回合误判为 `completed` 的边界缺陷。

## 3. 实施前需处理的方案问题

### 3.1 [必须修复] OMP 已提升排队回合在无 assistant 终态消息时，经 `prompt_result` 报错或中止会被误判为 `completed`

**现状机制**：在 `apps/pi-client/src/core/sessions/SessionRuntime.ts` 的 `#applyConnectionEvent` 中，处理 OMP `prompt_result` 的现有逻辑为：

- 首个非排队提交在 `OmpPromptCompatibility` 中登记的目标是 `{ turnId }`；排队提交（`queuePrompt === true`）登记的目标是 `{ queuedId }`。
- 当 `result` 满足 `!result.agentInvoked || result.status !== "completed"` 时，若 `"queuedId" in result.target` 则调用 `this.#conversation.removeQueuedPrompt(result.target.queuedId)`，否则调用 `this.#conversation.completeTurn(result.target.turnId, result.status)`。
- 随后若 `result.sessionSettled` 为真，递归调用 `this.#applyConnectionEvent({ type: "agent_settled" })`。

**缺陷路径**：当排队提交已经被 `agent_start` 提升为正式回合 `T2` 后（`queuedId` 已从队列移除），如果 OMP 未发出带 `stopReason: "error"` 或 `"aborted"` 的 assistant `message_end`，而是直接结束该尝试并发送 `prompt_result { agentInvoked: true, status: "error" | "aborted", sessionSettled: true }`：

1. `removeQueuedPrompt(queuedId)` 返回 `false`（无事发生），`completeTurn` 不会被调用，`T2` 仍处于 `running`；
2. 紧接着合成的 `{ type: "agent_settled" }` 不带 `aborted: true`，`ConversationProjection.#settleAgentTurn(false)` 见 `T2.status === "running"` 且 `#pendingLiveErrorTurnId === null`，会将 `T2` 收束为 `completed`；
3. 按 `METHOD.md §2.1`，此时 `onAgentRunSettled(runtime, "completed")` 会错误地发出“完成”通知。

**原方案盲区**：`TARGET-SPEC` A13/A14 与 `METHOD.md §2.1` 只构造了带 assistant `stopReason: "error"` 的 OMP 序列，未覆盖上述路径。

**建议修法**：在 `SessionRuntime.ts` 的 `prompt_result` 分支中，当 `result.agentInvoked === true`、`"queuedId" in result.target` 且 `removeQueuedPrompt` 返回 `false` 时，不再静默丢弃 `result.status`——若 `status === "aborted"`，在合成收束事件或收束前将其归为 `aborted`；若 `status === "error"`，将当前活跃的 `running` 回合标为 `error`。在 `apps/pi-client/test/unit/OmpSessionRuntime.test.ts` 中补充对应受控序列用例，覆盖“排队回合已提升、无 assistant 错误消息、仅通过 `prompt_result` 返回 `error` / `aborted` 并 `sessionSettled: true`”两种情形。

### 3.2 [待用户确认] Desktop 在窗口隐藏到托盘时，同步提交失败触发的模态 `MessageDialog` 回退行为

**机制事实**：

- 此前 `tauri-plugin-notification` 吞掉了后台 `show()` 错误，Desktop 的 `systemToast` 几乎永远返回 `true`，因此 `SessionRegistry.#showSystemNotification` 的失败回退在 Desktop 端此前实质很少触发。
- 修复后，若 Windows 通知 API 同步返回错误，`systemToast` 返回 `false`，`SessionRegistry` 在窗口仍失焦时调用 `host.window.showInformation` 或 `host.window.showError`（`apps/pi-client/src/host/SessionRegistry.ts`）。
- 在 VS Code 中，这两个方法弹出的是非阻塞角落提示；但在 Desktop 中，`apps/desktop/src/main/desktopHost.ts` 将它们路由到 `options.native.message(...)`，最终在 `apps/desktop/src-tauri/src/native.rs` 调用 `rfd::MessageDialog::new().set_parent(&window).show()`——这是一个带确定按钮、阻塞父窗口的 Windows 原生模态弹窗。
- 当用户点击关闭按钮将 FrostPi 隐藏到系统托盘（`apps/desktop/src-tauri/src/tray.rs::hide` 调用 `window.hide()`）时，窗口并未销毁，`app.get_webview_window("main")` 仍返回 `Some(window)`。若此时通知 API 偶发同步失败，模态弹窗会挂在已隐藏的主窗口上，可能无任务栏入口、被其他窗口遮挡，且在用户点击托盘还原主窗口后可能阻塞主窗口操作，直到找到并关闭该弹窗。

**待决定事项**：实施前需确认在窗口隐藏到托盘（`visible === false`）且 `systemToast` 同步失败时，是否维持现状弹出父窗口模态 `rfd::MessageDialog`，还是在窗口不可见时跳过该模态回退。

**连带代码修正（无论上述如何选择都应处理）**：

- `apps/desktop/src/main/desktopHost.ts` 的 `showInformation` / `showWarning` / `showError` 当前写为 `void options.native.message(...)`，缺少 `.catch(() => undefined)`。在应用关闭或窗口销毁瞬间触发回退时，`nativeCall` reject 会落入 `apps/desktop/src/main/backend.ts` 的全局 `unhandledRejection` 处理器。应补上 `.catch(() => undefined)`。
- `apps/pi-client/src/host/SessionRegistry.ts` 当前的回退级别判断是 `if (event === "failed") showError else showInformation`。新增回合错误事件后，必须显式将回合错误路由到 `showError`，避免落入 `else` 变成 `showInformation`；同时明确回合错误文案是否与 `completed` / `inputRequired` 一致，区分前后台 Session（`backgroundSession`）。

### 3.3 [设计取舍建议补全] Rust 直接依赖：`notify-rust = "=4.19.0"` 与 `tauri-winrt-notification = "=0.8.1"`

`METHOD.md §2.2` 只对比了“继续用插件 / patch 插件 / 直接依赖 `notify-rust = "=4.19.0"`”，未对比已在 `Cargo.lock` 中的更底层包 `tauri-winrt-notification = "=0.8.1"`。

核查两者的锁定源码可知：

| 维度 | `notify-rust = "=4.19.0"` | `tauri-winrt-notification = "=0.8.1"` |
|---|---|---|
| 定位 | 跨平台封装（默认 `z` 特性定义偏 Unix）；Windows 实现仅薄封装 `tauri-winrt-notification` | Windows-only WinRT Toast 封装；FrostPi Desktop 本身已在 `main.rs` 强约束 `Windows x64 only` |
| 运行时额外动作 | 每次 `show()` 都创建 `mpsc::channel()` 并向 WinRT 注册 `on_activated` / `on_dismissed` 回调（FrostPi 立刻丢弃句柄，回调无实际用途） | 不注册无用回调，直接 `Toast::new(app_id)...show()` 返回 `Result<()>` |
| XML 与声音默认行为 | 写入空节点 `text1("")` + `text2(body)`；未设 `sound_name` 时传入 `sound(None)`，生成 `<audio silent="true"/>`（静音） | 直接写 `title` + `text1(body)`；默认 `Sound::Default`，传入 `.sound(None)` 即为静音 |

**建议**：鉴于用户已确认“不需要声音也行”，两条路线均可满足目标：

- 若偏向**最小改动、与旧插件行为完全一致**，保留 `notify-rust = "=4.19.0"`，并在 `Cargo.toml` 显式加 `default-features = false`；
- 若偏向**更干净的 Windows 依赖面、去掉无用 WinRT 回调与空行**，改用 `tauri-winrt-notification = "=0.8.1"` 并显式调用 `.sound(None)`（同时按 `METHOD.md §2.2` 保留 `target/debug`、`target/release` 开发目录回退到 `Toast::POWERSHELL_APP_ID` 的现有开发行为）。

## 4. 实施与文档精确度修正项

1. **许可清单与 `Cargo.lock` 流程修正**：`METHOD.md §2.2` 中“同步调整 Cargo.lock 和该依赖图产生的许可清单”容易让人误以为仓库存在静态 `NATIVE_NOTICES.md`。实际上 `NATIVE_NOTICES.md` 在打包时由 `apps/desktop/scripts/native-notices.mjs` 调用 `cargo metadata --locked --offline` 动态生成；仓库内仅跟踪 `apps/desktop/scripts/licenses/` 下的补充许可文件，其中 `tauri-plugin-2.7.2.txt` 仍被 `tauri-plugin-updater` 依赖，不可删除。实施时先更新 `Cargo.lock`（移除 `tauri-plugin-notification` 并加入所选直接依赖），再验证 `nativeNoticesText()` 在 `--locked --offline` 下正常通过。
2. **A12 与 `apps/desktop/scripts/smoke.mjs` 断言边界**：现有 `smoke.mjs` 直接调用 `window.__TAURI_INTERNALS__.invoke('plugin:notification|notify', ...)` 并断言 `/not allowed|denied/i`。移除插件后该调用会返回 Tauri 未知命令错误；更新 `smoke.mjs` 时应匹配明确的未知命令/权限拒绝报错模式，不可放宽到任意非空错误字符串，避免掩盖脚本调用自身的错误。
3. **设置文案对齐**：`apps/vscode/package.json` 中的 `frostpi.notifications.experimental.enabled` 描述与 `apps/desktop/src/renderer/settingsPresentation.ts` 当前仅列举“回合完成、Session 失败、等待输入”，未提“回合错误”。若本轮坚持不改设置定义（从而不触发 `generate-setting-defaults.mjs` 的生成文件变更），应在 `TARGET-SPEC §2.3` 显式说明设置描述文案暂不修改；若决定同步微调，需按 `AGENTS.md` 重新运行 `node apps/pi-client/scripts/generate-setting-defaults.mjs` 并一并更新 `settingsPresentation.ts`。
4. **后续排查“MSI 正常成功回合仍偶发漏弹”的补充线索**：`METHOD.md §4` 第 3 条列出若修复后仍偶发不弹，应记录焦点、发送身份与 API 结果。核查 Desktop 焦点同步源码发现三个具体检查点可供后续排查优先核对：
   - `apps/desktop/src/main/backend.ts` 将 `focused` 默认初始化为 `true`；
   - `apps/desktop/src-tauri/src/main.rs` 在 `desktop_connect` 首次 `window.show()` 后未主动调用 `publish_window_state`；
   - `main.rs` 在 `WindowEvent::Focused(_)` 中忽略了事件自带的聚焦布尔值，改用 `window.is_focused()` 重新查询。
   本次修复不扩大范围去重构焦点链路，但后续若复现漏弹，这三点应与 Windows 通知设置、AUMID 并列排查。

## 5. 实施前置清单

1. 用户确认第 3.2 节中“窗口隐藏到托盘且同步提交失败”时的回退策略（保留模态 `MessageDialog` 或在不可见时跳过）。
2. 选定第 3.3 节的 Rust 直接依赖（`notify-rust = "=4.19.0"` + `default-features = false`，或 `tauri-winrt-notification = "=0.8.1"` + `.sound(None)`），按 `METHOD.md §4` 先完成最小 Rust 编译与同步返回验证。
3. 实施时按第 3.1、3.2、4 节的修正项补充 OMP 排队终态处理、`desktopHost.ts` 未捕获 rejection 防护、回合错误回退级别及 `smoke.mjs` 断言更新。
