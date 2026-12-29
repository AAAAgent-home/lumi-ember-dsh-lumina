# 流眄 DSH 综合增强套件 · 进度（PROGRESS.md）

> 由主代理维护。每个检查点记录：阶段、变动文件、实际命令及退出码、证据相对路径、初评、遗留风险、下一步。
> 初评口径：通过 / 部分通过 / 失败 / 未验证。模拟测试通过与真实宿主验证分开记录。

## 基线（阶段 01）

- 开发根目录：`D:\projects\DSH-plugin`。旧工程 `D:\projects\novaiel\DSH时装装饰设计\GUI\13-流眄DSH-skin` 只读参考，未改动。
- 本机实测版本：DSH CLI `0.4.0-rc.1`，desktop shell `0.3.0-rc.5`（与任务书规划版本一致）。
- 基线来源：复制旧工程工作树（含未提交改动）到根目录；排除 `.git`、`archive/`、`qa/`、`node_modules`、`__pycache__`。robocopy 退出码 3（成功）。
- 未提交改动核查：旧工程工作树相对 HEAD `5e1b75b` 有修改/删除/未跟踪文件；本副本保留该状态，不回退。
- 日常安装隔离：desktop profile 以 `link:` 指向旧工程，故本副本独立，不触碰日常 `.dsh`。

### 基线验证（命令与退出码）

| 命令 | 退出码 | 结果 |
|---|---|---|
| `python build.py --check` | 0 | `BUILD_CURRENT` |
| `node test-state.mjs` | 0 | 通过 |
| `node test-signals.mjs` | 0 | `SIGNAL_ADAPTER_SUBSCRIPTIONS_AND_FALLBACK=PASS` |
| `node test-skin.mjs` | 0 | `{"passed":27,"resourceAndArchive":true}` |
| `node test-boot.mjs` | 0 | `BOOT_INTEGRATED_ROUTES_CLAIM_AND_RANGE=PASS` |
| `node test-dynamics.mjs` | 0 | `DYNAMICS_ACCEPTANCE_SCENARIOS=PASS` |
| `node test-layers.mjs` | 0 | `DECORATION_STAYS_BEHIND_CONTENT=PASS` |
| `node test-reading.mjs` | 0 | `READING_MODES_AND_FULLSCREEN_PANEL=PASS` |
| `node test-compact.mjs` | 0 | `COMPACT_ENTRY_BELONGS_TO_THE_RAIL=PASS` |
| `node test-archive-read.mjs` | 0 | `ARCHIVED_READ_SEPARATION_PASS_8` |
| `node test-archive-images.mjs` | 0 | 通过 |
| `node test-reorder.mjs` | 0 | `REORDER_PASS_9` |
| `node test-settings.mjs` | 0 | `LUMINA_SETTINGS_INTEGRATION=PASS` |
| `python test-maintenance.py` | 0 | `OFFLINE_DELETE_SUCCESS_STALE_AND_ROLLBACK_PASS` |

初评：**通过**（基线完整、构建一致、原回归全绿）。遗留风险：无。

## 共享接口（阶段 01，主代理）

- `suite/model.js`：数据模型（会话规范化、事件解析、可见消息、去重、分页）。主机无关，供离线测试。
- `test/fixtures.js`：合成会话夹具（字段检索、父子项目、分叉、侧对话、运行/空闲、压缩帧、缺失/损坏、空预览）。
- `test/mock-host.js`：隔离 Host 模拟（会话持久化、工作区注册表、活动会话、工作目录、调用计数）。不指向日常 `.dsh`。
- 冒烟验证：`node --input-type=module -e ...` 退出码 0，`SMOKE_OK`。长会话 60 消息/3 压缩帧/2 损坏/1 缺失；空预览 0 可见但非空；Host 14 会话/5 归档。

初评：**通过**。下一步：派单 A/B/C 并行实现各模块。

## 阶段进度

| 阶段 | 负责人 | 状态 | 备注 |
|---|---|---|---|
| 01 基线 + 共享接口 | 主代理 | 通过 | 见上 |
| 02 会话管理器与搜索 | A | 通过（隔离模拟） | search/manager 模块 + 测试 |
| 03 增强侧栏/工作区树/分类 | A+B | 通过（隔离模拟） | classify(A)/sidebar(B) + 测试 |
| 04 右键/复制/移动/分叉 | A+B+C | 通过（隔离模拟） | move/copy(A)/context-menu(B)/fork(C) + 测试 |
| 05 归档/恢复/工作树/批量删除 | A+C | 通过（隔离模拟） | archive-safety/delete(A)/worktree(C) + 测试 |
| 06 独立窗口与工作区切换 | C | 部分通过（隔离模拟）；真实独立窗口受阻 | window 协调逻辑通过；真实双窗需宿主联调 |
| 07 回归/初评/交接 | 主代理 | 通过 | 全量回归 15/15，套件 148/148 |

## 交付（候选）

- 套件测试：16 个测试文件，148/148 通过（A 39、B 40、C 56、host-adapter 5、host-integration 8）。
- 原皮肤回归：12 个 test-*.mjs 全部通过；`build.py --check` = BUILD_CURRENT；`test-maintenance.py` 通过。
- 全量回归：`node tools/regression.mjs` → 15/15 通过。
- 集成层：`suite/host.js` 把 A/B/C 模块接到宿主服务；`suite/host-adapter.js` 适配真实 .dsh 会话文件（只读抽查通过）。
- 证据：`evidence/A.md`、`evidence/B.md`、`evidence/C.md`、`evidence/MAIN.md`。
- 审核材料：`SELF_REVIEW.md`、`MANUAL_TEST.md`、`CODEX_REVIEW.md`。
- 候选包与校验值见 `DELIVERY.md`。

**最终状态：开发交付条件满足。待用户实操和 Codex 复核，不自行签署验收。**

## 并发与限制

- 子代理能力：`multi_agent_v1`（spawn_agent / wait_agent / send_input / close_agent）可用，继承当前模型。
- 实际并发槽位：3（A、B、C）。NAS 推理不替代 Windows 桌面实测；真实宿主项单独标注。
- 隔离：合成会话 + mock host + 独立证据目录；不操作真实会话，不改日常安装。
