---
created: 2026-11-26
updated: 2026-11-27
source: https://github.com/frostime/pi-vscode-ui/pull/21
---

# PR #21：文件提及搜索索引

- 对象：外部 PR #21 `Find @ mention files by substring in large workspaces, from a workspace listing`
- 分支 / head：`contrib/file-mention-substring` @ `c38eae1`；基线 `main` @ `6a88072`（0.17.0）
- 体量：9 files，+527/−38（新增 `host/file-search/WorkspaceFileIndex.ts`，182 行）
- 记录日期：2026-11-26
- 采用 SKILL：`review-pr-value`（Stage 1，方向已由本批次确认，只查实质、边界、范围）、`review-code-correctness`、`review-code-maintainability`

## 结论

**状态：移出 0.17.1，暂缓专项评审。** 本 PR 把不跨查询保留结果的文件搜索模块改成持有工作区清单缓存的模块。重新评估前，先确定是否接受这个变化；若接受，需定下缓存的所有权、销毁时机、条目上限与重建策略，并处理下文列出的目录前缀和一次性回退查询问题。

`Changes required`。方向与范围成立：问题真实（逐键一次全树 `fd`，500 条上限按遍历顺序截断，弱匹配可占满），改动限于 Host 文件搜索这一叶，无新依赖、无新设置、无共享端改动，`composer.SPEC.md` 与 CHANGELOG 的描述与实现一致。

阻塞点是 3 个确定的缺陷（A1–A3）+ 3 个需要维护者决定的开项（B1–B3，集中在新增常驻状态的所有权、上限与重建策略）。A1、A2 即本 change README 早前记录的「2 处需修」。

## 结构性观察（本次改动的边界）

事实：`main` 的 `WorkspaceFileSearch` 只持有当前一次操作的临时状态（在跑的 `fd` 子进程、fd 解析结果、`#searchVersion`），调用结束即归零；本 PR 让它跨查询保留工作区路径清单（`#indexes`，每实例最多 4 份，每份上限 100 万条）。

由此新增四件仓库里此前不存在的事：清单的持有者、销毁时机、条目上限、重建触发条件。A1、A2 都是这份状态缺少归属所产生的后果，而不是彼此独立的笔误；B1–B3 是这份状态尚未确定的三项策略。功能与接口仍是叶子，机制层面新增的是一个索引器。

## 批次 watchpoints 检查

| watchpoint | 结果 | 依据 |
|---|---|---|
| 只核对 `host/file-search/*` | 通过（一处外延） | 另改 `host/index.ts`，导出名 `buildFdArguments → buildFdArgumentPasses`；该符号仓内仅本模块及测试使用，两产品未引用 |
| 共享端零改动 | 通过 | `src/shared` 无 diff；`WorkspaceFileCandidateView` 仅被消费 |
| fd 依赖 | 通过 | `fd` 本就是必需项（`fdExecutable.ts` 解析、`onLegacyFd` 提示路径未变）；本 PR 增加的是 fd 调用量，不是依赖面 |
| 7 秒预算不阻塞 Extension Host | 通过 | 总预算仍为 7 秒：fuzzy 用满，exact 只用剩余（`WorkspaceFileSearch.ts:89,112`）；清单构建为异步子进程，60 秒上限，`dispose` 会 `SIGKILL`；`rankIndexedEntries` 每 2 万条 `setImmediate` 让出（`WorkspaceFileIndex.ts:126,144`） |

## 确定的缺陷

### A1 — 索引路径按大小写敏感比较目录前缀（阻塞）

