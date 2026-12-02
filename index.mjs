import {
  PROVIDER,
  PROVIDER_NAME,
  PROVIDER_WEBSITE,
  SDK,
  API_BASE,
  MAX_CONCURRENCY,
  USER_AGENT,
  ICON,
} from "./src/config.mjs"
import {
  fetchModelTable,
  installModelTable,
  modelEntryOf,
  resolveModelId,
  sharedModelTable,
} from "./src/models.mjs"
import { forwardChat, modelsResponse, fresherCredential } from "./src/gateway.mjs"
import { importFromClient, refreshAccount } from "./src/auth.mjs"
import { beginBrowserLogin } from "./src/browser-login.mjs"
import { READERS } from "./src/client-store.mjs"
import { fetchQuota } from "./src/desktop-api.mjs"
import { buildUsage, usageError } from "./src/usage.mjs"
import { CODES, upstreamError, errorResponseOf } from "./src/errors.mjs"
import { credentialOf, uidOf, deviceIdOf } from "./src/identity.mjs"
import { EXPORT_ACTION_ID, exportAccountsAction, withExportAction } from "./src/export-accounts.mjs"

function usageErrorFrom(error) {
  const status = Number(error?.status) || 0
  if (Number(error?.upstreamStatus) === 403 || status === 403) {
    const said = String(error?.message ?? "").trim() || "上游没有给出原因"
    return usageError(`小艺Work 拒绝了额度查询（权益/权限不足，HTTP 403）：${said}`)
  }
  if (status === 401) {
    return usageError("小艺Work 登录已过期，请重新登录一次", { signIn: "expired" })
  }
  return usageError(String(error?.message ?? error))
}

const LOCAL_IDENTITY_TTL_MS = 5 * 60_000
const LOCAL_IDENTITY_FAILURE_TTL_MS = 30_000
const LOCAL_IDENTITY_FAILURE_LIMIT = 64

const localUidOf = async (readers = READERS) => {
  for (const read of [readers?.readBusinessCredential, readers?.readAuthSession]) {
    if (typeof read !== "function") continue
    try {
      const found = await read()
      const uid = String(found?.uid || found?.user?.uid || "").trim()
      if (uid) return uid
    } catch {
    }
  }
  return ""
}

const localDeviceIdOf = async (uid, readers = READERS) => {
  const id = String(uid ?? "").trim()
  if (!id) return ""
  try {
    if (typeof readers?.deviceIdFor !== "function") return ""
    return String((await readers.deviceIdFor(id)) || "").trim()
  } catch {
    return ""
  }
}

