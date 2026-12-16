
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

import { XiaoyiWorkPlugin, _internal } from "../index.mjs"
import { installModelTable, modelTableOf, parseRemoteCatalog, resetModelCatalog } from "../src/models.mjs"
import { _test as browserTest } from "../src/browser-login.mjs"
import { CODES, upstreamError } from "../src/errors.mjs"
import { EXPORT_ACTION } from "../src/export-accounts.mjs"

const PROVIDER = "xiaoyiwork"
const CATALOG_CAPTURE = JSON.parse(
  readFileSync(new URL("../docs/reverse/xiaoyiwork/captures/models-20261209.json", import.meta.url), "utf8"),
)
const EXPECTED_MODELS = [
  "Auto-Model",
  "LLM_DeepSeekV4_Think",
  "DeepSeek_V4.1_Flash_VE",
  "OpenPanguV2-Pro",
  "MiniMax_M4",
  "LLM_GLM5.3",
  "GLM_5.3_FLASH_VE",
  "GLM_5.4_VE",
  "MiniMax_M3.1_Flash",
  "Kimi_K3.1_Pro_VE",
]

async function hooksOf(options = {}) {
  return await XiaoyiWorkPlugin({}, options)
}

test("钩子集合：config / auth / provider 存在，chat.headers 不存在", async () => {
  const hooks = await hooksOf()
  assert.equal(typeof hooks.config, "function")
  assert.ok(hooks.auth && typeof hooks.auth === "object")
  assert.ok(hooks.provider && typeof hooks.provider === "object")
  assert.equal("chat.headers" in hooks, false)
  assert.equal(hooks.provider.id, PROVIDER)
  assert.equal(hooks.auth.provider, PROVIDER)
  assert.equal(typeof hooks.provider.models, "function")
})

test("config：空配置补齐 name/npm/api/searches/website，不再内嵌静态模型表", async () => {
  const hooks = await hooksOf()
  const cfg = {}
  await hooks.config(cfg)

  const provider = cfg.provider?.[PROVIDER]
  assert.ok(provider)
  assert.equal(provider.name, "小艺Work")
  assert.equal(provider.npm, "@ai-sdk/openai-compatible")
  assert.equal(provider.api, "https://hag-drcn.op.dbankcloud.com/celia/v1/sse-api")
  assert.equal(provider.searches, false)
  assert.equal(provider.website, "https://xiaoyi.huawei.com")
  assert.equal("models" in provider, false, "模型目录从接口读，config 不写静态表")
})

test("config：保留用户自己的条目与 own.models 覆盖（用户优先）", async () => {
  const hooks = await hooksOf()
  const cfg = {
    provider: {
      [PROVIDER]: {
        name: "我的小艺",
        api: "https://my-proxy.example/v1",
        npm: "@ai-sdk/openai",
        models: {
          "LLM_GLM5.3": {
            id: "LLM_GLM5.3",
            name: "我自己改的名字",
            api: { id: "LLM_GLM5.3", npm: "@ai-sdk/openai" },
          },
        },
      },
    },
  }
  await hooks.config(cfg)

  const provider = cfg.provider[PROVIDER]
  assert.equal(provider.name, "我的小艺")
  assert.equal(provider.api, "https://my-proxy.example/v1")
  assert.equal(provider.npm, "@ai-sdk/openai")
  assert.equal(provider.website, "https://xiaoyi.huawei.com")
  assert.equal(provider.models["LLM_GLM5.3"].name, "我自己改的名字")
  assert.deepEqual(Object.keys(provider.models), ["LLM_GLM5.3"], "用户没写的模型不补静态表")
})

test("目录条目形状：limit / reasoning / variants 与上游原文同源", () => {
  const { table } = modelTableOf(parseRemoteCatalog(CATALOG_CAPTURE))
  for (const id of EXPECTED_MODELS) {
    assert.ok(table[id].limit.context > 0 && table[id].limit.output > 0, `${id}: limit`)
    assert.equal(typeof table[id].reasoning, "boolean", `${id}: 顶层 reasoning`)
    assert.equal(table[id].reasoning, table[id].capabilities.reasoning, `${id}: capabilities.reasoning`)
    assert.equal("variants" in table[id], id === "DeepSeek_V4.1_Flash_VE", `${id}: variants`)
  }
  assert.equal(table["MiniMax_M3.1_Flash"].reasoning, true)
  assert.equal(table["MiniMax_M4"].reasoning, false, "新模型未实测")
})

