# 源码结构与拆分约定

[项目首页](../../README.md) · [文档目录](../README.md) · [内核构建](../../kernel/README.md)

更新于 2026-12-19。本文对应函数拆分后的工作区。

项目源代码单文件上限为 500 行。`npm run check:source` 检查网页入口、JavaScript、C++、头文件和样式；`npm test` 自动执行同一检查。检查包含生成的 JavaScript；`node_modules`、模型及二进制资产不在检查范围内。

## 顶层目录

| 位置 | 职责 |
| --- | --- |
| `index.html` | 最小 HTML 入口、样式引用及经典脚本加载顺序；不再内嵌应用界面。 |
| `platforms/macos/`、`platforms/windows/` | 桌面包装器与平台分发说明；生成包位于 Git 忽略的 `platforms/dist/`。 |
| `desktop/shell.js`、`desktop/shell.css` | 运行时 DOM 骨架、必须保留的设置控件及基础界面样式。桌面动作工具栏由 `desktop/park.js` 创建。 |
| `src/pmx.js`、`tools/import.js` | PMX 解析与 VRM / GLB / FBX 转换。 |
| `hybrid/` | WebGL 2 绘制、拾取、动作数据与应用交互。 |
| `desktop/` | 场景、模型库、工作区、Liver 与内核宿主桥接。 |
| `kernel/` | JavaScript / C++ 求解源码和编译工具。 |
| `tools/`、`tests/` | 生成器、代码约束与程序化回归。 |
| `doc/`、`licenses/` | 文档、任务规划和依赖许可。 |

## 浏览器交互

项目保留经典脚本加载方式，可以通过 `file://` 离线打开。`index.html` 是加载顺序的唯一入口：它先通过 `desktop/shell.js` 创建运行时 DOM，再按声明顺序加载应用函数与初始化入口。页面参数控件集中在 shell 模板供模拟器读取；替换视图和工具栏由桌面模块创建。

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

### 修改页面与按钮

`index.html` 不包含旧版按钮、面板或内联样式。运行时结构集中在 `desktop/shell.js`，基础样式在 `desktop/shell.css`；无需通过保留旧 HTML 按钮来间接执行应用动作。

- 播放、重置、推力、导入、视角复位等真实按钮由 `desktop/park.js` 创建，通过 `runAppAction(id)` 执行动作。修改入口布局或删除这些按钮，改对应桌面构建代码。
- `actions.js` 负责动作分发，键盘操作继续调用业务函数。`bindAppButton(id)` 只绑定存在的 shell 按钮；保留的姿态及 VMD 按钮也允许省略。
- shell 保留视口、画布、文件输入、参数输入及面板容器。这些节点仍被应用读取和桌面面板使用，修改时同步调整调用者，不能直接当作无用布局删除。
- 创建 DOM 的脚本必须先于 `hybrid/app.js` 执行。保持同步经典脚本加载，支持 `file://` 离线打开，不额外请求 HTML 片段。
- `tests/buttons.test.cjs` 检查最小 index、shell 初始化顺序、按钮省略、键盘播放、导入失败恢复与 VMD 同步；`tests/modules.test.cjs` 检查脚本加载和共享作用域。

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

### Kernel 2.0 独立实验

