# 小艺Work 厂商 API 地图

> 对象：小艺Work 桌面端 0.7.7（Electron 44.7.0 / Chrome 152.0.7977.130）背后的华为 HAG 网关与同域业务接口。
> 证据：逆向仓库 `xiaoyiwork-reverse/findings/` 下的 `recon.md` / `auth.md` / `gateway.md` /
> `live-probe.md` / `models-quota.md` / `live-e2e.md` / `host-install.md` / `plugin-spec.md` /
> `client-transport.md` / `image-capability.md` / `reasoning-measure.md` / `points-usage.md` /
> `limits-measure.md` / `concurrency.md`（2026-11-22，只读解包 + 本机 live probe + 真实账号 e2e）。
> 本文一行一条证据；证据是 live probe、真实账号 e2e 还是客户端代码在行内注明。
> 所有 uid / deviceId / credential 一律写成占位符，不出现真实值。

---

## 0. 速查（端点 / origin / 模型目录 / transport）

网关 origin = `https://hag-drcn.op.dbankcloud.com`（华为 HAG，zone `prod`）。默认模型 API base =
`https://hag-drcn.op.dbankcloud.com/celia/v1/sse-api`（`recon.md §3.1`，`main.js:33194`）；聊天路径 = base +
`/chat/completions`。第二网关 host `agent-drcn.op.dbankcloud.cn` 只用于云端中继 WS，不承载模型聊天
（`recon.md §3.1`，`main.js:22769-22774`）。插件只使用 `prod` 这一套 host，没有 zone 切换。

| 端点 | 方法 | 插件用不用 | 用途 | 证据 |
|---|---|---|---|---|
| `https://hag-drcn.op.dbankcloud.com/celia/v1/sse-api/chat/completions` | POST | **用** | 聊天，OpenAI 兼容 body，只回 SSE | `recon.md §3.1`；`gateway.md §2.1`；live-probe #1/#2/#18 |
| `https://hag-drcn.op.dbankcloud.com/user-credential/v1/xiaoyiwork/refresh-token` | POST | **用** | `businessCredential` + RT → 新华为 AT；成功后旧票立即失效 | `auth.md §3.4`；`live-e2e.md §3.2`（j1–j3） |
| `https://hag-drcn.op.dbankcloud.com/user-credential/v1/business-credential/create` | POST | **用** | 华为 AT → `businessCredential`（≈8 天） | `auth.md §3.1/§3.2` |
| `https://hag-drcn.op.dbankcloud.com/user-ability-gallery/v1/agent/user/query` | POST | **用（仅导入存活检查）** | 模型目录接口；只用它判断导入凭据是否已被作废 | `models-quota.md §1.2/§1.3`；`live-e2e.md §5.2`；`host-install.md §6` |
| `https://hag-drcn.op.dbankcloud.com/ability-billing/v1/agent-purchases-client/privilege/query` | POST | **用** | 点数余额 + 会员档 | `models-quota.md §3.1` |
| `https://hag-drcn.op.dbankcloud.com/ability-billing/v1/agent-purchases-client/order/operate` | POST | **用（只读点数明细）** | `AI_POINT_DETAIL_QUERY` → 发放记录（进度条分母）；**不带 `mediaIds`** | `points-usage.md §3.2` |
| `https://hag-drcn.op.dbankcloud.com/fulfillment/v1/fulfillments/celia/task/status/update` | POST | **不用** | 轮次计费（`NEW` 即开始计费） | `models-quota.md §3.3`；`gateway.md §4.7` |
| `https://hag-drcn.op.dbankcloud.com/celia-claw/v1/rest-api/skill/execute` | POST | **不用** | 技能执行 | `recon.md §3.1`；`gateway.md §5.1` |
| `https://hag-drcn.op.dbankcloud.com/celia-claw/v1/rest-api/chat/completions` | POST | **不存在** | 实测 404，厂商没有非流式聊天路径 | live-probe #5 |
| `GET …/celia/v1/sse-api/models`（任何 origin） | GET | **不碰** | 网关没有模型列表，实测 404 | live-probe #17 |
| `wss://hag-drcn.op.dbankcloud.com/celia-ws/v1/agent/message` | WS | **不用** | 云端会话中继 | `recon.md §3.1` |

### 0.1 模型目录（插件静态表）

| 上游 id（= `model`） | 显示名 | context | max output | 图片 | 倍率 | 事实来源 |
|---|---|---:|---:|:--:|---:|---|
| `Auto-Model` | Auto-Model | 200,000 | 131,072 | — | 0 | 无厂商官网；客户端压缩预算 |
| `LLM_DeepSeekV4_Think` | DeepSeek-V4-Flash | **500,000** | **393,216** | — | 1x | 官网 1,048,576/393,216；本机 500k PASS、600k 408 |
| `DeepSeek_V4.1_Flash_VE` | DeepSeek-V4.1-Flash | **1,000,000** | **393,216** | ✅ | 1x | 官网精确 1,048,576/393,216；本机稳定到 1,028,169 |
| `OpenPanguV2-Pro` | openPangu-2.1-Pro | **500,000** | 131,072 | — | 1x | 无 2.1 官网；2.0 512K；本机 500k PASS、524,288 11111 |
| `LLM_GLM5.3` | GLM-5.3 | **500,000** | 131,072 | — | 8x | 官网 1M/128K；本机 500k PASS、524,288/700k 408 |
| `GLM_5.3_FLASH_VE` | GLM-5.3-Flash | **700,000** | 131,072 | ✅ | 0.8x | 官网 1M/128K；本机 700k PASS、800k 408 |
| `MiniMax_M3.1_Flash` | MiniMax M3.1 Flash | **900,000** | **524,288** | ✅ | 1x | 官网 1M/512K；本机 900k PASS、950k 11115 |
| `Kimi_K3.1_Pro_VE` | Kimi K3.1 Pro | **700,000** | **1,048,576** | ✅ | 13x | 官网 1,048,576/1,048,576；本机 700k PASS、800k 408 |

`context` 是**官网目标 + 本机实测稳定值**的混合口径：官网 1M 的模型里，DeepSeek-V4.1 在
1,028,169 prompt 稳定通过（2026-11-24 重测）；其余模型在 1M 密集输入上被 55s 预填 deadline 或
SSE 11115 拦住，所以表里写实测可用值。Auto 无厂商官网，保留客户端 200,000 压缩预算。`limit.context`
不是厂商 JSON 字段，证据见 `capabilities-20261123.md §5.1` 与各厂商官网（2026-11-24 访问）：DeepSeek
`api-docs.deepseek.com`、智谱 `docs.bigmodel.cn`、MiniMax `platform.minimax.io`、Kimi
`platform.kimi.com`。

