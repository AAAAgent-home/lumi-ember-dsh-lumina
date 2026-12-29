# 子代理 A 证据汇总（流眄 DSH 综合增强套件）

- 日期：2026-12-29（本机时间）
- 环境：Windows，Node v24.22.1；工作目录 `D:\projects\DSH-plugin`
- 基线：`package.json` 0.8.0-dev.2（`"type": "module"`）；共享模型 `suite/model.js`、夹具 `test/fixtures.js`、隔离 Host `test/mock-host.js` 只读未改。
- 范围：仅写入 `suite/{search,classify,move,copy,archive-safety,delete}.js`、`test/{search,classify,move,copy,archive-safety,delete}.test.mjs`、本文件。未触碰日常 `.dsh`，未重启用户 DSH，未派子代理、未建 Goal。
- 验证性质：全部为隔离 Host + 合成夹具的模拟测试；真实宿主行为另行验证（见各项遗留风险）。

## 全量回归

```text
node --test test\search.test.mjs test\classify.test.mjs test\move.test.mjs test\copy.test.mjs test\archive-safety.test.mjs test\delete.test.mjs
退出码：0；tests 39，pass 39，fail 0；六行 PASS 标记齐全。
```

## 02 会话检索（suite/search.js）

- 预期：默认按标题/用户消息/助手回复/标签匹配；工具输出仅 `includeTools=true` 计入；按会话 ID 去重；各字段命中分别可验证；缺失/损坏记录不崩溃；长会话可分页、多压缩帧计数；预览为空不认定会话为空。
- 实测命令：`node --test test\search.test.mjs`
- 退出码：0
- 结果：7/7 通过，输出 `SEARCH=PASS`。同一关键词分别命中标题（session-title）、用户（session-user）、回复（session-reply）、标签（session-tag）；仅工具命中样本默认不出现、开启后出现且 `matchedFields.tool=true`；长会话 60 条可见消息三页分页正确、3 个压缩帧全计数；null/非对象/缺 ID/损坏事件不崩溃；空预览会话有工具记录与压缩帧，不判空；大小写开关生效；重复记录按 ID 去重；空关键词返回全部且各字段未命中。
- 初评：通过（模拟环境）。
- 遗留风险：`matchedFields` 为布尔值，未附命中片段；空关键词语义（返回全部）为自定约定，需主代理确认；真实宿主 `indexedFields` 覆盖状态与宿主读取接口适配未验证。

## 03 工作区树与分类（suite/classify.js）

- 预期：sociology / sociology/fairagent-polarization / 第三级识别；相似前缀不误配；递归树只显示已注册工作区；子工作区排在父级直属会话前；折叠状态可记住；搜索定位可展开祖先；移除父项目后行为正确；每会话最多一个分区；选父项目默认含后代、可关闭。
- 实测命令：`node --test test\classify.test.mjs`
- 退出码：0
- 结果：8/8 通过，输出 `CLASSIFY=PASS`。三级路径及反斜杠/尾分隔符识别正确；`sociol`、`sociology-extra` 不误配；树根只含已注册工作区，未注册会话不显示；展平顺序中子工作区先于父级直属会话；按路径或 projectId 记住折叠；祖先链返回根到所在节点；移除父项目后直属会话不再显示、已注册子级保留；applySection 覆盖不累积、null 清除、不改原记录；后代包含默认开启、可关闭、无注册表时只精确匹配。
- 初评：通过（模拟环境）。
- 遗留风险：`includeDescendantsSessions` 的后代关系依赖 `registeredWorkspaces` 选项（签名 `(sessions, projectId)` 无层级信息，未提供注册表时不伪造后代）；树的显示顺序为数据层约定，增强侧栏实际渲染由 B 子代理接入；真实宿主工作区注册表行为未验证。

## 04 移至项目（suite/move.js）

