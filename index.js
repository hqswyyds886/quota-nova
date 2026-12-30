/**
 * QuotaNova — 多账号额度可视化与调度层（DeepSeek Harness 插件）
 *
 * 独立项目。参考了 @huai_xin/dsh-workbuddy 的账号池模型
 * （accounts / meta / refreshInFlight 单飞续期），通过它的公开模块读取
 * 账号列表与令牌，并在运行时为其 adapter 增加「优先账号」调度能力。
 * 本插件自身不持有任何凭据。
 *
 * 设计红线（避免多客户端刷新同一 refresh token 互相顶号）：
 *   1. 不自持凭据、不写上游的 credentials.json / accounts-*.json。
 *   2. 余额查询是纯只读：复用上游当前 access token 调 get-user-resource；
 *      只有上游回 401/403 时才调用上游自己的 refreshRegion 单飞续期一次。
 *   3. 优先选号通过运行时包装 adapter.accountOrder() 实现，不改 node_modules，
 *      上游升级后仍可回退到原始顺序。
 *   4. 上游缺失/改名时安静降级，不影响任何其它插件加载。
 *
 * HTTP 路由（同源、由宿主 webServer 默认 'required' 会话鉴权保护）：
 *   GET  /quota-nova/state                         各账号昵称、余额、当前调度账号
 *   POST /quota-nova/prefer {provider, account}    设置优先账号（"" 或 "auto" = 自动）
 *   POST /quota-nova/refresh                       清缓存并重读
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const name = 'quota-nova'
export const inject = ['webServer']

const ROUTE_PREFIX = '/quota-nova'
const TARGET_PKG = '@huai_xin/dsh-workbuddy'
const STATE_TTL_MS = 30_000
const USER_RESOURCE_PATH = '/v2/billing/meter/get-user-resource'
const METER_TIMEOUT_MS = 30_000

/* ───────────────────────── 配置与持久化 ───────────────────────── */

function dshHome() {
  return typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.length > 0
    ? process.env.DSH_HOME
    : join(homedir(), '.dsh')
}

const DATA_DIR = () => join(dshHome(), 'quota-nova')
const CONFIG_FILE = () => join(DATA_DIR(), 'config.json')
const LEGACY_PREFS = () => join(dshHome(), 'dsh-workbuddy', 'pill-prefs.json')

/** 偏好：{ version: 1, preferred: { cn: '<accountId>' | '' } } */
function normalisePreferred(raw) {
  const out = {}
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string') out[key] = value
  }
  return out
}

function readConfig() {
  try {
    const parsed = JSON.parse(readFileSync(CONFIG_FILE(), 'utf8'))
    if (typeof parsed === 'object' && parsed !== null && parsed.preferred !== undefined) {
      return { version: 1, preferred: normalisePreferred(parsed.preferred) }
    }
  } catch { /* 首次运行：尝试从旧版本插件迁移 */ }
  try {
    const legacy = JSON.parse(readFileSync(LEGACY_PREFS(), 'utf8'))
    if (typeof legacy === 'object' && legacy !== null && legacy.regions !== undefined) {
      const migrated = { version: 1, preferred: normalisePreferred(legacy.regions) }
      writeConfig(migrated)
      return migrated
    }
  } catch { /* 无旧配置 */ }
  return { version: 1, preferred: {} }
}

function writeConfig(config) {
  try {
    mkdirSync(DATA_DIR(), { recursive: true })
    const staging = join(DATA_DIR(), `.config.${process.pid}.tmp`)
    writeFileSync(staging, JSON.stringify({ version: 1, preferred: config.preferred }, null, 2) + '\n', { mode: 0o600 })
    renameSync(staging, CONFIG_FILE())
    return true
  } catch {
    return false
  }
}

/* ───────────────────────── 上游适配层 ───────────────────────── */

/**
 * 动态导入 WorkBuddy 插件的账号模块。失败返回 { error }，调用方安静降级。
 * 这里与上游共用同一个模块实例，因此也共用同一个 refreshInFlight 单飞锁。
 */
