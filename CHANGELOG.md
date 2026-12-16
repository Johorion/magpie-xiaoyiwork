# CHANGELOG

## 0.3.6 — 2026-12-16

- 复核 402「用户权益校验失败」归属：本机账号经插件 `auth.loader` 实测 `DeepSeek_V4.1_Flash_VE`、`Auto-Model`、`OpenPanguV2-Pro`、`Kimi_K3.1_Pro_VE` 的流式/非流式，上游均 HTTP 200 + SSE `111110`；插件均返回 402 `insufficient_quota` + `X-Magpie-Sign-In: kept`，原文保留。账号 `privilege/query` 原文为 `skuGroupName: 小艺体验版`、`premiumMember: false`、`totalPoints: 0.00`、`privilegeList: []`，属账号点数 0 的上游权益拒绝。
- 新增原始证据 `docs/reverse/xiaoyiwork/captures/models-20261216.json`、`billing-20261216.json`、`chat-entitlement-20261216.txt`；当前目录 10 条、`gray` 8 true / 2 false（`OpenPanguV2-Pro` 变为 false）。
- 新增非流式 `stream:false` 首帧 `111110` 映射回归测试与 2026-12-16 目录回归测试；同步 protocol.md、api-map.md。
- 验证：`node --test "tests/*.test.mjs"` 197 项全绿；`node scripts/check.mjs` 通过 29 · 失败 0；真实账号经插件链路实测见上。

## 0.3.5 — 2026-12-12

- 多个 `privilegeList` 额度包同单位「点数」，改为汇总成一个窗口（`total` / `remaining` 求和），不再并列多条同 `unit` 窗口，也不会撞重名。`name` 用单位词「点数」。
- 余额缺失不再按 0：`totalPoints` 与五个分项全缺失时 `balance` 为 `null`，窗口显示「未提供额度数据」。
- 画条窗口去掉 `display`；`balanceText` 改纯数字，删除 `toLocaleString("zh-CN")`。
- 数值先按 8.0 归一：剥货币符号、千分位与空白，`k` / `M` 默认 1024 进制。
- 对账表新增 `docs/reverse/xiaoyiwork/reconcile.md`；`protocol.md §2.3`、`api-map.md §2.5`、README 同步。
- 验证：`node --test` 195 项全绿，`node scripts/check.mjs` 通过 29 · 失败 0。

## 0.3.4 — 2026-12-11

- `marker` 改为仅在 `used > 0` 时输出：已用为 0 的窗口不再给 `marker`；有已用时 `marker` 仍等于 `used`。
- 验证：`node --test tests/*.test.mjs`（192 条）全绿；`node scripts/check.mjs .` 通过 29 · 失败 0；属性测试「不变量 4」改为 `used > 0` 时 `marker === used`；真机 `magpie quota` 仍显示 `点数 0`。

## 0.3.3 — 2026-12-11

- 额度窗口加 `marker`：有接口总量的窗口 `marker` 等于 `used`（宿主 0.1.6037+ 在 meter 该位置画竖线）；纯余额/文字窗口不给 `marker`。
- 验证：`node --test tests/*.test.mjs`（192 条）全绿；属性测试「不变量 4」加 `marker === used`；真机 `magpie quota` 显示 `点数 0`，无报错。

## 0.3.2 — 2026-12-11

- **只有余额的额度窗口改用 `balance` + `balanceText`。** `buildUsage` 在没有总量时输出
  `{ name, balance, unit, balanceText }`：余额参与排序与停用判断，宿主 0.1.6037+ 原样显示
  `balanceText`，不加「剩余」前缀。有总量时仍画条。
- **测试**：`tests/usage.test.mjs`、`tests/contract.test.mjs`、`tests/properties.test.mjs` 改为断言
  `balance`、`unit`、`balanceText`；属性测试的窗口键集合断言同步。
- 验证：`node --test tests/*.test.mjs`（192 条）、`node scripts/check.mjs .`（29 项）、`node scripts/smoke.mjs`；
  真机 `xiaoyiwork ... 点数 0` 不变，`/v1/magpie/quotas` 的窗口带 `balance`。

## 0.3.1 — 2026-12-09

