import { API_BASE, SDK } from "./config.mjs"
import { fetchRemoteModels } from "./desktop-api.mjs"

const CATALOG_TTL_MS = 10 * 60_000
const CATALOG_FAILURE_TTL_MS = 60_000
const CATALOG_CACHE_LIMIT = 16
const SAFE_LIMIT = Object.freeze({ context: 131_072, output: 32_768 })
const THINKING_TOGGLE_MODEL = "DeepSeek_V4.1_Flash_VE"
const THINKING_VARIANTS = Object.freeze({
  none: Object.freeze({ reasoningEffort: "none" }),
  high: Object.freeze({ reasoningEffort: "high" }),
})

const MODEL_ALIASES = new Map([
  ["auto", "Auto-Model"],
  ["default", "Auto-Model"],
])

export const MEASURED_CAPABILITY = Object.freeze({
  "Auto-Model": Object.freeze({ context: 200_000, output: 131_072, vision: false, tools: true, reasoning: true }),
  "LLM_DeepSeekV4_Think": Object.freeze({ context: 500_000, output: 393_216, vision: false, tools: true, reasoning: true }),
  "DeepSeek_V4.1_Flash_VE": Object.freeze({ context: 1_000_000, output: 393_216, vision: true, tools: true, reasoning: true }),
  "OpenPanguV2-Pro": Object.freeze({ context: 500_000, output: 131_072, vision: false, tools: true, reasoning: true }),
  "LLM_GLM5.3": Object.freeze({ context: 500_000, output: 131_072, vision: false, tools: true, reasoning: true }),
  "GLM_5.3_FLASH_VE": Object.freeze({ context: 700_000, output: 131_072, vision: true, tools: true, reasoning: true }),
  "MiniMax_M3.1_Flash": Object.freeze({ context: 900_000, output: 524_288, vision: true, tools: true, reasoning: true }),
  "Kimi_K3.1_Pro_VE": Object.freeze({ context: 700_000, output: 1_048_576, vision: true, tools: true, reasoning: true }),
})

const FAMILY_LIMIT = Object.freeze([
  Object.freeze({ pattern: /^MiniMax_/, context: 900_000, output: 524_288 }),
  Object.freeze({ pattern: /^Kimi_/, context: 700_000, output: 1_048_576 }),
  Object.freeze({ pattern: /^(?:GLM_|LLM_GLM)/, context: 500_000, output: 131_072 }),
  Object.freeze({ pattern: /^(?:DeepSeek_|LLM_DeepSeek)/, context: 500_000, output: 393_216 }),
  Object.freeze({ pattern: /^OpenPangu/, context: 500_000, output: 131_072 }),
  Object.freeze({ pattern: /^Auto-/, context: 200_000, output: 131_072 }),
])

let installedTable = Object.freeze({})
let installedIdentifiers = new Map()
const catalogCache = new Map()
const catalogPending = new Map()

export function hasThinkingToggle(id) {
  return String(id ?? "") === THINKING_TOGGLE_MODEL
}

function rateOf(ratioText) {
  const matched = /([0-9]+(?:\.[0-9]+)?)/.exec(String(ratioText ?? ""))
  if (!matched) return 0
  const value = Number(matched[1])
  return Number.isFinite(value) && value > 0 ? value : 0
}

function limitOf(modelId) {
  const measured = MEASURED_CAPABILITY[modelId]
  if (measured) return { context: measured.context, output: measured.output }
  const family = FAMILY_LIMIT.find((rule) => rule.pattern.test(modelId))
  if (family) return { context: family.context, output: family.output }
  return { context: SAFE_LIMIT.context, output: SAFE_LIMIT.output }
}

export function parseRemoteCatalog(payload) {
  const contents = Array.isArray(payload?.contents) ? payload.contents : []
  const rows = contents.flatMap((slot) => (Array.isArray(slot?.modelList) ? slot.modelList : []))
  const upgrade =
    contents.map((slot) => slot?.packageUpgrade).find((item) => item && typeof item === "object") ?? null
  const models = []
  const seen = new Set()
  for (const raw of rows) {
    const id = String(raw?.modelValue ?? "").trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    const declaredInput = Array.isArray(raw?.input)
      ? raw.input.map((value) => String(value).toLowerCase())
      : []
    models.push({
      id,
      name: String(raw?.modelName ?? "").trim() || id,
      rate: rateOf(raw?.aiPointConsumptionRatio),
      gray: raw?.gray === true,
      declaredImage: declaredInput.includes("image"),
    })
  }
  return { models, upstreamTotal: rows.length, upgrade }
}

