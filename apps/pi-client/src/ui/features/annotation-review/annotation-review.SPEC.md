# Response annotation review contract

Response annotation is a Webview-local prompt construction aid, not a Pi or conversation entity.

- Opening review freezes the same raw Markdown text used by `Copy`. Streaming updates, rendered Markdown, and later conversation projection changes do not alter that snapshot.
- One review draft exists per Session in each Webview presentation. It may survive Session switching within that Webview, but is neither transferred between presentations nor persisted through Webview destruction.
- Review must not hide access to Host-owned blocking Extension UI. Inserting a review changes only the Composer draft, preserves existing text and attachments, and never sends automatically.
- The Extension Host, shared bridge, Session model, and Pi RPC protocol do not represent annotations. Once inserted, the result is an ordinary Composer draft governed by the Composer contract.