- **额度只用 `privilege/query`，删掉账本推导。** 余额取 `celiaPremiumPrivilege.aiPoints.totalPoints`；
  总量只取平台 `agentId` 的 `privilegeList[].total|quota`。删除 `fetchPointLedger`、`normalizePointLedger`、
  账本 4 秒超时、60 秒缓存与「本期发放」公式，`order/operate` 不再被调用。
  验证：`tests/usage.test.mjs`、`tests/contract.test.mjs`、`tests/client-store.test.mjs`。
- **额度卡片**：有接口总量画条（`used = (total − remaining) / total`）；没有总量只给余额文字。
  本账号 `privilegeList: []` → 卡片显示 `点数 0`。
- **`111110` 的结论**：余额 0 + 无可用额度包时，上游对任何模型都回
  `HTTP 200` + `{"error":{"code":"111110","message":"用户权益校验失败"}}`。换 `Auto-Model`/`DeepSeek`/`MiniMax`、
  换 `x-request-from` 为 `openclaw` 结果相同，所以是额度不足，不是模型未授权、不是枚举参数错，也不是插件缺陷。
  插件映射为 402 `insufficient_quota` 并保留厂商原文。
- **签到 / 任务 / 领取：不存在。** 全量接口清单只有 `agent/user/query`、`pages/query`、`privilege/query`、
  `order/operate`、`fulfillment/...`、`celia-claw/...`；`签到|领取|兑换|checkin|dailyReward|reward` 在 main 与
  renderer 全量 grep 0 命中；`pages/query`（`CELIA_MEMBERSHIP_CONTROL`）返回空正文（抓包实证 2026-12-09）。
  不实现 `auth.checkin`。
- **文档**：`docs/reverse/xiaoyiwork/protocol.md` §2 给出两个 `agentId` 的完整原文与账号现状；
  删除「账本只读第一页」这条已知问题；README 增加「额度为 0 时的行为」。
- 验证：`node --test tests/*.test.mjs`（192 条）、`node scripts/check.mjs`、`node scripts/smoke.mjs`。

## 0.3.0 — 2026-12-09

- **模型目录改为运行时从接口读。** 删除手写 8 条静态表（`CATALOG`、`staticModelTable`），
  `provider.models` 每个账号调 `POST /user-ability-gallery/v1/agent/user/query`，
  10 分钟缓存、失败 60 秒负缓存、同 uid 单飞；目录为空或接口失败直接报错，不返回空清单。
  验证：`node --test tests/models.test.mjs`，原始响应 `docs/reverse/xiaoyiwork/captures/models-20261209.json`。
- **目录真相：上游现在 10 条，不是 8 条。** 新增 `MiniMax_M4`（5x）与 `GLM_5.4_VE`（8x）；
  `Auto-Model` 新增 `input: ["text","image"]`。静态表停在 8 条会漏掉两个模型。
  对账：接口 10 条 = `provider.models` 10 条，排除 0 条。
- **模型条目只从接口取 id/name/rate，能力与限额来自实测表。** `rate` 由 `aiPointConsumptionRatio` 解析；
  没有倍率的模型不写 `rate`。`gray: true` 不映射成 `disabled`：本账号账本里有这些模型的真实扣费记录。
  `MiniMax_M4`、`GLM_5.4_VE` 未实测，视觉/工具写 `false`，上下文与输出取同族值。
- **网关按目录拒绝请求。** 目录外的模型回 404 `model_not_found`，目录标 `disabled` 的回 403 并附原因，
  两种情况都不打上游。验证：`tests/contract.test.mjs` 两条拒绝用例。
- **额度只有余额时走文字窗口。** 没有本期发放记录时输出 `{ name:"点数", display:"<余额>" }`，
  不再给 `balance`/`unit`（宿主会给 `balance` 加「剩余」前缀并重复一行）。有发放记录时仍画 `amount`/`limit`/`used` 条。
  账本 60 秒缓存，余额每次现取。验证：`tests/usage.test.mjs`、`tests/contract.test.mjs`。
