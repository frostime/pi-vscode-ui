# PR #27 复审：工具结果图片按需查看

复审日期：2026-12-03。**结论：Ready to merge；维护者随后授权合并，已通过 `3ceb4e1` 合入本地 `quasi-main`。** 未发现阻塞项；保留作者提交历史，没有推送或发布 GitHub 评论。

## 范围与基线

- [PR #27](https://github.com/frostime/pi-vscode-ui/pull/27) 最新 head：`580955cbab269035ebd28abcf5ae336a7714e221`。结束前再次查询，仍为此 head，GitHub 标记 MERGEABLE/CLEAN。
- 已确认的需求来自维护者于 2026-12-02 发布的[公开反馈](https://github.com/frostime/pi-vscode-ui/pull/27#issuecomment-7346739079)，不是旧 PRE-REVIEW 的预算候选。普通对话只传图片引用；在工具卡片内按需查看 Pi 记录的图片；带图工具遵循 #44 的普通折叠规则。
- `origin/main`：`50c7776664a82a031b5bae1f9d500e8411a93b45`；受检 `quasi-main`：`f2fe3d01da8f157fc9601c895e12587b6f26d3cd`，包含 Usage 自动刷新。
- `git merge-tree --write-tree quasi-main 580955c` 无冲突，结果 tree 为 `bd1178d639a25adb8357a754c85e164e85813223`。完整检查针对该 tree 的独立源码副本，不是只检查 PR 原分支。该试合并没有创建合并提交，也没有将 PR 纳入 `quasi-main`；后续 checkpoint 仅保存评审文档。
- 按 `review-code` 完成变更性质、方向、正确性及可维护性审查；加载 `review-pr-value`、`review-code-correctness`、`review-code-maintainability`，并由独立子 Agent 复核后台与桥接。

## 变更性质与方向

PR 声称实现工具卡片内的懒加载图片查看；实际 diff 为 27 文件、+630/−30，包含共享投影、图片引用、桥接请求、Desktop 超限响应、共享 UI 和测试。不是仅增加缩略图。范围与维护者反馈一致，方向检查通过。

| 维度 | 实际变化与检查结果 |
| --- | --- |
| 状态与确定性 | `ConversationItemStore` 新增后台图片集合及带随机代际标识的引用。图片替换、删除、reset 和重建会使旧引用失效；内容不变时保留引用，避免重复加载。相关测试通过。 |
| 执行与并发 | `ToolImages.svelte` 新增请求关联、消息订阅与 Blob URL 生命周期。不同卡片独立请求；离开 Images、折叠或卸载会清理订阅和预览，迟到响应不再解码。DOM 与浏览器检查通过。 |
| 持久化 | None：未新增保存格式、磁盘图片缓存或会话迁移。Pi 仍负责原始历史。 |
| 依赖与契约 | 新增内部 `loadToolImage` / `toolImageResult` 消息与可选图片元数据；SPEC 已更新。无新增依赖，未突破共享客户端/产品宿主边界。 |
| 失败语义 | 不可用、越权或过大的图片返回关联到请求的内联错误，不让工具图片导致普通对话更新失败。Desktop 超限后仍可发送下一张小图，测试通过。 |
| 资源与规模 | 后台持有已记录的图片字节；普通会话快照仅含引用，前端只加载各已打开卡片的当前图片。单结果数量、单图大小限制保留；这不是后台按需读盘或整个进程的总内存上限。 |
| 信任与权限 | 增加读取记录图片的桥接入口，沿用 Connection 的 displayed Session 授权。不存在新文件读取、工具重跑或网络访问能力；越权和陈旧引用测试通过。 |

可逆性：没有持久格式或外部公共 API 的单向迁移，属于可回退变更。

`BRIDGE_VERSION` 保持 3.5 不构成本次阻塞：现有 SPEC 要求对既有必填字段或 delta 语义变化换号，本次是可选元数据及新请求类型。旧 UI 不发新请求，新 UI 从旧 Host 收不到图片引用，因此不会进入取图路径。没有把“新增消息就必须换号”的历史惯例提升为规范之外的新门槛。

## 已发布反馈逐项核对

| 要求 | 结论与证据 |
| --- | --- |
| 折叠时只显示图标 × 数量 | 通过。`ToolActivity.svelte` 显示数量，折叠状态不挂载取图组件；浏览器初始工具图片请求数为 0。 |
| Images / Input / Output，首次展开默认 Images | 通过。`toolSectionPlan.ts` 选择 Images；用户选择其他标签后折叠/重开保留标签，不自动取图。既有 Changes 仍可按工具内容出现。 |
| 普通更新不带 Base64 | 通过。`ConversationItemStore.upsertTool` 只把 id/name/MIME/size 投影到 UI。回归用例包含 12 张、每张 3 MiB 的结果：快照小于 8,000 bytes 且不含 dataUrl，单图仍可取回。 |
| 多图只加载当前一张 | 通过。首开请求第一张；Next 切换请求第二张并释放旧 URL；放大复用当前 Blob，不另行取图。 |
| 折叠或离开 Images 释放资源 | 通过。取消的是前端待响应订阅，后台读取是同步内存查找，没有另建取消协议。DOM 覆盖未完成加载、会话变化及并发卡片；浏览器实测迟到响应未生成 Blob，最终 4 个已创建 URL 全部释放。 |
| 图片必须来自 Pi 的记录 | 通过。实时 partial/final 与恢复历史均由 `extractToolOutput` 解析 Pi 的 result/content；无重读路径或重新截图。投影测试覆盖记录接管与恢复。 |
| 保留 #44 普通分组及 Worked | 通过。最终 diff 不修改 `collapseTurnTrace.ts`；DOM 覆盖运行分组、结束摘要与再次折叠。浏览器验证结束后 Worked 隐藏带图工具并释放预览，重新展开后仍可查看。 |
| Desktop 32 MiB 限制不能阻断对话 | 通过。工具图字节不参与普通同步；单次图片响应若超限，`publishDesktopEvent.ts` 发送小型关联错误。保留既有传输上限。 |

## 验证证据与边界

对 merge-tree 源码执行 `pnpm install --offline --frozen-lockfile`、`pnpm check`，两者退出码均为 0。副本位于 `tmp/pr27-review/source/`，使用独立依赖安装，没有手工链接主工作区 node_modules，也没有删除任何 worktree 或依赖目录。

- 版本策略、lint、类型检查、两产品 JavaScript 构建、bundle 预算全部通过。
- 工程脚本测试 13 通过；RPC 45、provider usage 162、pi-client 486、VS Code 538 通过/1 跳过、Desktop 230。**合计 1474 通过、1 跳过。**
- 三处 Svelte typecheck 重复报告同一个既有 `ExtensionUiRequestCard.svelte` tabindex 警告；该文件不在 PR diff。没有新增类型错误。
- 浏览器使用本次生产 webview bundle 和真实 `ClientApp`，宿主消息及 PNG 内容为受控 fixture。验证 280/430/1280px，无横向溢出；放大图中心分别为 140、214.99、640px。暗色和合成浅色变量下检查了 280px 卡片；切图、标签切换、折叠、迟到响应、Escape、Worked 与 Blob 释放通过，无捕获到的运行时错误。
- 没有运行真实 Pi/provider 调用、VS Code Extension Host 原生交互、Windows Desktop GUI 或本轮 VSIX/安装包验证。浏览器检查不等同于这些验证。

日志为 `tmp/pr27-review/install.log`、`check.log`；浏览器 fixture 为 `browser.html`，截图为 `dark-280.png`、`light-280.png`、`enlarged-280.png`、`dark-1280.png`。这些临时文件帮助重跑，不替代上文已记录的范围和结论。

## 关联项与后续操作

- **#44** 已在基线内；本 PR 的图片工具遵循其分组与 Worked 契约，不再保留缩略图常显例外。
- **#29** 是 Markdown 图片/外链策略的相邻 PR，仍 open；本 PR 查看的是 Pi 工具结果，不依赖其设计，也不需要捆绑合并。已检索 image 相关 open PR/issue，未发现需要先合并的同目标事项。
- 维护者授权后，已通过 `3ceb4e1` 将完整 `580955c` 以 `--no-ff` 合入 `quasi-main`，保留贡献者历史。`git diff bd1178d 3ceb4e1 -- . ':(exclude).dev/**'` 为空，证明除评审文档外的全部文件与受检组合一致；作者 head 也是合并提交的第二 parent。因此沿用已通过的完整检查，无需重复测试相同源码。
- 本结论不自动授权同步 main、推送、发布反馈或纳入某个发行版本。旧 I3“必须先决定图片总预算”的门槛已被公开反馈和本次实现解决，无需再按旧方案重新讨论预算。
