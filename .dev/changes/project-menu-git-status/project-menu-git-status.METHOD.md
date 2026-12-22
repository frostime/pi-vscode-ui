# Project Menu Git Status — Technical Method Notes

> 本文件记录满足 [project-menu-git-status.TARGET-SPEC.md](project-menu-git-status.TARGET-SPEC.md) 的当前技术路线、待验证假设与被排除方案；细节仍属初稿，可随实现调查调整，但不得静默放宽 `TARGET-SPEC.md`。

## 1. 形态与原型

- 选定形态 **D**：项目菜单保持紧凑，只在顶部增加一张状态摘要块；点击状态块后关闭菜单，在项目触发按钮下方打开锚定式（非模态、无全屏遮罩）Git 详情弹层。
- 详细状态评审原型：[prototypes/project-menu-git-status-prototype.html](prototypes/project-menu-git-status-prototype.html)。
  - 单文件、假数据、无外部依赖；仅用于确认信息层次与交互，不可直接提升为生产代码。
  - 默认显示紧凑菜单；点击顶部状态块打开详情；点击详情里不同 worktree 行可查看 dirty、clean、rebase 冲突三种状态；`Esc`/点击外部/关闭按钮关闭。
  - Worktrees 列表把主 worktree（main checkout）固定置顶，并以分隔线与 linked worktrees 区分；菜单摘要的 worktree 状态点也按主 worktree 在前的顺序展示。
  - 原型只验证暗色 GitHub 主题下的桌面宽度效果；实际实现需使用 Desktop 既有主题 token，并补查亮色主题与窄宽度。
- 被放弃的探索方向：常驻菜单列表（A/B/C，信息过密或抢占动作区）、居中灯箱/模糊遮罩弹层（E，对日常速查过重）。

## 2. 归属与数据流

```text
ProjectActionMenu / ProjectGitDetailPopover（renderer）
  │  projectGitStatus(projectId)
  │  projectGitDetail(projectId, worktreeId)       // 仅传标识，不传路径/命令
  ▼
window.frostpiDesktop（tauriBridge.ts）
  ▼
Rust shell：既有 desktop_request 通用转发，不采集 Git
  ▼
Node main backend（createDesktopBackend.ts）
  ▼
ProjectGitStatus 服务（拟新增 apps/desktop/src/main/projectGitStatus.ts）
  │  projectId → DesktopProjects 记录解析根目录
  │  复用 worktree 发现；固定参数的只读 git 探测
  ▼
投影后的 DesktopProjectGitView / DesktopProjectGitDetailView → renderer
```

- **Owner 在 Desktop Node main**：项目根目录、Project 归属、worktree 发现、动作路径校验都在 Node main；Git 状态与它们同属工作区观察，放在这里可天然复用项目授权，无需把 shell 逻辑挪进 Rust。
- **Rust 不做 Git**：Rust 继续承担窗口、原生进程和 `desktop_request` 转发。`git status` 是短命只读探测，不是需要比 FrostPi 活得更久的外部工具，Node 子进程随 backend 回收正合适。
- **有限桥接**：在 `apps/desktop/src/shared/desktopTransport.ts` 的 `desktopRequestChannels` 增加有限请求通道（拟 `frostpi:projects:gitStatus`、`frostpi:projects:gitDetail`，请求参数不超过现有 2 个上限）；通过 `transport.handle(...)` 返回 Promise，模式与 `frostpi:settings:action` / `frostpi:updates:action` 一致，`tauriBridge.ts` 用 `request(...)` 包装。不新增 Tauri 原生权限，不把数据混入 `DesktopProjectsView` 的广播。
- **不接入 Pi/共享客户端流**：不经过 `frostpi:client:in/out`、`WebviewToHostMessage`、`SessionRegistry`、`ConversationProjection` 或扩展 UI。共享层只复用纯解析/发现能力，不改共享契约。

## 3. Git 采集与投影（草稿）

### 3.1 数据范围与命令

