# Desktop 单一 MSI 交付

## 背景

Desktop 目前同时发布便携 ZIP 与签名 MSI。ZIP 没有更新通道、用户文档未介绍、配置不进版本身份，却承担了全部归档完整性机制（`BUILD_INFO.json`、payload 哈希、`.sha256`、`verification.json`、解压式手工验收、来源/脏提交门禁），MSI 只有发布输入检查。两套 staging 实现与两套"发布是否可信"的叙述因此长期并存。

## 目标

1. Desktop 的发布产物只有签名 MSI、`.msi.sig` 与 `FrostPi-desktop-update.json`。
2. 删除 ZIP 专属机制，而不是把它们原样保留给 MSI：归档清单/哈希账本、`.sha256`、验证报告、解压式手工验收记录、来源与脏提交门禁。
3. 本地打包级验证使用既有 `smoke.mjs`，目标是 `pnpm build:desktop` 产出的运行目录；构建目录必须与 MSI 安装目录共享同一份运行资源清单（exe、`backend.cjs`、`pi-extensions/`、runtime `package.json`）。
4. CI 只构建并发布 MSI 三件套；不再上传 ZIP 或校验和，也不再执行 ZIP 专用校验步骤。
5. 文档（`release.md`、`testing.md`、`feature-map.md`、README 双语）与桌面启动失败提示只描述 MSI 这一条路径。

## 非目标

- 不为 MSI 新增 payload 哈希、来源账本或安装器自动验收；这些是本次明确移出的范围，需要时应单独决策。
- 不改动 MSI 构建、签名、更新清单、updater 缓存与安装流程，也不改共享运行时契约。
- 不改动 `smoke.mjs` 的检查项集合；仅改变由谁、对哪个目录触发它。
- 不引入新的打包/验证脚本，不复用 `verify:desktop` 名称。

## 验收

- A1：`package.json`（根与 `apps/desktop`）不再暴露 ZIP 打包或解压式验证脚本；`pnpm package:desktop:msi` 与 `pnpm build:desktop` 保持原语义。
- A2：`apps/desktop/scripts/` 不再包含 ZIP 归档、哈希、校验和、手工验收记录、桌面 PATH 重建等模块；`packaging.mjs` 只保留 MSI 与共享运行资源清单。
- A3：`build.mjs` 产出的运行目录含 runtime `package.json`，与 MSI 安装目录的资源清单一致；`smoke.mjs` 可直接对该目录运行。
- A4：`desktop.yml` 只上传/发布 MSI、签名与更新清单；tag 工作流仍校验版本，更新清单仍最后上传。
- A5：`lint`、`typecheck`、`test` 通过；删除测试不得削弱仍存在的契约（运行资源复制仍有用例覆盖）。
- A6：仓库内不存在把 ZIP 描述为可用交付物的文档（历史 CHANGELOG 条目除外）。

## 约束

- 遵循 `AGENTS.md` 的发布与日志边界：不新增凭据存储、不在日志中输出签名材料。
- 删除已发布的 ZIP 方案属于产品决定；本 change 只落实维护者已确认的 A 方案。
- 已发布到 GitHub Release 的历史 ZIP 资产不回收、不改写；文档只说明后续发布不再提供。
