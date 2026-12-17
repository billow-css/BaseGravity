# BaseGravity 文档

[项目首页](../README.md) · [开发路线图](development/roadmap.md)

桌面应用打包与下载入口见[桌面平台](../platforms/README.md)。桌面预览版 0.0.1 内置内核 1.3.0，独立内核包 1.3.1 另附更新的模型导入器。

文档按用途分为技术参考、开发管理和设计讨论。使用与操作说明统一放在[项目 README](../README.md)。

| 目录 | 文档 | 内容边界 |
| --- | --- | --- |
| `technical/` | [物理体系](technical/physics.md) | 当前求解机制、近似、局限和复现实验 |
| `technical/` | [内核接入](technical/kernel.md) | 运行时依赖、最小示例；编译见[内核构建](../kernel/README.md) |
| `development/` | [源码结构](development/source-layout.md) | 函数拆分、加载顺序、构建与维护规则 |
| `development/` | [开发路线图](development/roadmap.md) | 唯一的任务与优先级清单，含待验收和暂缓项 |
| `development/` | [完成记录](development/completed.md) | 原有实现及历史验证记录，不代表本次重新验收或发布 |
| `design/` | [动作创作提案](design/animation-workflow.md) | 姿势库、摄影、录制、约束和动画导出的候选方案 |
| `design/` | [主动控制设计](design/active-control.md) | 单臂、足底接触、预测迈步、下肢驱动、全身协调、连续步态实验及自行与引领设计草案 |
| `design/` | [统一柔性代理提案](design/flexible-proxy.md) | 第二代刚体—软体统一拓扑与多层服装传力方案，尚未实现或验收 |

素材来源与替换方式见[素材说明](../desktop/petpet/README.md)。

## 维护规则

- 当前功能写项目首页，现有机制写技术参考，未确定方案写设计稿。设计稿不维护另一套优先级或完成清单。
- 已确认的开发任务只在路线图维护，完成后移入完成记录。测试通过与真实第三方模型验收分别记录。
- 修改交互、构建命令、场景或资产格式时同步更新对应文档。迁移源码和文档后检查相对链接。
- 代码文件最多 500 行，由 `npm run check:source` 和 `npm test` 检查；文档按主题组织。
