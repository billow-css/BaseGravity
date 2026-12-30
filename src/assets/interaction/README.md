# 轻拍与抚摸素材

[项目首页](../../../README.md) · [文档目录](../../../docs/README.md)

更新于 2026-12-16。本目录记录保留素材的来源与替换方式，不表示默认右键交互一定显示手部动画。

- `pet0.gif` 至 `pet9.gif` 来自 [VenPlugs/petpet 的 frames 目录](https://github.com/VenPlugs/petpet/tree/f591cdc/frames)，保留原始文件。项目署名 Copyright 2021 Vendicated，仓库附带 [Apache License 2.0](https://github.com/VenPlugs/petpet/blob/f591cdc/LICENSE)，[本地许可文本](../../../LICENSE)。
- `tap0.ogg` 至 `tap2.ogg` 取自 Kenney 的 [Impact Sounds](https://kenney.nl/assets/impact-sounds)（CC0），通过 [CC0 Sounds 镜像](https://cc0-sounds.exi.software/download/kenney_impactsounds/) 下载。原文件名为 `impactSoft_medium_000.ogg`、`impactSoft_medium_001.ogg` 和 `impactSoft_medium_002.ogg`。仅修改文件名。
- 交互灵感来自 [PatPat](https://modrinth.com/mod/patpat)。此目录未包含 Minecraft 模组文件。

## 本地替换

用有权使用的素材替换此目录中的同名文件，刷新页面即可生效。手部为十张 112 × 112 透明单帧 GIF。第 0 至 5 帧落下，第 4 至 7 帧在抚摸时循环，第 6 至 9 帧抬起。第 4 帧接触位置约为图中 (81, 46)。三段短音效使用 Ogg Vorbis，依次轮换。修改本地素材后请保留自己的备份。

## 代码接入

- [`src/scene/character/petpet.js`](../../scene/character/petpet.js) 保留 `makePetHand`，提供仅头部命中的手部图像与音效交互；图像使用 DOM 显示，避免污染用于截图与拾取的画布。
- 当前默认右键入口位于 [`src/app/events/touch.js`](../../app/events/touch.js) 的 `makeRightTouch`，负责推压、表面滑动及较大动作的受力反馈，不会自动创建 `makePetHand`。
- [`src/app/bootstrap/frame.js`](../../app/bootstrap/frame.js) 保留可选的 `window.petHand` 更新与绘制钩子；如重新启用手部图像，需要明确初始化与输入路由，避免两个交互同时占用接触点。
- 素材行为回归见 [`tests/integration/petpet.test.cjs`](../../../tests/integration/petpet.test.cjs)。
