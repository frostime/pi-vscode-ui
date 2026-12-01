---
pr: https://github.com/frostime/pi-vscode-ui/pull/26
reviewed_head: 8575bceb839e0c8fef102083c8eb38b765a06954
status: published-with-edits-local-draft-retained
updated: 2026-12-02T01:21:11+08:00
published_comment: https://github.com/frostime/pi-vscode-ui/pull/26#issuecomment-7315415895
prototype: pr26-response-metrics.PROTOTYPE.html
published_prototype: https://github.com/user-attachments/files/35689216/pr26-response-metrics.PROTOTYPE.html
publication_note: Original local draft retained. GitHub confirms frostime posted the feedback with edits and the prototype attachment. The published comment is authoritative; do not repost this draft or upload the attachment again.
---

Thanks for adding live output metrics! Being able to see output progress and speed while Pi is responding is useful. I have some concerns about how the UI fits into the existing footer, and found a counting issue that needs fixing before merge.

## UI layout

The status bar above the composer already has limited space. The full token-count and rate label takes up a large part of it, especially when Pi extensions also supply status messages. In a narrow sidebar, these compete for space and can wrap onto additional lines, increasing the footer's height.

I'd prefer to keep the left-hand area for status messages supplied by Pi extensions, and group FrostPi's own metrics and controls on the right, alongside Usage and Context.

My suggested layout is a compact lightning-and-speed badge immediately to the left of Usage, with details available on click:

- Keep the footer on one line. The badge should use the same visual style as the existing controls, with the icon and value close together and centered as a group.
- Show a whole-number rate such as `139`, or compact notation such as `1.2K`. From 10K onward, use whole K values. Truncate the compact values rather than rounding them up. Use `---` while waiting for output.
- Clicking the badge opens a small popover with three aligned label/value rows: **Average speed**, **Output tokens**, and **Elapsed**. Match the existing Usage/Context panels' typography, spacing and colors.
- Keep `≈` out of the badge. In the details, use it for estimated speed and token counts, then remove it when final provider counts and measured duration are available.

This keeps the speed visible at a glance without permanently occupying the status area with the full statistics.

The [standalone HTML prototype](pr26-response-metrics.PROTOTYPE.html) shows the proposed layout, waiting/streaming/completed states, narrow widths, and the three popovers. It uses simulated data and opens directly in a browser. Please treat it as a visual and interaction reference, not code to copy into the application.

## Initial usage can freeze the live counter

Separately, [`ConversationProjection.#updateResponseMetrics` at `8575bce`](https://github.com/kyuz0/pi-vscode-ui/blob/8575bceb839e0c8fef102083c8eb38b765a06954/apps/pi-client/src/core/conversation/ConversationProjection.ts#L657-L675) treats any positive `usage.output` as the reported count and prefers it over the streamed-content estimate. A positive initial count does not mean that the provider updates it with each text chunk.

[Anthropic's official basic streaming example](https://platform.claude.com/docs/en/build-with-claude/streaming#basic-streaming-request) starts with `message_start.usage.output_tokens = 1`. The following text deltas add content without usage updates; the later `message_delta` supplies `output_tokens = 15`.

Pi v1.7.0 follows that sequence: it [stores the initial count](https://github.com/earendil-works/pi/blob/fb0fe823539f6d04850f6e34748c01f01f212e1f/packages/ai/src/api/anthropic-messages.ts#L853-L856), [appends text without changing usage](https://github.com/earendil-works/pi/blob/fb0fe823539f6d04850f6e34748c01f01f212e1f/packages/ai/src/api/anthropic-messages.ts#L907-L918), and [updates the count on a usage-bearing message delta](https://github.com/earendil-works/pi/blob/fb0fe823539f6d04850f6e34748c01f01f212e1f/packages/ai/src/api/anthropic-messages.ts#L987-L993). Its [RPC serializer forwards the current usage with message updates](https://github.com/earendil-works/pi/blob/fb0fe823539f6d04850f6e34748c01f01f212e1f/packages/coding-agent/src/modes/json-event.ts#L56-L60).

I reproduced the counter issue with a constructed RPC event replay, not a live provider request: as streamed text grew from 400 to 4,000 characters while `usage.output` remained `1`, the footer kept showing one token and a decreasing average rate. The final reported count corrected the display, but the live estimate never took over.

Please handle this case and add a regression test covering a non-zero initial usage count that stays unchanged as text continues, followed by the final provider count. One straightforward approach is to estimate throughout streaming and use the provider count on completion, rather than trying to infer whether an intermediate count is fresh.

Could you adjust the footer along these lines and fix the counting issue? I'd like to review the updated version before merging.
