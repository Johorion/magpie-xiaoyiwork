#!/usr/bin/env node

import { readFileSync } from "node:fs"
import { performance } from "node:perf_hooks"

import { modelTableOf, parseRemoteCatalog } from "../src/models.mjs"
import { normalizeQuota } from "../src/desktop-api.mjs"
import { buildUsage } from "../src/usage.mjs"

const capture = JSON.parse(
  readFileSync(new URL("../docs/reverse/xiaoyiwork/captures/models-20261209.json", import.meta.url), "utf8"),
)
const quota = JSON.parse(
  readFileSync(new URL("../docs/reverse/xiaoyiwork/captures/billing-20261209.json", import.meta.url), "utf8"),
)
const snapshot = normalizeQuota(quota, { privilegeList: [] })

const measure = (label, rounds, task) => {
  for (let index = 0; index < 200; index += 1) task()
  const started = performance.now()
  for (let index = 0; index < rounds; index += 1) task()
  const perCall = (performance.now() - started) / rounds
  console.log(`${label}\t${perCall.toFixed(4)} ms/call\t${rounds} rounds`)
}

measure("catalog parse + table build", 20000, () => modelTableOf(parseRemoteCatalog(capture)))
measure("quota build", 20000, () => buildUsage(snapshot, { accountId: "小艺Work 5621" }))
