# Forking during a reply can hide the completed reply on reopen or leave Fork waiting for input

FrostPi lets you fork from an earlier message while Pi is still working. The original session should keep running, and you should be able to return to it later and see the completed reply.

While reviewing #38, we found two problems in the busy-session Fork path introduced in #13. Both stem from how FrostPi uses a second Pi process to avoid interrupting the original session.

## What can go wrong today

**The original session can reopen on the wrong branch.** Both Pi processes open the same session file. We reproduced the following sequence with Pi 1.11.0 on `691331e` and on the PR revision `4a021b8`:

1. Start a Fork while a reply is streaming. Pause the helper process in an extension’s `session_before_fork` hook.
2. Let the original session finish and save its reply.
3. Let the helper continue. During `session_shutdown`, the extension saves its state with `pi.appendEntry`.
4. Reopen the original session. The completed reply is still in the file, but Pi follows the other branch.

The helper attached its entry to the last message it knew about, making that entry a sibling of the completed reply. **The fork itself succeeded.** The unexpected change was in the original session.

**Fork can wait for a question the user never sees.** FrostPi keeps the helper out of the session list until the fork is ready. That also hides extension prompts. If a prompt has no timeout, Fork waits until cancelled, and FrostPi rejects attempts to create another session. Reloading the view can also remove the Cancel Fork button.

We confirmed the difference using Pi’s `confirm-destructive.ts` example. The original in-process path showed the question and accepted an answer. The helper path in #38 did not show it. On `main`, busy sessions already use that helper path; #38 would extend it to idle sessions too.

## Proposed changes

- Keep idle Fork in the original Pi process so its extensions can participate as they do today.
- For busy sessions, run the helper on a private temporary copy with a separate session ID. Let Pi create the fork. The helper no longer needs to open the live source file for writing.
- Once the helper is running, show its questions separately from the original agent’s requests. Keep pending questions and the Cancel Fork button available across view reloads, and let users create other sessions while Fork waits.

Pi 1.11.0 only starts reading replies after its initial `session_start` handlers finish. If an extension waits for an answer before the helper can start, we’ll explain the limitation and let users cancel. Fork may fail in this case, but the original session should keep running. This limitation doesn’t affect `session_before_fork` prompts.

The temporary copy includes the full local history, including images and other branches. We plan to remove it after use, recover leftovers safely after a crash, and document this in `PRIVACY.md`. On Pi 1.11.0, the fork records the temporary path as its parent. In our tests we could reopen and continue the fork after deleting the copy, but Pi’s `/resume` tree won’t nest it under the original session. Extensions that rely on the parent path may also be affected. For now, we plan to decline busy Fork for sessions started with one-off custom arguments rather than silently omit or replay them.

## Related request: fork from the message Pi is answering

Today the Fork button appears only once FrostPi knows the message’s Pi entry ID. That can leave the newest prompt unavailable until the reply finishes, even though Pi has already saved it.

The implementation proposed in #38 looks up that entry by timestamp. In a controlled test, two messages with the same timestamp both resolved to the second entry. We want to support this workflow separately: check the selected message against Pi’s active history when the user clicks Fork, and ask the user to retry if we can’t identify it reliably. The selected prompt should become an editable draft; neither it nor the reply in progress belongs in the new session’s history.
