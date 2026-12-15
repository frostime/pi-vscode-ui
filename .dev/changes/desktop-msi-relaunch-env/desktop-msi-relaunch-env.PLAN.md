# 实施与验证

- [x] 在 Desktop Rust 的启动边界按现有 MSI 参数补 PATH，保留 profile 校验。
- [x] 撤掉共享 Pi 启动改动；现有 MSI 参数格式不变。
- [x] Windows 上运行 `cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml`：11 项通过，覆盖 PATH 增量合并与既有 profile 参数。
- [x] `pnpm build:desktop` 后，用不含 Node 或 Pi 的最小 PATH 和现有私有 profile 参数启动打包布局：隔离 profile 中已启动已安装的 Pi 并完成离线 RPC 命令，没有模型请求。这是重启模拟，不是 MSI 安装。
- [ ] 用独立产品标识、安装位置及测试 profile 做一次真实旧版到新版 MSI 升级，验证自动重启后能新建 Pi 会话。不要替换正常安装。