> **修正（2026-11-24 双因素实测）：上限由 token 数决定，不是 body 字节数。**
> 旧版本这里写「1M 输入还受本接口约 5.12 MB body 门槛影响」，**该结论不成立**：
> 4.10 MB 的普通英文散文（833,876 prompt tokens）正常 HTTP 200 完整回答；
> 固定体积只改 token 密度即可复现分裂 —— 同为 3.80 MB，英文散文 772,644 token 通过，
> 单字母串（约 1.5M token）回 `server inner`。故写的是 token 预算，不是字节预算。
> 另：普通英文实测约 **4.89 B/token**（200KB→40,945、1MB→214,519），
> 所以「1M token 的普通英文」约 4.9 MB，旧注释猜的 5–6 MB 也偏高。

`max output` 按官网对齐：DeepSeek-V4-Flash/V4.1 **393,216**（官方 384K）；GLM-5.3/Flash **131,072**
（官方 128K）；MiniMax M3.1 Flash **524,288**（官方 max_completion_tokens 上限 512K）；
Kimi K3.1 Pro **1,048,576**（官方 max_completion_tokens 上限 1M）；Auto/Pangu **131,072**
（Pangu 无 2.1 官网，2.0 未给独立 output）。本机对每个值都验证了 `max_tokens` 被接受（200、自然 stop），
但**没有生成到上限**；因此这是官方规格 + 参数接受，不是本机触顶证据。2026-11-23 请求 140,000 时
DeepSeek-V4.1 自然停止于 908、openPangu 于 12,823、GLM-5.3-Flash 于 22,882，均未触顶。`max_tokens`
是否生效按模型不同，插件原样转发，不在本地截断。

来源标签：**目录接口** = `agent/user/query` 的线上响应；**实测** = `limits-measure.md`（2026-11-22）；
**用户实测** = 用户截图/实测值，本机请求撞上 ~55s 的 408，未能复现；**实网探测** =
`image-capability.md`（prompt token 增量 + 答对纯色 + 思考描述图片）。`audio` / `video` / `pdf` 一律 false（未测）。

官网规格来源（2026-11-24 访问）：DeepSeek `https://api-docs.deepseek.com/api/list-models/` 与
`/guides/thinking_mode`；智谱 `https://docs.bigmodel.cn/cn/guide/models/text/glm-5.3` 与
`/vlm/glm-5.3-flash`；MiniMax `https://platform.minimax.io/docs/api-reference/text-openai-api`；
Kimi `https://platform.kimi.com/docs/api/chat`。Pangu 2.1-Pro 没有公开官网页面，只有 2.0-Pro
（512K）可核对；表中 Pangu 值因此标为推断/网关实测。

### 0.2 客户端 transport 与 408 重试（2026-11-22）

| 事实 | 证据 |
|---|---|
| 默认聊天（「本地」框架）的模型出口与插件完全相同：renderer → 本地 agent（`ws://127.0.0.1:18592`）→ ModelProxy（`\\.\pipe\claw-model`）→ `POST /celia/v1/sse-api/chat/completions`；`celia-ws` 只是可选「云端」框架 | `client-transport.md §1.1–§1.4`；`main.js:38240`、`33364-33435`、`86911-86920` |
| 客户端自身超时远高于 55s：HTTP 360s、首块 300s、块间 120s、SDK retries 0；ModelProxy 不设上游超时 → ~55s 408 不是客户端 | `client-transport.md §2.1/§4.2`；`jiuwenswarm/resources/config.yaml:288-306` |
| 408 是上游**首字节前** deadline（实测 55.2–57.6s，median 55.7s，body `{"message":"Request Timeout."}`，0 帧），不是整轮时长上限：51s / 1,106 帧的流正常完成 | `client-transport.md §4.1/§4.4`；`results-*.jsonl` |
| 客户端 `LLMRetryRail` 把 408 当瞬时错误，整轮重试 **4 次**（backoff 0.5/1/2s）；provider 前缀缓存常让重试很快通过 | `client-transport.md §2.1/§5`；`llm_retry_rail.py:23-32/260-270` |
| 插件对齐：408 共 **4 次尝试（首试 + 3 次重试）**，退避 400/800/1600ms，只在向调用方写任何字节之前；末次仍 408 → **504 `upstream_timeout`**，message 保留厂商原文并带「已重试 3 次」 | `src/gateway.mjs#sendWithTimeoutRetry`；`docs/ERROR-CODES.md` |

历史单发 context 实测（DeepSeek_V4.1_Flash 848,722 / OpenPangu 500,323 / GLM-5.3-Flash 779,299 /
Auto 568,723 PASS）受 filler、前缀缓存与排队影响，只作背景证据，不是契约；context 取官网目标与实测
稳定值的交集（见 §0.1）。`reasoning_effort` 在 8 模型 × 6 档中**没有可靠档位效果**，`none` 不统一关闭
思考（`reasoning-measure.md`）。但 DeepSeek 官方的 `thinking.type` 开关在 HAG 实测有效：
`thinking:{type:"disabled"}` 能把 DeepSeek-V4.1 的 reasoning 降到 0；插件只为 DeepSeek-V4.1 声明
`variants`（`none`/`high` 两档），由 `src/gateway.mjs` 翻译成 `thinking`。V4-Flash 复测无稳定差异；GLM/MiniMax/Kimi 官网要求强制思考，
网关 effort 无可靠效果，因此只标 `reasoning:true`，不声明假档位。

> **档位名必须落在宿主词表内（2026-11-24 实测修正）。** 宿主 magpie 0.1.4737（pid 30060）归一化
> reasoning level 的正则在二进制偏移 55415764：
> `-(none|min|minimal|low|medium|high|xhigh|max|fast|priority)$`。
> 旧版插件按官网直译声明 `off`/`on`：宿主 `/v1/models` 会照常回 `reasoning_levels:["off","on"]`
> 与 `supported_reasoning_levels:[{effort:"off"},{effort:"on"}]`，**看起来声明成功**，
> 但这两个词都不在词表内 → effort 根本不下发，表现为「UI 档位点了没反应」。
>
> 对照实验（同 prompt、`DeepSeek_V4.1_Flash_VE`、各 3 次）：
>
> | 路径 | 发送 | reasoning_tokens |
> |---|---|---|
> | 宿主 `/v1/chat/completions` | `reasoning_effort:"off"` | 108 / 105 / 91 |
> | 插件 loader 直连 | `reasoning_effort:"none"` | **0 / 0 / 0** |
>
> 插件侧翻译本身是对的（直连 E2E：`none`→0、`high`→55、不发→82）。修复即把档位名改成
> 词表内的 `none`/`high`；`src/gateway.mjs` 把 `none`/`min`/`minimal`（以及语义就是「关」的
> 历史写法 `off`/`disabled`）归 `disabled`，其余归 `enabled`（拿不准时宁可多想，不静默关掉思考）。