test("auth.methods：恰好两条 —— 浏览器登录（oauth）+ 从本机导入（api keyless）", async () => {
  const hooks = await hooksOf()
  const methods = hooks.auth.methods

  assert.ok(Array.isArray(methods), "auth.methods 必须是静态数组（宿主直接 .map()）")
  assert.equal(methods.length, 2, "只保留两条登录方式")
  assert.equal(hooks.auth.refreshLead, 24 * 3600_000)
  assert.equal(hooks.auth.keepAlive, true)

  const browser = methods[0]
  assert.equal(browser.type, "oauth")
  assert.equal(browser.label, "浏览器登录")
  assert.equal(browser.labels.en, "Sign in with a browser")
  assert.equal("placeholder" in browser, false, "oauth 上的 placeholder 宿主会丢掉（等于白写）")
  assert.equal(typeof browser.authorize, "function")

  const local = methods[1]
  assert.equal(local.type, "api")
  assert.equal(local.keyless, true)
  assert.equal(local.label, "从本机导入")
  assert.equal(local.labels.en, "Import from this computer")
  assert.equal("placeholder" in local, false)
  assert.equal(typeof local.authorize, "function")

  const described = JSON.stringify(
    methods.map((m) => ({
      type: m.type,
      label: m.label,
      labels: m.labels,
      keyless: m.keyless,
      placeholder: m.placeholder,
    })),
  )
  assert.equal(/businessCredential|粘贴|paste/i.test(described), false)
})

test("浏览器登录：authorize 返回华为 authorize URL + 17355 回调，且只绑端口不等待", async () => {
  const hooks = await hooksOf()
  const originalHooks = browserTest.hooks
  let bindArgs = null

  browserTest.hooks = {
    ...originalHooks,
    startCallbackServer: async (args) => {
      bindArgs = args
      return {
        codePromise: Promise.resolve("the-code"),
        port: 17355,
        close() {},
      }
    },
  }

  try {
    const authorization = await hooks.auth.methods[0].authorize()

    assert.ok(authorization && typeof authorization === "object")
    assert.equal(authorization.type, undefined, "authorize 成功时返回描述对象，不是 {type:success}")
    assert.equal(authorization.method, "auto")
    assert.equal(authorization.opened, false, "插件不自开浏览器，交给 magpie 打开")
    assert.equal(typeof authorization.callback, "function", "等待必须在 callback 里")
    assert.match(authorization.instructions, /magpie 会打开下面的登录链接/)

    assert.match(authorization.url, /^https:\/\/oauth-login\.cloud\.huawei\.com\/oauth2\/v3\/authorize\?/)

    const url = new URL(authorization.url)
    assert.equal(bindArgs.port, 17355)
    assert.equal(bindArgs.path, "/auth/callback")
    assert.equal(bindArgs.state, url.searchParams.get("state"))
  } finally {
    browserTest.hooks = originalHooks
  }
})

test("浏览器登录：17355 被客户端占用 → method code（贴回调链接）", async () => {
  const hooks = await hooksOf()
  const originalHooks = browserTest.hooks

  browserTest.hooks = {
    ...originalHooks,
    startCallbackServer: async () => {
      throw upstreamError(
        "端口 17355 被小艺Work 客户端占用，请关闭客户端或改用「粘贴回调链接」",
        409,
        { code: CODES.concurrencyConflict },
      )
    },
  }

  try {
    const authorization = await hooks.auth.methods[0].authorize()
    assert.equal(authorization.method, "code")
    assert.equal(authorization.opened, false, "插件不自开浏览器，交给 magpie 打开")
    assert.match(authorization.instructions, /端口 17355 被小艺Work 客户端占用/)
    assert.match(authorization.instructions, /贴进来|粘贴/)
    assert.equal(typeof authorization.callback, "function")
    assert.match(authorization.url, /oauth-login\.cloud\.huawei\.com\/oauth2\/v3\/authorize/)
  } finally {
    browserTest.hooks = originalHooks
  }
})

