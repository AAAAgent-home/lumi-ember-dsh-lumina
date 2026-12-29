# 变更记录

## 0.8.0 开发版

- 移除右下角浮动「停用流眄 / 流眄设置」控制条，避免遮挡会话输入区和原生右下角控件。
- 在 DSH 原生设置页新增「流眄」分区；启停与完整外观设置从该分区进入。

## 0.7.0（2026-11-12，建仓整理）

- 独立启动片头 0.2.0 并入本包：皮肤与片头共用一个插件入口和同一次启用/停用。
- `claimBoot` 从 `lib/index.js` 导出，包内自足。
- `test-boot.mjs` 改为测试本包的集成实现（连接命令通道 + 资源白名单 + Range + 每进程一次），
  不再依赖隔壁 `lumina-boot-v020`；`test-skin.mjs` 的夹具补上 `connection.fetch`（此前会 TypeError）。
- README 与 `PROVENANCE*.json` 里指向 `../lumina-boot-v020/` 的路径改为包内 `assets/boot/`。
- 新增 `lib/boot.js` 源模块、仓库内 `build.py`、`assets/base-skin.css`；文本统一 LF。
- `archive/lumina-boot-0.2.0/` 保留前身包与 0.1.0 原件。
- 折叠栏的「会话外观」入口改为放进折叠栏内部（原来是 `document.body` 上的固定浮层，会压在会话名/路径上）：
  现在它是折叠栏的成员，跟着侧栏一起隐藏；栏宽小于 100px 时只显示图标（`test-compact.mjs` 覆盖）。
  只有在侧栏插槽测不到宽度时才退回浮层。
- 右侧栏最大化时装饰与内容打架：`#lumina-circuit-frame` 原为 `z-index:2`、`#lumina-amber-brand` 原为 `z-index:1`，
  两者都是 `#root`（`z-index:1`）的 body 同级元素，所以琥珀边框与两个菱形角标画在面板之上、压在表头行上。
  现在 body 级装饰一律落在内容之下（源规则改为 `z-index:0`），全屏面板保留自己的底面，边框与字标在该状态退出；
  面板压在阅读列上时阅读衬底升到 92%。新增 `test-layers.mjs` 守住「装饰不得高于内容」这条不变量。
