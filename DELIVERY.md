# 流眄 DSH Desktop 0.0.1-beta.4

当前版本使用 [GitHub 预发布](https://github.com/AAAAgent-home/lumi-ember-dsh-lumina/releases/tag/v0.0.1-beta.4) 的 `Lumina-DSH-0.0.1-beta.4-Windows.zip`，按同名 `.sha256` 文件核对。Windows x64 适配 DSH Desktop 0.4.0-rc.1 和 0.4.0-rc.2。

**旧用户请直接使用 0.0.1-beta.4。** Beta.1 和 Beta.2 请用新版联网助手升级一次。本版改善连续开窗、关联删除复查和壁纸启动。联网更新请用 `Install-Online.cmd` 安装，检查来源为「GitHub 固定提交」。保留 `Install.cmd` 供离线安装。具体设置、检查频率、回退及配置注意事项见[安装指南](README.md)。

开发者生成发布包用 `python tools/release.py`，使用 `python tools/reproduce.py <新标签>` 从提交独立重建。更新前应分别验证空白配置与保存过设置的旧版配置。

## 上一版 0.0.1-beta 的记录

适用于 Windows x64 和 DSH Desktop 0.4.0-rc.1 和 0.4.0-rc.2。本次 Beta 主要修复连续开窗和关联会话删除，同时更新外观入口和重启时的壁纸加载顺序。

## 取得安装包

本机构建输出为 `dist/Lumina-DSH-0.0.1-beta-Windows.zip`，共 104,760,135 字节。源码仓库不包含生成的 ZIP 或本机测试资料。构建用 `python tools/release.py`，开始前需按[项目导航](WORKSPACE.md)准备构建依赖。需要安装时只分发完整 ZIP。

| 项目 | 核对值 |
| --- | --- |
| ZIP SHA-256 | `a333357c8425c88e35b8cbf17c07009d97381e0b77ace1a268d94448b89739f1` |
| 内含 TGZ SHA-256 | `fcdd861e6e9e9a6f01d62af6d7daf75506254671670d225cfb18bee54faf2ff3` |
| 包名 | `@lumi-ember/dsh-lumina`，共 141 个文件 |

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\dist\Lumina-DSH-0.0.1-beta-Windows.zip
```

从 Alpha 升级请保留原包。保存草稿，等待任务结束，退出 DSH。先运行旧包里的 `Uninstall.cmd`，再解压 Beta 并运行 `Install.cmd`。自定义路径、官方 CLI 安装和回退步骤见[安装说明](README.md)。回退版本无法撤销已发生的会话操作。

## 优先试用的操作

1. 快速按两次 **Ctrl + Shift + N**。在新工作区里再开一窗，按 **Ctrl + Alt + L** 定位。右键另一条会话打开独立窗口，核对主窗草稿和当前会话不变。工作区和轻量窗共用主窗连接，最多可开 6 个副窗。
2. 仅用可丢弃的样本测试永久删除。选择有子代理或侧对话的记录，先看展开的父子清单并取消。再次检查，确认普通分叉留在清单外。勾选确认后才会删除。实际执行中若出现部分成功，先逐项核对结果。
3. 点击侧栏角色卡片进入「全局外观」，用「当前会话外观」单独换装和换壁纸，再试「跟随全局」。会话单独设置的壁纸需等待 DSH 确认当前会话后显示。

## 验证范围

Beta 已在隔离的解包版 Desktop 中用真实 Windows 窗口、随包安装助手和合成记录复测。签名 EXE 正常冷启动与日常配置仍待人工验收。主窗需保持开启。若空闲会话仍被 DSH 挂接，请先保存草稿、切换会话或关闭对应副窗，点击「重新检查」。持续占用时，等所有任务结束后完全重启 DSH，在无关会话中复检。

[Beta 独立复核](docs/verification/0.0.1-beta.md) · [人工清单](MANUAL_TEST.md) · [Windows 签名程序复核方法](docs/verification/Windows-隔离复核.md) · [变更记录](CHANGELOG.md) · [上轮开发记录](PROGRESS.md)