test("浏览器登录：启动失败 → {type:failed,error}（界面不显示栈）", async () => {
  const hooks = await hooksOf()
  const originalHooks = browserTest.hooks

  browserTest.hooks = {
    ...originalHooks,
    startCallbackServer: async () => {
      throw new Error("本机回调服务起不来")
    },
  }

  try {
    const result = await hooks.auth.methods[0].authorize()
    assert.equal(result.type, "failed")
    assert.equal(result.error, "本机回调服务起不来")
  } finally {
    browserTest.hooks = originalHooks
  }
})

test("auth.maxConcurrency：默认 = 阶梯实测前一档 16，合法 options 覆盖，非法值回退默认", async () => {
  const MEASURED_DEFAULT = 16
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
  assert.equal(pkg.magpie.maxConcurrency, MEASURED_DEFAULT, "package.json 与工厂默认值必须一致")

  const bare = await XiaoyiWorkPlugin({}, {})
  assert.equal(bare.auth.maxConcurrency, MEASURED_DEFAULT)

  const asked = await XiaoyiWorkPlugin({}, { maxConcurrency: 7 })
  assert.equal(asked.auth.maxConcurrency, 7)

  const asString = await XiaoyiWorkPlugin({}, { maxConcurrency: "9" })
  assert.equal(asString.auth.maxConcurrency, 9)

  for (const bad of ["x", "", 0, -1, 3.5, NaN, null, undefined]) {
    const hooks = await XiaoyiWorkPlugin({}, { maxConcurrency: bad })
    assert.equal(
      hooks.auth.maxConcurrency,
      MEASURED_DEFAULT,
      `options.maxConcurrency=${String(bad)} 应回退默认值`,
    )
  }

  const huge = await XiaoyiWorkPlugin({}, { maxConcurrency: 2000 })
  assert.equal(huge.auth.maxConcurrency, 1000)
})

test("usage：未登录返回 {error, windows:[]}，不抛栈", async () => {
  const hooks = await hooksOf()
  const usage = await hooks.auth.usage(async () => ({}), {}, {})
  assert.equal(typeof usage, "object")
  assert.equal(typeof usage.error, "string")
  assert.ok(usage.error.length > 0)
  assert.deepEqual(usage.windows, [])
})

test("provider.models：从接口读目录，条数与上游原文对账一致", async () => {
  resetModelCatalog()
  const hooks = await hooksOf()
  const originalFetch = globalThis.fetch
  let fetched = 0
  globalThis.fetch = async () => {
    fetched += 1
    return new Response(JSON.stringify(CATALOG_CAPTURE), {
      status: 200,
      headers: { "content-type": "application/json" },
    })
  }

  try {
    const table = await hooks.provider.models(
      {},
      {
        auth: {
          access: "bc-fake",
          uid: "20080000000005621",
          metadata: { deviceId: "machine_uid" },
        },
        signal: AbortSignal.timeout(5000),
      },
    )

    const upstream = parseRemoteCatalog(CATALOG_CAPTURE)
    assert.equal(Object.keys(table).length, upstream.upstreamTotal)
    assert.deepEqual(Object.keys(table), EXPECTED_MODELS)
    assert.equal(fetched, 1)
    assert.equal(table["GLM_5.4_VE"].name, "GLM-5.4")
    assert.deepEqual(modelTableOf(upstream).table["MiniMax_M4"].limit, table["MiniMax_M4"].limit)
  } finally {
    globalThis.fetch = originalFetch
    resetModelCatalog()
  }
})

test("provider.models：未登录明确报 401，不打上游", async () => {
  const hooks = await hooksOf()
  const originalFetch = globalThis.fetch
  let fetched = 0
  globalThis.fetch = async () => {
    fetched += 1
    throw new Error("未登录不应该打上游")
  }

  try {
    await assert.rejects(() => hooks.provider.models({}, {}), (error) => {
      assert.equal(error.status, 401)
      assert.equal(error.code, CODES.signInRequired)
      return true
    })
    assert.equal(fetched, 0)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test("provider.models：上游目录不可用时报明确失败，不发空清单", async () => {
  resetModelCatalog()
  const hooks = await hooksOf()
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ code: "serverError", desc: "gallery down" }), {
      status: 500,
      headers: { "content-type": "application/json" },
    })

  try {
    await assert.rejects(
      () =>
        hooks.provider.models(
          {},
          { auth: { access: "bc-fake", uid: "20080000000005621", metadata: { deviceId: "machine_uid" } } },
        ),
      /gallery down|HTTP 500|小艺Work/,
    )
  } finally {
    globalThis.fetch = originalFetch
    resetModelCatalog()
  }
})

