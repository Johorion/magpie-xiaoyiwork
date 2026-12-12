# 与 magpie 插件契约的逐项对齐

> 核对对象：本机 **magpie 0.1.4656** 的内嵌插件契约（由 `xiaoyiwork-reverse/findings/plugin-spec.md`
> 从宿主二进制提取并与 0.1.4445 逐段比对；钩子集合无破坏性变化，唯一新增字段是 `auth.usage` 窗口上的
> `credits` 布尔值）。方法：只做**静态契约核对**——逐条读 `index.mjs` 与 `src/`，不改宿主、不联网、不碰凭据。
> 出处约定：下表 `§x.y` 均指 `plugin-spec.md` 的章节；厂商侧细节与证据见 [api-map.md](./api-map.md)，
> 错误语义见 [ERROR-CODES.md](./ERROR-CODES.md)。

---

## 一、入口、导出与包元数据

| 契约点 | 契约原状（出处） | 本插件做法 | 为什么 |
|---|---|---|---|
| 入口解析 + 单函数导出 | `entries()` 依次尝试 `exports["./server"]` → `main` → `exports["."]` → 目录 `index.*`；每个函数导出都是一个插件（§1.3/§1.4） | `main` / `exports` 都指向 `index.mjs`；只导出 `XiaoyiWorkPlugin`（工厂）与 `_internal`（冻结对象） | 多导出一个 helper 会让宿主当第二个插件加载 |
| `_internal` 形状 | 必须是对象、不能带 `server` 键（§1.4） | `Object.freeze({ withLocalIdentity, localIdentityCache })`（测试缝：清缓存 / 换时钟 / 注入）；helper 全在 `src/` | 冻结只读；`servers()` 不会误收 |
| 工厂签名 / 并发 | `async (_ctx = {}, options = {}) => ({...})`；`options` 是 JSON（§1.4） | 默认 `auth.maxConcurrency = 16`（阶梯实测前一档）；`options.maxConcurrency` 为 1–1000 的整数时覆盖，>1000 夹到 1000，其余非法值回退 16 | 宿主不保证传参；默认值从 `package.json` 同源读取 |
| `package.json.name` / `files` | name 必须是 npm slug；files 影响 npm 打包面（§1.2） | `magpie-xiaoyiwork`；已包含 `index.mjs` / `src` / `scripts` / `README` / `AGENTS` / `CHANGELOG` / `LICENSE` / `NOTICE` / `registry-entry.json` | 路径安装不看 files，npm/git 安装靠它 |
| `magpie.icon` | `iconOf` 只认 `https://` 或 `data:image/`，长度 ≤ `3 << 19`（§1.2） | 客户端 RT_ICON 256×256 的 `data:image/png;base64,…`，与 `auth.icon`、`registry-entry.json.icon` 逐字相同 | 宿主读 `auth.icon`，再回退 `package.json`；registry 图标只是市场条目约定 |
| `magpie.name` / `maxConcurrency` | 0.1.4656 的 `magpie` 段只读 `icon` / `maxConcurrency` / `maxAccounts`（§1.2、§9 #3/#13） | `"name": "小艺Work"`（与 `PROVIDER_NAME` 一致）但文档不依赖；`maxConcurrency: 16`（2026-11-22 阶梯实测，N=32 起 p95 翻倍，按规则取前一档） | 用户改 provider 设置或插件 options 时行为可预期 |
| `registry-entry.json` | 宿主**完全不读**，只用于提交 registry（§1.5、§9 #14） | 已写 `package` / `name` / `providers` / `summary` / `icon` | 写错不会让插件坏，但 registry 条目要能看 |

## 二、`config(cfg)`