- **并发 64 → 16。** 阶梯实测（2026-11-22）：N=32 起 p95 从 1855ms 翻到 3673ms，按「延迟翻倍取前一档」定 16。
  清单、`auth.maxConcurrency` 与代码默认值同源（`package.json` → `src/config.mjs`）。
  2026-12-09 无法复测：账号点数为 0，所有请求回 `111110 用户权益校验失败`。
- **清单化。** 官网、origin、并发写进 `package.json.magpie.providers.xiaoyiwork`；
  `src/config.mjs` 只读清单，图标不再在代码里存第二份；`config` 不再写死模型表。
- **清理零引用导出与重复实现。** `gateway.mjs` 的 `authHeaders`/`normalizeUsage`/`translateFrame`/
  `parseSseChunk`/`aggregate`、`errors.mjs` 的 `signInHeaders`、`config.mjs` 的
  `ASSUMED_CREDENTIAL_LIFETIME_MS`、`browser-login.mjs` 的 `CALLBACK_PATH`/`LOGIN_TIMEOUT_MS`、
  `auth.mjs` 的 `assertCredentialLive` 改为模块内私有；`index.mjs` 不再自己拼导出逻辑，改用
  `exportAccountsAction`。导出账号功能保留。
- **性能与无效请求。** 目录请求上游 643ms、billing 103ms、ledger 168ms（2026-12-09 单次实测，见
  `docs/reverse/xiaoyiwork/protocol.md` §0）；目录 10 分钟缓存，宿主每次刷新模型列表不再打上游；
  billing 与 ledger 并行，ledger 60 秒缓存后重复查询约 103ms。本地开销：
  `node scripts/bench.mjs` → 解析 + 建表 0.021ms/次（10 条）、额度卡片构造 0.054ms/次（22 条账本）。
  审计：`GET /models` 由已安装目录回答、不打上游（`tests/loader.test.mjs` 断言 0 次请求）；
  导入存活检查复用目录接口，一次导入一次请求，保留。
- **逆向产物入库。** `docs/reverse/xiaoyiwork/protocol.md`、`endpoints.json`、`captures/`（目录、额度、账本、权益拒绝原文）。
- **测试。** 新增目录对账、模型拒绝、缓存、额度文字窗口与 5 条属性不变量（各 500 例）：
  `tests/properties.test.mjs`。验证：`node --test tests/*.test.mjs`、`node scripts/check.mjs`。
- **未验证 / 已知问题**：新两个模型的可用性与能力未实测（点数为 0）；`Auto-Model` 图片声明与 2026-11-22 实测冲突未复测；
  账本只读第一页；本地超时与 408 重试保留旧行为（与 skill 11.3 第 13 条不一致）。

## 0.2.9 — 2026-12-01

- **交给 magpie 打开登录页**。移除插件自带的系统浏览器启动器（`openExternal` 与
  `node:child_process` 依赖），`authorize` 返回 `opened: false`，由 magpie 打开返回的
  authorize URL；提示文案改为「magpie 会打开登录链接，没自动打开就手动打开」。
  回调监听、state / PKCE 校验与端口被占后的粘贴回调链路不变。

## 0.2.8 — 2026-12-01

- **修复：本机身份缓存按插件实例隔离**。成功 memo 与失败负缓存从模块全局移进插件工厂实例，
  多账号/多实例不再互相覆盖或被对方的失败挡住；失败缓存上限 64 条，最旧的先淘汰。

## 0.2.7 — 2026-12-01

- **修复：点数窗口的 `used` 按宿主口径发百分比**。宿主把 `used` 当 0–100 的百分数，此前发的是
  绝对已用点数（如 `200`），进度条被画到 20000%。现在 `used = Math.round(amount / limit * 10000) / 100`，
  `amount` / `limit` / `unit` / `display` 保持绝对点数不变。

## 0.2.6 — 2026-11-24

- **续期单飞**：同一个 uid 的并发 `auth.refresh` 共享一个 Promise，只发一次
  `refresh-token` → `create`。每次 `create` 都会立刻作废上一张 `businessCredential`，
  两份并发续期会互相吊销，宿主最后可能拿到一张已作废的票。
- **Windows keychain 一次读全**：`reg query <keychain> /s` 一条命令取回
  `business-credential` + `auth-session`，结果缓存 2 秒、写回后立即失效。
  续期链路的同步 `reg.exe` spawn 从 ~5 次降到 1 次（本机实测首次 0.9s，随后两次读 0ms）。
