# Changelog

## 1.0.0 — 2026-12-30

首个正式版本：**QuotaNova — 多账号额度，一眼入神。**

### 新增
- **星环胶囊**：输入框右侧常驻显示当前承担请求的账号与它的剩余积分，状态随额度健康度变色。
- **星图面板**：点开胶囊即可看到同一部署下所有已登录账号的余额、占比条与「优先调用 / 恢复自动调度」。
- **优先调度**：运行时包装 `accountOrder()`，把偏好账号排到请求第一位，其余账号保持原顺序作为失败回退；偏好持久化到 `$DSH_HOME/quota-nova/config.json`。
- **双部署隔离**：大陆版与海外版各自独立记录优先账号。
- **凭证安全设计**：零凭据接触、不额外刷新令牌、不改 `node_modules`、上游缺失自动降级。
- **介绍页**：`docs/index.html`（GitHub Pages 可直接托管）+ README 宣传视觉。

### 兼容
- DeepSeek Harness `0.3.0-rc.5` 及以上。
- WorkBuddy provider 参考实现：`@huai_xin/dsh-workbuddy@0.9.0`。
