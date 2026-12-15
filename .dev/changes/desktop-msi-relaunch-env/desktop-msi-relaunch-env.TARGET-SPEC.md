# Desktop 应用内升级后找不到 Pi

应用内更新后，MSI 自动拉起的 Desktop 可能缺少用户 PATH。原来能从开始菜单启动的 Node 和 Pi，在这次启动中可能找不到；再次创建会话不会刷新 PATH。

- 只修应用内更新的自动重启。用已发布更新器发送的 `--frostpi-user-data=` 识别这条路径，不要求旧版发送新参数。继续使用升级前的绝对 profile。
- 启动 Node 前只补当前 Windows 用户登录 PATH 中缺失的目录，保留继承的目录顺序。Windows API 读取失败时保留原 PATH，不猜安装位置，也不重试。
- 普通启动和没有该参数的手动 MSI 启动不改环境；其他环境变量、Pi 解析逻辑和 VS Code 不变。

验收：用独立 MSI 产品和测试 profile，从已发布的更新器格式升级。Node 和 Pi 已可由开始菜单启动时，升级自动重启后应使用同一个 profile 并能新建 Pi 会话，无需退出重开。
