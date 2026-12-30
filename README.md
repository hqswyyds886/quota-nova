<div align="center">

<img src="preview/landing-hero.png" alt="QuotaNova — 多账号额度，一眼入神" width="100%">

# QuotaNova

**多账号额度，一眼入神。**

为 DeepSeek Harness 打造的多账号额度可视化与优先调度层：输入框旁常驻一枚星环胶囊，当前账号与剩余积分一目了然；点开星图面板，一键切换优先调用的账号。

[![License: MIT](https://img.shields.io/badge/license-MIT-7c5cff?style=flat-square)](LICENSE)
[![DSH plugin](https://img.shields.io/badge/DSH-plugin%20bundle-6ee7ff?style=flat-square)](#安装)
[![Multi-account](https://img.shields.io/badge/multi--account-QuotaNova-a78bfa?style=flat-square)](#功能)
[![Zero credential access](https://img.shields.io/badge/credentials-never%20touched-2ee6c2?style=flat-square)](#凭证安全)
[![Stars welcome](https://img.shields.io/badge/⭐-Star%20welcome-ffc857?style=flat-square)](https://github.com/hqswyyds886/quota-nova/stargazers)

[**⚡ 安装**](#安装) · [**✨ 特性**](#功能) · [**🔒 凭证安全**](#凭证安全) · [**🛰 原理**](#原理) · [**⭐ Star**](#star)

</div>

> **QuotaNova** 是一个独立开源项目。它参考了 [`@huai_xin/dsh-workbuddy`](https://www.npmjs.com/package/@huai_xin/dsh-workbuddy) 的账号池模型（accounts / meta / 单飞续期），在多账号 WorkBuddy 场景下补上「额度可视化 + 优先调度」这一层。它不是任何插件的分支或附庸。

---

## 它解决什么问题

多账号玩家都有过这种瞬间：

- 对话到一半才发现，刚才那条请求走的是**余额见底**的那个号；
- 想换号，得翻设置页、点进去、找账号、改顺序，回来已经忘了要问什么；
- 第三方额度插件要么**自己存令牌**，要么**主动刷新**，结果多个客户端抢同一个 refresh token，互相把对方踢下线……

QuotaNova 把这一切收进输入框旁边的一枚胶囊里：

```text
● 示例账号 · 剩余 1280.5  [优先中]
```

点一下 → 星图面板展开 → 所有账号的余额、占比、当前状态一屏看尽 → 点「优先调用」即可换号。

<p align="center">
  <img src="preview/pill-hero.png" alt="星环胶囊与星图面板" width="560">
</p>

---

## 功能

| | 特性 | 说明 |
| --- | --- | --- |
| ◉ | **星环胶囊** | 常驻输入框右侧，只显示**当前实际承担请求**的账号自己的余额；星环随状态变色（健康 / 耗尽 / 未知） |
| ✦ | **星图面板** | 同一部署下所有已登录账号的余额、占比条与「优先调用 / 恢复自动」按钮 |
| ⭐ | **优先选号** | 选中的账号排到请求第一位，偏好持久化到 `$DSH_HOME/quota-nova/config.json`，重启依旧生效 |
| ⟳ | **自动接力** | 优先账号额度耗尽 / 被限流 / 凭据失效时，其余账号按原顺序自动接手，一条请求都不白费 |
| 🌏 | **双部署隔离** | 大陆版、海外版各自记录自己的优先账号，互不串号 |
| 🛰 | **零侵入** | 运行时包装调度顺序，不改 `node_modules`，上游升级不丢；上游缺失自动降级隐藏 |

### 截图

<p align="center">
  <img src="preview/landing-full.png" alt="QuotaNova 介绍页全貌" width="880">
</p>

> 所有截图均为**演示数据**，不代表任何真实账号。完整的可交互介绍页见 [`docs/index.html`](docs/index.html)（GitHub Pages 入口）。

---

## 凭证安全

QuotaNova 从设计上杜绝「多个客户端抢同一个 refresh token 互相顶号」：

| 风险点 | ❌ 常见做法 | ✅ QuotaNova |
| --- | --- | --- |
| 凭据存取 | 自建 vault，读写或覆盖插件的令牌文件 | **全程不接触**，账号与令牌只经上游自己的模块读取 |
| 令牌刷新 | 插件与外部脚本各自刷新，旧 refresh token 被轮换后互相顶掉 | 复用当前 access token，**不主动刷新**；仅 401/403 时请上游单飞续期一次 |
| 并发竞态 | 多发一次刷新请求，抢同一个 refresh token 写回文件 | 与上游**同一模块实例**，天然共享同一个刷新单飞锁 |
| 侵入程度 | 直接改写 `node_modules` 里的插件代码，一升级就炸 | 运行时包装 `accountOrder()`，纯内存、可回退、零文件改动 |
| 数据文件 | 到处落盘缓存与日志，夹带敏感字段 | 只写 `$DSH_HOME/quota-nova/config.json`（0600），只存选号偏好 |
| 上游缺失 | 强依赖，拖垮其它插件加载 | 安静降级隐藏，**不影响任何其它插件** |

> 为什么在意这个？WorkBuddy 的 refresh token 按次轮换：谁拿它去刷新，旧的就立即作废。QuotaNova 不额外刷新任何令牌，只在必要时请上游自己的单飞续期出手，因此不会增加凭证被吊销的概率。

---

## 安装

### 环境要求

- DeepSeek Harness `0.3.0-rc.5` 及以上（提供 `conversation.input.right` 插槽与 `webServer` 路由）
- 一个已登录至少一个账号的 WorkBuddy provider（当前适配 `@huai_xin/dsh-workbuddy@0.9.0`，参考实现）
- 无需构建步骤，无第三方依赖

### 步骤

**1. 放进 profile 的 `vendor/` 并建立链接**

```powershell
$profile = "C:\Users\<你>\.dsh\profiles\<profile>"   # 换成你的 profile 目录
git clone https://github.com/hqswyyds886/quota-nova.git "$profile\vendor\quota-nova"
New-Item -ItemType Junction -Path "$profile\node_modules\quota-nova" -Target "$profile\vendor\quota-nova"
```

<details>
<summary>macOS / Linux</summary>

```bash
PROFILE="$HOME/.dsh/profiles/<profile>"
git clone https://github.com/hqswyyds886/quota-nova.git "$PROFILE/vendor/quota-nova"
ln -s "$PROFILE/vendor/quota-nova" "$PROFILE/node_modules/quota-nova"
```

</details>

**2. 编辑 profile 的 `package.json`**

```jsonc
{
  "dependencies": {
    "quota-nova": "file:./vendor/quota-nova"
  },
  "dsh": {
    "profile": {
      "bundles": [
        // …原有项…
        "quota-nova"
      ]
    }
  }
}
```

<details>
<summary>不想用 vendor 方式？直接写 profile 的 cordis.patch.yml</summary>

把本仓库文件放到 `$DSH_HOME/quota-nova/`（或任意可被 Node 解析的目录），然后在 profile 的 `cordis.patch.yml` 末尾追加：

```yaml
- id: quota-nova
  name: 'quota-nova'
  config: {}
```

</details>

**3. 重启 DSH 或等待 HMR 热重载**

选一个 WorkBuddy 模型对话，输入框右侧出现星环胶囊即安装成功。

### 从 Release 下载

不想 clone？到 [Releases](https://github.com/hqswyyds886/quota-nova/releases) 下载最新版，把 `index.js`、`client.js`、`cordis.patch.yml`、`package.json` 解压到 `vendor/quota-nova/` 后按上面第 1、2 步操作即可。

---

## 使用

1. **看余额**：正常选 WorkBuddy 模型对话，胶囊显示当前账号和它的剩余积分。
2. **换账号**：点胶囊 → 星图面板 → 点目标账号的「优先调用」。偏好立即保存，**下一条请求起生效**。
3. **恢复默认**：面板底部「恢复自动调度」，回到上游插件原本的账号顺序。
4. **刷新**：点面板右上角「⟳ 刷新」强制重读余额（平时每 30 秒最多自动重读一次）。

> 偏好账号不可用时（额度耗尽 / 限流 / 凭据失效）仍会自动落到后续账号，优先选号不会让请求白失败一次。

---

## 原理

```text
DSH 输入框右侧 conversation.input.right
        └─ client.js  ◀ 星环胶囊 + 星图面板（手写 ModuleLoader，React，无构建）
                 │ 同源 fetch
                 ▼
        /quota-nova/state · prefer · refresh
                 │ 经上游插件自己的模块读取账号与令牌（同一模块实例）
                 ▼
        @huai_xin/dsh-workbuddy（参考实现，可替换为任何遵循同样账号池约定的 provider）
          ├─ src/account/pool.js    账号列表 / 槽位
          ├─ src/account/auth.js    读令牌 / 单飞续期 refreshRegion
          └─ src/core/regions.js    部署定义
                 │ 运行时包装 adapter.accountOrder()
                 ▼
        优先账号排第一，其余保持原顺序回退；自动接力逻辑原样保留
```

余额口径与上游完全一致：只统计未过期、未关闭的积分包，`CycleCapacityRemain` 优先于 `CapacityRemain`，`total` 为可用余额之和，`daily` 单独归类签到来源。

### 数据文件

| 文件 | 内容 |
| --- | --- |
| `$DSH_HOME/quota-nova/config.json` | 选号偏好：`{ "version": 1, "preferred": { "cn": "<accountId>", "intl": "" } }`，空字符串 = 自动调度 |

不产生任何其它文件。

---

## 常见问题

**胶囊不见了？**
先确认当前会话选的是 WorkBuddy provider 路由下的模型（胶囊只在选中它时显示），并确认对应账号已登录。上游大版本改动了内部模块路径时，QuotaNova 会安静降级隐藏而不是报错；届时提一个 Issue 适配即可。

**点了「优先调用」，怎么知道真的生效了？**
星环胶囊会立刻显示该账号与「优先中」标记；该账号不可用时请求会自动回退到后面的账号，与上游原有的接力行为一致。

**会不会导致凭据被吊销？**
不会。不写凭据文件、不主动刷新令牌、不并发刷新，详见[凭证安全](#凭证安全)。

**和替换型模型选择器（如 dsh-model-picker）冲突吗？**
不冲突。QuotaNova 只占用输入框右侧插槽，不替换模型选择器；当前模型 provider 优先从宿主的 `modelSelection` 投影读取，原生选择器则读 `data-provider-id`，两者都兼容。

---

## Star

<div align="center">

### 如果 QuotaNova 帮你省下了几分钟，请给它一颗 ⭐

[![Star this repo](https://img.shields.io/badge/⭐%20Star%20on%20GitHub-请给我一颗星-ffc857?style=for-the-badge&logo=github)](https://github.com/hqswyyds886/quota-nova/stargazers)

你的每一颗 Star，都是这个用爱发电的小项目继续点亮的燃料 ✦

</div>

---

## 参考与致谢

- [`@huai_xin/dsh-workbuddy`](https://github.com/2424830124/dsh-workbuddy) — 账号池模型（accounts / meta / `refreshInFlight` 单飞续期）与 WorkBuddy 协议实现，QuotaNova 的调度层正是建立在其公开模块之上。
- [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) — 插件插槽与 llm 适配器机制。
- 以及所有在多账号额度管理上踩过坑、留下记录的人。

## License

[MIT](LICENSE) © hqswyyds886
