# Desktop MSI relaunch Pi startup failure — Target Specification

> 本文件定义稳定目标与硬约束；根因实测证据、技术路线与被排除方案见 [desktop-msi-relaunch-env.METHOD.md](desktop-msi-relaunch-env.METHOD.md)。

## 1. 问题与动机

Windows Desktop 通过 MSI 升级后，若用户在更新的最后一步直接进入自动重启的新实例（应用内更新的 `AUTOLAUNCHAPP=True`，或手动安装 MSI 时勾选“Launch FrostPi”），新实例中新建/继续会话会报：

```
Pi could not start
spawn EINVAL
```

错误提示里的 `Retry` 在同一次运行内始终失败；只有完全退出 Desktop、从开始菜单/桌面快捷方式重新打开后才恢复。用户无法把这种失败与“环境继承缺失”联系起来，提示还引导用户去检查 Pi/Node 安装或手改 executable，而这些都不是真正原因。

根因（已由 `METHOD.md` 的 Spike 实测确认）：MSI 的 `LaunchApplication` 自定义动作拉起的新进程只继承**系统级环境**，用户级环境（含用户 PATH）整体缺失。Pi 通常安装在用户级 npm 全局目录 `%APPDATA%\npm`，于是 `resolvePiExecutable` 找不到 Pi 的 `node_modules` 布局，退化为 `command: "pi.cmd"`；在 Node ≥ 22.19（FrostPi Desktop 强制要求）上，`spawn("*.cmd", { shell: false })` 会同步抛出 `EINVAL`，正是截图中的裸 `spawn EINVAL`。

同一缺陷还有两个独立触发面：

1. Windows 上 `resolvePiExecutable` 的兜底命令写死为 `pi.cmd`，在受支持的 Node 版本上**永远无法被 spawn**；任何导致 PATH 扫描不到 `node_modules` 布局的场景（pnpm/Volta 等安装方式、用户 PATH 缺失或过期）都会撞上它。
2. 用户按错误提示通过 “Configure Pi” 把 `frostpi.pi.executable` 配成 `.cmd` shim 路径时，同样会同步抛 `EINVAL`，且重启也无法自愈。

## 2. 预期结果与范围

### 2.1 环境修复（Desktop）

- MSI 自动拉起的新实例启动后，进程环境包含注册表中缺失的机器级与用户级环境变量；用户 PATH 条目（如 `%APPDATA%\npm`）被正确补齐。随后新建会话能正常找到并启动 Pi，无需退出重开。
- 普通启动（从 Explorer/开始菜单/开发终端）的环境行为不变：继承到的 PATH 顺序与已有覆盖值保持不变，注册表合并只做增量。
- 修复发生在 Desktop 进程环境的拥有者（Rust 启动边界），对 Node backend、Pi 子进程以及 Rust 侧启动的外部程序一致生效；不针对 Pi 的安装位置写死回退路径（如直接拼 `%APPDATA%\npm`）。
- 从注册表补齐的变量不覆盖进程已继承的同名变量（保留开发/测试注入的覆盖，例如 `FROSTPI_DESKTOP_USER_DATA`）。

### 2.2 Windows 启动路径防御（`@frostime/pi-rpc`）

- Windows 上 PATH 兜底不再直接返回裸 `pi.cmd`：优先返回 PATH 中实际存在的 `pi.exe`，其次 `.cmd`/`.bat` 的绝对路径；都找不到时给出“找不到可执行文件”类错误，而不是 EINVAL。
- 任何来源（PATH 兜底或用户配置）解析出的 `.cmd`/`.bat` 命令，在不经过 shell 的前提下：若其目录存在 npm 全局布局的 Pi CLI（`node_modules/@earendil-works/pi-coding-agent/dist/cli.js` 或 `dist/bundle/cli.js`），改为用 `node` 直接启动该 CLI；否则在启动前失败并给出可操作错误（提示配置 `.js`/`.exe` 或修复 PATH），不得把 `.cmd` 交给 `spawn(..., shell: false)`。
- `PiRpcConnection.start()` 中同步的 `spawn` 失败必须作为 `PiRpcProcessError` 携带实际解析出的 invocation 信息（command/source）呈现，而不是裸的 `spawn EINVAL`。
- 非 Windows 平台与正常解析路径（configured `.js`/`.exe`、PATH 中 `node_modules` 布局）行为保持不变。

### 2.3 明确的非目标（Non-Goals）

- 不通过 `cmd.exe /c` 或其他 shell 方式启动 `.cmd`/`.bat`（引入引号与 `%` 展开等注入/转义风险，除标准 npm 布局可解析为 node CLI 外，改为明确失败）。
- 不修改 MSI 的 `LaunchApplication` / `AUTOLAUNCHAPP` 重启机制、更新流程或 profile 参数传递。
- 不改变 VS Code 扩展宿主的进程环境来源（VS Code 正常继承用户环境）；共享的 `pi-rpc` 解析修复对两端一致生效。
- 不引入新的持久化状态、重试策略、Pi 猜测路径清单或凭据存储。

## 3. 架构与质量约束

1. **所有权归属**：桌面环境补齐由 `apps/desktop/src-tauri/src/environment.rs` 拥有并在 `main` 最早阶段执行；Windows 可执行文件解析与启动规范化由 `packages/pi-rpc` 拥有。共享层（`apps/pi-client`）不感知 MSI 或注册表。
2. **增量合并**：注册表机器级 + 用户级环境只补齐缺失项；PATH 合并保持继承顺序，追加未出现的条目（Windows 大小写不敏感去重），正常启动的 PATH 不变。
3. **失败显式**：不可启动的 `.cmd`/`.bat` 必须给出可诊断错误并说明目标（`.js`/`.exe` 或 PATH），不得静默回退到非等价命令或降低为 `spawn` 裸错误。
4. **可测试性**：合并逻辑与 Windows 启动规范化必须是可注入输入的纯逻辑，便于在单测中覆盖 Windows 语义而无需真实 MSI/UAC。
5. **文档同步**：`apps/desktop/SPEC.md` 记录启动环境补齐契约；`packages/pi-rpc/SPEC.md` 记录 Windows `.cmd`/`.bat` 启动与失败契约；不改 README、CHANGELOG 或版本号。

## 4. 验收与验证归属

- **Agent 拥有的自动检查**：
  - Rust 单测覆盖环境合并：缺失变量补齐、不覆盖继承值、PATH 顺序/大小写去重、机器与用户变量冲突优先级（继承 > 机器 > 用户）。
  - `pi-rpc` vitest 覆盖：win32 下 PATH 查找 `pi.exe`/`pi.cmd` 与找不到时的结果；`.cmd` 通过 sibling CLI 解析为 `node + cli.js`；无 sibling CLI 时抛出可操作错误；`.exe`/正常路径不变；同步 spawn 失败包装为 `PiRpcProcessError`。
  - 变更包的类型检查、lint 与既有测试。
- **需要用户/人工验证的项**：
  - 真实安装 MSI 升级后自动重启实例新建会话成功（依赖真实 UAC 安装，由用户在发布前或下次升级时确认；本分支不擅自安装覆盖用户既有应用）。
  - 开发侧可用“仅机器 PATH 启动 Desktop”复现环境缺失并验证修复后 Pi 子进程能正常拉起（可作为可选的本地验证，不替代真实升级验证）。