| 契约点 | 契约原状（出处） | 本插件做法 | 为什么 |
|---|---|---|---|
| 不能“已有就 return” | 跑 `config` 前，宿主把 `cfg.provider[<id>]` 换成用户自己那份（没有就删），再调钩子（§2.1） | `cfg.provider ??= {}`；逐字段 `??=` 补齐 `name` / `npm` / `api` / `searches` / `website` | 看到的“已有”几乎总是用户那份，可能只有 `name`；return 会让 provider 永远缺字段 |
| 模型目录来源 | `models` 由 `provider.models` 每账号返回；`config` 不写目录（§2.1） | `config` 不写 `models`；目录由 `provider.models` 运行时拉取（10 分钟缓存），失败抛错 | 目录会变（2026-12-09 已从 8 条变 10 条），静态表必然过期 |
| 用户条目优先 | 用户写的 `models` 原样保留（§2.1） | `config` 只透传 `own.models`，不合并静态表 | 用户对单条模型的覆盖不被插件改写 |
| `searches` / `npm` / `api` | `searches:true` = 上游自己会联网检索；`npm` 选 SDK，`api` 是默认 base（§2.1） | `searches:false`；`@ai-sdk/openai-compatible` + `…/celia/v1/sse-api` | 网关不代做联网检索；它是 OpenAI 兼容 chat/completions，只有 SSE |

## 三、`auth.methods`（登录）

| 契约点 | 契约原状（出处） | 本插件做法 | 为什么 |
|---|---|---|---|
| 必须是静态数组 | 宿主 `methods(auth)` 直接 `.map()`（§2.2） | 字面量数组，恰好两个：`从浏览器登录`（oauth + PKCE）与 `从本地导入`（api + keyless） | 不能在工厂里按条件拼函数 |
| 方法只读字段 | 只读 `type` / `label` / `labels` / `keyless` / `keyAsked` / `placeholder`（§2.2） | 浏览器登录：`type:"oauth"` + `authorize` + `callback`；本地导入：`type:"api"` + `keyless:true` + `authorize`；都不写 `placeholder` | `keyless` 只在 `api` + `authorize` 同时成立时被保留 |
| `api + keyless + authorize` | 宿主不问 key，直接调 `authorize(inputs ?? {}, {signal})`；结果走 `save()`（§2.2） | `authorize()` 读本机安全存储，并做一次 **4 秒超时目录查询**：401/403 → `{type:"failed",error}`，离线/5xx/超时放行（`src/auth.mjs#importFromClient`） | 用户不需要输入 key；已作废的票重新导入没有意义，网络抖动不该挡住有效登录 |
| `oauth + authorize + callback` | `authorize()` 立即返回描述对象；等待与换票在 `callback()`（§2.2） | `authorize()` 生成 PKCE + 绑 17355 + 开浏览器后立即返回；`callback()` 等 code、换票、铸凭据、写回 | 浏览器流程不能阻塞 `authorize`；端口被客户端占用时切 `method:"code"`（粘贴回调链接） |
| `terminalInfo` 形状 | 契约不规定请求体；厂商要求 `phoneType` 必填，缺了 400（`host-install.md §6`） | `fetchRemoteModels` 带齐 13 个字段；`phoneType = sha256hex(SystemProductName)[:32]`；读不到型号时省略，存活检查按非 401/403 放行 | 少了 `phoneType` 存活检查会被 400 拒绝，凭据是否有效就无法判断 |
| `authorize` 不阻塞 / 失败说原因 | 必须立刻返回；允许 `{type:"failed", error}`，宿主截断 500 字（§2.2） | 浏览器登录只绑端口 + 开浏览器；本地读取通常亚秒级；`importFromClient()` 抛错时 `authorize` 捕获并返回 failed | 不双向死锁；界面显示干净原因，不是堆栈 |
| OAuth 成功形状 | `keptAs()`：有 `refresh` 或 `key` 就保留；只有 `access` 会补 `refresh:""`（§2.2） | 导入返回 `{type:"success", access, refresh, expires, accountId, uid, metadata}` | 存成 oauth 账号后 `auth.refresh` 才能滚动续期 |
| `expires` 单位 | 必须是**毫秒**；`0`/缺省 = 永不主动续期（§2.2） | `validTimeSec * 1000`；缺失时 `importFromClient` 用 `createdAt + 7 天` 兜底（`src/auth.mjs`） | 毫秒是宿主 `renewAt` 的唯一判据 |
| `accountId` / `uid` | `accountId` 是人看的名字；给数字/URN 会让同账号比较失配（§3.2、§7.4） | `accountId = displayName → nickname → "小艺Work " + uid 后 4 位`；未打码数字再打星；`uid` 放完整 uid | 与客户端账号页一致；卡片可读且不泄露原始手机号 |
| 两条登录方式 / `labels` | 宿主不限制 methods 数量；`labels` 是 `{en, zh}`，最多 16 种（§2.2） | 已删除旧“粘贴 businessCredential”方法；两个方法都有 `label` + `labels.en` | 粘贴方法没有 uid / deviceId，网关必然 401；少一条会骗人的兜底 |

