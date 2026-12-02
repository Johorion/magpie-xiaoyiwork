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

test("额度接口只有余额 → 文字窗口只显示余额，不编分母", () => {
  const snapshot = normalizeQuota(CELIA_ZERO, null)
  assert.deepEqual(snapshot, { balance: 0, plan: "小艺体验版", premiumMember: false, privileges: [] })

  const usage = buildUsage(snapshot, { accountId: "178******97" })
  assert.deepEqual(usage, {
    plan: "小艺体验版",
    user: "178******97",
    windows: [{ name: "点数", display: "0" }],
  })
  assert.equal("balance" in usage, false)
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
      name: "点数包",
      unit: "点数",
      used: 75,
      amount: 750,
      limit: 1000,
      display: "已用 750 / 1,000 点数",
    },
  ])
  assert.equal("balance" in usage, false)
})

test("privilegeList 的 total/quota 缺失或为 0 → 退回文字窗口，不用 0 当分母", () => {
  const cases = [
    [{ privilegeList: [{ privilegeName: "x", remaining: 10 }] }, "点数"],
    [{ privilegeList: [{ privilegeName: "x", total: 0, remaining: 0 }] }, "点数"],
    [{ privilegeList: [{ privilegeName: "x", quota: "abc", remaining: 10 }] }, "点数"],
    [{ privilegeList: null }, "点数"],
  ]
  for (const [legacy, expectedName] of cases) {
    const usage = buildUsage(normalizeQuota(CELIA_ZERO, legacy))
    assert.deepEqual(usage.windows, [{ name: expectedName, display: "0" }], JSON.stringify(legacy))
  }
})

test("quota 字段与 total 等价；剩余大于总量时夹到总量", () => {
  const usage = buildUsage(
    normalizeQuota(CELIA_ZERO, { privilegeList: [{ quota: 300, remaining: 500 }] }),
  )
  assert.equal(usage.windows[0].limit, 300)
  assert.equal(usage.windows[0].amount, 0)
  assert.equal(usage.windows[0].used, 0)
})

test("多个 privilege 条目 → 多个窗口，名字用接口的 privilegeName", () => {
  const usage = buildUsage(
    normalizeQuota(CELIA_ZERO, {
      privilegeList: [
        { privilegeName: "点数包", total: 100, remaining: 40 },
        { privilegeName: "赠送包", total: 50, remaining: 50 },
      ],
    }),
  )
  assert.equal(usage.windows.length, 2)
  assert.deepEqual(usage.windows.map((window) => window.name), ["点数包", "赠送包"])
  assert.equal(usage.windows[0].used, 60)
  assert.equal(usage.windows[1].used, 0)
})

test("额度响应缺少 celiaPremiumPrivilege → normalizeQuota 返回 null（由调用方报错）", () => {
  assert.equal(normalizeQuota({ errorCode: "0" }), null)
  assert.equal(normalizeQuota(null), null)
})

test("totalPoints 缺失时用五个分项求和；分项缺失按 0", () => {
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
  assert.deepEqual(usage.windows, [{ name: "点数", display: "10" }])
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
