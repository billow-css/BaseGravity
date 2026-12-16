# BaseGravity 内核接入

[项目首页](../../README.md) · [文档目录](../README.md) · [源码与构建](../../kernel/README.md) · [物理原理](physics.md)

更新于 2026-12-16。本文说明当前工作区的运行时接入。直接使用应用时保留仓库目录并打开 `index.html` 即可；下面的最小示例用于自行集成求解器。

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
