# 流眄 DSH 综合增强套件 · Codex 独立审核材料（CODEX_REVIEW.md）

> 供 Codex 独立复核。**开发模型不代填审核结论。** Codex 需自行审查源码并复跑关键测试，结合用户实操记录（`MANUAL_TEST.md`）给出问题等级及复测意见。

## 变更范围

- 开发根目录 `D:\projects\DSH-plugin`，非 git 仓库（无提交步骤；差异以各 `evidence/*.md` 清单为准）。
- 基线来源：复制旧工程 `D:\projects\novaiel\DSH时装装饰设计\GUI\13-流眄DSH-skin` 工作树（含未提交改动，HEAD `5e1b75b`），排除 `.git`、`archive/`、`qa/`、`node_modules`、`__pycache__`。旧工程只读参考，未改动。
- 日常安装隔离：desktop profile 以 `link:` 指向旧工程；本副本独立，未触碰日常 `.dsh`。

新增/改动（套件）：
- `suite/`：model.js、host.js、host-adapter.js（主代理）；search.js、classify.js、move.js、copy.js、archive-safety.js、delete.js（A）；registry.js、presets.js、manager.js、sidebar.js、context-menu.js（B）；fork.js、worktree.js、window.js（C）。
- `test/`：fixtures.js、mock-host.js（主代理）；各模块 *.test.mjs（A/B/C）；host-adapter.test.mjs、host-integration.test.mjs（主代理）。
- `tools/regression.mjs`（主代理）；`PROGRESS.md`、`SELF_REVIEW.md`、`MANUAL_TEST.md`、`CODEX_REVIEW.md`、`DELIVERY.md`、`evidence/`。

## 基线差异

- 原皮肤 `lib/`、`assets/`、`build.py`、`package.json`、`skin.json`、`cordis.patch.yml`、原 test-*.mjs 保持基线状态（`build.py --check`=BUILD_CURRENT）。
- 套件为新增层（`suite/`、`test/`），不改原皮肤生成物。主代理对 `suite/model.js` 做过一次重写（兼容真实 DSH v4 事件形态），A/B/C 已确认与其兼容。

## 复现命令

```powershell
cd D:\projects\DSH-plugin
python build.py --check          # 期望 BUILD_CURRENT
node tools/regression.mjs        # 期望 15/15 通过（原皮肤 + 套件 + 维护工具）
# 分模块复跑（示例）：
node --test test/delete.test.mjs        # 期望 11/11，DELETE=PASS
node --test test/fork.test.mjs          # 期望 16/16，FORK=PASS
node --test test/worktree.test.mjs      # 期望 21/21，WORKTREE=PASS
node --test test/host-integration.test.mjs  # 期望 8/8
node --test test/host-adapter.test.mjs      # 期望 5/5
```

套件合计 16 个测试文件、148/148 通过。原皮肤 12 个 test-*.mjs 全部通过。

## 关键代码位置

- 删除安全固定用例：`suite/delete.js` `planBatchDelete`/`executeBatchDelete`；`suite/archive-safety.js` `collectDeleteTargets`/`precheckDelete`。测试 `test/delete.test.mjs`、`test/archive-safety.test.mjs`。
- 搜索字段隔离：`suite/search.js` `searchSessions`（includeTools 默认 false）。测试 `test/search.test.mjs`。
- 真实事件形态适配：`suite/model.js` `parseEvents`/`parseSessionHeader`/`buildRecordFromEvents`；`suite/host-adapter.js`。
- 分叉继承与截止：`suite/fork.js` `planFork`。测试 `test/fork.test.mjs`。
- 工作树清理提案：`suite/worktree.js` `proposeCleanup`/`applyCleanup`。测试 `test/worktree.test.mjs`（含真实 Git 临时仓库 1 例）。
- 多窗口协调：`suite/window.js` `coordinateWindows`。测试 `test/window.test.mjs`。
- 集成接线：`suite/host.js` `createSuite`。测试 `test/host-integration.test.mjs`。

## 失败用例（开发期间已修复，供复核是否彻底）

