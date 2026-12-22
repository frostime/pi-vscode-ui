---
created: 2026-12-22
updated: 2026-12-23
source: https://github.com/frostime/pi-vscode-ui/pull/25
---

# PR #25: Make Pi prompts easier to read and show the system prompt

## 处理结论

- **最终动作**：只读 Session Context 查看器已实现并合并到本地 `quasi-main`（功能 commit `d99fa38`，merge commit `3506f27`，尚未推送）。待推送或发版确认后发布下方回复并关闭 PR #25（参照 PR #30 的处理方式）。
- **核心依据**：
  - `main` 已在 `6126c38` 通过 `ExtensionUiPrompt.svelte` 解决长提示词可读性；
  - 不在 FrostPi 核心中硬编码单个第三方扩展（`@juicesharp/rpiv-ask-user-question`）未文档化的 RPC 降级字符串解析，也不为未合并的个人 fork 约定改写核心取消生命周期契约；
  - 认可查看 system prompt 的需求，但不走阻塞式 `ctx.ui.select(..., ["Close"])` 弹窗，由我们独立做成只读的会话 Context 查看器。

## 待发布关闭回复草稿

> 已合并至本地 `quasi-main`（`3506f27` / 功能提交 `d99fa38`）；推送或发版前若 rebase 导致 hash 变化，请同步更新。

```markdown
Hi @kyuz0,

Thank you for putting this PR together, along with the tests and documentation updates. After careful review, we have decided to **close this PR without merging**.

### Core reasons

FrostPi aims to stay a **general-purpose Pi RPC client** with a clean core runtime and UI pipeline that follows Pi's generic RPC contracts. The main parts of this PR conflict with that boundary in two ways:

- **Relying on fragile, undocumented third-party string formatting (`matchQuestionSelect.ts`, `SessionRuntime.ts`)**  
  Because Pi's `extension_ui_request` RPC events do not carry extension identity or structured choice fields, this PR reconstructs structured cards by matching running `ask_user_question` tool arguments against `@juicesharp/rpiv-ask-user-question`'s internal RPC-fallback string concatenation. Depending on an upstream extension's undocumented text formatting is inherently brittle—any formatting tweak upstream breaks it silently—and accepting it sets a precedent of maintaining per-extension text-sniffing patches inside FrostPi.

- **Compromising core lifecycle cleanliness for a private fork convention (`ExtensionUiCoordinator.ts`, `SessionRuntime.ts`)**  
  Special-casing `rpiv-deferred-question-dialog` / `Answer when ready [uuid]` so `abort()` skips cancelling those pending dialogs goes beyond presentation: it alters core cancellation semantics and weakens the documented lifecycle contract in `apps/pi-client/src/core/extension-ui/extension-ui.SPEC.md` (where abort/stop/close explicitly sends `{ cancelled: true }`) to support an unpublished fork convention. We cannot introduce non-native lifecycle exceptions like this into FrostPi's core.

*(If Pi's RPC protocol adds native structured selection prompts or non-blocking dialog semantics in the future, we'd be glad to support them generically.)*

### On the remaining two pieces

- **Long prompt readability**: This was independently addressed on `main` in `6126c38` (`ExtensionUiPrompt.svelte`), so this part now overlaps and conflicts with current `main`.
- **Viewing the system prompt**: We liked the idea of letting users inspect Pi's active system prompt, though a blocking `ctx.ui.select(..., ["Close"])` dialog is not the right carrier for read-only inspection. Rather than asking you to split and rework it here, we implemented a dedicated, non-blocking read-only **session context inspector** independently in `d99fa38` (merged into `quasi-main` in `3506f27`) via a standalone `inspect-session` Pi extension—covering the effective system prompt captured at `agent_start` (with base-prompt fallback before the first run), registered tools, and loaded skills—accessible from the context popover's **Inspect context** link and the session menu, with credit to you for raising the idea.

Sorry we couldn't merge this PR, and thank you again for the time and care you've put into FrostPi!
```
