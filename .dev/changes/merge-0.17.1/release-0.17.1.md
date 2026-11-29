# 0.17.1 本地发布准备清单

更新：2026-11-29。维护者授权完成本地发布准备、将 `quasi-main` 合入 `main`，再回到 `quasi-main` 与 `main` 对齐。**本轮不推送、不打标签、不发布，也不评论或关闭 GitHub 条目。**

产品版本只由 `apps/vscode/package.json` 提供，已用 `pnpm version:set 0.17.1` 设置；版本检查通过。根 `CHANGELOG.md` 保留空的 Unreleased，并将本批条目归入 `0.17.1 - 2026-11-29`。这些准备不代表版本已在远端发布。

## 版本内容

比较基线为本地及远端 `main` / `v0.17.0` @ `6a88072`。最后一项产品修复的合入提交为 `83fb895`，反馈文档提交为 `bab1b91`；后续版本/说明文档提交不引入 #29 或 #44 的产品代码。

| 来源 | 本版内容 | 本地集成锚点 |
|---|---|---|
| PR #20 | 普通 Markdown 链接只走一个宿主打开路径；修复重复打开和文件链接跳顶；VS Code 右键 Copy Link Address / Copy Path | `9609d5d`，head `077d529` |
| PR #31 / issue #32 | 可选 Enter 发送，默认关闭；Shift+Enter 换行，Ctrl/Cmd+Enter 始终发送；提示同步 | `a285e01`，head `6551889` |
| PR #48 | Restart Pi Process 文案，区分重启进程和关闭会话 | `e8a456e` |
| PR #50 | Desktop 动作和会话命令测试夹具跨平台兼容 | `6c6a490` |
| PR #51 | 将 Pi 中断显示为 Stopped，覆盖实时与历史重放，保留普通错误内容 | `9e2c0ef` |
| Pi 1.6.1 兼容 | 读取 `notices.cacheMisses`，兼容旧 `showCacheMissNotices` | `f2d3243` |
| issue #22 限定范围 | Close Session 命令、具名关闭/删除确认；Desktop Project 有注册会话时拒绝移除 | `80ea825` |
| Desktop 链接菜单 | 与 VS Code 对应的两个右键复制动作，菜单跟随消息/会话生命周期 | `ea31da0` |
| Desktop 目录链接 | 修复点击 `dir/` 等目录链接后空白窗口；限制应用文档导航 | `83fb895`，源提交 `6098647` |

VS Code 外链仍由原生信任策略决定是否询问，可信目标可直接打开；Desktop 未新增每次确认。Markdown 本地/远程图片保留，工具结果图片 #27 未合入。两个轮次折叠设置仍保持现有产品行为，#44 仅有反馈草稿。

## 远端收口清单（尚未执行）

2026-11-29 已读取 GitHub 状态：下列 PR 仍 OPEN，远端 `main` 仍是 `6a88072`。PR #20/#31/#48/#50/#51 的最新 head 已逐个验证为 `quasi-main` 的祖先。以后推送前需再次确认远端没有新提交，不重复合入已经包含的 head。

| 项 | 后续处理 |
|---|---|
| PR #20、#31、#48、#50、#51 | 主线推送后按已合入收口；保留提交历史可供 GitHub 识别，不再逐个重复合并 |
| issue #32 | 核心诉求由 #31 满足，可在说明设计取舍后关闭：设置为布尔 `sendOnEnter`，Ctrl/Cmd+Enter 仍发送，未采用其换行提议 |
| issue #22 | 保持开放；可绑定命令已落实，但 Ctrl+F 对话搜索未实现 |
| PR #29 | 拒绝整包；[反馈](feedback/pr-29.md)发布获授权后可作为未合入关闭。欢迎发版后聚焦重提 URL 校验与 Mermaid 链接处理 |
| PR #44 | 保持开放，等待作者按[反馈](feedback/pr-44.md)调整后复审；不计入本版 |

其他 pending 项未纳入本版，不顺带关闭、排期或合并。

## 合并前检查

