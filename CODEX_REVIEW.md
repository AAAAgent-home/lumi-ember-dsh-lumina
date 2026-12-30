# 供独立 Codex 复核 · 0.0.1-alpha.1

> 当前版本见 [0.0.1-beta 交付说明](DELIVERY.md)和 [Beta 独立复核](docs/verification/0.0.1-beta.md)。下文保留 0.0.1-alpha.1 的开发与复核记录。

这里列的是开发者的复现线索和实测结果。独立结论留给复核者，不预填通过。新版本需要重新记录版本、Git 提交、TGZ 和 ZIP 摘要，并用新包重跑关键路径。

## 从哪开始

- 从 `2fe31e1` 到 `d9f053c894a021e470b5c4839345032082c6d1cc` 是本轮候选的产品变更。[本机清单](evidence/ASTRA/MAIN/release-final-0-0-1-alpha-1/manifest.json)记录当时 ZIP 的 SHA-256。[源码比对](evidence/ASTRA/MAIN/repro-r3-verified.json)记录离线重建结果。
- [20 轮无夹具插件的 Desktop 对照](evidence/R3/MAIN/installed-summary.json)与附加的合成样本组分开列出。[96 张实测截图](evidence/R3/MAIN/index.html)可查看原图及每步记录。[四窗对照](evidence/ASTRA/MAIN/r3-final-hub/index.html)把四扇实窗的逐窗截图按 UI Automation 读取的坐标复排，没有抓取用户桌面。
- 本机项目才有 `dist/`、`evidence/`、`.astra/` 和完整设计源。不要提交这些目录或分享真实测试配置。只拿到源码时，下面的原始证据校验需另备相同的本地材料。
- 首要复核是[原版签名程序在全新 Windows 测试环境正常安装并实开副窗](docs/verification/Windows-隔离复核.md)。`.astra/runtime` 配合 Electron、Playwright 只是解包开发壳对照。原版两次容器启动错误为 `0x80000003`，没有进入插件。该路径尚未闭环。

## 复现与核对

在已经具备项目依赖与本地证据的 Windows 开发副本执行。复现标签需为尚未使用的名称。`--portable` 不运行需要原生 Git 或文件系统链接的两个测试文件。

```powershell
git diff --stat 2fe31e1 d9f053c -- lib suite assets package.json tools test
python build.py --check
python tools/checklist.py --check
node tools/motion/build.mjs --check
node tools/regression.mjs --portable
python tools/reproduce.py audit-alpha1-01 --reference final-0-0-1-alpha-1 --commit d9f053c894a021e470b5c4839345032082c6d1cc
python tools/lab/check-installed.py
python tools/lab/review-tour.py --check
```

最后两个脚本读取已有结果并校验，其中 check-installed.py 会重算摘要 JSON。它们不会启动 DSH。运行浏览器图册检查可用 `node tools/lab/tour.mjs --candidate`，需已配置 Playwright 与独立 Chrome。每批真实测试新建专属目录，禁止把临时目录指到日常配置。更多步骤见[本机复测记录](evidence/R3/MAIN/README.md)。

## 优先尝试推翻的结论

| 要检查的风险 | 代码和复核要点 |
| --- | --- |
| 开窗被吞、重叠或错误复用 | `lib/suite-window.js`、`suite/dsh-window.js`、`suite/dsh-webview.ps1`。用安装包从主窗、快捷键两次、右键、管理面板和副窗实开，核对句柄与边界、任务、草稿、关窗重开。旧包的重叠和双击丢失不能解释所有机器的失败。记录诊断阶段、策略、资源及握手，保留宿主身份校验 |
| 退出竞争和后台资源 | 核实 `retiring` 后不再接纳该共享组，`closed` 与异常退出的清理顺序，拒绝无归属标记目录。观察 [C3 的复现](evidence/R3/C/retire/C3-2.md)及[四窗实际记录](evidence/ASTRA/MAIN/r3-final-hub/W-desktop.json)。性能评估要包括 WebView2 子进程和不同显示器缩放 |
| 一条关联误判造成整批误删 | `suite/dsh-delete.js`、`suite/archive-safety.js`、`suite/server.js`、`lib/suite-dialog.js`。以合成数据检查完整组、父级补选、已完成代理、侧对话、普通分叉、窗口引用、归档、异步状态改变、过期令牌、锁冲突。精确核对正文、登记、项目索引、全文搜索及未选数据。冲突或状态不明不续删 |
| 空闲与挂接混淆 | 案例见 [A3](evidence/R3/A/README.md)。完成仍登记不等于运行。被宿主持有的可写句柄不能强抢。检查重新核对后勾选是否保留，不能自动终止任务、自动确认或拆散受阻批次 |
| 会话切换时闪错图、范围错写 | `lib/client-base.js`、`lib/runtime.js`、`lib/standalone.js`、`lib/wallpaper.js`。验证外观模块禁用、未确认身份、旧缓存、切换前后主副窗、Esc 和焦点。静景只请求选中 WebP 与缩略图，换回动态保留档位。追查[首次旧视频请求](evidence/R3/MAIN/final-cycle/report.json)和带时间的[两轮](evidence/R3/MAIN/final-cycle2/report.json)[复测](evidence/R3/MAIN/final-cycle3/report.json) |
| 对其他插件的干扰 | [五阶段记录](evidence/ASTRA/MAIN/coexist-r3-neighbor/)仅覆盖一个合成邻居和 DSH 原生功能。再选实际需要兼容的插件，在独立虚拟机内测试菜单顺序、焦点、首启、重启、失效与卸载。不要向日常配置装试验包 |
| 发布内容变化 | 复查 `package.json`、`build.py`、`tools/release.py`、`tools/share/`。只保留 0.4.0-rc.1 已验证范围与 x64 WebView2 原始许可。检查包里没有实验脚本、源 PNG、用户信息或依赖外部路径的启动项 |

**建议继续作为预发布候选。** 用户实际故障的原始错误码、正常签名环境冷启、真实模型与完整第三方组合均未验收。请独立记录能重现的失败、严重度、环境、截图及推荐处理，再由用户决定。
