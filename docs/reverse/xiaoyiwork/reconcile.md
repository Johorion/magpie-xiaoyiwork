# xiaoyiwork 额度对账

结论 / 代码落点 / 一致或不一致 / 处理。

| 结论 | 代码落点 | 一致或不一致 | 处理 |
|---|---|---|---|
| 主源是同一路径 `POST /ability-billing/v1/agent-purchases-client/privilege/query` 的两个 `agentId`：`1` 给余额「点数」与套餐，平台 `agentId` 给 `privilegeList[]` 总额度包 | `src/desktop-api.mjs#fetchQuota`、`#normalizeQuota` | 一致 | 两个查询并行，合在一个 `usage` 调用里 |
| `privilegeList[]` 每项带 `privilegeName` / `total` / `quota` / `remaining` / `expireTime`，是接口里唯一的总量来源 | `src/desktop-api.mjs#normalizeQuota` | 一致 | 只读这些字段；不读点数明细 `order/operate` |
| 单位词只有「点数」：接口的 `privilegeList` 没有 `unit` 字段，`aiPoints` 也不带单位；`name` 与 `unit` 都用「点数」 | `src/usage.mjs#POINT_NAME` / `POINT_UNIT` | 一致 | 8.1：接口无此字段时按逆向文档与桌面端原文，原因即「接口无此字段」 |
| 多个额度包是同一单位，汇总成一个窗口（`total` / `remaining` 求和），不并列多条同 `unit` 窗口；`name` 用单位词「点数」 | `src/usage.mjs#privilegeBudgetOf`、`#buildUsage` | 一致 | 8.1 的汇总窗口写法；不靠改 `name` 规避 8.4 第 10 条 |
| `remaining` 缺失的额度包不参与汇总，不按 0 剩余冒充已用 | `src/usage.mjs#privilegeBudgetOf` | 一致 | 8.0：缺失不写 0；避免百分比虚高 |
| 已用由同一接口反推：`used = (total − remaining) / total × 100`，剩余夹在 `[0, total]` | `src/usage.mjs#buildUsage` | 一致 | 8.2 第 2 行、8.4 第 13 条 |
| 画条窗口不给 `display`，`used > 0` 时才给 `marker = used` | `src/usage.mjs#buildUsage` | 一致 | 8.4 第 16 条与第 12 条 |
| 没有额度包时用 `aiPoints.totalPoints` 出余额窗口；`totalPoints` 缺失时求五个分项，分项也全缺失则 `balance` 为 `null` | `src/desktop-api.mjs#normalizeQuota` | 一致 | 8.2 第 1 行；修复前缺失按 0，卡片会显示「点数 0」冒充余额 |
| `balance` 为 `null` 时给「未提供额度数据」文字窗口，不写 0 | `src/usage.mjs#buildUsage` | 一致 | 8.2 第 6 行 |
| `balanceText` 是纯数字文本，不用 `toLocaleString`，不加「剩余」 | `src/usage.mjs#pointsText` | 一致 | 8.4 第 7 条；千分位只在渠道原文自带时保留，本渠道为数字 |
| 数值先归一：剥货币符号、千分位、空白，`k` / `M` 默认 1024 进制；非有限数按缺失 | `src/usage.mjs#pointAmountOf` | 一致 | 8.0；本渠道实测为数字，后缀换算是防御 |
| 聊天 111110「用户权益校验失败」是上游账号点数 0/体验版权益拒绝；插件映射 402 `insufficient_quota` + `X-Magpie-Sign-In: kept` 并保留原文；非流式与流式首帧一致 | `src/gateway.mjs#mapErrorFrame`、`src/gateway.mjs#forwardChat`、`src/errors.mjs#errorResponseOf` | 一致 | 2026-12-16 插件链路实测 4 模型 × stream false/true 均 402 + 原文；证据 `captures/chat-entitlement-20261216.txt`、`captures/billing-20261216.json`；`tests/loader.test.mjs` 覆盖非流式聚合 |
