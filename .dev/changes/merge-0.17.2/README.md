# merge-0.17.2

**状态：进行中，#26 反馈已发布，新 head 待复审；#46 已评审，需要修改，后续操作待定。** 建立于 2026-11-30，更新于 2026-12-02。采用 `change-based-development`、`manage-merge-tasks` 和 `review-code`。

本单元只协调 0.17.2 的 PR 批次，不承载源码实现。#28、#44 及维护者补丁已合入并推送到 `main`（`b5b24e9`）；产品版本仍为 0.17.1，尚未打标签或发布 0.17.2。

- [handover/R2-continue-pr26-pr46.HANDOVER.md](handover/R2-continue-pr26-pr46.HANDOVER.md)：最新交接，新会话先读；包括 #26 交接前更新、#46 尚待决定的操作及 Windows junction 安全提醒。
- [PLAN.md](PLAN.md)：当前阶段、评审证据、下一步和挂起事项；这是批次状态的权威记录。
- [pr26-feedback.DRAFT.md](pr26-feedback.DRAFT.md)：原始英文反馈稿留档；已核实由维护者账号发布并附 HTML，元数据包含公开链接，不要重复发送。
- [pr26-response-metrics.PROTOTYPE.html](pr26-response-metrics.PROTOTYPE.html)：与草稿配套的独立交互原型，直接用浏览器打开；用于布局和交互参考，不是产品实现。
- [pr46-review.md](pr46-review.md)：#46 的正式评审结果，包含窄栏控件裁切问题、对照截图、最小修复建议与验证边界。
- [handover/R1-continue-pr26.HANDOVER.md](handover/R1-continue-pr26.HANDOVER.md)：已消费的接手背景，历史状态不替代 PLAN。
- [PRE-REVIEW.md](PRE-REVIEW.md)：2026-11-30 的粗筛快照，表列 16 个候选 PR。包含已完成事项的旧状态，不是当前待办；仅在评审对应 PR 时读取相关章节。

本阶段继续处理 #26，并于 2026-12-01 新增 #46；PRE-REVIEW 中 #46 不在本批的表述仅是历史快照。#19+#30 的队列合并、#27 的图片预算仍挂起；其他 PR 不在本阶段，不预排下一批。已完成 #28 的收尾 change 和 #28/#44 的 pending 记录已清理，历史可从 Git 查询。
