# 子代理 B 证据汇总

- 任务：模块开关与功能预设、会话管理器视图、增强侧栏与工作区树、右键菜单（任务书 01/02/03/04 中归 B 部分）。
- 环境：Windows，PowerShell，Node v24.22.1；开发根目录 `D:\projects\DSH-plugin`；非 git 仓库（`git status` 报非仓库，未做提交）。
- 测试口径：`node:test` + `node:assert`；每个测试文件以「包装计数器 + 顶层 after 钩子」输出 `<NAME>=PASS`（仅当全部通过才打印；失败时退出码非零且不打印）。该模式先用临时探针文件验证过通过/失败两种路径。
- 隔离：全部使用合成夹具（`test/fixtures.js`）与隔离 Host 模拟（`test/mock-host.js`）；未触碰日常 `.dsh`，未操作真实会话，未改旧插件与安装包。
- 写入边界：仅写 `suite\registry.js`、`suite\presets.js`、`suite\manager.js`、`suite\sidebar.js`、`suite\context-menu.js`、`test\registry.test.mjs`、`test\presets.test.mjs`、`test\manager.test.mjs`、`test\sidebar.test.mjs`、`test\context-menu.test.mjs`、`evidence\B.md`。`PROGRESS.md`、`suite\model.js`、`test\fixtures.js`、`test\mock-host.js` 只读未改。

## 1. registry.js（模块开关注册表）

- 预期：`createRegistry(overrides)` 提供 `get/set/toggle/all/definitions`；定义含 `{id,label,dependsOn,canOperateAlone}`；关外观/桌宠后 manager 可用；原生侧栏下 contextMenu 可用；关闭模块只撤回自身功能；`set` 幂等（无重复菜单、无残留监听）；依赖关闭时 `requireModule` 给启用入口。
- 实现要点：7 模块默认全开（统一安装）；`multiWindow` 依赖 `contextMenu`（副窗入口由右键菜单提供，任务书 06），`canOperateAlone:false`，其余模块独立；监听器用 Set 去重、同值设置不通知；`moduleMenuEntries` 派生设置页条目；附带自定义预设存储与序列化（供 presets 与重启恢复）。
- 实测命令：`node --test test\registry.test.mjs`
- 退出码：0
- 结果：9/9 通过，输出 `REGISTRY=PASS`。覆盖：定义完整冻结、默认值与非法入参、set 幂等与退订、监听去重、逐模块关开循环（菜单无重复、通知次数精确=每模块 2 次）、关外观/桌宠后 manager 可用、原生侧栏下 contextMenu 可用、依赖关闭启用入口、单模块关闭不波及其他。
- 初评：**通过**（模拟测试）。
- 遗留风险：`multiWindow` 依赖 `contextMenu` 是设计判断（入口依赖），主代理可调整；真实设置服务的监听挂载与菜单重渲染需集成验证。

## 2. presets.js（功能预设）

- 预期：`BUILTIN_PRESETS` 只读，含「完整流眄」「原生外观＋功能增强」「仅皮肤」「轻量管理」；应用前展示差异；手动调整标「已修改」且保存前不覆盖原组合；删除当前预设保留实际开关；自定义预设可改名/更新/复制/删除；预设仅保存模块开关；重启后可用（序列化往返模拟）。
- 实测命令：`node --test test\presets.test.mjs`
- 退出码：0
- 结果：9/9 通过，输出 `PRESETS=PASS`。覆盖：内置深度冻结与内容断言、id/名称解析、应用前差异、应用与「已修改」派生（手动调整标记、重应用清除、无激活预设不标记）、另存不覆盖原组合与名称规则（空名/重名/占用内置名）、改名/更新/复制、删除当前预设保留开关并清记账、预设形状仅 `{id,name,builtin,switches}`、序列化 JSON 往返后自定义预设可应用且「已修改」状态恢复。
- 初评：**通过**（模拟测试）。
- 遗留风险：「已修改」为基线差异派生；跨窗状态同步与切换失败恢复属集成验收项，离线未验证。`updateCustom` 覆盖激活预设时同步基线清除标记，该语义为设计选择。

## 3. manager.js（会话管理器视图）

- 预期：全部/已归档/未归档视图；按项目、分区、标签筛选；父项目默认含全部后代（可关闭）；归档预览不触发恢复或写入；去重与稳定排序。
- 实现要点：项目层级由会话 `workingDirectory` 推断，后代判定用路径段边界（`D:/work/sociology-annex` 不算 `D:/work/sociology` 后代）；排序 updatedAt 降序 → createdAt 降序 → id 升序；可选 `filters.query` 扩展默认查标题/用户消息/AI 回复/标签，`includeTools` 开启后工具文本参与匹配（任务书 02 搜索口径）。
- 实测命令：`node --test test\manager.test.mjs`
- 退出码：0
- 结果：6/6 通过，输出 `MANAGER=PASS`。覆盖：三视图与非法视图抛错、父项目含后代（含无工作目录会话精确命中）、相似前缀不误配（sociol / sociology-annex）、关闭后代包含、分区与标签筛选（任一命中）、查询默认口径与 includeTools（仅工具输出命中样本默认不出现、开启后出现，toolCount=2）、归档预览只读（输入深比较不变、mock host 零调用：restore/flush/indexMaintain/archive 均 0、结果为副本）、去重保留首次、排序确定性。
- 初评：**通过**（模拟测试）。
- 遗留风险：项目层级从会话工作目录推断，无会话的项目只能精确匹配；若宿主提供显式项目树应改接宿主数据。`filters.query` 为签名外扩展（代码内已注明）。分页由 `model.js` 的 `paginate` 承担，本视图不分页。

