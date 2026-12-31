# Project Menu Git Status — Target Specification

> 本文件定义稳定目标与硬约束：只要换一种实现方式仍需满足这些要求，就属于本文件；具体技术路线、数据采集方式和原型说明见 [project-menu-git-status.METHOD.md](project-menu-git-status.METHOD.md)。

## 1. 问题与动机

Desktop 的项目右上角菜单目前只提供动作入口（`Open In`、`Actions`、`Remove Project`），看不到当前工作区的任何状态。开发者在以下时刻需要离开菜单或切到终端：

1. **动手前确认目标**：点击 `Open in VS Code`、`lazygit` 或自定义 Action 前，需要确认当前 Project / worktree 所在分支、是否处于 linked worktree，以及工作区是否干净。
2. **Pi 改完文件后快速收心**：需要知道有没有未提交改动、`+/-` 行数、是否有 staged / unstaged / untracked 文件、是否在 rebase/merge 冲突中，以及领先/落后上游多少。
3. **多 worktree 并行**：同一仓库存在多个 worktree 时，需要看到有哪些 worktree、各自大致状态（clean / dirty / conflict / 领先落后），并能展开查看单个 worktree 的详细变更。

反过来，菜单不应变成 Git 客户端或仪表盘：它需要保持动作入口的简洁，详细状态放在按需打开的独立弹层里。该方向已经通过交互原型选定了 **D：紧凑菜单 + 锚定式详情弹层**（不是灯箱/全屏遮罩，也不是永久展开的工作区面板）。

## 2. 预期行为与范围

### 2.1 菜单内的紧凑状态块

- 顶部紧凑状态块位于 `Open In` 之前，是由一个点击入口承载的摘要：
  - 当前 worktree 的分支名；detached HEAD 时显示短 commit id 或等效标识。
  - linked worktree 标记 / main checkout 身份。
  - `+N −M` 行级差异统计；clean 时显示 `Clean`。
  - 上游同步状态（`↑N ↓M`，无上游或 0 时省略）。
  - 工作区文件状态计数：`staged` / `unstaged` / `untracked`（为 0 的项不显示）；有冲突或进行中的 rebase/merge 等操作时给出明显警示。
  - worktree 概览：worktree 数量、每个 worktree 的粗略状态点（clean / dirty / conflict），以及 `N dirty · M conflicts` 摘要；顺序上主 worktree（main checkout）排在首位。
- 状态块紧凑、可扫读，不列出具体变更文件名；它只负责“一眼确认 + 打开详情”。
- 原有动作项（`Open In`、`Actions`、`Remove Project`）的顺序、可用性检测、作用域（global / project）与点击行为保持不变。状态数据尚未返回或查询失败时，也不能阻塞动作或导致动作项位置跳变。
- 第一版只作用于 **Desktop 右上角项目菜单**；侧栏项目行的 `⋯` 菜单暂不复用这套状态块（见第 5 节待确认边界）。

### 2.2 Git 详情弹层（D · 锚定式）

- 点击菜单里的状态块后，关闭紧凑菜单并打开一个**锚定在右上角项目触发按钮下方**的详情面板；它不是全屏居中的灯箱，不带全屏暗色模糊遮罩，不遮挡/替换整个工作区。
- 详情面板通过关闭按钮、点击面板外或 `Esc` 关闭；打开详情后焦点/键盘路径可用，关闭后不要求自动重新展开紧凑菜单。
- 详情内容：
  1. **当前选中 worktree 摘要**：分支、main/linked worktree 标记、worktree 文件夹名与路径、上游分支、ahead/behind、`+N −M` 行数统计、变更分段条、staged/unstaged/untracked/conflict 数量及进行中操作警示。
  2. **Changes**：按 `Staged` / `Unstaged` / `Untracked` / `Conflicts` 分组的变更文件列表（变更代码 + 相对路径）；clean 时显示无本地变更。大变更集必须可滚动且可截断，同时保留总数，不能把弹层撑出视口或拖垮交互。
  3. **Worktrees**：主 worktree（main checkout）固定置顶，并以分隔线与 linked worktrees 明确区分；linked worktrees 排在其后，不把主 worktree 混在其它 worktree 中。每行显示分支、文件夹/主工作树身份、粗状态（clean / dirty / conflict）、`+/-` 或冲突数、ahead/behind；选中行有明显标记。
- 点击详情中的 worktree 行会**切换当前预览的 worktree**，并更新上方摘要与 Changes 列表；这仅用于查看，不改变 Project、当前 Session 或动作目标（见第 5 节）。
- 弹层只做只读展示，不新增暂存、提交、切换分支、打开单个变更文件等动作；`+/-` 的数值语义应明确（行级差异，不计入 untracked 文件内容）。

### 2.3 失败与边界状态

- 非 Git 仓库、找不到 `git`、探测超时或权限失败时，菜单给出安静、可理解的不可用状态，而不是报错阻塞或展示错误的“clean”。动作项始终可用。
- 打开菜单或详情时数据可以按需加载；加载中、失败或切换项目后迟到的结果不得覆盖当前选中项目的状态，也不得使动作项位移。
- 状态是只读快照，不保证亚秒级实时；不要求在后台持续观察文件系统变化。

