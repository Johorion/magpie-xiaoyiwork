# 小艺Work 协议与目录（2026-12-16 复核）

对象：小艺Work 桌面端 0.7.7（Electron 44.7.0 / Chrome 152.0.7977.130）使用的华为 HAG 网关。
宿主：magpie 0.1.5976。账号：本机 `xiaoyiwork` 一份（体验版）。

证据等级：抓包实证 / 反编译实证 / 配置实证 / 推断 / 未决。原始响应见 `captures/`。

## 0. 端点

| 端点 | 方法 | 用途 | 证据 |
|---|---|---|---|
| `https://hag-drcn.op.dbankcloud.com/user-ability-gallery/v1/agent/user/query` | POST | 模型目录 | `captures/models-20261209.json`（抓包实证） |
| `https://hag-drcn.op.dbankcloud.com/ability-billing/v1/agent-purchases-client/privilege/query` | POST | 点数余额与会员档 | `captures/billing-20261209.json`（抓包实证） |
| `https://hag-drcn.op.dbankcloud.com/ability-billing/v1/agent-purchases-client/order/operate` | POST | 点数明细；**插件不读**，额度卡不用它 | 反编译实证（`findings/points-usage.md`） |
| `https://hag-drcn.op.dbankcloud.com/celia/v1/sse-api/chat/completions` | POST | 聊天，只回 SSE | `captures/chat-entitlement-20261209.txt`（抓包实证） |
| `https://hag-drcn.op.dbankcloud.com/celia/v1/sse-api/models` | GET | 不存在（404） | `../api-map.md` §0（抓包实证） |
| `https://hag-drcn.op.dbankcloud.com/user-credential/v1/business-credential/create` | POST | 华为 AT → businessCredential | `../api-map.md` §0（抓包实证） |
| `https://hag-drcn.op.dbankcloud.com/user-credential/v1/xiaoyiwork/refresh-token` | POST | 续期华为 AT | `../api-map.md` §0（抓包实证） |

清单只保存一个 origin（`package.json` → `magpie.providers.xiaoyiwork.origin`）；路径是 `src/config.mjs` 与 `src/desktop-api.mjs` 的常量。

单次实测延迟（2026-12-09，本机直连）：目录 643ms、余额 103ms（两次 privilege 查询并行）。

## 1. 模型目录

请求体与桌面端逐字一致（`src/desktop-api.mjs`）：`type: CELIA_CLAW_USER_MODEL_QUERY`，
`terminalInfo` 必带 `phoneType`（缺失时 HTTP 400 `terminalInfo.phoneType: must not be blank`，2026-12-09 实测），
`pagination: { limit: 500, start: "0" }`。

响应形状：`{ type, contents: [{ modelList, packageUpgrade }] }`。响应**没有** `total`/`cursor`/`next` 字段。

### 1.1 字段含义（原始 JSON + 代码读取点）

| 字段 | 含义 | 证据 |
|---|---|---|
| `modelValue` | 发给网关的 `model` id | 桌面端 `mapModelList()` 写 `models.json.value`（反编译实证，见 `../../api-map.md` §0.1） |
| `modelName` | 显示名 | 同上 |
| `modelDescription` | 悬浮说明 | 同上 |
| `gray` | 桌面端选择器是否置灰 | 同左；2026-12-09 本账号 9 条 `true`、`Auto-Model` 为 `false`；2026-12-16 复取 8 条 `true`、`OpenPanguV2-Pro` 也变为 `false`（抓包实证） |
| `aiPointConsumptionRatio` | 倍率文案，如 `消耗1x` | 同上 |
| `input` | 输入模态数组 | 本次只有 `Auto-Model` 返回 `["text","image"]`（抓包实证） |
| `contents[].packageUpgrade.description` | 升级提示 | `升级会员体验更强模型`（抓包实证） |

### 1.2 总数对账

| 项 | 值 | 证据 |
|---|---:|---|
| 上游返回条数（`modelList` 展开） | 10 | `captures/models-20261209.json`、`captures/models-20261216.json` |
| `provider.models` 条数 | 10 | `tests/models.test.mjs`、`tests/contract.test.mjs` |
| 本地模型（推理在本机） | 0 | 网关全部远端推理 |
| 宿主不支持的输出类型 | 0 | 全为文本输出 |
| 排除 | 0 | 无 |

