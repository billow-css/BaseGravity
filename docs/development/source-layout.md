# 源码结构与拆分约定

[项目首页](../../README.md) · [文档目录](../README.md) · [内核构建](../../engine/README.md)

路径以仓库根目录为基准。运行和重建步骤见[构建指南](building.md)。

项目源代码单文件上限为 500 行。`npm run check:source` 检查网页入口、JavaScript、C++、头文件、TypeScript 声明、样式、Swift、Python 和 Rust；`npm test` 自动执行同一检查。检查包含生成的 JavaScript；`node_modules`、模型及二进制资产不在检查范围内。

## 顶层目录

| 位置 | 职责 |
| --- | --- |
| [index.html](../../index.html) | 浏览器入口，按依赖顺序载入样式和经典脚本。 |
| [src/](../../src/) | 应用生命周期、Work、Explore、Liver、场景管理、脚本编辑器和共享界面。交互素材及来源见[素材说明](../../src/assets/interaction/README.md)。 |
| [engine/](../../engine/README.md) | 物理内核、Soma 被动接口、Nerve 主动控制、动作执行、格式转换和渲染。 |
| [runtime/](../../runtime/) | 随源码提供的离线文件和[内核清单](../../runtime/manifest.json)。按生成器重建，保留离线启动能力。 |
| [platforms/](../../platforms/README.md) | `web/` 生成便携版，`desktop/` 负责工作台打包、外壳及更新，`macos/`、`windows/` 和 `ipad/` 分别维护原生宿主。 |
| [packages/](../../packages/) | 独立的 [Physics SDK](../../packages/physics-sdk/README.md) 和[本机 MCP 服务](../api/mcp.md)，各自维护包描述。 |
| [tools/](../../tools/) | `build/` 为构建和编译工具，`validation/` 检查代码约束，`experiments/` 保存独立的物理与动画实验。 |
| [tests/](../../tests/) | `unit/` 单元测试、`integration/` 集成测试、`regression/` 回归测试、`compatibility/` 兼容性测试。共享辅助文件放 `fixtures/`。 |
| [docs/](../README.md) 与 [licenses/](../../licenses/) | 使用、接口、架构、研发与设计文档，以及依赖许可。 |
| `dist/` | 本地构建的单文件页面、原生包、控制库和中间产物。SDK 成品另在 `packages/physics-sdk/dist/`。均由 Git 忽略。 |
| `local/` | 本机示例、独立动作预览及平台开发产物。常规构建和自动化测试均无需此目录。 |

资源和路径变更时同步检查网页入口、[工作台打包](../../platforms/desktop/build.py)、[便携版白名单](../../platforms/web/build.py)及[目录回归](../../tests/integration/workspace-layout.test.cjs)。旧版便携包按所选标签内的路径读取。

## 浏览器交互

项目保留经典脚本加载方式，可以通过 `file://` 离线打开。`index.html` 是加载顺序的唯一入口：它先通过 `src/ui/components/shell.js` 创建运行时 DOM，再按声明顺序加载应用函数与初始化入口。页面参数控件集中在 shell 模板供模拟器读取；替换视图和工具栏由桌面模块创建。

浏览器模块按操作归属放置，脚本按完整函数拆分。

| 目录 | 职责 |
| --- | --- |
| `src/app/bootstrap/`、`src/app/events/`、`src/app/state/` | 初始化、主循环、输入、应用动作、参数和检查状态。 |
| `src/app/camera/` | 相机投影、飞行、玩家移动及牵手目标更新。 |
| `src/explore/interaction/` | 抱持、触碰、牵手、旋转、冻结和释放。[手势](../../src/explore/interaction/gestures.js)复用 [Nerve 手臂求解](../../engine/nerve/control/nerve-arms.js)。 |
| `src/scene/`、`src/ui/` | 模型库、场景和角色，界面骨架、通用控件、表情拖动及辅助绘制。 |
| `src/editor/` | Work 和 Liver 共享的脚本编辑、文件操作与补全。 |

这些文件先声明函数，不在加载时启动场景。随后按原有次序运行三个初始化入口：

