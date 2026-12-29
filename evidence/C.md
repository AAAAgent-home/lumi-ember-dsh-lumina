# 子代理 C 证据汇总（流眄 DSH 综合增强套件）

- 日期：2026-12-29（本机时间）
- 环境：Windows，Node v24.22.1，git 2.54.0.windows.1；工作目录 `D:\projects\DSH-plugin`
- 基线：`package.json` 0.8.0-dev.2（`"type": "module"`）；共享模型 `suite/model.js`、夹具 `test/fixtures.js`、隔离 Host `test/mock-host.js` 只读未改；任务书 04/05/06 与「接入提案与未决边界」已先行阅读。
- 范围：仅写入 `suite/{fork,worktree,window}.js`、`test/{fork,worktree,window}.test.mjs`、本文件。未触碰日常 `.dsh`，未重启用户 DSH，未派子代理、未建 Goal。开发根目录无 `.git`（基线复制时排除），故无提交步骤，差异以本清单为准。
- 验证性质：fork/worktree/window 三模块均为纯函数或纯状态机，离线模拟测试通过；真实 Git 临时仓库另行验证（见「真实宿主与真实 Git 验证」）；真实 DSH 宿主与真实独立窗口离线受阻，如实标注。
- 初评口径：通过 / 部分通过 / 失败 / 未验证。模拟测试通过与真实宿主验证分开记录。

## 全量回归

```text
node --test test\fork.test.mjs test\worktree.test.mjs test\window.test.mjs
退出码：0；tests 56，pass 56，fail 0；FORK=PASS、WORKTREE=PASS、WINDOW=PASS 三行标记齐全。
node test-state.mjs
退出码：0（基线未受影响）。
```

测试末尾标记机制：各测试文件用自计失败计数 + `after` 钩子输出 `<NAME>=PASS/FAIL`；已实测（探针）有失败时 `node --test` 退出码为 1，`process.exitCode` 在 `after` 内尚为 `undefined`，故不依赖退出码做标记。

## 04 分叉（suite/fork.js）

### 继承与四种配置情形

- 预期：默认继承源会话模型与 Agent 预设；options 可独立覆盖且不影响源会话；四种情形（刚切换模型、只改模型、只改预设、源配置不可用）分别可测；分叉后实际生效值等于继承值。
- 实测命令：`node --test test\fork.test.mjs`
- 退出码：0
- 结果：16/16 通过，输出 `FORK=PASS`。默认继承 model-X/preset-A 且 `forkedFrom=session-source`；只改模型时 `inheritedModel=model-Y`、预设仍继承、源对象 JSON 快照不变；只改预设时对称成立；刚切换模型（事件 `data.model` 与当前会话模型不同）继承当前模型并在 warnings 说明「上一轮 model-old → 当前 model-new」；源配置不可用时模型与预设均为 null、警告提示手动选择、不伪造。任意选项组合（cutoff+模型+预设+目标工作区+工作树+新窗口）后源会话与源事件 JSON 不变。
- 初评：通过（模拟环境）。
- 遗留风险：真实宿主「下一轮模型选择」字段映射未验证（离线以会话记录 `model` 字段与事件 `data.model` 建模）；刚切换模型的警告文案需主代理确认是否进 UI。

### 历史截止位置

- 预期：指定消息包含在内（`cutoffIncluded=true`），之后的对话不继承（`laterNotInherited` 列出其序号）；指定 seq 不存在时如实说明。
- 实测命令：同上
- 退出码：0
- 结果：`cutoffSeq=1` 时继承 seq 0、1，`laterNotInherited=[2,3]`；`cutoffSeq=3`（末条）全继承；`cutoffSeq=99` 时 `cutoffIncluded=false` 并警告「未找到 seq=99」。
- 初评：通过（模拟环境）。
- 遗留风险：宿主事件 seq 与数组下标的对应关系需在适配层核验（缺失 seq 时按下标兜底，与 model.js parseEvents 口径一致）。

### 新 Git 工作树带入范围

