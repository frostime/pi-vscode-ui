---
status: draft
target: https://github.com/frostime/pi-vscode-ui/pull/21
reviewed_pr_head: b87b0aaecb3ce6b03746f4dc8e690ecc9becbf97
base_branch_head: f49c6d40b256926f82b61b499f960188bcbeaede
created: 2026-12-11
updated: 2026-12-12
---

# PR #21 评审回复草稿（自包含版）

感谢持续跟进这个 PR，并补齐了上一轮指出的问题修复与测试（大小写目录前缀过滤、一次性回退查找误触发全库扫描、评分长度罚项单一来源，以及 LRU 淘汰测试）。

**总体结论：方向成立，但需要做一次较大修订（Major Revision）后再合入。**

我们对 PR 最新提交（`b87b0aa`）做了真实项目实测与架构核对。本次修订包含两类明确分开的诉求：
- **架构与正确性必改项**：保留无缓存的两遍 `fd` 补查，修正缓存分支的条件排除截断顺序，将缓存从“每连接私有”重构为“宿主级共享”，改为流式构建，并补齐宿主级容量与并发构建约束。
- **维护者产品策略决定**：工作区路径清单缓存在真实中大型项目上有明确的提速价值，但它同时改变了文件搜索的资源占用与新鲜度契约（由无状态实时变为跨查询常驻、允许短暂陈旧）。作为首版，维护者决定将其设为**默认关闭（opt-in）**的可选加速模式，以保持与旧版本默认行为兼容，并配以 60 秒默认 TTL 与尽力改善的 0 命中实时补查。

---

## 实证背景：真实项目对比测试

为了评估缓存的真实收益与代价，我们在 Windows 环境、真实磁盘目录、使用 `fd 10.4.2` 对 PR（`b87b0aa`）与当前主干做了对照测量（口径与 PR 描述中的 Linux `tmpfs` + 40 万人工生成文件树不同，以下用于说明真实工作区下的收益与成本分布）：

1. **小中型真实项目（6 个实际仓库，经忽略规则过滤后 45–874 个可搜索文件）**
   - 原实现每次查询中位数约 **83–88 ms**；缓存就绪后降至 **0.07–0.33 ms**（每次节省约 83–88 ms），但首次冷启动查询会多花 **8–35 ms**。
   - 单份缓存常驻新增 JS 堆仅约 **0.2–0.5 MiB**；首次建立清单总耗时约 **86–112 ms**（FrostPi，约 850 条路径）。

2. **真实大型仓库（VS Code 源码仓，经 FrostPi 忽略规则过滤后 22,472 个文件 / 27,171 条文件与目录路径）**
   - **漏查可不依赖缓存修复**：查询真实文件 `terminalIns`（目标 `src/vs/workbench/contrib/terminal/browser/terminalInstance.ts`），原实现 3 轮均未进入前 32 条（中位数 343 ms）；**关闭缓存、仅走 PR 的两遍 `fd` 补查，3 轮均排第 1**（中位数 554 ms）；缓存就绪后 3 轮均排第 1（中位数 **12 ms**）。
   - **缓存提速明确**：查询 `suggestCon`、`searchServ` 时，原实现约 **300+ ms**，缓存就绪后降至 **4–8 ms**。
   - **当前实现的明确代价**：
     - **重复占用**：VS Code 中每个侧栏/标签页连接各自创建一个 `WorkspaceFileSearch`。对同一 VS Code 目录建立 1 / 3 / 5 个独立搜索对象时，会触发 1 / 3 / 5 次全库扫描，新增 JS 堆线性增长为 **14.36 / 42.81 / 71.09 MiB**（折合约 555 B/条路径）。
     - **扫描后主线程停顿**：虽然 `fd` 在子进程运行，且原实现已在每个数据块计数并在超限时立即终止 `fd`，但在未超限时，进程退出后仍一次性同步执行 `Buffer.concat`、`toString("utf8")`、`split("\0")` 与对象构造。VS Code 仓实测清单构建总耗时约 **595–677 ms**（刷新约 **412–520 ms**），其中同步解析阶段造成约 **60–85 ms** 事件循环延迟；在 40 万 / 100 万合成路径上同步解析分别耗时约 **343 ms / 1,042 ms**，GC 后单份堆占用约 **100 MiB / 249 MiB**。