- **流式工具调用攒完再发**：同一 index 的分片在 `finish_reason` 时一次性下发给宿主；
  无参数调用的空串归一成 `{}`，宿主不会拿到半截参数去 `JSON.parse`。
  非流式路径行为不变。
- **额度卡片区分 401 / 403**：`http.mjs` 保留上游原始状态（`upstreamStatus`）；
  billing 401 先采纳本机「同 uid 且更新」的票重试一次，403 按权益/权限处理
  （`usageError` 不写 `signIn`，不把账号标成待重新登录，也不去读本机新票）。
- 文档：`docs/api-map.md` 工具调用行改为「流式与非流式都攒完再发」；
  `docs/contract-alignment.md` 补 `auth.usage` 的 401/403 策略。
- 测试：新增续期单飞、`reg query /s` 输出解析、流式无参工具调用、流式下发参数必须完整 JSON、
  额度 403 不标账号等回归用例；CBC 错 key 用例改用固定 key + 固定明文
  （此前夹具带 `Date.now()` 且 key 随机，约 3% 概率漏判）。

## 0.2.5 — 2026-11-24

- **修复：非流式工具调用把增量分片压成一片**。厂商给的是增量分片（首片给 `index`/`id`/`name` +
  空 `arguments`，之后每片只带一段 `arguments`，末帧才是 `finish_reason`），此前
  `aggregate()` 用 `toolCalls.set(index, call)` 覆盖式写入，只有最后那一片 `}` 活下来，
  `arguments` 永远是 `}`、`JSON.parse` 必抛。宿主用 `stream:false` 时工具调用 100% 坏。
  现在按 `index` 累加 `function.arguments`，`id` / `name` 取首片，收尾时空参数仍对外给 `{}`。
  `argumentsOf()` 的两处 `"{}"` 兜底改为 `""` —— 否则每次兜底都会往拼接串里塞一对花括号。
  流式路径本来是对的（逐片透传、宿主按 index 累积），保持不变。
- **修复：首帧窥探与流式翻译各用一个 `TextDecoder`**。`peekFirstFrame()` 解析完首帧就返回，
  它 `decode()` 到一半的多字节字符留在自己的 decoder 里；`translateStream()` 另起一个 decoder
  接着解下一块，从被切开的字符后半截开始 ⇒ 该字符变成 U+FFFD。现在 peek 把 decoder 一并返回，
  translate 复用它。每流一个 decoder 的规则不变，同一个流内必须共用。
- **修复：聊天侧 429 不再一律当限流**。上游「点数/积分/余额不足」也用 429 回，之前统一映射成
  `rate_limited`，宿主按限流退避重试一个永远不会成功的请求。现在按文案分流：
  `QUOTA_HINT` 命中 → 402 `insufficient_quota`，其余仍 429。判据从 `src/http.mjs` 导出复用，
  不再有第二份正则。
- **文档**：`docs/api-map.md` 的工具调用形态改为「增量分片」，与实测一致（原注释写的
  「厂商整块一次给全」已被 live-probe 推翻）。
- **修复：思考档位点了没反应（宿主 magpie 0.1.4737）。** 旧版按官网直译声明 `variants: {off, on}`，
  宿主会把它们规范化成 `reasoning_levels:["off","on"]` 并显示在 `/v1/models` 里，**看起来声明成功**，
  但宿主只认 `none|min|minimal|low|medium|high|xhigh|max|fast|priority`（二进制偏移 55415764 的
  归一化正则），`off`/`on` 都不在词表内 → effort 根本不下发。
  实测对照（同 prompt × 3 次）：宿主 `/v1/chat/completions` 发 `off` → reasoning_tokens 108/105/91；
  插件 loader 直连发 `none` → **0/0/0**。插件侧翻译本身是对的，问题在档位名。
  修复：档位名改为宿主词表内的 `none` / `high`；`gateway.mjs` 把 `none`/`min`/`minimal`
  （以及历史写法 `off`/`disabled`）归 `disabled`，其余归 `enabled`（拿不准时宁可多想，不静默关掉思考）。
  新增回归测试锁住「档位名必须在宿主词表内」，并逐词覆盖 `disabled`/`enabled` 的边界。