## 四、`auth.refresh(auth, provider)`

| 契约点 | 契约原状（出处） | 本插件做法 | 为什么 |
|---|---|---|---|
| 返回“覆盖字段” | 宿主把返回值合并到旧账号（§2.3） | 返回 `{access, refresh, expires, metadata}`（`src/auth.mjs#refreshAccount`） | 旧账号的 `uid` / `accountId` 由宿主保留 |
| 返回 `undefined` | 表示“这次没续上”，宿主按 30s → 30min 退避（§2.3） | 只有 `auth` 不是对象时返回 `undefined`；其余失败抛错 | 正常失败要有原因，不能静默当“没续上” |
| 普通错误 vs 永久失效 | `err.signIn === "expired"` = 永久失效（§2.3） | 凭据已过期 / 缺 uid / 缺 RT / `refresh-token` 或 `create` 被 401/403 → `signIn:"expired"`；网络错误 / 5xx → 普通错误 | 服务端续期即吊销旧票；网络问题才值得退避重试 |
| 续期写回 | 宿主不要求写客户端存储（§2.3） | 成功后按客户端同格式写回 `business-credential` 一个键；写回失败仍用新票 | 不写回的话客户端在华为 AT 过期后只能重新登录 |
| 何时续期 | `renewAt`：`Number.isFinite(exp) && exp > 0 ? exp - lead : 0`（§2.3） | 两条新登录方式必有 `expires`；只有历史遗留的 api 账号 `expires=0`（旧粘贴方式已删除），宿主不主动续，靠 401 兜底 | 0 是“没有到期时间”，不是“已过期” |
| `refreshLead` / 顺序 | `leadOf` 夹在 `0 … 24h`（§2.2）；契约只定宿主行为 | `refreshLead = 24h`；①已过期 → 直接 expired；②本机 `createdAt` 更新 → 零网络采纳；③`refresh-token` → `create`；④/⑤ 401/403 → 再读一次注册表，仍无新票才 expired | 约 8 天窗口内续期；绝不先删后换；网络/5xx 才是普通错误 |
| 后台保活 | `keepAlive:false` 才关闭；否则宿主在后台按到期续（§2.2/§2.3） | `keepAlive:true`；插件自己不写 `setInterval` | 8 天窗口需要宿主在到期前主动续；插件定时器跨重启会丢 |

## 五、`auth.loader(getAuth, provider)`

