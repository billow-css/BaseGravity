<h1 align="center">
  <img src="docs/media/basegravity.svg" width="64" height="64" alt=""><br>
  BaseGravity
</h1>

<p align="center">在桌面或浏览器里播放、干预和编排三维角色动作</p>

<p align="center">
  <a href="#下载-basegravity-30"><strong>下载 BaseGravity 3.0</strong></a>
  · <a href="#快速开始">快速开始</a>
  · <a href="docs/README.md">文档</a>
  · <a href="#桌面版与更新">桌面版与更新</a>
</p>

播放一段 VMD 动作，试着抓住角色的一只手。你可以带着这条手臂移动，其他有动作轨道的部位继续播放。松手后，手臂会逐渐跟上当前节拍。原始动作文件保持不变。

BaseGravity 是一款开源的三维角色物理动画工作台。主动布娃娃会尝试维持姿态、跟随牵引，失去平衡时还会迈步或跌倒。你可以直接用鼠标施力，也可以用 JavaScript 指定哪些部位跟随动画、哪些部位交给物理模拟，以及何时交还控制权。

## 下载 BaseGravity 3.0

**BaseGravity 3.0.0 · 工作台构建 51**　Desktop 1.0.0 和浏览器便携版都包含完整工作台与物理内核。任选一种即可开始，请自备角色模型和动作文件。