- **修正：上下文上限由 token 数决定，不是 body 字节数。** 旧版记的「JSON body 超过约 5.12 MB 会回 408」
  **不成立**：4.10 MB 的普通英文散文（833,876 prompt tokens）正常 200 完整回答。固定体积只改 token
  密度即可复现分裂 —— 同为 3.80 MB，英文散文 772,644 token 通过、单字母串（约 1.5M token）回
  `server inner`。DeepSeek-V4.1 实测稳定到 1,028,169 prompt，失败自约 1.05M 起，故
  `limit.context` 由 1,048,576 下调为 **1,000,000**（留余量），官网 1,048,576 保留为背景证据。
- **修正：超限的失败形态是 HTTP 200 + 首帧 `server inner`，不是 408。** 408 只在首字节前 deadline
  （~55s）出现，两者不能混为一谈；旧版把它们归为同一原因。
- **修正：普通英文实测约 4.89 B/token**（200KB→40,945、1MB→214,519），「1M token 的普通英文」约
  4.9 MB，旧版猜的 5–6 MB 偏高。
- 文档同步：`AGENTS.md` 事实边界与硬规则、`docs/api-map.md` §0.1/§2.1、`docs/contract-alignment.md`。

### 全项目 review 清理（同日）

- **修复：没有凭据不再打网关**。空 `businessCredential` 会被上游 401 再映射成 `session_expired`，
  宿主把「从未登录」当「账号失效」摘路由；现在直接 401 `sign_in_required`（不标账号）。
- **修复：额度卡片 401 与聊天路径同策略**。采纳本机「同 uid 且更新」的票重试一次，不再把还能用的
  账号标成登录过期。
- **修复：HTTP 200 + error 帧里的「余额/点数不足」也落 402**（与 429 分流同一份 `QUOTA_HINT`）。
- **修复：导入时凭据与会话 uid 不一致直接报错**（客户端切号瞬间会拼出串号账号，首次续期必 401）。
- **修复：`normalizeBillingResponse` 把显式 `null` 的 `totalPoints` 当缺失**（此前 `Number(null) === 0`
  会让五类拆分求和永远轮不到）；账号名对邮箱型 `displayName` 也做打码。
- **修复：浏览器登录取消即释放端口**（callback 的 signal 接到 `server.close()`，不再占到 5 分钟）；
  state 不匹配的本机请求只回 400、不再结算进行中的登录。
- **修复：`phoneType` 读取失败只缓存 60 秒**；keyring 负缓存按密文指纹分槽，一段密文解不开不再连累另一段。
- **性能：流式路径不再逐块做 CRLF 归一与二次 split**（`takeFrames` 对整个 buffer 统一归一，
  帧块解析只走 `parseFrameBlock`），每块少两次全量字符串复制。
- **去重：CBC / GCM 编解码合并成共用实现**（`decryptCbc` / `encryptCbc` / `decryptGcm`，
  对外函数名不变）；厂商 delta 的两套字段名收敛到 `vendorDeltaOf`。
- **死代码删除**：`clientAvailable`、`linuxSecretLookups`（生产零消费者）及其测试断言。
- **测试**：删除两处墙钟断言（并发/取消失败只是调度抖动）；CBC 错 key 断言改为 8 个固定 key；
  新增交错分片、无参工具调用、空流 504、无凭据守卫、额度 401 救援等回归用例。

## 0.2.4 — 2026-11-24

- **8 个模型按官网 context/output/thinking 对齐，context 写本机实测稳定值**：
  DeepSeek-V4.1 1,048,576/393,216；DeepSeek-V4-Flash 500,000/393,216；Pangu 500,000/131,072；
  GLM-5.3 500,000/131,072；GLM-5.3-Flash 700,000/131,072；MiniMax M3.1 Flash 900,000/524,288；
  Kimi K3.1 Pro 700,000/1,048,576；Auto 200,000/131,072。
  DeepSeek-V4.1 的 1,039,228 prompt 三标记全回收、1,048,443 + 14 completion 通过；output 各值只验证
  参数被接受，未实际生成到上限。官网 1M 但 55s 预填/11115 的模型，上下文按实测值下调并在 api-map §0.1
  保留官网目标。