综上，**缓存有明确的加速价值，但并非零代价的帕累托最优**：因此需要将“无缓存漏查修复”与“可选缓存加速”解耦，并对缓存的归属、预算、构建与刷新机制做出收敛。

---

## 架构边界与防乱约束

为避免“有缓存 / 无缓存”两套搜索路径在实现中扩散或产生重复逻辑，本次修订请遵守以下文件职责地图与三条边界红线。

### 文件树与职责边界

```text
apps/pi-client/src/
├── core/configuration/
│   ├── configurationTypes.ts                  [改] 新增 fileMentionIndexCache: boolean
│   └── frostPiSettingDefaults.generated.ts    [生成] 由脚本同步，不手改
├── shared/configuration/
│   └── frostPiSettingDefinitions.generated.ts [生成] 由脚本同步，不手改
└── host/
    ├── readConfiguration.ts                   [改] 读取 fileMentionIndexCache
    ├── index.ts                               [改] 导出 WorkspaceFileIndexCache 及默认预算常量
    ├── bridge/
    │   └── WebviewActionDispatcher.ts         [改] search() 时按 session.cwd 透传 useIndexCache；不感知缓存细节
    └── file-search/
        ├── WorkspaceFileIndexCache.ts         [增] 唯一跨查询状态所有者（快照、构建去重、TTL、冷却、并发槽、LRU、dispose）
        ├── WorkspaceFileIndex.ts              [改] 纯无状态模块：流式构建 buildWorkspaceFileIndex + 评分 rankIndexedEntries
        ├── WorkspaceFileSearch.ts             [改] 每连接搜索门面 & 有/无缓存的唯一分叉点；只持单次查询瞬态状态
        ├── fdArgs.ts                          [改] 查询参数与全库列举参数的唯一来源
        ├── fdResults.ts                       [保] 路径规范化与评分罚项的唯一来源（两路共用）
        └── fallbackFileSearch.ts              [保] 一次性查找，不注入 indexCache，天然无缓存

apps/vscode/
├── package.json                               [改] 声明 frostpi.composer.fileMentions.indexCache (default: false)
└── src/extension/webview-host/
    └── SessionWebviewCoordinator.ts           [改] 持有 1 份宿主缓存并注入所有连接；先销毁连接再销毁缓存

apps/desktop/src/
├── main/createDesktopBackend.ts               [改] 持有 1 份宿主缓存并注入连接；connection.dispose() 后销毁缓存
└── renderer/settingsPresentation.ts           [改/维护者可补] File mentions 分组展示开关
```

**明确不动的边界**：`WebviewConnection.ts`、`SessionPanelManager.ts`、`SessionRuntime`、`src/shared/bridge/*` 与 `src/ui/*` 不做协议或界面改动；禁止在任何文件引入模块级全局单例缓存。

### 防止“有缓存 / 无缓存”代码变乱的 3 条红线

1. **单一分叉点（上游完全无感）**：有缓存与无缓存的分支**只能出现在 `WorkspaceFileSearch.search()` 内部**。`WebviewActionDispatcher` 与 `WebviewConnection` 只调用同一个 `fileSearch.search(...)` 并透传 `useIndexCache`，不拆成两套搜索方法或在调用方维护两份搜索对象。
2. **共用一条外框管道，只替换候选来源**：两条路径共用同一套前置检查、排除谓词与评分函数；0 命中兜底直接复用无缓存的私有 `fd` 方法，禁止复制出第三套搜索/评分逻辑：
   ```text
   WorkspaceFileSearch.search(cwd, query, limit, boosts, options)
     ├─ 1. 统一前置：递增 #searchVersion → 取消上次活动 fd → 解析 fd → resolveQueryScope
     ├─ 2. 唯一分叉：
     │    ├─ [可用缓存：indexCache 存在 && options.useIndexCache && getOrRefresh() 命中快照]
     │    │    → rankIndexedEntries(snapshot, scope, query, boosts, isExcluded, limit)
     │    │    → 非空查询结果为空？
     │    │       ├─ 否 → 返回结果
     │    │       └─ 是 → 走下方 #searchLiveFd()；若命中 ≥1 条则调 indexCache.requestRefresh() 并返回
     │    └─ [无缓存路径：开关关 / 无缓存注入 / 快照未就绪 / 超限]
     │         → #searchLiveFd()（两遍 fd 模糊+补查 → 去重 → 统一排除与 rankFileCandidate 排序）
     └─ 3. 统一输出：最多返回 limit 条；两路共用 fdResults.rankFileCandidate 与 isWorkspacePathExcluded
   ```
