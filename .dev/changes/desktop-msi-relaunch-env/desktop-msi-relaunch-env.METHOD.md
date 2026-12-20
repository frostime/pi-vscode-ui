# 技术依据

- **根因证据：** 同型 per-machine MSI 在 UAC 安装后通过 `LaunchApplication` 启动探针，其 PATH 只有机器级目录。用该 PATH 运行现有 Pi 解析，用户级 npm 的 `node_modules` 不可见，解析落到 `pi.cmd`；Node 的无 shell 启动以 `EINVAL` 失败。完整 PATH 下走原有 Node CLI 路径。
- **重启标记：** `v0.18.0` 的 Rust 更新器已经将私有 `--frostpi-user-data=` 写进 MSI `LAUNCHAPPARGS`。参数由升级前的版本发送，所以不新增标记，也不按 PATH 内容猜测启动来源。
- **数据来源：** `CreateEnvironmentBlock` 传当前进程的用户令牌且不继承调用方环境，由 Windows 构建登录环境。本机探针确认有用户 PATH 目录；传空令牌只返回机器环境。`environment.rs` 只取 PATH，不读注册表或复刻变量展开。

测试和发布边界见 [PLAN](desktop-msi-relaunch-env.PLAN.md)。
