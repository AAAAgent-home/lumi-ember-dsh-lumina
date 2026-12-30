# 流眄 DSH 综合增强套件 · 开发自评（SELF_REVIEW.md）

> 开发模型初评。口径：通过 / 部分通过 / 失败 / 未验证。**模拟测试通过与真实宿主验证分开记录。**
> 测试替身（隔离 Host 模拟、合成夹具）与真实界面分别标注。任何真实会话改动、误删、跨窗口串写或权限异常均已停止并报告（本轮未发生：未操作真实会话、未改日常安装）。

## 基线（阶段 01）

- 预期：复制旧工程工作树为独立源码副本；构建一致；原回归全绿。
- 实测：`python build.py --check`=BUILD_CURRENT；12 个 test-*.mjs 全部退出码 0；`test-maintenance.py`=OFFLINE_DELETE_SUCCESS_STALE_AND_ROLLBACK_PASS。
- 初评：**通过**。证据：`PROGRESS.md` 基线表、`evidence/MAIN.md`。
- 未验证：无（基线为既有工程复核）。风险：无。

## 共享接口（主代理）

- 预期：主机无关数据模型 + 合成夹具 + 隔离 Host 模拟，兼容合成与真实 DSH v4 事件形态。
- 实测：`suite/model.js` 解析长会话 60 消息/3 压缩帧/2 损坏/1 缺失；真实形态夹具 0 损坏、正确提取 cwd/parentSession/model/preset/origin；`suite/host-adapter.js` 对真实 .dsh 只读抽查通过（15 归档、31 工作区标题）。
- 初评：**通过**。证据：`evidence/MAIN.md`、`test/host-adapter.test.mjs`（5/5）。
- 未验证：真实宿主 UI 渲染。风险：`title` 不在会话文件内，真实标题需宿主标题服务提供（适配层缺省为空串，不伪造）。

## A · 会话数据、搜索、移动、归档删除安全

| 模块 | 预期 | 实测 | 初评 | 证据 |
|---|---|---|---|---|
| search | 同一关键词命中标题/用户/回复/标签；仅工具输出命中默认不出现、includeTools 时出现；分页/多压缩帧/缺失损坏不崩溃；空预览不判空 | 7/7 通过 | 通过（隔离模拟） | `evidence/A.md`、`test/search.test.mjs` |
| classify | 三级工作区识别；相似前缀不误配；移除父项目；只显示已注册工作区 | 8/8 通过 | 通过（隔离模拟） | `evidence/A.md`、`test/classify.test.mjs` |
| move | 仅移归属、同步切换、目标不可达、失败恢复原位置 | 7/7 通过 | 通过（隔离模拟） | `evidence/A.md`、`test/move.test.mjs` |
| copy | 八变体齐全；全部用户提问不混系统提醒与工具回执 | 3/3 通过 | 通过（隔离模拟） | `evidence/A.md`、`test/copy.test.mjs` |
| archive-safety | 连带侧对话去重；普通分叉不连带；缺失/读取失败/状态不明拒绝 | 3/3 通过 | 通过（隔离模拟） | `evidence/A.md`、`test/archive-safety.test.mjs` |
| delete | 固定用例：选[A,B,C]且C运行→paused、删除调用0；移除C→确认4；保留C全空闲→确认5 | 11/11 通过 | 通过（隔离模拟） | `evidence/A.md`、`test/delete.test.mjs` |

A 合计 39/39。剩余风险（A 自报）：部分成功依赖宿主报告 `partialIds`；`executeMove` 原地改记录，真实持久化与重开生效目录（`ctx.workingDirectory.set`/`ctx.sessions.flush`）未验证；`includeDescendantsSessions` 后代关系依赖 `registeredWorkspaces`；侧对话按 `sideConversations` 建模，宿主若用其他结构需适配层转换；空关键词返回全部为约定；真实 `indexedFields` 覆盖状态未验证。

## B · 模块开关与预设、管理器、侧栏、菜单

