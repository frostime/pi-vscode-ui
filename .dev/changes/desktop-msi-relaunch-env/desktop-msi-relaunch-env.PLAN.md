# Desktop MSI relaunch Pi startup failure — Plan

## 阶段 1：环境补齐（Desktop Rust）

- [x] 新增 `apps/desktop/src-tauri/src/environment.rs`：注册表读取 + 展开 + 纯合并函数 + 单测。
- [x] `Cargo.toml` 增加 `windows-sys` feature `Win32_System_Environment`。
- [x] `main.rs` 在最早期调用环境补齐（先于 single-instance/profile/backend）。
- [x] `apps/desktop/SPEC.md` 记录启动环境补齐契约。
- [x] 运行 `cargo test`（至少覆盖 environment 单测与既有 Rust 测试）。

## 阶段 2：Windows 启动路径防御（`packages/pi-rpc`）

- [x] `resolvePiExecutable.ts`：win32 PATH 兜底实际查找 `pi.exe`/`pi.cmd`/`pi.bat`，找不到返回 `pi.exe`。
- [x] 新增 Windows `.cmd`/`.bat` 启动规范化：sibling npm CLI → `node.exe + cli.js`；否则可操作错误。
- [x] `PiRpcConnection.start()` 同步 spawn 错误包装为 `PiRpcProcessError`（含 command/source）。
- [x] 更新/新增 vitest 测试并运行 `pnpm --filter @frostime/pi-rpc test`、typecheck、lint。
- [x] 更新 `packages/pi-rpc/SPEC.md` 契约。
- [x] 重建 `packages/pi-rpc` dist 并运行受影响的下游检查（pi-client/desktop 类型检查或测试）。

## 阶段 3：收尾与证据

- [x] 以仅机器 PATH 复跑 `tmp/spike-resolution.mjs` 验证真实 dist 不再 EINVAL（修复后应走到 sibling CLI 或明确报错/正常解析）。
- [x] 更新 `TARGET-SPEC`/`METHOD` 验证记录与 README 状态。
- [x] 检查完整 diff 与文档，提交到分支 `fix/desktop-relaunch-pi-env`。

## 未执行项

- [ ] 真实 MSI 升级后自动重启实例新建会话成功（需用户 UAC 安装到本机，由用户在发布前或下次升级确认）。
