# Desktop MSI relaunch Pi startup failure — Technical Method & Spike Evidence

> 本文件记录满足 [TARGET-SPEC](desktop-msi-relaunch-env.TARGET-SPEC.md) 的实测证据、当前技术路线、被排除方案与风险。若后续验证推翻某条路线，更新本文件；不得静默放宽目标契约。

## 1. 根因证据链（全部实测，基线 `main@736460c`）

| 环节 | 证据 | 结果 |
|---|---|---|
| 升级后自动重启由 MSI 立即 CA 拉起 | 用 `dark.exe` 反编译 0.16.2 MSI | `CustomAction LaunchApplication`：`FileKey="Path"`（`frostpi-desktop.exe`）、`ExeCommand="[LAUNCHAPPARGS]"`、`Return="asyncNoWait"`，`InstallFinalize` 之后条件 `AUTOLAUNCHAPP AND NOT Installed`；updater 用 `ShellExecuteW("open", msiexec.exe, /i ...)` 启动，提权由 msiexec 触发 |
| 重启进程只继承系统环境 | 用同型一次性测试 MSI（perMachine、同 CA 类型 210、`AUTOLAUNCHAPP=True`，`/qb` 触发真实 UAC 与 msiexec 安装）拉起 env probe | probe 的 `PATH` 恰等于 HKLM 机器 PATH（44 项、集合完全相等）；用户 PATH 的 30/35 项缺失，包括 `C:\Users\EEG\AppData\Roaming\npm`；`USERPROFILE`/`APPDATA` 正常；`G:\Enviroment\nvm4w\nodejs` 存在 → 后端能起、Pi 找不到 |
| Pi 解析退化到 `pi.cmd` | 真实 `packages/pi-rpc/dist` 以仅机器 PATH 运行 `resolvePiExecutable` | 完整 PATH → `{"command":"node.exe","args":["...\\pi-coding-agent\\dist\\cli.js"],"source":"path-module"}`；仅机器 PATH → `{"command":"pi.cmd","args":[],"source":"path-command"}` |
| `spawn("pi.cmd", {shell:false})` 同步抛裸 `spawn EINVAL` | Node 24.12 实测 + 真实 `PiRpcConnection.start()` 在仅机器 PATH 下 reject | `{"name":"Error","message":"spawn EINVAL","code":"EINVAL"}`；检查发生在 `PiRpcConnection.ts` 的 `spawn(...)`（位于 try/catch 与 `error` 监听之前），故错误不带 `Pi process error:` 前缀，与截图文案逐字一致（Node ≥ 22.19 对 `.cmd`/`.bat` + `shell:false` 的加固） |
| Retry 无效、退出重开恢复 | 机制 + 产品自身注释 | Retry 复用同一 backend 进程与同一 `process.env.PATH`；退出后由 Explorer 启动的进程继承完整用户环境（含 `%APPDATA%\npm`）→ 走 `node.exe cli.js` |

补充观察：
- `settings.json` 中未配置 `frostpi.pi.executable`，确认走自动解析分支；`%APPDATA%\npm\node_modules\@earendil-works\pi-coding-agent\dist\cli.js` 实际存在。
- “经常而非每次”来自触发路径：只有 MSI 自动重启（应用内更新恒为 `AUTOLAUNCHAPP=True`；手动安装勾选 “Launch FrostPi” 也会置该属性）才继承裁剪环境；手动安装后自己从开始菜单打开不会触发。
- 该环境缺失同样会丢掉其它 HKCU\Environment 变量（如用户级 API key、`PNPM_HOME` 等），不只影响 PATH。

## 2. 选定方案

### A. Desktop 启动环境补齐（治本）

新增 `apps/desktop/src-tauri/src/environment.rs`，在 `main()` 最早期、单线程阶段执行一次，然后才做 single-instance claim / profile 解析 / 启动后端：

1. 继承环境优先：以 `std::env::vars_os()` 收集已有变量名与 PATH 作为基础，**不覆盖**已存在变量（保留开发/测试注入的 `FROSTPI_DESKTOP_USER_DATA` 等）。
2. 读取注册表两份环境（`HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment` 与 `HKCU\Environment`），`REG_EXPAND_SZ` 用 `ExpandEnvironmentStringsW` 展开，跳过非字符串类型。
3. 缺失变量补齐（机器级先、用户级后，同名首次胜出）。
4. PATH 合并：保留继承顺序；追加机器 PATH 与用户 PATH 中未出现的条目，按 Windows 语义大小写不敏感 + 去尾斜杠去重；没有新增时原样返回继承字符串。
5. 将需要新增/变更的变量通过 `std::env::set_var` 写回进程环境（edition 2021 安全函数；启动早期无并发线程）。

核心合并逻辑写成纯函数并单测；注册表读取与进程写入是薄封装。新增 `windows-sys` feature `Win32_System_Environment`（`Win32_System_Registry` 已有）。

**被排除**：`CreateEnvironmentBlock(NULL)`——本机实测它在工具进程上下文中返回 54 个变量、PATH 只有机器 44 项且缺少多个 HKCU 变量（如 `TAVILY_API_KEY`），行为不够可预期；直接读注册表两份键可确定性地得到目标合并结果。也不采用把 Pi 搜索路径硬编码为 `%APPDATA%\npm` 的“修解析不修环境”方案：它只能掩盖 Pi 查找，无法恢复 Pi 子进程和外部工具需要的其它用户环境变量。

