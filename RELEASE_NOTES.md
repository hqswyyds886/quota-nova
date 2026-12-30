# QuotaNova v1.0.0 — 多账号额度，一眼入神

DeepSeek Harness 插件：WorkBuddy 多账号额度可视化与优先调度层。

## ✨ 亮点

- **星环胶囊**：输入框右侧常驻显示当前承担请求的账号和它的剩余积分，星环随额度健康度变色。
- **星图面板**：点开胶囊即可看到同一部署下所有已登录账号的余额、占比条与「优先调用 / 恢复自动调度」。
- **一键优先**：偏好账号排到请求第一位；额度耗尽 / 限流 / 凭据失效时其余账号自动接力。
- **双部署隔离**：大陆版与海外版各自记录自己的优先账号。
- **零侵入**：运行时包装 `accountOrder()`，不改 `node_modules`，上游升级不丢；上游缺失自动降级。

## 🔒 凭证安全

- 不读取、不写入上游的 `credentials.json` / `accounts-*.json`。
- 不主动刷新令牌；复用当前 access token 调只读接口，仅 401/403 时走上游自己的单飞续期一次。
- 与上游共用同一个模块实例与同一个刷新单飞锁，从根上杜绝并发刷新互相顶号。
- 只写自己的 `$DSH_HOME/quota-nova/config.json`（0600）。

## 📦 安装

详见 [README](https://github.com/hqswyyds886/quota-nova#安装)：克隆到 profile 的 `vendor/quota-nova`，建 `node_modules` 链接，在 `package.json` 的 dependencies 与 `dsh.profile.bundles` 登记 `quota-nova`，重启 DSH 即可。

## 🧩 兼容

- DeepSeek Harness `0.3.0-rc.5`+
- WorkBuddy provider 参考实现：`@huai_xin/dsh-workbuddy@0.9.0`

## ⭐

如果它帮到了你，请去仓库点一颗 Star。
