import { readFileSync } from "node:fs"

import { XiaoyiWorkPlugin } from "../index.mjs"
import { installModelTable, modelTableOf, parseRemoteCatalog } from "../src/models.mjs"

const fail = (message) => {
  console.error(`smoke 失败：${message}`)
  process.exit(1)
}

const catalog = parseRemoteCatalog(
  JSON.parse(
    readFileSync(new URL("../docs/reverse/xiaoyiwork/captures/models-20261209.json", import.meta.url), "utf8"),
  ),
)
installModelTable(modelTableOf(catalog).table)

const plugin = await XiaoyiWorkPlugin({}, {})
const cfg = {}
await plugin.config(cfg)
const provider = cfg.provider?.xiaoyiwork
if (!provider?.name || !provider.npm || !provider.api || !provider.website) fail("config 钩子没有补齐 provider")
if (provider.models) fail("config 不应再写静态模型表")

const loader = await plugin.auth.loader(async () => ({}), {})
const url = "https://hag-drcn.op.dbankcloud.com/celia/v1/sse-api/models"
const listed = await (await loader.fetch(url, { method: "GET" })).json()
if (!Array.isArray(listed.data) || listed.data.length !== catalog.upstreamTotal) {
  fail(`GET /models 返回 ${listed.data?.length ?? 0} 条，应与目录 ${catalog.upstreamTotal} 条一致`)
}

let unauthorized = false
try {
  await plugin.provider.models({}, {})
} catch (error) {
  unauthorized = Number(error?.status) === 401
}
if (!unauthorized) fail("provider.models 未登录时应报 401")

console.log(
  JSON.stringify({ ok: true, provider: provider.name, catalog: catalog.upstreamTotal, listed: listed.data.length }),
)