> 实测环境：真实账号 e2e 为了验证续期，真实续期过一次；服务端立即作废旧票。随后运行中的客户端自行
> 重铸并写回，宿主用同一张票登录成功，本机没有被卡住（`host-install.md §7–§9`）。这不是插件缺陷，
> 是服务端的吊销语义；只有客户端长期离线且旧票过期时才需要重新登录。

---

## 1. 请求头

### 1.1 总表

| 头 | 聊天 | refresh-token | business-credential/create | 模型目录 | 额度查询 | 点数明细 |
|---|---|---|---|---|---|---|
| `businessCredential` | **必需**，原样（无 `Bearer`） | **必需** | 不用 | **必需** | **必需** | **必需** |
| `Authorization: Bearer <华为 AT>` | **不发** | 不发 | **必需** | 不发 | 不发 | 不发 |
| `x-uid` | 必需 | 必需 | 必需 | 必需 | 必需 | 必需 |
| `x-device-id` | 必需（`<machine>_<uid>`） | 必需 | **不发**（`deviceId` 在 body） | 必需 | 必需 | 必需 |
| `x-hag-trace-id` | 发（32 hex） | 发 | 发 | 发 | 发 | 发 |
| `x-request-from` | **必需**，`xiaoyiWork` | 不发 | 不发 | 不发 | 不发 | 不发 |
| `x-businessId` | 可选，`WINPC_XIAOYI_WORK` | 不发 | 不发 | 不发 | 不发 | 不发 |
| `x-prd-pkg-name` | **不发** | 不发 | 不发 | **发**，`com.huawei.hmos.vassistant` | 不发 | **发**，`com.huawei.hmos.vassistant` |
| `x-client-version` | 不发 | 不发 | 发，`1.0.0` | 不发 | 不发 | 不发 |
| `content-type` | `application/json` | 同左 | 同左 | 同左 | 同左 | 同左 |
| `accept` | `text/event-stream` | 未要求 | 未要求 | 未要求 | 未要求 | `application/json` |
| `accept-encoding` | `identity`（客户端强制） | — | — | — | — | — |

证据：聊天头来自 `auth.md §4.1`（`main.js:33363-33402` 与 `system.log` 的 `[model-proxy] 转发 headers`
实测）；refresh 头来自 `auth.md §3.4`；create 头来自 `auth.md §3.1`；目录头来自 `models-quota.md §1.2`
（`buildMarketHeaders`，`main.js:12033-12035`）；额度头来自 `models-quota.md §3.1`；点数明细头来自
`points-usage.md §3.2`（真实账号只读实测）。插件实现：`src/gateway.mjs#authHeaders` 与
`src/desktop-api.mjs` 的五个调用点。

### 1.2 头的来源与规则

| 头 | 规则 | 证据 |
|---|---|---|
| `businessCredential` | 216 字符、0 个 `.`、base64url 字符集 → **不是 JWT，也不是 Bearer**；客户端只做字符串搬运，从不解析 | `auth.md §0/§3.2`（实测解密注册表条目） |
| `x-uid` | 华为账号 uid（17 位数字，本文以 `<uid>` 代替） | `auth.md §1.2/§4.1` |
| `x-device-id` | `sha256hex(lowercase(机器 ID))`，登录后追加 `_` + `uid`。Windows 用 `MachineGuid`；macOS 用 `ioreg` 的 `IOPlatformUUID`；Linux 用 machine-id 候选链 | `auth.md §4.2`；平台细节见附录 |
| `x-hag-trace-id` | 客户端每请求 `randomBytes(16).hex`（32 字符），代理截断到 64；响应 `data.id` 会回显；缺省时响应 `id` 变成 `null-<path>-<ts>`。传任意字符串都能过 → **服务端不校验格式**，是否参与风控未知 | `auth.md §4.1`；`gateway.md §4.4`；live-probe #25 |
| `x-request-from` | 服务端枚举：`xiaoyiWork` 正常；`openclaw` 合法但走另一套权益（`111110`）；`bogus-client` → 400 | live-probe #21/#22/#23 |
| `x-businessId` | 实测可省（缺了仍 200）；客户端模型代理固定发 `WINPC_XIAOYI_WORK` | live-probe #24；`gateway.md §2.2`（`main.js:33187`） |
| `x-prd-pkg-name` | **只在目录 / 市场 / 计费上报类接口**出现；模型聊天与 `privilege/query` **不发**。值 `com.huawei.hmos.vassistant` | `auth.md §4.1`；`models-quota.md §1.2/§3.1/§3.2/§3.3`；`points-usage.md §3.2` |
| `Authorization` | 聊天请求里**不存在**（`STRIP_HEADERS` 会剥掉；只有用户自配 apiKey 时才加回 `Bearer`） | `auth.md §4.1`；`gateway.md §2.2`（`main.js:33214`、`33396`） |
| `accept-encoding: identity` | 客户端强制，避免上游压缩后按行解析 SSE 困难 | `gateway.md §2.2`（`main.js:33378`） |
| `User-Agent` | findings **没有抓客户端 UA 原文**；插件显式带 `XiaoyiWork/0.7.7 Chrome/152.0.7977.130 Electron/44.7.0`，属于**防御性选择，未实测**；上游是否按 UA 拒绝也未验证 | `src/config.mjs#USER_AGENT`；`plugin-spec.md §5.5` |

> 插件不转发宿主的请求头：聊天只发上面这组固定头（`src/gateway.mjs#authHeaders`）。

---

## 2. 请求体

### 2.1 聊天（pass-through）

厂商 body 就是 OpenAI `/chat/completions` 的 schema，客户端代理只做三处改写（`gateway.md §2.3`，
`main.js:33409-33444`）：`stream` 强制 `true` 并加 `accept: text/event-stream`；删除 `temperature` /
`top_p`；任何 JSON 对象 body 都加该 accept 头。除此之外 **body 逐字节透传**，不改字段名、不注入 vendor 字段。

```json
{
  "model": "LLM_DeepSeekV4_Think",
  "messages": [{"role": "user", "content": "1+1=?"}],
  "stream": true,
  "tools": [{"type": "function", "function": {"name": "get_weather", "parameters": {"type": "object"}}}],
  "tool_choice": "auto"
}
```

