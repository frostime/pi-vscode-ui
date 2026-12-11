# PR #21 Spike 实验记录归档

本目录归档 2026-12-10 对 PR #21（`b87b0aaecb3ce6b03746f4dc8e690ecc9becbf97` vs 基线 `cd16c42336eb8fc0feaee11cf560b6d02089bb9f`）在 Windows + Node 24.12.0 + `fd 10.4.2` 环境下完成的四份实测材料，作为 [pr-21-feedback.DRAFT.md](../pr-21-feedback.DRAFT.md) 的原始证据支撑。

> 原始逐轮 JSON、基准脚本及合成目录留在本地忽略目录 `tmp/pr21/`，未复制进本目录。若未来清理 `tmp/pr21/`，各报告末尾的脚本/JSON 相对路径将不可用，但本目录内的结论、口径与原数表仍保持自包含。
> `playground-real-projects.md` 包含本地工作区项目名称，仅作内部评审证据，发布到 GitHub 时勿直接公开私有项目信息。

## 归档清单与核心结论

| 文件 | 覆盖范围 | 关键实测结论 |
|---|---|---|
| [synthetic-400k-bench.md](synthetic-400k-bench.md) | 本仓 + 4 万 / 40 万人工干扰目录（原 `tmp/pr21/report.md`） | 不带缓存的两遍 `fd` 补查即可修复 40 万文件子串漏查（3/3 命中）；缓存对高选择性查询加速显著（~0.7s → 33–53ms），但对大量弱匹配查询未提速；单份 40 万清单 GC 后约 +104.2 MiB 堆内存 |
| [playground-real-projects.md](playground-real-projects.md) | 6 个本地真实小型项目（45–874 可搜索文件，原 `tmp/pr21/real/report.md`） | 缓存就绪后单次查询由 ~83–88ms 降至 <1ms（省 ~83–88ms），但首次多花 8–35ms；单份堆增量 0.22–0.50 MiB（净增 0.08–0.34 MiB） |
| [vscode-large-repo.md](vscode-large-repo.md) | 真实 VS Code 源码仓（22,472 文件 / 27,171 路径，原 `tmp/pr21/real/vscode-large-report.md`） | 真实前缀 `terminalIns` 复现漏查且 PR 无缓存补查可修（3 轮均第 1，554ms）；缓存将 `suggestCon`/`searchServ` 从 300+ms 降至 4–8ms；同目录 1/3/5 个独立对象线性占用 14.36 / 42.81 / 71.09 MiB JS 堆并重复构建 1/3/5 次 |
| [vscode-build-lag.json](vscode-build-lag.json) | 真实 VS Code 源码仓首次构建与 TTL 刷新延迟（原 `tmp/pr21/real/VSCode-build-lag.json`） | 首次就绪 595–677ms，刷新就绪 412–520ms；`fd` 结束后同步解析阶段导致 60.4–85.3ms 事件循环最大停顿 |