- **思考模式**：DeepSeek-V4.1 声明 `off`/`on`，`gateway.mjs` 把 host 的 `reasoning_effort` 翻成
  `thinking.type`；V4-Flash 复测无稳定效果，GLM/MiniMax/Kimi 官网强制思考、网关 effort 无可复现效果，
  都不声明假档位；Pangu 无 2.1 官网，不声明开关。
- **已知边界**：该接口 JSON body 超过约 5.12 MB 后会在 ~55s 返回 408。中文/高密度文本 1M tokens
  约 3 MB，可用；普通英文 1M tokens 约 5–6 MB，会被请求体门槛截住。`gzip` / chunked / HTTP/2 /
  `.cn` 接入点均不能绕过，桌面端也没有请求压缩或替代 HTTP 聊天通道。
- **408 归因**：服务端前置在 body 超限后静默不响应，55s 首字节前 deadline 只是暴露方式；不是插件或
  本机网络超时。桌面端 ModelProxy 全量缓冲、固定 Content-Length、无上游超时。
- 新增全量实测证据 `xiaoyiwork-reverse/findings/capabilities-20261123.md §5.1` 与探针
  `context-dense.mjs` / `context-punct.mjs` / `context-recall-1m.mjs` / `transport-bypass.mjs`。
- 新增回归测试：请求重排时 `messages` 仍逐字透传，禁止插件添加 `system` 提示词。

## 0.2.3 — 2026-11-23（文档补充）

- **全模型实测文档**：8 模型 × 6 档思考参数、8/8 实际工具调用、200k 分布式标记回收、
  200k–700k 上下文阶梯及 `max_tokens` 对照。保留 200,000 / 131,072 的保守声明，不按单次高值改 1M。
- **修正事实边界**：>200k 并非必然 408；6 个明确模型约 700k 完整返回。`max_tokens` 只有
  openPangu / GLM-5.3-Flash 在小值对照中精确生效，其余 6 个模型有超限响应。131,072 仍是此前提供的
  触顶证据，本机长输出未触顶，不写成统一已实测硬上限。
- 仅文档、注释与测试描述更新，包版本和行为未变。

- **性能**：旧 api 账号的本机身份读取加成功/负缓存（成功 5 分钟、失败 30 秒）；MachineGuid、AES key
  与 keyring 失败路径也做负缓存；`usage` 的 billing 与 ledger 改为并发（卡片延迟从 sum 变 max）；
  请求体在无需改写时复用宿主原始字符串，省一次 parse→stringify 往返。
- **401 只读一次本机凭据**：`fresherCredential` 的第一次读取同时承担可用性判断，去掉冗余的
  `clientAvailable` + 二次读取；补单测覆盖「同 uid 且票更新才重试」。
- **死代码 / 去重**：新增 `src/identity.mjs` 收敛 uid / credential / deviceId 取值；
  `credentialExpiryMs`、`validTimeSecOf`、`upstreamMessageOf`、`credentialHeaders`、`networkError`
  统一多处重复逻辑；删除不可达分支与空规则扫描残留。
- **文档收敛**：厂商事实只留在 `docs/api-map.md`，错误语义只留在 `docs/ERROR-CODES.md`；
  README / AGENTS / contract-alignment 改为摘要 + 链接，删掉重复的 200k / 131072 / 408 / 点数账本 /
  写回 / 平台表。修正「max_tokens 被网关忽略」为 per-model；并发 options 写明 1–1000、>1000 夹到
  1000、其余非法值回退 64；408 统一写成「4 次尝试（首试 + 3 次重试）」。
- **测试去重**：contract 的 limit 断言改为与静态表比对（不再重复字面量）；浏览器 URL 细节留在
  callback；合并 usage 浮点/钱包、client-store 打码、auth 空导入、models 双形状的重复块；新增
  「流中 SSE error → 错误帧后关闭、不补 `[DONE]`」。

## 0.2.2 — 2026-11-22

