# BaseGravity 文档

[项目首页](../README.md) · [开发路线图](development/roadmap.md)

当前主线为 [BaseGravity 3.0 源码预览](../README.md#basegravity-30-源码预览)。已发布安装包的使用方法见[快速开始](../README.md#快速开始)。浏览器便携版和原生桌面应用的打包说明见[桌面平台](../platforms/README.md)。[桌面版 0.1.0](../README.md#桌面版与更新) 提供 DMG 和 Windows 安装程序，旧版 0.0.1 内置内核 1.3.0。[2612LTS (H 2.01x)](https://github.com/billow-css/BaseGravity/releases/tag/2612LTS) 按角色状态自动分配身体与主尾链，见[内核接入](technical/kernel.md#主世界双内核)和[互动测试场景](../README.md#互动测试场景)。

文档按用途分为技术参考、开发管理和设计讨论。使用与操作说明统一放在[项目 README](../README.md)。

| 目录 | 文档 | 内容边界 |
| --- | --- | --- |
| `technical/` | [PARS 2.0 验收规范](technical/pars-2.0.md) | 16 项实验、逐手评分、独立的高速判定和能力档案 |
| `technical/` | [VMD 姿态优化与主世界接入](technical/pose-lab.md) | 阶段 0–4 的复现命令、短窗检查、肩带与胸腰协同、动作标注、主世界兼容轨迹、2.0 原生驱动和 D 层执行诊断 |
| `technical/` | [表情控制器 2.0](technical/expressions.md) | PMX 基准表、拖动求解、收藏和自定义拖动区域 |
| `technical/` | [物理体系](technical/physics.md) | 当前求解机制、近似、局限和复现实验 |
| `technical/` | [Kernel 2.0 架构审计](technical/kernel-audit.md) | 桌面与沙盒的区别、牵引手感、辅助力矩和测试盲区 |
| `technical/` | [支撑协同互动台](technical/support-planner.md) | K6.4 与 K6.5 的规划、诊断、换姿交接和四向跌倒对照 |
| `technical/` | [独立实验与编号对照](technical/kernel-lab.md#k6-目录与旧编号) | [K0–K5 基线](technical/kernel-lab.md#复现)、K6 七项职责、复现命令与测量结果 |
| `sdk/` | [Physics SDK](../sdk/README.md) | npm 安装、类型声明、固定步进、PMX 与 VMD 接入示例 |
| `technical/` | [内核接入](technical/kernel.md) | 按角色分配求解器、运行时依赖及最小示例。编译见[内核构建](../kernel/README.md) |
| `development/` | [源码结构](development/source-layout.md) | 函数拆分、加载顺序、构建与维护规则 |
| `development/` | [开发路线图](development/roadmap.md) | 唯一的任务与优先级清单，含待验收和暂缓项 |
| `development/` | [完成记录](development/completed.md) | 原有实现及历史验证记录，不代表本次重新验收或发布 |
| `technical/` | [Anchor 存档版操作与执行](technical/anchor.md) | 全身摆姿、模型参考系、视图导航、记帧回看、增量烘焙和文件边界 |
| `design/` | [Anchor 2.0 草案（暂缓）](design/anchor-2.md) | 同帧摆姿、参考系、牵引与辅助支撑目标 |
| `design/` | [Anchor 物理动画摄影表（存档）](design/anchor.md) | 空间锚、状态锚、绑定、特殊锚与运行语义 |
| `design/` | [姿态优化求解器](design/pose-optimization.md) | VMD 跨体型让位、动作意图、有限肌力、连续轨迹与原型验证路线，理论稿 |
| `design/` | [桌面工作区与快捷键](design/workspace.md) | Work 与 Explore、侧边抽屉、快捷键与 Liver 首版布局，已本地实施 |
| `design/` | [动作创作提案](design/animation-workflow.md) | 姿势库、摄影、录制、约束和动画导出的候选方案 |
| `design/` | [主动控制设计](design/active-control.md) | 单臂、足底接触、预测迈步、下肢驱动、全身协调、连续步态实验及自行与引领设计草案 |
| `design/` | [统一柔性代理提案](design/flexible-proxy.md) | 第二代刚体—软体统一拓扑与多层服装传力方案，尚未实现或验收 |
| `design/` | [Kernel 2.0 数学建模](design/kernel-2.md) | 接触、柔性材料、肌力、多点平衡与全身协调的统一模型，含 K0–K7 原型路线 |
| `design/` | [K6.5.1 动态重心转移与承重分配](design/load-transfer.md) | 从地面坐姿起身的手算例、关节能力、可转移载荷与分支检验，理论稿 |

素材来源与替换方式见[素材说明](../desktop/petpet/README.md)。

## 维护规则

- 当前功能写项目首页，现有机制写技术参考，未确定方案写设计稿。设计稿不维护另一套优先级或完成清单。
- 已确认的开发任务只在路线图维护，完成后移入完成记录。测试通过与真实第三方模型验收分别记录。
- 修改交互、构建命令、场景或资产格式时同步更新对应文档。迁移源码和文档后检查相对链接。
- 代码文件最多 500 行，由 `npm run check:source` 和 `npm test` 检查；文档按主题组织。
