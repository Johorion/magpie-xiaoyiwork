# 插件错误码规范（ERROR-CODES）— magpie-xiaoyiwork

> 本文件是 `magpie-xiaoyiwork` 的**实现约束**：宿主拿到什么状态码会怎么故障转移，
> 以及插件必须怎么产出那个状态码和 `code`。判据只有一条：
> **一条错误必须让宿主、agent、用户三方都能做出正确的下一步决定。**

## 1. 一条错误必须同时说清三件事
| 字段 | 谁读 | 决定什么 |
|---|---|---|
| **HTTP status**（流式时为错误帧里的 `status`） | magpie 宿主 | 换号 / 换模型 / 退避 / 标账号 / 什么也不做 |
| **`code`** | 程序 | 按词分支（重试、提示、埋点） |
| **`message`** | 人和 agent | 发生了什么；必须保留上游原文，不能只写「服务异常」 |

错误体固定为 OpenAI 形状：
```json
{ "error": { "message": "...", "type": "upstream_error", "code": "upstream_timeout", "status": 504 } }
```

## 2. 状态码 → 宿主行为
| status | 宿主行为 | 什么情况才用 | 什么情况**不许**用 |
|---|---|---|---|
| **400** | 不换号、不换模型，原样透出 | 参数错误、schema 不合法、内容被上游风控拦 | 上游故障（用户会以为改 prompt 就行） |
| **401** | 标记账号、从路由摘掉 | 上游明确登录失效证据（`authFailed` / 登录过期 / 未登录 / token expired 等） | 裸 401 不写头；403 不并入 401；上游超时 |
| **402** | 原样透出，不重试、可换号 | 余额/配额耗尽、要充值 | 限流（429）、上游故障 |
| **404** | 原样透出 | 上游原状态 404，或错误帧 `model_not_found` / `model_unavailable` | 不把 404 改写成 502 或其它状态 |
| **409** | 原样透出，可退避 | 同账号并发撞车 | 一般错误 |
| **429** | 原样透出，退避/冷却 | 限流、账号冷却 | 余额/配额耗尽（要用 402；退避变不出点数） |
| **501** | 原样透出 | 不支持的端点/能力 | 模型不存在 |
| **502** | 换号/换模型继续 | 上游给了明确错误体（业务错误） | 超时、暂时不可用 |
| **503** | 原样透出，自动换号/模型 | 上游 5xx、暂时不可用 | 内容问题 |
| **408** | 原样透出 | 上游返回 408 | 不改写 504、不做本地重试 |
| **504** | 原样透出，自动换号/模型 | 等待超时、流被截断、整轮墙钟到点 | 业务错误 |

> 原则：**5xx = 上游出事了，重试/换号有意义；4xx 通常是请求或权益问题，换号或让人修正。**
> 例外：429 / 409 可退避；408 不本地重试，原样返回上游 408 与原文。
>
> 非 2xx 一律保留上游原状态码与原文（403/404/429/5xx 不改写；429 保留 `Retry-After`；401 仅登录证据写 `expired`，402 写 `kept`，裸 401 不写头）。
> HTTP 200 首帧错误帧按语义映射为真实状态（402/401/429/403/404/502/503）直接返回，不再以 200 下发错误帧。

## 3. error code 词表（v2 · 冻结）
`code` 是机器读的稳定标识，**只能取下列值**；加码要改本文件，不许各插件自己造词。

| code | 配套 status | 可重试 | 换号有救 | 含义 |
|---|---|---|---|---|
| `sign_in_required` | 401 | ❌ | ❌（要人重新登录） | 没有凭据 / 从未登录 |
| `session_expired` | 401 | ❌ | ✅ | 凭据失效 / 被上游拒绝 |
| `audit_blocked` | 400 | ❌ | ❌ | 内容被上游风控拦 |
| `invalid_request` | 400 | ❌ | ❌ | 参数或 schema 不合法 |
| `model_not_found` | 404 | ❌ | 换模型 ✅ | 模型不存在或该模型不可用 |
| `concurrency_conflict` | 409 | ✅（退避） | ❌ | 同账号并发撞车 |
| `insufficient_quota` | 402 | ❌ | ✅ | 余额/配额耗尽（钱没了，不是挤） |
| `rate_limited` | 429 | ✅（退避） | ✅ | 限流 / 账号冷却（文案不是余额/配额） |
| `upstream_unavailable` | 503 | ✅ | ✅ | 上游 5xx、暂时不可用 |
| `upstream_timeout` | 504（408 响应时 status 为 408） | ✅ | ✅ | 等待超时 / 流被截断 / 整轮墙钟到点 / 上游 408 |
| `upstream_error` | 502 | ❌ | ✅ | **默认桶**：上游给了明确错误体，但不属于上面任何一类 |
| `internal_error` | 502 | ❌ | ❌ | **插件自身**的问题（bug / 契约不符 / 解密失败） |
| `not_implemented` | 501 | ❌ | ❌ | 不支持的端点或能力 |

`internal_error` 必须和 `upstream_error` 分开：前者「我们的问题，报给作者」，后者「上游的问题，换号试试」。

## 4. 本仓库实际执行的规则
| 编号 | 规则 | 本仓库怎么落实 |
|---|---|---|
| **R1** | 每个错误出口都显式带 `code` | 所有出口走 `src/errors.mjs`：`upstreamError()` 构造带 code 的 `ApiError`；JSON 体走 `errorBody()` |
| **R2** | `code` 必须来自 §3 词表 | `errorCode()` 只返回 `CODES` 值；显式 code 不在词表内就按 status 重映射 |
| **R3** | 不裸 `throw new Error` 进聊天通道 | loader 的 catch 统一转成 `errorBody` + `chatErrorStatus`；上游异常经 `mapUpstreamError` / `mapErrorFrame` |
| **R4** | `404` 保持 404 | 上游 HTTP 404 原样透传；错误帧 `model_not_found` / `model_unavailable` 落 404；不改写 502 |
| **R5** | 401 仅登录证据写 `expired`，裸 401 不写头；402 写 `kept` | `signInHeaders()`：显式 `expired` / `kept` 优先；402 自动 kept；401 仅在 `session_expired` / 登录证据时 expired |
| **R6** | SSE 错误帧同时带 `code` 和 `status` | `gateway.errorFrame()` 固定写两件套；首帧 error 也只发错误帧后关闭 |
| **R7** | `message` 保留上游原文 | `mapUpstreamError` / `mapErrorFrame` 先取厂商原文，取不到才用兜底话术 |
| **R8** | 超时类落 503/504；408 保持 408 | `networkError` / `fetchFailure`：超时、取消、EOF 无 `finish_reason`、断流 → 504；连不上 → 503；上游 408 原样 408 |

状态/错误码映射由 `tests/loader.test.mjs` 的映射表断言覆盖；聊天出口形状由 `tests/loader.test.mjs` 与 `tests/contract.test.mjs` 覆盖。

## 5. 流式（SSE）通道的特殊规则
流式一旦以 `200` 开头，**状态码就改不了了**。所以：

1. 错误帧格式固定：`data: {"error":{"message":"...","type":"upstream_error","code":"...","status":504}}`；**`status` 必须有**（宿主唯一判据）；
2. 错误帧之后必须 `close()`，不许直接断流（断流会被当成「正常结束」）；
3. 已经发出正文/工具调用之后，**不许自动重试**（会重复内容），只能如实报错；
4. 还没发任何字节时允许重试：401 按同 uid 换票重试一次；408 不重试，原样返回 408 原文。