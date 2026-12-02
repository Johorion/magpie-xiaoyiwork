# AGENTS.md — magpie-XiaoyiWork

## 这个仓库在干什么

把「小艺Work」桌面端（Electron 44.7.0，客户端 0.7.7）背后的华为 HAG 模型网关接进 magpie。
只有一个 provider：`xiaoyiwork`。`index.mjs` 只做装配（`config` / `auth` / `provider`），实现全在
`src/`。当前版本 0.2.8。登录方式恰好两条：`从浏览器登录`（华为 OAuth + PKCE）与
`从本地导入`（只读客户端安全存储）。

## 事实边界（改之前先看这一段）

**别把插件常量写成厂商限制。** 端点、请求头、请求/响应形状、平台存储细节与全部证据只在
[docs/api-map.md](./docs/api-map.md)（唯一长文事实源）；本表只保留改代码会直接踩到的结论。

| 结论 | 可信度 | 来源 |
|---|---|---|
| 网关 origin = `https://hag-drcn.op.dbankcloud.com`，模型 base = `/celia/v1/sse-api` | 实测 | api-map §0；live probe #2/#18 |
| 聊天头：`businessCredential`（原样，无 Bearer）+ `x-uid` + `x-device-id` + `x-request-from: xiaoyiWork`；`x-businessId` 可选；不发 `x-prd-pkg-name` | 实测 | api-map §1 |
| SSE 帧 = `id: <n>` + `data: <单行 JSON>` + `\n\n`；**没有 `[DONE]`**，结束 = chunked EOF；`stream:true` 用 `delta.reasoning_content`/`delta.content`，`stream:false` 用 `message.*_token_text` | 实测 | api-map §3.1 |
| `usage` 每帧都有且是累积值，末帧才是总量；上游给了 `completion_tokens_details.reasoning_tokens` 才保留，不补假 0 | 实测 | api-map §3.1；`src/gateway.mjs#normalizeUsage` |
| 业务错误常是 HTTP 200 + `data: {"error":{...}}`，首帧就可能出现 | 实测 | api-map §3.2 |
| `max_tokens` **per-model**：openPangu / GLM-5.3-Flash 请求 48 精确截断；Auto / 两个 DeepSeek / GLM-5.3 / MiniMax / Kimi 均有超过 48 的完整响应 | 实测（8 个模型） | api-map §2.1；capabilities-20261123 §4 |
| **output 按官网对齐**：DeepSeek-V4-Flash/V4.1 393216、GLM 两个 131072、MiniMax 524288、Kimi 1048576；Auto/Pangu 131072。本机只验证参数被接受，未跑到上限 | **官网规格 / 本机未触顶** | api-map §0.1；capabilities-20261123 §4/§5.1 |
| **context 按官网目标 + 本机实测稳定值**：DeepSeek-V4.1 **1,000,000**（实测稳定到 1,028,169）；DeepSeek-V4-Flash/Pangu/GLM 500,000；GLM-Flash/Kimi 700,000；MiniMax 900,000；Auto 200,000。官网 1M 的模型中，多数的 1M 请求会撞 55s 预填或 11115 | 官网 + 实测 | api-map §0.1；capabilities-20261123 §3/§5.1 |
| **HTTP 408 是上游「首字节前」deadline**（实测 55.2–57.6s，median 55.7s），不是整轮时长上限：51s / 1,106 帧的流正常完成 | 实测 + 推断 | api-map §0.2/§3.2 |
| **思考开关按官网 + 网关实测**：只有 DeepSeek-V4.1 的 `thinking.disabled` 能把 reasoning 降到 0，声明 `none`/`high` 两档；V4-Flash 无可复现效果，GLM/MiniMax/Kimi 强制思考且 effort 无效，Pangu 无 2.1 官网 → 都不声明开关 | 官网 + 实测 | api-map §2.1；capabilities-20261123 §2/§5.1 |
| **`variants` 的档位名必须落在宿主词表内**：宿主 0.1.4737 只认 `none\|min\|minimal\|low\|medium\|high\|xhigh\|max\|fast\|priority`。写 `off`/`on` 时宿主照样回 `reasoning_levels:["off","on"]`（看着成了），但 effort 根本不下发 → UI 档位点了没反应。实测：宿主发 `off` → reasoning 108/105/91；插件直连发 `none` → 0/0/0 | 实测（2026-11-24） | models.mjs#THINK_OFF_ON；api-map §2.1 |
| **context 上限由 token 数决定，不是 body 字节数**：旧结论「约 5.12 MB body 门槛」实测**不成立** —— 4.10 MB 英文散文（833,876 prompt tokens）正常 200 完整回答；同为 3.80 MB，散文 772,644 token 通过、单字母串（~1.5M token）回 `server inner`。DeepSeek-V4.1 实测稳定到 1,028,169，失败自 ~1.05M 起，故写 1,000,000 | 实测（2026-11-24 双因素） | models.mjs 文件头；api-map §0.1 |
| **超限失败形态是 HTTP 200 + 首帧 `{"error":{"type":"upstream_error",…"server inner"}}`**，**不是 408**；408 只在首字节前 deadline（~55s）出现。普通英文实测约 4.89 B/token（200KB→40,945、1MB→214,519） | 实测（2026-11-24） | models.mjs 文件头；api-map §3.2 |
| 续期 = `refresh-token` → `create`；**成功会立即作废旧 businessCredential**；被作废的票不能自救，过期票不能刷新 | 吊销实测 / 过期推断 | api-map §2.2–§2.3 |
| **图片能力来自实网探测**：只有 DeepSeek_V4.1_Flash_VE / GLM_5.3_FLASH_VE / MiniMax_M3.1_Flash / Kimi_K3.1_Pro_VE 真看到图 | 实测 | api-map §0.1/§4 |
| 额度接口只给剩余点数；明细 `order/operate` **不能带 `mediaIds`**；已用 = 本期发放 − 余额；插件直连**不扣点数** | 实测 | api-map §2.5–§2.6/§4 |

