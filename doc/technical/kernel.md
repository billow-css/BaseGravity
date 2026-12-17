# BaseGravity 内核接入

[项目首页](../../README.md) · [文档目录](../README.md) · [源码与构建](../../kernel/README.md) · [物理原理](physics.md)

更新于 2026-12-16。本文说明当前工作区的运行时接入。直接使用应用时保留仓库目录并打开 `index.html` 即可；下面的最小示例用于自行集成求解器。

## Liver 与主场景的驱动设置

角色配置 `physics.driveStage` 按顺序启用前 N 项驱动，依次为 `armTrial`、`predictSteps`、`legTrial`、`coordinate`、`adaptive`。取值为 0 至 5 的整数，缺失或无效时按 0 处理。主场景及预览共用配置映射，主动驱动总开关仍可独立关闭。启用有限力矩后，单手目标直接交给内核，跳过旧的输入平滑。

## 单臂试验接口

本地开发版设置 `r.drive.enabled=true` 和 `r.drive.armTrial=true` 后，用 `r.step` 输入单侧腕或掌节点及目标。双手、旋转、冻结、抱持及有动作片段时退出试验。抓点每步施加一次冲量，肘部在站立、迈步或跟随时跟踪初始屈曲角，松开后最多恢复一秒。步态仍使用原有目标规划。

`r.drive.armSample` 提供 `force`、`impulse`、抓取冲量估算功 `work`、`torque` 与局部预测功率 `power`。上限依次为力 85、力变化率 1800、力矩 6、正功率 18，均为内部单位。功率估计在接触投影前计算，不能代替全身能量审计。

## 足底与预测迈步试验

在单臂试验基础上启用 `r.drive.predictSteps=true`。地面摩擦 `floorGrip` 默认 0.82，试验范围 0 到 2。原生投影和通用路径分别累加踝、趾的地面法向位置修正，以修正量除以逆质量和步长平方估计载荷。该估计依赖投影迭代及约束顺序，不能解释为测力台读数。切向修正受摩擦系数和法向修正量限制。外部道具碰撞没有单独的受力传感。

`r.drive.footing` 的 `loads` 和 `slip` 按左踝、右踝、左趾、右趾排列。当前步规划采用上一物理步的承重接触，按节点质量加权计算质心，滤波水平速度后估计捕获点 `capture`。将上一步单手牵引力按 0.21 秒预测窗口外推，测量相对承重点凸包的偏离 `gap`。越界和回归使用不同阈值。双脚无承重时清空预测。

跟随时先向支撑侧移重，最长等待 75 ms，失衡较大时直接迈步。计划位移受腿长和髋高限制。记录目标 `target`、水平误差 `error` 和是否承重落地 `landed`。沿用现有摆腿与躯干辅助，尚未建立全身力矩或地形可达性求解。两份 WASM、离线数据和宿主桥接须配套更新。

## 双腿有限力矩试验

在预测迈步基础上打开 `r.drive.legTrial=true`。读取 `r.drive.legs.left` 与 `right` 的 `hip`、`knee`、`ankle` 可获得目标角、当前角、力矩与本步预测功率。未激活时 `legs` 为空。低负载和停驱时关节角记录可能保留上次值。

- 髋使用腰至骨盆的轴线与大腿夹角，膝使用大腿与小腿夹角，踝使用小腿与脚尖方向。角度由两髋连线确定符号，髋与踝采用绑定姿态作为参考。各关节仅驱动一个相对角度。
- 依据摆腿进度、落地时髋部下降速度和承重调整目标。髋、膝、踝力矩上限为 10、14、5，正功率上限为 30、42、14，均使用内部单位。踝部驱动随支撑和摩擦减弱。悬空、冻结、抱持、起身及雕像模式停驱。
- 依据两脚承重比例在约三分之一秒内渐入，最多削减 32% 的非足部节点垂直姿态辅助。这个比例是控制增益变化，不能据此推算腿部承担的体重。横向平衡与摆腿仍有辅助。高水平牵引持续时，捕获点越界阈值由髋高的 8.5% 最多降低至 6.3%，减轻受力但不迈步的情况。

## 全身协调试验

