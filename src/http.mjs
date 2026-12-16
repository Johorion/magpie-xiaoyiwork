
import { API_TIMEOUT_MS, USER_AGENT } from "./config.mjs"
import { ApiError, CODES, classifyNetworkError, hasSignInEvidence } from "./errors.mjs"

export const QUOTA_HINT = /quota|balance|insufficient|余额|积分不足|点数不足|额度不足|权益不足/i
const AUDIT_HINT = /audit|审核不通过|内容审核|安全审核|违规内容|敏感内容/i

const BODY_MESSAGE_KEYS = [
  "message",
  "msg",
  "desc",
  "description",
  "errorMessage",
  "error_description",
  "error.message",
  "error.desc",
  "data.message",
  "data.desc",
  "data.error",
  "error",
]

function stringAt(body, path) {
  let value = body
  for (const part of path.split(".")) {
    if (!value || typeof value !== "object") return ""
    value = value[part]
  }
  return typeof value === "string" && value.trim() ? value.trim() : ""
}

function messageFrom(body, keys) {
  for (const key of keys) {
    const said = stringAt(body, key)
    if (said) return said
  }
  return ""
}

export function upstreamMessageOf(
  body,
  fallback = "上游没有给出原因",
  { keys = BODY_MESSAGE_KEYS, maxText = 300 } = {},
) {
  if (body === null || body === undefined) return fallback
  if (typeof body === "string") {
    const raw = body.trim()
    if (!raw) return fallback
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === "object") {
        const said = messageFrom(parsed, keys)
        if (said) return said
      }
    } catch {
    }
    return raw.slice(0, maxText) || fallback
  }
  if (typeof body !== "object") return fallback
  return messageFrom(body, keys) || fallback
}

function rawTextOf(body) {
  if (!body) return ""
  if (typeof body === "string") return body
  try {
    return JSON.stringify(body)
  } catch {
    return ""
  }
}

function hostOf(url) {
  try {
    return new URL(url).host
  } catch {
    return "上游"
  }
}

function errorFromResponse(status, body, headers) {
  const message = upstreamMessageOf(body, `小艺Work 网关返回 HTTP ${status}`)
  const raw = rawTextOf(body)
  let err

  if (status === 401) {
    const evidence = hasSignInEvidence(body)
    err = new ApiError(401, evidence ? CODES.sessionExpired : CODES.upstreamError, message, body)
    if (evidence) err.signIn = "expired"
  } else if (status === 402) {
    err = new ApiError(402, CODES.insufficientQuota, message, body)
    err.signIn = "kept"
  } else if (status === 403) {
    err = new ApiError(403, CODES.upstreamError, message, body)
  } else if (status === 404) {
    err = new ApiError(404, CODES.upstreamError, message, body)
  } else if (status === 400) {
    const blocked = AUDIT_HINT.test(message) || AUDIT_HINT.test(raw)
    err = new ApiError(400, blocked ? CODES.auditBlocked : CODES.invalidRequest, message, body)
  } else if (status === 405 || status === 501) {
    err = new ApiError(status, CODES.notImplemented, message, body)
  } else if (status === 408 || status === 504) {
    err = new ApiError(status, CODES.upstreamTimeout, message, body)
  } else if (status === 409) {
    err = new ApiError(409, CODES.concurrencyConflict, message, body)
  } else if (status === 422) {
    err = new ApiError(422, CODES.invalidRequest, message, body)
  } else if (status === 429) {
    err = new ApiError(429, CODES.rateLimited, message, body)
  } else if (status >= 500) {
    err = new ApiError(status, CODES.upstreamUnavailable, message, body)
  } else {
    err = new ApiError(status, CODES.upstreamError, message, body)
  }
  if (headers?.get) {
    const retryAfter = headers.get("retry-after")
    if (retryAfter) err.retryAfter = retryAfter
  }
  return err
}

function networkError(e, { url, timeoutMs, aborted }) {
  const host = hostOf(url)
  const { status, code, kind } = classifyNetworkError(e, { aborted, status: 0 })

  if (kind === "aborted") return new ApiError(status, code, `请求 ${host} 已被取消`, null)
  if (kind === "timeout") {
    return new ApiError(status, code, `请求 ${host} 超时：${timeoutMs} ms 内没有响应`, null)
  }
  const sysCode = String(e?.code ?? e?.cause?.code ?? "")
  const name = String(e?.name ?? "")
  return new ApiError(status, code, `连不上 ${host}：${sysCode || name || String(e?.message ?? e)}`, null)
}

export function withTimeout(signal, ms) {
  const deadline = AbortSignal.timeout(ms)
  return signal ? AbortSignal.any([deadline, signal]) : deadline
}

async function readBody(res) {
  const text = await res.text()
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

export async function apiFetch(url, o = {}) {
  const {
    method = "POST",
    json,
    form,
    headers: extra = {},
    signal,
    timeoutMs = API_TIMEOUT_MS,
  } = o

  const isForm = form !== undefined
  const body = isForm ? new URLSearchParams(form).toString() : JSON.stringify(json)

  const headers = {
    accept: "application/json",
    "content-type": isForm ? "application/x-www-form-urlencoded" : "application/json",
    ...extra,
    "user-agent": USER_AGENT,
  }

  try {
    const res = await fetch(url, {
      method: String(method).toUpperCase(),
      headers,
      body,
      signal: withTimeout(signal, timeoutMs),
    })
    const parsed = await readBody(res)
    if (!res.ok) throw errorFromResponse(res.status, parsed, res.headers)
    return parsed
  } catch (e) {
    if (e instanceof ApiError) throw e
    throw networkError(e, { url, timeoutMs, aborted: signal?.aborted === true })
  }
}