const createLocalIdentityStore = () => {
  let memo = null
  let now = () => Date.now()
  const failures = new Map()

  const cachedLocalIdentity = (knownUid, wantDevice, owner) => {
    if (!memo) return null
    if (now() - memo.at >= LOCAL_IDENTITY_TTL_MS) return null
    if (wantDevice && !memo.deviceId) return null
    if (knownUid && memo.uid && memo.uid !== knownUid) return null
    if (owner && memo.owner && memo.owner !== owner) return null
    return memo
  }

  const rememberFailure = (failureKey, at) => {
    failures.delete(failureKey)
    failures.set(failureKey, at)
    while (failures.size > LOCAL_IDENTITY_FAILURE_LIMIT) {
      failures.delete(failures.keys().next().value)
    }
  }

  const readLocalIdentity = async (knownUid, readers, wantDevice, owner) => {
    const hit = cachedLocalIdentity(knownUid, wantDevice, owner)
    if (hit) return hit
    const at = now()
    const failureKey = String(owner || knownUid || "unknown")
    const failedAt = failures.get(failureKey)
    if (failedAt && at - failedAt < LOCAL_IDENTITY_FAILURE_TTL_MS) {
      return null
    }

    const uid = String(knownUid ?? "").trim() || (await localUidOf(readers))
    const deviceId = wantDevice && uid ? await localDeviceIdOf(uid, readers) : ""
    if (uid && (!wantDevice || deviceId)) {
      memo = { uid, deviceId, at, owner }
      failures.delete(failureKey)
      return memo
    }
    memo = null
    rememberFailure(failureKey, at)
    return uid ? { uid, deviceId } : null
  }

  const withLocalIdentity = async (auth, readers = READERS) => {
    const base = auth && typeof auth === "object" ? auth : {}
    const storedUid = base.uid
    const hasUid = typeof storedUid === "string" ? storedUid.trim() !== "" : Boolean(storedUid)
    const access = typeof base.access === "string" ? base.access.trim() : base.access
    const key = typeof base.key === "string" ? base.key.trim() : base.key
    const hasCredential = Boolean(access || key)

    const storedDeviceId = base.metadata?.deviceId
    const hasDeviceId =
      typeof storedDeviceId === "string" ? storedDeviceId.trim() !== "" : Boolean(storedDeviceId)

    const metadata =
      base.metadata && typeof base.metadata === "object" ? base.metadata : {}

    if ((hasUid && hasDeviceId) || !hasCredential) {
      return {
        ...base,
        ...(hasUid ? { uid: storedUid } : {}),
        metadata: {
          ...metadata,
          ...(hasDeviceId ? { deviceId: storedDeviceId } : {}),
        },
      }
    }

    const wantDevice = !hasDeviceId
    const knownUid = hasUid ? String(storedUid).trim() : ""
    const owner = hasUid ? String(storedUid) : String(key || access || "")
    const identity = await readLocalIdentity(knownUid, readers, wantDevice, owner)
    const uid = hasUid ? storedUid : identity?.uid || ""
    const deviceId = hasDeviceId ? storedDeviceId : identity?.deviceId || ""

    return {
      ...base,
      ...(hasUid || uid ? { uid } : {}),
      metadata: {
        ...metadata,
        ...(hasDeviceId || deviceId ? { deviceId } : {}),
      },
    }
  }

  return {
    withLocalIdentity,
    cache: Object.freeze({
      clear() {
        memo = null
        failures.clear()
      },
      setClock(clock) {
        now = typeof clock === "function" ? clock : () => Date.now()
      },
      seed(entry) {
        memo = entry && typeof entry === "object" ? { ...entry } : null
        failures.clear()
      },
      peek() {
        return memo
      },
    }),
  }
}

const defaultLocalIdentityStore = createLocalIdentityStore()

