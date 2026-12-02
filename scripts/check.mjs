#!/usr/bin/env node

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
const ROOT = resolve(process.argv.slice(2).find((arg) => !arg.startsWith("-")) ?? ".")
const results = []
const ok = (cond, name, note = "") => {
  results.push({ level: cond ? "pass" : "fail", name, note })
  return cond
}
const isDisplayName = (v) => /[\u3400-\u9fff]/.test(v) && /[A-Za-z]/.test(v)
const rel = (file) => file.slice(ROOT.length + 1)

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === "node_modules" || e.name === ".git" || e.name === ".agents") return []
    const path = join(dir, e.name)
    return e.isDirectory() ? walk(path) : [path]
  })
}
function filesIn(targets, pattern) {
  return targets.flatMap((t) => {
    const path = join(ROOT, t)
    if (!existsSync(path)) return []
    return (statSync(path).isDirectory() ? walk(path) : [path]).filter((f) => pattern.test(f))
  })
}

let pkg = null
const pkgPath = join(ROOT, "package.json")
if (ok(existsSync(pkgPath), "package.json 存在", "插件必须是一个 npm 包")) {
  try {
    pkg = JSON.parse(readFileSync(pkgPath, "utf8"))
  } catch (e) {
    ok(false, "package.json 可解析", String(e.message ?? e))
  }
}
const entry = pkg?.main ?? (typeof pkg?.exports === "string" ? pkg.exports : pkg?.exports?.["."])
if (pkg) {
  ok(/^(@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/.test(pkg.name ?? ""), "name 是合法 npm slug")
  ok(!!pkg.magpie?.name && pkg.magpie.name !== pkg.name, "magpie.name 不是 npm 包名")
  ok(isDisplayName(String(pkg.magpie?.name ?? "")), "magpie.name 是 <中文> <English> 显示名")
  ok(/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(pkg.version ?? ""), "version 是语义化版本")
  ok(typeof pkg.description === "string" && pkg.description.length >= 20, "description 说得清签入什么")
  ok(pkg.type === "module", "type 是 module（宿主用 import() 加载）")
  ok(Boolean(entry) && existsSync(join(ROOT, String(entry))), "入口文件存在")
  ok(Array.isArray(pkg.files) && pkg.files.length > 0, "files 白名单非空")
  const kw = Array.isArray(pkg.keywords) ? pkg.keywords.map((k) => String(k).toLowerCase()) : []
  ok(kw.includes("opencode"), "keywords 含 opencode")
  ok(kw.some((k) => ["plugin", "auth", "provider"].includes(k)), "keywords 含 plugin / auth / provider")
  ok(kw.some((k) => k === "magpie" || k === "magpie-plugin"), "keywords 含 magpie")
  ok(pkg.license === "MIT", "license 是 MIT")

  const icon = pkg.magpie?.icon
  ok(typeof icon === "string" && /^(https:\/\/|data:image\/)/i.test(icon), "magpie.icon 是 https:// 或 data:image/")
  ok(typeof icon === "string" && icon.length <= (3 << 19), "magpie.icon ≤ 1.5 MB")
  ok(
    Number.isInteger(pkg.magpie?.maxConcurrency) && pkg.magpie.maxConcurrency >= 1 && pkg.magpie.maxConcurrency <= 1000,
    "magpie.maxConcurrency 是 1–1000 的整数",
  )
}
let registry = null
const registryPath = join(ROOT, "registry-entry.json")
if (ok(existsSync(registryPath), "registry-entry.json 存在", "市场条目（宿主运行时不读）")) {
  try {
    registry = JSON.parse(readFileSync(registryPath, "utf8"))
  } catch (e) {
    ok(false, "registry-entry.json 可解析", String(e.message ?? e))
  }
}
if (pkg && registry) {
  ok(registry.package === pkg.name, "registry.package 与 npm 包名一致")
  ok(isDisplayName(String(registry.name ?? "")), "registry.name 是 <中文> <English> 显示名")
  ok(typeof registry.summary?.zh === "string" && typeof registry.summary?.en === "string", "registry 条目有中英双语 summary")
  const config = await import(pathToFileURL(join(ROOT, "src/config.mjs")).href)
  ok(
    registry.icon === pkg.magpie?.icon && config.ICON === registry.icon,
    "config.ICON / package.json.magpie.icon / registry.icon 逐字相同",
  )
}
const licensePath = join(ROOT, "LICENSE")
if (ok(existsSync(licensePath), "LICENSE 文件存在")) {
  const license = readFileSync(licensePath, "utf8")
  ok(/Permission is hereby granted,\s*free of charge/i.test(license), "LICENSE 是 MIT 正文")
  ok(!/^Portions of this/im.test(license), "归属说明没有夹在 LICENSE 里（挪到 NOTICE.md）")
}

if (pkg && ok(existsSync(join(ROOT, "CHANGELOG.md")), "CHANGELOG.md 存在")) {
  const top = /^##\s+([^\s]+)/m.exec(readFileSync(join(ROOT, "CHANGELOG.md"), "utf8"))?.[1] ?? ""
  ok(top.startsWith(pkg.version), "CHANGELOG 顶部版本与 package.json 一致")
}
const SUSPECT = [
  [/eyJhbGciOiJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]{20,}/, "看起来像真的 JWT"],
  [/[Cc]:[\\/]Users[\\/][A-Za-z0-9._-]+/, "硬编码的本机用户路径"],
]
for (const file of filesIn(["index.mjs", "src", "README.md", "docs", "tests", "scripts"], /\.(m?js|ts|json|md)$/)) {
  const text = readFileSync(file, "utf8")
  for (const [re, why] of SUSPECT) {
    const hit = re.exec(text)?.[0]
    if (hit && !/fake|example|placeholder|占位|demo|deadbeef|test-jwt/i.test(hit)) {
      ok(false, `${rel(file)}: ${why}`, `命中的是 ${hit.slice(0, 44)}`)
    }
  }
}
const ISO_STRICT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/
for (const file of filesIn(["src", "index.mjs"], /\.m?js$/)) {
  const text = readFileSync(file, "utf8")
  if (!/usage|windows|aside|resetsAt/.test(text)) continue
  const lines = text.split("\n")
  lines.forEach((line, i) => {
    if (/^\s*(\/\/|\*)/.test(line)) return
    if (/\baside\s*:\s*true\b/.test(line) && /\b(amount|limit)\s*:/.test(lines.slice(i - 6, i + 7).join("\n"))) {
      ok(false, `${rel(file)}:${i + 1} aside 窗口给了 amount/limit`)
    }
    const resetsAtMatch = /\b(resetsAt|runsOutAt)\s*:\s*(["'`])([^"'`\n]{4,60})\2/.exec(line)
    if (resetsAtMatch && /^\d{4}-/.test(resetsAtMatch[3]) && !ISO_STRICT.test(resetsAtMatch[3])) ok(false, `${rel(file)}:${i + 1} ${resetsAtMatch[1]} 不是 ISO 格式`)
  })
}

const indexPath = join(ROOT, "index.mjs")
if (existsSync(indexPath)) {
  const src = readFileSync(indexPath, "utf8")
  ok(!/\bchat\.headers\b\s*:/.test(src), "没有实现 chat.headers")
  ok(!/\bcheckin\s*:/.test(src), "没有实现 auth.checkin（厂商没有签到）")
  ok(!/plugin-market\.json|startSelfRegister/.test(src), "不写 magpie 的市场缓存")
}

const fails = results.filter((r) => r.level === "fail")
console.log(`\n仓库一致性检查 · ${ROOT}\n`)
for (const r of results) {
  console.log(`  ${r.level === "pass" ? "\x1b[32m✓\x1b[0m" : "\x1b[31m✗\x1b[0m"} ${r.name}`)
  if (r.level !== "pass" && r.note) console.log(`      ${r.note}`)
}
console.log(`\n  通过 ${results.length - fails.length} · 失败 ${fails.length}\n`)
process.exit(fails.length ? 1 : 0)
