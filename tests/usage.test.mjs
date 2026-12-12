import test from "node:test"
import assert from "node:assert/strict"

import { buildUsage, usageError } from "../src/usage.mjs"
import { normalizeQuota } from "../src/desktop-api.mjs"

const CELIA_ZERO = {
  errorCode: "0",
  errorMessage: "Success",
  celiaPremiumPrivilege: {
    membership: { skuGroupId: "xy_free_benefit", skuGroupName: "小艺体验版", premiumMember: false },
    aiPoints: {
      memberPoints: 0,
      purchasedPoints: 0,
      freePoints: 0,
      compstPoints: 0,
      giftPoints: 0,
      totalPoints: 0,
    },
  },
}

const CELIA_PAID = {
  celiaPremiumPrivilege: {
    membership: { skuGroupId: "xy_premium", skuGroupName: "小艺AI会员", premiumMember: true },
    aiPoints: {
      memberPoints: 100,
      purchasedPoints: 20,
      freePoints: 5,
      compstPoints: 0,
      giftPoints: 0,
      totalPoints: 125,
    },
  },
}

const LEGACY_WITH_TOTAL = {
  privilegeList: [
    { privilegeName: "点数包", privilegeStatus: "Active", total: 1000, remaining: 250, expireTime: "2027-01-01" },
  ],
}

test("额度接口只有余额 → 余额窗口给 balance + balanceText，不编分母", () => {
  const snapshot = normalizeQuota(CELIA_ZERO, null)
  assert.deepEqual(snapshot, { balance: 0, plan: "小艺体验版", premiumMember: false, privileges: [] })

  const usage = buildUsage(snapshot, { accountId: "178******97" })
  assert.deepEqual(usage, {
    plan: "小艺体验版",
    user: "178******97",
    windows: [{ name: "点数", balance: 0, unit: "点数", balanceText: "0" }],
  })
  assert.equal(JSON.stringify(usage).includes("limit"), false, "没有总量就不能出 limit")
})

test("额度接口给了总量与剩余 → 画条，used 是 0–100 的百分数", () => {
  const snapshot = normalizeQuota(CELIA_PAID, LEGACY_WITH_TOTAL)
  assert.equal(snapshot.balance, 125)
  assert.equal(snapshot.plan, "小艺AI会员")
  assert.equal(snapshot.premiumMember, true)
  assert.equal(snapshot.privileges.length, 1)

  const usage = buildUsage(snapshot)
  assert.deepEqual(usage.windows, [
    {
      name: "点数",
      unit: "点数",
      used: 75,
      marker: 75,
      amount: 750,
      limit: 1000,
    },
  ])
  assert.equal(usage.windows[0].marker, usage.windows[0].used)
  assert.equal("balance" in usage, false)
})

test("privilegeList 的 total/quota 缺失或为 0 → 退回余额窗口，不用 0 当分母", () => {
  const cases = [
    [{ privilegeList: [{ privilegeName: "x", remaining: 10 }] }, "点数"],
    [{ privilegeList: [{ privilegeName: "x", total: 0, remaining: 0 }] }, "点数"],
    [{ privilegeList: [{ privilegeName: "x", quota: "abc", remaining: 10 }] }, "点数"],
    [{ privilegeList: null }, "点数"],
  ]
  for (const [legacy, expectedName] of cases) {
    const usage = buildUsage(normalizeQuota(CELIA_ZERO, legacy))
    assert.deepEqual(usage.windows, [{ name: expectedName, balance: 0, unit: "点数", balanceText: "0" }], JSON.stringify(legacy))
  }
})

test("quota 字段与 total 等价；剩余大于总量时夹到总量", () => {
  const usage = buildUsage(
    normalizeQuota(CELIA_ZERO, { privilegeList: [{ quota: 300, remaining: 500 }] }),
  )
  assert.equal(usage.windows[0].limit, 300)
  assert.equal(usage.windows[0].amount, 0)
  assert.equal(usage.windows[0].used, 0)
  assert.equal(usage.windows[0].marker, undefined)
})

test("多个 privilege 条目同单位汇总成一个窗口，不并列多条同 unit 窗口", () => {
  const usage = buildUsage(
    normalizeQuota(CELIA_ZERO, {
      privilegeList: [
        { privilegeName: "点数包", total: 100, remaining: 40 },
        { privilegeName: "赠送包", total: 50, remaining: 50 },
      ],
    }),
  )
  assert.equal(usage.windows.length, 1)
  assert.deepEqual(usage.windows[0], {
    name: "点数",
    unit: "点数",
    amount: 60,
    limit: 150,
    used: 40,
    marker: 40,
  })
})

test("缺少 remaining 的额度包不参与汇总，不按 0 剩余冒充已用", () => {
  const usage = buildUsage(
    normalizeQuota(CELIA_ZERO, {
      privilegeList: [
        { privilegeName: "点数包", total: 100, remaining: 40 },
        { privilegeName: "赠送包", total: 50 },
      ],
    }),
  )
  assert.deepEqual(usage.windows[0], { name: "点数", unit: "点数", amount: 60, limit: 100, used: 60, marker: 60 })
})

test("余额与分项全缺失 → 未提供额度数据，不写 0", () => {
  const snapshot = normalizeQuota({ celiaPremiumPrivilege: { membership: {}, aiPoints: {} } }, null)
  assert.equal(snapshot.balance, null)
  const usage = buildUsage(snapshot)
  assert.deepEqual(usage.windows, [{ name: "点数", unit: "点数", display: "未提供额度数据" }])
})

test("余额是带千分位字符串时按 8.0 归一，balanceText 是纯数字", () => {
  const usage = buildUsage({ balance: "1,235.5", plan: "小艺体验版", privileges: [] })
  assert.deepEqual(usage.windows, [{ name: "点数", balance: 1235.5, unit: "点数", balanceText: "1235.5" }])
})

test("额度响应缺少 celiaPremiumPrivilege → normalizeQuota 返回 null（由调用方报错）", () => {
  assert.equal(normalizeQuota({ errorCode: "0" }), null)
  assert.equal(normalizeQuota(null), null)
})

test("totalPoints 缺失时用五个分项求和；分项缺失忽略", () => {
  const snapshot = normalizeQuota({
    celiaPremiumPrivilege: {
      membership: { skuGroupName: "小艺体验版" },
      aiPoints: { memberPoints: 1.5, purchasedPoints: "2.25", freePoints: 0 },
    },
  })
  assert.equal(snapshot.balance, 3.75)
  assert.equal(snapshot.plan, "小艺体验版")
})

test("没有会员名字时 plan 回退小艺Work；accountId 进 user", () => {
  const usage = buildUsage({ balance: 10, plan: "", privileges: [] }, { accountId: "小艺Work 5621" })
  assert.equal(usage.plan, "小艺Work")
  assert.equal(usage.user, "小艺Work 5621")
  assert.deepEqual(usage.windows, [{ name: "点数", balance: 10, unit: "点数", balanceText: "10" }])
})

test("usageError：只透传宿主认识的 signIn 值", () => {
  assert.deepEqual(usageError("boom"), { error: "boom", windows: [] })
  assert.deepEqual(usageError("boom", { signIn: "expired" }), {
    error: "boom",
    windows: [],
    signIn: "expired",
  })
  assert.equal("signIn" in usageError("boom", { signIn: "other" }), false)
})
