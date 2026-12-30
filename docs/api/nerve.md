# Nerve 脚本接口

[项目首页](../../README.md) · [文档目录](../README.md)

## Nerve Runtime

BaseGravity 3.0 的 Work、Liver 和 Explore 共用 Nerve 控制库。选中角色后，在 Work 新建脚本，选择「当前场景」，输入以下代码并点「装载」。角色走两步，收到 `stop` 消息后请求停步。

```js
export default function setup(actor) {
  actor.walk(2, { armSwing: 1 })
  actor.on('message', message => {
    if (message === 'stop') actor.stop()
  })
}
```

| 用途 | 主要入口 |
| --- | --- |
| 平衡、步态和保护 | `balance`、`wake`、`off`、`walk`、`move`、`turn`、`setGait`、`stop`、`fallForward`、`jumpForward`、`catchForward` |
| 感知和物理 | `sense`、`obstacle`、`stance`、`joint`、`dynamics`、`limits`、`impulse`、`physics` |
| 动作文件和关键帧 | `load`、`play`、`blend`、`motion`、`onFrame`、`keyframes`、`keyState`、`seated` |
| 图层与表情 | `compose`、`layers`、`layerWeight`、`removeLayer`、`face`、`faceChannels` |
| 操作和协作 | `item`、`partner`、`hand`、`reach`、`grasp`、`hug`、`letGo`、`gripBar`、`releaseBar` |
| 场景和调度 | `environment`、`on`、`cue`、`schedule`、`cancel`、`interrupt`、`handoff` |

- 「当前场景」从角色现有姿态开始。桌面、跳马、单杠、球、高台和墙面使用各自的起始位置与临时物体。请选择与脚本匹配的环境。Work 双人模式要求场内恰好两名可控角色，同一入口分别为两人执行。在「双人牵手」用 `actor.hand.role` 区分 `lead` 与 `follow`，用 `actor.hand.read()` 查看牵引力和间距。
- 点「运行环境」旁的动作图标导入 VMD 或 FBX。用 `const clip = actor.load('run.fbx')` 取得动作，再用 `actor.play(clip)`、`actor.blend(clip, 0.2)` 或 `actor.compose('上身', { clip, mask: ['upper'] })`。高台需要 `run.fbx`、`jump.fbx` 和 `roll.fbx`。动作文件只在本次窗口中可用，重新打开后需要再次导入。
- `actor.on('physics', fn)` 在取得主动控制后每个物理步同步调用，回调中可以读取关节和接触。接管和归还可用 `const owner = actor.handoff('临时控制')` 和 `owner.release()`。控制库会拒绝当前状态不允许的命令。详见[运行机制](../architecture/kernel.md#nerve-runtime)。

## Nerve JS 局部动作

在 Work 的脚本分栏输入下面的代码并发送 `look`。角色转头并弯曲右手食指，0.8 秒后交回控制。主动驱动继续负责平衡与未指定部位。手指需要模型有对应骨骼。

```js
export default function setup(actor) {
  actor.on('message', value => {
    if (value === 'stop') return actor.interrupt()
    if (value !== 'look' || actor.state().busy) return
    actor.compose('回头', {
      tracks: {
        turn: [[0, 0], [0.35, 25], [0.8, 0]],
        rightIndex: [[0, 0], [0.35, 0.8], [0.8, 0]]
      }
    })
  })
  actor.on('layerEnd', id => actor.cue(id + '结束'))
}
```

| 操作 | 写法与约定 |
| --- | --- |
| 状态与计时 | `actor.state()` 提供模拟时间、姿态、位置、占用和牵手状态。`actor.on('tick', fn)` 随模拟推进，最多约 30 次/秒，`actor.after(秒, fn)` 按模拟时间触发。 |
| 局部动作 | `actor.compose(id, { tracks, fade, loop, speed, weight, priority })` 可并行叠加至多 16 个不同名图层。`tracks` 中每条轨道至少两个 `[秒, 值, 可选速度]`，关节用度，手指弯曲用 0 至 1。其余选项可省略。 |
| 交接 | 用 `actor.layers()` 查看图层，`actor.layerWeight(id, 权重, 秒)` 调权，`actor.removeLayer(id, 秒)` 撤层。监听 `layerStart`、`layerEnd` 判断开始和正常结束。`actor.interrupt()` 立即中断，不等待结束回调。 |
| 表情 | 用 `actor.faceChannels()` 查看模型可用通道。`actor.face({ smile: 0.6 }, 0.2)` 过渡到目标，`actor.face({}, 0.2)` 放松。表情持续到下次设置或中断，手动表情优先。 |
| 物理 | `actor.pose('stand')` 请求站立，也可用 `seat`、`kneel`。`actor.physics.enable()` 开启主动驱动，`actor.physics.release()` 交还被动布偶。`actor.impulse([x, y, z])` 请求世界速度增量，向量长度上限 3 m/s，间隔至少 0.15 秒。 |

玩家实际牵引时只允许空闲部位的局部轨道与表情。外部动作和手动冻结会阻止整身接管。关节名和物理限制见[脚本局部驱动](../architecture/kernel.md#脚本局部驱动)。
