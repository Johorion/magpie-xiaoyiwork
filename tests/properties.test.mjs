import test from "node:test"
import assert from "node:assert/strict"

import { buildUsage } from "../src/usage.mjs"
import {
  fetchModelTable,
  installModelTable,
  modelTableOf,
  parseRemoteCatalog,
  resetModelCatalog,
  resolveModelId,
} from "../src/models.mjs"

const CASES = 500

function seeded(seed) {
  let state = seed >>> 0
  const next = () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
  return {
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: (list) => list[Math.floor(next() * list.length)],
    text: (alphabet, length) => Array.from({ length }, () => alphabet[Math.floor(next() * alphabet.length)]).join(""),
    next,
  }
}

function randomCatalog(random) {
  const ids = ["Auto-Model", "LLM_DeepSeekV4_Think", "DeepSeek_V4.1_Flash_VE", "OpenPanguV2-Pro", "MiniMax_M4", "LLM_GLM5.3", "GLM_5.3_FLASH_VE", "GLM_5.4_VE", "MiniMax_M3.1_Flash", "Kimi_K3.1_Pro_VE"]
  const count = random.int(1, ids.length)
  const modelList = []
  for (let index = 0; index < count; index += 1) {
    const id = ids[index]
    modelList.push({
      modelName: `${id} 显示名`,
      modelValue: id,
      gray: random.next() < 0.5,
      ...(random.next() < 0.8 ? { aiPointConsumptionRatio: `消耗${random.int(1, 40)}x` } : {}),
      ...(random.next() < 0.3 ? { input: random.next() < 0.5 ? ["text", "image"] : ["text"] } : {}),
    })
  }
  if (random.next() < 0.4) modelList.push({ ...modelList[0], modelName: "重复项" })
  return { type: "CELIA_CLAW_USER_MODEL_QUERY", contents: [{ modelList, packageUpgrade: { description: "升级会员体验更强模型" } }] }
}

test("不变量 1：目录条目集合恒等于接口去重后的 modelValue 集合，且 gray 不产生 disabled", () => {
  const random = seeded(20261209)
  for (let run = 0; run < CASES; run += 1) {
    const payload = randomCatalog(random)
    const catalog = parseRemoteCatalog(payload)
    const { table } = modelTableOf(catalog)
    const unique = new Set(catalog.models.map((model) => model.id))
    assert.deepEqual(Object.keys(table).sort(), [...unique].sort(), `run ${run}`)
    assert.equal(Object.keys(table).length, unique.size, `run ${run}: 不得少列或重复`)
    for (const entry of Object.values(table)) {
      assert.equal("disabled" in entry, false, `run ${run}: gray 是选择器开关，不是不可用`)
      assert.ok(entry.name.length > 0, `run ${run}: 每个模型都要有显示名`)
      assert.ok(entry.limit.context > 0 && entry.limit.output > 0, `run ${run}: limit 不能为 0`)
    }
  }
})

test("不变量 2：倍率解析对任意「消耗Nx」返回 N，没有该字段就不写 rate", () => {
  const random = seeded(771)
  for (let run = 0; run < CASES; run += 1) {
    const value = random.int(1, 400) / (random.next() < 0.5 ? 1 : 10)
    const withRatio = random.next() < 0.8
    const payload = {
      contents: [
        {
          modelList: [
            {
              modelName: "M",
              modelValue: "Auto-Model",
              ...(withRatio ? { aiPointConsumptionRatio: `消耗${value}x` } : {}),
            },
          ],
        },
      ],
    }
    const { table } = modelTableOf(parseRemoteCatalog(payload))
    if (withRatio) assert.equal(table["Auto-Model"].rate, value, `run ${run}: ${value}`)
    else assert.equal("rate" in table["Auto-Model"], false, `run ${run}: 没给倍率就不能写 rate`)
  }
})

