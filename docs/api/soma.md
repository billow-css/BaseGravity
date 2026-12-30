# Soma 被动物理接口

[项目首页](../../README.md) · [文档目录](../README.md) · [引擎构建](../../engine/README.md)

Soma 从 1.x 的骨架和表面求解器组装独立的被动物理模块。根目录安装依赖后运行 `npm run build:soma`，产物写入 `dist/soma/`。以下示例可在根目录的 Node.js ES 模块中运行，无需引入模型。

```js
import { World, fixedDelta } from './dist/soma/soma.mjs'

const world = new World()
const ball = world.addBall({ height: 2 })
world.step(12)
console.log(world.ticks * fixedDelta, ball.position)
world.dispose()
```

- `world.addPMX(bytes)` 从 PMX 数据创建角色，`world.addModel(asset)` 接收已解码的模型。输入由调用方提供。
- `world.step(n)` 按固定步长推进。每步为 1/120 秒，`world.advance(seconds)` 按累计时间推进。
- `body.joints` 读取关节信息。`applyForce`、`applyImpulse` 和 `applyTorque` 分别施加力、冲量和力矩。`writeState()` 按关节输出位置与速度。
- `world.remove(body)` 移除单个物体，`world.dispose()` 释放世界。

参数和返回类型见[接口声明](../../engine/soma/src/soma.d.mts)。工作台中的主动控制与调度见 [Nerve 脚本接口](nerve.md)，独立发行的 npm 包见 [Physics SDK](../../packages/physics-sdk/README.md)。