2026-11-22 的同接口只有 8 条。2026-12-09 新增 `MiniMax_M4`、`GLM_5.4_VE`，并给 `Auto-Model` 补了 `input`。
静态表停在 8 条会漏掉这两个模型；现在目录每个账号实时拉取，条数恒等于接口返回。

### 1.3 全量清单

| # | id（`modelValue`） | 显示名 | 倍率 | 上下文 | 最大输出 | 视觉 | 工具 | 可用状态 |
|---:|---|---|---:|---:|---:|:--:|:--:|---|
| 1 | `Auto-Model` | Auto-Model | — | 200,000 | 131,072 | 是（目录声明） | 实测 | 可调用（实测） |
| 2 | `LLM_DeepSeekV4_Think` | DeepSeek-V4-Flash | 1x | 500,000 | 393,216 | 否 | 实测 | 可调用（实测） |
| 3 | `DeepSeek_V4.1_Flash_VE` | DeepSeek-V4.1-Flash | 1x | 1,000,000 | 393,216 | 是（实测） | 实测 | 可调用（实测） |
| 4 | `OpenPanguV2-Pro` | openPangu-2.1-Pro | 1x | 500,000 | 131,072 | 未判定 | 实测 | 可调用（实测） |
| 5 | `MiniMax_M4` | MiniMax M4 | 5x | 900,000（同族） | 524,288（同族） | 未实测 | 未实测 | 未实测 |
| 6 | `LLM_GLM5.3` | GLM-5.3 | 8x | 500,000 | 131,072 | 否 | 实测 | 可调用（实测） |
| 7 | `GLM_5.3_FLASH_VE` | GLM-5.3-Flash | 0.8x | 700,000 | 131,072 | 是（实测） | 实测 | 可调用（实测） |
| 8 | `GLM_5.4_VE` | GLM-5.4 | 8x | 500,000（同族） | 131,072（同族） | 未实测 | 未实测 | 未实测 |
| 9 | `MiniMax_M3.1_Flash` | MiniMax M3.1 Flash | 1x | 900,000 | 524,288 | 是（实测） | 实测 | 可调用（实测） |
| 10 | `Kimi_K3.1_Pro_VE` | Kimi K3.1 Pro | 13x | 700,000 | 1,048,576 | 是（实测） | 实测 | 可调用（实测） |

- 上下文与输出：第 1–4、6–7、9–10 行来自本机实测（`findings/limits-measure.md`、`findings/capabilities-20261123.md`）。
- 兜底（2026-12-16）：同族未实测模型取同族实测值（`FAMILY_LIMIT`，见 `docs/api-map.md §0.1`）；匹配不到已知同族的目录新 id 使用保守值 context 32,768 / output 8,192（**保守值，未实测**）。
- `MiniMax_M4`、`GLM_5.4_VE` 是 2026-12-09 新出现的模型，**未实测**：账号点数为 0，任何聊天请求都回 `111110 用户权益校验失败`。
  上下文与输出取同族实测值（MiniMax 系 900k/512k、GLM 系 500k/128k），代码注释性文档见 `../api-map.md` §0.1。
- 视觉：`Auto-Model` 按目录 `input` 声明填 `true`；2026-11-22 实测它是「静默丢图」，与本次声明冲突，标为未复测。
  其余模型的视觉来自 `findings/image-capability.md` 的 64×64 纯红 PNG 实测。
- `gray: true` 只表示桌面端选择器置灰，不代表网关拒绝：2026-11-22 用同一免费档账号实测
  `GLM-5.3` 等 `gray:true` 模型返回 HTTP 200（`findings/live-e2e.md` §3）。因此插件不把 `gray` 映射成 `disabled`。
- 2026-12-16 复取目录：10 条，id、显示名、倍率不变；`gray` 为 8 条 `true`，`Auto-Model` 与 `OpenPanguV2-Pro` 为 `false`（`captures/models-20261216.json`）。
- 别名：`auto` / `default` → `Auto-Model`；显示名与 id 都参与解析（大小写、空格与下划线归一）。

## 2. 额度

额度只有一个接口：`POST /ability-billing/v1/agent-purchases-client/privilege/query`。同一路径换 `agentId` 取两组字段。

### 2.1 新会员（`agentId: "1"`）完整原文

