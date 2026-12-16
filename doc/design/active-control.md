# 主动布娃娃：有限力矩控制设计

[文档目录](../README.md) · [开发路线图](../development/roadmap.md)

状态：待验证设计。任务与验收统一在路线图维护。

当前已有主动站立、平衡迈步、倒地恢复、头部反应和 VMD 打断恢复，入口分别位于 [`balance.js`](../../kernel/js/rig/balance.js)、[`recovery.js`](../../kernel/js/rig/recovery.js)、[`attention.js`](../../kernel/js/rig/attention.js)和 [`animation.js`](../../kernel/js/rig/animation.js)。牵引目标缓冲与抬腕演示由 [`active-grip.js`](../../hybrid/active-grip.js)提供。

这些功能仍主要通过节点、目标与约束近似驱动；下一步需要明确逐关节可用力矩、姿势误差与接触反馈。下式是有限力矩控制的后续设计，不表示当前所有主动关节已按此公式实现。

可先取单个铰链验证有限力矩的比例微分控制。设目标角为 $\theta_d$，当前角为 $\theta$，相对角速度为 $\omega$，驱动权重 $a\in[0,1]$。下面是**待验证的设计**。

$$
\tau_{\rm cmd}=a\,\operatorname{clamp}\big(K_p(\theta_d-\theta)+K_d(\omega_d-\omega),-\tau_{\max},\tau_{\max}\big)
$$

现有骨架以节点位置为主，接入控制器时需要把力矩映射到相邻骨段，并验证反作用、固定步长和限位之间的关系。直接覆盖骨骼矩阵会让目标姿势绕过碰撞和冻结约束。后续控制原型先量化单关节的让位与恢复，再与已有全身平衡逻辑对接。具体任务和验收条件见 [开发路线图](../development/roadmap.md)。
