
export const CODES = Object.freeze({
  signInRequired: "sign_in_required",
  sessionExpired: "session_expired",
  auditBlocked: "audit_blocked",
  invalidRequest: "invalid_request",
  modelNotFound: "model_not_found",
  concurrencyConflict: "concurrency_conflict",
  insufficientQuota: "insufficient_quota",
  rateLimited: "rate_limited",
  upstreamUnavailable: "upstream_unavailable",
  upstreamTimeout: "upstream_timeout",
  upstreamError: "upstream_error",
  internalError: "internal_error",
  notImplemented: "not_implemented",
})

const VOCAB = new Set(Object.values(CODES))

const SIGN_IN_EVIDENCE =
  /4100403|authFailed|登录(?:态|状态)?(?:已)?(?:过期|失效)|未登录|not signed in|login expired|请重新登录|token\s*(?:is\s*)?expired|session\s*(?:is\s*)?expired|invalid[ _-]?(?:api[ _-]?key|token)|api[ _-]?key[ _-]?validation[ _-]?failed/i

const EVIDENCE_KEYS = [
  "code",
  "type",
  "message",
  "msg",
  "desc",
  "errorMessage",
  "error_message",
  "error_description",
  "error.code",
  "error.type",
  "error.message",
  "error.msg",
  "error.desc",
  "data.message",
  "data.desc",
  "data.error",
]

function valueAt(value, path) {
  let current = value
  for (const part of path.split(".")) {
    if (!current || typeof current !== "object") return undefined
    current = current[part]
  }
  return current
}

function evidenceTextOf(value) {
  if (value === null || value === undefined) return ""
  if (typeof value === "string") return value
  if (typeof value !== "object") return String(value)
  const parts = []
  for (const key of EVIDENCE_KEYS) {
    const found = valueAt(value, key)
    if (typeof found === "string" || typeof found === "number") parts.push(String(found))
  }
  return parts.join(" ")
}

export function hasSignInEvidence(value) {
  return SIGN_IN_EVIDENCE.test(evidenceTextOf(value))
}

function httpStatusOf(value) {
  const numeric = Number(value)
  return Number.isInteger(numeric) && numeric >= 100 && numeric <= 599 ? numeric : 0
}

export class ApiError extends Error {
  constructor(status = 0, code = CODES.upstreamError, message = "", body = null) {
    super(String(message ?? ""))
    this.name = "ApiError"
    this.status = Number(status) || 0
    this.code = code
    this.body = body ?? null
  }
}

function codeOfStatus(status) {
  if (status === 400) return CODES.invalidRequest
  if (status === 401) return CODES.sessionExpired
  if (status === 402) return CODES.insufficientQuota
  if (status === 404) return CODES.modelNotFound
  if (status === 405) return CODES.notImplemented
  if (status === 408) return CODES.upstreamTimeout
  if (status === 409) return CODES.concurrencyConflict
  if (status === 422) return CODES.invalidRequest
  if (status === 429) return CODES.rateLimited
  if (status === 501) return CODES.notImplemented
  if (status === 503) return CODES.upstreamUnavailable
  if (status === 504) return CODES.upstreamTimeout
  if (status >= 500) return CODES.upstreamUnavailable
  return CODES.upstreamError
}

function statusOfCode(code) {
  switch (code) {
    case CODES.signInRequired:
    case CODES.sessionExpired:
      return 401
    case CODES.auditBlocked:
    case CODES.invalidRequest:
      return 400
    case CODES.insufficientQuota:
      return 402
    case CODES.modelNotFound:
      return 404
    case CODES.concurrencyConflict:
      return 409
    case CODES.rateLimited:
      return 429
    case CODES.notImplemented:
      return 501
    case CODES.upstreamUnavailable:
      return 503
    case CODES.upstreamTimeout:
      return 504
    default:
      return 502
  }
}

