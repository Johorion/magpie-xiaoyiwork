const POINT_NAME = "点数"
const POINT_UNIT = "点数"
const POINT_DISPLAY = Object.freeze({ missing: "未提供额度数据" })
const KILO = 1024
const MEGA = KILO * KILO
const SEPARATOR_PATTERN = /[\s,\u00a0\u2009，]/g
const CURRENCY_PATTERN = /^[$¥￥€£]/
const UNIT_SUFFIX_PATTERN = /^[kKmM]/

export function pointAmountOf(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  if (value === null || value === undefined) return null
  let text = String(value).trim().replace(SEPARATOR_PATTERN, "").replace(CURRENCY_PATTERN, "")
  if (!text) return null
  const suffix = text.match(UNIT_SUFFIX_PATTERN)
  if (suffix !== null) text = text.slice(suffix[0].length)
  const number = Number(text)
  if (!Number.isFinite(number)) return null
  return suffix === null ? number : number * (suffix[0].toLowerCase() === "k" ? KILO : MEGA)
}

function roundPoints(value) {
  return Math.round(value * 100) / 100
}

function pointsText(value) {
  return String(roundPoints(value))
}

function privilegeBudgetOf(privileges) {
  let total = null
  let remaining = null
  for (const privilege of privileges) {
    const limit = pointAmountOf(privilege?.total ?? privilege?.quota)
    const left = pointAmountOf(privilege?.remaining)
    if (limit === null || !(limit > 0) || left === null) continue
    total = (total ?? 0) + limit
    remaining = (remaining ?? 0) + Math.min(Math.max(left, 0), limit)
  }
  return total === null ? null : { total, remaining }
}

export function buildUsage(snapshot, { accountId } = {}) {
  const membershipName = typeof snapshot?.plan === "string" ? snapshot.plan.trim() : ""
  const user = accountId ? { user: String(accountId) } : {}
  const base = { ...(membershipName ? { plan: membershipName } : {}), ...user }
  const budget = privilegeBudgetOf(Array.isArray(snapshot?.privileges) ? snapshot.privileges : [])

  if (budget !== null) {
    const limit = roundPoints(budget.total)
    const amount = roundPoints(budget.total - budget.remaining)
    const used = limit > 0 ? Math.round((amount / limit) * 10000) / 100 : 0
    return {
      ...base,
      windows: [
        {
          name: POINT_NAME,
          unit: POINT_UNIT,
          amount,
          limit,
          used,
          ...(used > 0 ? { marker: used } : {}),
        },
      ],
    }
  }

  const balance = pointAmountOf(snapshot?.balance)
  const windows =
    balance === null
      ? [{ name: POINT_NAME, unit: POINT_UNIT, display: POINT_DISPLAY.missing }]
      : [{ name: POINT_NAME, balance: roundPoints(balance), unit: POINT_UNIT, balanceText: pointsText(balance) }]
  return { ...base, windows }
}

export function usageError(message, { signIn } = {}) {
  return {
    error: String(message ?? "读取额度失败"),
    windows: [],
    ...(signIn === "expired" || signIn === "kept" || signIn === "renewed" ? { signIn } : {}),
  }
}
