# 流眄项目导航

第一次接手请先读[本轮交付](DELIVERY.md)。要给别人安装，选 [dist](dist/) 中交付记录指定的完整 ZIP。对方只需要解压这一份。

## 从目标找文件

| 要做什么 | 从哪里开始 |
| --- | --- |
| 核对候选、版本、校验值与已知问题 | [交付说明](DELIVERY.md) · [变更记录](CHANGELOG.md) |
| 安装、排查、禁用或退回旧版 | [使用说明](README.md) |
| 自己操作并保存结果 | [可离线填写的试用清单](MANUAL_TEST.html) · [Markdown 原稿](MANUAL_TEST.md) |
| 查本轮做过什么 | [开发进度](PROGRESS.md) · [开发者自评](SELF_REVIEW.md) |
| 独立技术复核 | [Beta 复核](docs/verification/0.0.1-beta.md) · [本机 Beta 实测图册](evidence/Beta/index.html) · [上轮复核入口](CODEX_REVIEW.md) · [上轮实测图册](evidence/R3/MAIN/index.html) · [原版签名程序复核](docs/verification/Windows-隔离复核.md) |
| 对照原需求 | [二轮接续](ASTRA-流眄二轮接续.md) · [产品任务书](流眄DSH插件-自主接续任务书.md) · [视觉追加](ASTRA-流眄视觉追加任务.md) |
| 看上一版当时的结论 | [0.0.1-alpha 开发与交付档案](docs/history/0.0.1-alpha/) · [早期皮肤资料](docs/legacy-skin/README.md) |

## 源码与构建

| 位置 | 维护内容 |
| --- | --- |
| [package.json](package.json) · [cordis.patch.yml](cordis.patch.yml) · [skin.json](skin.json) | 包版本、宿主版本、插件声明、发布白名单和皮肤元数据 |
| [lib/index.js](lib/index.js) · [suite/server.js](suite/server.js) | 宿主注册、固定资源、命令分发和提交前复核 |
| [suite](suite/) | 数据适配、分类、搜索、删除、移动、分叉、Git、Windows 窗口组件与 WebView2 运行依赖 |
| [lib](lib/) | 主窗交互。入口源文件为 [client-base.js](lib/client-base.js) 和 [suite-client.js](lib/suite-client.js)。外观设置在 [standalone.js](lib/standalone.js)，动态切换在 [runtime.js](lib/runtime.js) |
| [assets](assets/) | 运行时图像、视频、字体样式、窗口页面与图标。副窗页面从 [workspace-source.html](assets/workspace-source.html) 和 [workspace.js](assets/workspace.js) 开始 |
| [test](test/) · [test/skin](test/skin/) | 套件回归、浏览器交互、宿主探针和历史皮肤回归。所有写入场景只使用隔离样本 |
| [tools](tools/) · [tools/lab](tools/lab/) | 发布校验、可重复构建、隔离宿主启动、虚构数据和清理校验。`archive-maintenance.py` 是历史维护工具，日常构建无需调用 |
| [tools/share](tools/share/) · [tools/motion](tools/motion/) | 分享包内的安装及卸载助手、试用清单模板、离线动效构建 |
| [visual-lab](visual-lab/) | 插画底稿、分层工程和视频制作材料。静景原始清单在 [Still-r01](visual-lab/Still-r01/README.md)。运行包只取已核准的成品 |

`python build.py` 生成 `lib/client.js`、`lib/media.js`、`assets/skin.css`、`assets/suite.css` 和副窗 HTML/CSS。修改对应源文件后重建，再运行 `python build.py --check`。修改人工清单后运行 `python tools/checklist.py`。动效原始曲线变化时运行 `node tools/motion/build.mjs`。

从仓库根运行 `node tools/regression.mjs` 做源码与单元回归。图形界面、实际窗口和安装验证需要另外运行，见[独立审核材料](CODEX_REVIEW.md)。正式候选由 `python tools/release.py` 写入 `dist/`。中途试包用唯一的 `--trial` 名称，正式冻结后用 `python tools/reproduce.py` 和一个新目录名从 Git 重建并比较。

## 本机材料

下表中的大文件、实测截图和临时目录在本机保留。只拉取源码的设备需要另行准备运行环境。对外分享请勿包括这些目录。

| 位置 | 内容 |
| --- | --- |
| [evidence/Beta](evidence/Beta/) | Beta 实测包的独立复核摘要、全量及定向回归记录。工具 check-installed.py 和 review-tour.py 仍只用于 0.0.1-alpha.1 留存材料。 |
| [evidence/R3/MAIN](evidence/R3/MAIN/) | 主线接手快照、合并摘要、启动时序、安装后窗口实测、目录迁移校验和本轮索引 |
| [evidence/R3/A](evidence/R3/A/) · [B](evidence/R3/B/) · [C](evidence/R3/C/) | 关联删除、衣装与壁纸、窗口组件各自的复测原始记录 |
| [evidence/ASTRA/MAIN](evidence/ASTRA/MAIN/R3.md) | 公共验证工具固定输出。按标签查找，`release-` 对应包清单，`bundle-` 对应安装，`retired-` 对应隔离数据退役 |
| `.astra/runtime` · `.astra/desktop` · `.astra/electron` | 隔离宿主副本、打包应用对照及 Electron 开发壳。个人安装目录不在项目内 |
| `.astra/r3` · `.astra/main` | 本轮独立源码副本、进入时基线和开发工具专用目录 |
| `.astra/packs/<标签>` · `.astra/repro-*` | 试装与复现中间物。`final-0-0-1-beta` 是本轮正式候选的解压副本。中途试包即使文件名相同，内容也可能不同，按摘要区分 |
| `.astra/pack-final` · `.astra/package-trial` | 历史固定位置。前者仍被旧隔离配置的依赖清单引用，保留原址，禁止用它覆盖本轮候选 |
| `.astra/windows-sandbox/<标签>` | 按需建立的开发者离线验证输入，含已签名的 DSH 应用副本，仅供本机复核，不对外分发 |
| `.astra/archive/r3/audit` | 仅保存本轮批次 08–13 的 12 份核对清单。逐个验证摘要和清理结果后归位，见[清单移交](evidence/R3/MAIN/layout-closed.json) |
| `.astra/archive/r2` | 上轮独立对照、退役清单、临时探针和零字节工具标志，分为 `comparison`、`audit`、`diagnostics`、`markers` |
| `.astra/A`、`B`、`C`、`V`、`visual`、`h3` | 上轮独立工作副本与视觉资料，保留原路径和访问权限 |

历史记录里的路径按记录日期理解。旧皮肤文件的实体迁移逐项见 [layout-inventory.json](evidence/R3/MAIN/layout-inventory.json)，旧对照材料的迁移和校验值见 [layout-cache.json](evidence/R3/MAIN/layout-cache.json)。试装包实体归位和引用核对见 [layout-packages.json](evidence/R3/MAIN/layout-packages.json)。没有使用快捷方式。