```json
{"errorCode":"0","errorMessage":"Success","celiaPremiumPrivilege":{
 "adSlogan":"小艺AI会员全新上线",
 "membership":{"skuGroupId":"xy_free_benefit","skuGroupName":"小艺体验版","premiumMember":false,
   "effectiveSkuId":null,"hasEverPaidCeliaMember":true},
 "aiPoints":{"memberPoints":0.00,"purchasedPoints":0.00,"freePoints":0.00,
   "compstPoints":0.00,"giftPoints":0.00,"totalPoints":0.00}}}
```

（抓包实证 2026-12-09，`captures/billing-20261209.json`。）

| 键 | 本次值 | 含义 | 代码读取点 |
|---|---:|---|---|
| `aiPoints.totalPoints` | 0.00 | 点数余额合计；桌面端唯一显示成「剩余点数」的键 | `normalizeQuota()` |
| `aiPoints.memberPoints` / `purchasedPoints` / `freePoints` / `compstPoints` / `giftPoints` | 0.00 | 余额分项；`totalPoints` 缺失时求和兜底 | `normalizeQuota()` |
| `membership.skuGroupName` | 小艺体验版 | 套餐显示名 | `plan` |
| `membership.premiumMember` | false | 是否付费会员 | 透传参考 |
| `membership.skuGroupId` | `xy_free_benefit` | 免费权益档 | 无 |

**这个响应没有总量字段**：没有 `usedPoints`、`quota`、`granted`、`period`、`expireTime`。
所以「点数为 0」是接口直接给的余额，不是推导。

### 2.2 旧套餐（平台 `agentId`）完整原文

```json
{"errorCode":"0","errorMessage":"Success","privilegeList":[],
 "hasAvailableResource":true,"isCeliaMember":false,"occupyResource":false,"aiPointDetailDisplay":false}
```

（抓包实证 2026-12-09。）`privilegeList[]` 每项带 `privilegeName`、`total`/`quota`、`remaining`、`expireTime`，
这是接口里**唯一**的「总量」来源；本账号为空数组，所以拿不到总量。

### 2.3 额度卡片规则

| 情况 | 输出 | 依据 |
|---|---|---|
| `privilegeList` 有条目且 `total`/`quota` > 0 | 一个汇总「点数」窗口 `{name:"点数", unit:"点数", used, amount, limit, marker?}` 画条，无 `display`；`used = (total − remaining) / total × 100`，`total` / `remaining` 是各额度包求和 | 总量与剩余都来自接口；同单位多个包不得并列多条窗口 |
| `privilegeList` 为空 / 没有可用总量 | `{name:"点数", balance:"<totalPoints>", unit:"点数", balanceText:"<纯数字>"}` 余额窗口，不给 `amount`/`limit` | 只有余额就不画条；`balanceText` 由宿主原样显示 |
| 余额与分项全缺失 | `{name:"点数", unit:"点数", display:"未提供额度数据"}` | 8.2 第 6 行；不写 0 |

`remaining` 缺失的额度包不参与汇总（不按 0 剩余冒充已用）。插件不读点数明细 `order/operate`，也不用任何发放记录反推分母。余额每次现取，不做缓存。逐项对照见 `reconcile.md`。

### 2.4 账号现状（2026-12-09，2026-12-16 复测一致）

| 项 | 值 | 结论 |
|---|---|---|
| 余额 `totalPoints` | 0.00 | 点数为 0 |
| 免费权益档 | `xy_free_benefit` | 体验版 |
| 付费会员 | `premiumMember: false` | 未订阅付费档 |
| 旧套餐 `privilegeList` | `[]` | 没有可用额度包 |
| 聊天结果 | 10 个模型全部 `111110 用户权益校验失败`；2026-12-16 复测 4 个模型 × 流式/非流式结果相同 | 见 §3；原始响应 `captures/chat-entitlement-20261216.txt` |

`111110` 的判定：余额 0 + 无任何额度包 → 权益校验失败。会员档仍在（`skuGroupName` 有值），
不是「账号未授权某个模型」：换 `Auto-Model`、`LLM_DeepSeekV4_Think`、`MiniMax_M4` 等任一模型结果相同；
也不是 `x-request-from` 枚举问题：`xiaoyiWork` 与 `openclaw` 两种取值都返回 111110。

## 3. 聊天与错误