| 数据 | 来源（均只读、固定参数） |
|---|---|
| worktree 列表、当前/主 worktree 身份、分支、detached 状态 | 复用 `apps/pi-client/src/host/sessions/SessionWorkingDirectories.ts` 的 `discoverSessionWorkingDirectories`（内部执行 `git worktree list --porcelain -z`）或直接复用导出的 `parseGitWorktreeList`，不另写解析规则 |
| 当前分支、上游、ahead/behind、staged/unstaged/untracked 计数、未合并冲突项 | 每个 worktree 执行 `git status --porcelain=v2 --branch -z`（porcelain v2 的 branch / `1` / `2` / `u` / `?` 记录） |
| `+N −M` 行数 | `git diff --numstat -z`（工作区）+ `git diff --cached --numstat -z`（暂存区）求和；untracked 不计入行数（仅参与 untracked 文件计数） |
| 进行中操作（rebase/merge/cherry-pick 等）与冲突 | 从 git 目录状态/status 结果解析；只读，不提供继续/中止动作 |
| 详情文件列表 | 复用同一 `git status --porcelain=v2 -z` 输出的路径与状态分组；按需为选中 worktree 返回 |

所有探测通过 `execFile("git", args, { cwd, windowsHide: true, timeout, maxBuffer, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } })` 执行，绝不经过 shell；不执行 fetch/push/checkout/commit 等远程或写入命令。若环境缺少 `git`、目录不是仓库或超时，返回 `available: false` + 原因（如 `not-a-repository` / `git-unavailable` / `timeout`），不抛到 menu 交互层。

### 3.2 视图 DTO 草稿

类型放 `apps/desktop/src/shared/`（例如 `desktopGitStatus.ts`），仅包含投影后的可序列化字段：

```ts
interface DesktopWorktreeGitSummary {
  id: string;                 // 主进程生成的稳定标识，例如 worktree 路径的不可逆/内部 id
  folder: string;             // worktree 文件夹名
  path: string;               // 展示用绝对路径（来自主进程发现结果）
  branch?: string;            // detached 时缺失
  detached: boolean;
  mainCheckout: boolean;      // 主 worktree
  state: "clean" | "dirty" | "conflict";
  operation?: "merge" | "rebase" | "cherry-pick" | "revert" | "bisect";
  upstream?: string;
  ahead: number; behind: number;
  staged: number; unstaged: number; untracked: number; conflicts: number;
  added: number; deleted: number;
}

interface DesktopProjectGitView {
  projectId: string;
  available: boolean;
  reason?: "not-a-repository" | "git-unavailable" | "timeout";
  currentWorktreeId: string | null;
  worktrees: DesktopWorktreeGitSummary[];
}

interface DesktopProjectGitDetailView {
  projectId: string;
  worktreeId: string;
  files: {
    staged: Array<{ code: string; path: string }>;
    unstaged: Array<{ code: string; path: string }>;
    untracked: Array<{ code: string; path: string }>;
    conflicts: Array<{ code: string; path: string }>;
  };
}
```

- `worktreeId` 用主进程自己的内存标识或规范化路径哈希映射；收到详情请求时按项目重新校验该 id 属于当前发现集合，不把 renderer 传来的路径当 cwd。
- 明确 `currentWorktreeId` 的语义：默认取 Project 根目录对应的 worktree（即 Desktop Project `cwd`，不是当前 Session 的 `cwd`），避免把“查看项目”和“查看某个会话目录”混为一谈；若后续需要跟随当前会话 worktree，再单独评估。
- `+/-` 统计需在文档/UI 中明确其来源是 tracked 变更行数，untracked 只贡献文件数。

### 3.3 缓存、刷新与并发

- **按需读取**：打开项目菜单时请求 `projectGitStatus`；打开详情或切换详情内 worktree 时请求 `projectGitDetail`（若摘要阶段已收集文件信息也可复用，但详情接口仍作为独立投影边界）。不启动后台订阅、fs watch 或定时轮询。
- **刷新时机**：菜单打开、详情打开/切换 worktree、窗口重新聚焦时触发读取；对同一项目做短时缓存（建议秒级 TTL）与同请求去重，避免重复执行 git。Project 被移除、`cwd` 变化或请求参数变化时丢弃旧结果。
- **并发与耗时**：当前项目 worktree 优先级最高；其余 worktree 摘要限并发（例如 2–3 个）、逐项超时，允许局部失败以 `state`/错误标记体现，不能因一个 worktree 阻塞整个菜单。渲染层先用已有缓存或固定高度占位，返回后原地更新，状态块出现/刷新不得挤压下方动作项（尤其避免异步结果把 `Open in VS Code` 等命中区域顶走）。
- **渲染层状态管理**：`DesktopShell.svelte` 统一协调 `menuOpen / detailOpen / 选中的详情 worktree`，请求带项目标识/序号；Project 切换或项目被移除后忽略过期响应。避免每次打开都重复探测整个 `DesktopProjectsView`。