export const XiaoyiWorkPlugin = async (_ctx = {}, options = {}) => {
  const asked = Number(options?.maxConcurrency)
  const maxConcurrency =
    Number.isInteger(asked) && asked > 0 ? Math.min(asked, 1000) : MAX_CONCURRENCY

  const localReaders = {
    ...READERS,
    ...(options?.__localReaders && typeof options.__localReaders === "object"
      ? options.__localReaders
      : {}),
  }
  const localIdentityStore = createLocalIdentityStore()

  return {
    config: async (cfg) => {
      cfg.provider ??= {}
      const own = cfg.provider[PROVIDER] ?? {}
      cfg.provider[PROVIDER] = {
        ...own,
        name: own.name ?? PROVIDER_NAME,
        npm: own.npm ?? SDK,
        api: own.api ?? API_BASE,
        searches: own.searches ?? false,
        website: own.website ?? PROVIDER_WEBSITE,
        ...(own.models ? { models: own.models } : {}),
      }
    },

    auth: {
      provider: PROVIDER,
      icon: ICON,
      maxConcurrency,
      refreshLead: 24 * 3600_000,
      keepAlive: true,

      methods: [
        {
          type: "oauth",
          label: "浏览器登录",
          labels: { en: "Sign in with a browser" },
          async authorize(_inputs, opts = {}) {
            try {
              return await beginBrowserLogin({ signal: opts?.signal })
            } catch (e) {
              return { type: "failed", error: String(e?.message ?? e) }
            }
          },
        },

        {
          type: "api",
          keyless: true,
          label: "从本机导入",
          labels: { en: "Import from this computer" },
          async authorize(_inputs, opts = {}) {
            try {
              return await importFromClient({ signal: opts?.signal })
            } catch (e) {
              return { type: "failed", error: String(e?.message ?? e) }
            }
          },
        },
      ],

      async refresh(auth, _provider) {
        return await refreshAccount(auth)
      },

      async loader(getAuth, _provider) {
        return {
          baseURL: API_BASE,
          apiKey: "",
          headers: { "user-agent": USER_AGENT },

          async fetch(input, init) {
            const url =
              typeof input === "string"
                ? input
                : input instanceof URL
                  ? input.toString()
                  : input?.url ?? ""
            const request = input instanceof Request ? input : null
            const method = String(init?.method ?? request?.method ?? "GET").toUpperCase()

            let path = url
            try {
              path = new URL(url, "https://placeholder.invalid").pathname
            } catch {
              path = url.split("?")[0]
            }

            if (method === "GET" && /(?:^|\/)models\/?$/.test(path)) {
              return modelsResponse(sharedModelTable())
            }

            if (!(method === "POST" && /\/chat\/completions\/?$/.test(path))) {
              const err = upstreamError(
                `该端点没有实现：${method} ${url}。本插件只提供 /chat/completions 与 /models。`,
                501,
                { code: CODES.notImplemented },
              )
              return errorResponseOf(err)
            }

            try {
              let body = init?.body ?? (request ? await request.text() : undefined)
              if (body instanceof Uint8Array) body = new TextDecoder().decode(body)
              if (body && typeof body === "object" && !(body instanceof Uint8Array)) {
                if (typeof body.getReader === "function") body = await new Response(body).text()
                else if (!(body instanceof ArrayBuffer) && typeof body !== "string") {
                  body = JSON.stringify(body)
                }
              }

              const auth = await localIdentityStore.withLocalIdentity(await getAuth(), localReaders)
              if (auth?.key && (!auth?.uid || !auth?.metadata?.deviceId)) {
                return errorResponseOf(
                  upstreamError("本机身份读取失败：请打开小艺Work 客户端后再试", 401, {
                    code: CODES.signInRequired,
                    signIn: "kept",
                  }),
                )
              }
              return await forwardChat({
                body,
                auth,
                getAuth,
                signal: init?.signal ?? request?.signal,
                stream: undefined,
                readLocalCredential: localReaders.readBusinessCredential,
              })
            } catch (e) {
              return errorResponseOf(e)
            }
          },
        }
      },

      async usage(getAuth, _provider, opts = {}) {
        const auth = await localIdentityStore.withLocalIdentity(await getAuth(), localReaders)
        const credential = credentialOf(auth, "access")
        const uid = uidOf(auth)
        if (!credential || !uid) return withExportAction(usageError("小艺Work 未登录"))

        const quotaOf = (snapshot) =>
          fetchQuota({
            credential: credentialOf(snapshot, "access"),
            uid: uidOf(snapshot),
            deviceId: deviceIdOf(snapshot),
            signal: opts?.signal,
          })
        try {
          const entitlement403 = (err) => Number(err?.upstreamStatus) === 403
          let used = auth
          let outcome = await Promise.allSettled([quotaOf(auth)]).then(([result]) => result)
          if (
            outcome.status === "rejected" &&
            Number(outcome.reason?.status) === 401 &&
            !entitlement403(outcome.reason)
          ) {
            const fresher = await fresherCredential(
              auth,
              getAuth,
              localReaders.readBusinessCredential,
            )
            if (fresher) {
              used = fresher
              outcome = (await Promise.allSettled([quotaOf(fresher)]))[0]
            }
          }

          if (outcome.status === "rejected") {
            return withExportAction(usageErrorFrom(outcome.reason))
          }

          return withExportAction(
            buildUsage(outcome.value, { accountId: used?.accountId ?? auth?.accountId }),
          )
        } catch (e) {
          return withExportAction(usageErrorFrom(e))
        }
      },

      async action(_getAuth, _provider, actionOptions = {}) {
        return exportAccountsAction({
          ...actionOptions,
          id: actionOptions?.id ?? EXPORT_ACTION_ID,
          providers: [PROVIDER],
          home: options.homeDirectory,
        })
      },
    },

    provider: {
      id: PROVIDER,

      async models(_fallback, { auth: currentAuth, signal } = {}) {
        const snapshot = await localIdentityStore.withLocalIdentity(currentAuth, localReaders)
        const credential = credentialOf(snapshot, "access")
        const uid = uidOf(snapshot)
        if (!credential || !uid) {
          throw upstreamError("小艺Work 还没有登录凭据，读不到模型目录：请先完成一次登录", 401, {
            code: CODES.signInRequired,
          })
        }
        const table = await fetchModelTable({
          credential,
          uid,
          deviceId: deviceIdOf(snapshot),
          signal,
        })
        installModelTable(table)
        return table
      },
    },
  }
}

export const _internal = Object.freeze({
  withLocalIdentity: defaultLocalIdentityStore.withLocalIdentity,
  localIdentityCache: defaultLocalIdentityStore.cache,
  modelEntryOf,
  resolveModelId,
})