test("_internal：是对象，且没有会被宿主误认的 server / config 键", async () => {
  assert.equal(typeof _internal, "object")
  assert.equal(Array.isArray(_internal), false)
  assert.equal("server" in _internal, false)
  assert.equal("config" in _internal, false)
})

test("粘贴 api 账号：loader 用本机 uid/deviceId 补齐 x-uid / x-device-id（不碰注册表）", async () => {
  const originalFetch = globalThis.fetch
  let sentHeaders = null
  globalThis.fetch = async (_url, init = {}) => {
    sentHeaders = new Headers(init.headers)
    return new Response(
      'id: 0\ndata: {"id":"t","usage":{"input_tokens":1,"output_tokens":1,"total_tokens":2},"choices":[{"finish_reason":"stop","delta":{"role":"assistant","content":"ok"}}]}\n\n',
      { status: 200, headers: { "content-type": "text/event-stream" } },
    )
  }

  try {
    const hooks = await XiaoyiWorkPlugin({}, {
      __localReaders: {
        readBusinessCredential: () => ({ uid: "local-uid-999" }),
        readAuthSession: () => ({}),
        deviceIdFor: (uid) => `machine_${uid}`,
      },
    })
    const loader = await hooks.auth.loader(
      async () => ({ type: "api", key: "pasted-credential" }),
      {},
    )
    const response = await loader.fetch(
      "https://hag-drcn.op.dbankcloud.com/celia/v1/sse-api/chat/completions",
      {
        method: "POST",
        body: JSON.stringify({
          model: "Auto-Model",
          messages: [{ role: "user", content: "hi" }],
          stream: true,
        }),
      },
    )
    await response.text()

    assert.equal(sentHeaders.get("businessCredential"), "pasted-credential")
    assert.equal(sentHeaders.get("x-uid"), "local-uid-999")
    assert.equal(sentHeaders.get("x-device-id"), "machine_local-uid-999")
  } finally {
    globalThis.fetch = originalFetch
  }
})


const USAGE_AUTH = {
  access: "bc-fake",
  uid: "20080000000005621",
  accountId: "小艺Work 5621",
  metadata: { deviceId: "machine_uid" },
}

