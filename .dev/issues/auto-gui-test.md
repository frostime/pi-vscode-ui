Created: 2026-11-27

# 自动化 VS Code GUI 测试

当前 FrostPi 的验证手段（单元/DOM 测试、隔离 Extension Host E2E）都无法真正驱动 VS Code GUI 里的鼠标和键盘操作，依赖维护者人工 F5 验证。0.17.1 批次中 #22 的原生确认框点击因此始终缺一份自动化证据（E2E 明确记录 `confirmedSessionClose: "not-exercised"`）。

目标：找到一种让 Agent 操纵真实 VS Code GUI 完成扩展测试的方法（类似浏览器自动化中的 browser-user 方式），覆盖命令面板、原生确认框、侧栏交互等场景。
