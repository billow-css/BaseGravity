# 主动驱动 · 下一轮待办

[项目首页](../README.md) · [现有路线图](TODO.md) · [单臂控制设计](hybrid-ragdoll.md#9-从被动约束到主动控制)

更新于 2026-12-16。本文跟踪近期主动驱动工作；勾选项表示已有实现，真实模型验收仍以未勾选任务为准。

## P0 · 外力响应与平衡迈步

- [x] 在主世界与 Liver 的单手、手腕抓取输入端加入有限速的目标过渡。以手臂可达范围、持续受力时间和骨盆相对支撑位置调节响应，沿用现有落脚规划。
- [ ] 用真实 PMX、VRM 和人形 GLB 验证不同身高、站姿、支撑面和负载下的短拉、持续拉动、反向拉动与释放。记录脚底滑移、起步时间、恢复时间和帧耗时。
- [ ] 单独验证关节力矩上限和角速度阻尼。现阶段的目标缓冲不能替代逐关节力矩限制。

## P1 · 主动配合

- [x] Liver「整个角色」提供抬腕演示。对照关闭与开启「主动配合 · 预览」时的肘部轨迹。演示临时启用主动驱动，按固定模拟步依次站稳、抬腕、保持、释放。停止时恢复预览开关状态，不把演示写入角色配置。
- [ ] 将抬腕方向从预览正面扩展到任意角色朝向，并验证肩部带动、肘关节限位和松手回落。左右手分别测试，可达范围内不应强制迈步。
- [ ] 在双手牵引、托举、VMD 播放和部位锁定时明确控制优先级。验证后再决定是否将配合行为开放到主世界并按角色保存。

## P2 · 自然跌倒与保护（本轮不开发）

- [ ] 结合重心速度、可用支撑面及迈步能力识别不可恢复的失衡，按前、后、左、右方向选择保护姿势。
- [ ] 判断手臂是否被占用、固定或缺少接触面。单臂被占用时优先使用可用侧，悬空时避免重复施加地面支撑力。
- [ ] 验证倒地后稳定、重新受力中断、空间受限时暂停起身和安全恢复。保留现有被动模拟及自动起身开关。

视觉注意力暂缓，自然待机沿用现有实现。体力机制暂缓。

## 当前代码入口与验证

- 输入目标过渡与抬腕演示：[`hybrid/active-grip.js`](../hybrid/active-grip.js)。
- 主世界牵手与抓取：[`app/hands.js`](../hybrid/app/hands.js)、[`app/navigation.js`](../hybrid/app/navigation.js)、[`app/grab.js`](../hybrid/app/grab.js)。
- 平衡、支撑与起身：[`rig/balance.js`](../kernel/js/rig/balance.js)、[`rig/support.js`](../kernel/js/rig/support.js)、[`rig/recovery.js`](../kernel/js/rig/recovery.js)。
- Liver 预览与演示：[`desktop/liver.js`](../desktop/liver.js)；属性入口为 [`liver/inspector.js`](../desktop/liver/inspector.js)。
- 回归：`node --test tests/active-grip.test.cjs tests/active.test.cjs tests/modules.test.cjs`。修改内核后先运行 `npm run build:kernel`。

单个代码文件保持在 500 行以内；增加求解函数时沿用[源码组合约定](source-layout.md)。