### B. Windows 启动路径防御（`packages/pi-rpc`）

所有权放在 `packages/pi-rpc`（共享传输层，VS Code 与 Desktop 共用）：

1. `resolvePiExecutable`（win32）：
   - `node_modules` 布局查找不变（已有 `path-module` 正常路径）。
   - PATH 兜底改为在 PATH 各目录中实际查找 `pi.exe`（优先）→ `pi.cmd` → `pi.bat`，返回实际命中的绝对路径；仍标记 `source: "path-command"`。
   - 全部找不到时返回 `pi.exe`（让 spawn 以 `ENOENT` 明确表达“找不到”），不再返回必然 EINVAL 的 `pi.cmd`。
2. 新增 Windows 启动规范化（在 `PiRpcConnection.start()` 构造 spawn spec 前调用）：
   - 命令扩展名为 `.cmd`/`.bat`（大小写不敏感）且 platform 为 win32 时：解析其目录（裸文件名则先在 PATH 中定位）；若存在 sibling npm 布局 `node_modules/@earendil-works/pi-coding-agent/dist/cli.js` 或 `.../dist/bundle/cli.js`，改为 `node.exe + cli.js`（保持原 `source`）。
   - 无 sibling CLI 时抛出 `PiRpcProcessError`，消息包含该命令与可操作建议（配置 `.js`/`.exe` 入口或修复 PATH），不再交给 `spawn(shell:false)`。
   - `.exe` 与其它命令不变。
3. `PiRpcConnection.start()` 将 `spawn(...)` 包进 try/catch，同步抛错包装为 `PiRpcProcessError`，消息带 invocation 的 command 与 source（不泄露 env/凭据）。

**被排除**：用 `cmd.exe /d /s /c` 通用启动 `.cmd`——需要自管 `windowsVerbatimArguments` 引号与 cmd 元字符/`%VAR%` 转义，参数可能被篡改且复杂难测；标准 npm shim 可无损解析为 node CLI，其余情况明确失败更安全。也不修改 MSI 重启流程（由 Windows Installer 控制，已有 `LAUNCHAPPARGS` 契约）。

## 3. 风险与未覆盖

- 纯单元测试无法覆盖真实 MSI/UAC 重启路径；真实升级验证由用户在发布前/下次升级执行（可选先用仅机器 PATH 启动构建产物做本地替身验证）。
- 非 npm 布局且只提供 `.cmd`/`.bat` 的用户配置（例如某些 pnpm 全局 shim）不会自动可用，但会得到明确错误而不是 EINVAL/重试无效；`.exe` shim 与 `.js` 入口可用。
- 注册表展开 `%VAR%` 依赖调用时进程环境；机器级变量在 MSI 重启环境中本身存在，用户级变量若引用另一未展开的用户级变量可能保留原样（少见，且不会覆盖已有值）。
- 合并只补齐，不清理继承环境中的过期条目；符合“正常启动行为不变”约束。

## 4. Spike 复现材料

本地一次性 spike 材料保留在 `tmp/spike-msi/`（未跟踪）：`probe.cs`、`probe.msi`、`run-spike.ps1` 与 `last-env.txt`；`tmp/spike-resolution.mjs` 可复现仅机器 PATH 下 `resolvePiExecutable` → `PiRpcConnection.start()` 的 `spawn EINVAL`。这些是抛弃式实验材料，不进入产品代码。

## 5. 验证记录

- `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml`：16 passed。新增 environment 单测覆盖合并顺序、去重、不覆盖继承值、空 PATH 构建；其中两条 Windows 实测用例读取真实 HKLM/HKCU 注册表：机器环境含非空 Path，且当用户 PATH 存在机器 PATH 未包含的条目时合并结果保留机器 PATH 前缀并包含该用户条目（本机通过）。
- `pnpm --filter @frostime/pi-rpc test`：55 passed（新增 Windows PATH 兜底、npm shim → node CLI、bundle CLI、裸 shim 名、无 sibling 可操作错误、同步 spawn 失败包装等用例）。
- `pnpm --filter @frostime/pi-rpc typecheck`、`lint`：通过。
- `pnpm --filter @frostime/pi-client test`：首次运行 1 例既有的 compaction 时序用例失败，单文件/重跑后 510 passed（48 files）；与本次变更无关的既有波动，已在交付说明中注明。`typecheck`：0 errors（1 条既有 Svelte warning）。
- 重建 `packages/pi-rpc` dist 后复跑 `tmp/spike-resolution.mjs`（仅机器 PATH）：`resolvePiExecutable` 返回 `{"command":"pi.exe","args":[],"source":"path-command"}`；`PiRpcConnection.start()` 拒绝为 `PiRpcProcessError: Pi process error: spawn pi.exe ENOENT`（不再是无声的 `spawn EINVAL`，且不再把 `.cmd` 交给 `spawn`）。完整 PATH 下仍为 `path-module` → `node.exe + cli.js`。
- `rustfmt --check`：`environment.rs` 与新增 `main.rs` 行为 rustfmt 洁净；仓库既有 `main.rs`/`native.rs` 存在与本变更无关的格式差异（未改动）。
- **未执行**：真实 MSI 升级（UAC 安装）后自动重启实例的端到端验证；需用户在下次升级或发布前确认。