| 契约点 | 契约原状（出处） | 本插件做法 | 为什么 |
|---|---|---|---|
| 只认四个字段 | 只取 `baseURL` / `apiKey` / `headers` / `fetch`（§2.4） | `{baseURL: API_BASE, apiKey: "", headers: {"user-agent": USER_AGENT}, fetch}` | 多余字段宿主不看 |
| 每账号只跑一次 / `apiKey` | 结果缓存在 `loaders`；`sdkHeaders` 给 OpenAI 兼容加 `Bearer`（§2.4） | `fetch` 内每请求 `await getAuth()` 现取；`apiKey: ""`，鉴权头手动设为 `businessCredential` | 凭据会轮换；厂商头不是 `Authorization`，也不带 `Bearer` |
| 头注入顺序 | `sdkHeaders` → `o.headers` → 宿主请求头 → `chat.headers`，后者覆盖前者（§2.4） | 不实现 `chat.headers`；出站用 `authHeaders()` 新建 `Headers` 显式 `set` | 保证不把 `magpie/<version>` 或空 Bearer 带上游 |
| `fetch` 不吞流 | 把 `Response` 原样交回，SSE 由宿主透传（§2.4） | 读上游、翻译成标准 OpenAI SSE，返回**新的** `Response`（`src/gateway.mjs#translateStream`） | 厂商 SSE 是非标准键名，必须翻译；新流不等于吞掉宿主的流 |
| 首帧窥探 | 流一旦 200 就改不了状态码（§4.5） | 先读第一帧：`data.error` 只回一个错误帧并关闭，绝不先吐正常 chunk | 业务错误是 HTTP 200 + 首帧 error（api-map §3.2） |
| usage 详情 | 标准 usage 可带 `prompt_tokens_details` / `completion_tokens_details` | `normalizeUsage` 保留 `cached_tokens` 与 `reasoning_tokens`（上游没给不造字段）；流式尾帧与非流式聚合共用 | 宿主据此显示缓存与思考用量 |
| 路径白名单 | loader 的 `fetch` 是唯一接管点（§2.0/§2.4） | `GET …/models` 本地回答；`POST …/chat/completions` 转发；其余 501 `not_implemented` | 宿主可能探 `/models`；embeddings 等厂商没有，不能落 404 |
| 401 重试一次 | 契约不规定；允许“还没发任何字节时同一条上游 run 重试一次”（§4.5） | 401 时先读错误体；只有本机注册表同 uid 且 `credentialCreatedAt` 更新才换票重试一次，否则原样回 401 + 厂商原文 | 不拿同一张废票反复打网关；也不丢 401 的 `authFailed` 原文（R7） |
| 408 重试 | 契约允许写任何字节前重试；官方客户端 `LLMRetryRail` 整轮重试 4 次（`client-transport.md §5`） | 上游 408 共 **4 次尝试（首试 + 3 次重试）**，退避 400/800/1600ms，取消立即停；末次 → 504 `upstream_timeout` 并保留原文；200 流开始后与其它状态码不重试 | 408 是首字节前 deadline（~55s），不是本轮失败；前缀缓存常让重试很快通过 |
| 超时 | 插件自定整轮墙钟（§7.6 的建议） | `CHAT_TIMEOUT_MS = 10 min`，与宿主 `signal` 用 `AbortSignal.any` 合并 | 网关单轮可能跑很久；超时落 504，不落 502 |

## 六、`auth.usage(getAuth, provider, {signal})`

| 契约点 | 契约原状（出处） | 本插件做法 | 为什么 |
|---|---|---|---|
| 第三个参数 | 只有宿主给了 `signal` 才传第三个参数（§2.5） | `async usage(getAuth, _provider, opts = {})`，用 `opts?.signal` 透传给两次 `privilege/query` | 不解构 `{signal}` 会在宿主不传时炸 |
| 顶层 / 窗口 `balance` | 顶层 `balance` **只认字符串**；窗口 `balance` **只认数字**（§2.5、§9 #17/#18） | 有窗口时不发顶层 `balance`；进度条窗口发 `used`/`amount`/`limit`（数字）+ `display`（字符串）；没有分母时发 `{name, balance, unit, balanceText}`，`balanceText` 让宿主原样显示，不加「剩余」前缀（宿主 0.1.6037+） | 没有分母时不伪造总量；`balance` 保留余额语义（排序与停用判断） |
| 进度条分子分母 | `used` / `amount` / `limit` 是数字，`display` 是字符串（§2.5）；`used` 是 0–100 的百分数 | `amount = limit − remaining`，`used = round(amount / limit × 10000) / 100`，`limit = privilegeList[].total|quota`；本账号 `privilegeList` 为空 → 只给余额窗口（`balance: 0`、`balanceText: "0"`） | 分母来自 `privilege/query` 的 `privilegeList[]`，不读点数明细，也不是「总量=剩余」的假分母；`used` 发绝对值会让宿主把进度条画到 20000% |
| `used: null` / `windows: []` | 缺 `used` 不是 0；空数组合法（§2.5、§9 #1） | 进度条窗口显式给 `used`（可以是真实的 0）；降级窗口不给；只有错误卡片才是 `[]` | 0 是真实的 0%，不是「没说」 |
| 上游没说余额 | 不要报 0；给 `aside` 或 `error`（§2.5） | 拿不到就 `usageError(message)` → `{error, windows: []}` | “不知道”不是“余额是 0” |
| 401 / 403 的区分 | 契约只定义 `signIn` 取值，不规定何时标账号 | billing 401 先采纳本机「同 uid 且更新」的票重试一次（与聊天路径同策略）；`http.mjs` 把 401/403 的原始状态保留在 `upstreamStatus` 上，403 视为权益/权限 → `usageError`（不写 `signIn`） | 客户端刚换票时不该把账号标成待登录；权益 403 换票也救不回来 |
| `signIn` / 时间 / 多窗口 | 只认 `expired` / `kept` / `renewed`；`when()` 只收 ISO / 秒 / 毫秒；可以多窗口（§2.5） | `usageError` 只透传三个值；**不产出任何时间字段**；只发一条「点数」窗口 | `expireTime` / `有效期至` 都不是额度重置时刻；拆套餐只会暗示第二份额度 |
| 旧套餐查询失败 | 契约不要求额度查询附带总量 | `fetchQuota` 并行两次：`agentId=1` 必跑，平台 `agentId` 失败只丢总量，余额卡片照常返回 | 总量是补充信息，不能拖垮余额卡 |