## 4. sidebar.js（增强侧栏与工作区树）

- 预期：默认增强、可切原生并保留皮肤/置顶/原生菜单/插件入口；分区折叠/排序/新建/改名/移入/移出；每会话最多一个分区；移动分区不改项目及执行目录；工作区树按注册路径找最近父级、递归、子工作区在父级直属会话前、记住折叠状态、搜索展开祖先、只显示已注册工作区。
- 实测命令：`node --test test\sidebar.test.mjs`
- 退出码：0
- 结果：10/10 通过，输出 `SIDEBAR=PASS`。覆盖：增强/原生切换与保留项、分区新建/重名/空名、改名同步会话引用且不动其他字段、排序与越界、折叠切换、移入/移出（单字段替换保证最多一个分区；projectId 与 workingDirectory 不变；原数组不被修改）、构建器分区展示与 uncategorized 归桶、工作区树最近父级/递归/相似前缀独立根/未注册不显示/输入不变、展开顺序（子工作区先于父级直属会话）、折叠记忆与持久化往返、搜索展开祖先（工作区文本命中与会话标题命中两种）、置顶排前。
- 初评：**通过**（模拟测试）。
- 遗留风险：会话可同时出现在工作区节点（按位置）与分区桶（按分组覆盖），双归属为设计选择；折叠状态记忆依赖宿主持久化 `toggleWorkspaceCollapsed` 返回的列表；真实侧栏渲染与 DSH 原生菜单共存需集成验证。

## 5. context-menu.js（右键菜单动作描述符）

- 预期：保留 DSH 右键与省略号现有操作；扩充复制（二级菜单）、移至项目、移至分区、分叉（二级菜单）、在新窗口中打开、删除；按被点击行定位目标不误用前台会话；只产出动作描述符不调用 A/C 实现。
- 实测命令：`node --test test\context-menu.test.mjs`
- 退出码：0
- 结果：6/6 通过，输出 `CONTEXT-MENU=PASS`。覆盖：原生/省略号原顺序保留（含对象参数的标签与 params）、顺序为原生→套件→省略号、被点击行绑定（全部顶层与二级描述符 sessionId=被点击行；前台会话字段不出现在序列化结果）、套件动作 id 与二级菜单内容、分叉携带源模型与 Agent 预设、`fork:newWorktree` requires `worktree`、`openInNewWindow` requires `multiWindow`、删除为破坏性请求描述符（destructive+requiresConfirm，B 只发请求）、enabledActions 门控与缺省全部、空会话保留结构且目标为 null、跨模块（原生侧栏下右键可用；多窗口关闭时启用入口信息与 requires 对应）、描述符 JSON 往返一致（纯数据）。
- 初评：**通过**（模拟测试）。
- 遗留风险：「按被点击行定位」为纯函数绑定验证，真实行点击与宿主菜单挂载需集成验证；`enabledActions` 假设宿主由注册表计算；复制项的实际复制行为与分叉执行由 A/C 实现，本模块不发调用。

## 全量回归

- 命令：`node --test test\registry.test.mjs test\presets.test.mjs test\manager.test.mjs test\sidebar.test.mjs test\context-menu.test.mjs`
- 退出码：0
- 结果：40/40 通过（registry 9、presets 9、manager 6、sidebar 10、context-menu 6），五个 PASS 标记齐全。
- 语法核对：`node --check` 对五个 suite 文件均退出码 0。
- 初评：**通过**（模拟测试全绿）。

## 过程中的修复记录（实现→测试→修复）

1. registry：测试原按「计数退订」语义编写，与 Set 去重实现不符；确认去重语义更合理（同一回调不重复触发、一次退订即移除），修正测试。
2. presets：序列化往返测试中手动调整用了同值 `set`（全开注册表上 set sidebar=true 无变化），改用真实变化的开关。
3. manager：「结果为副本」断言写反（notDeepEqual 应为 deepEqual），修正。
4. sidebar：展开顺序测试漏算挂在深级节点下的会话，修正期望值。
5. context-menu：`moveToSection` 块缺右括号（语法错误）；二级菜单子项未绑定 sessionId，改为子项也经 `bind`。

## 未验证项（留集成与真实宿主）

- 真实 DSH 设置服务对接：开关注册表与宿主设置的映射、监听挂载、菜单重渲染无重复。
- 跨窗状态同步、切换失败恢复、升级保留用户设置（任务书验收项）。
- 真实行点击定位、宿主原生右键与省略号菜单的实际共存。
- 归档预览在真实宿主上的只读性（离线仅验证纯函数与 mock host 零调用）。
