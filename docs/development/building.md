# 开发与验证

[项目首页](../../README.md) · [文档目录](../README.md)

## 使用现有运行时

用浏览器打开仓库根目录的 `index.html`。仅需单文件工作台时，用 Python 3 在根目录执行 `npm run build:workspace` 或 `python3 -B platforms/desktop/build.py workspace`，打开 `dist/workspace.html`。这一步使用随源码提供的运行文件，无需编译器。

`npm run mcp` 会先运行 `npm run build:workspace`。[构建脚本](../../tools/build/build-workspace.cjs)需要 Python 3.6 或以上的 3.x 版本。在 Windows 上先检查 `python`，如果命令不可用或版本过旧，再试 `python3`。其他平台用 `python3`。设置了环境变量 `PYTHON` 时，只检查指定的解释器。选定解释器后，构建失败会直接报错。

打包 BaseGravity 3.0.0 便携版前，先确认本地有 Git 标签 `workspace-b51`。运行 `python3 -B platforms/web/build.py workspace-b51`，生成 `dist/BaseGravity-3.0.0.zip` 和对应的 SHA-256 校验文件。重建旧版便携包时使用 `python3 platforms/web/build.py 2612LTS`。详细说明见[平台构建](../../platforms/README.md)。

## 从源码重建

根目录使用 Node.js 26、npm 和 Python 3。原生模块使用支持 `--target=wasm32` 的 `clang++` 以及 Zig 0.14.1。本次复现使用 Node.js 26.8.1 和 Apple Clang 21.0.0。二者可在 PATH 中提供，或通过 `CXX` 和 `ZIG` 指向可执行文件。以下命令从导入器开始，依次生成通用内核、主世界、动作、Soma 和 Nerve，再生成工作台及 SDK。保留 [runtime/manifest.json](../../runtime/manifest.json)，无需预先创建其他运行文件、`dist/` 或本机实验目录。

```sh
npm install
npm run build:all
npm test
```

清单固定七个内核文件的路径和 SHA-256。源码或编译器版本变化可能改变字节。若校验失败，按[内核构建说明](../../engine/README.md#构建)复核差异后再更新清单。打包过程不会自动接受变更。

只改控制器时，使用现有的通用内核、主世界和动作运行文件，直接运行 `npm run build:nerve`。仅生成某些原生控制能力时，例如 `node engine/nerve/native/build.cjs recovery traction`，生成器会加入所需依赖，结果保存在 `dist/nerve/subsets/balance-recovery-traction/`。子集不替换工作台 Worker。

MCP 使用独立依赖。在根目录运行 `npm ci --prefix packages/mcp --ignore-scripts` 和 `npm run test:mcp`。测试需要在本机回环地址上临时监听端口。

## 分项命令

| 命令 | 用途 |
| --- | --- |
| `npm run build` | 重建模型导入器及配套依赖许可文件。 |
| `npm run build:kernel` | 重建 1.x 两份 WASM、宿主桥接及离线嵌入数据。 |
| `npm run lab:pose` | [姿态优化实验](../architecture/pose-lab.md)记录经典播放并检查单臂让位能力。追加 `-- --window` 比较逐帧与多碰撞短窗结果，`-- --girdle` 另测肩带协同，`-- --torso` 继续检查胸廓侧倾与腰部旋转。结果均不写回场景。 |
| `npm run mcp`、`npm run test:mcp` | 安装 [MCP 服务](../api/mcp.md#basegravity-mcp-服务)的独立依赖后，前者重建并启动本机网页，后者用临时端口检查协议和连接权限。 |
| `npm run build:soma` | 生成 [Soma 被动接口](../api/soma.md)、类型声明和许可。 |
| `npm run build:nerve` | 从[引擎源码](source-layout.md#nerve-runtime)重建 Soma、原生控制库、三套物理模块和离线 Worker。 |
| `npm run build:sdk` | 组装独立的 [Physics SDK](../../packages/physics-sdk/README.md)。 |
| `npm run build:motion` | 生成[主世界动作规划脚本](../architecture/pose-lab.md#主世界兼容轨迹)，随主页面离线使用。 |
| `npm run lab:clip` | 构建[独立动作预览](../architecture/pose-lab.md#阶段-4-整段离线预览)。用浏览器打开 `local/BaseGravity-Motion.html`，选择 PMX 和 VMD，点击「生成兼容轨迹」，可比较原动作 A、兼容目标 C 和[主世界 2.0 执行结果 D](../architecture/pose-lab.md#d-层物理执行)。按 4 对照 C / D，按 5 单看 D。左侧选择部位，用「下一处」定位偏离峰值，Shift 加左右方向键按 120 Hz 逐步检查。青圈为髋中心对齐后的目标，实点为测量值。可导出含偏离证据的 JSON 报告。 |
| `npm run lab:intent` | [阶段 3 离线实验](../architecture/pose-lab.md#阶段-3-动作意图与跨体型)检查抱胸、摸头和鼓掌的关键关系。支持源骨架对照和手工标注。抱胸可调用双侧锁骨，追加 `-- --fixed` 对比固定肩结果。 |
| `npm run build:world` | 用 Zig 0.14.1 单独构建 2.0 主世界离线模块。 |
| `npm run pack:physics` | 用现有 WASM 更新离线字节副本。 |
| `npm run check:source` | 检查项目代码文件不超过 500 行。 |
| `npm test` | 先检查行数，再运行导入、物理、并行与模块回归测试。 |

应用交互、Liver 和内核已按函数职责拆分。浏览器保留经典脚本加载，内核片段在编译时组合，保留原有词法作用域。新增模块、加载顺序及生成产物维护方法见[源码结构](source-layout.md)。