| 运行环境 | 下载与启动 |
| --- | --- |
| macOS 14+ · Apple Silicon | [下载 Desktop 1.0.0 DMG](https://github.com/billow-css/BaseGravity/releases/download/desktop-v1.0.0/BaseGravity-Desktop-1.0.0-macOS-arm64.dmg)，打开磁盘映像，将 BaseGravity 拖入「应用程序」。 |
| Windows 10/11 · x64 | [下载 Desktop 1.0.0 EXE](https://github.com/billow-css/BaseGravity/releases/download/desktop-v1.0.0/BaseGravity-Desktop-1.0.0-Windows-x64-Setup.exe)，安装后从开始菜单启动。缺少 WebView2 时需要联网。 |
| Chrome 或 Edge | [下载 3.0.0 便携版 ZIP](https://github.com/billow-css/BaseGravity/releases/download/workspace-b51/BaseGravity-3.0.0.zip)，解压后打开 **`BaseGravity.html`**，无需安装或启动服务器。 |

macOS 版仅有本地签名，未经 Apple 公证。Windows 安装程序未签名，尚待 Windows 实机验收。浏览器需支持 WebGL 2 和 WebAssembly 引用类型。

[Desktop 发布说明与校验值](https://github.com/billow-css/BaseGravity/releases/tag/desktop-v1.0.0) · [工作台与便携版发布说明](https://github.com/billow-css/BaseGravity/releases/tag/workspace-b51) · [从旧版升级](#桌面版与更新)

## 快速开始

### 放入第一个角色

1. 在 **Work** 点「打开资产库」，也可以点击视口后按 **Q**。
2. PMX 请选择「导入文件夹」，将模型和贴图一起导入。VRM 或人形 GLB 请选择「选择文件」。无法识别人形骨架的 GLB 会作为静态物件放入。
3. 首次导入会打开角色编辑器 **Liver**。先保留默认设置，点「保存资产」回到 Work。下次点击资产卡片就能再次放入角色。
4. 选中角色，在右侧 **Nerve → 角色驱动** 里选择「主动布娃娃 2.0」和「站立」。确认左下角的世界正在运行。

### 试试牵手

点击视口，按 **Tab** 切到第一人称的 **Explore**。用 **WASD** 靠近角色，准星对准手掌变蓝后按住 **G**。等手部标记出现，再点左键。准星变成金色就牵住了。继续按住 **G**，慢慢后退几步，观察角色怎样跟步。松开 **G** 放手。

按 **Esc** 或 **Alt / Option** 释放鼠标。想让角色主动伸手或回应挥手，请开启「触碰反应」，并在 [Liver 的行为页](docs/guide/liver.md#liver-行为与调试)启用相应规则。

> [!IMPORTANT]
> `.bgscene` 保存场景布局、角色姿势和视角，模型与贴图仍从本机资产库读取。换浏览器或清理数据前，请保留原始资产。[查看保存范围](docs/guide/liver.md)

## 操作指南

| 我想做什么 | 从哪里开始 |
| --- | --- |
| 摆姿势、拖动身体、冻结部位 | [Work 场景与脚本](docs/guide/work.md) · [鼠标与快捷键](docs/guide/controls.md) |
| 调整部件、衣物、骨骼和表情 | [Liver 角色编辑](docs/guide/liver.md) · [表情控制器](docs/architecture/expressions.md) |
| 以第一人称挥手、牵引或发出拥抱邀请 | [Explore 互动](docs/guide/explore.md) |
| 给不同体型的角色播放同一段动作 | [格式与兼容范围](docs/guide/characters.md) · [VMD 兼容轨迹](docs/guide/motion.md#主世界-vmd-兼容轨迹) |
| 保存表演结果 | [Baker 导出 VMD 骨骼动作](docs/guide/motion.md#baker-动作导出) · [录制 1080p 无声视频](docs/guide/motion.md#玩家视角录像) |

将 FBX 作为场景资产导入时，Work 会把它当作静态物件。要使用 FBX 动作，请在脚本栏的「运行环境」旁点动作导入按钮。复杂服装、非标准骨架和大幅动作仍可能出现穿插或关节偏差。

## 用 Nerve.js 组合动作

回到 **Work**，选中站稳的角色，打开下方的「脚本」。默认的 `scene.js` 已填好消息 `wave`，点「发送」就能试用挥手。切换到 Explore 会停止 Work 脚本。要改变角色在 Explore 中如何回应玩家，请编辑 **Liver → 行为**。

接下来让角色边走边抬左臂。这个示例无需动作文件。如果之前导入过 VMD，请先点「卸载」。若角色仍被冻结，点击视口后按 **R** 解冻。点 **＋** 新建脚本，将「运行环境」设为「当前场景」，用以下代码替换文件里的模板，点「装载」。

```js
export default function setup(actor) {
  actor.on('step', count => actor.cue(`第 ${count} 步`))
  actor.walk(2, { armSwing: 1 })
  actor.compose('抬左臂', {
    tracks: {
      leftArm: [[0, 0], [0.3, 45], [0.9, 0]]
    }
  })
}
```

角色边走边抬起左臂，控制台依次显示「第 1 步」「第 2 步」，走完后角色回到平衡状态。`leftArm` 的每一对数字表示时间（秒）和目标角度（度）。把中间的 `0.3` 改成 `0.6` 再装载，左臂会用更长时间抬起，步数保持不变。输入 `actor.` 可查看补全候选。[查看脚本接口与更多示例](docs/api/nerve.md)

也可以通过[本机 MCP 服务](docs/api/mcp.md)让 Agent 读取 Work、编辑脚本和单步运行。默认只读 Work，脚本控制需要授权。当前源码另可授权读取 Explore 和 Liver 的角色与视口，并在 Liver 临时预览表情。只读客户端也能读取 Work 草稿和视口截图，请只连接可信的客户端。标准安装包和便携版不内置服务，可从源码启动，或构建带 MCP 的 macOS 开发版。

## 开发与验证

[下载主分支源码](https://github.com/billow-css/BaseGravity/archive/refs/heads/main.zip)后，保留完整目录，用新版 Chrome 或 Edge 打开根目录的 **`index.html`**。运行文件已随源码提供，无需安装 Node.js。主分支可能包含尚未打包的改动。

| 模块 | 用途 |
| --- | --- |
| [Soma](docs/api/soma.md) | 创建被动物理世界，读取关节状态，施加力、冲量和力矩。 |
| [Nerve.js](docs/api/nerve.md) | 控制平衡与移动，混合局部动作，调度事件和交接控制权。 |
| [Physics SDK](packages/physics-sdk/README.md) | 在自己的 Node.js 或浏览器项目中独立接入物理内核。[GitHub Packages](https://github.com/billow-css/BaseGravity/pkgs/npm/basegravity) |

只需生成单文件工作台时，在仓库根目录运行 `python3 -B platforms/desktop/build.py workspace`，使用浏览器打开 `dist/workspace.html`。

完整重建需要 Node.js 26、npm、Python 3、支持 `wasm32` 的 Clang 和 Zig 0.14.1。构建使用仓库内的引擎源码，无需 `local/` 目录。工具链配置与内核校验见[构建指南](docs/development/building.md)。

```sh
npm install
npm run build:all
npm test
```

[源码结构](docs/development/source-layout.md) · [引擎构建](engine/README.md) · [内核接入](docs/architecture/kernel.md) · [iPad 开发版](platforms/ipad/README.md) · [开发路线图](docs/development/roadmap.md) · [完成记录](docs/development/completed.md)

## 桌面版与更新

**从 Desktop 0.1.0 升级**，请先退出旧版，再[下载并安装 Desktop 1.0.0](#下载-basegravity-30)。新版已内置工作台构建 51，首次启动无需另装 `.bgupdate` 文件。Mac 的 Explore 指针回中功能需要新版桌面程序。

以后检查更新时，macOS 点标题栏的循环箭头，Windows 选「帮助」→「检查更新」。选择稳定版或「含预览版」，根据按钮操作。

- **下载更新** 会下载并验证工作台更新包。完全退出并重新启动应用后，工作台和内核一起切换。可以取消尚未生效的切换，或回退到上一版。
- **前往下载** 会打开 [GitHub 发布页](https://github.com/billow-css/BaseGravity/releases)。桌面程序本身需要手动下载安装。两种更新同时可用时，应用优先提示桌面程序更新。

检查更新只读取 GitHub 的发布记录，推送源码不会触发客户端更新。浏览器便携版不检查桌面更新，各桌面应用和浏览器的资产库也不会自动同步。详见[桌面平台说明](platforms/README.md#desktop-updates)。

<a id="basegravity-30-源码预览"></a>

<details>
<summary>旧版下载与版本对照</summary>

- [Desktop 0.1.0](https://github.com/billow-css/BaseGravity/releases/tag/desktop-v0.1.0) 内置 2612LTS 工作台构建 45。[构建 46](https://github.com/billow-css/BaseGravity/releases/tag/workspace-b46) 修复了面具按压问题。
- [2612LTS 便携版 ZIP](https://github.com/billow-css/BaseGravity/releases/download/2612LTS/BaseGravity-2612LTS.zip) 解压后打开 `BaseGravity.html`。点击视口后按 **Q** 导入角色，在 Liver 点「保存」。
- [3.0 源码预览版](https://github.com/billow-css/BaseGravity/tree/17bdc29d16c2ac5c3f543bf91f2f4acd56001800) 对应工作台构建 50，保留完整源码目录并打开 `index.html`。

</details>

## 许可与资产

项目源码使用 [Apache License 2.0](LICENSE)。用户导入的模型、贴图、动作和场景资产仍遵循各自许可，项目代码许可不授予这些资产的再分发权。

[Three.js](licenses/three.txt) · [fflate](licenses/fflate.txt) · [Earcut](licenses/earcut.txt) · [2.0 运行时许可](licenses/world-runtime.txt) · [导入器许可](runtime/loaders/loaders.js.LEGAL.txt) · [交互素材来源](src/assets/interaction/README.md)

> [!CAUTION]
> 本仓库使用 Apache-2.0，不设法律禁止。
> 但作者极度谴责 Anthropic 的做法，并严正声明：不欢迎、不推荐 Anthropic 及其关联方、Claude 等产品以任何形式访问、抓取或使用本项目。
