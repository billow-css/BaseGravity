# BaseGravity Physics SDK

用 Node.js 或浏览器运行 BaseGravity 的物理内核。一个 ESM 模块内嵌 WASM，导入时不需要下载额外文件。无需 WebGL、桌面界面或渲染器。包含 TypeScript 声明，不含模型或动作资产。

当前源码采用 [MITNC-1.0](https://github.com/billow-css/BaseGravity/blob/main/LICENSE)。已发布的 `@billow-css/basegravity@0.1.0` 仍适用 Apache-2.0。使用安装包时请查看包内的 `dist/LICENSE` 和第三方运行时声明 `dist/world-runtime.txt`。

## 从 GitHub Packages 安装

使用 Node.js 22 或更高版本。在消费项目的 `.npmrc` 中添加下面一行。只把这个作用域指向 GitHub。

```ini
@billow-css:registry=https://npm.pkg.github.com
```

按 [GitHub 的 npm 登录说明](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-npm-registry)准备有 `read:packages` 权限的经典个人访问令牌，在密码提示处输入。不要将令牌写入项目文件或浏览器代码。

```sh
npm login --scope=@billow-css --registry=https://npm.pkg.github.com --auth-type=legacy
npm install @billow-css/basegravity
```

## 第一秒模拟

在项目中保存为 `demo.mjs` 并运行 `node demo.mjs`。球心从 2 米高处落下。世界坐标以米为单位，Y 轴向上，地面为 Y = 0。

```js
import { PhysicsWorld, versionInfo } from '@billow-css/basegravity';

const world = new PhysicsWorld({ gravity: 9.8 });
const ball = world.addBall({ height: 1 });
world.step(120);
console.log(versionInfo, ball.position);
world.dispose();
```

## 接入角色

```js
import { readFile } from 'node:fs/promises';
import { PhysicsWorld } from '@billow-css/basegravity';

const world = new PhysicsWorld();
const actor = world.addPMX(await readFile('character.pmx'), { active: true });
console.log(actor.solver, actor.fallbackReason);
actor.playVMD(await readFile('dance.vmd'), { loop: false, weight: 0.8 });
const xyz = new Float32Array(actor.vertexCount * 3);
for (let frame = 0; frame < 60; frame++) {
  world.step(2);
  actor.writePositions(xyz);
  // 在这里把 xyz 写入渲染器的位置缓冲。
}
actor.stopVMD();
actor.setActive(false);
world.dispose();
```

浏览器打包项目可用 `await file.arrayBuffer()` 代替读取文件。在渲染帧中调用 `world.advance(deltaSeconds)`。它接受 0 至 1 秒，累积未满一步的时间，返回实际推进的步数。切回后台标签时应重新取时或限制帧间隔。确定性采样可直接调用 `world.step(n)`，每步 1/120 秒。

## 交互与输出

| 操作 | 用法 |
| --- | --- |
| 取网格 | `body.mesh` 缓存三角形索引、UV 和材质分组。分组的 start 和 count 以索引计，贴图名来自模型。每帧用 `body.writePositions(buffer)` 读取形变后的世界坐标，法线与材质交由渲染器处理。 |
| 拾取与按压 | `const hit = world.raycast(origin, direction)` 返回最近的动态物体命中或 null。命中后，在下一次模拟或表面更新前调用 `world.press(hit)`。同一物体连续按压会滑动。用 `hit.body.release()` 松手。 |
| 推动 | `world.nudge(hit, 1)` 按射线方向轻推，或用 `body.push([vx, vy, vz])` 改变运动。 |
| 骨架控制 | 从 `body.joints` 取物理节点的 index 和位置。用 `body.drag(index, target)` 更新世界空间目标，`release()` 结束拖动，`freeze(index)` 固定，`unfreeze()` 全部释放。 |
| 姿态与表情 | `actor.setActive(true)` 启用主动控制，无法拟合时查询 `fallbackReason`。从 `actor.expressions` 选择表情键，`setExpression(key, amount)` 接受 0 到 1，空键清除。 |
| 场景 | `world.addStaticMesh(xyz, indices)` 添加静态三角网格，返回移除函数。动态物体之间使用前一步网格作为碰撞快照。 |
| 生命周期 | `body.reset()` 回到出生位置，`world.remove(body)` 移除单个物体，`world.dispose()` 释放整个场景。 |

## 边界

- 支持具有可识别人形骨骼的 PMX 2.0 / 2.1。骨架按内核规则归一化。坐标偏移使用 x、z 和 height，测试球的 height 是相对初始球心高度 1 米的增量。
- VMD 读取骨骼轨道并用实时驱动播放。没有桌面端的离线姿态规划、表情轨、相机、贴图解码或 UI。射线按网格和材质显隐命中，不采样贴图透明通道。
- 同步单线程步进。建议将批量离线计算放入自己的 Worker。需要支持 WebAssembly 引用类型和相应文本解码器的运行环境。
- SDK 版本与内核构建号分别维护，可通过 `versionInfo` 查询。[技术说明](https://github.com/billow-css/BaseGravity/blob/main/doc/technical/kernel.md)介绍自动切换和接触模型。
