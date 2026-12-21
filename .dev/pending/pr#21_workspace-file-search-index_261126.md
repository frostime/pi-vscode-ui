---
created: 2026-11-26
updated: 2026-12-21
status: resolved
source: https://github.com/frostime/pi-vscode-ui/pull/21
---

> **状态更新（2026-12-21）**：本记录为 11-26 对 `c38eae1` 的第一轮粗审历史快照，已全部完结并取代。A1–A3 已于 `b87b0aa` 修复，B1–B3 策略已由 [pr-21-feedback.DRAFT.md](../changes/pr-21-workspace-file-search/pr-21-feedback.DRAFT.md) 敲定并在 `dc48032` 落地，已完成 Windows 复测与收尾并合入 `quasi-main`（详见 [PR #21 变更记录](../changes/pr-21-workspace-file-search/README.md)）。保留此文件以保持 PR 评论链接有效。

# PR #21：文件提及搜索索引

- 对象：外部 PR #21（`Find @ mention files by substring in large workspaces, from a workspace listing`），分支 `contrib/file-mention-substring`，head `c38eae1`；基线 `main` @ `6a88072`（0.17.0）
- 体量：9 个文件，+527/−38；新增 `host/file-search/WorkspaceFileIndex.ts`，182 行
- 记录日期：2026-11-26
- 采用 SKILL：`review-pr-value`（Stage 1：方向已由本批次确认，只查实质、边界、范围）、`review-code-correctness`、`review-code-maintainability`

## 结论

**移出 0.17.1，暂缓专项评审。**

方向和范围都成立：问题真实——现在每敲一个键就对全树跑一次 `fd`，结果在遍历顺序上截断到 500 条，弱匹配容易占满名额；改动只落在 Host 文件搜索这个叶子模块，不新增依赖、设置或共享端代码；`composer.SPEC.md` 和 CHANGELOG 的描述与实现一致。

但这个 PR 把一个不跨查询保留数据的搜索模块，改成了持有工作区清单缓存的模块。重新评估之前，先决定是否接受这个变化；如果接受，需要定下清单由谁持有、什么时候销毁、条目上限多少、什么时候重建，并处理下面的 A1 和 A2。

结论是 `Changes required`。确定的阻塞项是三个缺陷（A1–A3），外加三个需要维护者决定的开项（B1–B3），都集中在新增的常驻状态上。A1、A2 就是 change README 早前记录的「2 处需修」。

## 结构性观察（本次改动的边界）

`main` 上的 `WorkspaceFileSearch` 只持有一次操作的临时状态：正在跑的 `fd` 子进程、fd 解析结果、`#searchVersion`。调用结束就归零。这个 PR 让它跨查询保留工作区路径清单（`#indexes`，每个实例最多 4 份，每份上限 100 万条）。

于是出现了仓库里此前没有的四件事：清单由谁持有、什么时候销毁、条目上限多少、什么时候重建。A1、A2 都是这份状态缺少归属产生的后果，不是两个独立的笔误；B1–B3 是这份状态还没定下的三项策略。功能和接口仍然是叶子，机制层面新增的是一个索引器。

## 批次 watchpoints 检查

| watchpoint | 结果 | 依据 |
|---|---|---|
| 只核对 `host/file-search/*` | 通过（一处外延） | 另改了 `host/index.ts`，导出名 `buildFdArguments → buildFdArgumentPasses`；这个符号只有本模块和测试使用，两个产品都没有引用 |
| 共享端零改动 | 通过 | `src/shared` 没有 diff；`WorkspaceFileCandidateView` 只被消费 |
| fd 依赖 | 通过 | `fd` 本来就是必需项（`fdExecutable.ts` 解析、`onLegacyFd` 提示路径未变）；这个 PR 增加的是 fd 调用量，不是依赖面 |
| 7 秒预算不阻塞 Extension Host | 通过 | 总预算仍是 7 秒：fuzzy 用满，exact 只用剩余（`WorkspaceFileSearch.ts:89,112`）；清单构建是异步子进程，60 秒上限，`dispose` 会 `SIGKILL`；`rankIndexedEntries` 每 2 万条 `setImmediate` 让出（`WorkspaceFileIndex.ts:126,144`） |

## 确定的缺陷

### A1 — 索引按大小写敏感比较目录前缀（阻塞）

- 位置：`apps/pi-client/src/host/file-search/WorkspaceFileIndex.ts:149`，`if (prefix && !entry.path.startsWith(prefix)) continue;`
- 事实：`prefix` 来自 `resolveQueryScope` 对用户输入的原样截取（`fdArgs.ts`，`displayPrefix = normalized.slice(0, slash + 1)`），而 `entry.path` 是磁盘上的真实大小写。逐次查询的 fd 带 `--ignore-case`（`fdArgs.ts:94`），`--base-directory` 也由大小写不敏感的文件系统解析。
- 触发条件：Windows 或 macOS 默认卷，仓库目录是 `src/`，用户输入 `@SRC/co`。目录检查能通过（文件系统大小写不敏感），索引过滤全部不匹配。
- 影响：建议列表变空。同一个查询在清单就绪前（逐次 fd）有结果，就绪后变空，用户会当成随机故障。
- 最小修法：改成 `entry.lowerPath.startsWith(prefix.toLowerCase())`（`lowerPath` 在 `:119` 已建立）。

### A2 — 一次性回退查询触发全库列举，子进程没人回收

- 位置：`apps/pi-client/src/host/file-search/fallbackFileSearch.ts:30`，默认参数 `search: Pick<...> = new WorkspaceFileSearch()`，每次调用新建实例。
- 事实：`indexFiles` 默认为 `true`（`WorkspaceFileSearch.ts:57`），`search()` 先调 `#index(...).entries()`（`:80`）；没有清单时，这一步立刻启动一次无 pattern、无上限的全库 fd 列举（最长 60 秒、最多 100 万条，`WorkspaceFileIndex.ts:9-12`）。这个临时实例没人 `dispose`，`#building` 里的子进程不会被终止。
- 调用方：`apps/vscode/src/extension/conversation/openReferencedLocation.ts:32`、`apps/desktop/src/main/openReferencedLocation.ts:45`，两边都没有传入自己的实例。
- 触发条件：点击一个按原路径不存在的文件引用（跨机器的绝对路径、被移动过的文件）——这正是回退路径的常态场景，每点一次就重复一次。
- 影响：一次单文件查找附带一次全树扫描和几十 MB 缓冲；子进程跑到自然结束。
- 归属：默认参数和逐次新建实例的调用结构在 `main` 已存在，当时没有副作用；新增的是「对象持有清单 + 在 `entries()` 里启动长驻子进程」。
- 最小修法：让这条路径改用不建清单的实例（类已有 `indexFiles: false` 开关，测试在用）；或者把「是否建清单」从类默认值上移到连接级配置。

### A3 — 评分规则出现第二份实现

- 位置：`apps/pi-client/src/host/file-search/WorkspaceFileIndex.ts:170`，`lengthPenalty()` 复制了 `fdResults.rankFileCandidate()` 里的 `score -= Math.min(normalizedPath.length / 8, 60)`。
- 事实：空查询的提前淘汰（`:151`）依据这个式子：`lengthPenalty(entry) > lengthPenalty(top.at(-1))` 就跳过。剪枝的正确性依赖两处罚项完全一致；只要 `rankFileCandidate` 的罚项或空查询分支的加分变了，索引就会静默丢掉本该入选的条目，而现有测试不会失败。
- 最小修法：从 `fdResults` 导出罚项，两处共用；剪枝处补一行「为什么可以跳过」。

### 低严重度

- **条件排除放在排序之后过滤，结果可能不足 `limit`**：索引路径先排 `limit * 2` 条，再 `filter(!isWorkspacePathExcluded)`，最后 `slice(limit)`（`WorkspaceFileSearch.ts` 索引分支）；逐次 fd 路径是先滤后排。如果前 2×limit 条全被条件型 `files.exclude` 命中，返回的结果就不足量。
- **短查询仍全量扫描**：空查询之外的查询没有剪枝，每条清单条目都会进入 `rankFileCandidate`。按 PR 自测（40 万条、单字符查询 360 ms）外推，100 万条约 0.9 秒/键；Host 不被阻塞，但键入延迟可见。
- **测试覆盖缺口**：已覆盖「一次列举多查询」「陈旧清单继续作答」「超限放弃并重试」「排除路径」「取消」「fd→索引切换」「fuzzy 达标后 exact 补足」「exact 超时保留 fuzzy」。缺：大小写不匹配的目录前缀（A1）、一次性回退走非索引路径（A2）、`MAX_INDEXES` 淘汰、条件排除不足量。

## 待维护者决定（本次评审不做选择）

### B1 — 清单由谁持有

- 现状：`main` 同样按连接创建搜索对象（`apps/vscode/src/extension/webview-host/SessionWebviewCoordinator.ts:196`，侧栏 `:87`、面板工厂 `:61`），但对象不保留数据，重复创建没有代价。这个 PR 之后，每个连接各持最多 4 份清单（`WorkspaceFileSearch.ts:23`）。
- VS Code 端：同一仓库在多个会话标签中打开，就有多份完整清单并存，互不共享。
- Desktop 端：整个应用只有一个连接（`apps/desktop/src/main/createDesktopBackend.ts:195`），没有标签重复；但会话可以分布在不同项目目录，清单按「cwd + fd 参数」分键、按 LRU 保留 4 份。切换项目时可能同时驻留多份清单，或者触发一次新的全项目列举。
- 两个产品都不会把结果串到错误目录（键里含 cwd）。
- 选项：共享到 Host 级（键已具备唯一性，需要指定销毁责任）；面板复用侧栏实例；维持现状。
- 未测：各场景的实际内存占用。

### B2 — 条目上限 100 万的依据

- `main` 唯一的数字上限是 `MAX_FD_RESULTS = 500`，含义是「一次查询最多 500 条结果」，与内存无关；全库条目上限是这次新增的概念。
- `MAX_INDEX_ENTRIES = 1_000_000`（`WorkspaceFileIndex.ts:7`）在 PR 描述和代码里都没有推导过程；PR 自测的规模是 40 万条。
- 每条目保存 `path` 和 `lowerPath` 两份字符串（`:119`），构建期间另有 `chunks`、`Buffer.concat`、整串和 `split` 的中间态。评审给出的「约 300 MB 常驻、峰值更高」是按平均 60 字符路径的估算，不是实测。
- 选项：先实测到上限时的 RSS，再定数值；直接降到自测规模的量级；维持现值。

### B3 — 重建节奏与是否需要用户可见性

- `main` 没有重建机制（不保留任何数据）。这个 PR 的重建是惰性触发，没有定时器：每次搜索到来时，如果清单缺失或年龄达到 `INDEX_TTL_MS`（20 秒，`:9`），且没有构建在进行、不在失败冷却期内，就后台重建，同时继续用旧清单作答；失败或超限后冷却 `INDEX_RETRY_MS`（5 分钟，`:12`）；单次构建上限 `INDEX_BUILD_TIMEOUT_MS`（60 秒，`:10`）。
- 用户可见的合约变化：清单模式下列表可能陈旧「20 秒 + 一次列举时长」；此前这个功能始终实时。
- 相关成本：持续输入会周期性触发全树列举；工作区在网络盘、OneDrive 或杀软扫描下成本更高。首次按 `@` 时，清单构建和逐次查询并行，慢盘上这个窗口内 IO 翻倍。
- 选项：维持 20 秒；拉长 TTL，并改成「结果不足时才重建」；新增「关闭 @ 清单」设置（增加一个用户可见配置面）。

### 处理方式（未定）

要求作者修改，或由维护者接管收尾。A 组改动量小；接管后要考虑作者后续 rebase 的成本。

## 验证状态

- 已核：PR head 的全部改动、两个产品的调用方（`WebviewActionDispatcher` 文件搜索分支、`fallbackFileSearch`、两产品 `openReferencedLocation`、连接创建位置）、`fdResults.rankFileCandidate` 的评分式、fd 参数（`--ignore-case`、无上限列举）、批次 watchpoints、相关开放 PR（#47 同改 `composer.SPEC.md`，属文本冲突；无竞争实现）。
- 未执行：该 PR 的测试套件（评审在本仓 `quasi-main` 上进行，未切分支）。上文测试相关的结论来自代码阅读。
- 待用户手工确认（A1）：Windows 打开一个含大写目录的工作区，输入 `@` 等清单就绪，再输入 `@<大写目录>/`，观察建议列表是否变空。