| 模块 | 预期 | 实测 | 初评 | 证据 |
|---|---|---|---|---|
| registry | 幂等无重复菜单/残留监听；关外观桌宠后 manager 可用；原生侧栏下右键可用；依赖关闭给启用入口 | 9/9 通过 | 通过（隔离模拟） | `evidence/B.md`、`test/registry.test.mjs` |
| presets | 内置只读；应用前差异；手动调整标「已修改」；另存不覆盖；删除当前预设保留开关；序列化往返后自定义可用 | 9/9 通过 | 通过（隔离模拟） | `evidence/B.md`、`test/presets.test.mjs` |
| manager | 三视图；父项目含后代可关闭（相似前缀不误配）；归档预览零写入 | 6/6 通过 | 通过（隔离模拟） | `evidence/B.md`、`test/manager.test.mjs` |
| sidebar | 增强/原生切换；分区全套操作；每会话单分区；移动不改项目与执行目录；工作区树最近父级/子先于父直属/折叠记忆/搜索展开祖先 | 10/10 通过 | 通过（隔离模拟） | `evidence/B.md`、`test/sidebar.test.mjs` |
| context-menu | 保留原生与省略号；按被点击行绑定；复制分叉二级菜单；纯数据描述符 | 6/6 通过 | 通过（隔离模拟） | `evidence/B.md`、`test/context-menu.test.mjs` |

B 合计 40/40。剩余风险（B 自报）：全部为模拟测试；真实宿主对接（设置服务映射、监听挂载、菜单重渲染、真实行点击、跨窗同步、切换失败恢复）未验证；`multiWindow` 依赖 `contextMenu` 及侧栏双归属为设计判断；管理器项目层级由会话工作目录推断，宿主若有显式项目树应改接。

## C · 分叉、Git 工作树、多窗口

| 模块 | 预期 | 实测 | 初评 | 证据 |
|---|---|---|---|---|
| fork | 继承模型与预设、可独立修改不影响源；截止位置含指定消息且其后不继承；四种配置情形；新工作树带入范围；仅切换新会话工作目录；预设受限明确说明 | 16/16 通过 | 通过（隔离模拟） | `evidence/C.md`、`test/fork.test.mjs` |
| worktree | 创建带入已暂存/未暂存/未跟踪勾选、关闭带入、不同基准提交冲突、服务未挂载、创建中断；清理阻止条件、不强制删除、原分支未动、失败报告实际路径与残留分支 | 21/21 通过（含 1 真实 Git 临时仓库用例） | 通过（隔离模拟 + 真实 Git 临时仓库） | `evidence/C.md`、`test/worktree.test.mjs` |
| window | 同会话同步、主窗不抢切、断线重连、审批仅一次、无权限提示、关闭副窗任务继续、组件冷启动/按需启动/末个关闭释放/重开恢复、三种故障降级、布局不丢草稿、任务不重启 | 19/19 通过 | 部分通过（隔离模拟）；真实独立窗口受阻 | `evidence/C.md`、`test/window.test.mjs` |

C 合计 56/56。剩余风险（C 自报）：三模块均为纯函数/状态机离线验证；真实 DSH 宿主分叉生效值与原生预设锁定行为未验证（受阻）；真实独立窗口与完整工作区部分通过/受阻，需在阶段 01 接口上联调。

## 集成层（主代理）

- 预期：`suite/host.js` 把 A/B/C 模块接到宿主服务，形成可试用统一入口；`suite/host-adapter.js` 适配真实会话文件。
- 实测：`test/host-integration.test.mjs` 8/8 通过（检索、管理器、侧栏、菜单、移动、复制、分叉、删除预检、注册表/预设、窗口协调均接线成功）。host-adapter 对真实 .dsh 只读抽查通过。
- 初评：**通过（隔离模拟 + 真实文件只读）**。证据：`test/host-integration.test.mjs`、`test/host-adapter.test.mjs`。
- 未验证：真实宿主 DOM 渲染、设置服务映射、跨窗同步、真实行点击。风险：集成层假定 host 提供 `record/events/sessions.list/workspaceRegistry/workingDirectory/flush`；真实宿主需适配层提供同一接口。

## 测试替身与真实界面 separation

