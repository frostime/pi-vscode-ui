# Desktop 项目菜单 Git 状态：实现说明

[目标与范围](project-menu-git-status.TARGET-SPEC.md) · [交互原型](prototypes/project-menu-git-status-prototype.html) · [Desktop 契约](../../../apps/desktop/SPEC.md)

## 一次打开，一份快照

`DesktopShell.svelte` 只把顶部菜单对应的 Project ID 交给 `ProjectActionMenu.svelte`。后者复用原有的定位、Esc、外部点击和焦点恢复逻辑，在同一个容器中切换菜单和非模态详情。`ProjectGit.svelte` 保持挂载，因此打开详情、切换预览都不需要第二次读取，也没有两份可能互相矛盾的摘要和文件数据。菜单给加载、成功和失败状态预留相同的宽高。

1. 打开顶部菜单时，`projectGitWorktrees(projectId)` 通过 Desktop 私有通道请求列表。Node 后端 `ProjectGitStatus` 核对当前 Project，以其目录所在的 **Git 根目录** 为准，不跟随 Session。复用共享的 `parseGitWorktreeList`，保留 Git 的主工作树优先顺序，排除 bare 和 prunable 记录。不能直接使用 Session 目录列表：它会按项目子目录筛选、重排，并在 Git 失败时回退到单个目录。
2. 后端为本次发现的每个 checkout 发行一次性 ID。菜单优先读取当前 checkout，再优先用户选中的预览，同时最多发出两个 `projectGitStatus(worktreeId)` 请求。后端只接受最新列表中属于当前 Project 的 ID，探测前再核对工作树根和 Git 公共目录。renderer 不提供路径、参数或命令，Rust 只转发。
3. 关闭或切换 Project 后停止调度，迟到结果只属于已销毁的组件；再次打开重新发现。不跨菜单缓存，不订阅文件事件，也不在恢复窗口焦点时刷新。独立的 worktree 可以分别失败，不阻塞动作。

## 统计口径与安全边界

- `gitPorcelain.ts` 解析 porcelain v2 和 numstat 的 NUL 分隔输出。暂存与未暂存是两个视角，同一文件可同时出现；未合并项单列。每组保留总数并限制预览条数。操作标记来自该 checkout 自己的 Git 目录。
- 行数按工作区相对状态查询得到的 HEAD 的净变化计算；未提交过的仓库与空树比较。分别累加两次 diff 会重复计算暂存后又修改的行。未跟踪文件只计文件数，二进制不计行数。仅 diff 失败时仍显示文件状态，不把未知行数记作零。
- Git 以固定参数启动，限制时间与输出，不通过 shell。关闭可选写锁、远程协议、延迟取对象、文件监视器、外部 diff、textconv 和自定义 clean/process 驱动。探测不进入子模块运行其工具；只统计父仓库的 gitlink 变更，在有 `.gitmodules` 的仓库注明范围。Git 即使退出码为 0 也可能跳过无权访问的目录或忽略文件，这类结果不作为 clean。
- 不改 Pi RPC、共享 Webview 消息、Project 广播、会话或动作目标。用户可通过现有外部工具进一步检查或操作仓库。

## 验证入口

- `pnpm --dir apps/desktop exec vitest run test/projectGitStatus.test.ts test/desktopWire.test.ts`：用临时仓库检查投影、身份校验、错误与只读行为。
- `pnpm build:desktop` 后在 `apps/desktop` 下运行 `node scripts/smoke.mjs --project-git`：会打开可见窗口，在临时配置和真实 Git 仓库上检查菜单与详情交互并保存截图。该检查不替代用户对信息密度和视觉细节的验收。
