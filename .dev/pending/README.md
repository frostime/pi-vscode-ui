# Pending

追踪**已做过初步检查或评估，但暂时决定挂起、延后处理**的 Task / Issue / PR。

> **Note:** 本目录仅由主维护者 `frostime` 维护，其他贡献者请勿修改或提交变更。

## 定位与常见来源

用于沉淀前期的排查上下文（如当前状态、审查结论、关联 Issue、记录或代码冲突等），避免后续重新接手时重复踩坑。常见来源包括：

- **从变更中剥离的暂缓项**：原计划纳入某次 PR / Issue bundle（如 `changes/` 下的合并任务），经核查后决定暂不合入。
- **待跟进的外部 PR**：已提出修改意见（Changes Requested）、等待作者响应或修改的 PR。
- **本地挂起的任务**：本地已发起或部分完成的 Task，但因依赖未就绪或优先级调整，暂不推进 / 暂不 Merge。

## 命名规范

格式：`<slug>_<shortname>_<start-track-date>.md`

- `<slug>`：来源类型与编号（如 `pr#3`、`issue#12`、`task`）
- `<shortname>`：简短的英文主题词（kebab-case，如 `migrate-brand`）
- `<start-track-date>`：开始追踪的日期，格式 `YYMMDD`（如 `260823`）

**示例**：`pr#3_migrate-brand_260823.md`

## 内容规范

使用精简的 YAML Frontmatter 记录元数据，`<BODY>` 部分自由记录排查细节、暂缓原因及重新激活（Unblock）的条件：

```markdown
---
created: <YYYY-MM-DD>
updated: <YYYY-MM-DD>
source?: <URL link>
---

<BODY>
```