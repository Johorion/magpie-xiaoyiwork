# 原生行为对齐（小艺Work 0.7.7 vs 本插件）

| 维度 | 桌面端行为 | 插件行为 | 差距 | 结论 |
|---|---|---|---|---|
| 会话生命周期 | 每个对话一个云端会话，靠 WS 中继 | 每次请求带全量 `messages`，无会话状态 | 无云端会话 | 宿主限制：宿主只给消息数组 |
| 流式中发消息 | 支持中途追加与中断 | 跟随宿主 `signal`，取消即断流 | 无中途追加入口 | 宿主限制 |
| 会话标题 | 客户端生成标题 | 不生成 | 无 | 不适用 |
| 历史与上下文 | 客户端裁剪并发送全量历史 | 原样转发宿主消息，只删 `temperature`/`top_p` | 无 | 已对齐 |
| 附件 | 支持图片与文件 | 图片走 `image_url`；文件被宿主拍平成占位文本 | 文件内容看不到 | 宿主限制（见 skill 1.7） |
| thinking | 展示 `reasoning_content`；DeepSeek-V4.1 有开关 | 透传 `reasoning_content`；`reasoning_effort` → `thinking.type` 只对 `DeepSeek_V4.1_Flash_VE` | 其它模型档位无效（实测无单调效果） | 已对齐 |
| 模型目录 | 每次登录/刷新从 `agent/user/query` 拉 | 每个账号运行时拉取，10 分钟缓存，失败报错不写空表 | 无 | 已对齐 |
| 额度 | 只显示余额；进度条只给旧版套餐 | 接口有总量画条（`used > 0` 时 `marker` 等于 `used`，`used` 为 0 不给 `marker`），没有总量给 `balance` + `balanceText` 且不给 `marker`；不读点数明细 | 无 | 已对齐 |
| 错误与重试 | 401 重新登录；点数不足提示 | 非 2xx 原状态与原文回传（403/404/429/5xx 不改写，429 保留 `Retry-After`）；401 仅登录证据写 `expired`、402 写 `kept`、裸 401 不写头；HTTP 200 错误帧按语义映射（111110 → 402、登录 → 401、限流 → 429、权限 → 403、不存在 → 404），首帧错误直接返回真实状态；401 先续期再换账号；408 不本地重试；SSE 截断 → 504 | 无 | 已对齐 |
| 会话管理 | 新建、改名、删除、置顶 | 无 | 宿主不提供 | 不适用 |
| 未用到的网关方法 | `skill/execute`、`celia-ws` 中继、`fulfillment/task/status/update` | 不实现 | 宿主没有对应入口；`fulfillment` 调用即计费 | 不适用 |

证据：`docs/reverse/xiaoyiwork/protocol.md`、`docs/reverse/api-map.md`、`findings/` 下同名逆向件。

## 生图能力（2026-12-09 核查）

结论：无生图能力。

- 全量接口清单 `docs/reverse/xiaoyiwork/endpoints.json` 只有模型目录、额度、聊天 SSE、会话中继与技能执行，没有 image / draw / images 路由。
- 模型目录 10 条，全部文本输出（`docs/reverse/xiaoyiwork/protocol.md` §1.3）；`Auto-Model` 的 `input:["text","image"]` 是图片输入，不是图片输出。
- 网关不提供 `GET /celia/v1/sse-api/models`（404），也没有可探测的图片任务接口。