本轮重新执行的检查结果在此记录，不用此前各 PR 的通过记录代替。全仓和 Rust 检查使用 `bab1b91` 的产品源码与 0.17.1 版本配置；随后只整理说明文档，未改变产品运行代码。首轮打包使用干净提交 `98f083a`。

| 检查 | 结果与证据 |
|---|---|
| `node scripts/version.mjs check 0.17.1` | 通过；唯一产品版本为 0.17.1 |
| `pnpm check` | 通过：工程脚本 13 项，五包 1382 项通过、1 项跳过，合计 1395 项通过；lint、类型、两端 JS 构建及 VS Code 包体预算通过。日志 `tmp/release-0.17.1-check.log` |
| `cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --features custom-protocol` | 通过：Rust 9 项；日志 `tmp/release-0.17.1-rust.log` |
| 文档与 diff 检查 | `git diff --check` 通过；10 份文档的 49 个实际本地链接存在。两份 README 已补齐 Enter 发送和链接复制说明 |

## 本地产物与证据位置

首轮已从干净的 0.17.1 准备提交 `98f083a` 打包并验证：VSIX 包体检查通过（78 项文件，2.67 MB）；Desktop ZIP 的归档检查和提取后的隔离 GUI smoke 通过，22 项检查成功，真实 Pi 和原生弹窗专项未请求。日志使用下表中的合并前文件名。

**最终 Desktop ZIP 必须从最终对齐的干净提交重建并复验。** `prepare-release.mjs` 要求 ZIP 内的 `source.commit` 与当前提交完全一致；仅证明两次提交的 Git tree 或产品源码一致，不能替代这个校验。最终结果以相邻 `.verification.json` 和 `.sha256` 为准，重建后的日志使用 `tmp/release-0.17.1-final-*`。ZIP、报告和本地测试日志均不提交 Git。

| 产物 | 打包 / 验证命令 | 证据 |
|---|---|---|
| VS Code VSIX | `pnpm package:vsix`；`pnpm verify:vsix` | `artifacts/FrostPi-0.17.1.vsix`；本轮日志在 `tmp/release-0.17.1-vsix-*.log` |
| Windows x64 Desktop ZIP | `pnpm package:desktop`；`pnpm verify:desktop` | `artifacts/FrostPi-0.17.1-win32-x64.zip`；相邻 `.verification.json` 包含 ZIP SHA256、源码提交/dirty 状态和提取后真实 EXE 的 smoke 结果 |

最终 ZIP 验证通过后，可运行 `node apps/desktop/scripts/prepare-release.mjs v0.17.1` 检查版本和源码提交并生成本地校验和；这个脚本不创建 Git 标签，也不上传或发布任何内容。

Desktop 验证会打开并操作隔离测试窗口，使用临时 profile、项目和受控 Pi，不接触真实用户会话。常规 ZIP smoke 不等于真实模型、原生弹窗或 MSI 升级验收。没有执行 MSI 签名/安装，也不读取签名私钥。

## 保留的验收边界

- #20 的真实 VS Code 侧栏/标签页打开次数、导航和复制检查尚未全做，维护者此前允许先合入；localhost 内置浏览器打开差异由[独立待办](../../issues/link-context-menu-open-in-vscode.md)跟踪。
- #22 的 VS Code 具名确认接受/取消已有维护者 F5 证据；Desktop 具名系统弹窗未验。其旧 `--native-dialogs` Project 移除断言需要先按新契约修正，常规 smoke 不计作该项通过。
- I6 的原生菜单层是否叠加及托盘手动 Exit 仍需人工观察；真实 MSI 两版本升级未验。完整要求见[测试文档](../../docs/testing.md)，后续发布按[发布流程](../../docs/release.md)核对。

本轮完成时应满足：当前分支为 `quasi-main`，`main` 与 `quasi-main` 指向同一个本地提交，工作区干净；远端分支、标签和发布状态未改动。未来发布必须重新确认授权、源码及被上传产物，不直接沿用已变更源码之前的验证报告。
