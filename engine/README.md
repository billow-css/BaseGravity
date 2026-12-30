# BaseGravity 内核源码与构建

[项目首页](../README.md) · [接入说明](../docs/architecture/kernel.md) · [源码结构](../docs/development/source-layout.md) · [物理原理](../docs/architecture/physics.md)

本文中的命令和代码路径以仓库根目录为基准。`engine/` 存放引擎源码，`tools/build/` 存放构建入口，`runtime/` 存放工作台直接加载的离线产物。构建中间文件写入 `dist/`。实验程序单独放在 `tools/experiments/`，主程序构建不依赖实验目录。

## 目录职责

| 位置 | 内容 |
| --- | --- |
| [engine/physics/js/](physics/js/) | `rig.js` 负责骨架、关节、平衡、手指与附属链。`surface.js` 负责[表情](../docs/architecture/expressions.md)、按压、布料与层间接触。`player.js`、`scene.js` 和 `ball.js` 提供交互支撑、场景查询和测试球。 |
| [engine/physics/native/](physics/native/) | C++ 批量求解、蒙皮与碰撞查询。宿主内存和接口由 [physics.js](physics/physics.js) 管理。 |
| [engine/physics/world/](physics/world/) | 主世界 2.0 求解器、关节标定头文件、骨架映射和宿主接口。 |
| [engine/animation/](animation/) | 动作规划、物理跟随、表情与 [Baker 骨骼导出](../docs/architecture/pose-lab.md#baker-全骨骼导出)。 |
| [engine/soma/](soma/) | 从现有物理源码构建被动身体与外力接口。 |
| [engine/nerve/](nerve/) | 原生控制库、动作合成、调度和脚本运行时。 |
| [engine/formats/](formats/) 与 [engine/renderer/](renderer/) | 资产解析、WebGL 绘制与拾取。 |
| [tools/build/compiler/](../tools/build/compiler/) | `source.cjs` 读取片段，`compile.cjs` 编译同步 JavaScript 子集，`build-physics.cjs` 调用 Clang 编译 C++，`bridge.js` 提供通用模块的宿主接口。 |

## 构建

使用 Node.js 26，在根目录执行 `npm install`。编译批量模块需要支持 `--target=wasm32` 的 `clang++`，可用 `CXX` 指定可执行文件。通用模块使用 Node.js 26 内置的 Acorn。主世界与 Nerve 的原生构建已使用 Zig 0.14.1 验证，默认调用 `zig`，也可用环境变量 `ZIG` 指向可执行文件。

| 命令 | 输入与输出 |
| --- | --- |
| `npm run build:kernel` | [通用与批量构建](../tools/build/build-kernel.cjs)在 `dist/physics/` 生成 `physics.wasm`、`solver.wasm` 和 `symbols.json`。前两项复制到 `runtime/physics/`，并生成 `solver.js` 与 `physics-data.js`。 |
| `npm run pack:physics` | [离线打包](../tools/build/pack-physics.cjs)读取 `runtime/physics/` 中现有的两份 WASM，核对导出并重写 `physics-data.js`。不重新编译。 |
| `npm run build:world` | [主世界构建](../tools/build/build-world.cjs)将 2.0 求解器编入 `runtime/physics/world-data.js`。 |
| `npm run build:motion` | [动作构建](../tools/build/build-motion.cjs)将 [规划 Worker](animation/motion/world-worker.cjs)和[帧采样器](animation/motion/world-frame.cjs)打包到 `runtime/animation/motion-data.js`。 |
| `npm run build:soma` | 单独生成 `dist/soma/soma.mjs`、类型声明和许可。 |
| `npm run build:nerve` | 构建 Soma、原生控制库与物理变体，生成 `runtime/nerve/nerve-data.js`。 |

运行文件的路径和 SHA-256 见[校验清单](../runtime/manifest.json)。`files` 和 `sha256` 使用相同的文件名作键。更改已列出的运行文件后，核对构建结果并同步相应摘要，再构建依赖它们的 Soma、Nerve 或 [Physics SDK](../packages/physics-sdk/README.md)。不要用手工修改生成脚本来替代源码重建。

## Soma 与 Nerve Runtime

在依赖、Zig 和清单对应的运行文件就绪后，直接执行 `npm run build:nerve`。构建所需源码均在仓库内，无需本机实验目录、模型资产或预先构建的 Soma。

1. [Soma 构建器](soma/build.cjs)核对 `physics.wasm` 和 `physics.js`，从通用求解器及身体接口组装被动物理模块。
2. [原生控制库](nerve/native/build.cjs)在 `dist/nerve/native/` 生成宿主、控制模块和 `subsets.json`。覆盖平衡、辅助、恢复、姿态、牵引、注视和动作驱动。
3. [反应器构建器](nerve/reactor/build.cjs)基于主世界源码生成常规控制版和赛道版，分别写入 `dist/nerve/r3/`、`dist/nerve/circuit/`。[动作跟随构建器](animation/tracking/course-kernel.cjs)用 `--high` 生成 `dist/nerve/high.wasm`。三种变体在构建目录内编译，不覆盖主世界源码。
4. [打包入口](../tools/build/build-nerve.cjs)从 [Program](nerve/runtime/runtime.mjs) 提取 API 名称，打包 [Worker](nerve/runtime/worker.mjs) 及依赖。工作台读取同一份方法列表和离线脚本，运行边界见 [Nerve Runtime](../docs/architecture/kernel.md#nerve-runtime)。

构建器按源码片段提取逻辑。修改主世界函数、头文件或控制 API 时，也要核对提取边界和 [脚本补全](../src/editor/completion/nerve-complete.js)。可用以下命令检查脚本、输入和手势。

```sh
node --test tests/integration/nerve-runtime.test.cjs tests/integration/nerve-controls.test.cjs tests/integration/explore-input.test.cjs tests/integration/explore-gestures.test.cjs
```

## 关节标定构建

角度表由 [calibration.cjs](animation/motion/calibration.cjs) 维护。`build:kernel` 与 `build:world` 都会通过[生成器](../tools/build/joint-header.cjs)更新 [joint-calibration.h](physics/world/joint-calibration.h)。通用构建还会把常量写入宿主桥接。原生 C++ 直接包含生成的头文件，提交时保留该文件。

修改标定后，先执行下面的构建，再按上文同步清单并运行 `npm run build:nerve` 和 `npm test`。如需刷新本机独立动作预览，最后运行 `npm run lab:clip`。

```sh
npm run build:kernel
npm run build:world
npm run build:motion
node --test tests/unit/joint-calibration.test.cjs tests/integration/world-motion.test.cjs
```

## 主世界实验内核

[world.cpp](physics/world/world.cpp) 与共享头文件通过 Zig 编译成 C++17、WASM SIMD、WASI reactor 模块。构建会检查导入和导出。浏览器直接使用离线字节，无需启动实验服务。桌面宿主的三个文件描述符接口均返回不可用，不访问本机文件。相关许可见[工具链许可](../licenses/world-runtime.txt)。

| 改动范围 | 配套更新和验证 |
| --- | --- |
| [双内核切换](../docs/architecture/kernel.md#主世界双内核)、[姿势交接](physics/world/world-handoff.h)、[手动约束](physics/world/world-manipulation.h) | 重建世界模块。输入包或返回行有变化时同步 [world.js](physics/world/world.js)、[world-map.js](physics/world/world-map.js) 和 [并行池](../src/app/parallel.js)。运行 `node --test tests/*/world-*.test.cjs`。 |
| 被动尾链、手指与抓取 | 主世界和 Liver 的被动主尾链使用 1.x，主动主尾链复用 2.0 原生接口。修改 [尾链接口](physics/world/passive-tail.h) 和 [手指运行时](physics/js/rig/hands.js) 时分别重建世界与通用模块。运行 `node --test tests/compatibility/world-auto.test.cjs tests/regression/soft-grip.test.cjs tests/unit/finger-motion.test.cjs`。 |
| [VMD 原生驱动](../docs/architecture/kernel.md#vmd-原生驱动)与[执行诊断](../docs/architecture/pose-lab.md#d-层物理执行) | 修改 [原生动作输入](physics/world/vmd-motion.h) 或 [观察器](physics/world/motion-trace.h) 后重建世界模块。修改 [整段规划](animation/motion/plan-track.cjs)、[摆腿参考](animation/motion/landing.cjs) 或 [上身参考](animation/motion/upper-frame.cjs) 后重建动作包。运行 `node --test tests/integration/pose-execution.test.cjs tests/integration/pose-clip.test.cjs tests/integration/world-motion.test.cjs`。 |
| [脚本局部驱动](../docs/architecture/kernel.md#脚本局部驱动) | 修改局部角度包重建世界模块，修改表情显示重建通用模块。若控制库也使用这些源码，按上文重新打包 Nerve。 |

## 片段组合与维护

例如，`engine/physics/js/rig.js` 通过以下标记包含颈部求解片段。

```js
// #include "rig/neck.js"
```

[`tools/build/source-files.cjs`](../tools/build/source-files.cjs) 递归展开标记并检查循环引用。完整函数与相关状态在入口所属的词法作用域内组合，保留原有共享状态及初始化顺序。浏览器只加载组合后的模块。

每个代码文件不得超过 **500 行**。新增函数放入所属职责片段，在入口添加标记，不需手工改动编译器的拼装顺序。新增不受支持的 JavaScript 语法或宿主函数时，需同时更新编译器和桥接接口。修改 C++ 内存布局时，还需更新 [`engine/physics/physics.js`](physics/physics.js)。

完整约定见[源码结构](../docs/development/source-layout.md)。修改源码后重建两份模块并运行测试，避免只更新离线字节或桥接的一部分。

## 验证入口

[侧躺互动](../docs/architecture/kernel.md#侧躺主动互动)使用通用求解器。修改后执行 `npm run build:kernel`，同步 [校验清单](../runtime/manifest.json)，用 `node --test tests/regression/side-*.test.cjs` 检查手掌输入、手指、搭腿和表情。

[衣物接触与配件切换](../docs/architecture/kernel.md#衣物接触与配件切换)涉及两份内核及批量桥接。重建后用 `node --test tests/regression/garment.test.cjs tests/integration/layers.test.cjs tests/regression/side-skirt.test.cjs tests/regression/arm-garment.test.cjs` 验证合成衣片、材质显隐、侧躺搭腿、肩袖与长手套。

### 独立实验

[姿态优化实验](../docs/architecture/pose-lab.md)的入口位于 [tools/experiments/animation/](../tools/experiments/animation/)。运行 `npm run lab:pose`，追加 `-- --window`、`-- --girdle` 或 `-- --torso` 检查短窗、锁骨或胸腰协同。运行 `npm run lab:intent` 比较三类动作的跨体型关系，追加 `-- --fixed` 复现固定肩对照。`npm run lab:clip` 在本机生成 `local/BaseGravity-Motion.html`，修改共享动作代码后需重新生成。

[物理实验](../tools/experiments/physics/)需要 Node 和 C++17 编译器。项目根目录下执行 `npm run lab:kernel` 运行 K0–K5。下表列出 K6 的入口。按实验选择脚本，例如用 `npm run lab:assets -- "模型路径"` 运行资产回放，可追加多个本机文件。参数、输出目录、样本和限制见[实验报告与旧编号](../docs/architecture/kernel-lab.md#k6-目录与旧编号)。回放内嵌模型几何和蒙皮，仅留本机。

| 阶段 | npm 脚本 | 用途 |
| --- | --- | --- |
| K6.1 | `lab:assets` | 局部资产回放 |
| K6.2 | `lab:body3` | 有支撑的三维全身传力 |
| K6.3 | `lab:drop` | 无支架节点落地。沙盒联合限位另测 |
| K6.4 | `lab:active`、`lab:walk` | 标准代理站立、单步与平地连续六步 |
| K6.5 | `lab:active`、`lab:support` | 标准代理恢复、拟合体型低位保持与手臂接触 |
| K6.6 | `lab:tail`、`lab:cloth`、`lab:garment` | 尾链、双层试片、局部真实衣片。最后一项需要可辨别的身体和上衣材质 |
| K6.6 | `lab:outfit`、`lab:outfit:walk`、`lab:stable` | 整件衣物、六步复测、连续校正。需要可分离的衣物与身体 |
| K6.7 | `lab:assembly`、`lab:integration` | 坐跪装配和离线集成。集成需要能提取局部衣片和整衣的样本，结果保存在 `local/suite-*/summary.json` |
| K6.7 | `lab:sandbox` | 独立实时入口，无参数时使用程序生成人偶，也可传入本机人形文件。使用 WebGL 2 打开终端给出的本机地址，Ctrl+C 退出 |

### 沙盒专项检查

下表中的脚本位于 `tools/experiments/physics/`。例如在项目根目录执行 `node tools/experiments/physics/planner-check.cjs "模型路径"`。开关差异见[运行边界与测试覆盖](../docs/architecture/kernel-audit.md#测试覆盖)。脚本在临时目录编译原生程序，不替换桌面 WASM。

| 脚本 | 检查项 |
| --- | --- |
| `planner-check.cjs`、`protection-check.cjs` | [支撑协同](../docs/architecture/support-planner.md)的只读一致性、换姿、受力中断、手部占用与四向跌倒。报告在 `local/k64/planner/`。在 `planner-check.cjs` 后加 `--follow` 可对照协同与只读的牵手、折返及松手轨迹。运行 `traction-check.cjs` 时在参数前加 `--coordinated` 可单独记录协同档的牵引结果，输出到 `local/k64/coordinated/` |
| `traction-check.cjs` | [K6.4 站立牵引](../docs/architecture/kernel-lab.md#站立牵引对照)，六种输入各测四档控制及两种辅助状态。在模型路径前加 `--rates` 可单测 30、60、120 Hz 无辅助快拉，改用 `--verify-stop` 可检查参考样本的制动和收步回归界限。`--walk`、`--walk-right` 分别做 6 秒左、右手持续前拉及随后 3 秒松手观察。`--longitudinal` 单测无辅助混合档的左右手前拉与后拉，写入 `longitudinal.json`。`--lateral` 用默认混合档、关闭辅助，沿世界横轴及默认镜头水平方向各做左右手双向持续侧拉，写入 `lateral.json`。按传入顺序覆盖 `local/k64/traction/序号/` 的逐步记录与报告 |
| `motion-check.cjs`、`joint-check.cjs` | 原动态路径的牵引、落脚、换姿和强拉联合限位 |
| `sandbox-check.cjs` | 会话、重置、抓取、强拉、动态过渡请求、待机肌力和停驱 |
| [`soft-check.cjs`](../tools/experiments/physics/soft-check.cjs) | 读取本机带尾人形，检查尾链和衣片无载自由速度、尾形保持、拖动回位及身体承重 |
| [`gait-check.cjs`](../tools/experiments/physics/gait-check.cjs) | 每个本地人形测试 12 种牵引轨迹的辅助开关对照及三档待机肌力。在模型路径前加 `--long` 改测 6 秒左右手各五条轨迹。按输入序号写入 `local/k64/gait/`。牵引期间的跌倒按轨迹记录，退出码不代表全部站稳 |
| `compliance-check.cjs` | 1.x 与基础、柔顺路径的短拉对照和换撑 |
| `lead-check.cjs` | 直拉和转向。文件路径前加 `--pursuit` 改测持续前拉，可再加 `--30hz` |
| `yield-check.cjs` | 站立提踝、低位拨腿和牵引，文件路径前加 `--30hz` 测快速前后拉 |
| `grip-check.cjs`、`reversal-check.cjs` | 急拉、深度突变、侧向折返和松手 |

### 桌面与项目回归

`npm test` 先检查代码行数，再执行项目回归，覆盖导入、物理、主动动作、模型库、Liver 和附属链。上面的原生实验需分别运行。

| 命令 | 检查范围 |
| --- | --- |
| `npm run check:source` | 单文件代码行数上限 |
| `node --test tests/compatibility/modules.test.cjs` | 加载顺序、源码组合及 Liver 状态绑定 |
| `node --test tests/compatibility/parallel.test.cjs` | 通用与批量求解、线程交接、碰撞与离线字节一致性 |

项目回归使用合成资产。真实第三方模型的兼容性验收见[开发路线图](../docs/development/roadmap.md)。