3. **单一常驻状态所有者（拒绝双层状态机）**：全部跨查询状态（缓存 Map、在途构建、TTL、失败/超限冷却、最小刷新间隔、并发构建槽）只允许存在于 `WorkspaceFileIndexCache.ts`。`WorkspaceFileIndex.ts` 不保留类实例状态；`WorkspaceFileSearch.ts` 只保留单次请求的瞬态状态（`#searchVersion`、`#activeProcess`、`#fdDiscovery`）。

---

## 需要修改的具体项

### 1. 将工作区清单缓存改为默认关闭的可选开关（按每次查询动态生效）

**现状 → 目标**：当前 PR 默认对所有 `@` 补全启用内存清单缓存；作为首版产品策略，维护者决定改为**默认关闭（`default: false`）**的可选开关，默认路径继续走无缓存两遍 `fd` 查询（兼容旧版本行为，同时向所有用户交付漏查修复），大型工作区用户可按需开启。

- 建议新增设置项：`frostpi.composer.fileMentions.indexCache`（`boolean`，默认 `false`，`scope: "resource"`），与现有 `frostpi.composer.fileMentions.*` 保持一致。设置描述应直白说明用途与权衡（例如：“在大型工作区中缓存文件路径清单以加速 `@` 补全；新建或移动的文件可能短暂延迟出现”），避免只堆技术名词。
- 不暴露 TTL、容量上限等内部调优参数作为用户设置。
- **必须按每次查询读取开关，而不能只在构造连接时决定**：VS Code 侧栏与 Desktop 均为单个长期存活的连接，会跨多个工作目录/项目切换 Session，且用户可能在运行中直接切换配置。
  - 每次 `search()` 时按当前 `session.cwd` 读取 `useIndexCache` 传入（例如 `options.useIndexCache`）；
  - `useIndexCache` **不进入缓存键**；
  - 当某次查询 `useIndexCache === false` 时，不读取缓存、不触发新构建，直接走无缓存两遍 `fd` 路径；同时**不得销毁共享缓存**，以免影响其他仍开启该开关的工作区或标签页。
- 涉及的配置落点：
  - `apps/vscode/package.json`（声明配置、默认值与说明）
  - 运行 `node apps/pi-client/scripts/generate-setting-defaults.mjs` 同步生成文件
  - `apps/pi-client/src/core/configuration/configurationTypes.ts`、`apps/pi-client/src/host/readConfiguration.ts` 与 `apps/pi-client/src/host/bridge/WebviewActionDispatcher.ts`（类型定义、按 `session.cwd` 读取并透传）
  - `apps/desktop/src/renderer/settingsPresentation.ts`（在 Desktop 设置页 `File mentions` 分组中展示该开关）
- **分工说明**：如果不方便改动 Desktop 端设置 UI，可以先完成 `apps/pi-client` 与 `apps/vscode` 侧改动，Desktop 设置页展示可由维护者在合并前补齐。

### 2. 保留无缓存两遍 `fd` 补查，修正缓存查询分支的条件排除截断顺序

- **保留现有补查逻辑**：继续保留“逐次模糊 `fd` 达 500 条上限且查询非空时，用剩余 7 秒预算补跑一次子串 `fd`、合并去重后过滤评分”的路径（含补查超时时保留第一遍模糊结果）。这是默认关闭缓存时的主搜索路径。
- **修正缓存分支的排除顺序**：当前缓存评分分支先取前 `limit * 2` 条候选，再过滤 `isWorkspacePathExcluded` 并截断到 `limit`。当高分候选里被条件型 `files.exclude`（含 `when` 同级文件检查）命中的数量超过 `limit` 时，最终结果会不足 `limit` 条。
  - 改为在评分选出 top-`limit` 的过程中应用注入的 `isExcluded(path)` 谓词：先做廉价前缀/子序列筛选与评分，仅对有机会进入当前 top-`limit` 的候选执行 `isExcluded` 检查，避免对全量条目做同步 `existsSync`，同时保证结果与“全量过滤后再排序取前 `limit` 条”一致。

### 3. 重构缓存归属：宿主级共享目录清单，每连接独立执行查询

