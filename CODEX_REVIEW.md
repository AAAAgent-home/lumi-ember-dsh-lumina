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