- 位置：`apps/pi-client/src/host/file-search/WorkspaceFileIndex.ts:149`，`if (prefix && !entry.path.startsWith(prefix)) continue;`
- 事实：`prefix` 来自 `resolveQueryScope` 原样截取的用户输入（`fdArgs.ts`，`displayPrefix = normalized.slice(0, slash + 1)`），`entry.path` 为磁盘上的真实大小写；逐次查询路径带 `--ignore-case`（`fdArgs.ts:94`），且 `--base-directory` 由大小写不敏感的文件系统解析。
- 触发条件：Windows / macOS 默认卷，仓库目录为 `src/`，用户输入 `@SRC/co`。`isDirectory` 检查通过（文件系统大小写不敏感），索引过滤全部不匹配。
- 影响：建议列表为空。同一查询在清单就绪前（逐次 fd）有结果，就绪后变空，对用户表现为随机故障。
- 最小修法：改为 `entry.lowerPath.startsWith(prefix.toLowerCase())`（`lowerPath` 已在 `:119` 建立）。

### A2 — 一次性回退查询触发全库列举，且子进程无人回收

- 位置：`apps/pi-client/src/host/file-search/fallbackFileSearch.ts:30`，默认参数 `search: Pick<...> = new WorkspaceFileSearch()`，每次调用新建实例。
- 事实：`indexFiles` 默认为 `true`（`WorkspaceFileSearch.ts:57`），`search()` 首先调用 `#index(...).entries()`（`:80`），后者在无清单时立即启动无 pattern、无上限的全库 fd 列举（最长 60 秒、最多 100 万条，`WorkspaceFileIndex.ts:9-12`）。该临时实例无人 `dispose`，`#building` 内的子进程不会被终止。
- 调用方：`apps/vscode/src/extension/conversation/openReferencedLocation.ts:32`、`apps/desktop/src/main/openReferencedLocation.ts:45`，均未传入自身实例。
- 触发条件：点击按原路径不存在的文件引用（跨机器绝对路径、已移动文件），即该回退路径的常态场景；每次点击重复一次。
- 影响：单文件查找附带一次全树扫描与数十 MB 缓冲；子进程跑到自然结束。
- 归属：调用结构（默认参数、逐次新建实例）在 `main` 已存在且当时无副作用；新增的是「对象持有清单 + 在 `entries()` 内启动长驻子进程」。
- 最小修法：让该路径使用不建清单的实例（类已有 `indexFiles: false` 开关，测试在用）；或将「是否建清单」从类默认值上移到连接级配置。

### A3 — 评分规则出现第二份实现

- 位置：`apps/pi-client/src/host/file-search/WorkspaceFileIndex.ts:170`，`lengthPenalty()` 复制了 `fdResults.rankFileCandidate()` 中的 `score -= Math.min(normalizedPath.length / 8, 60)`。
- 事实：空查询的提前淘汰（`:151`）以下式为依据：`lengthPenalty(entry) > lengthPenalty(top.at(-1))` 即跳过。该剪枝的正确性依赖两处罚项完全一致；若 `rankFileCandidate` 的罚项或其空查询分支的加分项改变，索引会静默丢弃本应入选的条目，且现有测试不会失败。
- 最小修法：从 `fdResults` 导出罚项，两处共用；剪枝处补一行说明「为何可跳过」。

### 低严重度缺陷

- **条件排除在排序后过滤，结果可能不足 `limit`**：索引路径先排 `limit * 2` 再 `filter(!isWorkspacePathExcluded)` 后 `slice(limit)`（`WorkspaceFileSearch.ts` 索引分支）；逐次 fd 路径是先滤后排。前 2×limit 全被条件型 `files.exclude` 命中时返回不足量。
- **短查询仍全量扫描**：空查询之外的查询没有剪枝，每条清单条目都会进入 `rankFileCandidate`。按 PR 自测（40 万条、单字符查询 360 ms）外推，100 万条约 0.9 s/键；Host 不阻塞，键入延迟可见。
- **测试覆盖缺口**：已有覆盖为「一次列举多查询」「陈旧仍在答」「超限放弃并重试」「排除路径」「取消」「fd→索引切换」「fuzzy 达标后 exact 补足」「exact 超时保留 fuzzy」。缺：大小写不匹配的目录前缀（A1）、一次性回退走非索引路径（A2）、`MAX_INDEXES` 淘汰、条件排除不足量。

## 待维护者决定（本次评审不做选择）

### B1 — 清单由谁持有