const jsonOk = (body) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } })

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test("usage：只打 privilege 两次（新会员 + 旧套餐），并联发出，不发账本请求", async () => {
  const hooks = await hooksOf()
  const originalFetch = globalThis.fetch
  const calls = []
  let legacyStartedAt = -1
  let celiaEndedAt = -1

  globalThis.fetch = async (url, init = {}) => {
    const target = String(url)
    if (target.includes("/order/operate")) throw new Error("额度卡片不应再读账本")
    const body = JSON.parse(String(init.body ?? "{}"))
    calls.push(body.agentId)
    if (body.agentId === "1") {
      await delay(80)
      celiaEndedAt = Date.now()
      return jsonOk({
        errorCode: "0",
        errorMessage: "Success",
        celiaPremiumPrivilege: {
          membership: { skuGroupId: "xy_free_benefit", skuGroupName: "小艺体验版", premiumMember: false },
          aiPoints: { freePoints: 0, totalPoints: 0 },
        },
      })
    }
    legacyStartedAt = Date.now()
    return jsonOk({ errorCode: "0", errorMessage: "Success", privilegeList: [] })
  }

  try {
    const usage = await hooks.auth.usage(async () => USAGE_AUTH, {}, {})
    assert.deepEqual(calls.sort(), ["1", "agent208b6760552b4fa0b395e5165d0d771e"])
    assert.ok(
      legacyStartedAt > 0 && legacyStartedAt < celiaEndedAt,
      `两个 privilege 查询应并行（legacy=${legacyStartedAt}, celiaEnd=${celiaEndedAt}）`,
    )
    assert.deepEqual(usage.windows, [{ name: "点数", balance: 0, unit: "点数", balanceText: "0" }])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test("usage：旧套餐 privilegeList 有总量 → 按接口总量画条", async () => {
  const hooks = await hooksOf()
  const originalFetch = globalThis.fetch

  globalThis.fetch = async (_url, init = {}) => {
    const body = JSON.parse(String(init.body ?? "{}"))
    if (body.agentId === "1") {
      return jsonOk({
        errorCode: "0",
        errorMessage: "Success",
        celiaPremiumPrivilege: {
          membership: { skuGroupName: "小艺体验版" },
          aiPoints: { totalPoints: 30 },
        },
      })
    }
    return jsonOk({ errorCode: "0", errorMessage: "Success", privilegeList: [{ privilegeName: "点数包", total: 100, remaining: 30 }] })
  }

  try {
    const usage = await hooks.auth.usage(async () => USAGE_AUTH, {}, {})
    assert.deepEqual(usage.windows, [
      { name: "点数", unit: "点数", used: 70, marker: 70, amount: 70, limit: 100 },
    ])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test("usage：401 + 本机同 uid 更新的票 → 采纳新票重试一次，不标账号过期", async () => {
  const cachedAt = 1_000
  const auth = {
    ...USAGE_AUTH,
    metadata: { deviceId: "machine_uid", credentialCreatedAt: cachedAt },
  }
  const hooks = await hooksOf({
    __localReaders: {
      readBusinessCredential: async () => ({
        credential: "bc-fresh",
        uid: USAGE_AUTH.uid,
        createdAt: cachedAt + 1,
        validTimeSec: Math.floor(Date.now() / 1000) + 3600,
      }),
      readAuthSession: async () => ({}),
      deviceIdFor: () => "machine_uid",
    },
  })
  const originalFetch = globalThis.fetch
  let celiaCalls = 0

  globalThis.fetch = async (_url, init = {}) => {
    const body = JSON.parse(String(init.body ?? "{}"))
    if (body.agentId !== "1") return jsonOk({ errorCode: "0", privilegeList: [] })
    celiaCalls += 1
    if (celiaCalls === 1) {
      return new Response(
        JSON.stringify({ code: "authFailed", desc: "Permission denied with the request resource" }),
        { status: 401, headers: { "content-type": "application/json" } },
      )
    }
    return jsonOk({
      errorCode: "0",
      celiaPremiumPrivilege: { membership: { skuGroupName: "小艺体验版" }, aiPoints: { totalPoints: 200 } },
    })
  }

  try {
    const usage = await hooks.auth.usage(async () => auth, {}, {})
    assert.equal(celiaCalls, 2, "401 后必须用新票重试恰好一次")
    assert.equal(usage.error, undefined, "重试成功就不是登录失效")
    assert.deepEqual(usage.windows, [{ name: "点数", balance: 200, unit: "点数", balanceText: "200" }])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test("usage：401 但读不到更新票 → 标记账号过期", async () => {
  const hooks = await hooksOf()
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ code: "authFailed", desc: "Permission denied" }), {
      status: 401,
      headers: { "content-type": "application/json" },
    })

  try {
    const usage = await hooks.auth.usage(async () => USAGE_AUTH, {}, {})
    assert.equal(usage.signIn, "expired")
    assert.deepEqual(usage.windows, [])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test("usage：403（权益）→ 不标账号过期，也不去读本机新票", async () => {
  let localReads = 0
  const hooks = await hooksOf({
    __localReaders: {
      readBusinessCredential: async () => {
        localReads += 1
        return null
      },
      readAuthSession: async () => ({}),
      deviceIdFor: () => "machine_uid",
    },
  })
  const originalFetch = globalThis.fetch

  globalThis.fetch = async () =>
    new Response(JSON.stringify({ code: "forbidden", desc: "no privilege" }), {
      status: 403,
      headers: { "content-type": "application/json" },
    })

  try {
    const usage = await hooks.auth.usage(async () => USAGE_AUTH, {}, {})
    assert.equal(localReads, 0, "403 是权益问题，换票也救不回来，不该读本机新票")
    assert.equal(usage.signIn, undefined, "不能把账号标成待重新登录")
    assert.equal(usage.error, "no privilege")
    assert.deepEqual(usage.windows, [])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test("usage：旧套餐查询失败只降级 —— 余额卡片照常返回", async () => {
  const hooks = await hooksOf()
  const originalFetch = globalThis.fetch

  globalThis.fetch = async (_url, init = {}) => {
    const body = JSON.parse(String(init.body ?? "{}"))
    if (body.agentId !== "1") throw new Error("legacy down")
    return jsonOk({
      errorCode: "0",
      celiaPremiumPrivilege: { membership: { skuGroupName: "小艺体验版" }, aiPoints: { totalPoints: 200 } },
    })
  }

  try {
    const usage = await hooks.auth.usage(async () => USAGE_AUTH, {}, {})
    assert.deepEqual(usage, {
      plan: "小艺体验版",
      user: "小艺Work 5621",
      windows: [{ name: "点数", balance: 200, unit: "点数", balanceText: "200" }],
      actions: [EXPORT_ACTION],
    })
    assert.equal("error" in usage, false)
    assert.equal("balance" in usage, false)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test("usage：余额每次现取（两次调用 → 两次 privilege 组合）", async () => {
  const hooks = await hooksOf()
  const originalFetch = globalThis.fetch
  let celiaCalls = 0

  globalThis.fetch = async (_url, init = {}) => {
    const body = JSON.parse(String(init.body ?? "{}"))
    if (body.agentId === "1") celiaCalls += 1
    return jsonOk({
      errorCode: "0",
      celiaPremiumPrivilege: { membership: { skuGroupName: "小艺体验版" }, aiPoints: { totalPoints: 0 } },
      privilegeList: [],
    })
  }

  try {
    await hooks.auth.usage(async () => USAGE_AUTH, {}, {})
    await hooks.auth.usage(async () => USAGE_AUTH, {}, {})
    assert.equal(celiaCalls, 2)
  } finally {
    globalThis.fetch = originalFetch
  }
})

const CHAT_URL = "https://hag-drcn.op.dbankcloud.com/celia/v1/sse-api/chat/completions"

const chatWith = async (model) => {
  const hooks = await hooksOf()
  const loader = await hooks.auth.loader(async () => USAGE_AUTH, {})
  const response = await loader.fetch(CHAT_URL, {
    method: "POST",
    body: JSON.stringify({ model, messages: [{ role: "user", content: "hi" }], stream: true }),
  })
  return { status: response.status, body: await response.json().catch(() => null) }
}

test("网关：目录外的模型 id 原样交上游，上游 400 原状态原样回传", async () => {
  resetModelCatalog()
  installModelTable(modelTableOf(parseRemoteCatalog(CATALOG_CAPTURE)).table)
  const originalFetch = globalThis.fetch
  const bodies = []
  globalThis.fetch = async (_url, init = {}) => {
    bodies.push(JSON.parse(String(init.body ?? "{}")))
    return new Response(JSON.stringify({ message: "invalid model id" }), {
      status: 400,
      headers: { "content-type": "application/json" },
    })
  }

  try {
    const result = await chatWith("NoSuchModel_xyz")
    assert.equal(result.status, 400)
    assert.equal(result.body.error.message, "invalid model id")
    assert.equal(bodies.length, 1)
    assert.equal(bodies[0].model, "NoSuchModel_xyz")
  } finally {
    globalThis.fetch = originalFetch
    resetModelCatalog()
  }
})

test("网关：disabled 标记不本地拒绝，请求仍交上游", async () => {
  resetModelCatalog()
  const table = modelTableOf(parseRemoteCatalog(CATALOG_CAPTURE)).table
  table["GLM_5.4_VE"] = { ...table["GLM_5.4_VE"], disabled: true, disabledReason: "升级会员体验更强模型" }
  installModelTable(table)
  const originalFetch = globalThis.fetch
  let fetched = 0
  globalThis.fetch = async () => {
    fetched += 1
    return new Response('data: {"error":{"code":"111110","message":"上游说了算"}}\n\n', {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    })
  }

  try {
    const result = await chatWith("GLM_5.4_VE")
    assert.equal(fetched, 1)
    assert.equal(result.status, 402)
    assert.equal(result.body.error.message, "上游说了算")
  } finally {
    globalThis.fetch = originalFetch
    resetModelCatalog()
  }
})

test("额度：账号点数为 0 时聊天首帧 111110 映射成 402 insufficient_quota", async () => {
  const { mapErrorFrame } = await import("../src/gateway.mjs")
  const frame = readFileSync(
    new URL("../docs/reverse/xiaoyiwork/captures/chat-entitlement-20261209.txt", import.meta.url),
    "utf8",
  )
  const payload = JSON.parse(frame.slice(frame.indexOf("data:") + 5).trim())
  const mapped = mapErrorFrame(payload.error)
  assert.equal(mapped.status, 402)
  assert.equal(mapped.code, CODES.insufficientQuota)
  assert.match(mapped.message, /用户权益校验失败/)
})
