# BaseGravity MCP 服务

[项目首页](../../README.md) · [文档目录](../README.md)

BaseGravity 通过本机 MCP 服务连接支持 Streamable HTTP 和 Bearer 令牌的本机 Agent。标准安装包和浏览器便携版不内置此服务。只连接信任的客户端。即使只读，客户端也能取得模型名称、Work 草稿源码、事件和视口截图。使用联网的 Agent 时，这些数据可能随会话发送到外部。

跨工作区读取和表情预览需要使用同一份新源码构建的页面与服务。已发布的工作台构建 51 只接受 Work 操作。

## 启动与授权

1. 在带 MCP 的 [macOS 本地构建](../../platforms/macos/README.md#local-mcp-build)中，点 Work 底栏 **MCP → 启动服务**。浏览器版先在仓库根目录运行一次 `npm ci --prefix packages/mcp --ignore-scripts`，再运行 `npm run mcp`，打开终端显示的本机地址，默认是 `http://127.0.0.1:7612/`。在该页点同一个开关。已有的离线开发页可在 MCP 面板填入终端配对码。
2. 用面板内的复制按钮取得 **服务地址** 和 **Bearer 令牌**，在客户端分别配置端点和鉴权。地址以 `/mcp` 结尾。配对码只用于工作台，不能代替客户端令牌。一次仅连接一个工作台窗口。
3. 默认只读 Work。连接后，三个工作区的底栏都可打开 MCP 面板。按需勾选下表中的权限。切换工作区无需重新配对，未授权的工作区拒绝工具请求。
4. 取消跨工作区读取会同时撤销表情预览权限。撤销 Work 控制会中断 MCP 单步并停止仍由 MCP 发起的脚本。点 **停止服务** 后令牌失效，勾选项清空，再次开启请重新复制。浏览器版另用 Ctrl+C 结束本机网页进程。

| 面板选项 | 允许的操作 |
| --- | --- |
| 都不勾选 | 在 Work 查询场景、身体点、表情、Nerve 补全、脚本、事件和三维视口 |
| 允许在 Work 编辑和运行脚本、控制模拟 | 在 Work 切换角色、写入草稿、装载和停止脚本、发消息、播放、暂停、步进或重置世界 |
| 允许读取 Liver 和 Explore 的角色与视口 | 在两处调用 `scene_read`、`actor_read`、`expression_list`、`viewport_capture`。Liver 也会开放尚未保存的预览角色 |
| 允许在 Liver 临时预览表情 | 需先允许跨工作区读取。可调用 `expression_preview`，无需开放 Work 控制。Explore 始终只读 |

Work 脚本沿用隔离执行器。新建脚本默认不覆盖同名草稿，也不会自动持久保存。指定 `replace` 才能覆盖，指定 `save` 会保存所有 Work 草稿。`simulation` 仅控制 Work，每步为 1/120 秒，前台单次可推进 1 至 120 步，完成后暂停。重置须指定 `confirmReset`。

## 从导入到表情预览

1. 在页面中[导入人形角色](../guide/characters.md#格式与兼容范围)或打开已有角色的 Liver。MCP 不接收磁盘路径，也不代为保存资产。若 GLB 只识别为静态物件，就没有角色表情可读。
2. 顺序调用工具。先用 `scene_read` 确认 `workspace`（`work`、`explore` 或 `liver`）和获准的 `tools`。Work 和 Explore 共享主世界。Liver 始终只有编号 `0` 的临时角色，`time`、`running`、身体点和截图均来自独立预览。切换工作区或角色后重新查询。
3. 用 `expression_list` 获取手动表情。`actor` 默认当前角色，`offset` 从 0 开始，`limit` 默认为 50，最大 100。返回 `total` 和 `items`，每项含表情页编号 `id`、名称 `name`、显示名 `label` 和选中状态 `selected`。编号可能不连续。`actor_read` 返回的 `faces` 单独列出可用的 Nerve 通道。
4. 在 Liver，若列表中有编号 `4`，可调用 `expression_preview` 并传入 `{"id":4,"intensity":75}`。强度为 0 到 100 的整数，0 清除形变。工具会切到表情页并同步强度条，遇到行为页、部件或配件草稿、抬腕演示或手动拖动时会拒绝切换。位移超出预览范围时会清除形变并报错。
5. 用 `scene_read` 返回的 `preview` 核对当前编号和强度，或用 `viewport_capture` 获取 JPEG 和对应的模拟时间。手动调整强度也可读回。离开表情页会清除预览，收藏、绑定和保存仍由用户在 [Liver](../guide/liver.md) 操作。
