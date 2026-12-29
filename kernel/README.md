# BaseGravity 内核源码与构建

[项目首页](../README.md) · [接入说明](../doc/technical/kernel.md) · [源码结构](../doc/development/source-layout.md) · [技术文档](../doc/technical/physics.md)

更新于 2026-12-29。本目录包含通用求解器的 JavaScript 源码、C++ 批量内核及编译工具，使用根目录的 Apache 2.0 许可。

## 目录职责

| 位置 | 内容 |
| --- | --- |
| `js/rig.js`、`js/rig/` | 人形初始化、关节、平衡、起身、注视、动画兼容、附属链和步进。 |
| `js/surface.js`、`js/surface/` | 表面初始化、[表情控制器](../doc/technical/expressions.md)、按压、布料、层间接触和显示合成。 |
| `js/player.js`、`js/scene.js`、`js/ball.js` | 交互支撑、场景查询和测试球。 |
| `pose/` | [姿态优化实验](../doc/technical/pose-lab.md)。在仓库根目录执行 `npm run lab:pose`，追加 `-- --window` 检查单个短窗，`-- --girdle` 比较锁骨固定与协同让位，`-- --torso` 在此基础上检查胸腰协同。`npm run lab:intent` 独立比较三类动作的跨体型关系，抱胸按需启用双侧锁骨，追加 `-- --fixed` 可复现固定肩对照。记录入口编入通用内核。`npm run lab:clip` 用本地 esbuild 生成独立预览页，几何求解运行在浏览器 Worker 中。修改求解模块后重新生成页面，主世界与内核构建不依赖该页。 |
| `native/` | C++ 批量求解、蒙皮、碰撞查询和内存接口。 |
| `tools/source.cjs` | 展开源文件，选择编译片段，提供语法解析。 |
| `tools/compile.cjs` | 将同步 JavaScript 子集编译为引用类型 WebAssembly。 |
| `tools/build-physics.cjs` | 使用 Clang 编译 C++ 批量模块。 |
| `tools/bridge.js` | 通用 WASM 的宿主函数接口。 |

## 构建

在项目根目录使用 **Node.js 26** 和支持 `--target=wasm32` 的 **clang++**：

```sh
npm run build:kernel
npm test
```

可通过 `CXX` 指定 Clang 可执行文件。`source.cjs` 使用 Node 26 内置的 Acorn，其他 Node 版本不作为当前已验证环境。

根目录 [`tools/build-kernel.cjs`](../tools/build-kernel.cjs) 依次编译批量模块和通用模块，将输出复制到 `desktop/`，生成宿主桥接，再调用离线打包脚本。

| 输出 | 用途 |
| --- | --- |
| `desktop/physics.wasm` | C++ 批量计算模块。 |
| `desktop/solver.wasm` | 通用求解模块。 |
| `desktop/solver.js` | 与通用模块配套的宿主桥接。 |
| `desktop/physics-data.js` | 两份二进制的离线 Base64 副本。 |

`kernel/` 下的中间产物由 `.gitignore` 排除，源码及桌面运行时产物保留在版本管理中。构建不会重写桌面界面或场景源码。仅替换二进制后可运行 `npm run pack:physics`，此命令不会重新编译。

## 关节标定构建

构建 36 起，角度的唯一维护位置为 [calibration.cjs](pose/calibration.cjs)。修改后依次运行 `npm run build:kernel`、`npm run build:world`、`npm run build:motion` 和 `npm run lab:clip`。前两条命令均会通过[生成器](../tools/joint-header.cjs)更新 `lab/joint-calibration.h`，通用构建还会把常量写到宿主桥接。原生 C++ 直接包含生成的头文件。提交时需保留该头文件。运行 `node --test tests/joint-calibration.test.cjs tests/world-motion.test.cjs` 检查角度表、捩骨与抓取交接。更新[校验清单](../platforms/versions.json)后再跑完整测试。

