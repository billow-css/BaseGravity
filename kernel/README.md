# BaseGravity 内核源码与构建

[项目首页](../README.md) · [接入说明](../doc/technical/kernel.md) · [源码结构](../doc/development/source-layout.md) · [技术文档](../doc/technical/physics.md)

更新于 2026-12-16。本目录包含通用求解器的 JavaScript 源码、C++ 批量内核及编译工具，使用根目录的 Apache 2.0 许可。

## 目录职责

| 位置 | 内容 |
| --- | --- |
| `js/rig.js`、`js/rig/` | 人形初始化、关节、平衡、起身、注视、动画兼容、附属链和步进。 |
| `js/surface.js`、`js/surface/` | 表面初始化、形态键、按压、布料、层间接触和显示合成。 |
| `js/player.js`、`js/scene.js`、`js/ball.js` | 交互支撑、场景查询和测试球。 |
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

## 片段组合与维护

求解入口使用构建标记：

```js
// #include "rig/neck.js"
```

[`tools/source-files.cjs`](../tools/source-files.cjs) 递归展开标记并检查循环引用。完整函数与相关状态在入口所属的词法作用域内组合，保留原有共享状态及初始化顺序；片段不是独立执行的浏览器脚本。

每个代码文件不得超过 **500 行**。新增函数放入所属职责片段，在入口添加标记，不需手工改动编译器的拼装顺序。新增不受支持的 JavaScript 语法或宿主函数时，需同时更新编译器和桥接接口；修改 C++ 内存布局时，还需更新 [`desktop/physics.js`](../desktop/physics.js)。

完整约定见[源码结构](../doc/development/source-layout.md)。修改源码后重建两份模块并运行测试，避免只更新离线字节或桥接的一部分。

## 验证入口

- `npm run check:source`：代码行数上限。
- `node --test tests/modules.test.cjs`：加载顺序、源码组合及 Liver 状态绑定。
- `node --test tests/parallel.test.cjs`：通用 / 批量求解、线程交接、碰撞与离线字节一致性。
- `npm test`：完整回归，覆盖导入、物理、主动动作、模型库、Liver 和附属链等。

测试资产由程序生成；真实第三方模型的兼容性验收见[开发路线图](../doc/development/roadmap.md)。