### 2.4 明确的非目标（Non-Goals）

- 不做完整 Git 客户端：不提供 stage/unstage/commit/push/pull/fetch/checkout/reset/stash、分支管理、历史提交图或 reflog 浏览。
- 不在第一版让 worktree 行重定向 `Open In` / `Actions` 的执行目录，也不改变 Project 归属、Session `cwd` 或 Project 列表。
- 不新增逐文件打开/逐文件 diff 的详情动作；审阅仍交给已有 `lazygit` / 用户自定义 Diff Action 等动作入口。
- 不为 VS Code Extension 增加对应菜单；不改共享 Pi 会话/插件协议；不通过 Pi RPC、会话事件或对话投影传递 Git 状态。
- 不在侧栏 Project 行或 Session 行上叠加 Git 徽标/状态；第一版只在右上角项目菜单内呈现。
- 不做通知、提醒、自动刷新订阅或跨项目 Git 聚合看板。

## 3. 架构、数据与质量约束

1. **Desktop-only 外壳能力**：该功能属于 `apps/desktop` 的 Project 外壳；VS Code 插件侧不需要实现或构建它，也不得要求 VS Code 侧了解它。
2. **数据归属**：Git 状态的唯一采集与解释权归 Desktop 的 Node 主进程（main backend）。renderer 只接收经过投影的可序列化视图，不执行 `git`、不读取 `.git`、不拼装命令。
3. **有限桥接与信任边界**：renderer 只允许向主进程传递 `projectId`（以及详情所需的 worktree 标识）；项目根目录和 worktree 路径由主进程按自己持有的 Project 记录与 worktree 发现结果解析、校验。绝不接受 renderer 传入的命令、参数或任意路径。
4. **Rust 不承担 Git 业务**：Rust shell 继续只做原生窗口/进程/系统能力与既有请求转发；读 Git 状态是短命只读探测，不需要也不应实现到 Rust 侧。
5. **只读且不干扰 Pi**：Git 探测只能执行只读查询，不能写入仓库、index、锁文件或触发网络远程操作；不拦截、不序列化 Pi 的会话执行与文件写入，不修改 `SessionRuntime`、`SessionRegistry`、`ConversationProjection`、`SessionSummaryView`、Pi 扩展或共享 Webview 协议。不得把 Git 探测结果放进共享的 `WebviewToHostMessage` / `HostToWebviewMessage` 或 `frostpi:client:in/out` 通道。
6. **复用现有所有权**：worktree 发现与分支信息应复用既有工作目录发现能力或其纯解析函数，不在 Desktop 另造一份互相漂移的 worktree 规则；路径等价、Windows 路径与 worktree 边界沿用项目现有约定。
7. **不拖慢菜单**：权限探测、进程启动、超时、缓冲上限与错误收敛都由主进程负责；慢仓库或大量 worktree 不能使菜单动作不可点击，也不能让结果回写时改变已打开菜单的动作命中区域。

## 4. 验收与验证归属

### Agent 负责的客观验证

- **数据投影与解析**：覆盖分支/上游/ahead-behind、staged/unstaged/untracked/conflict 计数、`+/-` 行统计、clean/dirty/conflict 状态、rebase/merge 警示、非 Git 目录与 `git` 不可用/超时场景；解析与投影测试应直接验证真实 `git` 输出格式。
- **桥接与授权**：renderer 只传标识符的请求-响应通路可用；未知 `projectId`、不属于该项目的 worktree 标识、渲染层传入任意路径或命令均被主进程拒绝；切换到其他 Project 后迟到结果不会串显。
- **交互回归**：打开菜单能看到紧凑状态块且原有动作顺序/行为不变；点击状态块打开锚定详情；详情关闭方式（按钮、外部点击、Esc）生效；点击不同 worktree 切换 clean / dirty / conflict 详情；慢响应或失败时不影响动作点击与菜单布局。
- **边界回归**：不修改 Pi 会话/扩展数据流与共享客户端协议；不要求构建/运行 VS Code 插件即可验证 Desktop 侧；在 Desktop 主题（暗/亮）与窄宽度下可读、不溢出。
- **原型对照**：实现后的信息层次、紧凑性与弹层位置应与选定原型一致；原型中的文案、像素值与假数据不是硬性验收标准。

### User 负责的判断

- 对实际 Desktop 中状态块的密度、详情弹层的锚定位置与视觉细节做最终主观验收；如果实现与原型出现实质交互差异，由用户确认是否接受。

## 5. 已确认的边界

下面两项已于 2026-12-23 由用户确认：

1. **详情里的 worktree 行只做预览**：点击只切换详情面板显示哪个 worktree，不改变 `Open In` / `Actions` 后续执行的目标目录；若要让动作切到该 worktree，需要另行确认并扩展主进程校验与动作执行契约。
2. **只优化右上角项目菜单**：侧栏项目行的 `⋯` 菜单保持现状；如果希望行菜单也展示状态，再单独纳入范围。
