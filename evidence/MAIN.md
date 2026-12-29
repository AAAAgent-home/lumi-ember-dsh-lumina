# 主代理证据汇总（流眄 DSH 综合增强套件）

- 日期：2026-12-29（本机时间 +08:00，复核与回归完成于 10:00–10:05）
- 环境：Windows；DSH CLI 0.4.0-rc.1，desktop shell 0.3.0-rc.5；Node v24.22.1；Python 3.13.13
- 工作目录 `D:\projects\DSH-plugin`；旧工程 `D:\projects\novaiel\DSH时装装饰设计\GUI\13-流眄DSH-skin` 只读参考（HEAD `5e1b75b`，含未提交改动），未改动。
- 主代理范围：基线复制、共享基础（`suite/model.js`、`test/fixtures.js`、`test/mock-host.js`）、集成层（`suite/host.js`、`suite/host-adapter.js`）、宿主适配/集成测试、回归入口 `tools/regression.mjs`、交付文档与候选包冻结。未触碰日常 `.dsh`，未重启用户 DSH，未操作真实会话。
- 验证性质：隔离 Host 模拟 + 合成夹具 + 真实 `.dsh` 只读抽查 + 真实 Git 临时仓库（C 的 worktree 用例）。真实宿主 UI 项另行标注（见 `SELF_REVIEW.md`）。

## 01 基线验证

基线复制：robocopy 自旧工程工作树（含未提交改动），退出码 3（成功），排除 `.git`、`archive/`、`qa/`、`node_modules`、`__pycache__`。

基线命令与退出码（首轮实测；2026-12-29 经全量回归全部复跑，退出码均 0，明细见 `PROGRESS.md` 基线表）：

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

日常安装隔离：desktop profile 以 `link:` 指向旧工程，本副本独立；日常 `.dsh` 全程未改。

初评：**通过**。

## 01 共享接口冒烟（2026-12-29 复核）

命令：临时脚本 `smoke-main.tmp.mjs`（夹具 → 模型 → 隔离 Host；用后删除）。退出码 0，输出：

```text
LONG events= 66 visible= 60 userQ= 30
HEADER {"id":"session-real","createdAt":"2026-12-21T02:43:03.458Z","cwd":"D:\\projects\\sociology","parentSession":"session-parent-xyz","agentPreset":"standard","origin":"subagent","delegationDepth":1,"isSeeded":false,"model":"qwen4-35B-a3b","modelProvider":"strata","reasoningEffort":"xhigh"}
REC id= session-real cwd= D:\projects\sociology forkedFrom= session-parent-xyz model= qwen4-35B-a3b preset= standard origin= subagent
EMPTY visible= 0 events= 3
HOST sessions= 14 archived= 5
SMOKE_OK
```

要点：
- 合成长会话 66 事件 → 60 条可见消息、30 条用户提问；3 压缩帧、2 损坏（null/未知类型）与 1 缺失（空正文）不崩溃且不计入可见消息。
- 真实形态夹具：`parseSessionHeader` 正确提取 cwd/parentSession/agentPreset/origin/delegationDepth/model/modelProvider/reasoningEffort；`buildRecordFromEvents` 与会话头一致。
- 空预览：可见 0 但会话非空（压缩帧 + 工具记录），不判空。
- 隔离 Host：14 会话、5 归档。

初评：**通过**。

## 集成层（2026-12-29 复核）

- `node --test test/host-adapter.test.mjs` → 退出码 0，pass 5 / fail 0；含真实 `.dsh` 只读抽查 `REAL_DSH_SCAN=PASS scanned=8 records=8`。
- 真实 `.dsh` 索引只读抽查（直接调用 `suite/host-adapter.js`，临时脚本，用后删除）：`readWorkspaceIndex` available=true、archivedSessionIds=15、workspaceTitles=31；`listSessionsFromHome`（limit 200）scanned=200、records=200，无解码错误。只读，不安装、不删除。
- `node --test test/host-integration.test.mjs` → 退出码 0，pass 8 / fail 0：检索、管理器、侧栏、菜单、移动、复制、分叉、删除预检、注册表/预设、窗口协调经 `createSuite` 全部接线成功。

初评：**通过**（隔离模拟 + 真实文件只读）。未验证：真实宿主 DOM 渲染、设置服务映射、跨窗同步、真实行点击。

## 07 全量回归（2026-12-29）

命令：`node tools/regression.mjs` → 退出码 0。输出：

```text
PASS  build.py --check  (exit 0)  BUILD_CURRENT
PASS  test-archive-images.mjs  (exit 0)  ARCHIVED_IMAGE_SCOPE_WRONG_PART_CANCELLATION_AND_TRANSCRIPT_PASS
PASS  test-archive-read.mjs  (exit 0)  ARCHIVED_READ_SEPARATION_PASS_8
PASS  test-boot.mjs  (exit 0)  BOOT_INTEGRATED_ROUTES_CLAIM_AND_RANGE=PASS
PASS  test-compact.mjs  (exit 0)  COMPACT_ENTRY_BELONGS_TO_THE_RAIL=PASS
PASS  test-dynamics.mjs  (exit 0)  DYNAMICS_ACCEPTANCE_SCENARIOS=PASS
PASS  test-layers.mjs  (exit 0)  DECORATION_STAYS_BEHIND_CONTENT=PASS
PASS  test-reading.mjs  (exit 0)  READING_MODES_AND_FULLSCREEN_PANEL=PASS
PASS  test-reorder.mjs  (exit 0)  REORDER_PASS_9
PASS  test-settings.mjs  (exit 0)  LUMINA_SETTINGS_INTEGRATION=PASS
PASS  test-signals.mjs  (exit 0)  SIGNAL_ADAPTER_SUBSCRIPTIONS_AND_FALLBACK=PASS
PASS  test-skin.mjs  (exit 0)  {"passed":27,"resourceAndArchive":true}
PASS  test-state.mjs  (exit 0)  }
PASS  suite (16 files)  (exit 0)  ℹ skipped 0 | ℹ todo 0 | ℹ duration_ms 1653.3707
PASS  test-maintenance.py  (exit 0)  OFFLINE_DELETE_SUCCESS_STALE_AND_ROLLBACK_PASS

SUMMARY  15/15 passed
```

套件合计另测：`node --test`（显式 16 个 `test/*.test.mjs`）→ tests 148 / pass 148 / fail 0（A 39、B 40、C 56、host-adapter 5、host-integration 8）。

初评：**通过**。

## 候选包冻结（2026-12-29）

- 暂存：robocopy → `%TEMP%\dsh-plugin-freeze-20261229\src`，排除 `__pycache__`、`dist`、`node_modules`、`.git`、`DELIVERY.md`；退出码 1（复制成功）。
- 候选包：`dist\dsh-plugin-candidate-0.8.0-dev.2-20261229.zip`（含本文件 `evidence/MAIN.md`）。
- SHA-256 与大小：见 `DELIVERY.md`（记录于包外，避免自引用）。
- `DELIVERY.md` 有意不随包（该文件记录本包校验值）；安装与回退说明见 `DELIVERY.md`。

## 遗留事项

- 真实宿主 UI/跨窗/设置服务映射/菜单重渲染/真实行点击/跨窗同步/切换失败恢复未验证或受阻（见 `SELF_REVIEW.md`、`CODEX_REVIEW.md`）。
- 最终验收：用户实操（填写 `MANUAL_TEST.md`）+ Codex 独立复核（填写 `CODEX_REVIEW.md` 结论区）。开发模型不自行签署。