**现状 → 目标**：当前 PR 把跨查询清单 Map 放在 `WorkspaceFileSearch` 实例内，导致 VS Code 侧栏与多个 Session Tab 对同一目录重复扫描和重复占用堆内存；需将清单缓存提升到宿主级共享，每个连接仍各自持有 `WorkspaceFileSearch` 以隔离查询与取消。

不直接将整个 `WorkspaceFileSearch` 改成单例，因为 `#searchVersion` 和 `#activeProcess` 属于单个界面的输入序列（共享整类会导致 Tab A 的新查询取消 Tab B 的查询），且 `boosts` 属于单次 Session 查询参数而非目录清单属性。

建议按以下三个模块重切职责（全部留在 `apps/pi-client/src/host/file-search/`，不改 `src/shared/bridge/*` 协议）：

1. **`WorkspaceFileIndexCache`（新增，宿主级唯一状态所有者）**
   - 唯一持有全部目录快照、正在进行的构建任务、TTL、失败/超限冷却、刷新间隔保护、淘汰策略与宿主级 `dispose()`。
   - 缓存键沿用真实扫描参数：`JSON.stringify([fd.command, args])`（由 `buildFdIndexArguments(cwd, options, fd.supportsDirectoryMarkers)` 生成）。`query`、`limit`、`sessionId`、`boosts`、`useIndexCache` 以及条件型 `files.exclude.when` 不进入键。
   - **并发与快照语义**：
     - 同一缓存键去重，同时最多运行 1 个构建任务；不同键的构建并发受限于宿主级并发槽（见第 4 节）。
     - 快照不可变、整体替换（V1 → V2）；重建期间已有查询继续读取 V1，不加锁。
     - 构建完成回调必须校验 Map 中的 entry 与 build 任务仍为发起时的同一对象身份，防止已淘汰或宿主已 `dispose()` 的晚到结果写回或复活条目；`finally` 必须可靠清理 `build` 登记与并发槽位，杜绝卡死在“构建中”状态；非预期拒绝通过注入的 `RuntimeLogger.error` 报告（不泄露路径、查询或原始参数）。
     - 单个搜索的取消信号不能中止共享构建；淘汰或宿主 `dispose()` 时才通过独立 `AbortController` 终止对应构建子进程。
     - `dispose()` 必须幂等；但已释放的缓存若再收到 `getOrRefresh` / `requestRefresh` 调用，应**直接抛出错误**以暴露错误的销毁顺序，不要静默返回 `undefined` 伪装成正常缓存未命中（正常销毁顺序下，连接自身的 `#searchVersion` 取消机制会先拦截在途查询）。

2. **`WorkspaceFileIndex.ts`（改为无状态构建与评分模块）**
   - 移除类级常驻状态，收敛为单次构建函数（如 `buildWorkspaceFileIndex(...)`，返回 `ready` 或 `unavailable: "too-large" | "timeout" | "fd-error"`，主动取消按 `AbortError` 处理）与评分函数 `rankIndexedEntries(...)`。

3. **`WorkspaceFileSearch.ts`（每连接独立，通过可选依赖注入接入缓存）**
   - 删除内部 `#indexes` Map、本类内 `MAX_INDEXES` 及旧构造 `indexFiles` 布尔开关，改为在构造函数依赖中接受可选的 `indexCache?: Pick<WorkspaceFileIndexCache, "getOrRefresh" | "requestRefresh">`。
   - 宿主连接始终注入共享 `indexCache`，由每次 `search()` 的 `useIndexCache` 参数控制是否使用；构造时省略 `indexCache` 即彻底无缓存，**严禁在省略时隐式 `new WorkspaceFileIndexCache()`**。这样 `apps/pi-client/src/host/file-search/fallbackFileSearch.ts` 的一次性链接查找无需额外开关即可保证永不触碰缓存。
   - `WorkspaceFileSearch.dispose()` 只取消本连接活动查询，不清理共享缓存、不中止共享构建。