[`kernel/lab/`](../../kernel/lab/) 的原生实验入口独立运行。主世界通过 `world.cpp` 复用 K6 头文件，`world-contact.h` 接入场景接触。下表按职责定位源码。核查实际运行路径见[架构审计](../technical/kernel-audit.md)，运行命令见[验证入口](../../kernel/README.md#验证入口)。

| 职责 | 文件与用途 |
| --- | --- |
| K0–K5 基线与二维夹具 | `baseline.cjs` 对照 1.x，`contact.h`、`hinge.h`、`balance.h`、`coordination.h`、`flexible.h` 分别处理接触、铰链、支撑、协调与柔性。`probe.cpp`、`*-probe.h`、`run.cjs` 负责检测和报告 |
| K6.1 资产接入 | `assets.cjs` 导入和映射，`asset.cpp` 求解局部链，`preview.cjs` 输出本机回放 |
| K6.2 三维传力 | `body3.cjs` 构建节点并映射蒙皮，`body3.cpp` 运行弹性支撑试验。三维向量见 `vector3.h` |
| K6.3 落地与限位 | `drop.cjs` 和 `drop.cpp` 负责无支架节点落地。沙盒的 `joint-envelope.h` 负责联合限位，`arm-contact.h` 处理手臂及可选腿部自接触 |
| K6.4 主动控制 | `articulated.h` 负责广义坐标、质量矩阵、驱动和接触。`active.cpp`、`walk.cpp` 分别验证单步和连续换撑。`compliance.h` 处理让位及旧跟步路径，`motion.h` 为两种跟步控制共用方向、步时与步幅规划，`traction.h` 负责物理牵引，`stance-plan.h` 依据支撑预测修正落脚、承重交接和制动，`traction-check.cjs` 对照四档控制、辅助开关、输入频率及左右手持续牵引 |
| K6.4 与 K6.5 交接 | `support-sense.h` 估算承重及余量，`support-planner.h` 筛选动作，`support-coordinator.h` 生成关节参考。`planner-check.cjs` 验证轨迹与换姿，`protection-check.cjs` 和 `protection-check.cpp` 对照四向跌倒。见[协同说明](../technical/support-planner.md) |
| K6.5 姿势与恢复 | `active.cpp` 另含标准代理低位恢复。`support.cjs` 拟合并重定向，`support.cpp` 运行低位对照，`support-control.h` 协调支撑、让位和步态，`attention.h` 提供站姿及头颈注视目标，`posture.h` 管理沙盒换姿 |
| K6.6 柔性资产 | `tail-playback.cjs` 单向回放，`tail-contact.h` 联合求解。`cloth-contact.h` 和 `garment-contact.h` 处理双层试片及局部曲面，`garment-map.cjs` 提取局部资产。`outfit-map.cjs`、`outfit-surface.h`、`outfit.cpp` 负责整衣映射、接触与离线校正 |
| K6.7 实时与装配 | `sandbox.html`、`sandbox-view.js` 收集输入并显示。`sandbox.cjs` 管理本机服务，`sandbox-engine.cjs` 负责会话和状态解码，`sandbox.cpp` 推进原生求解。`assembly.cpp`、`assembly.cjs` 负责离线装配，`integration.cjs`、`output.cjs` 核对并隔离各次报告 |

### 主世界切换

- `desktop/world-map.js` 供原生试验的 Node 宿主和浏览器共享尺寸拟合、限位及蒙皮映射。局部衣片提取仅供试验使用。
- `desktop/world-data.js` 由 `npm run build:world` 生成。`desktop/world.js` 管理角色实例、单批次后台求解和回退。`desktop/world-panel.js` 在工作区装配后挂接选项与偏好。
- `kernel/js/rig/chains.js` 的 `stepChains` 供主世界 2.0 复用 1.x 的其他附属链。主尾链由 `kernel/lab/tail-contact.h` 与 2.0 骨架共同求解。更新此入口需要重建 `solver.wasm` 与离线副本。
- `desktop/scene.js`、`desktop/studio.js` 负责注册与释放。`hybrid/app/frame.js` 协调渲染和固定步长。接口及限制见[主世界双内核](../technical/kernel.md#主世界双内核)。

### 桌面物理源码

- `rig/`：姿态锁定、手指、头颈、附属链、脊柱、蒙皮、雕像、注视、动画兼容、起身、支撑、平衡、碰撞、关节、抓取及积分步进。单臂试验在 [arm-drive.js](../../kernel/js/rig/arm-drive.js) 中实现，支撑估计、捕获点与步长限制见 [footing.js](../../kernel/js/rig/footing.js)，髋膝踝试验见 [leg-drive.js](../../kernel/js/rig/leg-drive.js)，步态协调见 [coordination.js](../../kernel/js/rig/coordination.js)，六阶段速度适配和蹬地见 [pace.js](../../kernel/js/rig/pace.js)，注视和头颈待机见 [attention.js](../../kernel/js/rig/attention.js)，手指交互与待机见 [hands.js](../../kernel/js/rig/hands.js)。
- E5 隔离实验（仅用于测试），地面姿势匹配、等待与起身退避见 [posture.js](../../kernel/js/rig/posture.js)，承压、落座、双手前放、收腿和脚部待机见 [seat.js](../../kernel/js/rig/seat.js)，分段起身见 [rise-route.js](../../kernel/js/rig/rise-route.js)。由 [posture-kernel.cjs](../../tests/posture-kernel.cjs) 单独组合；桌面内核不加载这三个片段。
- `surface/`：形态键、外力、布料、层间接触、局部接触、显示输出及拾取。动态衣物接触分别见 [garment.js](../../kernel/js/surface/garment.js) 和 [garment.h](../../kernel/native/garment.h)。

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