## 七、`provider.models` 与模型条目

| 契约点 | 契约原状（出处） | 本插件做法 | 为什么 |
|---|---|---|---|
| 每账号一次 / 不返回空表 | 每账号调一次，返回 `{[modelId]: Model}`；失败应抛错或回退（§2.7） | 每账号调目录接口，返回 10 分钟缓存的表；目录为空或接口失败抛错 | `gray` 不是门控；目录是唯一事实来源 |
| Model 形状 | 返回值原样当 OpenCode Model 用；要写 `api` / `capabilities` / `cost` / `limit` / `status`（§2.7/§2.11） | 每条都有 `api:{id,url,npm}`、`capabilities.*`、`cost`、`limit`、`status:"active"` | 缺 `api` 会让 SDK/协议解析退化；缺 `capabilities` 能力静默为假 |
| 两套形状 / 思考档位 | `config` 路径读顶层 `reasoning`/`attachment`/`tool_call`/`modalities`；`provider.models` 路径读 `capabilities.*`；宿主会按 models.dev 同名 id 借档位（§2.11、§9 #12） | 两套同时写；所有思考模型 `reasoning:true`；只有 DeepSeek-V4.1 声明 `none`/`high` 两档 `variants`，其余不声明 | 能力位按官网；只有网关实测有效的 `thinking.type` 才暴露开关，避免假旋钮。**档位名必须落在宿主词表 `none\|min\|minimal\|low\|medium\|high\|xhigh\|max\|fast\|priority` 内**——写 off/on 会被宿主静默丢弃（api-map §2.1 修正节） |
| 五个模态键 | `capabilities.input` / `output` 的 `text/image/audio/video/pdf` 必须显式布尔（§2.11） | 十个键全给；`image` = 目录 `input` 声明或实网探测（5 个为 true）；audio/video/pdf 全 false | 省略会让宿主拿 models.dev 同名模型投票误判 |
| key = 上游 id | `info()` 用 `m.id ?? was?.api.id ?? key`；**没有 `apiId`**（§2.11、§9 #2/#16） | key 与 `id` 都是上游 `modelValue`，不写 `apiId` | `apiId` 是死字段；key 不是上游 id 会让请求打错模型 |
| `limit` | 拿不到就写保守估计并注明来源（§2.11） | context 按官网目标与本机实测交集；output 按官网规格；逐模型见 api-map §0.1 | 厂商目录没有 context/output 字段；上限由 token 数决定（不是 body 字节数，见 api-map §0.1 修正节），不能直接写厂商窗口 |
| `rate` / `cost` / `free` / `status` | `rateOf` 认数字或 `"x0.5"`；拿不到美元价就全 0；只有厂商明确 0 才写 `free`（§2.11） | `rate` 解析 `aiPointConsumptionRatio`（`0.8`/`1`/`5`/`8`/`13`）；没有该字段就不写 `rate`；`cost` 全 0；不写 `free`；全部 `active` | 上游按点数结算；免费额度是账号级 freePoints |
| 别名 / `given.models` | 没有别名钩子；宿主传的是 JSON 副本，只有返回同一引用才算“回退”（§2.7/§2.11） | `resolveModelId()` 收上游 id / 显示名 / `auto`，认不出原样返回；忽略 `given`，每次新建对象 | 网关对未知 model 也 200，插件不该假装认识或悄悄改写 |

