# 流眄综合套件开发进度

> 当前版本见 [0.0.1-beta 交付说明](DELIVERY.md)和 [Beta 独立复核](docs/verification/0.0.1-beta.md)。下文保留 0.0.1-alpha.1 的开发与复核记录。

2026-12-30 · Windows 0.0.1-alpha.1。产品源码冻结在 `d9f053c`。后续复核工具、记录和截图均与该候选分开保存。[本机清单](evidence/ASTRA/MAIN/release-final-0-0-1-alpha-1/manifest.json)给出当时 ZIP 及校验值，[上一候选](docs/history/0.0.1-alpha/README.md)留作对照。

## 接续与归并

接手 `main 2fe31e1` 时仅 `lib/runtime.js` 有未提交修改。[快照](evidence/R3/MAIN/initial.json)保留文件摘要，已续接卡片直达全局外观的修改。A3、B3、C3 在各自副本完成关联安全、外观和原生窗口工作，主线按文件合并、联调并统一生成客户端。已有视觉原画、四张动态背景、八张静景、H3 片头和旧 ZIP 留存，不重复出图或替换。上一轮工程与检查记录见[历史进度](docs/history/0.0.1-alpha/PROGRESS.md)。

## 已安装候选与旧包对照

下表的 Desktop 操作发生在 0.4.0-rc.1 隔离开发壳。安装助手与官方 CLI 使用项目内的 DSH 副本，各自基于独立临时目录。运行中确实创建 Windows 顶层窗口、读取 UI Automation 并操作 DSH。未完成原版签名程序的正常桌面环境验收。

| 项目 | 复现与修改 | 已核实的结果 |
| --- | --- | --- |
| 连续开窗 | [旧包快速按键](evidence/R3/MAIN/alpha-burst/report.json)在 120 毫秒间隔下仅出现一窗。[依次操作](evidence/R3/MAIN/alpha-serial/report.json)成功，但窗口起点完全相同。修正并发入口、初始位置、就绪检查与诊断 | [快速按键](evidence/R3/MAIN/final-burst/report.json)得到两个 PID。[窗口管理、两次快捷键和副窗新建](evidence/R3/MAIN/final-views/report.json)得到四个不同句柄、四处起点，逐一关闭和重开通过 |
| 发送与草稿 | 检查主窗新开、非当前行右键、侧栏收放、切会话、轻量窗和重开 | [同一配置的三个回合](evidence/R3/MAIN/final-journey/report.json)通过 DSH 自带 Messages 连接到本地固定流式回复，主窗草稿保留。未调用真实外部模型 |
| 关闭回收 | [C3 复现](evidence/R3/C/retire/C3-2.md)发现提前上报关闭和标志先被删两个问题。改为区分退出中与释放完成，核对组归属 | [快速关闭](evidence/R3/MAIN/final-quick-close/report.json)和实窗组均检查了结束后的私有目录残留。若其他进程持有文件或归属不明，保留目录 |
| 关联删除 | 旧逻辑将已加载等同运行。区分任务、挂接、窗口、索引冲突，复核父级、租约、修订、来源与归档状态 | [范围变化](evidence/ASTRA/MAIN/delete-scope-r3-audit/report.json)和[空闲占用](evidence/ASTRA/MAIN/delete-held-r3-audit/report.json)停下。[关联组、取消、批量、归档直接删除](evidence/ASTRA/MAIN/delete-family-r3-audit/report.json)及[重启后复查](evidence/ASTRA/MAIN/delete-familycold-r3-audit/report.json)验证 3 + 4 + 1 条合成记录，留存普通分叉与无关记录。这组使用合成数据插件 |
| 衣装与外观 | 统一侧栏、紧凑栏和副窗的入口。显示当前范围、继承、预览及保存反馈。切明暗时文字和背景同步更新 | [初次切换](evidence/R3/MAIN/final-seed/report.json)、[重拍画面](evidence/R3/MAIN/final-looks/report.json)、[重启恢复](evidence/R3/MAIN/final-restore/report.json)、[紧凑入口](evidence/R3/MAIN/final-rail/report.json)、[副窗与窄窗](evidence/R3/MAIN/final-remote/report.json)、[标题栏采样](evidence/R3/MAIN/final-theme/caption.json) |
| 壁纸重启 | 启动前段先做同源可用性检查。已确定的目标尽早加载。会话覆盖可以先解码，等主视图确认再显示 | [六次重启](evidence/R3/MAIN/wallpaper.json)的全局静景加载相对侧栏节点均提前 89 毫秒。会话项分别晚 2562、2394、3046 毫秒，三次元素绘制时间均与浏览器首次内容绘制相同。全局没有元素绘制事件，不能据此断言提前多少毫秒可见 |
| 动静切换 | [首次记录](evidence/R3/MAIN/final-cycle/report.json)从图库打开到切换后捕获一次旧视频请求，缺少点击时刻。测试工具新增网络与点击时间对照 | [跨循环复测](evidence/R3/MAIN/final-cycle2/report.json)与[常速复测](evidence/R3/MAIN/final-cycle3/report.json)切入静景后均零视频请求，旧播放器断开、暂停、清空来源，切回后仍为低动态。首次请求原因尚未确证 |