- 测试替身：隔离 Host 模拟（`test/mock-host.js`）、合成夹具（`test/fixtures.js`）、真实 .dsh 只读文件（host-adapter 抽查）、真实 Git 临时仓库（worktree 1 例）。
- 真实界面：**本轮未做真实宿主 UI 实测**（不重启用户 DSH、不操作真实会话）。所有 UI/跨窗/设置/菜单重渲染项标注为未验证或受阻，待用户实操与 Codex 复核。

## 修复记录（开发期间）

- worktree 真实 Git 用例因 git 输出路径大小写规范化首轮失败（退出码 1），改小写比较后通过。
- window.js 降级分支不可达 bug 已修复。
- proposeCleanup 补入状态不明阻止。
- 主代理：`suite/model.js` 重写以兼容真实 DSH v4 事件形态（user/message 正文在 data.content、压缩帧 compaction/*、工具名 data.name）并加控制事件跳过；集成测试 API 对齐（contextMenu 返回数组、listPresets 需 registry）。

## 总体初评

**开发交付条件满足。** 全部可离线验证项通过（隔离模拟 + 真实文件只读 + 真实 Git 临时仓库）；真实宿主 UI/跨窗/设置项如实标注未验证或受阻。**待用户实操和 Codex 复核，不自行签署验收。**

---

# 第二轮（接入、真实宿主验证与交付）自评

> 口径沿用：通过 / 部分通过 / 失败 / 未验证。每项注明属「纯逻辑 / 实际插件接入 / 模拟测试 / 真实隔离宿主验证 / 用户最终验收」中的哪一层。本轮未操作真实会话、未改日常安装与原皮肤工程。

## 接入（主代理）

- 预期：`suite/` 真正接入 `lib/index.js`（宿主侧）、`lib/client.js`（客户端）与插件构建入口，而非停留规划对象。
- 实测：`lib/index.js` 经 `suite/server.js` 注册套件并暴露 `/api/dsh/lumina-suite`；`build.py` 从模块源重建 `lib/client.js`（BUILT_0.0.1-alpha，BUILD_CURRENT）；隔离 Desktop 宿主中插件入口按钮、管理器、设置、增强侧栏、右键菜单均实际渲染并可操作。
- 初评：**通过（实际插件接入 + 真实隔离宿主验证）**。证据：`evidence/ASTRA/MAIN/desktop-insp1`、`coexist-neighbor1`、`windows-mix2`、`no-model-offline2`。

## 删除安全（Codex 指出的两项，已修复）

- `suite/delete.js`：无 `confirm` 回调时返回 `blocked/confirmation-required`，不再执行删除；确认收到 `structuredClone` 快照且必须返回 `true` 才继续；范围变化时重新确认。
- `suite/host.js`：删除目标经 `collectDeleteTargets` 展开侧对话与子代理，`planDelete/executeDelete` 以正确数组参数委派，不再传错对象。
- 初评：**通过（纯逻辑 + 模拟测试）**。证据：`test/delete.test.mjs` 11/11、`test/archive-safety.test.mjs` 3/3、`test/host-integration.test.mjs` 8/8。真实删除的用户实操在 `MANUAL_TEST.md` 保留。

## 桌面检查器共存（新补齐的真实宿主验证）

- `desktop-insp1`：真实隔离 Desktop（Electron 44.11.5、DSH 0.4.0-rc.1）中插件 + 官方会话检查器 + 原生 DSH 共存，12/12 检查、0 未捕获异常、13 张截图；含深浅色 × 皮肤/原生四组对比度采样（最低 5.8）。
- 首跑冷启动超过测试 55 秒等待而失败（宿主未完成 ready；fixture 已播种）；预热复跑通过。判定为冷启动延迟（pnpm 首次应用 + 全量 bundle 初始化），留存 `report-coldfail.json` 对照。
- 初评：**通过（真实隔离宿主验证）**。用户实操另计。

## 多窗口（用户要求：每个新窗长相基本一致、自由开启管理）

- `windows-mix2`：工作区 + 两个轻量窗混用，布局切换、管理清单、最小化/还原、草稿恢复、关闭后任务继续、审批只一次、组件故障降级，主窗保持可用。`no-model-offline2`：无密钥 Desktop 跳过欢迎页，原生 Ctrl+N 与插件操作不重叠。
- 初评：**通过（模拟测试 + 真实隔离宿主验证）**。证据：`evidence/ASTRA/MAIN/windows-mix2`、`no-model-offline2`、`test/window.test.mjs` 19/19。

## 静景集 01（8 张静态壁纸接入）

- 主窗与工作区均可选用 8 张静景；图库仅加载缩略图，选中后只加载该张静态 WebP；静态项在自动/低动态/全动设置下均跳过视频分支，切入时停止并释放原视频；切回动态恢复原播放档位，不联动衣装或桌宠；lite 1280×720 默认、native 1672×941 可选；重启回读、深浅色与窄窗裁切验证。
- 初评：**通过（实际插件接入 + 真实隔离宿主验证）**。证据：`ws-art2`、`ws-art2-cold`、`tools/still-release.py --check`（8 图 24 WebP）。

## H3 片头（常服 + 外勤）与性能

- 田野尾段超分（2560×1440、24fps、13 帧）完成；九窗母版拼接；1080p 成片与海报经 `intro-release.py` 双套装 staging 并写入 `delivery.json`；`media-lock.py --record` 固化 26 项媒体锁。
- 田野片头 Web 实测：完整播放 141/141 帧、掉帧 2、对齐误差 0.006px、淡入极光壁纸、单解码器、静音；桌面实测同过；启动片头实测掉帧 2/141、claims [true,false]（首启播放、刷新不重播）。
- 轨道空闲复测 `decode-orbit-ab2`：3 圈实时循环 1174 帧掉 8（0.68%）、晚帧 1、峰值步长 103.9ms、无页面错误；对比负载下 `orbit-ab1` 192/1167（16.5%），确认掉帧主因 GPU 竞争。
- 初评：**通过（真实隔离宿主验证）**。GPU 有其他任务时仍会掉帧，已如实记录；日常使用建议空闲或接受降档。

## 分叉与 Git 工作树（C 线真实执行状态）

- 分叉：继承与截止逻辑 16/16；桌面工作区实测中分叉续跑已接通（`56745fb` 提交记录）。真实宿主分叉生效值与原生预设锁定行为仍待用户实操确认。
- 工作树：21/21（含真实 Git 临时仓库用例）；桌面宿主集成已接通；真实仓库的清理流程保留给用户实操。
- 初评：**部分通过（模拟 + 真实 Git 临时仓库 + 真实隔离宿主部分接线）**；完整真实验收待用户。

## 回归与打包

- 全量回归 15/15：套件 399 项 398 通过、0 失败、1 条件探针跳过（`LUMINA_TEST_TREE_PROBE=1` 时运行）。`evidence/ASTRA/MAIN/regression-alpha2.log`。
- 版本与兼容（Codex 问题 2）：`package.json` 0.0.1-alpha；peer `cordis ~4.3.0`、`dsh 0.4.0-rc.1` 均标 optional；`engines.dsh=0.4.0-rc.1`；`release.py` inspect 强制宿主范围与白名单一致。
- 候选包：`dist/Lumina-DSH-0.0.1-alpha-Windows.zip`（104,732,128 字节，SHA-256 见 DELIVERY.md），141 文件；旧候选 ZIP 保留。
- 初评：**通过（打包核验）**。

## 环境限制（如实记录）

- 沙箱内 Electron 直接崩溃（exit 0x80000003），宿主实测需沙箱外运行；沙箱另限制硬链接、junction 与附件持久化，回归与宿主测试已在沙箱外复核为代码全绿。
- Desktop 冷启动可能超过测试等待窗口；预热后正常。日常首次启动体验留待用户实操评估。

## 总体初评（第二轮）

**候选交付条件满足。** 纯逻辑、实际接入、模拟测试、真实隔离宿主验证四层均有证据分列；用户最终实操与 Codex 独立复核未签署，留待完成。