## 八、错误码与状态码

| 契约点 | 本插件做法 |
|---|---|
| 三件套 + 词表 | 每条错误都有 HTTP status / `code` / `message`；`code` 只取冻结的 13 个值；`message` 保留上游原文（`src/errors.mjs`） |
| 404 / 402 / 401 | 404 只给「模型不存在」（路径 404 → 502）；聊天 403 / 权益帧 → 402；`authFailed` → 401 `session_expired` + `x-magpie-sign-in: expired`；非登录 401 带 `kept` |
| 5xx / 408 / SSE | 未知错误帧 → 502；上游 5xx / 空响应 → 503；408（4 次尝试后）/ 整轮超时 / 截断 → 504；SSE 错误帧同时带 `code` + `status`，发完 `close()` |

完整状态表、R1–R8 与「流式通道特殊规则」见 [ERROR-CODES.md](./ERROR-CODES.md)。

## 九、明确不实现的钩子

不实现 `chat.headers`（没有头要加）、`auth.checkin`（厂商没有签到）、`auth.calls` / `auth.import` /
`auth.cli` / `tool` / `search`（不是 provider 职责）；不声明 `auth.rotating`（RT 是否一次性未实测）与
`auth.single`（多账号是合理用法）。理由与厂商证据见 api-map §4。

## 十、安装、落盘与标题

| 契约点 | 契约原状（出处） | 本插件做法 | 为什么 |
|---|---|---|---|
| 路径安装 vs npm/git | 路径 spec 原地加载；npm/git 装到 `node_modules/<pkg>`，改源码不生效（§8.3） | 开发期用路径安装；用户按 README 用 git 安装，发布前 bump version | 两个安装形态行为不同 |
| 卡片标题 | `plugin.Name()`：路径安装 → 路径；git → `dependencies` 键名；npm → 包名（§3.1、§9 #3） | 不承诺“卡片叫小艺Work” | `package.json.magpie.name` 不参与标题 |
| 凭据落盘 / 插件缓存 | 宿主写 `plugin-auth.json`；不把 token 写进插件缓存（§3.2、§5.6） | token 只交给宿主账号槽；续期成功只写回客户端 `business-credential`；只有内存里的 AES key / MachineGuid 缓存 | 账号文件归宿主；减少泄露面 |
| 出站 UA / 自检 | 每个打上游的 fetch 显式带官方 UA（§5.5）；`smoke` + `node --test` + `check` 可离线跑（§5.1/§5.2/§10） | `src/http.mjs` 与 `src/gateway.mjs` 显式 `user-agent: USER_AGENT`；三个命令都在 | 不让宿主 UA 透传；测试不需要客户端/账号 |

## 十一、仍未验证

| 项 | 状态 | 处理 |
|---|---|---|
| 上游是否校验 `User-Agent` / TLS 指纹 | **未实测**（findings 没有抓到客户端 UA 原文） | 按官方客户端形态发 UA；文档不把“会被 403”写成事实 |
| `x-hag-trace-id` 是否参与风控 | **推断**（任意字符串可过，只能说明不校验格式） | 按客户端形态生成 32 hex；不声称语义 |
| RT 的 TTL / 是否轮换 | **未知**（客户端不解析刷新响应里的 `refresh_token`；续期后 RT 长度不变） | 沿用旧 RT；`refresh-token` 401/403 按永久失效处理 |