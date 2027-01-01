# BaseGravity MCP 服务

[项目首页](../../README.md) · [文档目录](../README.md)

在 Work 里连上 MCP 后，可以让 Agent 查看角色姿势、截取视口，或运行脚本、单步推进模拟。刚导入角色时，也可以留在 Liver，让 Agent [试一遍表情](#从导入到表情预览)。

## 使用前准备

- **工作台**　标准安装包和浏览器便携版都不含 MCP 服务。已发布的构建 51 只支持在 Work 里使用 MCP。要在 Liver 或 Explore 里使用，请用当前源码构建工作台和服务。
- **本机服务**　浏览器版需要 Node.js 22 或以上版本、npm 和 [Python 3](../development/building.md#使用现有运行时)。使用[带 MCP 的 macOS 开发版](../../platforms/macos/README.md#local-mcp-build)时，直接打开应用，跳到下面的配对步骤。
- **客户端**　需要支持 Streamable HTTP 和 Bearer 令牌。服务只监听本机回环地址，一次连接一个工作台窗口。

## 启动与授权

### 启动浏览器版

在仓库根目录运行下面两条命令。第一条安装依赖，首次使用时运行一次即可。

```sh
npm ci --prefix packages/mcp --ignore-scripts
npm run mcp
```

打开终端显示的地址，默认是 `http://127.0.0.1:7612/`。使用期间请保留终端窗口。

### 配对客户端

1. 点 Work 底栏的 **MCP → 启动服务**。如果已经打开了离线开发页，在面板里填入终端显示的配对码，点「连接服务」。
2. 在面板里复制「服务地址」和「Bearer 令牌」。在本机 Agent 客户端中选择 Streamable HTTP，填入以 `/mcp` 结尾的地址和令牌。配对码只给工作台用。
3. 连接后，在 Work、Liver 或 Explore 底栏点「MCP」都能调整权限。按 **Esc** 关闭面板。切换工作区不用重新配对。

> [!IMPORTANT]
> 只读客户端也能看到模型名称、Work 草稿源码、事件和视口截图。联网的 Agent 可能把这些内容随会话发到外部。请只把令牌交给可信的客户端。

| 面板选项 | Agent 可以做什么 |
| --- | --- |
| 都不勾选 | 只在 Work 查看场景、角色身体点、表情、Nerve 补全、脚本和事件，截取三维视口 |
| 允许在 Work 编辑和运行脚本、控制模拟 | 切换角色、写草稿、装载或停止脚本、发消息，控制世界播放、暂停、单步和重置 |
| 允许读取 Liver 和 Explore 的角色与视口 | 查看这两个工作区里的角色、表情和模拟时间，截取当前视口。刚导入、还没保存的角色也能看到 |
| 允许在 Liver 临时预览表情 | 勾选上一项后可开启。Agent 可以选表情、调强度。Explore 仍然只读 |

取消读取 Liver 和 Explore 时，表情预览权限也会关闭。取消 Work 控制时，工作台会中断单步模拟，停止由 MCP 启动且仍在运行的脚本。点「停止服务」会清空勾选项，旧令牌随即失效。用浏览器时，回到终端按 **Ctrl+C** 退出网页服务。

## 从导入到表情预览

在 Work 的资产库点「选择文件」，导入一个带表情的人形 GLB。首次导入会打开 Liver。点底栏「MCP」，勾选读取 Liver 和 Explore、临时预览表情这两项。**只试表情，不用勾选 Work 脚本控制。**

以张嘴为例，依次调用下面的工具。每次等上一个工具返回后再继续。

| 工具 | 操作与预期结果 |
| --- | --- |
| `scene_read` | 确认 `workspace` 是 `liver`，`tools` 里有 `expression_preview`。 |
| `expression_list` | 在 `items` 里找张嘴的表情，例如 `jawOpen`。记下它的 `id`。遇到同名表情，按 Liver 左侧的编号区分。 |
| `expression_preview` | 假设编号是 `0`，传入 `{"id":0,"intensity":75}`。Liver 会切到「表情」，选中这一项，右侧强度条显示 75%。 |
| `viewport_capture` | 取回当前视口的 JPEG 和模拟时间。把强度调到 `0` 清除预览，再截一张就能对照。 |

也可以自己拖动强度条，再让 Agent 用 `scene_read` 查看 `preview` 里的编号和强度。离开表情页会清除形变。回到表情页时仍选中原来那一项，强度为 0%。模型导入、收藏、绑定和资产保存仍在[工作台](../guide/liver.md)里操作。

## 工具参数

切换工作区或角色后，先用 `scene_read` 查看 `workspace` 和 `tools`。`work` 与 `explore` 共用主世界。`liver` 里只有编号 `0` 的预览角色，模拟时间、播放状态、身体点和截图都来自独立预览。

| 工具 | 参数 | 返回值或效果 |
| --- | --- | --- |
| `scene_read` | 无 | `workspace`、`tools`、角色列表、模拟时间和播放状态。Liver 另有 `tab` 和 `preview` |
| `actor_read` | `actor` 默认为当前角色 | 身体点坐标（米）、动作状态和 Nerve 能驱动的表情通道 `faces` |
| `expression_list` | `actor` 默认为当前角色。`offset` 从 0 开始，`limit` 默认 50，范围 1–100 | `total` 是表情总数。`items` 包含编号 `id`、名称 `name`、显示名 `label` 和选中状态 `selected`。编号可能跳号 |
| `viewport_capture` | `width` 默认 800，范围 160–1280 像素 | 当前三维视口的 JPEG 和帧信息，不含操作面板 |
| `expression_preview` | `id` 取自当前角色的 `expression_list`，`intensity` 为 0–100 的整数 | 仅限 Liver。返回 `workspace`、`id` 和 `intensity`。传 0 清除形变 |

### Work 脚本与模拟

- `script_write` 默认新建草稿。覆盖同名草稿要传 `replace: true`，传 `save: true` 会把全部 Work 草稿保存到本机。脚本沿用 Work 的隔离执行器。
- `simulation` 只在 Work 可用。把工作台放在前台，传入 `{"action":"step","steps":4}`，世界会前进 4 步后暂停。每步为 1/120 秒，一次可走 1 至 120 步。单步途中切到 Explore 或打开 Liver，会取消剩余步数并暂停主世界。回到 Work 后，点播放键继续。重置世界需要 `confirmReset: true`。

## 常见问题

| 现象 | 检查方法 |
| --- | --- |
| 导入 GLB 后找不到角色 | 检查人形骨架是否可识别。作为[静态物件](../guide/characters.md#格式与兼容范围)放入的 GLB 没有角色表情 |
| 已授权，`tools` 中却没有 `expression_preview` | 离开「行为」页，结束部件或配件编辑、抬腕演示或手动拖动，再查 `scene_read` |
| Work 的控制工具暂时消失 | 松开正在拖动的角色，再查 `scene_read`。原有授权仍然有效 |
| 提示表情位移超出预览范围 | Liver 会保留选中项并清除形变。强度条和 `preview.intensity` 都回到 0。切换播放状态或清除预览后，仍会显示提示并禁用该项的收藏按钮 |

---

本文档由 OpenAI Codex 辅助编写。[测试环境与验证范围](../development/completed.md#2026-12-31--mcp-权限与表情预览回归)
