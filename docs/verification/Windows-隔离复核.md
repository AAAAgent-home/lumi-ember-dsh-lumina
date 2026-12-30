# Windows 已签名应用的隔离复核

供开发与独立审核使用。只分发 [Beta 交付说明](../../DELIVERY.md)指定的完整 ZIP。本页提到的应用副本、虚拟机配置和测试记录均留在本机。

> 下面的启动记录及已有的 r3-offline01 配置来自 0.0.1-alpha.1。复核 Beta 时请用新版 ZIP 重新准备隔离输入。

## 为什么保留这一项

本轮已在单独配置中用发行包安装助手、官方 CLI、DSH Desktop 主进程代码和实际窗口做对照。自动控制使用解包后的 Desktop 与 Electron，不能证明用户双击安装版时一定会成功。

已签名原程序的独立复核遇到两个限制。

1. 本机留存的 0.4.0-rc.1 应用代码在 `.astra/runtime/lib/main.js` 第 28427 行，打包模式会调用 `app.setAsDefaultProtocolClient("dsh")`。仅指定临时用户目录仍可能改动日常账户的协议登记。参见 [Electron 协议入口说明](https://www.electronjs.org/docs/latest/api/app/#appsetasdefaultprotocolclientprotocol-path-args)。
2. 在两个全新、无附加能力的 [Windows AppContainer](https://learn.microsoft.com/en-us/windows/win32/secauthz/appcontainer-for-legacy-applications-) 内，以原封签名 EXE 及 app.asar 启动，分别在 414 和 426 毫秒以 `0x80000003` 退出。未创建用户资料，未进入插件加载或窗口握手阶段。两次容器均已释放。见 [第一次记录](../../evidence/R3/MAIN/packaged-03/probe.json) 和 [第二次记录](../../evidence/R3/MAIN/packaged-04/probe.json)。这个错误无法判定用户那次开窗失败的原因。

本机没有 Windows Sandbox 启动器。已生成并检查一份 [隔离配置](../../.astra/windows-sandbox/r3-offline01/Lumina-offline.wsb)，[生成记录](../../evidence/R3/MAIN/isolated-sandbox.json) 标明未启动。它只映射专用只读目录，关闭网络、剪贴板、打印和音视频输入，没有自动执行命令。目录内仅有候选 ZIP 和项目留存的应用副本。两个运行日志已排除。不要在映射目录添加个人资料。配置只适用于本机原路径。微软文档列出了 [Sandbox 可用选项](https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/windows-sandbox-configure-using-wsb-file) 和 [系统要求](https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/)。

## 需要的环境

优先使用离线、能销毁的全新 x64 Windows 测试虚拟机，或已具备 Windows Sandbox 的隔离测试机。准备官方 0.4.0-rc.1、WebView2 运行时、合成项目与一个空白配置。若使用虚拟机，按正常方式安装官方应用，再将完整 ZIP 单向导入。不要导入个人配置、已登录浏览器、日常机器的注册表、日常 DSH 配置或工作树。没有受支持的隔离环境时，保留为未验证。

本机项目完整且具备测试条件时，可从项目根用 PowerShell 7 将只读输入另存至新标签。命令只准备文件。

```powershell
.\tools\lab\prepare-sandbox.ps1 -Label audit-local02
```

打开生成的 `.wsb` 前先核对 XML 的唯一映射、只读标记与本机来源。进入来宾系统后，把 `C:\LuminaInput\DeepSeek Harness` 复制到来宾的 `%LOCALAPPDATA%\Programs\DeepSeek Harness`。只在来宾系统核对签名、版本和运行时。若没有可用 WebView2 或 DSH 必须先联网登录，先停在该项，改用已合规准备好相应组件和测试账户的可销毁虚拟机。保留执行策略和身份校验。

## 正常安装与核对

1. 从来宾系统的开始菜单或本地签名程序启动，完成首次设置，确认原生侧栏、原生聊天和插件页正常。记录 Windows 版本、缩放、WebView2 版本及执行策略。完全退出应用。当前轮不传入开发目录、远程调试参数、调试环境变量、专用插件或开发启动器。
2. 校验 ZIP 摘要应为 `a333357c8425c88e35b8cbf17c07009d97381e0b77ace1a268d94448b89739f1`。解压到来宾的本地可写目录，运行 `Install.cmd`，保存结果。正常重开 DSH，确认「设置 → 流眄」只有一组开关。
3. 只用本地虚构内容，按[实操清单](../../MANUAL_TEST.md)第 01–08 项操作。先点主窗「新建工作区窗口」，紧接着连按两次 Ctrl + Shift + N，从副窗开第四个。记录独立标题栏、位置、主窗草稿、窗口管理计数、侧栏收放、草稿切换和关闭重开。右键已有会话也要实开。分别验证工作区和轻量窗。离线无法得到模型回复时，保留发送、任务与审批结果为未验证。
4. 分别设定全局背景和不同的当前会话覆盖，切回全局后冷启三次，记录从原生界面可见到正确背景可见的间隔，注明是否有空白或错误图片。再试静景和动态壁纸往返，明暗主题、窄窗、继承和恢复。不要把应用整体启动时间与背景延迟混在一起。
5. 对确定可销毁的关联组，先看范围、取消、运行时阻塞和复检，再明确确认。核对退出重开后正文、归档、登记、搜索和普通分叉保留情况。不要对任何来源不明的记录做破坏性操作。
6. 关闭副窗，保存草稿，等任务结束。在插件页停用并重启，复查原生操作。退出后运行 `Uninstall.cmd`，验证登记撤销。按来宾系统的规则保留脱敏记录，销毁隔离环境。只读映射不会把结果自动写回主机。

## 记录与恢复

遇到问题时记录操作入口、时间、主窗是否仍可用、独立窗口数量、面板阶段和错误码。只保留合成数据截图及无凭据的日志。缺少签名应用冷启证据前，仍按「开发壳对照通过，已签名应用待验」审阅。不得把生成 XML、CLI 安装成功或打开窗口管理面板计为开窗成功。
