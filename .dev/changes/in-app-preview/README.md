# In-App File Preview（应用内文件预览）

- Skill：`change-based-development`
- 状态：`ongoing`。Desktop 已接入静态媒体、只读代码和文本；VS Code 已接入 HTML/SVG 预览。**Desktop HTML 尚未启用**：先确认宿主能独立拒绝预览页的 IPC 请求，见 METHOD §2.3。
- 验证（`a2036d7`）：`pnpm check` 通过；隔离的 WebView2 冒烟测试覆盖设置、行范围、查找、刷新与关闭。隔离 VS Code 实测侧边栏右键预览、HTML 交互和刷新、SVG 缩放平移复位及打开源码。尚未完成全部隔离与联网资源验收。
- 创建 / 更新：2026-12-15 / 2026-12-26
- 分支：`feat/in-app-preview`（基线 `quasi-main@b3c3de6`）

[目标与验收](in-app-preview.TARGET-SPEC.md) · [技术路线与 WebView2 实验](in-app-preview.METHOD.md) · [交互原型（采用 A，仅供评审）](prototypes/preview-overlay-prototype.html)