4. **双端组装与销毁顺序（禁止模块级全局单例）**
   - **VS Code**（`apps/vscode/src/extension/webview-host/SessionWebviewCoordinator.ts`）：在 coordinator 内创建 1 份 `WorkspaceFileIndexCache`，注入 `#createConnection` 创建的每个 `WorkspaceFileSearch`。`detachSidebar()` 或单个面板关闭不释放缓存；`coordinator.dispose()` 须先销毁侧栏与面板连接，最后显式调用缓存 `dispose()`。
   - **Desktop**（`apps/desktop/src/main/createDesktopBackend.ts`）：在 backend 内创建 1 份 `WorkspaceFileIndexCache`，注入其连接；backend `dispose()` 在 `connection.dispose()` 之后调用缓存 `dispose()`。

### 4. 收紧宿主级容量、构建并发上限，并将清单构建改为流式解析

**现状 → 目标**：当前 PR 按每连接最多 4 份、单份上限 100 万条，且在 `fd` 结束后同步全量拼接解析；需改为宿主级统一条目预算、有限构建并发与流式解析。

- **容量与构建并发策略**（全部默认常量统一定义在 `WorkspaceFileIndexCache.ts` 中供双端复用）：
  - **常驻预算**：建议初始值为**单份上限 `maxEntriesPerIndex = 100_000`**，**宿主总保留上限 `maxRetainedEntries = 200_000`**（按真实 VS Code 路径分布估算约 53 MiB / 106 MiB 稳态堆占用，已覆盖实测 VS Code 仓库的 2.7 万条路径，更大规模仓库需视实际可搜索路径数确认）。
  - **淘汰以 `maxRetainedEntries` 为主**：不再用“最多 4 份”作为硬性项目数配额（避免 Desktop 在 5+ 个小型项目间切换时被人为频繁淘汰重建）。同时保留一个宽松的**键数上限安全阀**（如 `maxIndexes = 16` 或 `32`），专门用于约束无快照条目（构建中、失败冷却、超限冷却）不致无限增长。
  - **构建并发上限**：由于未发布的在途构建不计入 `maxRetainedEntries`，建议增加轻量限制 **`maxConcurrentBuilds = 2`**（同键仍去重，最多允许 2 个不同目录同时构建；槽满时有旧快照继续用旧快照、无快照走普通 `fd`，不建等待队列，下次请求再尝试；槽位必须在进程退出与解析收尾后的 `finally` 中释放，不能在调用 `abort()` 时立即释放）。这样既避免一个慢盘目录卡死其他本地目录建缓存，也限制多目录并发构建的瞬时内存峰值。
  - **接纳顺序**：构建时即以 `min(maxEntriesPerIndex, maxRetainedEntries)` 作为截断上限；发布前先确认新快照本身可接纳，再按 LRU 淘汰其他最久未使用项（并中止被淘汰项的在途构建），禁止为一个必然超限的快照提前清空已有有效缓存。
  - *请确认*：原 PR 描述中 40 万文件是 `tmpfs` 上的生成压测树。方便的话请告知你日常实际使用的工作区在排除 `.git`/`node_modules` 和 ignore 规则后的大致文件数，以确认 10 万条单份上限是否覆盖你的真实场景。

- **流式构建解析**：
  - 保留原 PR 已实现的“逐 chunk 计数超限即 `SIGKILL`”，进一步将解析本身改为流式：使用 `StringDecoder("utf8")` 配合尾部 `remainder` 字符串，在 `child.stdout.on("data", ...)` 回调中逐块按 `\0` 切分、规范化路径并写入数组，复用既有路径规范化规则。
  - 目标是消除 `Buffer.concat` + 整串 + `split` 的多倍中间态峰值内存，并消除 `close` 阶段一次性同步解析带来的主线程停顿（60–85 ms）。仅在 `fd` 正常退出且流消费完成后才发布快照，绝不向查询暴露半成品。
  - 以实测结果验收：在真实大型目录上复测稳态堆、重建峰值与事件循环延迟（不以 pipe chunk 大小代替响应性保证；如复测仍有明显停顿再补充主动让出事件循环）。

### 5. 调整刷新策略：放宽 TTL 并由缓存统一协调 0 命中兜底

**现状 → 目标**：当前 20 秒 TTL 处在比较尴尬的区间——用户刚新建文件几秒内 `@` 依然搜不到，而正常 AI 对话单轮往往超过 20 秒，导致几乎每轮提问都会重新全库扫描一次。

