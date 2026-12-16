# BaseGravity 内核源码

本目录提供与当前项目配套的物理解算源码及编译工具，使用项目根目录的 Apache 2.0 许可。

- `js/rig.js` 包含骨架、关节、主动驱动和附属骨骼求解。
- `js/surface.js` 包含表面形变、布料及拾取。
- `js/player.js`、`js/scene.js`、`js/ball.js` 包含交互支撑、场景接触和测试刚体。
- `native/` 包含 C++ 批量计算、碰撞查询及内存接口。
- `tools/compile.cjs` 将同步 JavaScript 子集编译为 WebAssembly。
- `tools/build-physics.cjs` 使用 Clang 编译原生批量内核。
- `tools/bridge.js` 提供通用 WASM 的宿主接口。

在项目根目录使用 Node.js 26 和支持 `--target=wasm32` 的 `clang++` 构建。

```sh
npm run build:kernel
npm test
```

可用 `CXX` 指定 Clang 路径。编译器使用 Node 26 内置的 Acorn，因此其他 Node 版本需要单独验证。

构建生成 `desktop/physics.wasm`、`desktop/solver.wasm`、`desktop/solver.js` 以及离线数据文件 `desktop/physics-data.js`。内核目录中的中间产物由 `.gitignore` 排除。源码可直接纳入版本管理，构建不会覆盖桌面场景或界面代码。

新增编译器不支持的 JavaScript 语法或宿主函数时，需要同时更新编译器和宿主接口。修改 C++ 内存布局时，也需要更新 `desktop/physics.js`。