| 字段 | 事实 | 证据 |
|---|---|---|
| `model` | 上游目录的 `modelValue`；网关**不校验**模型名（`NoSuchModel_xyz` 也 200 正常作答） | live-probe #12；`models-quota.md §2.4` |
| `messages` | 标准 OpenAI 数组；`content` 可为字符串或 `[{type:"text"},{type:"image_url"}]`；`role:"system"` 正常生效。图片只有 4 个模型真的看到（§0.1） | `gateway.md §2.4`；live-probe #26/#27；`image-capability.md` |
| `tools` / `tool_choice` | 标准 OpenAI function 定义可用；2026-11-23 全 8 模型实际返回工具调用；宿主验证参数为 `{}` | `capabilities-20261123.md §1`；live-probe #9/#10 |
| 多轮工具结果 | `assistant.tool_calls` + `role:"tool"` + `tool_call_id` 可正常续答 | `gateway.md §6.3`；live-probe §4.6 |
| `stream:false` | 网关仍回 SSE，只是键名换成 `message.token_text` | `gateway.md §4.3`；live-probe #8 |
| `max_tokens` | **per-model（8 模型实测）**：openPangu / GLM-5.3-Flash 请求 48 精确 `length`；Auto / 两个 DeepSeek / GLM-5.3 / MiniMax / Kimi 均有超过 48 的完整响应，不能统一宣称生效 | `capabilities-20261123.md §4` |
| `temperature` / `top_p` | 客户端代理就地删除；网关侧不可控 | `gateway.md §2.3`；live-probe #11 |
| `stream_options` / `n` / `stop` / penalties / `seed` / `response_format` / `reasoning_effort` / `user` | 大多接受但无可靠参数效果。`reasoning_effort` 全 8 模型 × 6 档：47 格完整完成，无稳定 token 趋势，`none` 不统一关思考。**例外**：DeepSeek 官方 `thinking.type` 在 HAG 实测有效，插件把宿主的 `none`/`high` effort 翻成 `thinking`；其余模型不声明假档位 | `capabilities-20261123.md §2/§5.1`；`reasoning-measure.md` |
| vendor 字段 | body 里**没有** `conversation_id` / `session_id` / `agent_id`；会话关联只靠 `x-hag-trace-id` | `gateway.md §2.4` |

插件写法（`src/gateway.mjs#forwardChat`）：保留调用方 body，`model` 过本地别名表，强制 `stream:true`，
删 `temperature`/`top_p`，**保留 `max_tokens`**（删它会让请求偏离客户端行为；是否生效取决于模型，不在插件本地截断）。
DeepSeek-V4.1 的 host `reasoning_effort` / `reasoningEffort` 会转成 `thinking:{type:"disabled"|"enabled"}` 并删除 effort。

### 2.2 refresh-token

```http
POST /user-credential/v1/xiaoyiwork/refresh-token
Content-Type: application/json
businessCredential: <当前 businessCredential>
x-uid: <uid>
x-device-id: <machine>_<uid>
x-hag-trace-id: <32 hex>

{"refreshToken": "<华为 refresh_token>"}
```

证据：`auth.md §3.4`（`main.js:53209-53231`）。成功响应 `{"token":"<新华为 AT>"}`；客户端不解析响应里的
新 RT，也不写其它字段。

**重要（实测）**：`refresh-token` + `business-credential/create` 成功后，**旧 businessCredential 立即 401**
（新票 200、旧票 401 `authFailed`）——`live-e2e.md §3.2` 与步骤 j3。服务端语义是“续期即吊销旧票”，所以插件
成功后按客户端同格式把新票写回 `business-credential` 一处存储（Windows `v10` AES-256-GCM 注册表值 /
macOS `v10` CBC 文件 / Linux `v11` CBC 文件），让客户端与插件共用一张有效票；写回失败时插件仍用新票工作，
客户端可能需要重新登录。客户端运行时会自行检测旧票失效并重铸写回；只有客户端长期离线且旧票过期时，
才需要打开客户端重新登录后再导入。

### 2.3 business-credential/create

```http
POST /user-credential/v1/business-credential/create
Content-Type: application/json
Authorization: Bearer <华为 accessToken>
x-uid: <uid>
x-client-version: 1.0.0
x-hag-trace-id: <32 hex>

{
  "deviceId": "<sha256hex(lower(MachineGuid))>_<uid>",
  "uid": "<uid>",
  "clientId": "6917612679526496902",
  "sysVer": "5.0.0",
  "version": "1.0.0",
  "ts": "<Date.now() 的十进制字符串>"
}
```

证据：`auth.md §3.1`（`main.js:52966-52988`；客户端自己的 `[credential-debug]` 日志实测）。
`clientId` = `session.user.aud || HUAWEI_APP_ID`。插件实现：`src/desktop-api.mjs#createBusinessCredential`。

### 2.4 模型目录（仅导入存活检查）

```http
POST /user-ability-gallery/v1/agent/user/query
Content-Type: application/json
businessCredential: <credential>
x-uid: <uid>
x-device-id: <machine>_<uid>
x-prd-pkg-name: com.huawei.hmos.vassistant
x-hag-trace-id: <32 hex>

{
  "type": "CELIA_CLAW_USER_MODEL_QUERY",
  "terminalInfo": {
    "agentId": "agent208b6760552b4fa0b395e5165d0d771e",
    "brand": "HUAWEI",
    "countryCode": "CN",
    "deviceType": "PC",
    "language": "zh_CN",
    "locale": "zh-CN",
    "manufacturer": "HUAWEI",
    "osType": "Hap",
    "phoneType": "<sha256hex(SystemProductName) 的前 32 个字符>",
    "prdVer": "1.0.7.7",
    "privacyOption": {},
    "sysVer": "OpenHarmony-6.1.1.35(Beta1)",
    "ohosApiVersion": 24
  },
  "pagination": {"limit": 500, "start": "0"}
}
```

`terminalInfo` 字段必须齐全（**`phoneType` 缺失会 400**）：`agentId` / `brand` / `countryCode` /
`deviceType` / `language` / `locale` / `manufacturer` / `osType` / `phoneType` / `prdVer` /
`privacyOption` / `sysVer` / `ohosApiVersion`。`phoneType` = `sha256hex(SystemProductName)` 前 **32 个
十六进制字符**；`SystemProductName` 读自
`HKLM\SYSTEM\CurrentControlSet\Control\SystemInformation`，**trim 后原样哈希、不转小写**。宿主安装验证：
不带 `phoneType` 被 **400** 拒绝（`queryAgentData.request.terminalInfo.phoneType: must not be blank`）；
补齐后同一凭据返回 **200 + 8 个模型**（`host-install.md §6`）。读不到 `SystemProductName`（空串）时插件
省略该字段；上游会 400，而存活检查把非 401/403 当网络类放行——只失去存活判断，不挡导入。