## 同一包配合成样本的实窗检查

- [四窗实测](evidence/ASTRA/MAIN/r3-final-hub/index.html)验证前进、后退、独立草稿、同一会话两窗同步、排布与关闭。两次计数均为 17。全景图按逐窗坐标复排，包含负坐标显示器。平铺时四个窗口各为 1920 × 1038。
- [静景逐张保存](evidence/ASTRA/MAIN/r3-final-gallery/W-desktop.json)和[冷启动](evidence/ASTRA/MAIN/r3-final-gallery-cold/W-desktop.json)确认八幅轻量静景、深色高清星坠镜湖、857 × 1152 窄窗、恢复温室初晴和零壁纸视频请求。
- [五阶段共存](evidence/ASTRA/MAIN/coexist-r3-neighbor/)的菜单数量为 10、18、10、18、10。测试邻插件笔记修订从 1 连续到 5，目标始终是同一条非当前记录，原生发送与历史仍可用。
- [占用保护](evidence/ASTRA/MAIN/r3-final-guard2/W-desktop.json)重新核对窗口引用，[分叉后独立继续](evidence/ASTRA/MAIN/r3-final-fork2/W-desktop.json)核对前四条消息和源会话。先前一次[退出超时](evidence/R3/MAIN/retire-transition.md)单列。实窗关闭后需要等待 WebView2 释放，立即结束宿主可能留下临时数据。

## 补充验证的范围

- [A3 隔离 Web 实测](evidence/R3/A/README.md)包含已完成仍登记的子代理、挂接与真实任务自然结束。[A3 反例](evidence/R3/A/edge/README.md)以模拟数据核验索引和租约，补丁前 110/126，补丁后 126/126。
- [B3 全局重启](evidence/R3/B/boot-wall/README.md)和[会话恢复实验](evidence/R3/B/session-boot/README.md)使用隔离 Web。12 次会话原逻辑样本中，等身份确认的中位数为 3434.9 毫秒，绑定后赋值只需 0.8 毫秒。此数据不与 Windows 结果合并。
- [C3 独立组件](evidence/R3/C/C3-窗口组件.md)复现相同位置与错误分类问题，独立验证 WebView2、系统策略和退出。组件测试不覆盖主窗入口。
- 本轮开发中间包另做了[分叉与文件迁移](evidence/ASTRA/MAIN/fork-r3-seed2/report.json)、[重启回读](evidence/ASTRA/MAIN/fork-restored-r3-seed2/report.json)、[独立窗口继续](evidence/ASTRA/MAIN/r3-fork3/W-desktop.json)、[Git 工作树和清理保护](evidence/ASTRA/MAIN/trees-r3-seed2/report.json)、[工作树重启](evidence/ASTRA/MAIN/trees-restored-r3-seed2/report.json)、[归档恢复](evidence/ASTRA/MAIN/archive-verify-r3-seed2/report.json)、[窗口引用拦截](evidence/ASTRA/MAIN/r3-window-guard02/W-desktop.json)、[静景逐张切换](evidence/ASTRA/MAIN/r3-gallery6/W-desktop.json)及[冷启动](evidence/ASTRA/MAIN/r3-gallery6-cold/W-desktop.json)。这些隔离宿主结果按当时包记录。
- 本轮冻结源码的[便携回归](evidence/R3/MAIN/package-portable.log)为 15/15 组，其中逻辑 451/451。13 组浏览器模拟共 150 个检查。单页 5000 条模拟会话的[压力记录](evidence/R3/MAIN/packageui-performance/B9-after.json)中有一项 65 毫秒长任务。性能与窗口资源占用仍要在用户实际机器上验收。
- 本轮[批次 08–13](evidence/ASTRA/MAIN/R3.md)退役 67 个有标记的隔离环境，覆盖 863 个合成记录头，复查原目录残留为零。已将 12 份清单实移至 `.astra/archive/r3/audit/`。只按本轮归属统计，不包含其他会话的复核批次。
- 试装和旧版回退、已签名程序阻塞、样本销毁与其他插件共存的证据从[复核材料](CODEX_REVIEW.md)进入。用户人工清单保持空白。