- **模型 context 统一改成 200,000**：官方客户端自己的上下文压缩预算（三个压缩器都在
  `trigger_token_threshold: 200000` 触发），也是插件这条 HTTP SSE 路径的安全服务上限，
  **不是 models.dev 的 1M 模型家族窗口**。插件不压缩、不改写 `messages`，>200k 的 prompt 会撞上
  「首字节前」deadline（~55s，HTTP 408）。848,722 之类的单发 PASS 只作背景证据，不再作为对外 limit。
  output 仍一律 **131,072**（网关硬上限）。
- **HTTP 408 重试 4 次（总尝试）**：与客户端 `LLMRetryRail` 对齐。只在向调用方写任何字节之前重试；
  每次 408 后按 400/800/1600ms 退避，调用方取消立即停；200 流开始后与其它状态码都不重试。
  末次仍 408 → **504 `upstream_timeout`**（R8：超时不落 502/404），message 保留厂商原文
  `Request Timeout.` 并带「已重试 3 次」。401 同账号换票重试一次保持不变。
- 文档/测试同步：README 模型表统一 200,000；AGENTS、api-map、contract-alignment 补
  `client-transport.md` 的结论（同一路径、200k 压缩预算、55s 首字节前 deadline、重试、408→504）。

## 0.2.1 — 2026-11-22

- **模型 context 改成实测的网关可用上限**（不再是 models.dev 规格）：Auto-Model 524,288；
  DeepSeek-V4-Flash 344,064；DeepSeek-V4.1-Flash 848,000；openPangu-2.1-Pro 500,000；
  GLM-5.3 360,448；GLM-5.3-Flash 779,000；MiniMax M3.1 Flash 851,968；Kimi K3.1 Pro 851,968。
  本机 PASS 的三条取最大 PASS 向下取整；其余四条是用户实测、本机撞上 ~55s 的 408 未复现。
- **output 一律 131,072 = 网关硬上限**：用户提供直接证据（`completion_tokens=131072`、
  `finish_reason=length`）；本机长输出测试按指示中止，标「用户实测 / 本机未复现」。
- **`reasoning_effort` 确认被网关忽略**：absent / none / low / medium / high / max 18/18 HTTP 200，
  reasoning_tokens 无单调趋势，`none` 也没关掉思考 → 插件不声明 `variants`（没有思考档位）。
- **MiniMax_M3.1_Flash 改 `reasoning:false`**：`/v1/models` 里那组 low/medium/high/xhigh/max 是 host
  按 models.dev 同名 id 借来的假档位；false 只压广告，不关思考，`reasoning_content` 照常显示。
- **usage 保留 `completion_tokens_details.reasoning_tokens`**：`normalizeUsage` 之前只留
  `cached_tokens`，宿主看不到思考用量；流式尾帧与非流式聚合同步生效。

## 0.2.0 — 2026-11-22

- **登录方式改成恰好两条**：`从浏览器登录`（华为 OAuth + PKCE，本机 17355 回调；端口被占用时
  粘贴回调链接）与 `从本地导入`（读客户端安全存储）。删除旧「粘贴 businessCredential」——
  它没有 uid / deviceId，网关必然 401。
- **跨平台本机导入**：Windows（注册表 + DPAPI，实测）、macOS（Keychain + `v10` AES-128-CBC）、
  Linux（libsecret + `v11` AES-128-CBC）都读写客户端同格式的安全存储；macOS / Linux 只有合成密文
  单测，未真机验证。续期写回仍是唯一写入。
- **每账号并发默认 64**：2026-11-22 本机单账号 `Auto-Model` 阶梯实测（2→64 每级全绿）的安全值，
  不是厂商承诺；`options.maxConcurrency`（1–1000）可覆盖。
- **模型元数据 per-model**：context / max output 取自 models.dev 聚合（不是网关字段）；图片能力按
  实网探测逐条写（只有 4 个模型真看到图，不按家族推断）。
  > 注：context / output 的来源已被 **0.2.1 / 0.2.2 取代**（context 200,000、output 131,072，
  > 均不再来自 models.dev）。
- **401 重取本机凭据加 uid 一致性校验**：只有 `local.uid === auth.uid` 才采纳新票，避免客户端切号 /
  注册表不同步时串号。