平台存储（dataDir / 凭据位置 / 密文 / key 来源 / device id）与 Electron 源码链接见
[docs/api-map.md 附录](./docs/api-map.md#附客户端本地安全存储平台差异不走上游-api)。Windows 本机实测；
macOS / Linux 按 Electron 44.7.0 规范实现，**未真机验证**，只有合成密文的离线单测
（`tests/client-store.test.mjs`）。浏览器登录三平台都可用，不依赖本机客户端。

## 硬规则

- **不打印 secret**：access/refresh token、`businessCredential`、uid、deviceId、回调 `code` 一律 redact，日志与错误 message 都不许出现原文。
- **不静默降级**：拿不到凭据就抛 401 / 明确错误，不拿空 token 打网关；上游没给余额就不报 0；导入失败给可行动提示，不吞异常。
- **续期绝不先删后换**：旧票留到新票成功；成功后按客户端同格式把新票写回 `business-credential` 一处存储。写回失败只降级。
- **续期失败要分清可恢复性**：`refresh-token` / `create` 的 401/403 = 永久失效（`signIn:"expired"`）；网络错误 / 5xx 才是可重试。
- **401 重取本机凭据必须校验 uid**：只有 `local.uid === auth.uid` 且票确实更新才采纳；uid 缺失或不同一律放弃（防切号串号）。
- **只写一个客户端键**：导入阶段只读；续期成功只写回 `business-credential`。存储里是另一个账号的票时拒绝写；其它服务键、`Local State`、其它 userData 文件一律不写。
- **导入必须做存活检查**：4 秒超时目录查询；401/403 判死，离线 / 5xx / 超时放行。
- **目录请求必须带齐 `terminalInfo`**：尤其 `phoneType`（`sha256hex(SystemProductName)` 前 32 字符）；缺了上游直接 400。
- **点数账本查询不带 `mediaIds`**：带上免费额度发放记录会消失（`total:0/records:null`）。
- **额度卡片不编分母 / 不设 `resetsAt`**：有发放记录才画进度条（已用 = 本期发放 − 余额），否则退回钱包型窗口；账本失败只降级。
- **账号名只打码值**：`displayName` → `nickname` → `小艺Work <uid 尾 4 位>`；7 位以上纯数字再打码。
- **模型表永远不能空**：`config` 钩子未登录时也要有内容；`provider.models` 直接返回静态 8 条，不拉远端目录、不按 `gray` 过滤。
- **五个模态键必须显式布尔**：`capabilities.input` / `output` 的 `text/image/audio/video/pdf`；省略 `image` ≠ 不支持图片；顶层与 `capabilities.*` 两套形状都要写。
- **改了代码必须 bump `version`**：否则 npm/git 重装会命中 bun 缓存。
- **并发默认 64（实测值，不是厂商承诺）**：`package.json.magpie.maxConcurrency` 与 `auth.maxConcurrency` 必须一致；
  `options.maxConcurrency` 为 1–1000 的整数时覆盖，>1000 夹到 1000，其余非法值（0 / 负数 / 小数 / 非数字）回退 64。
- **出站 UA 必须是官方客户端形态**：每个打上游的文件显式带 `User-Agent`；绝不写 `magpie-xiaoyiwork/<version>`，
  也绝不让宿主的 `magpie/<version>` 透传。精确 UA 字符串是**未实测的防御性选择**（Chrome 152 / Electron 44.7.0 形态）。
- **错误码用冻结词表**：`sign_in_required` / `session_expired` / `audit_blocked` / `invalid_request` /
  `model_not_found` / `concurrency_conflict` / `insufficient_quota` / `rate_limited` /
  `upstream_unavailable` / `upstream_timeout` / `upstream_error` / `internal_error` / `not_implemented`。
  见 [docs/ERROR-CODES.md](./docs/ERROR-CODES.md)。
- **404 只给“模型不存在”**：路径 404 / 端点不存在一律 502 或 501，不能落 404。
- **context 按实测稳定值、output 按官网、思考开关按实测**：具体值见 `src/models.mjs` / api-map；不要因单次 200 就调高，也不要把官网 1M 当成任意英文 1M 必过。
- **408 只在首字节前重试，共 4 次尝试（首试 + 3 次重试）**：退避 400/800/1600ms，调用方取消立即停；
  末次 408 → 504 `upstream_timeout`（不落 502/404），message 保留厂商原文并带重试次数；200 流开始后与其它状态码都不重试。
- **不写宿主的文件**：`plugin-auth.json` / `plugin-checkin.json` / `plugin-providers.json` / `quotas.json` 都归 magpie；插件只通过返回值交凭据。
- **不注入系统提示词**：网关只做转发，system 由宿主决定；插件只翻译帧，不改 `messages`。
- **只为真实开关声明 `variants`**：只有 DeepSeek-V4.1 有 `none`/`high` 两档（`thinking.type` 实测有效）；其它模型不声明 `variants`。**档位名必须用宿主词表里的词，不能用官网的 off/on**（宿主会静默丢弃，UI 档位点了不生效）。`MiniMax_M3.1_Flash` 不再用 `reasoning:false` 隐藏官方思考能力。
- **不实现没有证据的钩子**：没有签到就不实现 `auth.checkin`，没有头要加就不实现 `chat.headers`；能力位只按实测或保守估计写，并在源码注明是哪一种。
- **`authorize()` 不得阻塞**：本地导入是同步读取；浏览器登录只绑端口 + 开浏览器，等待在 `callback` 里；失败返回 `{type:"failed", error}`。

## 目录

```
index.mjs                钩子装配（config / auth / provider；导出 _internal 给测试）
src/config.mjs           上游事实集中：网关 / 路径 / client_id / 业务标头 / UA / 超时 / 图标
src/models.mjs           8 条上游目录（id/名称/倍率/实测网关上限/图片实测/思考档位开关）
src/identity.mjs         账号快照的身份三件套（uid / credential / deviceId）取值规则
src/http.mjs             POST 封装：UA / 超时 / form / 状态码→错误
src/errors.mjs           错误码冻结词表 + errorBody / SSE 错误出口
src/auth.mjs             导入存活检查 + 网关链滚动续期 + 写回
src/browser-login.mjs    华为 OAuth + PKCE + 17355 回调 / 粘贴回调链接
src/client-store.mjs     三平台安全存储读取 + business-credential 写回 + 机器 ID
src/desktop-api.mjs      create / refresh-token / 模型目录存活检查 / 额度 / 点数明细
src/gateway.mjs          聊天转发 + SSE 翻译 + 401（同账号）重试一次 + 408 共 4 次尝试
src/usage.mjs            点数卡片：账本发放额 → 进度条；无账本 → 钱包窗口
tests/                   callback / contract / loader / models / usage / auth / client-store
scripts/smoke.mjs        一条命令自检：装配 + 模型表 + loader 路由
scripts/check.mjs        仓库一致性检查（包元数据 / 图标 / LICENSE / CHANGELOG / 敏感信息 / usage 反模式）
docs/api-map.md          厂商 API 地图 + 平台存储（唯一长文事实源）
docs/contract-alignment.md  与 magpie 契约的逐项对齐
docs/ERROR-CODES.md      错误码规范（状态映射 / 冻结词表 / 实际执行的规则）
```

## 完成定义

- `node --test tests/*.test.mjs` 全绿（callback / contract / loader / models / usage / auth / client-store）
- `node scripts/smoke.mjs` 绿（一行 JSON：装配 + 8 条模型 + loader 路由）
- `node scripts/check.mjs .` 通过 29 项、失败 0（无警告）
- 新增的每条上游事实都能指出证据（bundle 行 / live probe 编号 / 客户端缓存 / 日志），并写进
  `docs/api-map.md`；拿不到证据的写“推断 / 估计”，不写成事实
- 改了厂商事实同步 `docs/api-map.md`；改了用户可见的安装/模型/限制同步 README
- 真机行为改动（`gray`、续期吊销、写回、导入存活检查、`phoneType`、图标/显示名、点数账本）要能指向
  api-map 里对应的 findings 小节
- macOS / Linux 的本机导入改动至少要过 `tests/client-store.test.mjs`；真机未验证前不许在 README / 文档里
  写成「已支持 / 已实测」
- 宿主安装验证：`magpie plugin add github:Johorion/magpie-xiaoyiwork`
  → `magpie plugin login xiaoyiwork` → 重启宿主 → `/v1/models` 出现 8 条 `xiaoyiwork/*`
  （静态表固定 8 条；测试与 smoke 也按 8 条断言）