- worktree 真实 Git 用例：git 输出路径大小写规范化导致首轮失败（退出码 1），改小写比较后通过。请复核比较逻辑是否对大小写不敏感文件系统稳健。
- window.js 降级分支不可达 bug 已修复。请复核降级路径覆盖。
- proposeCleanup 补入状态不明阻止。请复核阻止条件完备性。

## 未解决风险（需真实宿主联调）

- 真实宿主 UI/跨窗/设置服务映射/菜单重渲染/真实行点击/跨窗同步/切换失败恢复未验证（本轮仅隔离模拟 + 真实文件只读 + 真实 Git 临时仓库）。
- `executeMove` 原地改记录；真实持久化与重开生效目录（`ctx.workingDirectory.set`/`ctx.sessions.flush`）未验证。
- 真实 DSH 分叉生效值与原生预设锁定行为未验证（原生 `fork` 请求不能指定其他预设，带已开始轮次的历史通常锁定预设）。
- `retainOnArchive` 为服务级设置；无法保证保留时暂停受影响归档操作，不静默改共享配置。
- 会话 `title` 不在会话文件内，真实标题需宿主标题服务提供（适配层缺省为空串，不伪造）。
- 部分成功依赖宿主报告 `partialIds`；真实删除接口未必提供。

## 审核结论（Codex 填写）

- 问题等级：________
- 复测意见：________
- 是否通过独立复核：________
- 备注：________

---

# 第二轮审核材料（接入、真实宿主验证与 0.0.1-alpha 交付）

> 供 Codex 独立复核。**开发模型不代填审核结论。**

## 更正与仓库状态

- 首轮材料中「非 git 仓库」表述已不适用：工作区已 `git init`，本地 `main` 分支，未配置远端、未推送。提交身份为 `Codex <codex@local.invalid>`。
- 版本：`package.json` **0.0.1-alpha**；`suite/model.js` `SUITE_VERSION=0.0.1-alpha`；包名 `@lumi-ember/dsh-lumina`；peer `@deepseek-ai/cordis ~4.3.0` 与 `@deepseek-ai/dsh 0.4.0-rc.1` 均标 optional；`engines.dsh=0.4.0-rc.1`。

## 当前候选包

- `dist/Lumina-DSH-0.0.1-alpha-Windows.zip`，104,732,128 字节，SHA-256 `ade40c4dd565000d4ed70abdbbd0c26e3e30dcd38ada2ecb0b1b5937042fee87`。
- 组件：`lumi-ember-dsh-lumina-0.0.1-alpha.tgz`（141 文件）、`Install.cmd`、`Uninstall.cmd`、`试用清单.html`、`安装与回退.md`、`SHA256SUMS.txt`。
- 逐文件摘要与安装字节数：`evidence/ASTRA/MAIN/release-final/manifest.json`。
- 上一候选 `dist/dsh-plugin-candidate-0.8.0-dev.2-20261229.zip`（SHA-256 `A2AF64999397E463E5CCA3BFE821D6701E490DE1BBB8BD64E981EF53C933AE00`）保留对照。

## Codex 首轮问题的修复状态

| 问题 | 状态 | 证据 |
| --- | --- | --- |
| suite/ 未接入 lib/index.js、lib/client.js 与构建入口 | 已接入并经真实隔离宿主验证 | `lib/index.js`→`suite/server.js`；`build.py` 重建 client；`desktop-insp1` 等 |
| 发布文件清单与 DSH 兼容范围 | 已核实：白名单 141 文件、peer optional、engines 0.4.0-rc.1 | `tools/release.py` inspect；`evidence/ASTRA/MAIN/release-final/manifest.json` |
| 管理器/侧栏/右键/预设的宿主 UI 集成 | 已接入，真实隔离宿主可操作 | `desktop-insp1` 12/12、`coexist-neighbor1` 5 阶段、`windows-mix2` |
| suite/host.js 删除目标与数组传参 | 已修复（委派 collectDeleteTargets 等） | `suite/host.js` 92–96 行；`test/host-integration.test.mjs` 8/8 |
| suite/delete.js 无确认回调仍执行 | 已修复（无 confirm → blocked/confirmation-required） | `suite/delete.js` 87–90、110、116 行；`test/delete.test.mjs` 11/11 |
| 分叉/Git 工作树/多窗口停留规划对象 | 分叉续跑与多窗口已真实接线；工作树真实仓库清理留用户实操 | `56745fb`、`windows-mix2`、`test/worktree.test.mjs` 21/21 |
| Windows 临时目录短路径致工作树测试失败 | 已处理（短路径 8.3 形式经 realpath 校验） | 回归 15/15 |
| 148 项测试不能代替真实宿主验收 | 已补真实隔离宿主验证（见下） | `desktop-insp1`、`intro-fieldweb1/fielddesk1`、`decode-orbit-ab2` |