async function loadUpstream() {
  try {
    const pkgUrl = import.meta.resolve(`${TARGET_PKG}/package.json`)
    const pool = await import(new URL('./src/account/pool.js', pkgUrl).href)
    const auth = await import(new URL('./src/account/auth.js', pkgUrl).href)
    const regionsMod = await import(new URL('./src/core/regions.js', pkgUrl).href)
    return {
      listAccounts: pool.listAccounts,
      accountSlots: pool.accountSlots,
      accountOf: auth.accountOf,
      readMeta: auth.readMeta,
      readToken: auth.readToken,
      refreshRegion: auth.refreshRegion,
      REGIONS: regionsMod.REGION_MAP ?? regionsMod.REGIONS,
    }
  } catch (error) {
    return { error: String(error?.message ?? error) }
  }
}

/** 在宿主 llm 运行时里找到某个 provider 当前注册的 adapter 实例。 */
function adapterFor(llm, provider) {
  try {
    if (llm === undefined || llm === null) return undefined
    const map = llm.adapters
    if (!(map instanceof Map)) return undefined
    return map.get(provider)?.adapter
  } catch {
    return undefined
  }
}

/* ───────────────────────── 余额（只读） ───────────────────────── */

function preciseNumber(source, key) {
  const precise = source?.[`${key}Precise`]
  if (typeof precise === 'string') {
    const parsed = Number.parseFloat(precise)
    if (Number.isFinite(parsed)) return parsed
  }
  if (typeof precise === 'number' && Number.isFinite(precise)) return precise
  const raw = source?.[key]
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : 0
}

function stringField(source, key) {
  return typeof source?.[key] === 'string' ? source[key] : ''
}

function packageActive(entry, now) {
  if (entry?.Status === 3) return false
  const expired = Date.parse(stringField(entry, 'ExpiredTime').replace(' ', 'T'))
  if (Number.isFinite(expired) && now >= expired) return false
  const deductionEnd = typeof entry?.DeductionEndTime === 'number' ? entry.DeductionEndTime : 0
  if (deductionEnd > 0 && now >= deductionEnd) return false
  return true
}

function attributeOf(entry, key) {
  const attributes = entry?.AccountAttributes
  if (!Array.isArray(attributes)) return ''
  for (const attribute of attributes) {
    if (attribute?.Key !== key) continue
    if (typeof attribute.Value === 'string') return attribute.Value
    if (typeof attribute.Value === 'number') return String(attribute.Value)
  }
  return ''
}

const round = (value) => Math.round(value * 100) / 100

function parseCredits(json) {
  const accounts = json?.data?.Response?.Data?.Accounts
  if (!Array.isArray(accounts)) return { ok: false, reason: '余额响应无法解析' }
  const now = Date.now()
  let total = 0
  let daily = 0
  let packages = 0
  for (const entry of accounts) {
    if (typeof entry !== 'object' || entry === null) continue
    if (!packageActive(entry, now)) continue
    const remaining = preciseNumber(entry, 'CycleCapacityRemain') ?? preciseNumber(entry, 'CapacityRemain') ?? 0
    total += remaining
    if (attributeOf(entry, 'grantSource').startsWith('daily')) daily += remaining
    packages += 1
  }
  return { ok: true, total: round(total), daily: round(daily), packages }
}

/**
 * 只读查询一个账号余额。
 * 直接复用插件当前 access token（readToken 不触发刷新）；只有上游 401/403 时
 * 才请求上游 refreshRegion 单飞续期一次，再重试一次。
 */
