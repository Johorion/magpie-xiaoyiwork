import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

import {
  fetchModelTable,
  installModelTable,
  modelEntryOf,
  modelTableOf,
  parseRemoteCatalog,
  resetModelCatalog,
  resolveModelId,
  sharedModelTable,
} from "../src/models.mjs"
import { API_BASE, ICON, MAX_CONCURRENCY, PROVIDER_NAME, PROVIDER_WEBSITE, SDK, USER_AGENT } from "../src/config.mjs"

const capture = JSON.parse(
  readFileSync(new URL("../docs/reverse/xiaoyiwork/captures/models-20261209.json", import.meta.url), "utf8"),
)
const catalog = parseRemoteCatalog(capture)
const MODALITIES = ["text", "image", "audio", "video", "pdf"]

const LIVE_IDS = [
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

const VISION_IDS = ["Auto-Model", "DeepSeek_V4.1_Flash_VE", "GLM_5.3_FLASH_VE", "MiniMax_M3.1_Flash", "Kimi_K3.1_Pro_VE"]

const MEASURED_LIMITS = {
  "Auto-Model": { context: 200_000, output: 131_072 },
  LLM_DeepSeekV4_Think: { context: 500_000, output: 393_216 },
  "DeepSeek_V4.1_Flash_VE": { context: 1_000_000, output: 393_216 },
  "OpenPanguV2-Pro": { context: 500_000, output: 131_072 },
  "LLM_GLM5.3": { context: 500_000, output: 131_072 },
  "GLM_5.3_FLASH_VE": { context: 700_000, output: 131_072 },
  "MiniMax_M3.1_Flash": { context: 900_000, output: 524_288 },
  "Kimi_K3.1_Pro_VE": { context: 700_000, output: 1_048_576 },
}

test("目录来自上游原文：10 条，id 与显示名逐字取自接口", () => {
  assert.equal(catalog.upstreamTotal, 10)
  assert.deepEqual(catalog.models.map((model) => model.id), LIVE_IDS)
  assert.deepEqual(
    catalog.models.map((model) => model.name),
    [
      "Auto-Model",
      "DeepSeek-V4-Flash",
      "DeepSeek-V4.1-Flash",
      "openPangu-2.1-Pro",
      "MiniMax M4",
      "GLM-5.3",
      "GLM-5.3-Flash",
      "GLM-5.4",
      "MiniMax M3.1 Flash",
      "Kimi K3.1 Pro",
    ],
  )
})

test("倍率来自 aiPointConsumptionRatio；Auto-Model 没有倍率就不写 rate", () => {
  const { table } = modelTableOf(catalog)
  assert.equal("rate" in table["Auto-Model"], false, "上游没给倍率时不能写 0 冒充倍率")
  assert.equal(table["LLM_DeepSeekV4_Think"].rate, 1)
  assert.equal(table["GLM_5.3_FLASH_VE"].rate, 0.8)
  assert.equal(table["LLM_GLM5.3"].rate, 8)
  assert.equal(table["MiniMax_M4"].rate, 5)
  assert.equal(table["GLM_5.4_VE"].rate, 8)
  assert.equal(table["Kimi_K3.1_Pro_VE"].rate, 13)
  for (const entry of Object.values(table)) assert.equal("free" in entry, false, "没有免费模型，不要伪造 free")
})

test("每条模型两套形状齐全：顶层平字段 + api/capabilities，布尔全部显式", () => {
  const { table } = modelTableOf(catalog)
  assert.deepEqual(Object.keys(table), LIVE_IDS)
  for (const [id, entry] of Object.entries(table)) {
    assert.equal(entry.id, id)
    assert.equal(entry.status, "active")
    assert.equal(entry.api?.id, id)
    assert.equal(entry.api?.url, API_BASE)
    assert.equal(entry.api?.npm, SDK)
    for (const key of ["temperature", "reasoning", "attachment", "toolcall", "interleaved"]) {
      assert.equal(typeof entry.capabilities?.[key], "boolean", `${id}: capabilities.${key}`)
    }
    for (const direction of ["input", "output"]) {
      for (const modality of MODALITIES) {
        assert.equal(typeof entry.capabilities[direction][modality], "boolean", `${id}: ${direction}.${modality}`)
      }
    }
    assert.equal(entry.tool_call, entry.capabilities.toolcall)
    assert.equal(entry.attachment, entry.capabilities.attachment)
    assert.ok(entry.limit.context > 0 && entry.limit.output > 0, `${id}: limit 不能是 0`)
  }
})

test("视觉按目录 input 声明优先，实测表兜底；audio/video/pdf 一律 false", () => {
  const { table } = modelTableOf(catalog)
  for (const [id, entry] of Object.entries(table)) {
    const expected = VISION_IDS.includes(id)
    assert.equal(entry.capabilities.input.image, expected, `${id}: 图片能力`)
    assert.equal(entry.attachment, expected, `${id}: attachment`)
    assert.deepEqual(entry.modalities.input, expected ? ["text", "image"] : ["text"], `${id}`)
    assert.deepEqual(entry.modalities.output, ["text"], `${id}`)
    for (const modality of ["audio", "video", "pdf"]) {
      assert.equal(entry.capabilities.input[modality], false, `${id}: ${modality}`)
      assert.equal(entry.capabilities.output[modality], false, `${id}: ${modality}`)
    }
  }
})

test("context/output：实测八个写实测值，两个新模型取同族值并在文档标未实测", () => {
  const { table } = modelTableOf(catalog)
  for (const [id, limit] of Object.entries(MEASURED_LIMITS)) {
    assert.deepEqual(table[id].limit, limit, `${id}: 实测 limit`)
  }
  assert.deepEqual(table["MiniMax_M4"].limit, { context: 900_000, output: 524_288 })
  assert.deepEqual(table["GLM_5.4_VE"].limit, { context: 500_000, output: 131_072 })
})

test("reasoning / toolcall 只对实测模型置 true；新模型标 false（未实测）", () => {
  const { table } = modelTableOf(catalog)
  for (const id of Object.keys(MEASURED_LIMITS)) {
    assert.equal(table[id].reasoning, true, `${id}: reasoning`)
    assert.equal(table[id].capabilities.toolcall, true, `${id}: toolcall`)
  }
  for (const id of ["MiniMax_M4", "GLM_5.4_VE"]) {
    assert.equal(table[id].reasoning, false, `${id}: 未实测`)
    assert.equal(table[id].capabilities.toolcall, false, `${id}: 未实测`)
  }
})

test("variants 只在 DeepSeek-V4.1 上，档位名落在宿主词表内", () => {
  const HOST_VOCAB = new Set(["none", "min", "minimal", "low", "medium", "high", "xhigh", "max", "fast", "priority"])
  const { table } = modelTableOf(catalog)
  for (const [id, entry] of Object.entries(table)) {
    assert.equal("variants" in entry, id === "DeepSeek_V4.1_Flash_VE", `${id}: variants`)
  }
  const variants = table["DeepSeek_V4.1_Flash_VE"].variants
  assert.deepEqual(Object.keys(variants), ["none", "high"])
  for (const level of Object.keys(variants)) {
    assert.ok(HOST_VOCAB.has(level), `档位 ${level}`)
    assert.ok(HOST_VOCAB.has(String(variants[level].reasoningEffort)), `${level}.reasoningEffort`)
  }
})

test("gray 是桌面端选择器开关，不是不可用：目录里的模型都不带 disabled", () => {
  const { table } = modelTableOf(catalog)
  assert.equal(catalog.models.filter((model) => model.gray).length, 9)
  for (const entry of Object.values(table)) assert.equal("disabled" in entry, false)
})

test("2026-12-16 实时目录仍是 10 条，gray 数量随账号/时间变化，不映射 disabled", () => {
  const live = JSON.parse(
    readFileSync(new URL("../docs/reverse/xiaoyiwork/captures/models-20261216.json", import.meta.url), "utf8"),
  )
  const parsed = parseRemoteCatalog(live)
  const { table } = modelTableOf(parsed)
  assert.equal(parsed.upstreamTotal, 10)
  assert.deepEqual(Object.keys(table), LIVE_IDS)
  assert.equal(parsed.models.filter((model) => model.gray).length, 8)
  assert.equal(parsed.models.find((model) => model.id === "OpenPanguV2-Pro").gray, false)
  for (const entry of Object.values(table)) assert.equal("disabled" in entry, false)
})

test("别名收敛到上游 id；认不出的 id 原样返回", () => {
  resetModelCatalog()
  installModelTable(modelTableOf(catalog).table)
  assert.equal(resolveModelId("auto"), "Auto-Model")
  assert.equal(resolveModelId("default"), "Auto-Model")
  assert.equal(resolveModelId("AUTO-MODEL"), "Auto-Model")
  assert.equal(resolveModelId("deepseek-v4-flash"), "LLM_DeepSeekV4_Think")
  assert.equal(resolveModelId("DeepSeek-V4-Flash"), "LLM_DeepSeekV4_Think")
  assert.equal(resolveModelId("glm-5.3"), "LLM_GLM5.3")
  assert.equal(resolveModelId("GLM-5.3-Flash"), "GLM_5.3_FLASH_VE")
  assert.equal(resolveModelId("minimax m3.1 flash"), "MiniMax_M3.1_Flash")
  assert.equal(resolveModelId("kimi-k3.1-pro"), "Kimi_K3.1_Pro_VE")
  assert.equal(resolveModelId(""), "Auto-Model")
  assert.equal(resolveModelId(undefined), "Auto-Model")
  assert.equal(resolveModelId("NoSuchModel_xyz"), "NoSuchModel_xyz")
  resetModelCatalog()
})

test("目录缓存：同一 uid 10 分钟内只打一次上游；不同 uid 各自一份", async () => {
  resetModelCatalog()
  const seen = []
  const request = async ({ uid }) => {
    seen.push(uid)
    return capture
  }
  const first = await fetchModelTable({ credential: "c", uid: "u1", deviceId: "d", request, now: 1_000 })
  const second = await fetchModelTable({ credential: "c", uid: "u1", deviceId: "d", request, now: 1_000 + 60_000 })
  await fetchModelTable({ credential: "c", uid: "u2", deviceId: "d", request, now: 1_000 })
  assert.deepEqual(seen, ["u1", "u2"])
  assert.deepEqual(Object.keys(first), Object.keys(second))
  assert.notEqual(first["Auto-Model"], second["Auto-Model"], "缓存命中也要返回副本")
  resetModelCatalog()
})

test("目录缓存：失败 60 秒内不重复打上游，并原样抛错", async () => {
  resetModelCatalog()
  let calls = 0
  const request = async () => {
    calls += 1
    throw new Error("上游目录 503")
  }
  await assert.rejects(() => fetchModelTable({ credential: "c", uid: "u1", deviceId: "d", request, now: 0 }), /503/)
  await assert.rejects(
    () => fetchModelTable({ credential: "c", uid: "u1", deviceId: "d", request, now: 30_000 }),
    /503/,
  )
  assert.equal(calls, 1)
  await assert.rejects(() => fetchModelTable({ credential: "c", uid: "u1", deviceId: "d", request, now: 61_000 }), /503/)
  assert.equal(calls, 2)
  resetModelCatalog()
})

test("目录为空时明确失败，不返回空清单", async () => {
  resetModelCatalog()
  const request = async () => ({ contents: [{ modelList: [] }] })
  await assert.rejects(
    () => fetchModelTable({ credential: "c", uid: "u-empty", deviceId: "d", request, now: 0 }),
    /目录为空/,
  )
  resetModelCatalog()
})

test("缺 uid 时不打上游，直接报错", async () => {
  resetModelCatalog()
  let calls = 0
  await assert.rejects(
    () => fetchModelTable({ credential: "c", uid: "", deviceId: "d", request: async () => (calls += 1) }),
    /uid/,
  )
  assert.equal(calls, 0)
})

test("安装后的目录供网关校验用；modelEntryOf 只认已安装的表", () => {
  resetModelCatalog()
  assert.equal(sharedModelTable()["Auto-Model"], undefined)
  installModelTable(modelTableOf(catalog).table)
  assert.equal(modelEntryOf("Auto-Model").name, "Auto-Model")
  assert.equal(modelEntryOf("NoSuchModel_xyz"), null)
  resetModelCatalog()
  assert.equal(modelEntryOf("Auto-Model"), null)
})

test("config 常量来自 package.json 清单（官网 / origin / 并发 / 图标）", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
  const registry = JSON.parse(readFileSync(new URL("../registry-entry.json", import.meta.url), "utf8"))
  const provider = pkg.magpie.providers.xiaoyiwork

  assert.equal(PROVIDER_NAME, provider.name)
  assert.equal(PROVIDER_WEBSITE, provider.website)
  assert.match(PROVIDER_WEBSITE, /^https:\/\//)
  assert.equal(API_BASE, provider.origin + "/celia/v1/sse-api")
  assert.equal(MAX_CONCURRENCY, provider.maxConcurrency)
  assert.equal(MAX_CONCURRENCY, pkg.magpie.maxConcurrency)

  assert.equal(ICON, pkg.magpie.icon)
  assert.equal(ICON, registry.icon)
  assert.match(ICON, /^data:image\/png;base64,/)
  assert.ok(ICON.length <= (3 << 19))

  assert.match(USER_AGENT, /^Mozilla\/5\.0 \(Windows NT 10\.0; Win64; x64\)/)
  assert.match(USER_AGENT, /XiaoyiWork\/0\.7\.7/)
  assert.doesNotMatch(USER_AGENT, /magpie/i)

  assert.equal(SDK, "@ai-sdk/openai-compatible")
})

test("未知模型兜底为保守值，同族模型仍取同族值", () => {
  const payload = {
    contents: [
      {
        modelList: [
          { modelName: "Future One", modelValue: "Future_One" },
          { modelName: "MiniMax M9", modelValue: "MiniMax_M9" },
        ],
      },
    ],
  }
  const { table } = modelTableOf(parseRemoteCatalog(payload))
  assert.deepEqual(table["Future_One"].limit, { context: 32_768, output: 8_192 })
  assert.deepEqual(table["MiniMax_M9"].limit, { context: 900_000, output: 524_288 })
})