## 复现命令（第二轮）

```powershell
cd D:\projects\DSH-plugin
# 回归（沙箱外运行：Electron 与附件持久化受沙箱限制；可设 LUMINA_TEST_CONCURRENCY 限并发）
node tools/regression.mjs                      # 期望 15/15；套件 398/399（1 条件探针跳过）
python build.py --check                        # 期望 BUILD_CURRENT
python tools\checklist.py --check              # 期望 MANUAL_CHECKLIST_OK 30
python tools\still-release.py --check          # 期望 8 图 24 WebP
python tools\media-lock.py                     # 期望 MEDIA VERIFIED 26
python tools\webview-sdk.py --check            # 期望 SDK 1.0.4402.50 核验
# 真实隔离宿主测试需沙箱外运行，并设置：
#   NODE_PATH 指向本机 playwright-core 所在 node_modules（或 .astra\pw-shim 垫片）
#   CHROME_PATH 指向本机 chrome.exe
node test\official-inspector.mjs --isolated-desktop <tag> --preinstalled   # 期望 report.json ok=true
node tools\lab\intro.mjs web <name> --h3 --field        # 田野片头 Web 播放
node tools\lab\intro.mjs desktop <name> --h3 --field   # 田野片头桌面播放
node tools\lab\intro-start.mjs desktop <name> --h3 --field  # 启动片头（复用同名 lab）
node tools\lab\decode.mjs desktop <name>               # 轨道壁纸解码（空闲时复测）
python tools\release.py                               # 重建候选包并核对冻结校验值
```

## 第二轮关键证据索引

- `evidence/ASTRA/MAIN/desktop-insp1/`：桌面共存 12/12（NOTE.md 说明冷启动对照）。
- `evidence/ASTRA/MAIN/coexist-neighbor1/`：五阶段共存（before/enabled/disabled/restored/removed）。
- `evidence/ASTRA/MAIN/intro-fieldweb1/`、`intro-fielddesk1/`、`intro-start-fielddesk1/`：田野 H3 片头播放与启动（掉帧 2/141，对齐 0.006px，claims [true,false]）。
- `evidence/ASTRA/MAIN/decode-orbit-ab2/`：轨道空闲复测（8/1174 掉帧；负载对照 `decode-orbit-ab1` 192/1167）。
- `evidence/ASTRA/MAIN/windows-mix2/`、`no-model-offline2/`：多窗口与无密钥 Desktop。
- `evidence/ASTRA/MAIN/ws-art2/`、`ws-art2-cold/`：静景集主副窗选用与重启回读。
- `evidence/ASTRA/MAIN/regression-alpha2.log`：回归 15/15。
- `evidence/ASTRA/MAIN/intro-package/delivery.json`、`tools/share/media.json`：H3 双套装交付与媒体锁。

## 剩余风险（请 Codex 重点复核）

- 真实宿主分叉生效值与原生预设锁定行为；`executeMove` 真实持久化与重开生效目录；真实标题服务；删除接口 `partialIds` 未必提供。
- Desktop 冷启动延迟（首跑可能超过常规等待）；GPU 有其他任务时壁纸掉帧上升（已记录对照数据）。
- 沙箱限制项（Electron、硬链接、junction、附件持久化）在目标用户机器上的等价行为。
- 用户最终实操与验收尚未完成（`MANUAL_TEST.md` / 包内试用清单待填）。

## 审核结论（Codex 填写）

- 问题等级：________
- 复测意见：________
- 是否通过独立复核：________
- 备注：________
