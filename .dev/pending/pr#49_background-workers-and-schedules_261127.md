---
created: 2026-11-27
updated: 2026-11-27
source: https://github.com/frostime/pi-vscode-ui/pull/49
---

# PR #49：显示后台 worker 和定时任务

**状态：未纳入 0.17.1，暂缓。** #49（`816ac11`）显示 Pi 扩展报告的后台 worker 和定时任务，并提供 worker 只读转录与停止入口。这是新功能，涉及 Pi RPC、Host 与 Webview 之间的契约和打包体积预算。当前只做过初筛，尚未专项评审。

**重新评估前：** 先确认 FrostPi 要支持哪些 Pi 扩展事件和操作，再核对 worker 的生命周期、转录读取权限和停止作用域。PR 的目标是停止当前轮次不影响分离运行的 worker；验证时须分开检查这两种停止操作。产品验证范围需覆盖共享实现的两个宿主。
