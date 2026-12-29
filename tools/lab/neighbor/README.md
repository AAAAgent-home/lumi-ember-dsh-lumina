# 邻插件笔记

这是一个给隔离 DSH 0.4.0-rc.1 做兼容性回归的小型独立插件。它使用宿主的设置区、侧栏按钮、会话及会话标题菜单，单独持久化一份可以关联会话 ID 的笔记。没有运行时包依赖、全局样式或真实会话读写。

- 从“设置”进入“邻插件笔记”，或点击“打开邻插件笔记”按钮。
- 在会话菜单选择“用邻插件记笔记”，核对关联 ID 后用“保存笔记”写入。
- 用“重新读取”放弃当前草稿，显示已保存的笔记及修订号。
- 客户端只访问认证宿主的同源 POST `/api/dsh/lab-neighbor`，请求头 `Content-Type: application/json` 和 `X-Lab-Neighbor: 1`。
- `{"op":"read"}` 返回 `{"ok":true,"result":{"revision":0,"note":"","sessionId":null}}` 等当前值。写入传 `{"op":"write","revision":0,"note":"示例","sessionId":null}`，修订号冲突返回 409。笔记上限 2048 个 UTF-16 单元。
- 使用 DSH 的 `storageDomain` 独立域 `lab_neighbor`。关闭、卸载或其他插件切换时不会删除笔记。
- 在该目录运行 `npm pack --offline --ignore-scripts`。只在可丢弃的隔离测试配置中安装。
