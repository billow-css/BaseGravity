# 源码结构与拆分约定

[项目首页](../../README.md) · [文档目录](../README.md) · [内核构建](../../kernel/README.md)

更新于 2026-12-16。本文对应函数拆分后的工作区。

项目源代码单文件上限为 500 行。`npm run check:source` 检查网页入口、JavaScript、C++、头文件和样式；`npm test` 自动执行同一检查。检查包含生成的 JavaScript；`node_modules`、模型及二进制资产不在检查范围内。

## 顶层目录

| 位置 | 职责 |
| --- | --- |
| `index.html` | 页面容器、原始控件和经典脚本加载清单。 |
| `src/pmx.js`、`tools/import.js` | PMX 解析与 VRM / GLB / FBX 转换。 |
| `hybrid/` | WebGL 2 绘制、拾取、动作数据与应用交互。 |
| `desktop/` | 场景、模型库、工作区、Liver 与内核宿主桥接。 |
| `kernel/` | JavaScript / C++ 求解源码和编译工具。 |
| `tools/`、`tests/` | 生成器、代码约束与程序化回归。 |
| `doc/`、`licenses/` | 文档、任务规划和依赖许可。 |

## 浏览器交互

项目保留经典脚本加载方式，可以通过 `file://` 离线打开。`index.html` 是加载顺序的唯一入口。

`hybrid/app/` 按完整函数划分职责：

| 文件 | 职责 |
| --- | --- |
| `actions.js` | 应用动作分发与可选按钮绑定，不依赖按钮触发业务逻辑 |
| `camera.js`、`navigation.js` | 相机投影、飞行及玩家移动 |
| `carry.js`、`hands.js` | 抱持、掌心接触及牵手选择 |
| `grab.js`、`release.js` | 抓取、旋转、冻结及释放 |
| `face.js`、`touch.js` | 表情拖动、右键推压和抚摸 |
| `controls.js`、`parameters.js` | 主动模式状态及物理参数 |
| `inspection.js`、`overlay.js` | 角色信息、交互读数及辅助绘制 |
| `frame.js`、`import.js` | 主循环与模型导入 |

这些文件先声明函数，不在加载时启动场景。随后按原有次序运行三个初始化入口：

1. `hybrid/app.js`：共享状态、控制项和键盘事件。
2. `hybrid/app/input.js`：指针、触摸及滚轮事件。
3. `hybrid/app/start.js`：视口状态、导入事件和渲染启动。

函数仍共享应用作用域。增加依赖时，应让函数声明先于初始化入口加载；避免在函数文件中添加顶层副作用或重复声明全局名称。加载顺序和重复声明由 `tests/modules.test.cjs` 检查。

### 修改页面按钮

`index.html` 中的动作按钮可以按需移除。初始化通过 `bindAppButton(id)` 绑定存在的按钮；工具栏和其他调用者通过 `runAppAction(id)` 执行动作，不通过隐藏按钮的 `.click()` 转发。按钮缺失时跳过文字、状态和观察器更新，键盘操作继续使用原有动作函数。

- `play`、`push`、`reset` 被移除时，桌面对应的 `do-*` 工具栏按钮也不再生成。
- `single`、`folder`、`ball`、`home`、姿态选择及 VMD 按钮均允许省略。删除入口不会自动删除已有的动作或文件输入能力。
- 资产库、设置、视角切换等动态按钮在 `desktop/park.js` 构建；修改这些按钮需修改对应构建代码。原始 `playerToggle` 可以移除，独立的飞行 / POV 工具栏继续直接调用视角动作。
- 视口、画布、文件输入、参数输入及面板容器仍是应用结构的一部分；按钮可选不表示可以删除任意 DOM 节点。
- 新增按钮同样使用动作分发或直接调用业务函数，绑定和状态更新时处理按钮缺失。`tests/buttons.test.cjs` 覆盖逐个移除、同时移除、键盘播放、导入失败恢复和 VMD 状态同步。

## 桌面界面

- `desktop/park.js`：工作区布局、工具栏和检查器初始化。
- `desktop/park/pov.js`：POV 鼠标与准星控制器。
- `desktop/park/context.js`：静态资产属性及角色上下文菜单。
- `desktop/liver.js`：Liver 会话、历史记录、预览相机和模拟循环。
- `desktop/liver/parts.js`：部件与配件的创建、修改及草稿提交。
- `desktop/liver/tree.js`：骨骼、部件与网格树和选择操作。
- `desktop/liver/inspector.js`：选择项的物理属性与绑定编辑。

Liver 模块通过会话的访问器读取和更新当前状态，支持撤销、重做或重绑定后替换选择及角色对象。每次打开预览都有独立模块实例；不要缓存一次性的 `session`、`selected` 或 `draft` 副本。

## 物理内核

`kernel/js/rig.js` 和 `kernel/js/surface.js` 保留初始化顺序与公开接口，完整辅助函数按职责移入各自同名目录。

- `rig/`：姿态锁定、手指、头颈、附属链、脊柱、蒙皮、雕像、注视、动画兼容、起身、支撑、平衡、碰撞、关节、抓取及积分步进。
- `surface/`：形态键、外力、布料、层间接触、局部接触、显示输出及拾取。

入口使用如下构建标记：

```js
// #include "rig/neck.js"
```

`tools/source-files.cjs` 在编译前递归展开标记，并拒绝循环引用。片段在入口所在的词法作用域内组合，能够直接共享求解状态；它们不是独立执行的浏览器脚本。此方式保留原有闭包及每帧分配行为，不为求解循环引入代理或额外状态复制。

修改后运行：

```sh
npm run build:kernel
npm test
```

新增求解函数应完整放入所属片段；入口保留必要的初始化、少量构建辅助函数、构建标记和公开返回接口。新片段需要在对应入口添加标记，不需要修改编译器的源码拼装顺序。

## 生成产物

- `desktop/loaders.js` 由 `tools/import.js` 和 Three.js 解码依赖构建。`npm run build` 重建；依赖许可保存在配套的 `desktop/loaders.js.LEGAL.txt`，发布时一起保留。模板字符串转为普通字符串，避免生成代码因内嵌着色器文本产生大量物理行。
- `desktop/physics-data.js` 是两份 WASM 的离线 Base64 副本。`npm run pack:physics` 重建，按 1024 字符编码块保存数据；无需手工拆改二进制内容。
- `desktop/solver.js` 与两份 WASM 通过 `npm run build:kernel` 重建。

请修改生成器或对应源码，再重建产物，不要直接编辑生成文件。

## 修改后的检查

| 修改范围 | 建议执行 |
| --- | --- |
| 应用交互或 Liver | `npm test`，并按操作路径检查真实界面。 |
| 模型导入转换 | `npm run build`，再运行 `npm test`。 |
| JavaScript / C++ 内核或桥接 | `npm run build:kernel`，再运行 `npm test`。 |
| 仅更新 WASM 离线副本 | `npm run pack:physics`，核对 `tests/parallel.test.cjs` 的嵌入字节测试。 |
| 仅文档 | 检查相对路径、章节锚点和 `git diff --check`；不需要重建内核。 |

运行时脚本、WASM、离线副本和导入器许可文件应配套分发。应用仍使用共享经典脚本作用域，这次拆分没有把应用转换为 ES Modules。