证据：`models-quota.md §1.2`（`main.js:33872-33877`、`12033-12039`；`prdVer = "1." + app version`）。
`agentId` 是 **prod 区的平台 id**（不是用户 id）；`pagination.start` 是字符串 `"0"`。插件只在导入时用它做
**4 秒存活检查**（401/403 判死，离线/5xx/超时放行），不再用它生成模型列表。实现：
`src/desktop-api.mjs#fetchRemoteModels` + `src/auth.mjs#assertCredentialLive`。

### 2.5 额度查询

```http
POST /ability-billing/v1/agent-purchases-client/privilege/query
Content-Type: application/json
businessCredential: <credential>
x-uid: <uid>
x-device-id: <machine>_<uid>
x-hag-trace-id: <32 hex>

{
  "accountType": "HW_UID",
  "agentId": "1",
  "endpoint": {
    "device": {"brand": "HUAWEI", "deviceId": "<machine>_<uid>", "deviceType": "11", "prdVer": "1.0.7.7"},
    "eduMode": "NONEDU",
    "foregroundPkgName": "",
    "isXiaoyiAPP": false,
    "language": "zh_CN",
    "languageMode": "MANDARIN",
    "locale": "default"
  }
}
```

证据：`models-quota.md §3.1`（`main.js:14547`、`14580-14588`）。`agentId: "1"` = 新小艺会员主查询；平台
`agentId` 的旧版 `privilegeList` 是第二个并行查询，插件不调用（`models-quota.md §3.1/§3.5`）。实现：
`src/desktop-api.mjs#fetchBilling`。

上游只回「还剩多少点数」（`aiPoints.totalPoints`），没有总量、已用量或额度重置时刻；`membership.expireTime`
是会员权益到期，不是额度重置。**分母只能从 §2.6 的点数明细账本补**：有发放记录时卡片是一条真实进度条，
没有账本时退回钱包型余额窗口（`src/usage.mjs#buildUsage`）。

### 2.6 点数明细（进度条的分母）

```http
POST /ability-billing/v1/agent-purchases-client/order/operate
Content-Type: application/json
businessCredential: <credential>
x-uid: <uid>
x-device-id: <machine>_<uid>
x-prd-pkg-name: com.huawei.hmos.vassistant
x-hag-trace-id: <32 hex>

{
  "operateType": "AI_POINT_DETAIL_QUERY",
  "operateInfo": {"pageNo": 1, "pageSize": 100, "searchType": "all"},
  "endpoint": {"device": {"brand": "HUAWEI", "deviceId": "<machine>_<uid>", "prdVer": "1.0.7.7"}}
}
```

证据：`points-usage.md §3.2`（真实账号只读实测）。**关键：不要带 `mediaIds`。** 客户端自己的调用带两个硬编码
prod mediaId（`main:15585-15588`），实测因此返回 `detail:{total:0,records:null}`（`points-usage.md §3.1`）；去掉后返回一条发放记录：

```json
{"errorCode":"0","errorMessage":"Success","detail":{"total":1,"currentPage":1,"pageSize":100,
 "records":[{"change":"+200.00","type":3,"bizId":"…","bizTitle":"体验版会员新增",
   "bizDescription":"有效期至：2026/11/30","mediaIcon":null,"createTime":"2026-11-01 00:00",
   "subType":"","mergeDetailList":null}]}}
```

| 字段 | 事实 |
|---|---|
| `change` | 带符号字符串：`"+200.00"` 发放、`"-2.06"` 消耗；转 number 后正数才是分母 |
| `createTime` | 本地时间 `"YYYY-MM-DD hh:mm"`；发放按自然月（实测 11-01 00:00，不是注册日） |
| `bizDescription` | `"有效期至：2026/11/30"` 是到期自由文本，**不是重置字段** |
| `type` | `3` = 发放（实测）；`12` = 消耗（渲染器内置 mock，未在线验证） |
| 空形状 | `detail:null`（`searchType` 为空）、`records:null`（带 `mediaIds`）、`records:[]` 都归一成空数组 |

已用公式（`src/usage.mjs#buildUsage`，`points-usage.md §6.2`）：

```
limit0 = Σ change>0 且 createTime.slice(0,7) === 当前月
         当前月没有 → 取「有效期至 >= 今天」的正数记录里 createTime 最新的一笔
         再不行   → 取 createTime 最新的一笔正数记录
limit  = max(limit0, balance)          // 余额 > 发放（购买/结余）时不出现负的已用
amount = clamp(limit - balance, 0, limit)
used   = limit > 0 ? round(amount / limit × 10000) / 100 : 0   // 宿主口径：0–100 百分数
```

本账号实测：`limit0 = 200`、`balance = 200` → `limit 200`、`amount 0`、`used 0`。实现：
`src/desktop-api.mjs#fetchPointLedger` / `normalizePointLedger`。

---

## 3. 响应格式

### 3.1 聊天 SSE

帧结构（实测 `\n\n`，不是 CRLF；`data:` 后跟一个空格）：

```text
id: 0
data: {"id":"<trace>","usage":{...},"choices":[{"delta":{"role":"assistant","reasoning_content":"We"}}]}

id: 1
data: {"id":"<trace>","usage":{...},"choices":[{"delta":{"role":"assistant","content":"2"}}]}

id: 17
data: {"id":"<trace>","usage":{...},"choices":[{"finish_reason":"stop","delta":{"role":"assistant","content":""}}]}

```

| 事实 | 证据 |
|---|---|
| 每帧 `id: <n>`（n 从 0 递增）+ `data: <单行 JSON>` + 空行；**没有 `data: [DONE]`**，结束 = chunked EOF | `gateway.md §4.1`；live-probe §4.1 |
| `stream:true`：正文在 `choices[0].delta.content`，思考在 `choices[0].delta.reasoning_content`；`stream:false`：正文在 `message.token_text`，思考在 `message.reasoning_token_text`，`message` 里**没有** `content` | live-probe §4.1/§4.3；`gateway.md §4.2/§4.3` |
| `usage` 每帧都有且是**累积值**：`input_tokens` / `output_tokens` / `total_tokens` / `prompt_tokens` / `completion_tokens` / `prompt_tokens_details.cached_tokens`；会思考的模型另给 `completion_tokens_details.reasoning_tokens`（GLM-5.3 没有该字段） | `gateway.md §4.5`；live-probe §4.1；`reasoning-measure.md §2` |
| 工具调用是**增量分片**：首片给 `index` + `id` + `type` + `function.name` 与空的 `arguments`，其后每片只带 `function.arguments` 的一段，末帧才是 `finish_reason:"tool_calls"` + 完整 usage。调用方必须按 `index` 累加 `arguments`，整块覆盖会只剩最后一个 `}`。`tool_calls[]` 除标准 `function.{name,arguments}` 外还并挂 `name` / `value` / `json_value` / `extend_value` | live-probe §4.4 重测（2026-11-22，单工具 8 帧 / 双工具 8+11 帧、index 严格串行）；`gateway.md §4.4/§6.2` |
| 工具组装期会插入 `{"delta":{"role":"assistant"}}` 空块；思考结束会插入空串块 → 应丢弃 | live-probe §4.4（`id: 5`..`id: 11`）；`gateway.md §4.2` |
| 帧里**没有** `model` / `object` / `created` / `system_fingerprint` / `logprobs` / cost 字段 | `gateway.md §4.4` |

