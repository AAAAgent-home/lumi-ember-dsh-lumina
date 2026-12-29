# 流眄 DSH 综合增强套件 · 交付说明（DELIVERY.md）

> 候选冻结记录。**开发模型不签署验收**；最终验收留待用户实操（填写 `MANUAL_TEST.md` / 包内「试用清单.html」）与 Codex 独立复核（填写 `CODEX_REVIEW.md` 结论区）。

## 候选包（0.0.1-alpha，当前交付）

- 路径：`D:\projects\DSH-plugin\dist\Lumina-DSH-0.0.1-alpha-Windows.zip`
- SHA-256：`ade40c4dd565000d4ed70abdbbd0c26e3e30dcd38ada2ecb0b1b5937042fee87`
- 大小：104,732,128 字节（约 99.9 MiB）
- 版本：`package.json` 0.0.1-alpha；`suite/model.js` `SUITE_VERSION=0.0.1-alpha`；目标宿主 `@deepseek-ai/dsh` 0.4.0-rc.1（peer 依赖标 optional，`engines.dsh=0.4.0-rc.1`）。
- 校验命令：

```powershell
Get-FileHash D:\projects\DSH-plugin\dist\Lumina-DSH-0.0.1-alpha-Windows.zip -Algorithm SHA256
# 期望：ade40c4dd565000d4ed70abdbbd0c26e3e30dcd38ada2ecb0b1b5937042fee87
```

## 包内容（解压后位于 `Lumina-DSH-0.0.1-alpha\`）

- `lumi-ember-dsh-lumina-0.0.1-alpha.tgz`：插件本体，141 个文件，TGZ SHA-256 `8f12ad6eb9b1a85ec2ca7455913a60424cc57646dd3c21a8bb3fe6cc519f8636`，解包后 106,068,835 字节。含 `lib/`、`suite/`（含 WebView2 组件与许可）、`assets/`（4 张动态壁纸、静景集 01 共 8 图三档、常服/外勤 H3 片头与唤醒动画、桌宠与图标）、`skin.json`、`cordis.patch.yml`、`README.md`。
- `Install.cmd` / `Uninstall.cmd`：离线安装与卸载助手。助手核对 DSH 版本（0.4.0-rc.1）与 TGZ 摘要，把 TGZ 存入 `%LOCALAPPDATA%\LuminaDSH\packages`，调用 DSH 自带插件管理命令；卸载保留包缓存、偏好与会话。
- `试用清单.html`：离线实操记录表（30 项，五组），可填写并导出，关闭页面前请导出。
- `安装与回退.md`：安装与回退说明（即 README.md 内容）。
- `SHA256SUMS.txt`：各组件摘要清单。
- 完整组件清单与逐文件摘要：`evidence/ASTRA/MAIN/release-final/manifest.json`。

## 安装（隔离试用，不触碰日常安装）

1. 校验 SHA-256 与上值一致后解压到任意目录。
2. 在 DSH 插件页停用旧版流眄 `@local/dsh-client-ui-skin-lumina-amber` 及可能争用全局界面的旧主题，保存草稿，完全退出 DSH。
3. 运行 `Install.cmd`（或按 `安装与回退.md` 用 DSH 自带 CLI 手动添加 TGZ）。
4. 启动 DSH，在「设置 → 流眄」确认七个模块；用「管理」或 Ctrl + Shift + L 打开管理器。
5. 初次仅在专用测试配置或自建样本上试用；按「试用清单.html」逐项实操并导出记录。

## 回退

- 运行 `Uninstall.cmd`：移除插件，保留包缓存、偏好与会话；DSH 本体不受影响。
- 开发验证全程使用隔离 lab（独立 home/profile/userData/tmp），日常安装与日常 `.dsh` 未改动。
- 插件为新增层，不改原皮肤生成物；`build.py --check`=BUILD_CURRENT。

## 上一候选（保留对照）

- `dist\dsh-plugin-candidate-0.8.0-dev.2-20261229.zip`，SHA-256 `A2AF64999397E463E5CCA3BFE821D6701E490DE1BBB8BD64E981EF53C933AE00`，51,866,790 字节。首轮源码副本式候选包，未删除，供对照。
- 说明：本轮工作区已 git 初始化（本地 main 分支，未配置远端），首轮的「非 git 仓库」表述不再适用。

## GitHub 仓库与 Release

- 仓库：https://github.com/zhjr2007/lumi-ember-dsh-lumina（公开，默认分支 main）
- 已推送 main（30bd570，16 个提交）与标签 v0.0.1-alpha
- Release（预发布）：https://github.com/zhjr2007/lumi-ember-dsh-lumina/releases/tag/v0.0.1-alpha
- 附件 `Lumina-DSH-0.0.1-alpha-Windows.zip`：104,732,128 字节，state=uploaded 已核验，与本地候选 SHA-256 `ade40c4dd565000d4ed70abdbbd0c26e3e30dcd38ada2ecb0b1b5937042fee87` 一致
- 他人安装：下载附件解压后按包内「安装与回退.md」操作；需要源码可 clone 仓库
## 交付核对

- `PROGRESS.md` ✓　`SELF_REVIEW.md` ✓　`MANUAL_TEST.md` ✓　`CODEX_REVIEW.md` ✓
- 冻结前全量回归：`node tools/regression.mjs` → 15/15 通过（套件 399 项：398 通过、0 失败、1 条件探针跳过），见 `evidence/ASTRA/MAIN/regression-alpha2.log`。
- 真实隔离宿主验证（与模拟测试分列）：桌面检查器共存 `desktop-insp1`（12/12）、田野 H3 片头 Web/桌面/启动 `intro-fieldweb1`/`intro-fielddesk1`/`intro-start-fielddesk1`、轨道空闲复测 `decode-orbit-ab2`（8/1174 掉帧）、五阶段桌面共存 `coexist-neighbor1`。详见 `PROGRESS.md`。
- 媒体与资源：`tools/media-lock.py` → MEDIA VERIFIED 26；静景集 8 图 24 WebP；WebView2 SDK 1.0.4402.50 核验通过。
- 最终验收：用户实操 + Codex 复核。开发模型不代填结论。