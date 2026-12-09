---
created: 2026-12-09
updated: 2026-12-09
---

# 测试套件垃圾测试审查（全仓）

- 范围：`apps/pi-client/test`、`apps/vscode/test`、`apps/desktop/test`、`packages/pi-rpc/test`、`packages/provider-usage/test`、`scripts/test`
- 体量：195 个测试文件，1261 个用例，约 30k 行；`vi.*` 调用 581 处
- 基线：`quasi-main` @ `411f31c`
- 记录日期：2026-12-09
- 采用 SKILL：`prune-garbage-tests`（结论阶段）；判断测试价值时参照 `write-the-right-tests`

## 结论

**整体健康，没有成规模的垃圾测试。** 四个批次里真正可清理的只有 1 个文件删除、4 个用例删除、3 组用例合并、约 10 处弱断言改写，全仓 1261 个用例中净减少个位数。重 mock 的测试集中在两类合理场景：注入的 spy（logger、`onChange` 回调、registry 替身）和原生边界替身（`vscode` API、`workspace.fs`、Tauri `invoke`、受控 Pi 子进程）。没有发现断言 mock 预设返回值、或大量手写 fake 模拟数据库/队列后只验证 fake 自身的情况。

真正的意见集中在一点：**相当一批 DOM 测试用 CSS 类名当查询锚点**（见 D1），这是本仓库唯一系统性的测试写法问题。

本文件只记录，尚未修改任何文件，也未运行测试。

## 判断前提（审查时采用，供复核）

1. 外部契约 = 用户可见行为 + 跨进程/跨产品边界：Pi RPC 协议与方言、webview bridge 消息与授权、Session 生命周期与持久化文件、Desktop bridge/IPC 与打包产物、provider-usage 的外部 HTTP 契约、共享 UI 消费的投影模型。
2. 不算契约：私有 helper 的内部组织、内部调用次数与顺序、日志措辞、CSS 类名、可随意更改的界面文案（SPEC 明确锁定的除外）。
3. SPEC 文件声明的约束算契约：`apps/pi-client/SPEC.md`、`src/host/session-lifecycle.SPEC.md`、`src/shared/bridge/webview-bridge.SPEC.md`、`src/host/catalog/session-catalog.SPEC.md`、`src/core/conversation/conversation-projection.SPEC.md`、`src/core/extension-ui/extension-ui.SPEC.md`、`packages/pi-rpc/SPEC.md`、`packages/provider-usage/SPEC.md`、`apps/desktop/SPEC.md`。
4. `apps/pi-client` 的测试同时保护 VS Code 与 Desktop；`apps/vscode/test/unit/*.dom.test.ts` 测的是共享 UI，不是 VS Code 专属行为。
5. 项目没有覆盖率门槛：`ci.yml` 只跑 `pnpm check`（lint/types/tests/build），无 coverage 配置。删除不会因覆盖率下降被拦。
6. 已有真实验证设施：`apps/pi-client/test/fixtures/`（`fake-pi.cjs`、`queued-pi.cjs`、`session-commands-pi.cjs`、`queuedRecoveryHost.ts`、`sessionCommandsHost.ts`）、`test/isolatePiSettings.ts`、`apps/vscode/test/e2e/runTest.cjs`、`apps/desktop/scripts/smoke.mjs`。
7. 关联历史 bug 的测试默认不静默删除，需 `git log -S` / `git blame` 核实后单列。
8. 替换优于删除：mock 失真但契约真实时，改成接口级或 Agent 验证，而不是直接删。

## 待执行清单

### A. `apps/pi-client/test`（54 文件 / 420 用例）