插件翻译（`src/gateway.mjs`）：统一用 `stream:true` 请求上游；空块丢弃；`role` 只在第一个有内容的 chunk 出现；
`usage` 取最后一帧并单独补一个 `choices: []` 的 usage 帧；流结束补 `data: [DONE]`；非流式请求由插件把整条
SSE 聚合成一个 `chat.completion`。

### 3.2 错误

**HTTP 200 + SSE `error` 帧**（业务错误，三种实测形态）：

```text
data: {"id":"...","usage":{},"error":{"message":"【现在访问有点拥挤，稍等一下再试会更顺畅哦～】","type":"server_error","code":"server_error"},"choices":[{"finish_reason":"stop","delta":{"role":"assistant"}}]}
data: {"error":{"code":"111110","message":"用户权益校验失败"}}
data: {"error":{"code":"11115","message":"server inner"}}
```

证据：`gateway.md §4.6`；live-probe §4.7。注意第一种**带 `choices[]`**，所以“有 choices 就当成功”是错的；
客户端自己的判定是 `error.code ∈ {model_not_found, model_unavailable}` 且 `choices` 为空才算模型错误。

**真实 HTTP 错误**：

| 状态 | body 形态 | 触发 | 证据 |
|---|---|---|---|
| 401 | `{"code":"authFailed","desc":"Permission denied with the request resource"}` | credential 缺失 / uid 不符 / deviceId 不符 / **票已被续期吊销** | live-probe #19/#20；live-e2e j3 |
| 400 | `{"code":"invalidParam","desc":"requestFrom is invalid"}` | `x-request-from` 不在枚举内 | live-probe #22 |
| 400 | `{"message":"Parameter is not valid. Parameter is [x-request-from]..."}` | 缺 `x-request-from` | live-probe #21 |
| 400 | `{"message":"Parameter is not valid. Parameter is [req]..."}` | body 非法 JSON | live-probe #16 |
| 400 | `message` 含 `queryAgentData.request.terminalInfo.phoneType: must not be blank`（插件归类 `invalid_request`） | 模型目录缺 `terminalInfo.phoneType` | `host-install.md §6` |
| 404 | `{"message":"Not Found"}` | 路径不存在（`/models`、rest-api 聊天） | live-probe #5/#17 |
| 408 | `{"message":"Request Timeout."}`（实测 55.2–57.6s，0 SSE 帧、`prompt_tokens=0`） | 上游**首字节前** deadline，不是整轮时长上限；插件共 4 次尝试，末次 → 504 `upstream_timeout` | `client-transport.md §4/§5`；`limits-measure.md` |

### 3.3 业务接口响应

| 接口 | 成功形状 | 失败/注意 | 证据 |
|---|---|---|---|
| `business-credential/create` | `{"code":"0","desc":"success","credentialResult":{"businessCredential":"<216 字符>","validTime":<epoch 秒>}}` | 成功判据 = HTTP 2xx **且** `String(code)==="0"`；`validTime` 只从 `credentialResult.validTime` 取且必须是 number | `auth.md §3.2` |
| `refresh-token` | `{"token":"<新华为 AT>"}` | 2xx 且 `token` 非空才算成功；失败时 `{code,desc}` 抛错。**成功后旧 businessCredential 立即 401** | `auth.md §3.4`；`live-e2e.md §3.2` |
| 模型目录 | `{"type":"CELIA_CLAW_USER_MODEL_QUERY","contents":[{"modelList":[{...}],"packageUpgrade":{...}}]}` | 条目字段 `modelName` / `modelValue` / `modelDescription` / `modelImage` / `gray` / `aiPointConsumptionRatio`；`packageUpgrade.description` 是灰模型的引导文案 | `models-quota.md §1.3/§1.4` |
| 额度查询 | `{"errorCode":"0","errorMessage":"Success","celiaPremiumPrivilege":{"membership":{...},"aiPoints":{...},"subscription":{...}}}` | `aiPoints` 拆分：`memberPoints` / `purchasedPoints` / `freePoints` / `compstPoints` / `giftPoints` / `totalPoints`；免费档 `membership.skuGroupId = "xy_free_benefit"`，实测 `freePoints = 200` | `models-quota.md §3.1` |
| 点数明细 | `{"errorCode":"0","errorMessage":"Success","detail":{"total":1,"currentPage":1,"pageSize":100,"records":[{"change":"+200.00","type":3,...}]}}` | `detail` / `records` 都可能为 `null`；`change` 是带符号字符串；不带 `mediaIds` 才有发放记录 | `points-usage.md §3.1/§3.2/§3.3` |

`validTime` 实测寿命：`validTime*1000 - createdAt = 687,763,535 ms ≈ 7.96 天`（`auth.md §3.2`）。
`businessCredential` 本身 216 字符、0 个 `.`，客户端从不解析。

---

## 4. 厂商缺失的能力与插件的取舍