下肢试验开启后设置 `r.drive.coordinate=true`。读数在 `r.drive.legs?.gait`，关闭或失去支撑后清除。使用支撑坐标系下两踝的实际前后差，扣除初始站姿差异，平滑得到带符号的 `stride`。骨盆与肩线的附加偏航目标分别为 `0.105 × stride` 和 `−0.13 × stride` 弧度。它们与角色转向、接触及外力共同影响最终姿态。

按左右承重差侧移，按前向速度和加速度调节躯干倾斜，脚底打滑时衰减。自由臂沿用平衡驱动，以实测步幅替换定时摆动，跳过被抓住的手臂。停步后目标渐退。该层仍使用姿态辅助，未给整个躯干和肩关节建立独立力矩模型。

## 自动起身

主场景和 Liver 共用主动驱动的自动起身逻辑。倒地接触累计超过 1.1 秒后检查胸口速度。若胸口贴地，也可通过双肩和双髋的速度判断是否稳定。俯卧撑起时，胸口深度约束遇到地面会带动上身一起抬升。

手掌或肘部建立支撑后，双腿错时回收。侧卧优先保留较低一侧的手支撑，仰卧时手腕和手掌先后向髋旁移动。以脚部接触时间、髋部和双踝中点的水平距离控制卸力及伸膝进度。支撑不足时暂停推进，连续受阻超过 1.25 秒便放弃本轮起身。髋部上升过快时降低动作进度并衰减向上速度。这些判据基于位置和速度，未测量实际地面反力。

## E3.1 单手牵引

连续步态开启时，单手腕或掌的局部弹簧刚度与阻尼调整为 1600 和 65，局部力及肘部力矩仍遵守单臂上限。直接拖拽的目标速度上限为每秒 8 个场景单位。G 单手保留原来的靠近速度曲线。

局部弹簧之外，内核按平滑抓点和受力点的误差施加额外的整体平移冲量。误差从 0.04 到 0.15 逐渐加载，前 0.14 秒限制加载幅度，接近目标时按相对速度制动。每步向可运动的身体节点施加相同速度增量，随后求解关节和接触。它是玩家输入的外部辅助，未模拟沿手臂逐段传递的全部作用力。加速度上限随目标速度从 26 提升到 44。超过跟随能力仍可能有误差。

`armSample.transport` 记录本步附加速度增量，`transportWork` 记录对应估算功，与局部 `force` 和 `work` 分开。松手立即清零，重新抓取从零加载。双手、旋转、冻结、抱持及动作片段不走这一分支。

## 连续步态试验

在全身协调基础上启用 `r.drive.adaptive=true`。单手牵引的 `r.drive.footing?.pace` 记录平滑速度、受力和候选阶段，`r.drive.plan?.stage` 记录当前步态。名称不代表动作质量评分。

以站立髋高归一化速度，结合目标速度、手腕水平负载与质心速度。对抗、踱步、碎步、行走、疾行和跑步的插值节点分别为 0、0.22、0.48、0.89、1.44、2.04。名称切换带滞回，步幅、时长与抬脚高度按速度连续插值，单步内固定时长。手臂伸展且持续受力时允许提前迈步。

高速时向承重足和髋施加成对冲量，再屈腿回收。短暂腾空时保留步幅计划并暂停支撑驱动。地面接触决定是否离地。追赶脚回到站距时显示收步。

## 运行时文件与顺序

浏览器需支持 WebAssembly 引用类型。以下经典脚本提供数学工具、拾取、两份内核的离线字节和宿主桥接：

```html
<script src="hybrid/math.js"></script>
<script src="hybrid/picker.js"></script>
<script src="desktop/physics-data.js"></script>
<script src="desktop/physics.js"></script>
<script src="desktop/solver.js"></script>
```

路径从仓库根目录计算。按此方式加载不需要通过 `fetch` 读取 WASM，支持本地 `file://`。应用完整脚本顺序以 [`index.html`](../../index.html) 为准；不要用旧版单一 `app.js` 的清单替换它。

| 文件 | 职责 |
| --- | --- |
| `desktop/solver.wasm` | 通用求解：骨架、关节、手指、附属链、表面接触及交互支撑。 |
| `desktop/physics.wasm` | C++ 批量计算：约束投影、蒙皮、衣料、层间分离及碰撞查询。 |
| `desktop/physics-data.js` | 两份 WASM 的 Base64 离线副本，主页面和 Blob Worker 使用。 |
| `desktop/physics.js` | 批量内核的实例、内存布局和数据接口。 |
| `desktop/solver.js` | 通用内核的宿主桥接和函数绑定。 |

