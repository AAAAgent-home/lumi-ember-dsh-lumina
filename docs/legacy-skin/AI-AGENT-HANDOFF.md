> 旧皮肤交接记录。本文保留历史约束和命令背景。当前开发与交付见[仓库导航](../../WORKSPACE.md)。

# Lumina 时装版 DSH · AI agent 交接与设计复查

复查日期为 2026-12-03。本文供首次接手的 agent 了解项目、核对交付状态，并准备下一轮修改。

## 项目是什么

「流眄 / LuminaEmber · 琥珀回路」是 DeepSeek Harness（DSH）的本地时装插件，包名为 `@local/dsh-client-ui-skin-lumina-amber`，bundle ID 为 `ui-skin-lumina-amber`。它给原生聊天工作台增加银灰与琥珀配色、玻璃阅读衬底、角色陪伴、衣装和背景切换、启动片头，以及归档查看与维护入口。消息、模型和会话仍由 DSH 宿主管理。

当前开发入口是本目录 `13-流眄DSH-skin`。邻近的 `Lumina-DSH-0.2.2-Compat` 保存 0.6.2 皮肤与独立片头 0.2.2 的适配交付，`Lumina-GUI-redesign` 保存前期 0.8 宿主验证材料。角色原案、建模及常驻服务有各自的工程入口。 [插件说明](../../README.md) · [旧版兼容交付]（旧工程外部引用，历史相对路径 ../Lumina-DSH-0.2.2-Compat/docs/records/验收与交付说明.md）

## 已经做了什么

| 功能 | 当前源码行为 |
| --- | --- |
| 原生集成 | 从「插件」挂载或卸载整个 bundle。从「设置 → 流眄」启停皮肤外观、打开居中的全局设置。停用外观后原生设置仍提供重新启用入口。早期的右下角启停与设置浮条已经移除。 [设置注册与清理](../../lib/client-base.js) |
| 阅读与布局 | 支持跟随 DSH、银白日间、墨灰夜间，提供沉浸观测室、专注工作台和紧凑维护台布局。会话支持实底、渐变、轻雾阅读底。装饰层位于原生内容之下，宽窗空白会话可显示独立立绘，窄窗或右栏全屏让位给操作内容。 [分层样式](../../assets/refinements.css) · [0.8 样式](../../assets/redesign.css) |
| 角色与会话外观 | 常服、外勤联动角色与场景，支持对当前会话覆盖外观或恢复继承。侧栏小流眄有精神底态与运算演出两套状态，可预览九种组合。状态优先用宿主会话、模型和思考档位信号，缺失时回退到可观察的忙闲或未知。缺少会话身份时，覆盖控件不可写入。 [会话外观](../../lib/runtime.js) · [信号适配](../../lib/signals.js) · [状态规则](../../lib/state.js) |
| 背景、片头与声音 | 背景提供观测室、全幅与回路的静态画面，动态壁纸目前使用静态封面。角色微动画可切静态。片头并入皮肤包，可预览、停止、选择标准或 Remotion 版本，自启动默认关闭。音乐可导入本地 IndexedDB，支持手动播放、进度、音量和单曲循环。打字音效默认关闭，实际试听待验收。 [媒体运行](../../lib/runtime.js) · [片头](../../lib/boot.js) · [全局设置](../../lib/standalone.js) |
| 归档和恢复 | 先走 DSH 原生会话操作完成归档，再进侧栏「归档与删除」。可分页读用户与助手原文、按需预览图像附件、恢复可用会话。音频与其他附件当前显示类型。正文和图像读取使用受宿主连接权限控制的接口。 [界面与路由](../../lib/client-base.js) · [归档实现](../../lib/archive-v2.js) |
| 永久删除 | 审阅正文和二次确认只生成离线维护请求。宿主退出后由 Python 工具再校验归档状态及正文 SHA-256，随后暂存正文、更新索引并回读验证，索引写入失败时回滚。共享附件保留。 [使用说明](../../README.md) · [离线维护工具](../../tools/archive-maintenance.py) |