const DEFAULT_MESSAGES = Object.freeze({
  sign_in_required: "小艺Work 还没有登录凭据，请先在 magpie 里完成一次登录",
  session_expired: "小艺Work 的登录已失效，请重新登录一次",
  audit_blocked: "小艺Work 上游的内容安全审核拦下了这次请求",
  invalid_request: "小艺Work 网关认为这次请求的参数不合法",
  model_not_found: "小艺Work 网关不认识这个模型 id（或该模型对当前账号不可用）",
  concurrency_conflict: "同一小艺Work 账号的并发请求撞车了，稍后重试即可",
  insufficient_quota: "小艺Work 账号的点数/会员权益不足，需要充值或开通会员",
  rate_limited: "小艺Work 网关限流了，请稍后重试",
  upstream_unavailable: "小艺Work 网关暂时不可用",
  upstream_timeout: "小艺Work 网关等待超时",
  upstream_error: "小艺Work 网关返回了错误，且没有给出可分类的原因",
  internal_error: "magpie-xiaoyiwork 插件内部错误（请把这条报给插件作者）",
  not_implemented: "小艺Work 网关不支持这个能力",
})

export function upstreamError(message, status = 0, opts = {}) {
  const text = String(message ?? "").trim() || "小艺Work 网关请求失败，且没有给出原因"
  const numeric = Number(status) || 0
  const code = opts.code && VOCAB.has(opts.code) ? opts.code : codeOfStatus(numeric)
  const err = new ApiError(numeric, code, text, opts.body ?? null)
  if (opts.signIn) err.signIn = opts.signIn
  if (opts.retryAfter) err.retryAfter = String(opts.retryAfter)
  if (opts.internal) err.internal = true
  return err
}

export function errorCode(err) {
  if (!err) return CODES.upstreamError
  if (typeof err.code === "string" && VOCAB.has(err.code)) return err.code
  if (err.signIn === "expired") return CODES.sessionExpired
  if (err.internal) return CODES.internalError
  return codeOfStatus(Number(err.status) || 0)
}

export function chatErrorStatus(err) {
  const status = httpStatusOf(err?.status)
  if (status >= 400) return status
  return statusOfCode(errorCode(err))
}

function signInHeaders(err) {
  const said = String(err?.signIn ?? "").trim()
  if (said === "expired" || said === "kept") return { "x-magpie-sign-in": said }
  const status = httpStatusOf(err?.status)
  if (status === 402) return { "x-magpie-sign-in": "kept" }
  if (status === 401 && errorCode(err) === CODES.sessionExpired) {
    return { "x-magpie-sign-in": "expired" }
  }
  return {}
}

export function errorBody(err) {
  const code = errorCode(err)
  const status = httpStatusOf(err?.status)
  const message = String(err?.message ?? "").trim() || DEFAULT_MESSAGES[code] || DEFAULT_MESSAGES.upstream_error
  return {
    error: {
      type: "upstream_error",
      code,
      status: status >= 400 ? status : statusOfCode(code),
      message,
    },
  }
}

export function errorResponseOf(err, { status } = {}) {
  const payload = errorBody(err)
  const override = httpStatusOf(status)
  const httpStatus = override >= 400 ? override : chatErrorStatus(err)
  payload.error.status = httpStatus
  const headers = {
    "content-type": "application/json; charset=utf-8",
    ...signInHeaders(err),
  }
  if (err?.retryAfter) headers["retry-after"] = String(err.retryAfter)
  return new Response(JSON.stringify(payload), {
    status: httpStatus,
    headers,
  })
}

export function classifyNetworkError(e, { aborted = false, status } = {}) {
  const name = String(e?.name ?? "")
  const kind = aborted
    ? "aborted"
    : name === "TimeoutError" || name === "AbortError"
      ? "timeout"
      : "network"
  return {
    kind,
    code: kind === "network" ? CODES.upstreamUnavailable : CODES.upstreamTimeout,
    status: status ?? (kind === "network" ? 503 : 504),
  }
}