| 编号 | 位置 | 问题 | 处理 |
|---|---|---|---|
| A1 | `host/providerUsageDispatch.test.ts:8` 与 `:12` | 同一 `vi.mock("@frostime/provider-usage", …)` 连写两次，第二条无效 | 删除 `:12` |
| A2 | `unit/buildPiProcessEnvironment.test.ts:55` "maps one HTTP endpoint to both HTTP_PROXY and HTTPS_PROXY" | 两个断言已被同文件 `:37` "normalizes bare host:port proxy endpoints" 覆盖 | 删除该用例 |
| A3 | `host/parseLaunchArguments.test.ts:37`、`:46` | 同一条"保留空引号组"规则两组输入 | 合并为 1 例 |
| A4 | `host/fallbackFileSearch.test.ts:22`、`:28` | 断言注入 searcher 的查询串，属内部启发式；第二例连结果都不检查 | 合并进结果断言；**保留"陈旧绝对路径按 basename 兜底"**——上层 `apps/vscode/test/unit/openReferencedLocation.test.ts:56` 把它 mock 掉了，这里是唯一覆盖 |
| A5 | `host/fdArgs.test.ts:45` `expect(args).toContain("500")` | 只查魔数是否出现在 argv，未验证语义 | 改断言语义或删该行 |
| A6 | `unit/ExtensionUiCoordinator.test.ts:19` `toHaveBeenCalledTimes(2)` | 锁定内部通知次数 | 删该断言，保留 pending 数量断言 |
| A7 | `host/fdExecutable.test.ts:12` `toHaveBeenCalledTimes(2)` | 锁定探测次数，返回值断言已足够 | 删该断言 |

`SessionRuntime.test.ts` 的 87 处、`ExtensionUiCoordinator` 的 36 处 `vi.*` 已核查：都是 spy 或替身，行为断言落在受控 Pi 子进程与投影结果上，不动。`ConversationProjection.test.ts` 的 65 例对应 `conversation-projection.SPEC.md` 的收敛规则，是回归资产，不动。

### B. `apps/vscode/test/unit`（87 文件 / 462 用例）

| 编号 | 位置 | 问题 | 处理 |
|---|---|---|---|
| B1 | `createId.test.ts`（整文件，1 例） | 只测 `crypto.randomUUID` 缺失时的 fallback；调用方只依赖 id 唯一性，格式不是契约 | 删除文件（fallback 路径将失去覆盖，可接受：不在外部边界上） |
| B2 | `completionPolicy.test.ts:27` "keeps completion configuration stable…" | 断言 `promptCompletionConfigurationKey` 的 JSON key 形状，属内部缓存键 | 删除该用例，保留同文件 3 个真实补全行为用例 |
| B3 | `questionDraft.test.ts:46` | `expect(() => structuredClone(new Proxy(…))).toThrow()` 测 JS 语义 | 删该行，保留 `structuredClone(questionSubmission(...))` 不抛的断言 |
| B4 | `messageTimestamp.test.ts:55-56` | 反向断言用类名 `action-row-timestamp`；同文件正向断言用的是 `datetime` 属性 | 改写为 `not.toContain('datetime="')` |
| B5 | `agentTurn.test.ts:25-28` | 用类名 `turn-timing` 断言"运行中显示实时计时"；`TurnTiming.svelte` 已有 `role="status"` 与文本 `Agent turn running` | 改写为语义断言 |
| B6 | 见 D1 | 一批 DOM 测试用 CSS 类名定位 | 已定：改写 1/2/4 三类，删圆环几何断言（细目在 D1） |

暂留（有契约依据，不动）：`contentMaxWidth.dom.test.ts`（`ui-spec.md` 把 `--content-max-width` 写成跨产品契约）、`providerUsagePresentation.test.ts` 的三处 `not.toContain('class="usage-bar')`（对应"不得凭空造配额条"，class 是目前唯一可实现证据）。

### C. `apps/desktop/test`（25 文件 / 181 用例）

| 编号 | 位置 | 问题 | 处理 |
|---|---|---|---|
| C1 | `desktopHost.test.ts:132-136` | 逐条复核 5 个共享默认值，与 `apps/pi-client/test/host/readConfiguration.test.ts` "applies every default without host-side duplicates" 重复；默认值一改两处都要改 | 改为：覆盖项生效 + 其余与"空设置下的 `readConfiguration` 结果"相等（1 条断言） |

暂留：`settingsBundle.test.ts`（用 esbuild 真打包再跑，防 UMD require 回归）位置更像脚本测试，但覆盖真实。

### D. `packages/*` + `scripts/test`（29 文件 / 198 用例）

| 编号 | 位置 | 问题 | 处理 |
|---|---|---|---|
| D2 | `provider-usage/test/minimax.source.test.ts:182` "percent-only buckets render with percent and resets…" | 与同文件 `:137` 断同一条规则（total=0 + percent 有效 → percent 桶），`:137` 已断 percent/used/limit | 删除 `:182` 用例 |
| D3 | `provider-usage/test/configValues.test.ts:23`、`:28`、`:33` | 同一 `$` 引用解析规则的三组转义输入 | 合并为 1 条表驱动用例 |