- **默认 TTL 放宽到 60 秒**（继续保持惰性刷新语义：有查询且过期时用旧快照立即作答，同时后台重建；不加定时轮询、文件系统 watcher 或磁盘缓存；单次构建 60 秒超时、失败/超限 5 分钟冷却沿用原设计）。
- **增加尽力改善的 0 命中兜底，并由缓存模块统一决定是否刷新**：
  1. 当本次查询启用了缓存且**查询非空**，若在当前缓存快照中评分后返回 **0 条结果**，则当次查询回退执行一次可随时取消的逐次 `fd` 查询（经相同的过滤和评分）。
  2. **仅当实时 `fd` 返回了 ≥1 条有效候选**（说明两路径结果存在差异，常见于刚新建或移动的文件）时，直接返回这批结果，并调用 `cache.requestRefresh(request)` 通知缓存。
  3. **刷新决策统一收归 `WorkspaceFileIndexCache`**：由缓存自身检查“是否已在构建、是否在失败/超限冷却期、并发槽是否空闲、以及距上次 `builtAt` 是否已过最小刷新间隔（如 5–10 秒，防止符号链接等边界差异引发循环刷新）”。不在 `WorkspaceFileSearch` 中另行维护第二套刷新冷却状态。
  4. 若实时 `fd` 同样返回 0 条（如用户打错字或文件不存在），直接返回空，**0 命中兜底路径本身不额外触发缓存重建**（若此前正常读取缓存时快照本已超过 60 秒 TTL，则按既有 TTL 规则处理）。
  - *边界说明*：该机制属于尽力改善而非严格实时保证——当旧清单中已有其他模糊命中（例如已有 `reportService.ts` 时输入 `report`）不会触发实时查询，仍需继续收窄查询或等待刷新；输错名称时需付出一次可随时中断的逐次 `fd` 耗时。对实时性严格敏感的场景保持关闭缓存即可。

---

## 验收与测试重点

提交修订后，请补充覆盖以下核心契约的自动化测试（聚焦 `apps/pi-client`、`apps/vscode` 与 `apps/desktop` 单元测试及 `pnpm check`），并在真实大型目录上复测共享内存、重建峰值与事件循环延迟：

1. **默认行为与按查询开关**：默认配置下 `indexCache` 为 `false`，不启动无 `--max-results` 的清单构建进程，且两遍 `fd` 补查仍能修复截断漏查；同一连接在 `useIndexCache: true / false` 间切换（或切换不同配置的 `cwd`）实时生效，关闭时不读、不建、且不销毁共享缓存。
2. **宿主级共享与连接隔离**：
   - VS Code 组装测试（`SessionWebviewCoordinator`）：侧栏与多个面板搜索同目录同配置仅启动 1 次清单构建；关闭一个面板后其他连接不受影响；coordinator 销毁后无后台构建残留。
   - Desktop 组装测试（`createDesktopBackend`）：同 `cwd` 多 Session 复用；多 Project 按 `cwd` 分键；backend 销毁时清理全部缓存与构建任务。
   - 查询隔离：A 连接新查询/销毁只取消 A，不影响 B 和共享构建；不同 `boosts` 各自排序且不修改共享快照。
3. **缓存生命周期、容量与并发**：TTL（60s）过期懒刷新、重建失败保留旧快照并进入冷却、超限中止并退回逐次查询、按 `maxRetainedEntries` 与键数安全阀正确 LRU 淘汰、`maxConcurrentBuilds = 2` 槽满跳过且在清理收尾后释放、淘汰或销毁后晚到回调不复活条目、非预期拒绝被记录且清理 `build` 状态、`dispose()` 幂等且释放后再调 `getOrRefresh`/`requestRefresh` 抛错。
4. **流式构建与查询正确性**：跨 chunk 的 UTF-8 多字节字符与 `\0` 边界解析正确；超限立即终止 `fd`；缓存分支在条件型 `files.exclude` 超过 `limit` 时仍能补足 `limit` 条且与全量参考排序一致；0 命中兜底中“实时 `fd` 命中通过 `cache.requestRefresh` 受缓存统一冷却控制、打错字返回空不额外触发重建”。
5. **一次性回退查找**：`fallbackFileSearch` 不注入缓存、不触发清单构建。

如果你愿意按上述方向继续修订，可以在当前 PR 分支上直接更新（如涉及与最新主干的文档/注释冲突可顺带 rebase；Desktop 设置页 UI 若不方便改动请直接留言说明，我们可以在合入前补齐）。再次感谢你的细致工作！