test("不变量 3：安装目录后，上游 id 与显示名都解析回同一 id，未知 id 原样返回", () => {
  const random = seeded(99)
  const payload = {
    contents: [
      {
        modelList: [
          { modelName: "DeepSeek-V4-Flash", modelValue: "LLM_DeepSeekV4_Think" },
          { modelName: "GLM-5.3", modelValue: "LLM_GLM5.3" },
          { modelName: "Kimi K3.1 Pro", modelValue: "Kimi_K3.1_Pro_VE" },
          { modelName: "Auto-Model", modelValue: "Auto-Model" },
        ],
      },
    ],
  }
  const { table } = modelTableOf(parseRemoteCatalog(payload))
  installModelTable(table)
  try {
    for (let run = 0; run < CASES; run += 1) {
      const entry = random.pick(Object.values(table))
      assert.equal(resolveModelId(entry.id), entry.id, `run ${run}: id`)
      assert.equal(resolveModelId(entry.name), entry.id, `run ${run}: name`)
      assert.equal(resolveModelId(entry.name.toUpperCase()), entry.id, `run ${run}: 大小写`)
      const unknown = `unknown_${random.text("abcdefghij", 8)}_${random.int(0, 999)}`
      assert.equal(resolveModelId(unknown), unknown, `run ${run}: 未知 id 原样返回`)
    }
  } finally {
    resetModelCatalog()
  }
})

test("不变量 4：有接口总量才画条，没有总量只给余额；used 恒在 0–100", () => {
  const random = seeded(4242)
  for (let run = 0; run < CASES; run += 1) {
    const balance = random.int(0, 5000) / 10
    const withTotal = random.next() < 0.5
    const total = random.int(1, 5000) / 10
    const remaining = random.int(0, 5000) / 10
    const privileges = withTotal ? [{ privilegeName: "点数包", total, remaining }] : []
    const usage = buildUsage({ balance, plan: "小艺体验版", privileges })
    const window = usage.windows[0]
    if (withTotal) {
      assert.ok(window.limit > 0, `run ${run}: 分母必须 > 0`)
      assert.equal(window.limit, total, `run ${run}: 分母就是接口总量`)
      assert.ok(window.amount >= 0 && window.amount <= window.limit, `run ${run}: amount 范围`)
      assert.ok(window.used >= 0 && window.used <= 100, `run ${run}: used 必须 0–100`)
      assert.equal(window.marker, window.used > 0 ? window.used : undefined, `run ${run}: marker 仅 used > 0 时等于 used`)
      assert.equal("balance" in window, false, `run ${run}: 有分母时不用余额冒充`)
      assert.equal("balance" in usage, false, `run ${run}: 顶层不发 balance`)
    } else {
      assert.deepEqual(Object.keys(window).sort(), ["balance", "balanceText", "name", "unit"], `run ${run}: 只有余额窗口`)
      assert.equal(window.balance, balance, `run ${run}: balance 是接口余额`)
      assert.equal(window.balanceText, String(balance), `run ${run}`)
      assert.equal(JSON.stringify(window).includes("limit"), false, `run ${run}: 不能凭空出分母`)
    }
  }
})

test("不变量 5：同一 uid 在 10 分钟 TTL 内只请求一次目录；超过 TTL 才重取", async () => {
  const random = seeded(31)
  const payload = { contents: [{ modelList: [{ modelName: "Auto-Model", modelValue: "Auto-Model" }] }] }
  for (let run = 0; run < CASES; run += 1) {
    resetModelCatalog()
    let calls = 0
    const request = async () => {
      calls += 1
      return payload
    }
    const startedAt = random.int(0, 1_000_000)
    const hits = random.int(1, 5)
    let firstAt = startedAt
    for (let index = 0; index < hits; index += 1) {
      const offset = random.int(0, 599_999)
      if (index === 0) firstAt = startedAt + offset
      await fetchModelTable({ credential: "c", uid: "u", deviceId: "d", request, now: startedAt + offset })
    }
    assert.equal(calls, 1, `run ${run}: TTL 内只打一次`)
    await fetchModelTable({ credential: "c", uid: "u", deviceId: "d", request, now: firstAt + 600_000 })
    assert.equal(calls, 2, `run ${run}: 超过 TTL 要重取`)
  }
  resetModelCatalog()
})