| 厂商能力 / 字段 | 实测结论 | 插件 |
|---|---|---|
| `GET /models` | 404 `{"message":"Not Found"}` | 不碰；本地返回静态表 |
| 非流式 REST 聊天路径 | `/celia-claw/v1/rest-api/chat/completions` → 404；rest-api 只有 `skill/execute` | 只走 SSE 路径 |
| 上下文窗口 / 最大输出 / vision / capabilities 等**厂商字段** | 目录与客户端全量 grep：`contextWindow` / `maxOutputTokens` / `multimodal` / `capabilities` / `vision` 等 0 命中 | context 按官网目标 + 实测；output 按官网；逐模型见 §0.1；图片来自实网探测 |
| 统一的视觉能力 | 只有 4 个模型实测看到图；其余静默丢弃或 502 | 逐模型写 `image`，不按家族推断 |
| 所有模型都遵守 `max_tokens` | 只有 openPangu / GLM-5.3-Flash 生效 | 原样透传，不删不改 |
| `temperature` / `top_p` 生效 | 客户端代理直接删除，网关看不到 | 转发前删掉 |
| 签到 / 每日领取 | `签到` / `领取` / `checkin` / `dailyReward` / `gift` / `coupon` 等在 main + renderer 全量 0 命中；接口层也没有签到路径 | 不实现 `auth.checkin` |
| 点数总量 / 已用量字段（`privilege/query`） | 6 个字段全是**余额**口径；没有 `usedPoints` / `granted` / `quota` / `reset*` | 只从点数明细账本补分母 |
| token 级单价 / 美元计费 | 只有 `aiPointConsumptionRatio`（倍率）与每轮 `consumedPoints`；SSE 有 token 用量但客户端丢掉 | `cost` 全 0，不编价 |
| `model` 回显 / `object` / `created` | SSE 帧字段全集里没有 | 插件自己补 OpenAI 字段 |
| vendor 会话/agent id | body 与响应都没有，会话关联只靠 `x-hag-trace-id` | 不声明会话能力 |
| 聊天 SSE | 只走 `/celia/v1/sse-api/chat/completions`，强制 `stream:true` | **用**：翻译成标准 OpenAI SSE/JSON |
| 工具调用 | `tools` 原样透传；`tool_calls` 是增量分片 | **用**：只保留 `{index,id,type,function}`；流式与非流式都按 `index` 攒完再发（流式在 `finish_reason` 一次性下发），空参数统一归一成 `{}` |
| 模型目录 | 只在导入时做 4 秒存活检查（401/403 判死） | **仅用于导入存活检查**，不生成模型列表 |
| 点数余额 / 明细 | `privilege/query` 拿剩余点数；`order/operate` 的发放记录当分母 | **用（只读）**；没有账本退回钱包窗口，不设 `resetsAt` |
| 凭据铸造 / 续期 | `refresh-token` + `create`；成功即吊销旧票 | **用**：滚动续期并把新票写回客户端存储 |
| `gray` 门控 | 免费账号下 `gray:true` 的 `LLM_GLM5.3` 实测 200；只是客户端选择器的会员引导 | **忽略**，8 个模型全部提供 |
| 轮次计费 `task/status/update` | `NEW` 即开始计费/占额度 | **不用**；插件只读余额 |
| 旧版 `privilegeList` / `pages/query` | 客户端自己的并行查询 / 会员开关 | **不用** |
| 技能 / 文件上传 / 云中继 / 设备状态 | 不在 provider 职责内 | **不用** |
| `chat.headers` | 没有头要加；声明了宿主每请求多跑一次 `infoOf` | **不实现** |

> 结论：厂商目录没有能力字段。context/output 按官网目标与本机实测交集（§0.1）；
> 图片来自实网探测；408 是首字节前 deadline，插件共 4 次尝试、末次落 504 `upstream_timeout`。
> 见 `AGENTS.md` 事实边界表。

---

## 5. 浏览器登录（华为 OAuth 2.0 + PKCE）

插件把客户端的 Electron webview 换成系统浏览器，协议逐条照抄客户端（`auth.md §2.1–§2.3`，
`main.js:52214-52913`）。PKCE public client：**全程没有 client_secret**。

| 步骤 | 端点 / 形态 | 事实 |
|---|---|---|
| authorize | `https://oauth-login.cloud.huawei.com/oauth2/v3/authorize` | 参数 `response_type=code`、`access_type=offline`（缺它拿不到 refresh_token）、`client_id=6917612679526496902`、`redirect_uri=http://127.0.0.1:17355/auth/callback`、`scope`（见下）、`code_challenge`、`code_challenge_method=S256`、`state`、`display=page` |
| 回调 | `127.0.0.1:17355` + `/auth/callback` | 端口与路径由客户端的 redirect_uri 注册决定，插件必须一致才能复用；客户端自己登录时也占这个端口 |
| 换票 | `POST https://oauth-login.cloud.huawei.com/oauth2/v3/token` | 表单 `grant_type=authorization_code`、`code`、`client_id`、`code_verifier`、`redirect_uri`；无 client_secret |
| 换 uid | `POST https://oauth-login.cloud.huawei.com/rest.php` | 表单 `nsp_svc=huawei.oauth2.user.getTokenInfo`、`open_id`、`access_token`；回包 `{uid}` 可能是数字或字符串 |
| 铸凭据 | `POST /user-credential/v1/business-credential/create` | 之后与「从本机导入」同一条链（§2.3） |

- `scope` = `openid profile https://www.huawei.com/auth/drive https://www.huawei.com/auth/drive.xiaoyiwork`
  （用户侧 scope；技能侧另用 `drive.restricted`）。
- PKCE：verifier 43 字符，字符集 `A-Za-z0-9-._~`；`challenge = base64url(sha256(verifier 的 ASCII 字节))`；
  `state` = 16 字节随机数的 32 位 hex。
- `code` TTL 5 分钟；回调等待用同一上限。
- `id_token` 只 parse 不验签（客户端也只 parse）。payload 有 `openid` / `sub` / `display_name` / `nickname`，
  `uid` 可能有也可能没有；官方做法是再查一次 `getTokenInfo`，查不到才退回 payload。
- 换票响应的 `expires_in` 缺失时按 3600 秒。`refresh_token` 有就存（宿主要求 oauth 账号带 refresh）；
  客户端不给它建模 TTL，也不轮换。
- 铸凭据会立刻作废旧票（§2.2），所以只有本机存的是**同一个 uid** 时才把新票写回客户端存储；
  另一个账号 / 客户端没装 / 写注册表失败都安静跳过（本次登录已经成功）。

---

## 附：客户端本地安全存储（平台差异，不走上游 API）

> 这一节解释「从本机导入」读的是什么、加密格式是什么。证据以客户端的 `SecureStore`
> （`main.js:18532-18602`）和 Electron 44.7.0 的 safeStorage 实现为准。
> **Windows 本机实测；macOS / Linux 按源码实现，未在真机验证。**

