
import { XiaoyiWorkPlugin } from "../index.mjs"

const fail = (message) => {
  console.error(`smoke 失败：${message}`)
  process.exit(1)
}

const plugin = await XiaoyiWorkPlugin({}, {})
const cfg = {}
await plugin.config(cfg)
const provider = cfg.provider?.xiaoyiwork
if (!provider?.name || !provider.npm || !provider.api) fail("config 钩子没有补齐 provider")
const models = Object.keys(provider.models ?? {})
if (models.length < 8) fail(`静态模型表只有 ${models.length} 条，应至少 8 条`)

const loader = await plugin.auth.loader(async () => ({}), {})
const url = "https://hag-drcn.op.dbankcloud.com/celia/v1/sse-api/models"
const listed = await (await loader.fetch(url, { method: "GET" })).json()
if (!Array.isArray(listed.data) || listed.data.length < 8) fail(`GET /models 返回 ${listed.data?.length ?? 0} 条`)

const fallback = await plugin.provider.models({}, {})
if (!Object.keys(fallback ?? {}).length) fail("provider.models({}) 返回空表")

console.log(JSON.stringify({ ok: true, provider: provider.name, models: models.length, listed: listed.data.length }))
