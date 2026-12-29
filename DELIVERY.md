# 流眄 DSH 综合增强套件 · 交付说明（DELIVERY.md）

> 候选冻结记录。**开发模型不签署验收**；最终验收留待用户实操（填写 `MANUAL_TEST.md`）与 Codex 独立复核（填写 `CODEX_REVIEW.md` 结论区）。

## 候选包

- 路径：`D:\projects\DSH-plugin\dist\dsh-plugin-candidate-0.8.0-dev.2-20261229.zip`
- SHA-256：`A2AF64999397E463E5CCA3BFE821D6701E490DE1BBB8BD64E981EF53C933AE00`
- 大小：51,866,790 字节（约 49.5 MiB）
- 版本：`package.json` 0.8.0-dev.2；套件模型 `suite/model.js` `SUITE_VERSION=0.1.0-candidate`
- 校验命令：

```powershell
Get-FileHash D:\projects\DSH-plugin\dist\dsh-plugin-candidate-0.8.0-dev.2-20261229.zip -Algorithm SHA256
# 期望：A2AF64999397E463E5CCA3BFE821D6701E490DE1BBB8BD64E981EF53C933AE00
```

## 包内容

- 源码副本：`suite/`、`lib/`、`assets/`、`preview/`、`tools/`（不含 `__pycache__`）、`test/`、`build.py`、`package.json`、`skin.json`、`cordis.patch.yml`、原 12 个 `test-*.mjs`、`test-maintenance.py`。
- 交付与证据：`PROGRESS.md`、`SELF_REVIEW.md`、`MANUAL_TEST.md`、`CODEX_REVIEW.md`、`evidence/A.md`、`evidence/B.md`、`evidence/C.md`、`evidence/MAIN.md`、任务书《流眄DSH插件-自主接续任务书.md》。
- 有意排除：`DELIVERY.md` 本身（记录本包校验值，避免自引用）、`dist/`、`__pycache__`、`node_modules`（本机不存在）、`.git`（本工作区非 git 仓库）。

## 安装（隔离试用，不触碰日常安装）

1. 校验 SHA-256 与上值一致。
2. 解压候选包到独立目录（例如 `D:\trial\dsh-plugin-candidate`），不要覆盖旧工程。
3. 为该试用新建或切换到一个独立 profile，指向解压目录。日常 desktop profile 已以 `link:` 指向旧工程，本试用不影响它。
4. 将试用的会话/缓存/索引路径指向独立 home，不指向日常 `.dsh`。
5. 按 `MANUAL_TEST.md` 逐项实操并填写实际结果；真实宿主 UI/跨窗/设置项以实操为准。

说明：profile 切换方式、额外常驻程序与系统级安装留给用户决定（任务书约定）；候选包本身不要求安装 DSH 或修改安装包。

## 回退

- 试用目录独立：停用或删除试用 profile/目录即完成回退；日常安装与日常 `.dsh` 全程未改。
- 套件为新增层（`suite/`、`test/`），不改原皮肤生成物；原皮肤 `build.py --check` = BUILD_CURRENT，无构建回退步骤。

## 交付核对

- `PROGRESS.md` ✓　`SELF_REVIEW.md` ✓　`MANUAL_TEST.md` ✓　`CODEX_REVIEW.md` ✓
- 证据：`evidence/A.md`、`evidence/B.md`、`evidence/C.md`、`evidence/MAIN.md` ✓
- 候选包与校验值：本文件 ✓
- 全量回归：冻结前 `node tools/regression.mjs` → 15/15 通过（退出码 0）；冻结后仅新增交付文档，源码与包一致（`evidence/MAIN.md` 有冻结记录）。
- 最终验收：用户实操 + Codex 复核。开发模型不代填结论。