1. `src/app/bootstrap/app.js`：共享状态、控制项和键盘事件。
2. `src/app/events/input.js`：指针、触摸及滚轮事件。
3. `src/app/bootstrap/start.js`：视口状态、导入事件和渲染启动。

函数仍共享应用作用域。增加依赖时，应让函数声明先于初始化入口加载；避免在函数文件中添加顶层副作用或重复声明全局名称。加载顺序和重复声明由 `tests/compatibility/modules.test.cjs` 检查。

### 修改页面与按钮

`index.html` 不包含旧版按钮、面板或内联样式。运行时结构集中在 `src/ui/components/shell.js`，基础样式在 `src/ui/styles/shell.css`；无需通过保留旧 HTML 按钮来间接执行应用动作。

- 播放、重置、推力、导入、视角复位等真实按钮由 `src/app/park.js` 和 `src/app/workspace.js` 创建，通过 `runAppAction(id)` 执行动作。修改入口布局或删除这些按钮，改对应桌面构建代码。
- `actions.js` 负责动作分发，键盘操作继续调用业务函数。`bindAppButton(id)` 只绑定存在的 shell 按钮；保留的姿态及 VMD 按钮也允许省略。
- shell 保留视口、画布、文件输入、参数输入及面板容器。这些节点仍被应用读取和桌面面板使用，修改时同步调整调用者，不能直接当作无用布局删除。
- 创建 DOM 的脚本必须先于 `src/app/bootstrap/app.js` 执行。保持同步经典脚本加载，支持 `file://` 离线打开，不额外请求 HTML 片段。
- `tests/integration/buttons.test.cjs` 检查最小 index、shell 初始化顺序、按钮省略、键盘播放、导入失败恢复与 VMD 同步；`tests/compatibility/modules.test.cjs` 检查脚本加载和共享作用域。

## 桌面界面