暂留：`kimi-coding.source.test.ts`（15 例）、`minimax` 其余零值/混合用例、`credentialResolution.test.ts`（26 例）——每条对应不同的上游字段或策略，合并会丢覆盖。`scripts/test/workspace-commands.test.mjs` 是脚本护栏测试，保留。

## D1：CSS 类名当 DOM 断言锚点（已决定处理方式）

四处的断言目的都清楚，问题是**用类名去找元素**，改样式就断测试：

1. `agentTurnFocus.dom.test.ts` — 折叠组：`:56`、`:71`、`:80`、`:122`、`:158` 用 `.turn-step-group` 判空；`.tool-activity-name` 数行。
2. `desktopSessionsPanel.dom.test.ts` — 会话行状态标记：`:140`、`:141`、`:143`、`:150` 用 `.status-dot.status-*`、`.session-mark.wait .codicon-*`。
3. `contextUsagePopover.dom.test.ts` — 上下文圆环：`:39`、`:73`、`:74`、`:79`、`:84` 读 `.context-ring-progress` 的 `stroke-dasharray`。
4. `desktopActions.dom.test.ts` — 菜单作用域图标：`:172-174` 用 `.codicon-globe`、`.codicon-folder`。

**已定方案（选项 c，用户已确认）：**

- 改写 1、2、4 中能用可访问名称或 `title` 替代的断言（不改生产代码）。可行性依据：折叠按钮已有 `aria-label="Expand N steps: …"`（`AgentTurn.svelte:102`）；Desktop 会话行已有 `title`/`aria-label`（`DesktopShell.svelte:636-637`）、`StatusDot.svelte:4` 有 `aria-label={status}`；`desktopActions` 同一断言已用 `getByRole("menuitem", { name: … })`。
- **删除** 3 的圆环几何断言（保留"缺失不当 0"的文本断言：`—`、`0%`、`125%`）；该用例标题里 "and bounds only the visual ring" 一并调整。
- `.tool-activity-name` 数行没有语义替代，保持原样。

## 审查覆盖与证据强度

- 批次 A：54 个文件全部读过用例标题，其中 30 个文件通读正文；行为断言与源码/SPEC/调用方做了交叉核对。
- 批次 B：87 个文件全部读过标题，约 55 个通读正文；剩余多为 0–3 处 mock 的纯行为文件（`renderMarkdown`、`ToolActivity`、`collapseTurnTrace`、`toolSectionPlan`、`diffPresentation`、`promptEditing` 等），按标题与断言形态判断，未逐行核对。
- 批次 C：25 个文件全部读过标题，10 个通读正文（`desktopHost`、`desktopStateStore`、`desktopWire`、`desktopPublisher`、`settingsStore`、`projectActions`、`tauriBridge`、`settingsController`、`settingsBundle`、`dialogs`）。
- 批次 D：全部读过用例标题，通读 `minimax` 的相关段落、`configValues`、`scripts/test`；provider adapter 用例正文按抽样核对。
- **未做**：没有运行任何测试，未用 `git log -S` 逐条追查每个可疑用例的历史。清单里没有"关联历史 bug 需保留"的条目，是因为没有命中；若执行时发现某条被删用例在 `git log -S` 里指向具体修复，应保留并改走替换。

## 执行时的注意事项

1. 改完按批次跑受影响包：`pnpm --dir apps/pi-client exec vitest run test/unit`（及 `test/host`）、`pnpm --dir apps/vscode exec vitest run test/unit`、`pnpm --dir apps/desktop exec vitest run`、`pnpm --dir packages/provider-usage exec vitest run`。
2. 收尾跑 `pnpm check:vscode`（不含 Desktop 的 Rust/GUI 部分）；本次不改生产代码，不需要 E2E、Desktop smoke 或打包验证。
3. 清理引用：`createId.test.ts` 删除后确认无残留 fixture/import；`configValues` 合并后确认 `support.ts` 无失效导出。
4. 不要顺手改生产代码。D1 的"类名换 data-testid"方案已被否决，若日后要做，另开专项。
