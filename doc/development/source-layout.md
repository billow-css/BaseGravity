# 源码结构与拆分约定

[项目首页](../../README.md) · [文档目录](../README.md) · [内核构建](../../kernel/README.md)

更新于 2026-12-29。本文对应函数拆分后的工作区。

项目源代码单文件上限为 500 行。`npm run check:source` 检查网页入口、JavaScript、C++、头文件、样式、Swift、Python 和 Rust；`npm test` 自动执行同一检查。检查包含生成的 JavaScript；`node_modules`、模型及二进制资产不在检查范围内。

## 顶层目录

| 位置 | 职责 |
| --- | --- |
| `index.html` | 最小 HTML 入口、样式引用及经典脚本加载顺序；不再内嵌应用界面。 |
| [platforms/ipad/](../../platforms/ipad/README.md) | `App.swift` 管理窗口、WKWebView 和生命周期，`Files.swift` 与 `files.js` 管理文件交接。`controls.js`、`gestures.js` 和 `pad.css` 接入平板交互，`verification.js` 负责隔离检查。`prepare.py` 生成的离线副本不纳入行数检查。 |
| `platforms/portable/` | 从指定 Git 标签读取网页依赖，核对内核哈希后内嵌脚本、样式和交互素材。便携包只包含离线页面、使用说明和许可文件。 |
| `platforms/desktop/` | `build.py` 复用便携页资源清单。启动、控件同步和更新分别在 `boot.js`、`controls.js`、`update.js`，签名命令见[桌面平台说明](../../platforms/README.md#desktop-updates)。 |
| `platforms/macos/`、`platforms/windows/` | SwiftUI 工具栏、WKWebView 宿主及 Tauri 2 / WebView2 宿主。用 `dmg.py` 制作 Mac 镜像，`installer.py` 和 `installer.nsi` 制作 Windows 安装程序。生成包位于 Git 忽略的 `platforms/dist/`。 |
| `desktop/shell.js`、`desktop/shell.css` | 运行时 DOM 骨架、必须保留的设置控件及基础界面样式。桌面工作区由 `desktop/park.js` 和 `desktop/park/workspace.js` 装配。 |
| `src/pmx.js`、`tools/import.js` | PMX 解析与 VRM / GLB / FBX 转换。 |
| `hybrid/` | WebGL 2 绘制、拾取、动作数据与应用交互。 |
| `sdk/` | [物理 SDK](../../sdk/README.md)。`physics.mjs` 提供场景和物体接口，`index.d.ts` 提供类型，`build.cjs` 校验并组合运行时，`verify.cjs` 在独立项目里安装和检查成品包。生成目录 `sdk/dist/` 不入库。 |
| `desktop/` | 场景、模型库、工作区、Liver 与内核宿主桥接。 |
| `kernel/` | JavaScript / C++ 求解源码和编译工具。 |
| `kernel/pose/calibration.cjs` | [关节基准](../technical/pose-lab.md#关节标定与复核)供 C 层和 Liver、主世界宿主共用。`tools/joint-header.cjs` 生成两代原生模块引用的 `kernel/lab/joint-calibration.h`。`wrist.cjs` 提取腕部参考系，`joint-review.cjs` 区分直接测量与骨架拟合。 |
| `kernel/pose/` | [VMD 实验](../technical/pose-lab.md)的命令入口 `lab.cjs`、只读适配 `trace.cjs` 与独立几何求解 `geometry.cjs`。短窗求解、帧间检测、结果对照分别在 `window.cjs`、`sweep.cjs` 和 `report.cjs`。`clavicle.cjs` 负责肩带协同，`torso.cjs` 处理胸腰关节范围、相对运动和跨部位碰撞复查。 |
| `kernel/pose/intent-lab.cjs` | [动作意图实验](../technical/pose-lab.md#阶段-3-动作意图与跨体型)读取 PMX 和 VMD，估算掌面并导出结果。`gesture.cjs` 生成合成对照，`relations.cjs` 处理事件推断和标注，`routes.cjs` 生成手臂路径，`cross.cjs` 将锁骨双轴和双臂抱胸路径联合检查，`intent.cjs` 检查意图、关节和连续碰撞。 |
| `kernel/pose/build-preview.cjs` | [独立动作预览](../technical/pose-lab.md#阶段-4-整段离线预览)的生成入口。`clip.html`、`clip-view.cjs` 与 `preview-skin.cjs` 负责交互和绘制，`clip-worker.cjs` 与 `clip-cache.cjs` 负责后台任务和本机缓存。 |
| `kernel/pose/execution.cjs` | [D 层物理执行](../technical/pose-lab.md#d-层物理执行)连接主世界动作采样、2.0 实例和蒙皮。`kernel/lab/motion-trace.h` 提供逐步观察，`execution-audit.cjs` 计算偏离并选峰，`execution-view.cjs` 负责回放、定位和实测标记。 |
| `kernel/pose/sequence.cjs` | `reference.cjs` 与 `palm.cjs` 负责绑定和离线采样。`pmx-motion.cjs` 处理标准 PMX 父级、附加变换与腿部 IK，`pmx-skin.cjs` 将原始骨骼矩阵和预览修正组合。`sequence.cjs` 协调重叠窗口和动作事件，`path.cjs` 定义打包、重采样和循环变换，`audit.cjs` 复核最终曲线及回退结果。`hand-shell.cjs` 提取手指碰撞代理，`clearance.cjs` 规划大幅动作绕行，`clearance-audit.cjs` 检查深穿与回退条件。 |
| `tools/`、`tests/` | 生成器、代码约束与程序化回归。 |
| `doc/`、`licenses/` | 文档、任务规划和依赖许可。 |
| `local/` | 本机开发输入、私有资料与预览，不随源码分发。重建 Nerve 所需路径见下文的构建入口。 |
| `platforms/dist/` | 本地生成的工作台页面、桌面安装包与更新包。 |

## 浏览器交互

项目保留经典脚本加载方式，可以通过 `file://` 离线打开。`index.html` 是加载顺序的唯一入口：它先通过 `desktop/shell.js` 创建运行时 DOM，再按声明顺序加载应用函数与初始化入口。页面参数控件集中在 shell 模板供模拟器读取；替换视图和工具栏由桌面模块创建。

`hybrid/app/` 按完整函数划分职责：

| 文件 | 职责 |
| --- | --- |
| `actions.js` | 应用动作分发与可选按钮绑定，不依赖按钮触发业务逻辑 |
| `camera.js`、`navigation.js` | 相机投影、飞行及玩家移动 |
| `carry.js`、`hands.js` | 抱持、侧躺触碰识别、掌心接触及牵手选择。单手回拉目标在 `navigation.js` 更新 |
| [gestures.js](../../hybrid/app/gestures.js) | 使用 [Nerve 手臂求解](../../hybrid/nerve-arms.js)生成局部关节目标与手指参考。`desktop/world.js` 在主动驱动可用时采样，已有动作优先 |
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

- 播放、重置、推力、导入、视角复位等真实按钮由 `desktop/park.js` 和 `desktop/park/workspace.js` 创建，通过 `runAppAction(id)` 执行动作。修改入口布局或删除这些按钮，改对应桌面构建代码。
- `actions.js` 负责动作分发，键盘操作继续调用业务函数。`bindAppButton(id)` 只绑定存在的 shell 按钮；保留的姿态及 VMD 按钮也允许省略。
- shell 保留视口、画布、文件输入、参数输入及面板容器。这些节点仍被应用读取和桌面面板使用，修改时同步调整调用者，不能直接当作无用布局删除。
- 创建 DOM 的脚本必须先于 `hybrid/app.js` 执行。保持同步经典脚本加载，支持 `file://` 离线打开，不额外请求 HTML 片段。
- `tests/buttons.test.cjs` 检查最小 index、shell 初始化顺序、按钮省略、键盘播放、导入失败恢复与 VMD 同步；`tests/modules.test.cjs` 检查脚本加载和共享作用域。

## 桌面界面

- `desktop/park.js`：工作区布局、工具栏和检查器初始化。
- [工作区](../../desktop/park/workspace.js)管理 Work、Explore、抽屉、视口显示、键盘焦点和世界控制。样式在 `desktop/workspace.css`，视口工具和手势复用 [图标库](../../desktop/liver-icons.js)。Work 和 Explore 共用 [桌面入口](../../desktop/park.js)创建的像素立方体，应用图标构建也读取此图形。
- [Work](../../desktop/park/work.js)与[同目录样式](../../desktop/park/work.css)管理空场景入口、脚本分栏、控制状态采样和时间轴折叠。[视口与相机](../../desktop/park/work-view.js)及[样式](../../desktop/park/work-view.css)管理 Work 与 Explore 共用的顶栏场景菜单、视口工具位置，以及 Work 相机、状态栏和投影标记。[面板](../../desktop/park/work-panels.js)组织场景树、控制器、手部距离和控制台。主循环分发更新，切换工作区时移交同一套世界播放控件。
- [场景](../../desktop/scene.js)与[场景读写](../../desktop/studio.js)共同校验 `.bgscene` 中的手指姿态。每指前五项为屈伸、分指、两项速度和放松计时。第六项可省略、为空或保存播放权重与各指节的三维旋转向量。恢复前核对手指数和每指的有效关节数。
- [脚本编辑与运行](../../desktop/nerve-editor.js)及[共用样式](../../desktop/nerve-editor.css)供 Work 和 Liver 复用，包含行号、着色、查找和可编辑的控制文件。[本地补全](../../desktop/nerve-complete.js)与[候选列表样式](../../desktop/nerve-complete.css)按文件和光标位置提示，不执行源码。[文件操作](../../desktop/nerve-files.js)与[样式](../../desktop/nerve-files.css)处理文件名、菜单和缩进。Work 在本机保留文件列表和上次保存的入口，兼容原单文件草稿。
- [脚本模板与分派程序](../../desktop/liver/programs.js)生成 Work 独立示例、行为源码、`events.js` 和 `poses.js`，按文件选择已许可版本。[兼容接入](../../desktop/nerve-motion.js)处理玩家牵引时的局部轨道、表情和旧脚本请求。通信格式见[脚本局部驱动](../technical/kernel.md#脚本局部驱动)。
- [行为页](../../desktop/liver/behavior.js)与[样式](../../desktop/liver/behavior.css)管理桌面六页共同布局、规则编辑、模拟玩家和独立预览。[规则](../../desktop/liver/rules.js)负责默认值、字段范围和当前窗口的脚本许可。行为脚本在 `rules[].source`，共用文件在 `shared`，`names` 保存共用模块的显示名或删除标记 `null`。这些字段属于角色的 `behavior`。`desktop/studio.js` 将 `profile.behavior` 随资产及场景保存。
- [时间轴](../../desktop/park/timeline.js)将动作播放控件接入 `hybrid/motion.js`。RAW 和 OUTPUT 使用离线警告，[实时采样](../../kernel/pose/live-strip.cjs)通过 `world-frame.cjs` 加入动作包。
- [Explore 鼠标与准星](../../desktop/park/pov.js)管理捕获和释放。浏览器及 Windows 使用 Pointer Lock。Mac 通过 `platforms/desktop/controls.js` 和 `Bridge.swift` 调用 [ExploreWindow](../../platforms/macos/ExploreWindow.swift)，窗口合并相对位移，网页沿用同一套转向和抓取逻辑。
- [Explore 互动](../../desktop/park/explore.js)处理邀请、手势和取消。玩家确认手势后向 `window` 派发可取消的 `basegravity:gesture` 事件，详情包含 `actor`、`gesture`、`grip` 和 `responding`。场景脚本调用 `preventDefault()` 可接管默认回应。[界面](../../desktop/park/explore-hud.js)和 [样式](../../desktop/park/explore.css)管理准星颜色、底栏反馈与手势轮盘。[第一人称手套](../../desktop/park/player-hands.js)复用主渲染器，不加入场景物理。
- `desktop/park/context.js`：静态资产属性及角色上下文菜单。
- [配件分组与显隐](../../desktop/groups.js)维护普通配件、备用材质、场景和资产档案的显隐字段。Liver 网格页和对象菜单共用这一规则。
- `desktop/liver.js`：Liver 会话、历史记录、预览相机和模拟循环。
- `desktop/liver/parts.js`：部件与配件的创建、修改及草稿提交。
- `desktop/liver/tree.js`：骨骼、部件与网格树和选择操作。
- `desktop/liver/inspector.js`：选择项的物理属性与绑定编辑。

Liver 模块通过会话的访问器读取和更新当前状态，支持撤销、重做或重绑定后替换选择及角色对象。每次打开预览都有独立模块实例；不要缓存一次性的 `session`、`selected` 或 `draft` 副本。

## BaseGravity MCP

- [Work 接入](../../desktop/park/mcp.js)和[面板样式](../../desktop/park/mcp.css)管理授权、场景读取和受限操作。脚本复用当前工作台的草稿、控制库和 Worker。单步请求在 [主循环](../../hybrid/app/frame.js)限制本次可推进的物理步数。
- [服务入口](../../tools/mcp/server.mjs)只监听 IPv4 本机回环地址。[连接管理](../../tools/mcp/bridge.mjs)区分工作台配对与客户端令牌。[工具定义](../../tools/mcp/tools.mjs)限定参数和操作范围。浏览器入口只提供打包后的单文件页，macOS 由 [应用进程](../../platforms/macos/MCP.swift)按需启动服务。
- 依赖和锁文件在 `tools/mcp/`，独立于主程序。连接与工具测试见 [test.mjs](../../tools/mcp/test.mjs)，运行方法见[操作指南](../../README.md#basegravity-mcp-服务)。

## Nerve Runtime

- [宿主和界面](../../desktop/nerve-session.js)管理动作库、场景、双人角色和返回的姿态。[Worker 入口](../../src/nerve/worker.mjs)装载脚本、路由事件并推进模拟时钟。[求解会话](../../src/nerve/session.mjs)将 Nerve 控制器和物理步接入主程序。见[运行机制](../technical/kernel.md#nerve-runtime)。
- [构建入口](../../tools/build-nerve.cjs)从本机 `local/nerve-js`、`local/nerve-native`、`local/soma` 和 `local/animation-tracking` 读取控制库、构建依赖和物理模块。这些本机开发输入未纳入公共仓库。具备输入时运行 `npm run build:nerve` 生成 [desktop/nerve-data.js](../../desktop/nerve-data.js)。运行桌面页和测试已生成的 Worker 无需这些目录。不要手改生成文件或打包第三方角色与动作。
- 调整控制库时同步核对补全与 [Worker 测试](../../tests/nerve-runtime.test.cjs)。运行 `node --test tests/nerve-runtime.test.cjs tests/nerve-controls.test.cjs` 可检查接口覆盖、控制交接、图层与脚本元数据。

## 物理内核

`kernel/js/rig.js` 和 `kernel/js/surface.js` 保留初始化顺序与公开接口，完整辅助函数按职责移入各自同名目录。

### Kernel 2.0 独立实验

[`kernel/lab/`](../../kernel/lab/) 的原生实验入口独立运行。主世界通过 `world.cpp` 复用 K6 头文件，`world-contact.h` 接入场景接触，[world-manipulation.h](../../kernel/lab/world-manipulation.h) 处理身体旋转和固定点，回归见 [world-manipulation.test.cjs](../../tests/world-manipulation.test.cjs)。下表按职责定位源码。核查实际运行路径见[架构审计](../technical/kernel-audit.md)，运行命令见[验证入口](../../kernel/README.md#验证入口)。

| 职责 | 文件与用途 |
| --- | --- |
| K0–K5 基线与二维夹具 | `baseline.cjs` 对照 1.x，`contact.h`、`hinge.h`、`balance.h`、`coordination.h`、`flexible.h` 分别处理接触、铰链、支撑、协调与柔性。`probe.cpp`、`*-probe.h`、`run.cjs` 负责检测和报告 |
| K6.1 资产接入 | `assets.cjs` 导入和映射，`asset.cpp` 求解局部链，`preview.cjs` 输出本机回放 |
| K6.2 三维传力 | `body3.cjs` 构建节点并映射蒙皮，`body3.cpp` 运行弹性支撑试验。三维向量见 `vector3.h` |
| K6.3 落地与限位 | `drop.cjs` 和 `drop.cpp` 负责无支架节点落地。沙盒的 `joint-envelope.h` 负责联合限位，`arm-contact.h` 处理手臂及可选腿部自接触 |
| K6.4 主动控制 | `articulated.h` 负责广义坐标、质量矩阵、驱动和接触。`active.cpp`、`walk.cpp` 分别验证单步和连续换撑。`compliance.h` 处理让位及旧跟步路径，`motion.h` 为两种跟步控制共用方向、步时与步幅规划，`traction.h` 负责物理牵引，`stance-plan.h` 依据支撑预测修正落脚、承重交接和制动，`traction-check.cjs` 对照四档控制、辅助开关、输入频率及左右手持续牵引 |
| K6.4 与 K6.5 交接 | `support-sense.h` 统一跟步与保护使用的抓点分类，估算承重及余量，`support-planner.h` 筛选动作，`support-coordinator.h` 生成关节参考。`planner-check.cjs` 验证轨迹与换姿，`protection-check.cjs` 和 `protection-check.cpp` 对照四向跌倒。见[协同说明](../technical/support-planner.md) |
| K6.5 姿势与恢复 | `active.cpp` 另含标准代理低位恢复。`support.cjs` 拟合并重定向，`support.cpp` 运行低位对照，`support-control.h` 协调支撑、让位和步态，`attention.h` 提供站姿及头颈注视目标，`posture.h` 管理沙盒换姿 |
| K6.6 柔性资产 | `tail-playback.cjs` 单向回放，`tail-contact.h` 联合求解。`cloth-contact.h` 和 `garment-contact.h` 处理双层试片及局部曲面，`garment-map.cjs` 提取局部资产。`outfit-map.cjs`、`outfit-surface.h`、`outfit.cpp` 负责整衣映射、接触与离线校正 |
| K6.7 实时与装配 | `sandbox.html`、`sandbox-view.js` 收集输入并显示。`sandbox.cjs` 管理本机服务，`sandbox-engine.cjs` 负责会话和状态解码，`sandbox.cpp` 推进原生求解。`assembly.cpp`、`assembly.cjs` 负责离线装配，`integration.cjs`、`output.cjs` 核对并隔离各次报告 |

### 主世界动作适配

- [动作面板](../../hybrid/motion.js)管理角色的 VMD 时钟与播放选项。[动作宿主](../../desktop/motion.js)管理排队、取消、重新规划和轨迹采样。页面通过 `desktop/parallel.js` 共用离线内核绑定。
- [后台入口](../../kernel/pose/world-worker.cjs)重建角色副本，和独立预览共同使用[动作规划](../../kernel/pose/plan-track.cjs)处理可选源骨架、标注、整段求解与复核。[生成器](../../tools/build-motion.cjs)将依赖打包为 `desktop/motion-data.js`。
- [经典驱动](../../kernel/js/rig/animation.js)处理 1.x 轨迹与外力。[2.0 采样器](../../kernel/pose/world-frame.cjs)使用[共享正向运动学](../../kernel/pose/forward.cjs)、[摆腿时机估计](../../kernel/pose/landing.cjs)和[上身方向前瞻](../../kernel/pose/upper-frame.cjs)，与规划脚本一起由 `npm run build:motion` 打包。
- [VMD 目标与收步](../../kernel/lab/vmd-motion.h)、[动作控制](../../kernel/lab/vmd-servo.h)和[肌肉增益与功率分配](../../kernel/lab/motor-gains.h)由 `npm run build:world` 编译。[接入测试](../../tests/world-motion.test.cjs)检查两套内核、后台批次、局部打断、暂停和卸载。

### 主世界切换

- `desktop/world-map.js` 供原生试验的 Node 宿主和浏览器共享尺寸拟合、限位及蒙皮映射。主世界与 Liver 通过 `desktop/world.js` 按角色选择身体求解器，复用 `world-map.js` 中的手指控制。交接回归见 [world-auto.test.cjs](../../tests/world-auto.test.cjs)。局部衣片提取仅供试验使用。
- [三段式弹性回正](../../kernel/js/rig/bands.js)供经典骨架和两套内核的手指使用。[2.0 联合限位](../../kernel/lab/joint-envelope.h)处理主体冲量与结构边界。`desktop/liver/inspector.js` 显示分区角度并同步改动，回归见 [joint-bands.test.cjs](../../tests/joint-bands.test.cjs) 和 [world-kernel.test.cjs](../../tests/world-kernel.test.cjs)。
- `kernel/js/rig/joints.js` 处理经典上臂转向，`kernel/lab/articulated.h` 与 `arm-contact.h` 处理 2.0 上臂范围和直臂牵引。主世界共用 `kernel/js/rig/skin.js` 的掌面朝向与捩骨蒙皮，回归见 `tests/arm-swivel.test.cjs`。
- `desktop/world-data.js` 由 `npm run build:world` 生成。`desktop/world.js` 管理角色实例、单批次后台求解和回退。[兼容姿势交接](../../kernel/lab/world-handoff.h)由 [交接测试](../../tests/world-handoff.test.cjs)与 [世界测试](../../tests/world-kernel.test.cjs)共用的 [样本](../../tests/world-fixture.cjs)验证。`desktop/world-panel.js` 在工作区装配后挂接选项与偏好。
- [PMX 解析](../../src/pmx.js)定义基准表和模型目录。[脸颊与鼻翼求解](../../kernel/js/surface/facial.js)、[面部区域索引与唇部求解](../../kernel/js/surface/regions.js)由 `surface/morphs.js` 引入。[表情界面](../../desktop/expressions.js)在对象菜单与 Liver 前加载，负责分组、选择互斥、预览和绑定。
- `hybrid/app/face.js` 将表情手势转换成头部局部锚点和视平面目标。`kernel/js/rig/traction.js` 解析表情与附属链的支撑、力臂和行程，供经典积分与 `desktop/world.js` 共用。2.0 的传力入口在 `kernel/lab/world.cpp` 和 `traction.h`。
- `kernel/js/rig/chains.js` 的 `stepChains` 在被动模式下处理全部附属链。主动时由 `desktop/world-map.js` 预检主尾链，`desktop/world.js` 将合格的主尾链交给 2.0，其余链继续调用经典步进。修改经典链与快照恢复需要重建 `solver.wasm` 与离线副本。
- `desktop/park/video.js` 负责玩家视角的倒计时、画面采集、编码和下载。`hybrid/app/frame.js` 在主视口绘制前复用 WebGL 上下文绘制固定分辨率画面。
- [Anchor 存档原型](../technical/anchor.md) 的源码、测试和[离线 ZIP](../../archives/BaseGravity-Anchor-2026-12-22.zip)随仓库保留。主程序的 `index.html` 不加载该模块的脚本和样式。以下加载顺序仅适用于存档版。原型使用 `desktop/anchor/` 下的经典脚本。`view.js` 在主输入之前安装事件分派，`editor.js` 在工作区加载后创建入口。`pose.js` 管理全身摆姿、参考系换算与临时绘制，`sheet.js` 管理同部位轨道复用、普通帧与钉固帧对的采样及校验。`ik.js` 联合求解身体目标，须在 `physics.js` 之前加载，并随物理脚本进入后台 Worker。`physics.js` 管理局部坐标、手臂驱动和单点钉固，`player.js` 负责试算与物理执行。`desktop/world.js` 在没有 VMD 帧且角色可以接受驱动时读取本子步的 `anchorMotion`，沿用 LTS 分区动作接口。`cache.js` 管理状态及失效范围，`bake.js` 创建独立物理场景和后台任务，`transport.js` 管理自动增量烘焙、播放与拖帧。两个场景共用 `desktop/scene.js` 的接触准备逻辑。`timeline.js` 与 `panel.js` 负责轨道和检查面板。`navigation.js` 与 `detail.js` 管理导航和第二视口，复用 `hybrid/render.js` 的正交投影和单角色绘制。`handles.js` 与 `gizmo.js` 处理手指、面部、空间锚视图旋转和场力操控。样式在 `desktop/anchor.css`，测试见 [Anchor 回归](../../tests/anchor.test.cjs)、[全身 IK 和参考系](../../tests/anchor-ik.test.cjs)与[自动演算回归](../../tests/anchor-transport.test.cjs)。
- `desktop/baker.js` 负责采样、局部变换、骨名映射和 VMD 写入。`desktop/baker-panel.js` 负责主世界录制、停止与下载。[Baker 回归](../../tests/baker.test.cjs)检查格式、切换与后台采样。
- `desktop/scene.js`、`desktop/studio.js` 负责注册与释放。`hybrid/app/frame.js` 协调渲染和固定步长。接口及限制见[主世界双内核](../technical/kernel.md#主世界双内核)。

### 桌面物理源码

- [侧躺互动](../technical/kernel.md#侧躺主动互动)由 [side-rest.js](../../kernel/js/rig/side-rest.js) 选择动作并生成手臂、手指和表情目标。[step.js](../../kernel/js/rig/step.js) 处理手动接管，[player.js](../../kernel/js/player.js) 管理搭腿支撑。`surface/morphs.js` 和 `surface/display.js` 合成临时表情。

- `rig/`：姿态锁定、手指、头颈、附属链、脊柱、蒙皮、雕像、注视、动画兼容、起身、支撑、平衡、碰撞、关节、抓取及积分步进。单臂试验在 [arm-drive.js](../../kernel/js/rig/arm-drive.js) 中实现，支撑估计、捕获点与步长限制见 [footing.js](../../kernel/js/rig/footing.js)，髋膝踝试验见 [leg-drive.js](../../kernel/js/rig/leg-drive.js)，步态协调见 [coordination.js](../../kernel/js/rig/coordination.js)，六阶段速度适配和蹬地见 [pace.js](../../kernel/js/rig/pace.js)，注视和头颈待机见 [attention.js](../../kernel/js/rig/attention.js)，手指交互、待机与 VMD 逐指节驱动见 [hands.js](../../kernel/js/rig/hands.js)。[手指测试](../../tests/finger-motion.test.cjs)覆盖不同节数、局部限位、拇指第 0 节、快速张手、手势接管与快照恢复。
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
| 1.x 通用内核、批量模块或桥接 | `npm run build:kernel`，再运行 `npm test`。 |
| 2.0 主世界原生模块及其头文件 | `npm run build:world`，再运行 `node --test tests/world-kernel.test.cjs tests/world-auto.test.cjs`。 |
| VMD 动作包的采样器或后台规划器 | `npm run build:motion`，再运行 `node --test tests/world-motion.test.cjs`。涉及多模块共享的标定或动作输入时，按[关节标定构建](../../kernel/README.md#关节标定构建)配套重建。 |
| 仅更新 WASM 离线副本 | `npm run pack:physics`，核对 `tests/parallel.test.cjs` 的嵌入字节测试。 |
| 仅文档 | 检查相对路径、章节锚点和 `git diff --check`；不需要重建内核。 |

运行时脚本、WASM、离线副本和导入器许可文件应配套分发。应用仍使用共享经典脚本作用域，这次拆分没有把应用转换为 ES Modules。