- **死代码清理**：删除空规则集的错误码扫描器、独立 UA 扫描器、未使用的解析/兼容分支；
  `check.mjs` 收敛为单一只查本仓库的静态检查（0 警告）。

## 0.1.2 — 2026-11-22

- **卡片图标换成客户端自己的真图标**：`magpie.icon` / `auth.icon` / `registry-entry.json.icon`
  三处同一份 `data:image/png;base64,…`（安装包 RT_ICON，256×256），不再用插件自绘的 SVG。
- **供应商显示名改为 `小艺Work`**：客户端窗口标题 / VersionInfo / 安装项 DisplayName 都是它；
  `XiaoyiWork` 只是 npm slug 与安装路径。
- **账号名取客户端展示名**：`displayName`（华为已打码）→ `nickname` → `小艺Work <uid 后 4 位>`；
  上游漏了打码时插件再打一次。`uid` / access / refresh / expires / metadata 语义不变。
- **点数卡片改成真实进度条**：余额取 `privilege/query`，本期发放额取 `order/operate`
  （`AI_POINT_DETAIL_QUERY`，**不带 `mediaIds`**，带上会 `total:0/records:null`）。有发放记录时
  显示 `已用 0 / 200 点数`；没有账本或查询失败时退回钱包型余额窗口。有窗口时不发顶层 `balance`。
  插件直连网关**不扣厂商点数**：厂商只在客户端 `task/status/update` 的 `FINISH` 阶段扣点，
  这条进度条反映账号账单，不随 magpie 调用变化。

## 0.1.1 — 2026-11-22

- **额度卡片改为只显示「剩余点数」**（`余额 200 点` + 套餐名），不再输出窗口 / 百分比 / 重置时间：
  厂商只给剩余点数，画进度条或「已用 %」都是编的。显示层简化，不影响模型、聊天、续期与错误语义。

## 0.1.0 — 2026-11-22

首个版本。基于「小艺Work」桌面端 0.7.7（Electron 44.7.0）的逆向结果。这一版给用户的是：

- **逆向桌面端自己的未公开网关**：把客户端背后的华为 HAG 模型网关
  （`hag-drcn.op.dbankcloud.com` 的 `/celia/v1/sse-api`）接进 magpie，而不是另找一个公开 API。
- **复用本机登录**：从本机已登录的小艺Work 客户端只读地读凭据（safeStorage v10 + DPAPI），
  不弹扫码、不申请 API key；导入时用一次 4 秒目录查询确认凭据还活着。
- **OpenAI 兼容的 `/v1/chat/completions`**：把厂商 SSE 翻译成标准 OpenAI chunk
  （`delta.content` / `delta.reasoning_content` / `tool_calls` / 累积 usage），补 `[DONE]`；
  厂商没有非流式端点，`stream:false` 由插件聚合整条流成一条 `chat.completion`。
- **模型列表**：8 条静态表（未登录也有内容），`Auto-Model` + DeepSeek / 盘古 / GLM / MiniMax / Kimi；
  实测 `gray` 只是客户端 UI 的会员引导，网关并不拦，所以全部提供。
- **额度卡片**：钱包型点数窗口（免费档实测 200 点 / 小艺体验版）；不硬凑总量或百分比。
- **续期**：走客户端同一条 `refresh-token` → `business-credential/create` 链。厂商在签发新票后
  立即吊销旧票（实测），所以插件把新票按客户端同格式写回 `business-credential` 一个键；写回失败时
  插件仍用新票工作，但客户端可能需要重新登录。
- **错误如实**：冻结错误码词表 + 状态映射（401 永久失效只报 `signIn:"expired"`），上游原文保留；
  出站 UA 是官方客户端形态，不写 `magpie/`、`node`。

已知限制（当时写入 README）：无 vision（图片字段被接受但不进模型）、无签到、网关忽略 `max_tokens`、
模型上下文/输出上限是插件估计、客户端闲置超过约 8 天凭据双过期后需要重新登录再导入。

> 注：其中「无 vision / 网关忽略 `max_tokens` / 上限是估计」已被 **0.2.1 / 0.2.2 取代**——图片能力
> 逐模型实测（4 个模型收图），`max_tokens` 是 per-model 行为，context / output 已有明确依据并固定为
> 200,000 / 131,072。