- 预期：默认带入已跟踪文件的已暂存与未暂存修改（可关闭）；未跟踪文件默认不选供逐项勾选；显示对话截止位置、起始提交和实际带入范围；仅切换新会话的工作目录。
- 实测命令：同上
- 退出码：0
- 结果：同文件部分暂存（staged+unstaged）与另一未暂存文件按默认带入；`includeStaged/includeUnstaged=false` 时带入为空并提示仅含基准提交内容；未跟踪候选默认不选，勾选 `b.txt` 后仅带入 `b.txt`，不在候选的勾选项被忽略并警告；`newGitWorktree=true` 简写走默认；summary 含「对话截止: seq=1；起始提交: abc1234；带入范围: …」三项；工作树目录优先作为新会话工作目录，源会话 `workingDirectory` 保持 `D:/proj/src`，`workingDirectoryScope='new-session-only'`。
- 初评：通过（模拟环境）。
- 遗留风险：带入范围为计划描述，真实检出与改动重放由宿主 Git 层执行（真实 Git 验证见下节）；目标目录命名规则（`<wd>-worktrees/<commit>`）为自定约定。

### 原生 fork 预设限制

- 预期：原生 fork 请求不能指定其他预设，且带已开始轮次的历史通常锁定预设；受限时在返回值中明确说明，不偷偷用空会话替代或改动全局默认。
- 实测命令：同上
- 退出码：0
- 结果：源含 user/message（已开始轮次）且请求不同预设时 `presetLocked=true`，`inheritedAgentPreset` 保留请求值 preset-B（不回退），warnings 含「原生 fork 请求不能指定其他预设…锁定预设…不以空会话替代」，`inheritedEvents` 非空；源未开始轮次时 `presetLocked=false`。
- 初评：通过（模拟环境）。
- 遗留风险：「带已开始轮次锁定预设」为任务书描述，真实宿主是否拒绝跨预设 fork 未验证；宿主拒绝时的替代路径（新建会话显式指定预设并复制历史）需集成时落实。

## 05 Git 工作树（suite/worktree.js）

### 创建工作树计划

- 预期：`planWorktreeCreation(session, {baseCommit, includeStaged=true, includeUnstaged=true, untracked=[]})` 给出起始提交、带入范围、未跟踪勾选（默认不选）；不同基准提交冲突有提示；无工作目录阻止。
- 实测命令：`node --test test\worktree.test.mjs`
- 退出码：0
- 结果：21/21 通过，输出 `WORKTREE=PASS`。默认 `baseCommit=HEAD`、已暂存与未暂存均带入、未跟踪候选默认不选、目标目录派生、`switchesWorkingDirectoryOnly=true`；关闭已暂存后仅带未暂存；全部关闭时提示仅含基准提交内容；基准 def5678 与 HEAD abc1234 不同时 `baseDiffersFromHead=true` 并警告重放冲突风险；无工作目录时 `ok=false` 且 `blocked` 含 `no-working-directory`；未跟踪逐项勾选生效。
- 初评：通过（模拟环境）。
- 遗留风险：基准提交祖先关系离线不可判定（无 HEAD 信息时如实警告）；真实重放冲突需宿主 Git 层报告。

### 工作树列表去重

- 预期：`listWorktrees(host)` 每个工作树只列一次，含目录、分支、占用空间、文件变更、关联会话；服务未挂载如实返回。
- 实测命令：同上
- 退出码：0
- 结果：重复 id 记录合并为一条，`duplicatesRemoved=1`，关联会话 s1/s2 合并；主目录 `isMain=true`；空 host 时 `serviceAvailable=false`、`entries=0`、警告含「服务未挂载」。
- 初评：通过（模拟环境）。
- 遗留风险：占用空间字段依赖宿主提供 `sizeBytes`，缺失记 0（不伪造）。

### 清理提案与执行