## 4. 拟改动文件与职责（草稿）

| 位置 | 责任 |
|---|---|
| `apps/desktop/src/shared/desktopGitStatus.ts`（新） | 可序列化 DTO 与纯 helper/校验；不依赖 Node/UI |
| `apps/desktop/src/shared/desktopBridge.ts` | `DesktopApi` 增加 `projectGitStatus` / `projectGitDetail` 等有限方法 |
| `apps/desktop/src/shared/desktopTransport.ts` | 注册新的有限请求通道（参数 ≤2） |
| `apps/desktop/src/renderer/tauriBridge.ts` | 将新方法接到 `request(...)`；无新 Tauri 权限 |
| `apps/desktop/src/main/projectGitStatus.ts`（新） | Git 探测、超时/缓存/去重、worktree 归属校验、DTO 投影的唯一 owner |
| `apps/desktop/src/main/createDesktopBackend.ts` | 注册 `transport.handle(...)` 路由，连接 `DesktopProjects` 与 Git 状态服务 |
| `apps/desktop/src/renderer/ProjectActionMenu.svelte` | 在 `Open In` 前渲染紧凑状态摘要块（或拆出小组件）；不改变原有动作结构与顺序 |
| `apps/desktop/src/renderer/ProjectGitDetailPopover.svelte`（新） | 锚定式详情弹层展示与 worktree 选择 |
| `apps/desktop/src/renderer/DesktopShell.svelte` | 菜单/弹层开关、请求协调、Esc/外部点击、焦点恢复 |
| `apps/desktop/test/...` | 解析/投影/缓存/授权/超时/错误与 UI 交互测试；可注入伪造 `git` 执行器或夹具输出 |

## 5. 被排除方案

- **Rust 采集 Git 状态**：Rust 只承担原生外壳；短命只读探测放在 Node main 更贴近项目/动作/路径校验，且避免新增 Tauri 权限和 Rust 业务逻辑。
- **renderer 直接调用 git / 传入路径**：违背 renderer 无 Node/原生权限与现有动作信任边界（见 `apps/desktop/SPEC.md` 的外部工具与动作执行约束）。
- **走 Pi RPC 或共享客户端桥接**：会污染会话/插件协议与 `SessionSummaryView`，且 Git 状态与 Pi 会话无关；应保持独立 Desktop 外壳通道。
- **把状态并入 `DesktopProjectsView` 广播**：会让项目切换/列表更新触发 Git 探测，并把较重的详情/路径广播到导航视图；独立请求/响应更稳妥。
- **后台持续 watch/poll**：大仓库成本高且可能与 index 锁竞争；按需读取 + 短时缓存足够。
- **灯箱式居中遮罩弹层**：体验更重；已按原型对比选定更轻的锚定式 popover。

## 6. 未验证项与实现前注意

- **大量 worktree / 大仓库性能**：尚未实测每 worktree `git status` 的延迟与输出规模；实现时需确定超时、并发上限、最大文件条目与本地体验基准。
- **`+/-` 统计成本与语义**：`git diff --numstat` 对大仓库可能较慢；需确认是否在摘要阶段同步返回或仅在详情中补齐，以及是否对二进制/重命名文件给出稳定数值。
- **detached HEAD、无 upstream、bare/prunable worktree、冻结/被删除目录** 的状态呈现与错误降级尚未逐一验证。
- **Windows 环境中的 `git` 定位**：PATH/别名/Store 安装差异需要沿用现有可执行文件探测方式，失败时明确显示不可用。
- **原型只在暗色 GitHub 主题和桌面宽度验证**；实际实现需核对 Desktop 亮色主题与窄窗口（媒体查询/窄布局）下的视觉与可读性。
- **Worktree 详情行仅预览** 与 **只改右上角菜单** 已由用户确认，作为本轮实现边界；若后续要求改变，先更新 `TARGET-SPEC.md` 再扩展契约。
- **Worktree 展示顺序**：主 worktree（main checkout）固定置顶并与 linked worktrees 分隔；摘要状态点也保持主 worktree 在前的顺序。