版本脉络为 0.6.x 形成角色、衣装、状态和旧宿主兼容方案，0.7 把独立片头并入时装包，0.8 加入独立全局设置、玻璃阅读和可审阅的归档维护。当前工作区的 `0.8.0-dev.2` 又将启停入口迁到原生设置。 [变更记录](../../CHANGELOG.md) · [0.8 验收记录](ACCEPTANCE_V08.md)

## 当前版本与证据

- **工作区**在 `feat/lumina-standalone-08`，复查起点为 `5e1b75b`，`package.json` 声明版本 `0.8.0-dev.2`。原生设置迁移、生成物及测试等已有工作区改动，另有旧素材删除记录。仓库当前没有 Git 远端。 [包定义](../../package.json)
- **本机桌面**安装版本为 **DSH 0.2.2-rc.5**。desktop profile 的依赖和 junction 均仍指向 `E:\projects\novaiel\13-流眄DSH-skin`，该目标的 `package.json` 只读核验失败。当前可读源码在 `D:\projects\novaiel\13-流眄DSH-skin`。复查时无 DSH 运行进程，当前真实桌面加载与最终视觉验收待复验。
- **本轮自动验证**中，生成物一致性、10 个 Node 脚本与 Python 离线维护脚本全过。用当前源码在临时 Chrome 合成会话中复跑，明暗各 16 项基本交互、20 项重复启停和卸载检查、21 项合成静音 WAV 检查通过。375 px 明暗设置弹窗自身在视口内，内部无横向溢出。夹具使用固定宽度的模拟侧栏，375 px 背景页面的横向溢出需要与真实 DSH 的窄窗行为分开判断。 [浏览器夹具](../../tools/browser-test.cjs) · [原生设置测试](../../test/skin/test-settings.mjs)
- **历史实机**已有隔离 Web 和桌面验收，包含归档读取、设置启停、合成模型发送与取消。30 分钟实机交互数据属于早期 0.8 验证。README 的 `v08-*` 预览仍拍到了旧右下浮条，更早的宿主截图还有独立片头入口，可用于对照视觉基线。 [历史验收](ACCEPTANCE_V08.md) · [宿主日间](preview/real-host-light-final.png) · [宿主夜间](preview/real-host-dark-final.png) · [宿主窄窗](preview/real-host-390.png)

## 设计复查与下一轮顺序

现有界面由 DSH 的组件和设置插槽、插件的原生 DOM 及 CSS 组成。原生设置分区由宿主 React 渲染，自定义弹窗由插件挂载。配色依赖 `--lumina-*` 语义变量和 DSH 的 `--dsw-alias-*` 变量，明暗共用布局。宽窗日间的角色以淡背景衬托输入区，夜间阅读与输入仍有足够独立的表面；窄窗的工作区优先让给输入和导航。延续「正文和输入优先、导航清楚、角色退在侧后方」的层级。

| 顺序 | 复查发现 | 下一轮可交付 |
| --- | --- | --- |
| 1. 建立真实宿主基线 | 当前 profile 路径指向不可读的旧工作区。仅凭历史真实宿主图或今天的合成夹具，无法判断生产桌面今天的视觉和加载状态。 | 先在隔离 DSH profile 挂载 `D:` 盘源码，记录包路径、宿主版本、空白会话、长会话、全局设置和窄窗明暗截图。桌面 profile 重新指向哪份源码作为部署决策记录。 |
| 2. 重新组织外观设置 | 1280 和 375 px 实拍里，玻璃填充、模糊、粒子、配色、衣装和片头版本在同一长表单中依次出现。窄窗时标签与滑杆、数值争用宽度，换行尤其明显。当前表单也未消费控件定义里的 `visibleWhen` 条件。 | 首屏优先放配色、衣装、布局及简洁模式。把阅读与玻璃、陪伴与背景、片头与声音各自归组。窄窗将长标签与滑杆上下排布，同一行保留数值和滑杆。同步检查 Esc、Tab 和关闭后的焦点返回。 [表单生成](../../lib/standalone.js) · [控件定义](../../lib/client-base.js) |
| 3. 对齐会话阅读与素材反馈 | 全局玻璃变量和会话阅读底都影响衬底，三档在长正文、代码块和右栏压力下的实际观感待测。「观测室微动」现在对应静态封面。 | 先验证全局滑杆和会话读底的组合，再收敛相近样式。按明暗、三种阅读底及右栏最大化做同文对照，测正文、链接、行内代码和次要文字的实际对比度。将当前静态场景的选项文案与实际效果对齐。 [阅读规则](../../assets/refinements.css) · [场景运行](../../lib/runtime.js) |
| 4. 优化窄窗与角色占位 | 夸张堆叠的场景、独立立绘和侧栏角色会争夺注意力，当前宽度和全屏规则已限制常驻立绘。侧栏折叠后，归档入口随侧栏内容隐藏。 | 用空白会话、长会话、窄栏和右工具栏四种实际状态核对占位，补验紧凑态如何到达归档。界面与交互通过后，再决定是否更新人物、背景和动效素材。 [现有占位规则](../../assets/redesign.css) · [折叠规则](../../assets/refinements.css) |