| 项 | Windows（实测） | macOS（源码推断） | Linux（源码推断） |
|---|---|---|---|
| 客户端 dataDir | `%APPDATA%\xiaoyiWork`（旧 `claw-desktop`；`Local State` 在 `%APPDATA%\xiaoyiwork`） | `~/Library/Application Support/xiaoyiWork` | `$XDG_CONFIG_HOME/xiaoyiWork`，缺省 `~/.config/xiaoyiWork` |
| 凭据位置 | `HKCU\Software\ClawDesktop\keychain\<service>`，值名 `base64url(account)`（`default` → `ZGVmYXVsdA`），REG_SZ = base64(密文) | `<dataDir>/secure-store/<service>/<base64url(account)>.json`（文件内容就是 base64 密文，无换行） | 同 macOS |
| 密文 | `v10` + nonce(12) + AES-256-GCM + tag(16) | `v10` + AES-128-CBC（固定 IV = 16 个空格，PKCS#7）；旧版可能前置 16 字节随机 IV，读取两种都试 | `v11` + AES-128-CBC（固定 IV、PKCS#7）；`v10` = 硬编码 peanuts 兜底 |
| key 来源 | `%APPDATA%\xiaoyiwork\Local State` → `os_crypt.encrypted_key` → base64 解码 → 去 `DPAPI` 前缀 → DPAPI(CurrentUser) → 32B | Keychain `service="<App> Safe Storage"`、`account="<App> Key"`（非 MAS；更老的条目 account 是 `<App>`）；PBKDF2-HMAC-SHA1(password, "saltysalt", 1003) → 16B | libsecret schema `chrome_libsecret_os_crypt_password_v2`、`application=<App>`；PBKDF2-HMAC-SHA1(password, "saltysalt", 1) → 16B |
| device id | `MachineGuid` | `ioreg` 的 `IOPlatformUUID` | `/var/lib/dbus/machine-id` → `/etc/machine-id` → `$XDG_RUNTIME_DIR/dbus/machine-id` → hostname |

证据：`SecureStore` / safeStorage 包装 `main.js:18517-18530`、`18532-18602`；`SECURE_SERVICE` 与
secure-store 文件路径 `main.js:18552-18602`；目录名与旧目录迁移 `main.js:104-140`；设备号
`main.js:1631-1637` + `1151-1182`（打包的 node-machine-id 默认行为）。Electron 44.7.0 的同步
safeStorage 仍走 Chromium 旧 OSCrypt（`revert_oscrypt_remove_sync_backend.patch`）；macOS
Keychain 命名与 Linux libsecret application 名见本节末尾来源。

插件约束：

- **只回写一处**：默认不写任何东西；唯一允许的写入是续期后把新 business-credential 写回
  `business-credential` 服务。写回失败只降级（继续用新票），绝不重试铸票，因为每次铸票都会
  再作废上一张。
- `auth-session` / 客户端 userData / 插件缓存一律不写；token 只交给宿主的账号槽。
- 不打印：模块不 `console.log`，错误 message 里不出现 credential / token 原文。
- 按需读取：只在「从本机导入」或续期时调用，模块加载时不碰注册表 / 钥匙串。
- 客户端不运行也能读：注册表、secure-store 文件与钥匙串条目都在磁盘上。
- 失败抛带冻结 code 的 Error（`sign_in_required` / `session_expired`）+ 中文可行动提示，
  底层原因挂在 `cause` 上，不静默吞。
- DPAPI 只在 Windows 有；插件借 PowerShell 的内存脚本（`-EncodedCommand`，仓库里不落
  `.ps1`）。非 Windows 只用 `security` / `secret-tool` 读取，`execFileSync` 参数数组，不过 shell。

- 客户端只写两个服务，值名都是 `base64url(account)`，account 恒为 `default`（`ZGVmYXVsdA`）：
  - `business-credential` → `{ credential, uid, createdAt, validTimeSec }`（网关鉴权就靠它）；
  - `auth-session` → `{ accessToken, refreshToken, expiresAt, user:{…} }`（插件只取 `refreshToken`
    与展示名；`accessToken` 不读也不返回，多读一个 AT 只会扩大 secret 面）。
- 明文是 JSON 信封 `{ s, a, v }`：`s` / `a` 是服务名与 account，`v` 是 payload 的 JSON **字符串**。读到的
  `s` / `a` 与请求不符，说明解出来的是别的服务的密文，必须拒绝。
- 客户端 dataDir 由 `resolveDataDir(app.getPath("appData"))` 决定（`main.js:104-140`），实体目录名是
  `xiaoyiWork`；旧版 `claw-desktop` 会被迁移，插件也把它列为候选。Electron 自己的 userData 默认名是
  全小写 `xiaoyiwork`（macOS 默认不区分大小写；Linux 上两者是不同目录，所以先试 `xiaoyiWork`）。
- `<App>`：客户端 `package.json.name = xiaoyiwork`、没有 `productName`；macOS 取 `CFBundleName`，
  Linux 取 `app.setName()` → `.desktop` 的 `Name` → `"Electron"`。插件按
  `xiaoyiwork` / `xiaoyiWork` / `小艺Work` / `Electron` 逐个尝试（能解开的那个）。
- 密钥环前置：macOS 需解锁登录钥匙串并允许 `security` 读取（`security find-generic-password -s
  "<App> Safe Storage" -a "<App> Key" -w`）；Linux 需已解锁的 Secret Service（libsecret / gnome-keyring）
  与 `secret-tool`（`libsecret-tools`，`secret-tool lookup application=<App>`），KWallet 暂不支持。
  读取失败只报 `sign_in_required` / `session_expired` + 可行动提示，不打印 key / 凭据。
- 早期资料把 Linux `v11` 写成 AES-256-GCM + 12 字节 nonce；Electron 44.7.0 实际是 CBC
  （`revert_oscrypt_remove_sync_backend.patch` 的 `os_crypt_linux.cc`）。插件以 CBC 为主，同时保留
  `v11` GCM 的**兜底尝试**（GCM 有 tag 校验，失败会抛错，不会静默给乱码）。
- `terminalInfo.phoneType` 只在 Windows 有（注册表 `SystemProductName`），非 Windows 返回 `""`、省略该字段。

**事实边界**：Windows 的路径、DPAPI、密文与写回都在本机 live 验证过；macOS / Linux 的路径、Keychain /
libsecret 命名、CBC 参数全部来自 Electron 44.7.0 源码，插件只有合成密文的离线单测
（`tests/client-store.test.mjs`），**没有在真机 macOS / Linux 上验证**。浏览器登录在三个平台都可用，
不依赖本机客户端；本机导入不可用时可以走它。

来源（2026-11-22 核对）：

- https://github.com/electron/electron/blob/v44.7.0/patches/chromium/revert_oscrypt_remove_sync_backend.patch
- https://github.com/electron/electron/blob/v44.7.0/shell/browser/electron_browser_main_parts.cc
- https://github.com/electron/electron/blob/v44.7.0/patches/chromium/feat_ensure_mas_builds_of_the_same_application_can_use_safestorage.patch
- https://github.com/electron/electron/blob/v44.7.0/shell/browser/browser_process_impl.cc
- https://www.electronjs.org/docs/latest/api/safe-storage