# ASTRA 第二轮开发任务书｜把流眄套件接入 DSH Desktop

你是本轮主执行者。工作目录 D:\projects\DSH-plugin。沿用一个 Goal，先读本文件和《流眄DSH插件-自主接续任务书.md》，再读 DELIVERY.md、SELF_REVIEW.md、CODEX_REVIEW.md、MANUAL_TEST.md 和源码。原任务书定义产品需求，本文件定义本轮优先级。上轮 complete 仅代表该会话结束。以用户在隔离 DSH Desktop 里实际能操作的结果为准。不要重做已有纯逻辑，也不要只改报告和测试。

## 接手前的独立核查

- 上轮会话 01a2bf27-35ef-7313-a878-59bd67b86b73。保留 dist/dsh-plugin-candidate-0.8.0-dev.2-20261229.zip，SHA-256 为 A2AF64999397E463E5CCA3BFE821D6701E490DE1BBB8BD64E981EF53C933AE00。保留原报告，新证据放 evidence/ASTRA/。先拍工作区快照，保留用户改动，不能用旧包整体覆盖。
- package.json 导出 lib/index.js 与 lib/client.js，files 未列 suite，lib、build.py 和 cordis.patch.yml 未发现对 createSuite 或 suite/ 的引用。peerDependencies 对 DSH 的范围上限为 <0.4.0-0，先核验实际版本与 API。ZIP 内有源码无法证明插件加载了它。
- suite/host-adapter.js 主要为文件读取，test/host-integration.test.mjs 使用 createMockHost。suite/host.js 的 forkSession 返回 planFork，windows 返回状态协调对象。已有基础逻辑和旧皮肤可以复用。不要把视图对象、命令计划或测试替身算作实际窗口和实际操作。
- 核查时仅为子进程设置独立 DSH_HOME，使用 Miniconda Python。默认 TEMP 在 C:\Users\LUMI-E~1 下，node tools/regression.mjs 得 14/15，套件 147/148。test/worktree.test.mjs:499 对 git worktree list 做字符串包含比较。TEMP、TMP 改为同一目录的完整用户名长路径后回归 15/15，切换到项目长路径时套件 148/148。修复短路径与规范路径比较，按真实路径解析记录，保留两个环境的测试。不要改系统变量或全局 Git 设置。test/host-adapter.test.mjs:94 缺省会探测个人目录，改为只读合成夹具或明确指定的隔离目录。

## 先修删除安全，再开放写操作

以下命令仅在内存中模拟，绝不能换成真实 Host。先跑出失败并固化为测试。

```powershell
node --input-type=module -e "import {createSuite} from './suite/host.js';let s=createSuite({record:id=>({id,running:true}),sessions:{isLive:()=>true},deleteSessions:ids=>ids}); console.log(s.precheck(['X']),await s.executeDelete(['X'],{confirm:async()=>true}));"
node --input-type=module -e "import {executeBatchDelete} from './suite/delete.js';let n=0; console.log(await executeBatchDelete({record:id=>({id,running:false}),deleteSessions:()=>++n},['mock']));"
```

第一例实测 canDelete=true、count=0，随后对空数组调用一次并返回 deleted。suite/host.js 把 collectDeleteTargets 的整份对象传给只接受数组的预检和执行函数。第二例实测没有 confirm 回调仍调用一次。修复两层，不能只取 .targets 后丢掉 missingIds、readFailedIds 等错误。空目标、未知活动状态、范围变化、未明确确认、缺失记录、运行中任一情况都必须零删除。统一检查 record.running 和 sessions.isLive，覆盖子代理和侧对话，普通分叉不连带。确认前后重新核对完整目标集合，执行前再次检查。宿主不能保证安全就禁用该动作并说明原因。禁止自动停止任务或自动续删。

从统一入口和实际菜单分别测。验证原任务书 A/B/C 用例、用户取消、缺失确认、运行状态冲突、确认后新增或移除关联、部分失败及空数组。对成功路径断言实际收到的确切 ID、调用次数、删除后的清单和未受影响的会话。宿主逐组处理时核实级联语义，不重复删子项，失败立即停止并核对结果。仅用隔离合成数据。

## 三人协作与顺序

主代理独占 Goal、公共入口、接口契约、合并、进度和构建。先确认可用的 NAS 并发与子代理工具，能用则派三个子代理。每人一次一张卡，各用独立副本、配置、测试数据、端口与证据目录，不并写同一文件。接口变动先退回协调。能力不足则排队或串行，记录实际情况，不配置新服务。每张卡结束交差异、复现步骤和证据，主代理复核后自动接下一项。重启先核对进行中任务。

1. 主代理先验证隔离环境、版本、插件注册、客户端与服务端边界、打包白名单和可回退安装。先做最小贯通验证，从实际加载的候选包打开管理器，显示由独立 Host 提供的合成会话，搜索并打开指定记录。确认新模块确实运行，界面能卸载并重新注册。不要把 Node 文件系统依赖直接引入浏览器。保留构建源与生成物一致。失败记录首个具体阻塞，继续无依赖任务。
2. A 负责删除安全、数据适配、搜索、分类持久化、归档恢复、移动和工作目录切换。先完成前述安全测试，写接口需逐项验证实际效果和重启回读。保留服务级工作树策略，不能暗改共享设置。
3. B 负责实际管理器、侧栏、右键二级菜单、设置和可编辑预设。按原任务书实现父子项目、单分区多标签、全文及可选工具搜索、归档图文预览、复制到剪贴板和批量流程。点击非当前行也必须操作正确对象。关闭皮肤与桌宠后管理器仍能使用。保存自定义预设后重启验证，重复切换检查重复菜单、监听泄漏和草稿丢失。
4. C 负责真正执行分叉、Git 工作树和独立窗口。分叉要拿到新会话 ID，核对历史截止点、模型和 Agent 预设。用临时 Git 仓库检查目标检出的暂存内容、未暂存内容、选中的未跟踪文件及源仓库保持不变。现有测试仅创建检出并检查源状态。归档默认保留工作树，清理单独确认。多窗口优先公开插件接口，必要时使用同包按需轻量组件。验证同授权 Host、独立导航、草稿、审批去重、关闭副窗后继续运行。禁止复制凭据、改官方程序、用浏览器标签冒充系统窗口。
5. 主代理逐项合并，再从新版本安装包解压到干净隔离环境复验。对照原任务书逐行填写“纯逻辑／实际接入／隔离宿主实测／阻塞原因／证据路径”。不能把尚未接入的工作留给用户点击验收。未能运行 Windows Desktop 时提供可复现的隔离启动步骤、缺少的接口或权限及原始错误，继续其他可做项。

## 边界与交付

不修改旧工程、日常安装、用户真实会话、索引、配置或工作树。不重启用户 DSH，不做历史清理，不发布上传，不开发智能交接。真实宿主仅指单独隔离的测试实例。不要用用户日常目录作为默认数据源。任何隔离失效立即停止相关操作。

在 evidence/ASTRA/ 留下进度、初评、复现日志、截图或界面操作证据、用户实操清单及 Codex 复核入口。新候选另命名并记录校验值、安装与回退步骤。每项标注通过、部分通过、失败或未验证。关键能力受阻就明确报告 blocked 和继续条件，不能仅凭绿测宣布交付。最后由用户实操、Codex 独立复核。不要替任何一方签署。