- 现状：`main` 同样按连接创建搜索对象（`apps/vscode/src/extension/webview-host/SessionWebviewCoordinator.ts:196`，侧栏 `:87`、面板工厂 `:61`），但对象不保留数据，重复创建无代价。本 PR 后每个连接各持最多 4 份清单（`WorkspaceFileSearch.ts:23`）。
- VS Code 端：同一仓库在多个会话标签中打开 → 多份完整清单并存，互不共享。
- Desktop 端：整个应用只有一个连接（`apps/desktop/src/main/createDesktopBackend.ts:195`），不存在标签重复；但会话可分布在多个项目目录，清单按「cwd + fd 参数」分键并按 LRU 保留 4 份，切换项目时可能同时驻留多份清单，或触发新的全项目列举。
- 两个产品都不存在把结果串到错误目录的问题（键含 cwd）。
- 选项：共享到 Host 级（键已具备唯一性，需指定销毁责任）；面板复用侧栏实例；维持现状。
- 未测：各场景的实际内存占用。

### B2 — 条目上限 100 万的依据

- `main` 唯一的数字上限是 `MAX_FD_RESULTS = 500`，含义为「一次查询最多 500 条结果」，与内存无关；全库条目上限是本次新增的概念。
- `MAX_INDEX_ENTRIES = 1_000_000`（`WorkspaceFileIndex.ts:7`）在 PR 描述与代码中均无推导过程；自测规模为 40 万条。
- 每条目保存 `path` 与 `lowerPath` 两份字符串（`:119`），构建期间另有 `chunks`、`Buffer.concat`、整串与 `split` 的中间态。评审给出的「约 300 MB 常驻 / 峰值更高」为按平均 60 字符路径的估算，非实测数据。
- 选项：先测一次到上限时的 RSS 再定数值；直接降到自测规模量级；维持现值。

### B3 — 重建节奏与是否需要可见性

- `main` 无重建机制（不保留任何数据）；本 PR 的重建为惰性触发，无定时器：每次搜索到来时，若清单缺失或年龄 ≥ `INDEX_TTL_MS`（20 秒，`:9`），且无构建进行中、不在失败冷却期内，则后台重建并继续用旧清单作答；失败或超限后冷却 `INDEX_RETRY_MS`（5 分钟，`:12`）；单次构建上限 `INDEX_BUILD_TIMEOUT_MS`（60 秒，`:10`）。
- 用户可见合约：清单模式下列表可能陈旧「20 秒 + 一次列举时长」；此前该功能始终实时。
- 相关：持续输入时会周期性触发全树列举；工作区在网络盘、OneDrive 或杀软扫描下成本更高。首次按 `@` 时清单构建与逐次查询并行，慢盘上该窗口内 IO 翻倍。
- 选项：维持 20 秒；拉长 TTL 并改为「结果不足时才重建」；新增「关闭 @ 清单」设置（增加用户可见配置面）。

### 处理方式（未定）

要求作者修改、或由维护者接管收尾。A 组改动量小；接管后作者后续 rebase 成本需考虑。

## 验证状态

- 已核：PR head 全部改动、两个产品的调用方（`WebviewActionDispatcher` 文件搜索分支、`fallbackFileSearch`、两产品 `openReferencedLocation`、连接创建位置）、`fdResults.rankFileCandidate` 的评分式、fd 参数（`--ignore-case`、无上限列举）、批次 watchpoints、相关开放 PR（#47 同改 `composer.SPEC.md` 属文本冲突；无竞争实现）。
- 未执行：该 PR 的测试套件（评审在本仓 `quasi-main` 上进行，未切分支）。上文测试相关结论来自代码阅读。
- 待用户手工确认（A1）：Windows 打开含大写目录的工作区，输入 `@` 等待清单就绪，再输入 `@<大写目录>/`，观察建议列表是否为空。
- 记录说明：审查结论先在会话中分两次给出（详细版、压缩版），压缩版把结构性观察置于条目之后；本文件以结构性观察作为边界陈述，条目作为其后果。