function entryOfCatalogModel(model) {
  const measured = MEASURED_CAPABILITY[model.id]
  const limit = limitOf(model.id)
  const vision = model.declaredImage || measured?.vision === true
  const tools = measured ? measured.tools === true : false
  const reasoning = measured ? measured.reasoning === true : false
  const entry = {
    id: model.id,
    name: model.name,
    status: "active",
    ...(model.rate > 0 ? { rate: model.rate } : {}),
    limit: { context: limit.context, output: limit.output },
    reasoning,
    attachment: vision,
    tool_call: tools,
    temperature: false,
    modalities: { input: vision ? ["text", "image"] : ["text"], output: ["text"] },
    api: { id: model.id, url: API_BASE, npm: SDK },
    capabilities: {
      temperature: false,
      reasoning,
      attachment: vision,
      toolcall: tools,
      interleaved: false,
      input: { text: true, image: vision, audio: false, video: false, pdf: false },
      output: { text: true, image: false, audio: false, video: false, pdf: false },
    },
  }
  if (hasThinkingToggle(model.id)) entry.variants = THINKING_VARIANTS
  return entry
}

function squashKey(text) {
  return String(text ?? "").toLowerCase().replace(/[\s_]+/g, "-")
}

function rememberIdentifier(identifiers, key, id) {
  const lowered = String(key ?? "").toLowerCase().trim()
  if (!lowered) return
  identifiers.set(lowered, id)
  identifiers.set(squashKey(lowered), id)
}

export function modelTableOf(catalog) {
  const table = {}
  const identifiers = new Map()
  for (const model of catalog.models) {
    const entry = entryOfCatalogModel(model)
    table[entry.id] = entry
    rememberIdentifier(identifiers, entry.id, entry.id)
    rememberIdentifier(identifiers, entry.name, entry.id)
  }
  return { table, identifiers }
}

function tableCopy(table) {
  return Object.fromEntries(
    Object.entries(table).map(([id, entry]) => [
      id,
      { ...entry, limit: { ...entry.limit }, capabilities: { ...entry.capabilities }, modalities: { ...entry.modalities } },
    ]),
  )
}

function rememberCatalog(uid, record) {
  catalogCache.delete(uid)
  catalogCache.set(uid, record)
  while (catalogCache.size > CATALOG_CACHE_LIMIT) {
    catalogCache.delete(catalogCache.keys().next().value)
  }
}

export async function fetchModelTable({
  credential,
  uid,
  deviceId,
  signal,
  now = Date.now(),
  request = fetchRemoteModels,
} = {}) {
  const cacheKey = String(uid ?? "").trim()
  if (!cacheKey) throw new Error("小艺Work 账号缺少 uid，读不到模型目录")
  const cached = catalogCache.get(cacheKey)
  if (cached) {
    const ttl = cached.failed ? CATALOG_FAILURE_TTL_MS : CATALOG_TTL_MS
    if (now - cached.at < ttl) {
      if (cached.failed) throw new Error(cached.reason)
      return tableCopy(cached.table)
    }
  }
  const pending = catalogPending.get(cacheKey)
  if (pending) return pending

  const task = (async () => {
    try {
      const payload = await request({ credential, uid: cacheKey, deviceId, signal })
      const catalog = parseRemoteCatalog(payload)
      if (catalog.models.length === 0) throw new Error("小艺Work 账号目录为空：上游没有返回任何模型")
      const { table } = modelTableOf(catalog)
      rememberCatalog(cacheKey, { at: now, table, failed: false, reason: "" })
      return tableCopy(table)
    } catch (error) {
      const reason = String(error?.message ?? error)
      rememberCatalog(cacheKey, { at: now, table: {}, failed: true, reason })
      throw error
    }
  })().finally(() => catalogPending.delete(cacheKey))

  catalogPending.set(cacheKey, task)
  return task
}

export function installModelTable(table) {
  installedTable = table && typeof table === "object" ? table : {}
  const identifiers = new Map()
  for (const [id, entry] of Object.entries(installedTable)) {
    rememberIdentifier(identifiers, id, id)
    rememberIdentifier(identifiers, String(entry?.name ?? id), id)
  }
  installedIdentifiers = identifiers
  return installedTable
}

export function sharedModelTable() {
  return installedTable
}

export function modelEntryOf(modelId) {
  return installedTable[modelId] ?? null
}

export function resolveModelId(raw) {
  const asked = String(raw ?? "").trim()
  if (!asked) return installedTable["Auto-Model"] ? "Auto-Model" : Object.keys(installedTable)[0] ?? "Auto-Model"
  if (installedTable[asked]) return asked
  const lowered = asked.toLowerCase()
  const alias = MODEL_ALIASES.get(lowered)
  if (alias) return alias
  return installedIdentifiers.get(lowered) ?? installedIdentifiers.get(squashKey(asked)) ?? asked
}

export function resetModelCatalog() {
  installedTable = Object.freeze({})
  installedIdentifiers = new Map()
  catalogCache.clear()
  catalogPending.clear()
}
