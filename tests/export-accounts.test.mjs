import test from "node:test"
import assert from "node:assert/strict"
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { XiaoyiWorkPlugin } from "../index.mjs"
import {
  EXPORT_ACTION,
  accountsPayloadOf,
  exportAccountsMessage,
  exportAccountsToFile,
  readProviderStore,
} from "../src/export-accounts.mjs"

const SAMPLE = {
  xiaoyiwork: {
    type: "oauth",
    access: "fake-access-primary",
    refresh: "fake-refresh-primary",
    expires: 1_796_786_333_000,
    accountId: "primary@example.com",
    uid: "10001",
    metadata: { deviceId: "device-1", source: "browser" },
  },
  "xiaoyiwork#1a2b3c": {
    type: "oauth",
    access: "fake-access-second",
    refresh: "",
    expires: 1_796_786_333_000,
    accountId: "second@example.com",
    uid: "10002",
    metadata: { deviceId: "device-2", source: "local" },
  },
  qoder: { type: "oauth", access: "other-provider" },
}

function sandbox(store = SAMPLE) {
  const home = mkdtempSync(join(tmpdir(), "magpie-export-"))
  const configHome = join(home, ".config")
  mkdirSync(join(configHome, "magpie"), { recursive: true })
  writeFileSync(join(configHome, "magpie", "plugin-auth.json"), JSON.stringify(store))
  return { home, configHome, env: { XDG_CONFIG_HOME: configHome }, cleanup: () => rmSync(home, { recursive: true, force: true }) }
}

test("导出动作的 id、label 与确认文案", async () => {
  assert.equal(EXPORT_ACTION.id, "export-accounts")
  assert.equal(EXPORT_ACTION.label, "导出账号")
  assert.equal(EXPORT_ACTION.confirm, "导出包含有效登录凭据，确认导出？")
  const plugin = await XiaoyiWorkPlugin({}, {})
  const usage = await plugin.auth.usage(async () => ({}))
  assert.equal(usage.actions[0].id, "export-accounts")
})

test("整渠道导出：只取 xiaoyiwork 与 xiaoyiwork#*，字段原样", () => {
  const box = sandbox()
  try {
    const { entries } = readProviderStore({ providers: ["xiaoyiwork"], home: box.home, env: box.env })
    assert.equal(entries.length, 2)
    const payload = accountsPayloadOf(entries, ["xiaoyiwork"])
    assert.deepEqual(Object.keys(payload), ["xiaoyiwork"])
    assert.deepEqual(Object.keys(payload.xiaoyiwork).sort(), ["primary@example.com", "second@example.com"])
    assert.deepEqual(payload.xiaoyiwork["primary@example.com"], SAMPLE.xiaoyiwork)
    assert.equal(payload.xiaoyiwork["second@example.com"].metadata.deviceId, "device-2")
  } finally {
    box.cleanup()
  }
})

test("账号库按 APPDATA 回退", () => {
  const home = mkdtempSync(join(tmpdir(), "magpie-export-"))
  try {
    const appData = join(home, "Roaming")
    mkdirSync(join(appData, "magpie"), { recursive: true })
    writeFileSync(join(appData, "magpie", "plugin-auth.json"), JSON.stringify({ xiaoyiwork: SAMPLE.xiaoyiwork }))
    const { file, entries } = readProviderStore({ providers: ["xiaoyiwork"], home, env: { APPDATA: appData } })
    assert.equal(file, join(appData, "magpie", "plugin-auth.json"))
    assert.equal(entries.length, 1)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test("导出文件：文件名、内容与权限", () => {
  const box = sandbox()
  try {
    const { entries } = readProviderStore({ providers: ["xiaoyiwork"], home: box.home, env: box.env })
    const now = () => new Date(2026, 11, 9, 14, 5, 6).getTime()
    const result = exportAccountsToFile({ providers: ["xiaoyiwork"], entries, home: box.home, now, platform: "linux" })
    assert.equal(result.count, 2)
    assert.match(result.file, /magpie-xiaoyiwork-accounts-20261209-140506\.json$/)
    const content = JSON.parse(readFileSync(result.file, "utf8"))
    assert.equal(Object.keys(content.xiaoyiwork).length, 2)
    assert.equal(content.xiaoyiwork["primary@example.com"].access, "fake-access-primary")
    if (process.platform !== "win32") assert.equal(statSync(result.file).mode & 0o777, 0o600)
  } finally {
    box.cleanup()
  }
})

test("消息包含数量、路径与凭据提示，且不超过 300 字符", () => {
  const box = sandbox()
  try {
    const { message } = exportAccountsMessage({
      providers: ["xiaoyiwork"],
      home: box.home,
      env: box.env,
      now: () => new Date(2026, 11, 9, 14, 5, 6).getTime(),
      platform: "linux",
    })
    assert.match(message, /^已导出 2 个账号到 .*magpie-xiaoyiwork-accounts-20261209-140506\.json/)
    assert.match(message, /含有效登录凭据，请妥善保管/)
    assert.ok(message.length <= 300)
  } finally {
    box.cleanup()
  }
})

test("没有账号时返回提示，不写文件", () => {
  const box = sandbox({ qoder: { type: "oauth", access: "other" } })
  try {
    const { message } = exportAccountsMessage({ providers: ["xiaoyiwork"], home: box.home, env: box.env })
    assert.equal(message, "没有可导出的账号")
    assert.equal(existsSync(join(box.home, "Downloads")), false)
  } finally {
    box.cleanup()
  }
})

test("写失败时抛错，action 返回明确错误", async () => {
  const box = sandbox()
  try {
    const { entries } = readProviderStore({ providers: ["xiaoyiwork"], home: box.home, env: box.env })
    assert.throws(
      () => exportAccountsToFile({ providers: ["xiaoyiwork"], entries, home: box.home, writeFile: () => { throw new Error("EACCES: permission denied") } }),
      /permission denied/,
    )
    const blocked = sandbox()
    try {
      writeFileSync(join(blocked.home, "Downloads"), "not a directory")
      process.env.XDG_CONFIG_HOME = blocked.configHome
      const plugin = await XiaoyiWorkPlugin({}, { homeDirectory: blocked.home })
      const result = await plugin.auth.action(async () => ({}), {}, { id: "export-accounts" })
      assert.match(result.message, /^导出失败：.+/)
    } finally {
      blocked.cleanup()
    }
  } finally {
    delete process.env.XDG_CONFIG_HOME
    box.cleanup()
  }
})

test("未知动作返回明确提示", async () => {
  const plugin = await XiaoyiWorkPlugin({}, {})
  const result = await plugin.auth.action(async () => ({}), {}, { id: "nope" })
  assert.match(result.message, /未知动作/)
})
