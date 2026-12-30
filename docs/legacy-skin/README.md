# 早期流眄皮肤资料

这里保存流眄原皮肤的设计、素材来历和当时的界面证据。文件里的时间、包名、安装路径和测试结论对应各自版本。当前套件的入口是[项目导航](../../WORKSPACE.md)。

| 资料 | 文件 |
| --- | --- |
| 设计与最初实现 | [交接记录](AI-AGENT-HANDOFF.md) · [实施状态](IMPLEMENTATION.md) · [路线图](ROADMAP.md) |
| 图片、动态素材与公开资产 | [来源](PROVENANCE.json) · [动态来源](PROVENANCE_DYNAMIC.json) · [清单](PUBLIC_ASSETS.json) |
| 早期复核 | [0.8 版记录](ACCEPTANCE_V08.md) · [验收数据](ACCEPTANCE.json) · [玻璃效果结果](GLASS_RESULTS.json) |
| 历史部署和可用性 | [报告](USABILITY_REPORT.md) · [测试结果](USABILITY_RESULTS.json) |
| 历史预览 | [29 张原图](preview/) |

如需复查历史记录里的资源名，`assets/`、`lib/` 和 `tools/` 从项目根定位。原有 `test-*.mjs` 和 `test-maintenance.py` 现归入 [test/skin](../../test/skin/)，由 [tools/regression.mjs](../../tools/regression.mjs) 调用。历史文档中的部署操作不属于本轮安装流程。
