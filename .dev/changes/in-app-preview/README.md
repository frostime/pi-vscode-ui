# In-App Artifact Preview（应用内媒体与单页 HTML 预览）

- Skill：`change-based-development`
- 状态：`ongoing`（已完成需求边界对齐、交互形态原型评审与 Desktop WebView2 CSP 技术 Spike，尚未开始产品代码实现）
- 创建 / 更新：2026-12-15
- 分支：`feat/in-app-preview`（基于 `quasi-main@276a562`）

## 目录内容

- [in-app-preview.TARGET-SPEC.md](in-app-preview.TARGET-SPEC.md)：目标契约——用户问题、预期行为、范围红线、双端架构与安全约束、验收归属及待拍板问题。
- [in-app-preview.METHOD.md](in-app-preview.METHOD.md)：当前选定的技术路线——Desktop 私有预览协议 + 沙盒 iframe、VS Code `WebviewPanel` Tab、WebView2 CSP Spike 实测证据、待补测项与被排除方案。
- [prototypes/preview-overlay-prototype.html](prototypes/preview-overlay-prototype.html)：交互形态评审用的抛弃式单文件 HTML 原型（仅用于确认弹窗位置、触发入口与开关手感，不可直接作为生产代码）。
