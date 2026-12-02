const POINT_NAME = "点数"
const POINT_UNIT = "点数"

function roundPoints(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return 0
  return Math.round(number * 100) / 100
}

function formatPoints(value) {
  return roundPoints(value).toLocaleString("zh-CN", { maximumFractionDigits: 2 })
}

function windowOf(privilege) {
  const total = Number(privilege?.total ?? privilege?.quota)
  const remaining = Number(privilege?.remaining)
  if (!Number.isFinite(total) || total <= 0) return null
  if (!Number.isFinite(remaining)) return null
  const limit = roundPoints(total)
  const left = roundPoints(Math.min(Math.max(remaining, 0), limit))
  const amount = roundPoints(limit - left)
  const used = limit > 0 ? Math.round((amount / limit) * 10000) / 100 : 0
  const name = String(privilege?.privilegeName ?? "").trim() || POINT_NAME
  return {
    name,
    unit: POINT_UNIT,
    used,
    amount,
    limit,
    display: `已用 ${formatPoints(amount)} / ${formatPoints(limit)} ${POINT_UNIT}`,
  }
}

export function buildUsage(snapshot, { accountId } = {}) {
  const raw = Number(snapshot?.balance)
  const balance = Number.isFinite(raw) ? roundPoints(raw) : 0
  const membershipName =
    typeof snapshot?.plan === "string" ? snapshot.plan.trim() : ""
  const plan = membershipName || "小艺Work"
  const user = accountId ? { user: String(accountId) } : {}

  const windows = (Array.isArray(snapshot?.privileges) ? snapshot.privileges : [])
    .map(windowOf)
    .filter(Boolean)

  if (windows.length > 0) {
    return { plan, ...user, windows }
  }

  return {
    plan,
    ...user,
    windows: [{ name: POINT_NAME, display: formatPoints(balance) }],
  }
}

export function usageError(message, { signIn } = {}) {
  return {
    error: String(message ?? "读取额度失败"),
    windows: [],
    ...(signIn === "expired" || signIn === "kept" || signIn === "renewed" ? { signIn } : {}),
  }
}