请同时更新二进制、桥接和离线数据。批量模块的某项任务不可用时可转入通用 WASM 路径；通用求解仍依赖 `solver.wasm`。

## 最小运行示例

在上述脚本之后执行。测试球无需外部资产或 WebGL，下面模拟一秒并输出球心：

```js
const {model, sim} = makeBall();
const surface = sim.surface = hybridSurface(model, sim);
for (let i = 0; i < 120; i++) {
  surface.advance(1 / 120, true);
  sim.step(1 / 120, 9.8);
  surface.sync();
  surface.floorContacts(1 / 120);
  surface.display(true);
}
console.log(sim.top.p);
```

测试球是内核对照工具；桌面应用默认显示空场景，并隐藏内部测试球。

## 接入人形模型

`rig(model)` 建立骨架，`hybridSurface(model, sim, images)` 建立表面。模型数据结构参见 [PMX 解析器](../../src/pmx.js)与[其他格式转换器](../../tools/import.js)。初始化会修改并缩放骨骼和顶点，每个角色实例需提供独立数据副本。

每个固定子步先调用表面的 `advance`，再调用骨架 `step`。一批子步结束后更新 `sync`、`floorContacts` 和 `display`。渲染读取 `surface.matrices`、`surface.base` 与 `surface.out`；拾取也要使用形变后的表面。完整场景的执行次序见 [`hybrid/app/frame.js`](../../hybrid/app/frame.js)。

场景接触由 [`desktop/scene.js`](../../desktop/scene.js) 管理对方网格快照，并使用 [`kernel/js/scene.js`](../../kernel/js/scene.js) 中的碰撞树与接触平面逻辑。求解当前角色时不会直接写入对方节点，不能假设具有严格的双向冲量守恒。

## 主动控制与动作

人形内核默认被动。设置 `sim.drive.enabled = true` 启用主动控制，`sim.drive.autoRise = true` 允许自动起身。`sim.step(dt, gravity, drag, fingers, carry, eye, palms, environment)` 的后续参数为可选交互数据；没有玩家时 `eye` 传入 `null`。

VMD 支持由可选的 `hybrid/motion.js` 提供：将 ArrayBuffer 交给 `readVMDBones`，把结果赋给 `sim.action.clip`，并设置 `sim.action.clip.anchor = sim.origin().slice()`。独立接入无需调用网页控制面板。VMD 轨道支持范围与打断行为见[项目首页](../../README.md)。

抱持支撑 `makeCarry` 的调用与状态字段见 [`kernel/js/player.js`](../../kernel/js/player.js) 及 [`tests/active.test.cjs`](../../tests/active.test.cjs)。`setStatue` 等内核能力仍保留，当前桌面上下文菜单不提供雕像化入口。头部反应使用朝向调整，不额外设计眼球运动。

## 并行接入

[`desktop/parallel.js`](../../desktop/parallel.js) 提供可选线程池。它依赖完整场景的资产、动态状态与网格快照协议，不是增加一个脚本标签就会自动并行。

应用把符合条件的后台角色交给最多 4 个 Worker，当前交互角色留在主线程。后台返回表面与动态状态，角色切换线程时同步历史状态；过期结果会被丢弃。线程不可用或超时使用串行路径。参照 [`tests/parallel.test.cjs`](../../tests/parallel.test.cjs) 集成与验证。

## 源码、构建与分发

使用 Node.js 26；原生构建需要支持 `--target=wasm32` 的 `clang++`：

```sh
npm run build:kernel
npm test
```

`npm run pack:physics` 只用已有 WASM 重建离线数据，不编译源码。构建输出及 `CXX` 配置见[内核构建说明](../../kernel/README.md)。求解器源码按职责拆入 `kernel/js/rig/` 与 `kernel/js/surface/`，在编译时展开片段，不能作为独立浏览器脚本逐个执行。

从历史 Releases 下载的独立包可能早于当前工作区。若包内附带 `SHA256SUMS`，可在包根目录运行 `shasum -a 256 -c SHA256SUMS` 校验；不要混用不同构建的桥接与二进制。当前源码许可见 [LICENSE](../../LICENSE)。
