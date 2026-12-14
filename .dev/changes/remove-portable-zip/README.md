# Remove portable ZIP release

- 状态：ongoing（实现与本地静态验证完成；`smoke.mjs`、真实 MSI 安装/升级验收与合入决定待维护者执行）
- 创建 / 更新：2026-12-14
- 遵循 `change-based-development`、`git-branch-workflow`、`contribution-preflight`
- 分支：`refactor/drop-portable-zip`，基线 `quasi-main@6df064e`
- 目标、边界与验收：见 [remove-portable-zip.TARGET-SPEC.md](remove-portable-zip.TARGET-SPEC.md)

## 一句话

Desktop 只发布签名 MSI；删除便携 ZIP 及其专属的归档校验、哈希账本、`.sha256` 与解压式手工验收机制，本地打包级验证改为对 `pnpm build:desktop` 产出的运行目录运行既有 `smoke.mjs`。

## 需要维护者确认的两个取舍

1. **不再有 Desktop 来源/哈希门禁。** 随 ZIP 删除的 `prepare-release.mjs` 曾是 Desktop 唯一的 clean-commit、tag-commit 匹配与 payload 哈希校验；MSI 路线原本就只有输入检查（`msi-contract.mjs`）。本次不把 provenance 门禁移植到 MSI，Hosted Job 仍只保留 tag 版本检查。若需要 MSI 级来源证据，应另开 change。
2. **不再验证"下载到的字节"。** 删除 `verify:desktop`/`test:desktop:manual` 后，自动化打包验证跑的是构建目录，`windows-gui-path.mjs` 重建的桌面 PATH 检查随之消失。真实 Explorer/开始菜单启动环境由安装 MSI 的人工验收覆盖。

## 本地验证（2026-12-14，`refactor/drop-portable-zip`）

- `pnpm lint`：全部工作区 0 warning。
- `pnpm typecheck`：0 error（`ExtensionUi` 输入框 1 条既有 svelte warning）。
- `pnpm --filter @frostime/frostpi-desktop test`：25 文件 / 226 用例通过（含新增 `test/runtimeLayout.test.mjs`）。
- `pnpm build:desktop`：JS + Rust 构建通过；`src-tauri/target/release/package.json` 现为 `{"type":"module","version":"0.17.5"}`，运行目录与 MSI 资源清单一致。
- `.github/workflows/desktop.yml` 经 YAML 解析通过；`node scripts/version.mjs check` 通过。
- `pnpm test` 全量：`pi-client` 出现与环境相关的既有抖动——三次运行分别失败于不同用例（compaction 投影、5 文件 6 例、未使用会话替换），改动以 `git stash` 暂存后基线 510/510 通过，单文件重跑亦通过；与本次改动无交集，Desktop 套件稳定通过。
- 未执行：`smoke.mjs`（会打开并操作可见窗口，需先获得许可）、真实 MSI 构建与两版本升级（需要签名密钥与 UAC）。

## 收尾待办

1. 维护者本地跑一次 `node apps/desktop/scripts/smoke.mjs`，并在隔离数据下验收 MSI 安装与升级。
2. 决定是否合入 `quasi-main`；`CHANGELOG.md` 已按维护者身份补 Unreleased 条目。
