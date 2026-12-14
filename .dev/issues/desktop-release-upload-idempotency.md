Created: 2026-12-10

# Desktop Release 工作流上传资产缺少幂等跳过与并发创建容错

## 现象

`.github/workflows/desktop.yml` 的 `publish` job 目前在发布 tag 时：

1. 直接执行 `gh release create "$TAG" ...`，没有处理与扩展发布工作流并发创建同一 GitHub Release 时的竞态失败；
2. 循环执行 `gh release upload "$TAG" "$asset"`，遇到任意已存在的同名资产就会直接报错，无法在网络中断或部分上传失败后通过重跑工作流跳过字节一致的已上传资产、续传剩余文件。

## 背景

在提交 `cd3dc49`（`feat(desktop): add staged MSI updates in settings`）改写多资产（当时为 ZIP + MSI + `.sig` + `FrostPi-desktop-update.json`）上传循环时，原本用于处理并发创建和字节比对跳过的脚本逻辑被简化移除。

当前上传资产为 MSI、`.msi.sig` 与 `FrostPi-desktop-update.json`；下文保护逻辑对这一套仍需评估。

`.dev/docs/release.md` 已先同步为反映当前工作流的实际行为（一次性上传、不自动跳过同名资产）。

## 后续处理方向

在单独的 CI 变更中评估恢复以下保护逻辑，并同步更新 `.dev/docs/release.md`：

1. 并发 `gh release create` 失败后回查 `gh release view "$TAG"`，避免双工作流竞态；
2. 上传每个资产前检查远程是否已有同名资产：若字节完全一致则跳过，若字节不同则报错拒绝覆盖（严禁使用 `--clobber`），若不存在则上传；保留 `FrostPi-desktop-update.json` 最后上传的顺序。