- 预期：仅在用户单独确认后移除选定的独立检出目录，保留主目录、分支、提交和会话；操作前复核路径与关联；仍有会话使用、可能丢失文件或状态不明时阻止并提示原因；不得强制删除；比较源和目标暂存区与工作目录差异；检查原分支未动；失败报告实际路径与残留分支，不回退到原目录执行，不自动清理用户改动。
- 实测命令：同上
- 退出码：0
- 结果：阻止条件全部命中——主目录 `main-directory`、运行中会话 `in-use`、未提交/未跟踪文件 `possible-file-loss`、状态 unknown `unknown-status`、会话清单缺失 `association-unverified`；`force=true` 被忽略且不覆盖阻止原因（移除调用 0 次）；未确认时 `awaiting-confirmation` 零移除；确认后仅移除工作树目录且 `kept=['branch','commits','sessions']`；原分支被移动时 `branch-changed` 阻止、未动时 `originalBranchUnchanged=true`；源与目标暂存区差异不一致时 `diff-diverged` 阻止并报告 `onlyTarget`；移除失败时结果含实际路径 `D:/repo-wt/fail` 与残留分支 `fail-branch`、`fallbackToMain=false`、移除调用不含主目录 `D:/repo`、`autoCleanedUserChanges=false`；提案后路径复核失败或会话转为运行时执行被阻止（复核在移除前发生）；服务未挂载时全部按状态不明阻止；`preserveUserChanges=true` 的改动不自动清理并提示。
- 初评：通过（模拟环境）。
- 遗留风险：「可能丢失文件」按记录的文件变更判定，真实宿主需在移除前核对工作区实际状态；部分成功（多条中一条失败）如实报告，宿主不能整批回滚时以 `results` 逐项呈现。

## 06 多窗口协调（suite/window.js）

- 预期：两个窗口共用同一授权后端，各自保存选中会话和草稿；验证同会话同步、断线重连、审批仅处理一次、关闭副窗不终止任务；未具备合法审批权限时明确提示。
- 实测命令：`node --test test\window.test.mjs`
- 退出码：0
- 结果：19/19 通过，输出 `WINDOW=PASS`。同后端同授权时 `sharedBackend=true` 无警告；后端不一致或未授权时警告；两窗各自保存选中会话与草稿互不覆盖；同会话选中发出 `session-synced`（含两窗 id）；副窗选择会话不改主窗选中（主窗不被抢切），关闭副窗后主窗选中不变；断线 `online=false` 且选中/草稿保留，重连恢复；审批首次提交成功、重复提交 `already-processed` 并提示「仅处理一次」；无审批权限窗口提交返回 `no-permission` 且提示「未具备合法审批权限」、审批未被消耗；断线时审批 `disconnected` 不处理、重连后可提交；关闭副窗后其名下任务 `running=true` 并发出 `task-continued`。
- 初评：通过（模拟环境）。
- 遗留风险：授权后端为描述符建模（`backend`/`backendAuthorized`），真实 DSH 授权客户端接口的握手与凭据不复制原则需集成时核验。

### 轻量窗口组件生命周期

- 预期：冷启动；只使用主窗时组件不运行；首次打开副窗才启动；连续打开两个副窗分别移动/最小化/恢复/关闭；末个副窗关闭后释放组件；重新打开可恢复连接。
- 实测命令：同上
- 退出码：0
- 结果：初始 `status=idle`、`instances=0`、零事件；打开首个副窗才 `component-started`；两副窗 `instances=2`，分别移动/最小化/恢复/关闭各记录对应事件（各 2 次）；末个关闭后 `status=released`、`instances=0` 并发出 `component-released`；重新打开 `component-restarted` + `reconnected` 恢复连接。
- 初评：通过（模拟环境）。
- 遗留风险：真实 OS 窗口移动/最小化/恢复由桌面壳执行（任务书 01：桌面壳单实例限制），组件进程管理离线仅状态机验证。

### 组件故障降级与修复入口

- 预期：组件缺失/版本不匹配/启动失败时保留主窗口及会话管理功能并给出修复入口。
- 实测命令：同上
- 退出码：0
- 结果：缺失→`status=missing`、`degraded=true`、修复入口 `reinstall-component`，主窗会话选择与草稿仍可用，副窗降级打开并发出 `component-unavailable`，修复后恢复（有副窗→`running`，无副窗→`idle`）；版本不匹配记录 `expected=0.1.0/actual=0.9.0` 并给 `update-component` 入口；启动失败记录消息并给 `retry-start` 入口；初始描述 `available:false` 即处于 missing 降级态。
- 初评：通过（模拟环境）。
- 遗留风险：修复入口为状态机事件，真实安装/升级/重试流程需与插件同包安装能力绑定（任务书「尽量与插件同包安装、升级和回退」未验证）。