- 预期：默认只变归属，保持原 ID 与历史，不搬项目文件，显示原/目标路径；同步切换调 `host.workingDirectory.set`；目标不可达不变更；切换失败恢复原位置，恢复失败如实报告。
- 实测命令：`node --test test\move.test.mjs`
- 退出码：0
- 结果：7/7 通过，输出 `MOVE=PASS`。planMove 返回 `keepId:true` 与原/目标路径；仅移归属时 projectId 变更、工作目录不变、事件历史保留、`host.calls.move=0`；同步切换后目录与归属同时更新、`calls.move=1`；目标不可达返回 `target-unreachable` 且零变更；切换抛错后目录恢复原值、归属不变、错误如实上报；恢复也失败时 `restored:false` 且带 `restoreError`；未知会话拒绝。
- 初评：通过（模拟环境）。
- 遗留风险：`executeMove` 原地修改记录对象，真实宿主适配层需确认持久化路径（`ctx.sessions.flush` 已调用，重开生效目录未验证）；旧终端不自动换目录为宿主行为；目标路径可达性仅按注册表判断，真实文件系统权限核对未覆盖。

## 04 复制（suite/copy.js）

- 预期：本地复制标题、会话 ID、当前工作目录、会话链接、Markdown、最近一轮对话、全部用户提问、全部可见对话；复制无需模型；全部用户提问不混入系统提醒与工具回执。
- 实测命令：`node --test test\copy.test.mjs`
- 退出码：0
- 结果：3/3 通过，输出 `COPY=PASS`。八种变体齐全且内容正确；含系统提醒与工具回执的事件流中 `allUserQuestions` 只含真实提问；纯数据输入即可生成（无模型依赖）；空事件与空记录不崩溃。
- 初评：通过（模拟环境）。
- 遗留风险：无宿主时会话链接为 `dsh://session/<id>` 占位，真实链接模板由宿主 `host.sessionLink` 提供（model 已支持，本模块未传 host）；剪贴板落地为界面层（B 子代理）事项。

## 05 归档删除安全（suite/archive-safety.js）

- 预期：展开 sideConversations 递归并按 ID 去重；普通分叉（forkedFrom 且未列入任何 sideConversations）不连带删除；列出关联子代理与侧对话；缺失/读取失败/活动状态不明拒绝直接删除。
- 实测命令：`node --test test\archive-safety.test.mjs`
- 退出码：0
- 结果：3/3 通过，输出 `ARCHIVE-SAFETY=PASS`。固定用例 A（2 空闲侧对话）/B/C（运行）收集 5 个目标并去重，侧对话带 `relation`/`via`；嵌套侧对话递归展开、跨父重复列出只计一次；普通分叉 FORK 进入 `excludedForkIds` 不入目标；运行/缺失/读取失败/活动不明四类预检均 `canDelete=false` 且给出对应 `blockedReason`。
- 初评：通过（模拟环境）。
- 遗留风险：「关联子代理」以 `sideConversations` 建模；真实宿主若以其他结构表示子代理需适配层转换；真实永久删除由离线维护工具执行，隔离 Host 仅计数调用。

## 05 批量永久删除（suite/delete.js）

- 预期：固定用例 3 主会话（A 带 2 空闲侧对话、B 空闲、C 运行）：选 [A,B,C] 且 C 运行 → paused 且删除调用 0；移除 C → ready 且确认 4 条；保留 C 全空闲 → ready 且确认 5 条。另测关联任务运行、重复勾选、确认时取消、执行中状态变化、锁冲突、中途失败。
- 实测命令：`node --test test\delete.test.mjs`
- 退出码：0
- 结果：11/11 通过，输出 `DELETE=PASS`。三个固定用例分别得到 paused/0、ready/4、ready/5；执行暂停时 `deleteCalls=0`、宿主 `calls.delete=0`、勾选保留、`onBlocked` 触发（不静默跳过、不自动续删）；全空闲执行一次批量调用、宿主按条计数 4；确认取消零删除；执行中 B 转运行 → 整批暂停；新增侧对话 → `reconfirm` 并列出 `addedIds`；锁冲突 → `blocked` 如实报错保留勾选；中途失败带 `partialIds` → `partial` 报告已删/失败/保留。
- 初评：通过（模拟环境）。
- 遗留风险：部分成功依赖宿主在错误对象上报告 `partialIds`，真实宿主删除接口未必提供；「重开隔离 Host 后复核索引、正文及未选会话」（任务书 05 收尾项）需主代理在维护流程中补验；归档与恢复（原生保留）不在本卡范围。

## 总体初评与下一步

六模块 39 项测试全部通过（退出码 0）。均为隔离模拟验证；真实宿主接入（索引覆盖、workingDirectory.set 重开生效、删除维护工具联动、侧栏/菜单渲染）留待主代理合并后统一回归（任务书 07）。