async function readCredits(ctx, upstream, provider, slot) {
  const request = async () => {
    const token = await upstream.readToken(ctx, slot)
    if (typeof token !== 'string' || token === '') return { token: '', status: 0, json: null }
    try {
      const response = await fetch(`${provider.endpoint}${USER_RESOURCE_PATH}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'X-Domain': provider.apiDomain,
          'X-Product': 'SaaS',
          'X-Product-Code': 'workbuddy',
          'User-Agent': provider.userAgent,
        },
        body: '{}',
        signal: AbortSignal.timeout(METER_TIMEOUT_MS),
      })
      let json = null
      try { json = await response.json() } catch { json = null }
      return { token, status: response.status, json }
    } catch (error) {
      return { token, status: 0, json: null, error: String(error?.message ?? error) }
    }
  }
  let result = await request()
  if (result.token === '') return { ok: false, reason: '未登录' }
  if (result.status === 401 || result.status === 403) {
    try { await upstream.refreshRegion(ctx, slot, { rotate: true }) } catch { /* 续期失败按下方报错 */ }
    result = await request()
  }
  if (result.status === 0) return { ok: false, reason: result.error ? `网络错误：${result.error}` : '无响应' }
  if (result.status !== 200) return { ok: false, reason: `HTTP ${result.status}` }
  const code = typeof result.json?.code === 'number' ? result.json.code : undefined
  if (code !== 0) return { ok: false, reason: String(result.json?.msg || result.json?.message || `code ${code}`) }
  const credits = parseCredits(result.json)
  if (credits.ok !== true) return credits
  return { ...credits, checkedAt: Date.now() }
}

/* ───────────────────────── 调度：优先账号 ───────────────────────── */

/**
 * 运行时调度包装：把 adapter.accountOrder() 返回的列表按偏好重排，
 * 首选账号排第一，其余保持原顺序作为失败回退。
 */
function ensureScheduler(upstream, llm, logger) {
  if (upstream === undefined || upstream.error !== undefined || llm === undefined) return
  for (const [id, region] of Object.entries(upstream.REGIONS)) {
    if (region === undefined || region === null) continue
    const adapter = adapterFor(llm, region.provider)
    if (adapter === undefined || adapter.__quotaNovaPatched === true) continue
    if (typeof adapter.accountOrder !== 'function') continue
    const original = adapter.accountOrder.bind(adapter)
    adapter.accountOrder = () => {
      const list = original()
      if (!Array.isArray(list) || list.length < 2) return list
      const preferred = readConfig().preferred[id]
      if (typeof preferred !== 'string' || preferred === '') return list
      const index = list.findIndex((slot) => upstream.accountOf(slot) === preferred)
      if (index <= 0) return list
      return [list[index], ...list.slice(0, index), ...list.slice(index + 1)]
    }
    adapter.__quotaNovaPatched = true
    logger?.info?.(`[quota-nova] 调度已接管：${id}（${region.provider}）`)
  }
}

/* ───────────────────────── HTTP ───────────────────────── */

function sendJson(res, status, body) {
  const text = JSON.stringify(body)
  if (res && typeof res.end === 'function') {
    res.statusCode = status
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
    res.end(text)
    return
  }
  return new Response(text, { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })
}

function readBody(req) {
  return new Promise((resolve) => {
    if (req === undefined || req === null) return resolve({})
    let raw = ''
    const done = () => {
      try { resolve(raw.length > 0 ? JSON.parse(raw) : {}) } catch { resolve({}) }
    }
    if (typeof req.on !== 'function') {
      try {
        if (typeof req.body === 'string') return resolve(JSON.parse(req.body))
        if (typeof req.json === 'function') return Promise.resolve(req.json()).then(resolve, () => resolve({}))
      } catch { /* ignore */ }
      return resolve({})
    }
    req.on('data', (chunk) => { raw += chunk; if (raw.length > 64 * 1024) raw = raw.slice(0, 64 * 1024) })
    req.once('end', done)
    req.once('error', () => resolve({}))
  })
}

export function apply(ctx) {
  const optional = (service) => (typeof ctx.get === 'function' ? ctx.get(service) : undefined)
  let cache = { at: 0, data: undefined }

  const queryState = async (upstream) => {
    if (upstream === undefined || upstream.error !== undefined) {
      return { ok: false, degraded: true, reason: upstream?.error ?? 'workbuddy provider not loaded', providers: {}, at: Date.now() }
    }
    const llm = optional('llm')
    ensureScheduler(upstream, llm, ctx.logger)
    const preferred = readConfig().preferred
    const providers = {}
    for (const [id, region] of Object.entries(upstream.REGIONS)) {
      if (region === undefined || region === null) continue
      const slots = upstream.accountSlots(region)
      const adapter = adapterFor(llm, region.provider)
      const rows = []
      for (const slot of slots) {
        const accountId = upstream.accountOf(slot)
        let meta
        try { meta = await upstream.readMeta(ctx, slot) } catch { meta = undefined }
        let credits
        try { credits = await readCredits(ctx, upstream, region, slot) } catch (error) {
          credits = { ok: false, reason: String(error?.message ?? error) }
        }
        rows.push({
          id: accountId,
          nickname: typeof meta?.nickname === 'string' && meta.nickname !== '' ? meta.nickname : accountId,
          expiresAt: typeof meta?.expiresAt === 'number' ? meta.expiresAt : 0,
          credits,
        })
      }
      const preferredId = rows.some((row) => row.id === preferred[id]) ? preferred[id] : ''
      const lastGood = typeof adapter?.lastGoodAccount === 'string' ? adapter.lastGoodAccount : ''
      const active = preferredId !== '' ? preferredId
        : rows.some((row) => row.id === lastGood) ? lastGood
          : rows[0]?.id ?? ''
      providers[id] = {
        id,
        label: region.label,
        provider: region.provider,
        preferred: preferredId,
        lastGood,
        active,
        accounts: rows,
      }
    }
    return { ok: true, degraded: false, providers, at: Date.now() }
  }

  const handler = async (req, res) => {
    // webServer.register 默认 auth='required'：框架已在进入本 handler 前完成
    // 同源栅栏与浏览器会话认证（webserver/authorize），这里无需再判定。
    const url = new URL(String(req?.url ?? '/'), 'http://localhost')
    const action = url.pathname.slice(ROUTE_PREFIX.length).replace(/\/+$/u, '') || '/'
    const method = String(req?.method ?? 'GET').toUpperCase()
    const upstream = await loadUpstream()

    if (action === '/state' && method === 'GET') {
      if (url.searchParams.get('refresh') === '1' || Date.now() - cache.at > STATE_TTL_MS || cache.data === undefined) {
        try {
          cache = { at: Date.now(), data: await queryState(upstream) }
        } catch (error) {
          ctx.logger?.warn?.(`[quota-nova] 读取余额失败：${String(error?.message ?? error)}`)
          return sendJson(res, 500, { ok: false, error: String(error?.message ?? error) })
        }
      }
      return sendJson(res, 200, cache.data)
    }

    if (action === '/refresh' && method === 'POST') {
      cache = { at: 0, data: undefined }
      cache = { at: Date.now(), data: await queryState(upstream) }
      return sendJson(res, 200, cache.data)
    }

    if (action === '/prefer' && method === 'POST') {
      const body = await readBody(req)
      const providerId = String(body?.provider ?? body?.region ?? body?.id ?? 'cn')
      const raw = String(body?.account ?? '')
      const account = raw === 'auto' ? '' : raw
      if (upstream.error !== undefined) return sendJson(res, 200, { ok: false, degraded: true, reason: upstream.error })
      const regionObj = upstream.REGIONS[providerId]
      if (regionObj === undefined || regionObj === null) return sendJson(res, 400, { error: `unknown provider: ${providerId}` })
      const valid = account === '' || upstream.listAccounts(regionObj).some((entry) => entry.id === account)
      if (!valid) return sendJson(res, 400, { error: `unknown account: ${account}` })
      const config = readConfig()
      config.preferred[providerId] = account
      const saved = writeConfig(config)
      try {
        const adapter = adapterFor(optional('llm'), regionObj.provider)
        if (adapter !== undefined) adapter.lastGoodAccount = undefined
      } catch { /* best effort */ }
      cache = { at: 0, data: undefined }
      return sendJson(res, 200, { ok: saved, provider: providerId, account, state: await queryState(upstream) })
    }

    return sendJson(res, 404, { error: 'not found' })
  }

  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: ROUTE_PREFIX, handler }), 'quota-nova: HTTP routes')

  // 上游 adapter 重载后重新接管调度（只做模块解析与内存检查，无网络请求）。
  const timer = setInterval(() => {
    void loadUpstream().then((upstream) => ensureScheduler(upstream, optional('llm'), ctx.logger), () => {})
  }, 30_000)
  timer.unref?.()
  ctx.effect(() => () => clearInterval(timer), 'quota-nova: scheduler re-hook timer')
  const boot = setTimeout(() => {
    void loadUpstream().then((upstream) => ensureScheduler(upstream, optional('llm'), ctx.logger), () => {})
  }, 3_000)
  boot.unref?.()
  ctx.effect(() => () => clearTimeout(boot), 'quota-nova: scheduler boot hook')
  ctx.logger?.info?.('[quota-nova] host ready')
}
