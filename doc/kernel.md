# PMX Studio 内核 1.1.0

此包供桌面网页集成。直接使用布娃娃应用时，请下载 [PMX Studio 完整项目](https://github.com/billow-css/pmx-studio/archive/refs/tags/v1.1.0.zip) 并打开 `index.html`。

## 文件与加载顺序

请保留目录结构。浏览器需支持 WebAssembly 引用类型。使用以下经典脚本顺序即可离线加载，无需通过网络请求 WASM 文件。

```html
<script src="hybrid/math.js"></script>
<script src="hybrid/picker.js"></script>
<script src="desktop/physics-data.js"></script>
<script src="desktop/physics.js"></script>
<script src="desktop/solver.js"></script>
<script src="desktop/parallel.js"></script>
```

- `desktop/solver.wasm` 提供通用求解，包括关节、姿势、软体和场景接触。主线程与 Worker 都需要它。
- `desktop/physics.wasm` 提供骨架、衣料、表面和碰撞查询的批量计算。单个批量实例无法创建时，对应任务可以走通用 WASM 路径。
- `desktop/physics-data.js` 是两个二进制的离线副本。`desktop/physics.js` 与 `desktop/solver.js` 负责内存布局、函数绑定和浏览器对象交换。请同时更新这组文件。
- `hybrid/math.js` 和 `hybrid/picker.js` 提供基础向量运算、控制参数和射线拾取。`desktop/parallel.js` 提供可选的 Worker 调度。

## 最小运行示例

在上述脚本后运行以下代码。测试球无需角色文件和 WebGL 绘制。示例会模拟一秒并输出球心坐标。

```js
const {model,sim}=makeBall();
const surface=sim.surface=hybridSurface(model,sim);
for(let i=0;i<120;i++){
  surface.advance(1/120,true);
  sim.step(1/120,9.8);
  surface.sync();
  surface.floorContacts(1/120);
  surface.display(true);
}
console.log(sim.top.p);
```

人形模型通过 `rig(model)` 初始化，模型数据格式见完整项目的 `src/pmx.js` 和 `tools/import.js`。初始化会缩放骨骼和顶点，每个角色应使用独立的输入副本。将返回值作为 `sim`，用 `hybridSurface(model,sim,images)` 建立表面。每个物理子步先更新表面接触，再更新骨架。每个显示帧调用 `sync`、`floorContacts` 和 `display`。渲染侧读取 `surface.matrices`、`surface.base` 和 `surface.out`。模型导入器、场景 UI 和渲染器由完整项目提供。

## 校验与维护

在独立包根目录运行 `shasum -a 256 -c SHA256SUMS` 检查文件。更换配套二进制后运行 `node tools/pack-physics.cjs` 重建离线副本。完整项目中可执行 `npm test`，测试包括 Worker 交接、通用与批量求解的一致性以及嵌入字节校验。

求解器以二进制形式分发。打包脚本仅生成离线副本。项目许可见包内 LICENSE。