- `src/app/park.js`：工作区布局、工具栏和检查器初始化。
- [工作区](../../src/app/workspace.js)管理 Work、Explore、抽屉、视口显示、键盘焦点和世界控制。样式在 `src/ui/styles/workspace.css`，视口工具和手势复用 [图标库](../../src/liver/liver-icons.js)。Work 和 Explore 共用 [桌面入口](../../src/app/park.js)创建的像素立方体，应用图标构建也读取此图形。
- [Work](../../src/work/work.js)与[同目录样式](../../src/work/work.css)管理空场景入口、脚本分栏、控制状态采样和时间轴折叠。[视口与相机](../../src/work/viewport/work-view.js)及[样式](../../src/work/viewport/work-view.css)管理 Work 与 Explore 共用的顶栏场景菜单、视口工具位置，以及 Work 相机、状态栏和投影标记。[面板](../../src/work/inspector/work-panels.js)组织场景树、控制器、手部距离和控制台。主循环分发更新，切换工作区时移交同一套世界播放控件。
- [场景](../../src/scene/scene.js)与[场景读写](../../src/app/studio.js)共同校验 `.bgscene` 中的手指姿态。每指前五项为屈伸、分指、两项速度和放松计时。第六项可省略、为空或保存播放权重与各指节的三维旋转向量。恢复前核对手指数和每指的有效关节数。
- [脚本编辑与运行](../../src/editor/javascript/nerve-editor.js)及[共用样式](../../src/editor/javascript/nerve-editor.css)供 Work 和 Liver 复用，包含行号、着色、查找和可编辑的控制文件。[本地补全](../../src/editor/completion/nerve-complete.js)与[候选列表样式](../../src/editor/completion/nerve-complete.css)按文件和光标位置提示，不执行源码。[文件操作](../../src/editor/files/nerve-files.js)与[样式](../../src/editor/files/nerve-files.css)处理文件名、菜单和缩进。Work 在本机保留文件列表和上次保存的入口，兼容原单文件草稿。
- [脚本模板与分派程序](../../src/liver/behavior/programs.js)生成 Work 独立示例、行为源码、`events.js` 和 `poses.js`，按文件选择已许可版本。[兼容接入](../../src/work/scripts/nerve-motion.js)处理玩家牵引时的局部轨道、表情和旧脚本请求。通信格式见[脚本局部驱动](../architecture/kernel.md#脚本局部驱动)。
- [行为页](../../src/liver/behavior/behavior.js)与[样式](../../src/liver/behavior/behavior.css)管理桌面六页共同布局、规则编辑、模拟玩家和独立预览。[规则](../../src/liver/behavior/rules.js)负责默认值、字段范围和当前窗口的脚本许可。行为脚本在 `rules[].source`，共用文件在 `shared`，`names` 保存共用模块的显示名或删除标记 `null`。这些字段属于角色的 `behavior`。`src/app/studio.js` 将 `profile.behavior` 随资产及场景保存。
- [时间轴](../../src/work/timeline/timeline.js)将动作播放控件接入 `engine/animation/motion/motion.js`。RAW 和 OUTPUT 使用离线警告，[实时采样](../../engine/animation/motion/live-strip.cjs)通过 `world-frame.cjs` 加入动作包。
- [Explore 鼠标与准星](../../src/explore/player/pov.js)管理捕获和释放。浏览器及 Windows 使用 Pointer Lock。Mac 通过 `platforms/desktop/controls.js` 和 `Bridge.swift` 调用 [ExploreWindow](../../platforms/macos/ExploreWindow.swift)，窗口合并相对位移，网页沿用同一套转向和抓取逻辑。
- [Explore 互动](../../src/explore/explore.js)处理邀请、手势和取消。玩家确认手势后向 `window` 派发可取消的 `basegravity:gesture` 事件，详情包含 `actor`、`gesture`、`grip` 和 `responding`。场景脚本调用 `preventDefault()` 可接管默认回应。[界面](../../src/explore/hud/explore-hud.js)和 [样式](../../src/explore/hud/explore.css)管理准星颜色、底栏反馈与手势轮盘。[第一人称手套](../../src/explore/player/player-hands.js)复用主渲染器，不加入场景物理。
- `src/ui/components/context.js`：静态资产属性及角色上下文菜单。
- [配件分组与显隐](../../src/scene/objects/groups.js)维护普通配件、备用材质、场景和资产档案的显隐字段。Liver 网格页和对象菜单共用这一规则。
- [Liver](../../src/liver/liver.js) 管理编辑会话、历史记录和模拟循环。[预览模块](../../src/liver/preview.js)负责选区取景、相机投影和 MCP 读取。视口显示和截图使用同一套投影。
- `src/liver/inspector/parts.js`：部件与配件的创建、修改及草稿提交。
- `src/liver/tree.js` 管理骨骼、部件和网格的选择，也负责按编号选中表情。
- `src/liver/inspector/inspector.js`：选择项的物理属性与绑定编辑。

Liver 模块通过会话的访问器读取和更新当前状态，支持撤销、重做或重绑定后替换选择及角色对象。每次打开预览都有独立模块实例；不要缓存一次性的 `session`、`selected` 或 `draft` 副本。

## BaseGravity MCP

- [工作台](../../src/app/mcp/mcp.js)收到请求时，先检查当前工作区和面板权限。`scene_read.tools` 和实际调用共用同一套手动操作检查。Work 和 Explore 共用主世界。Liver 通过 [studio.preview](../../src/app/studio.js) 取得[预览角色、时钟和画布](../../src/liver/preview.js)。只有能切换表情时，预览模块才提供 `setExpression`。
- MCP 和手动预览共用[表情列表](../../src/liver/tree.js)和[强度条](../../engine/animation/expression/expressions.js)。搜索时 GLB 和 VRM 会重新生成列表，选中项按表情编号匹配。`clearLiverExpression` 同时清除形变和预览强度，保留选中项。
- 脚本使用 Work 的草稿、控制库和 Worker。[主循环](../../src/app/bootstrap/frame.js)按单步请求限制物理步数。[进入 Explore](../../src/explore/interaction/carry.js) 时立即取消未完成的单步。打开 Liver 时也先取消，再记录关闭编辑器后要恢复的播放状态。面板样式见 [mcp.css](../../src/app/mcp/mcp.css)。
- [服务入口](../../packages/mcp/server.mjs)只监听 IPv4 本机回环地址。[连接管理](../../packages/mcp/bridge.mjs)区分工作台配对与客户端令牌。[工具定义](../../packages/mcp/tools.mjs)限定参数和操作范围。浏览器入口只提供打包后的单文件页，macOS 由 [应用进程](../../platforms/macos/MCP.swift)按需启动服务。
- 依赖和锁文件在 `packages/mcp/`，独立于主程序。连接与工具测试见 [test.mjs](../../packages/mcp/test.mjs)，工作区隔离和预览回归见 [mcp.test.cjs](../../tests/integration/mcp.test.cjs)。运行方法见[操作指南](../api/mcp.md#basegravity-mcp-服务)。

## Nerve Runtime

- [宿主和界面](../../src/work/scripts/nerve-session.js)管理动作库、场景、双人角色和返回的姿态。[Worker 入口](../../engine/nerve/runtime/worker.mjs)装载脚本、路由事件并推进模拟时钟。[求解会话](../../engine/nerve/runtime/session.mjs)将 Nerve 控制器和物理步接入主程序。见[运行机制](../architecture/kernel.md#nerve-runtime)。
- [构建入口](../../tools/build/build-nerve.cjs)通过 [Soma](../../engine/soma/) 与 [Nerve 原生控制库](../../engine/nerve/native/)生成被动与主动模块，再编译 [R3、组合场景](../../engine/nerve/reactor/)和[跨级地形](../../engine/animation/tracking/)所用的三份物理模块。`npm run build:nerve` 将脚本接口和 Worker 打包为 [nerve-data.js](../../runtime/nerve/nerve-data.js)。
- [控制](../../engine/nerve/control/)、[移动](../../engine/nerve/locomotion/)、[主动操作](../../engine/nerve/manipulation/)、[动作合成](../../engine/nerve/composition/)和[调度](../../engine/nerve/scheduler/)独立维护。[场景模块](../../engine/nerve/scenes/)使用同一运行时，模型和动作由用户提供。
- 调整控制库时同步核对补全与 [Worker 测试](../../tests/integration/nerve-runtime.test.cjs)。运行 `node --test tests/integration/nerve-runtime.test.cjs tests/integration/nerve-controls.test.cjs` 可检查接口覆盖、控制交接、图层与脚本元数据。

## 物理内核

`engine/physics/js/rig.js` 和 `engine/physics/js/surface.js` 保留初始化顺序与公开接口，完整辅助函数按职责移入各自同名目录。

### Kernel 2.0 独立实验

[`tools/experiments/physics/`](../../tools/experiments/physics) 的原生实验入口独立运行。主世界通过 [world.cpp](../../engine/physics/world/world.cpp) 复用 K6 头文件，`world-contact.h` 接入场景接触，[world-manipulation.h](../../engine/physics/world/world-manipulation.h) 处理身体旋转和固定点，回归见 [world-manipulation.test.cjs](../../tests/integration/world-manipulation.test.cjs)。下表按职责定位源码。核查实际运行路径见[架构审计](../architecture/kernel-audit.md)，运行命令见[验证入口](../../engine/README.md#验证入口)。

| 职责 | 文件与用途 |
| --- | --- |
| K0–K5 基线与二维夹具 | `baseline.cjs` 对照 1.x，`contact.h`、`hinge.h`、`balance.h`、`coordination.h`、`flexible.h` 分别处理接触、铰链、支撑、协调与柔性。`probe.cpp`、`tools/experiments/physics/*-probe.h`、`run.cjs` 负责检测和报告 |
| K6.1 资产接入 | `assets.cjs` 导入和映射，`asset.cpp` 求解局部链，`preview.cjs` 输出本机回放 |
| K6.2 三维传力 | `body3.cjs` 构建节点并映射蒙皮，`body3.cpp` 运行弹性支撑试验。三维向量见 `vector3.h` |
| K6.3 落地与限位 | `drop.cjs` 和 `drop.cpp` 负责无支架节点落地。沙盒的 `joint-envelope.h` 负责联合限位，`arm-contact.h` 处理手臂及可选腿部自接触 |
| K6.4 主动控制 | `articulated.h` 负责广义坐标、质量矩阵、驱动和接触。`active.cpp`、`walk.cpp` 分别验证单步和连续换撑。`compliance.h` 处理让位及旧跟步路径，`motion.h` 为两种跟步控制共用方向、步时与步幅规划，`traction.h` 负责物理牵引，`stance-plan.h` 依据支撑预测修正落脚、承重交接和制动，`traction-check.cjs` 对照四档控制、辅助开关、输入频率及左右手持续牵引 |
| K6.4 与 K6.5 交接 | `support-sense.h` 统一跟步与保护使用的抓点分类，估算承重及余量，`support-planner.h` 筛选动作，`support-coordinator.h` 生成关节参考。`planner-check.cjs` 验证轨迹与换姿，`protection-check.cjs` 和 `protection-check.cpp` 对照四向跌倒。见[协同说明](../architecture/support-planner.md) |
| K6.5 姿势与恢复 | `active.cpp` 另含标准代理低位恢复。`support.cjs` 拟合并重定向，`support.cpp` 运行低位对照，`support-control.h` 协调支撑、让位和步态，`attention.h` 提供站姿及头颈注视目标，`posture.h` 管理沙盒换姿 |
| K6.6 柔性资产 | `tail-playback.cjs` 单向回放，`tail-contact.h` 联合求解。`cloth-contact.h` 和 `garment-contact.h` 处理双层试片及局部曲面，`garment-map.cjs` 提取局部资产。`outfit-map.cjs`、`outfit-surface.h`、`outfit.cpp` 负责整衣映射、接触与离线校正 |
| K6.7 实时与装配 | `sandbox.html`、`sandbox-view.js` 收集输入并显示。`sandbox.cjs` 管理本机服务，`sandbox-engine.cjs` 负责会话和状态解码，`sandbox.cpp` 推进原生求解。`assembly.cpp`、`assembly.cjs` 负责离线装配，`integration.cjs`、`output.cjs` 核对并隔离各次报告 |

### 主世界动作适配

- [关节基准](../../engine/animation/motion/calibration.cjs)供动作规划、Liver 和主世界使用。[生成工具](../../tools/build/joint-header.cjs)写出[原生头文件](../../engine/physics/world/joint-calibration.h)。
- [动作源码](../../engine/animation/motion/)负责 PMX 骨架、蒙皮、轨迹与动作意图。[独立实验入口](../../tools/experiments/animation/)负责复现与检查，详见[VMD 技术说明](../architecture/pose-lab.md)。

- [动作面板](../../engine/animation/motion/motion.js)管理角色的 VMD 时钟与播放选项。[动作宿主](../../engine/animation/motion/playback.js)管理排队、取消、重新规划和轨迹采样。页面通过 `src/app/parallel.js` 共用离线内核绑定。
- [后台入口](../../engine/animation/motion/world-worker.cjs)重建角色副本，和独立预览共同使用[动作规划](../../engine/animation/motion/plan-track.cjs)处理可选源骨架、标注、整段求解与复核。[生成器](../../tools/build/build-motion.cjs)将依赖打包为 `runtime/animation/motion-data.js`。
- [经典驱动](../../engine/physics/js/rig/animation.js)处理 1.x 轨迹与外力。[2.0 采样器](../../engine/animation/motion/world-frame.cjs)使用[共享正向运动学](../../engine/animation/motion/forward.cjs)、[摆腿时机估计](../../engine/animation/motion/landing.cjs)和[上身方向前瞻](../../engine/animation/motion/upper-frame.cjs)，与规划脚本一起由 `npm run build:motion` 打包。
- [VMD 目标与收步](../../engine/physics/world/vmd-motion.h)、[动作控制](../../engine/physics/world/vmd-servo.h)和[肌肉增益与功率分配](../../engine/physics/world/motor-gains.h)由 `npm run build:world` 编译。[接入测试](../../tests/integration/world-motion.test.cjs)检查两套内核、后台批次、局部打断、暂停和卸载。

### 主世界切换

- `engine/physics/world/world-map.js` 供原生试验的 Node 宿主和浏览器共享尺寸拟合、限位及蒙皮映射。主世界与 Liver 通过 `engine/physics/world/world.js` 按角色选择身体求解器，复用 `world-map.js` 中的手指控制。交接回归见 [world-auto.test.cjs](../../tests/compatibility/world-auto.test.cjs)。局部衣片提取仅供试验使用。
- [三段式弹性回正](../../engine/physics/js/rig/bands.js)供经典骨架和两套内核的手指使用。[2.0 联合限位](../../engine/physics/world/joint-envelope.h)处理主体冲量与结构边界。`src/liver/inspector/inspector.js` 显示分区角度并同步改动，回归见 [joint-bands.test.cjs](../../tests/unit/joint-bands.test.cjs) 和 [world-kernel.test.cjs](../../tests/integration/world-kernel.test.cjs)。
- `engine/physics/js/rig/joints.js` 处理经典上臂转向，`engine/physics/world/articulated.h` 与 `arm-contact.h` 处理 2.0 上臂范围和直臂牵引。主世界共用 `engine/physics/js/rig/skin.js` 的掌面朝向与捩骨蒙皮，回归见 `tests/regression/arm-swivel.test.cjs`。
- `runtime/physics/world-data.js` 由 `npm run build:world` 生成。`engine/physics/world/world.js` 管理角色实例、单批次后台求解和回退。[兼容姿势交接](../../engine/physics/world/world-handoff.h)由 [交接测试](../../tests/integration/world-handoff.test.cjs)与 [世界测试](../../tests/integration/world-kernel.test.cjs)共用的 [样本](../../tests/fixtures/world-fixture.cjs)验证。`src/work/inspector/world-panel.js` 在工作区装配后挂接选项与偏好。
- [PMX 解析](../../engine/formats/pmx/pmx.js)定义基准表和模型目录。[脸颊与鼻翼求解](../../engine/physics/js/surface/facial.js)、[面部区域索引与唇部求解](../../engine/physics/js/surface/regions.js)由 `surface/morphs.js` 引入。[表情界面](../../engine/animation/expression/expressions.js)在对象菜单与 Liver 前加载，负责分组、选择互斥、预览和绑定。
- `src/ui/components/face.js` 将表情手势转换成头部局部锚点和视平面目标。`engine/physics/js/rig/traction.js` 解析表情与附属链的支撑、力臂和行程，供经典积分与 `engine/physics/world/world.js` 共用。2.0 的传力入口在 `engine/physics/world/world.cpp` 和 `traction.h`。
- `engine/physics/js/rig/chains.js` 的 `stepChains` 在被动模式下处理全部附属链。主动时由 `engine/physics/world/world-map.js` 预检主尾链，`engine/physics/world/world.js` 将合格的主尾链交给 2.0，其余链继续调用经典步进。修改经典链与快照恢复需要重建 `solver.wasm` 与离线副本。
- `src/app/recording/video.js` 负责玩家视角的倒计时、画面采集、编码和下载。`src/app/bootstrap/frame.js` 在主视口绘制前复用 WebGL 上下文绘制固定分辨率画面。
- [Anchor 存档原型](../architecture/anchor.md)的源码、样式、测试与页面保存在历史 ZIP 中。当前主程序不加载该原型。
- `engine/animation/baking/baker.js` 负责采样、局部变换、骨名映射和 VMD 写入。`src/work/inspector/baker-panel.js` 负责主世界录制、停止与下载。[Baker 回归](../../tests/integration/baker.test.cjs)检查格式、切换与后台采样。
- `src/scene/scene.js`、`src/app/studio.js` 负责注册与释放。`src/app/bootstrap/frame.js` 协调渲染和固定步长。接口及限制见[主世界双内核](../architecture/kernel.md#主世界双内核)。

### 桌面物理源码

- [侧躺互动](../architecture/kernel.md#侧躺主动互动)由 [side-rest.js](../../engine/physics/js/rig/side-rest.js) 选择动作并生成手臂、手指和表情目标。[step.js](../../engine/physics/js/rig/step.js) 处理手动接管，[player.js](../../engine/physics/js/player.js) 管理搭腿支撑。`surface/morphs.js` 和 `surface/display.js` 合成临时表情。

- `rig/`：姿态锁定、手指、头颈、附属链、脊柱、蒙皮、雕像、注视、动画兼容、起身、支撑、平衡、碰撞、关节、抓取及积分步进。单臂试验在 [arm-drive.js](../../engine/physics/js/rig/arm-drive.js) 中实现，支撑估计、捕获点与步长限制见 [footing.js](../../engine/physics/js/rig/footing.js)，髋膝踝试验见 [leg-drive.js](../../engine/physics/js/rig/leg-drive.js)，步态协调见 [coordination.js](../../engine/physics/js/rig/coordination.js)，六阶段速度适配和蹬地见 [pace.js](../../engine/physics/js/rig/pace.js)，注视和头颈待机见 [attention.js](../../engine/physics/js/rig/attention.js)，手指交互、待机与 VMD 逐指节驱动见 [hands.js](../../engine/physics/js/rig/hands.js)。[手指测试](../../tests/unit/finger-motion.test.cjs)覆盖不同节数、局部限位、拇指第 0 节、快速张手、手势接管与快照恢复。
- E5 隔离实验（仅用于测试），地面姿势匹配、等待与起身退避见 [posture.js](../../engine/physics/js/rig/posture.js)，承压、落座、双手前放、收腿和脚部待机见 [seat.js](../../engine/physics/js/rig/seat.js)，分段起身见 [rise-route.js](../../engine/physics/js/rig/rise-route.js)。由 [posture-kernel.cjs](../../tests/fixtures/posture-kernel.cjs) 单独组合；桌面内核不加载这三个片段。
- `surface/`：形态键、外力、布料、层间接触、局部接触、显示输出及拾取。动态衣物接触分别见 [garment.js](../../engine/physics/js/surface/garment.js) 和 [garment.h](../../engine/physics/native/garment.h)。

入口使用如下构建标记：

```js
// #include "rig/neck.js"
```

`tools/build/source-files.cjs` 在编译前递归展开标记，并拒绝循环引用。片段在入口所在的词法作用域内组合，能够直接共享求解状态；它们不是独立执行的浏览器脚本。此方式保留原有闭包及每帧分配行为，不为求解循环引入代理或额外状态复制。

修改后运行：

```sh
npm run build:kernel
npm test
```

新增求解函数应完整放入所属片段；入口保留必要的初始化、少量构建辅助函数、构建标记和公开返回接口。新片段需要在对应入口添加标记，不需要修改编译器的源码拼装顺序。

## 生成产物

- `runtime/loaders/loaders.js` 由 `engine/formats/import.js` 和 Three.js 解码依赖构建。`npm run build` 重建；依赖许可保存在配套的 `runtime/loaders/loaders.js.LEGAL.txt`，发布时一起保留。模板字符串转为普通字符串，避免生成代码因内嵌着色器文本产生大量物理行。
- `runtime/physics/physics-data.js` 是两份 WASM 的离线 Base64 副本。`npm run pack:physics` 重建，按 1024 字符编码块保存数据；无需手工拆改二进制内容。
- `runtime/physics/solver.js` 与两份 WASM 通过 `npm run build:kernel` 重建。

请修改生成器或对应源码，再重建产物，不要直接编辑生成文件。

## 修改后的检查

| 修改范围 | 建议执行 |
| --- | --- |
| 应用交互或 Liver | `npm test`，并按操作路径检查真实界面。 |
| 模型导入转换 | `npm run build`，再运行 `npm test`。 |
| 1.x 通用内核、批量模块或桥接 | `npm run build:kernel`，再运行 `npm test`。 |
| 2.0 主世界原生模块及其头文件 | `npm run build:world`，再运行 `node --test tests/integration/world-kernel.test.cjs tests/compatibility/world-auto.test.cjs`。 |
| VMD 动作包的采样器或后台规划器 | `npm run build:motion`，再运行 `node --test tests/integration/world-motion.test.cjs`。涉及多模块共享的标定或动作输入时，按[关节标定构建](../../engine/README.md#关节标定构建)配套重建。 |
| 仅更新 WASM 离线副本 | `npm run pack:physics`，核对 `tests/compatibility/parallel.test.cjs` 的嵌入字节测试。 |
| Soma、Nerve、动作跟踪或共用物理源码 | 核对[构建依赖](building.md)，运行 `npm run build:nerve` 和 `npm test`。 |
| 仅文档 | 检查相对路径、章节锚点和 `git diff --check`；不需要重建内核。 |

运行时脚本、WASM、离线副本和导入器许可文件应配套分发。应用仍使用共享经典脚本作用域，这次拆分没有把应用转换为 ES Modules。
