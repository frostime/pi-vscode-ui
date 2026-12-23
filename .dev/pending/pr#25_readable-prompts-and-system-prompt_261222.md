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

Thanks for putting this PR together. We decided to close it without merging.

### Why we can't merge this

FrostPi should stay a general Pi RPC client. We don't want custom logic for specific third-party extensions in the core code.

- **Question formatting (`matchQuestionSelect.ts`, `SessionRuntime.ts`)**
  Pi's RPC UI events don't say which extension sent them, and they only contain plain text. So this PR has to match the exact fallback text format of `@juicesharp/rpiv-ask-user-question`. If that extension changes its wording later, the feature breaks silently. We don't want to maintain text parsers for individual extensions in FrostPi.

- **Deferred questions (`ExtensionUiCoordinator.ts`, `SessionRuntime.ts`)**
  This PR checks for `rpiv-deferred-question-dialog` and skips cancelling those dialogs on `abort()`. That changes how FrostPi cancels pending dialogs. Our rule in `extension-ui.SPEC.md` is simple: `abort`, `stop`, and `close` always send `{ cancelled: true }`. We can't break that rule for a private fork feature.

If Pi adds structured choices or non-blocking dialogs to RPC later, we'd be happy to support them.

### Other two parts

- **Long prompt readability**: Already fixed on `main` in `6126c38` (`ExtensionUiPrompt.svelte`).
- **Viewing the system prompt**: We liked this idea, so we built a session context inspector in `d99fa38` (merged into `quasi-main` in `3506f27`). It shows the session's system prompt, registered tools, and skills.

Thanks again for the time you put into FrostPi!
```
