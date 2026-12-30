# 流眄 0.0.1-alpha.1 交付说明

**供隔离试用的 Windows x64 候选版。** 面向 DSH Desktop 0.4.0-rc.1。当前验证包含解包 Desktop 的实窗操作。原版签名程序的正常冷启、用户实操、美术确认和独立技术复核仍待完成。

## 安装文件

给试用者只需发送 [Lumina-DSH-0.0.1-alpha.1-Windows.zip](dist/Lumina-DSH-0.0.1-alpha.1-Windows.zip)。文件共 104,759,084 字节。不要发送整个工程、隔离环境、原画、测试记录或开发缓存。

| 核对项 | 值 |
| --- | --- |
| ZIP 的 SHA-256 | `1be9f895686a828b8b7610356f315acffcd95ce3e896f57197d63d999c07f4a3` |
| 包内 TGZ 的 SHA-256 | `6b3cade2a99821a18610dba35f4b46cc5046f501cb03d21d8eef229cbb34a3b2` |
| 插件 | `@lumi-ember/dsh-lumina`，141 个文件，展开后 106,142,843 字节 |
| 构建源码 | `d9f053c894a021e470b5c4839345032082c6d1cc`，[干净副本重建比对](evidence/ASTRA/MAIN/repro-r3-verified.json)与[发布清单](evidence/ASTRA/MAIN/release-final-0-0-1-alpha-1/manifest.json) |

从工程根目录核对本地 ZIP。

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\dist\Lumina-DSH-0.0.1-alpha.1-Windows.zip
```

## 安装、验证和回退

1. 在独立测试环境完成 DSH 首次设置，确认版本与原生功能。保存草稿，等待任务结束，停用旧流眄主题，完全退出 DSH。
2. 将 ZIP 解到本机可写目录，阅读其中的「安装与回退.md」，运行 `Install.cmd`。它核对版本和 TGZ，调用官方 CLI。保留助手建立的本地安装缓存。版本或摘要不符时停止，不要放宽系统执行策略。
3. 重开 DSH，在「设置 → 流眄」核对模块。优先试侧栏新窗口、两次 Ctrl + Shift + N、Ctrl + Alt + L、全局外观、当前会话覆盖和重启回读。用[离线清单](MANUAL_TEST.html)记录，退出清单前导出。删除和工作树清理只可用自建的可销毁样本。
4. 要返回原生界面，先保存所有窗口草稿，等任务完成，关闭副窗，再停用插件并重启。卸载时完全退出，运行同包 `Uninstall.cmd`。退回上版时先卸载，再从[旧包](dist/Lumina-DSH-0.0.1-alpha-Windows.zip)提取旧 TGZ，按 [README 的官方 CLI 步骤](README.md)安装。卸载保留配置，不能撤销已执行的数据操作。

## 已知边界

- 工作区有独立 Windows 窗口、侧栏、输入和草稿。最多同时 6 个插件窗口，共用主窗 Host。主窗需保持开启。审批、附件、终端和其他插件的完整界面仍在主窗。轻量窗用系统控件。
- 全局背景已提前加载。会话覆盖仍需等待 DSH 确认身份，避免闪出其他会话的图片。详见[冷启动计时](evidence/R3/MAIN/wallpaper.json)。
- 已空闲仍挂接时，先保存草稿，切走或关闭占用窗口，再点击「重新检查」。如未释放，等任务全部结束后完全重启，留在其他会话再复核。不要删锁文件。关联范围变化会使原确认失效。
- [原版 Windows 隔离复核](docs/verification/Windows-隔离复核.md)记录了两次容器启动失败与恢复条件。打开窗口管理、CLI 安装成功都不能替代正常签名程序的实窗验收。

## 复核入口

[实测图册](evidence/R3/MAIN/index.html) · [进度](PROGRESS.md) · [开发者自评](SELF_REVIEW.md) · [独立审核材料](CODEX_REVIEW.md) · [目录导航](WORKSPACE.md) · [人工清单原稿](MANUAL_TEST.md)

[0.0.1-alpha 旧交付记录](docs/history/0.0.1-alpha/DELIVERY.md)和[更早的开发候选](dist/dsh-plugin-candidate-0.8.0-dev.2-20261229.zip)均已保留。此轮仅交付本地候选和复核资料，未向日常环境安装或对外发布。
