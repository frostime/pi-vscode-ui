# PR #21: Workspace File Search & Optional Index Cache

- Skill：`change-based-development`
- 状态：`completed`（已按 [pr-21-feedback.DRAFT.md](pr-21-feedback.DRAFT.md) 完成二轮修订至 `dc48032`，于 2026-12-21 合入 `quasi-main` 并补齐本地小修与 Windows 复测）
- 创建 / 更新：2026-12-11 / 2026-12-21
- 目标对象：[PR #21](https://github.com/frostime/pi-vscode-ui/pull/21)（分支 `contrib/file-mention-substring`，最终合入 head `dc480325bd4b1cd307a721e8d969119359a20ef9`）
- 集成基线：`quasi-main@127be2c`；本地收尾提交 `0b92a89`（统一规范 `query` 中的反斜杠 `\` + 宿主组装测试重置 `fd.spawner.processes`）
- 关联暂缓记录：[pr#21_workspace-file-search-index_261126.md](../../pending/pr%2321_workspace-file-search-index_261126.md)（历史初审归档，已由本轮修订取代）

## 2026-12-21 Windows 复测摘要（`dc48032` vs 旧版 `b87b0aa`）

在同一 Windows 环境（Node 24.12.0、`fd 10.4.2`、`H:` 盘 `tmp/pr21/real-vscode`，27,171 条路径，暖 OS 缓存）下复测新版流式解析与宿主级共享缓存：

| 指标 | 旧版 `b87b0aa`（12-10） | 新版 `dc48032`（12-21） |
|---|---:|---:|
| `fd` 退出后同步解析停顿（`closeToNextTickMs`） | 61.3–86.9 ms | **0.1–0.4 ms** |
| 构建/刷新期间事件循环最大延迟 | 60.4–85.3 ms | **12.2–18.4 ms** |
| 同目录 1 / 3 / 5 连接新增 JS 堆 | 14.36 / 42.81 / 71.09 MiB | **7.33 / 7.35 / 7.39 MiB** |
| 同目录 1 / 3 / 5 连接清单列举次数 | 1 / 3 / 5 次 | **始终 1 次** |
| `dispose()` 后残余新增堆 | 0.50 MiB | **0.30 MiB** |
| `terminalIns`（无缓存两遍 `fd` / 缓存） | 554 ms（第 1）/ 12 ms（第 1） | 636 ms（第 1）/ **8.3 ms**（第 1） |
| `suggestCon` / `searchServ`（缓存） | 4 ms / 7 ms | **4.3 ms / 5.5 ms** |

## 目录内容

- [pr-21-feedback.DRAFT.md](pr-21-feedback.DRAFT.md)：第二轮 PR 评审回复草稿（已发布至 PR #21 并由作者在 `dc48032` 中全部落实）。
- [spikes/](spikes/README.md)：12-10 针对旧版 `b87b0aa` 的 Spike 实测归档（历史基线对照）。
