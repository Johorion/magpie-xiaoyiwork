import { readFileSync } from "node:fs"
import { randomBytes } from "node:crypto"

const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
const provider = manifest.magpie?.providers?.xiaoyiwork ?? {}

export const PROVIDER = String(provider.id ?? "xiaoyiwork")

export const PROVIDER_NAME = String(provider.name ?? "小艺Work")

export const PROVIDER_WEBSITE = String(provider.website ?? "")

export const SDK = String(provider.npm ?? "@ai-sdk/openai-compatible")

export const GATEWAY_ORIGIN = String(provider.origin ?? "https://hag-drcn.op.dbankcloud.com")

const CELIA_API_PATH = "/celia/v1/sse-api"

export const API_BASE = GATEWAY_ORIGIN + CELIA_API_PATH

export const CHAT_PATH = "/chat/completions"

export const CLIENT_ID = "6917612679526496902"

export const BUSINESS_ID = "WINPC_XIAOYI_WORK"

export const REQUEST_FROM = "xiaoyiWork"

export const CLIENT_VERSION = "1.0.0"

export const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) XiaoyiWork/0.7.7 Chrome/152.0.7977.130 Electron/44.7.0 Safari/537.36"

export const API_TIMEOUT_MS = 20_000

export const MAX_CONCURRENCY = Number(
  provider.maxConcurrency ?? manifest.magpie?.maxConcurrency ?? 1,
)

const ASSUMED_CREDENTIAL_LIFETIME_MS = 7 * 24 * 3600 * 1000

export function credentialExpiryMs(validTimeSec, createdAt = 0) {
  const sec = Number(validTimeSec)
  if (Number.isFinite(sec) && sec > 0) return sec * 1000
  const created = Number(createdAt)
  return Number.isFinite(created) && created > 0 ? created + ASSUMED_CREDENTIAL_LIFETIME_MS : 0
}

export function validTimeSecOf(ms) {
  return Math.floor(Number(ms) / 1000)
}

export const CHAT_TIMEOUT_MS = 10 * 60_000

export const ICON = String(manifest.magpie?.icon ?? "")

export function randomTraceId() {
  return randomBytes(16).toString("hex")
}