### 布局与任务

- 预期：主窗不被抢切会话；切换布局不丢草稿；不重启执行中的任务。
- 实测命令：同上
- 退出码：0
- 结果：切换布局后 `layout=compact`、草稿保留、任务 `startedAt` 不变、`restarts=0`、`running=true`；重连同样不重启任务。
- 初评：通过（模拟环境）。
- 遗留风险：真实任务重启与否需宿主任务接口核验。

## 真实宿主与真实 Git 验证（与模拟分开）

### 真实 Git 临时仓库（通过）

- 预期：用临时仓库验证同文件部分暂存、未跟踪文件勾选与排除、关闭带入、不同基准提交冲突，以及真实独立检出与原分支未动。
- 实测命令：`node --test test\worktree.test.mjs`（含真实 Git 用例，git 2.54.0.windows.1）
- 退出码：0
- 结果：临时仓库中 `notes.md` 先部分暂存再进一步修改，`git status --porcelain` 解析为 staged+unstaged 双真（MM），与计划带入一致；两个未跟踪文件进入候选且默认不选；`git worktree add <dir> -b fork-test-branch <head>` 创建真实独立检出，`worktree list` 含新检出；源目录 `git branch --show-current` 仍为 `main`（原分支未动），源目录暂存/未暂存状态保留；不同基准提交（deadbeef）触发 `baseDiffersFromHead` 提示。清理：`worktree remove --force` + `branch -D` + 删除临时目录。
- 初评：通过（真实 Git CLI，非真实 DSH 宿主）。
- 遗留风险：git 输出路径大小写规范化（`OpenAI.Codex` 与 `openai.codex`）曾导致断言失败，已改为大小写不敏感比较；真实 DSH 宿主的工作树服务接口适配未验证。

### 真实 DSH 宿主分叉（受阻/未验证）

- 预期：真实宿主上验证分叉后实际生效模型、原生 fork 预设锁定行为、`ctx.workingDirectory.set` 与重开生效目录。
- 实测：离线无真实 DSH 宿主（阶段 01 的宿主接口验证不在本子代理范围），planFork 仅消费普通数据。
- 初评：未验证（受阻于离线环境）。恢复条件：主代理分配真实/隔离 DSH Host 后复测。

### 真实独立窗口与完整工作区（受阻/部分通过）

- 预期：独立系统窗口、跨屏、完整工作区展开、真实授权后端握手。
- 实测：window.js 为纯状态机，坐标化事件与生命周期均已模拟通过；未打开真实 OS 窗口，未验证桌面壳单实例限制下 `window.open` 是否进入浏览器（任务书 06/接入提案所述风险）。
- 初评：部分通过（状态机层面）/ 受阻（真实窗口层面）。恢复条件：阶段 01 宿主窗口接口验证结果出来后联调。

## 修复记录（实现→测试→修复）

1. `worktree.test.mjs` 首轮 20/21：真实 Git 用例的 `worktree list` 路径断言因 git 输出大小写规范化失败（退出码 1）。修复：断言改为小写比较。复测 21/21，退出码 0。
2. `window.js` `openSideWindow` 降级分支不可达（`component-unavailable` 不发出）。修复：重排为 running / idle|released / 其他三分支。复测 19/19，退出码 0。
3. `proposeCleanup` 初版缺状态判定。实现期补入：非 clean/dirty 一律 `unknown-status` 阻止（任务书「无法查明状态时阻止清理」），测试覆盖。

## 遗留风险汇总与下一步

- 三模块均为数据层纯函数/状态机：宿主适配层（真实 DSH 服务、真实窗口、真实授权后端）需主代理在阶段 01 接口基础上接入复测。
- `planFork` 的 `newSession.id` 为 `fork-of-<sourceId>` 约定，真实宿主可能重分配 ID，适配层需确认。
- 工作树目录命名、`preserveUserChanges` 语义、审批权限建模为自定约定，需主代理合并时确认一致性。
- 下一步：交回主代理复核合并；阶段 07 全量回归时重跑本目录三个测试文件；真实宿主项待 Host 分配后补测。
