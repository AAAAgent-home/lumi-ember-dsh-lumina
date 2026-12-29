# 流眄 / LuminaEmber · 琥珀回路 0.8 开发版

在原时装仓库上继续开发。独立提供启停、全局设置、会话外观与归档内容查看；不需要安装 Firefly、Aqua、ASCII 鲸群或其他皮肤管理插件。以角色陪伴和清晰的银灰／琥珀玻璃阅读界面为方向，参考主题只用于研究，没有复制其代码、角色或音乐。

## 使用

在 DSH 原生插件页启用本插件。全局控制位于「设置 → 流眄」：可停用／重新启用流眄外观，也可打开完整全局设置。页面右下角不再放置浮动控制，避免遮挡会话输入区和右下角原生控件。原生插件页停用本插件则完整卸载控制入口。不要同时启用其他全局主题。

常服、外勤及原有角色微动画保留。静态背景支持观测室、全幅及回路；动态壁纸本轮只保留静态占位，不请求旧背景视频。未恢复工作区中已删除的原文件，常服立绘使用现存 `assets/everyday.webp`。

会话外观只覆盖已确认身份的当前会话；没有宿主信号时明确回退，不伪造真实模型、推理档位或运行状态。声音默认关闭。音乐通过统一设置导入本地音频，支持浏览器原生播放／暂停／进度、音量和单曲循环，存于本机 IndexedDB；存储不可用时标明仅当前窗口有效。不会自动播放或下载音乐。启动片头默认不自动播放，可在统一设置预览、停止或开启自动播放。

## 归档与永久删除

1. 先使用 DSH 原生会话操作归档会话。
2. 在侧栏「归档与删除」打开归档列表，点击「打开查看」，在同页阅读原始用户／助手正文。长会话按事件分页；系统提示与模型内部替换记录不作为用户对话重复展示。图像附件可在同页按需只读打开；音频及其他附件仍标出类型，不冒充完整多媒体历史。
3. 确认对象后选择「已查看，准备永久删除」，再确认。此时只记录删除请求，**没有删除会话**。
4. 当前宿主没有安全的在线缓存失效契约，因此必须完全退出 DSH，再执行页面给出的维护命令。工具会再次验证归档状态和日志 SHA-256，暂存正文、同步工作区与投影／上下文缓存并回读检查，最后才清除暂存正文。索引写入失败会回滚；原文有变化则拒绝删除。

示例（使用页面实际生成的 job 和会话 ID，不照抄占位值）：

```text
python tools/archive-maintenance.py --home <DSH_HOME> --job <JOB_UUID> --confirm <SESSION_ID>
```

维护工具使用本机现有 Python，不安装任何依赖。只清理对应会话正文和索引，不删除共享附件或原作品。永久删除成功后无法从该工具恢复；执行中失败时保留或回滚事务数据。缺失正文的记录明确标识，不能误当成有内容的会话恢复。

## 开发与验证

```text
python build.py
python build.py --check
node test-skin.mjs
node test-boot.mjs
node test-archive-images.mjs
node test-state.mjs
node test-signals.mjs
node test-dynamics.mjs
node test-layers.mjs
node test-reading.mjs
node test-compact.mjs
python test-maintenance.py
```

生成物为 `lib/client.js` 和 `assets/skin.css`；只改生成物会被下次构建覆盖。资源通过 DSH 的 `resource(Request) -> Response` 提供，归档预览和确认命令走 owner-only connection 路由。

状态：开发候选。自动测试、真实宿主检查、人工观看／试听、用户确认分别记录在 `ACCEPTANCE_V08.md`；不把自动通过当作视觉／听觉认可。旧版和工作区既有素材删除变更均保留，没有配置或创建 Git 远端。

## 开发预览

![日间预览](preview/v08-light.png)

![夜间预览](preview/v08-dark.png)

以上为隔离浏览器合成会话预览，真实 DSH 页面另有独立验证。

## 从旧皮肤管理器迁移

旧管理器可能在 DSH 全局和 desktop profile 各留一个 `ui-skin-lumina-amber` 强制停用覆盖，导致原生插件开关无法加载。可使用 `tools/migrate-standalone.py --home <DSH_HOME> --backup <新的备份目录>`，它只移除该时装的遗留启停覆盖，不处理其他主题。然后通过 DSH 原生插件页启用流眄。当前开发机已执行该迁移并保留备份。