- 请求体是 OpenAI 兼容；上游只回 SSE，插件在本地把 SSE 翻成宿主需要的流或非流式聚合。
- 点数不足时上游回 **HTTP 200 + SSE 错误帧** `{"error":{"code":"111110","message":"用户权益校验失败"}}`
  （抓包实证，`captures/chat-entitlement-20261209.txt`）。插件映射为 402 `insufficient_quota`，
  并保留厂商原文。这是额度不足语义，不是模型错误，也不是插件 bug。
- 2026-12-16 经插件 `auth.loader` 复测 `DeepSeek_V4.1_Flash_VE`、`Auto-Model`、`OpenPanguV2-Pro`、`Kimi_K3.1_Pro_VE` 的 `stream:false` 与 `stream:true`：上游均 HTTP 200 + 同一 SSE 错误帧；插件均返回 HTTP 402、`X-Magpie-Sign-In: kept`、body `{"error":{"type":"upstream_error","code":"insufficient_quota","status":402,"message":"用户权益校验失败"}}`（`captures/chat-entitlement-20261216.txt`）。非流式聚合走同一映射，`tests/loader.test.mjs` 已覆盖。
- 2026-12-09 账号点数为 0，10 个模型全部回 111110；「模型本身可调用」以 2026-11-22/23 的一次性实测为准（§1.3）。
- 插件错误处理（2026-12-16）：上游非 2xx 原状态码与原文回传（403/404/429/5xx 不改写；429 保留 `Retry-After`；401 仅 `authFailed`/登录失效文案写 `X-Magpie-Sign-In: expired`，裸 401 不写；402 写 `kept`）。HTTP 200 错误帧首次出现时按语义映射为真实状态（402/401/429/403/404/502/503）直接返回，不再以 200 下发错误帧；流中错误仍走错误帧。408 不本地重试，原样返回 408 原文。

### 3.1 签到 / 任务 / 领取

| 检查 | 结果 | 证据 |
|---|---|---|
| 全量接口清单里的签到 / 任务 / 领取路径 | 无 | `findings/` 列出的业务端点只有 `agent/user/query`、`pages/query`、`privilege/query`、`order/operate`、`fulfillment/...`、`celia-claw/...`（反编译实证） |
| `签到` / `领取` / `兑换` / `checkin` / `dailyReward` / `reward` 字面量 | 0 命中 | `findings/models-quota.md` §4（反编译实证，main + renderer 全量 grep） |
| `pages/query`（`pageType: CELIA_MEMBERSHIP_CONTROL`） | HTTP 200，正文为空 | 抓包实证 2026-12-09 |
| `privilegeList` 领取类条目 | 空 | 抓包实证 2026-12-09 |

结论：这个渠道没有可自动领取的点数入口。点数只能靠购买/升级会员（H5）或厂商发放（`type 3` 记录，客户端不触发）。
插件不实现 `auth.checkin`。

## 4. 并发

阶梯实测（2026-11-22，`findings/concurrency.md`，单账号、`Auto-Model`、非流式短请求）：

| N | 成功 | p50 | p95 | max |
|---:|---:|---:|---:|---:|
| 2 | 2/2 | 1300ms | 1533ms | 1533ms |
| 4 | 4/4 | 1074ms | 1377ms | 1377ms |
| 8 | 8/8 | 1197ms | 1417ms | 1417ms |
| 16 | 16/16 | 1189ms | 1855ms | 1855ms |
| 32 | 32/32 | 1571ms | 3673ms | 4211ms |
| 64 | 64/64 | 1570ms | 2239ms | 3874ms |

N=32 起 p95 相对 N=16 翻倍（1855 → 3673ms），按「延迟翻倍取前一档」定为 **16**。
2026-12-09 无法复测（点数为 0，所有请求在计费校验处被拒）。

## 5. 未决与未核实

| 项 | 状态 | 原因 |
|---|---|---|
| `MiniMax_M4` / `GLM_5.4_VE` 的可用性、上下文、输出、视觉、工具 | 未实测 | 账号点数为 0（2026-12-16 复测仍为 0），请求全部 111110 |
| 目录是否存在第二页 | 未决 | 响应没有 `total`/`cursor`；本账号 10 条，请求 `limit: 500` |
| `Auto-Model` 的图片输入 | 未核实 | 目录声明 `["text","image"]`，2026-11-22 实测静默丢图，本次未复测 |