主世界和 Liver 的被动尾链使用 1.x，主动主尾链复用 2.0 原生接口。修改宿主映射后用 `npm run lab:clip` 同步本机动作实验台。修改经典链或快照恢复后执行 `npm run build:kernel`，并配套更新 `desktop/world.js` 和 `desktop/world-map.js`。Baker 的导出与面板脚本由桌面入口直接加载，见[采样与格式](../doc/technical/pose-lab.md#baker-全骨骼导出)。

构建 43 按主动状态分配身体求解器。[被动尾链](lab/passive-tail.h)增加 `tailSetup`、`tailStep` 两个导出。通用运行时增加主尾链和手指入口。按上面的四条命令构建，成套更新宿主、线程池与离线产物。用 `node --test tests/world-auto.test.cjs tests/soft-grip.test.cjs` 检查角色交接、主尾链、手指、表情与起身后的动作时钟。

构建 42 将身体旋转和冻结放入[主世界约束](lab/world-manipulation.h)，更新被动头颈牵引、胸廓蒙皮与 VMD 局部让位。新增控制位 1024，需配套更新 `desktop/world.js`、`desktop/world-map.js` 与生成产物。运行 `npm run build:kernel`、`npm run build:world`、`npm run build:motion`，再运行 `node --test tests/world-*.test.cjs`。协议见[双内核接入](../doc/technical/kernel.md#主世界双内核)。

构建 41 增加[姿势交接](lab/world-handoff.h)和[主世界 D 警告](pose/live-strip.cjs)。返回帧在左右前臂轴转前加入一个朝向值。请配套更新 `desktop/world.js`、`desktop/world-map.js` 与生成产物。依次运行 `npm run build:world`、`npm run build:motion`、`npm run lab:clip`。用 `node --test tests/world-*.test.cjs` 检查交接及实际动作采样。发布清单校验见下文。

构建 40 将主世界和独立预览的整段规划合并到 `pose/plan-track.cjs`。修改共享入口或其依赖后，依次运行 `npm run build:motion` 和 `npm run lab:clip`。桌面打包校验清单已包含 `desktop/motion-data.js`。用 `node --test tests/pose-execution.test.cjs tests/pose-clip.test.cjs tests/world-motion.test.cjs tests/buttons.test.cjs` 核对输入一致性、首次播放、取消、重算和定位。

构建 39 的逐指节驱动更新了 `js/rig/hands.js`、快照、标定表和 `desktop/world.js` 的手势输入。手指运行时与宿主应一起更新，D 层独立预览也要重新生成。原生世界模块的通信布局延续构建 38。

构建 38 新增上身参考和手指分指输入。修改 `pose/upper-frame.cjs`、`pose/calibration.cjs`、`js/rig/hands.js` 或对应原生驱动后，依次运行 `npm run build:kernel`、`npm run build:world`、`npm run build:motion` 和 `npm run lab:clip`。宿主、手指运行时、动作包和世界模块需配套更新。用 `node --test tests/world-motion.test.cjs tests/finger-motion.test.cjs tests/world-kernel.test.cjs` 检查上身跟随、分指和交互优先级。

构建 37 增加[按侧发送的摆腿参考](../doc/technical/kernel.md#vmd-原生驱动)。修改 `pose/landing.cjs` 或 `lab/vmd-motion.h` 后配套运行 `npm run build:world`、`npm run build:motion` 和 `npm run lab:clip`。桌面端需一起更新 `desktop/world-data.js` 和 `desktop/motion-data.js`。旧世界模块无法读取扩展的动作包。

## 主世界实验内核

本地开发版支持[脚本局部驱动](../doc/technical/kernel.md#脚本局部驱动)。修改 `lab/world.cpp` 的局部角度包时需重新运行 `npm run build:world`，修改 `js/surface.js` 或 `js/surface/display.js` 的表情接入时需重建通用内核。变更影响控制库时，按 [Nerve Runtime 构建说明](../doc/development/source-layout.md#nerve-runtime)另行生成桌面脚本。一起更新宿主和离线字节，再执行 `node --test tests/nerve-runtime.test.cjs tests/nerve-controls.test.cjs tests/explore-input.test.cjs tests/explore-gestures.test.cjs`。

从项目根目录执行 `npm run build:world`。已验证 Zig 0.14.1，可用 `ZIG` 指向可执行文件。[`tools/build-world.cjs`](../tools/build-world.cjs) 将 [world.cpp](lab/world.cpp) 及所引用的 K6 头文件编译为 C++17、WASM SIMD、WASI reactor 模块，检查导入和导出后生成 `desktop/world-data.js`。浏览器直接读取离线字节，无需启动互动台服务或安装编译器。三个文件描述符接口均返回不可用，不访问本机文件。

修改共享头文件后重建此模块，并复测原生实验。只修改 1.x 通用或批量模块时沿用 `npm run build:kernel`。同时维护 [桌面校验清单](../platforms/versions.json) 及[工具链许可](../licenses/world-runtime.txt)。`node --test tests/world-kernel.test.cjs` 检查切换、线程交接、换姿请求、场景接触、掌部载荷与手指响应、起身打断和重试、1.x 附属链兼容与回退。[主世界帧与手指](../doc/technical/kernel.md#主世界双内核)说明本地开发版与预览包 1 的帧长度差异。主尾链随 `build:world` 编译。其他附属链的兼容入口位于 `solver.wasm`，修改 `js/rig/chains.js` 或 `js/rig/traction.js` 后须同时更新其离线副本。局部抓取的输入包和主体反力涉及两套产物，配套重建后用 `node --test tests/soft-grip.test.cjs tests/world-kernel.test.cjs` 验证。

本地构建 35 的 [D 层执行诊断](../doc/technical/pose-lab.md#d-层物理执行)复用主世界模块。修改 `lab/motion-trace.h` 或相关解算代码后依次运行 `npm run build:world` 和 `npm run lab:clip`。修改主世界采样器时也要在生成预览前执行 `npm run build:motion`。用 `node --test tests/pose-execution.test.cjs tests/world-motion.test.cjs` 比较观察开启与关闭时的身体节点、蒙皮和回退行为。观察器默认关闭。常规的输入包和输出行长度不变。

本地构建 34 的 [2.0 原生 VMD](../doc/technical/kernel.md#vmd-原生驱动)使用新的输入标志和返回布局。修改 `lab/vmd-motion.h`、`lab/vmd-servo.h` 或 `lab/motor-gains.h` 后运行 `npm run build:world`。修改 `pose/world-frame.cjs`、`pose/forward.cjs` 或其依赖后运行 `npm run build:motion`，共享预览逻辑有改动时同步运行 `npm run lab:clip`。更新主页面时同时部署两份生成脚本、`desktop/world.js` 和动作面板。

本地构建 33 增加[主世界动作适配](../doc/technical/pose-lab.md#主世界兼容轨迹)。修改 `js/rig/` 后运行 `npm run build:kernel`。修改 `pose/world-worker.cjs` 或其求解依赖后运行 `npm run build:motion`，用 [生成器](../tools/build-motion.cjs) 更新 `desktop/motion-data.js`。主页面在本地组装 Worker 并共用内核和 VMD 读取器。独立预览仍要单独执行 `npm run lab:clip`。用 `node --test tests/world-motion.test.cjs` 检查生成脚本、播放、打断和回退。

本地构建 32 的[三段式限位](../doc/technical/kernel.md#主世界双内核)同时涉及通用模块、2.0 模块和宿主输入。依次运行 `npm run build:kernel`、`npm run build:world` 和 `npm run lab:clip`，使独立预览也使用更新后的参考角与绕行判据。用 `node --test tests/joint-bands.test.cjs tests/arm-swivel.test.cjs tests/world-kernel.test.cjs tests/pose-clearance.test.cjs tests/pose-clip.test.cjs` 验证配置、运行中调整、手指和绕行。原生拟合检查可运行 `node kernel/lab/joint-check.cjs "角色.pmx"`。

构建 31 同时改动通用手臂蒙皮和 2.0 的关节求解，需要运行以上两个构建命令。用 `node --test tests/arm-swivel.test.cjs` 检查双臂仰躺摆姿、反向受力、捩骨权重、掌面与冻结，以及 2.0 依次拖动双手。真实模型的原生限位复测见[联合限位](../doc/technical/kernel-lab.md#联合限位)。

## 片段组合与维护

求解入口使用构建标记：

```js
// #include "rig/neck.js"
```

[`tools/source-files.cjs`](../tools/source-files.cjs) 递归展开标记并检查循环引用。完整函数与相关状态在入口所属的词法作用域内组合，保留原有共享状态及初始化顺序；片段不是独立执行的浏览器脚本。

每个代码文件不得超过 **500 行**。新增函数放入所属职责片段，在入口添加标记，不需手工改动编译器的拼装顺序。新增不受支持的 JavaScript 语法或宿主函数时，需同时更新编译器和桥接接口；修改 C++ 内存布局时，还需更新 [`desktop/physics.js`](../desktop/physics.js)。

完整约定见[源码结构](../doc/development/source-layout.md)。修改源码后重建两份模块并运行测试，避免只更新离线字节或桥接的一部分。

## 验证入口

预览构建 47 的[侧躺互动](../doc/technical/kernel.md#侧躺主动互动)使用通用求解器。修改后执行 `npm run build:kernel`，同步 [校验清单](../platforms/versions.json)，用 `node --test tests/side-*.test.cjs` 检查手掌输入、手指、搭腿和表情。

构建 48、49 的[衣物接触与配件切换](../doc/technical/kernel.md#衣物接触与配件切换)涉及两份内核及批量桥接。重建后用 `node --test tests/garment.test.cjs tests/layers.test.cjs tests/side-skirt.test.cjs tests/arm-garment.test.cjs` 验证合成衣片、材质显隐、侧躺搭腿、肩袖与长手套。

### 独立实验

需要 Node 和 C++17 编译器。项目根目录下执行 `npm run lab:kernel` 运行 K0–K5。下表列出 K6 的入口。按实验选择脚本，例如用 `npm run lab:assets -- "模型路径"` 运行资产回放，可追加多个本机文件。参数、输出目录、样本和限制见[实验报告与旧编号](../doc/technical/kernel-lab.md#k6-目录与旧编号)。回放内嵌模型几何和蒙皮，仅留本机。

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

从项目根目录执行下表中的脚本，例如 `node kernel/lab/planner-check.cjs "模型路径"`。开关差异见[运行边界与测试覆盖](../doc/technical/kernel-audit.md#测试覆盖)。脚本在临时目录编译原生程序，不替换桌面 WASM。

| 脚本 | 检查项 |
| --- | --- |
| `planner-check.cjs`、`protection-check.cjs` | [支撑协同](../doc/technical/support-planner.md)的只读一致性、换姿、受力中断、手部占用与四向跌倒。报告在 `local/k64/planner/`。在 `planner-check.cjs` 后加 `--follow` 可对照协同与只读的牵手、折返及松手轨迹。运行 `traction-check.cjs` 时在参数前加 `--coordinated` 可单独记录协同档的牵引结果，输出到 `local/k64/coordinated/` |
| `traction-check.cjs` | [K6.4 站立牵引](../doc/technical/kernel-lab.md#站立牵引对照)，六种输入各测四档控制及两种辅助状态。在模型路径前加 `--rates` 可单测 30、60、120 Hz 无辅助快拉，改用 `--verify-stop` 可检查参考样本的制动和收步回归界限。`--walk`、`--walk-right` 分别做 6 秒左、右手持续前拉及随后 3 秒松手观察。`--longitudinal` 单测无辅助混合档的左右手前拉与后拉，写入 `longitudinal.json`。`--lateral` 用默认混合档、关闭辅助，沿世界横轴及默认镜头水平方向各做左右手双向持续侧拉，写入 `lateral.json`。按传入顺序覆盖 `local/k64/traction/序号/` 的逐步记录与报告 |
| `motion-check.cjs`、`joint-check.cjs` | 原动态路径的牵引、落脚、换姿和强拉联合限位 |
| `sandbox-check.cjs` | 会话、重置、抓取、强拉、动态过渡请求、待机肌力和停驱 |
| [`soft-check.cjs`](lab/soft-check.cjs) | 读取本机带尾人形，检查尾链和衣片无载自由速度、尾形保持、拖动回位及身体承重 |
| [`gait-check.cjs`](lab/gait-check.cjs) | 每个本地人形测试 12 种牵引轨迹的辅助开关对照及三档待机肌力。在模型路径前加 `--long` 改测 6 秒左右手各五条轨迹。按输入序号写入 `local/k64/gait/`。牵引期间的跌倒按轨迹记录，退出码不代表全部站稳 |
| `compliance-check.cjs` | 1.x 与基础、柔顺路径的短拉对照和换撑 |
| `lead-check.cjs` | 直拉和转向。文件路径前加 `--pursuit` 改测持续前拉，可再加 `--30hz` |
| `yield-check.cjs` | 站立提踝、低位拨腿和牵引，文件路径前加 `--30hz` 测快速前后拉 |
| `grip-check.cjs`、`reversal-check.cjs` | 急拉、深度突变、侧向折返和松手 |

### 桌面与项目回归

`npm test` 不运行上面的原生实验。各阶段需要单独复现。

- `npm run check:source`：代码行数上限。
- `node --test tests/modules.test.cjs`：加载顺序、源码组合及 Liver 状态绑定。
- `node --test tests/parallel.test.cjs`：通用 / 批量求解、线程交接、碰撞与离线字节一致性。
- `npm test`：项目回归，覆盖导入、物理、主动动作、模型库、Liver 和附属链等。

测试资产由程序生成；真实第三方模型的兼容性验收见[开发路线图](../doc/development/roadmap.md)。