涉及换装和媒体时，以已有角色依据为准。成年流眄采用柔和脸部轮廓、直顺为主的银灰长发、浅琥珀眼和眉上小视窗。常服沿用灰绿外搭、透袖和琥珀扣，外勤沿用短夹克、长裤和低马尾。发间细透明线缆大多藏在发束内，普通背景保持克制，超频只在角色演出层表达。粗管、发光环及串珠线是已否决的方向。 [皮肤设计约束](../../AUTHORITATIVE_DESIGN.md) · [角色原案档案]（旧工程外部引用，历史相对路径 ../12-实验-Lumina现实凝结点/形象设计/20261130-流眄原案设计交接-v1.md）

## 接手入口与验证

1. 在本目录运行 `git status --short --branch` 识别已有改动。先看 [README](../../README.md)、[角色约束](../../AUTHORITATIVE_DESIGN.md) 和 [开发验收](ACCEPTANCE_V08.md)。`ROADMAP.md` 与 `IMPLEMENTATION.md` 是早期记录，版本、媒体状态与现行入口以现有源码和本次验证为准。
2. 设置入口、启停和挂载改 [client-base.js](../../lib/client-base.js)，全局设置界面改 [standalone.js](../../lib/standalone.js)，会话外观改 [runtime.js](../../lib/runtime.js)。样式按 [base-skin.css](../../assets/base-skin.css)、[dynamic.css](../../assets/dynamic.css)、[refinements.css](../../assets/refinements.css)、[redesign.css](../../assets/redesign.css) 拼接。修改源文件后执行 `python build.py` 重建 `lib/client.js` 和 `assets/skin.css`。 [构建脚本](../../build.py)
3. 资源白名单、宿主注册和归档接口从 [index.js](../../lib/index.js) 进入，离线维护用合成目录验证。修改素材时同时核对资源映射、`package.json` 的发布清单及来源记录。 [资源处理](../../lib/resource.js) · [素材来源](PROVENANCE.json) · [动效来源](PROVENANCE_DYNAMIC.json)
4. 依次对比 1280 px 桌面、375–390 px 窄窗和高 DPI 的实际 DSH。至少覆盖原生设置启停、全局与当前会话继承、亮暗切换、长文和代码、右栏最大化、低动态模式、归档分页与图片。音频试听和角色动效连续观感由人验收。发送、取消和删除类回归用合成会话。

下面的命令在本目录运行。复跑浏览器夹具时，可将 `tools/browser-test.cjs` 复制进临时目录后用源码根路径作第一个参数，按需选 `normal`、`stress` 或 `media`，避免覆盖原 QA 文件。夹具默认调用 Windows Edge，本次从临时副本调用 Chrome。

```powershell
python -B build.py --check
if ($LASTEXITCODE -ne 0) { throw '需要重新生成客户端或样式' }
$skinTests = @(
    'test-settings.mjs', 'test-skin.mjs', 'test-boot.mjs',
    'test-archive-images.mjs', 'test-state.mjs', 'test-signals.mjs',
    'test-dynamics.mjs', 'test-layers.mjs', 'test-reading.mjs', 'test-compact.mjs'
)
foreach ($skinTest in $skinTests) {
    node (Join-Path 'test/skin' $skinTest)
    if ($LASTEXITCODE -ne 0) { throw "测试失败：$skinTest" }
}
python -B test/skin/test-maintenance.py
if ($LASTEXITCODE -ne 0) { throw '离线维护测试失败' }
```
