> 本文记录旧版进度。当前整套回归从项目根执行 `node tools/regression.mjs`。

# 流眄 · 琥珀回路 仓库现状与后续优化

本仓库是 0.7.0 整合版皮肤（含启动片头）的工作目录，DSH desktop profile 的
`@local/dsh-client-ui-skin-lumina-amber` 已指向这里，改这里就是改正在用的插件。

## 已经整理好的部分

- 片头不再是单独的包：`assets/boot/` 六个文件与 0.2.0 独立版逐字节一致，
  `lib/index.js` 提供片头资源路由与进程认领，`lib/client.js` 里的 `mountBoot` 属于本包。
- `lib/boot.js` 是片头的源模块，从打包产物中拆出来，包内自足；
  `lib/client-base.js` 的激活分支已改为 `try{mountSkin(ctx);}finally{mountBoot(ctx);}`，
  与产物行为一致（此前源文件里没有这一步，产物与源不一致）。
- `build.py` 现在在本仓库内，不再读取仓库外的 `../lumina-amber/assets/skin.css`；
  基础样式改为 `assets/base-skin.css`，`assets/skin.css` 由三层拼接生成。
- 文本文件统一 LF，`test-*.mjs` 五个测试全部通过。

## 后续可优化（按优先级）

1. `build.py` 加 `--check`，只比较产物与源，不写文件，方便改完先看 diff。
2. `package.json` 的 `files` 白名单与 `build.py` 输出对齐（现在靠手工维护，容易漏）。
3. 片头在皮肤停用时的行为：目前片头随皮肤一同启用/停用，若要独立保留开关需要重新定义入口归属。
4. `mountBoot` 的卸载路径没有测试覆盖（`test-boot.mjs` 覆盖路由、认领与 Range，不覆盖 dispose）。
5. 无皮肤模式下的片头设置面板仍依赖 `--lumina-*` 变量，已有回退值，可考虑完全独立。
6. `skin.json` 的 `dshCompatibility` 是字符串 `"0.2.2rc2"`，与 `peerDependencies` 范围不统一。
7. Remotion 工程不在本仓库（在 `12-实验…/production/remotion`），若要在此持续迭代需要引入版本锁与渲染脚本。
8. 右侧栏非全屏但已很宽时，边框仍会被面板盖住右半边（目前只有全屏状态退出边框）。要让边框贴合阅读列，
   需要宿主公布右轨宽度变量；`AppFrame` 现在只发布 `--dsh-windows-sidebar-width`。
9. `[data-lc-surface]`（上下文面板自己标记的滚动容器）没有对应的阅读衬底规则；若面板改成半透明玻璃会重新出现叠影。

已验证的不变量：`test-layers.mjs` —— body 级装饰的 z-index 不得高于 `#root`。

## 运行

    python build.py
    node test/skin/test-state.mjs && node test/skin/test-signals.mjs && node test/skin/test-boot.mjs && node test/skin/test-skin.mjs && node test/skin/test-dynamics.mjs

改完刷新窗口或重启 DSH 才会加载新的客户端与样式。
