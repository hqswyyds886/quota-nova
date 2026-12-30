/**
 * QuotaNova — 多账号额度可视化与调度层（浏览器半身）
 *
 * 在 DeepSeek Harness 输入框右侧挂一枚「星环胶囊」：
 *   ◉ 账号名 · 剩余 1280.5  [优先]
 * 点开是星图面板：同一 provider 下所有已登录账号的余额、占比条与一键「优先调用」。
 *
 * 数据全部来自同源 /quota-nova/* 路由；本插件不接触任何令牌。
 * 手写 ModuleLoader 包，除 shell 自带的 react / react-dom 外零依赖。
 */
window.__ModuleLoader__.load({
  id: 'quota-nova',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useRef, useState } = React

    let createPortal = null
    try {
      const reactDom = require('react-dom')
      if (typeof reactDom?.createPortal === 'function') createPortal = reactDom.createPortal
    } catch { createPortal = null }

    const API = '/quota-nova'
    const WB_PREFIX = '@huai_xin/dsh-workbuddy/'
    const TTL_MS = 60_000

    const isZh = () => {
      try { return String(navigator?.language ?? 'zh-CN').toLowerCase().startsWith('zh') } catch { return true }
    }
    const L = isZh()
    const S = {
      brand: 'QuotaNova',
      loading: L ? '读取星图…' : 'Loading…',
      left: L ? '剩余' : 'left',
      total: L ? '合计剩余' : 'Total left',
      prefer: L ? '优先调用' : 'Use first',
      preferred: L ? '优先中' : 'Preferred',
      auto: L ? '恢复自动调度' : 'Back to auto',
      current: L ? '当前' : 'Now',
      default: L ? '默认' : 'Default',
      refresh: L ? '刷新' : 'Refresh',
      refreshing: L ? '刷新中…' : 'Refreshing…',
      noData: L ? '暂无额度数据' : 'No quota data',
      degraded: L ? 'QuotaNova 未就绪：请确认 WorkBuddy provider 已登录' : 'QuotaNova: WorkBuddy provider is not ready',
      accounts: L ? '账号星图' : 'Account map',
      saved: L ? '已切换，下一条请求起生效' : 'Switched — applies from the next request',
      saveFailed: L ? '保存失败' : 'Save failed',
      readonly: L ? '读取失败' : 'Unavailable',
      hint: L ? '优先账号先接单；额度耗尽 / 限流 / 凭据失效时，其余账号自动接力' : 'Preferred account answers first; others take over on quota, rate-limit or credential failure',
      star: L ? '⭐ 喜欢的话去 GitHub 点个 Star' : '⭐ Enjoying it? Star us on GitHub',
      starUrl: 'https://github.com/hqswyyds886/quota-nova',
    }

    const CSS = `
.qn-pill { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 11px; border-radius: 999px;
  border: 1px solid color-mix(in srgb, #8b9cff 44%, transparent);
  background: linear-gradient(135deg, rgba(124,92,255,.16), rgba(46,230,194,.12));
  color: var(--dsw-alias-label-primary, #e6e8eb); font: inherit; font-size: 12px; line-height: 1; cursor: pointer;
  white-space: nowrap; max-width: 340px; transition: border-color .18s, box-shadow .18s, transform .18s; }
.qn-pill:hover { border-color: #7c5cff; box-shadow: 0 0 0 3px rgba(124,92,255,.16), 0 0 18px rgba(46,230,194,.22); }
.qn-pill:active { transform: scale(.98); }
.qn-pill:focus-visible { outline: 2px solid #7c5cff; outline-offset: 1px; }
.qn-orbit { position: relative; flex: none; width: 10px; height: 10px; border-radius: 50%;
  background: radial-gradient(circle at 35% 35%, #c4b5fd, #7c5cff 60%, #4f46e5); box-shadow: 0 0 8px rgba(124,92,255,.8); }
.qn-orbit::after { content: ''; position: absolute; inset: -3px; border-radius: 50%; border: 1px solid rgba(110,231,255,.55);
  animation: qn-spin 3.2s linear infinite; clip-path: polygon(0 0, 100% 0, 100% 55%, 0 55%); }
.qn-orbit.bad { background: #e5484d; box-shadow: 0 0 8px rgba(229,72,77,.7); }
.qn-orbit.muted { background: #8a8f98; box-shadow: none; }
.qn-orbit.muted::after { display: none; }
@keyframes qn-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .qn-orbit::after { animation: none; } }
.qn-name { font-weight: 650; overflow: hidden; text-overflow: ellipsis; max-width: 116px; }
.qn-sep { color: var(--dsw-alias-label-secondary, #9aa1ab); }
.qn-muted { color: var(--dsw-alias-label-secondary, #9aa1ab); }
.qn-num { font-variant-numeric: tabular-nums; font-weight: 700;
  background: linear-gradient(90deg, #6ee7ff, #a78bfa); -webkit-background-clip: text; background-clip: text; color: transparent; }
.qn-num.bad { background: none; color: #e5484d; -webkit-text-fill-color: #e5484d; }
.qn-tag { font-size: 10.5px; line-height: 16px; padding: 0 6px; border-radius: 6px;
  background: linear-gradient(90deg, rgba(110,231,255,.2), rgba(167,139,250,.22)); color: #8be9ff; font-weight: 600; }
.qn-pop { position: fixed; z-index: 2147483000; width: 328px; max-width: calc(100vw - 16px); padding: 14px 15px 12px;
  border: 1px solid color-mix(in srgb, #8b9cff 38%, transparent); border-radius: 14px;
  background: linear-gradient(180deg, color-mix(in srgb, #1c1e2a 96%, #7c5cff 4%), color-mix(in srgb, var(--dsw-alias-bg-base, #1c1e22) 94%, #0b1020 6%));
  color: var(--dsw-alias-label-primary, #e6e8eb);
  box-shadow: 0 18px 48px rgba(0,0,0,.45), 0 0 0 1px rgba(124,92,255,.12), 0 0 42px rgba(46,230,194,.12);
  font-size: 12.5px; line-height: 1.5; box-sizing: border-box; }
.qn-pop-head { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
.qn-pop-brand { font-weight: 750; letter-spacing: .02em;
  background: linear-gradient(90deg, #6ee7ff, #a78bfa); -webkit-background-clip: text; background-clip: text; color: transparent; }
.qn-pop-sub { font-size: 11px; color: var(--dsw-alias-label-secondary, #9aa1ab); }
.qn-pop-head button { margin-left: auto; font: inherit; font-size: 11px; font-weight: 500; padding: 3px 9px; border-radius: 7px; cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128,138,150,.24)); background: transparent; color: var(--dsw-alias-label-secondary, #9aa1ab);
  transition: border-color .15s, color .15s, background .15s; }
.qn-pop-head button:hover:not(:disabled) { border-color: #7c5cff; color: #a78bfa; background: rgba(124,92,255,.08); }
.qn-pop-head button:disabled { opacity: .5; cursor: default; }
.qn-total { display: flex; align-items: baseline; justify-content: space-between; padding: 8px 0 10px; margin-bottom: 2px;
  border-bottom: 1px solid var(--dsw-alias-border-l2, rgba(128,138,150,.16)); }
.qn-total-label { font-size: 11px; color: var(--dsw-alias-label-secondary, #9aa1ab); }
.qn-total-num { font-size: 19px; font-weight: 750; font-variant-numeric: tabular-nums;
  background: linear-gradient(90deg, #6ee7ff, #a78bfa); -webkit-background-clip: text; background-clip: text; color: transparent; }
.qn-row { display: flex; flex-direction: column; gap: 5px; padding: 8px 0; }
.qn-row + .qn-row { border-top: 1px solid var(--dsw-alias-border-l2, rgba(128,138,150,.13)); }
.qn-row-main { display: flex; align-items: center; gap: 8px; }
.qn-row-name { min-width: 0; flex: 1 1 auto; display: flex; align-items: center; gap: 6px; overflow: hidden; }
.qn-row-name span.n { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 550; }
.qn-row-credits { flex: none; font-variant-numeric: tabular-nums; font-weight: 700; font-size: 13px;
  background: linear-gradient(90deg, #6ee7ff, #a78bfa); -webkit-background-clip: text; background-clip: text; color: transparent; }
.qn-row-credits.bad { background: none; color: #e5484d; -webkit-text-fill-color: #e5484d; }
.qn-bar { height: 4px; border-radius: 999px; background: var(--dsw-alias-border-l2, rgba(128,138,150,.16)); overflow: hidden; }
.qn-bar > i { display: block; height: 100%; border-radius: 999px;
  background: linear-gradient(90deg, #6ee7ff, #a78bfa); transition: width .4s ease; }
.qn-row-btn { flex: none; font: inherit; font-size: 11px; padding: 3px 9px; border-radius: 7px; cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128,138,150,.28)); background: transparent; color: var(--dsw-alias-label-primary, #e6e8eb); white-space: nowrap;
  transition: border-color .15s, color .15s, background .15s; }
.qn-row-btn:hover:not(:disabled) { border-color: #7c5cff; color: #a78bfa; background: rgba(124,92,255,.08); }
.qn-row-btn.on { background: linear-gradient(90deg, rgba(110,231,255,.18), rgba(167,139,250,.2)); border-color: transparent; color: #8be9ff; cursor: default; font-weight: 600; }
.qn-row-btn:disabled { opacity: .6; cursor: default; }
.qn-note { margin-top: 6px; padding-top: 8px; border-top: 1px solid var(--dsw-alias-border-l2, rgba(128,138,150,.13));
  font-size: 11px; color: var(--dsw-alias-label-secondary, #9aa1ab); line-height: 1.6; }
.qn-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 8px; }
.qn-foot a { color: #8be9ff; text-decoration: none; font-size: 11px; }
.qn-foot a:hover { text-decoration: underline; }
.qn-msg { margin-top: 4px; font-size: 11px; color: #6ee7ff; }
.qn-msg.bad { color: #e5484d; }
`

    async function api(path, options) {
      const response = await fetch(`${API}${path}`, {
        headers: { accept: 'application/json', ...(options?.body === undefined ? {} : { 'content-type': 'application/json' }) },
        cache: 'no-store',
        ...options,
      })
      let json = {}
      try { json = await response.json() } catch { json = {} }
      if (!response.ok) throw new Error(json.error ?? `HTTP ${response.status}`)
      return json
    }

    const fmt = (value) => {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
      return String(Math.round(value * 100) / 100)
    }

    function Orbit({ state }) {
      return h('span', { className: `qn-orbit${state === 'ok' ? '' : state === 'empty' ? ' bad' : ' muted'}` })
    }

    function Pill({ provider, providerId, onChanged }) {
      const [open, setOpen] = useState(false)
      const [busy, setBusy] = useState('')
      const [msg, setMsg] = useState(null)
      const [pos, setPos] = useState({ left: 8, bottom: 8 })
      const anchorRef = useRef(null)

      const activeRow = provider.accounts.find((a) => a.id === provider.active) ?? provider.accounts[0]
      const preferred = provider.preferred !== '' && provider.accounts.some((a) => a.id === provider.preferred)
      const total = activeRow?.credits?.ok === true ? activeRow.credits.total : null
      const sum = provider.accounts.reduce((acc, a) => acc + (a.credits?.ok === true && typeof a.credits.total === 'number' ? a.credits.total : 0), 0)
      const max = Math.max(1, ...provider.accounts.map((a) => (a.credits?.ok === true && typeof a.credits.total === 'number' ? a.credits.total : 0)))

      const place = () => {
        const el = anchorRef.current
        if (!el) return
        const rect = el.getBoundingClientRect()
        const width = Math.min(328, window.innerWidth - 16)
        const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
        const bottom = Math.max(8, window.innerHeight - rect.top + 8)
        setPos({ left, bottom, width })
      }

      useEffect(() => {
        if (!open) return undefined
        place()
        const onDown = (event) => {
          if (anchorRef.current && anchorRef.current.contains(event.target)) return
          if (event.target?.closest?.('.qn-pop')) return
          setOpen(false)
        }
        const onKey = (event) => { if (event.key === 'Escape') setOpen(false) }
        document.addEventListener('mousedown', onDown, true)
        document.addEventListener('keydown', onKey)
        window.addEventListener('resize', place)
        return () => {
          document.removeEventListener('mousedown', onDown, true)
          document.removeEventListener('keydown', onKey)
          window.removeEventListener('resize', place)
        }
      }, [open])

      useEffect(() => {
        if (!msg) return undefined
        const timer = setTimeout(() => setMsg(null), 3500)
        return () => clearTimeout(timer)
      }, [msg])

      const choose = async (accountId) => {
        setBusy(accountId || 'auto')
        setMsg(null)
        try {
          const res = await api('/prefer', { method: 'POST', body: JSON.stringify({ provider: providerId, account: accountId || 'auto' }) })
          if (res?.ok === false) throw new Error(res.reason ?? S.saveFailed)
          setMsg({ ok: true, text: S.saved })
          onChanged?.(res?.state)
        } catch (error) {
          setMsg({ ok: false, text: `${S.saveFailed}: ${error?.message ?? error}` })
        } finally {
          setBusy('')
        }
      }

      const refresh = async () => {
        setBusy('refresh')
        setMsg(null)
        try {
          const res = await api('/refresh', { method: 'POST', body: '{}' })
          onChanged?.(res)
        } catch (error) {
          setMsg({ ok: false, text: String(error?.message ?? error) })
        } finally {
          setBusy('')
        }
      }

      const canOpen = provider.accounts.length > 1
      const popover = open ? h('div', {
        className: 'qn-pop',
        style: { left: pos.left, bottom: pos.bottom, width: pos.width ?? 328 },
        role: 'dialog',
        'aria-label': S.accounts,
        onMouseDown: (e) => e.stopPropagation(),
      },
        h('div', { className: 'qn-pop-head' },
          h('span', { className: 'qn-pop-brand' }, S.brand),
          h('span', { className: 'qn-pop-sub' }, provider.label ?? providerId),
          h('button', { type: 'button', onClick: refresh, disabled: busy === 'refresh' },
            busy === 'refresh' ? S.refreshing : `⟳ ${S.refresh}`)),
        h('div', { className: 'qn-total' },
          h('span', { className: 'qn-total-label' }, `${S.total} · ${provider.accounts.length} ${L ? '个账号' : 'accounts'}`),
          h('span', { className: 'qn-total-num' }, fmt(sum))),
        provider.accounts.map((acc) => {
          const isPref = provider.preferred === acc.id
          const isActive = acc.id === provider.active
          const ok = acc.credits?.ok === true
          const value = ok && typeof acc.credits.total === 'number' ? acc.credits.total : 0
          const pct = Math.max(2, Math.round((value / max) * 100))
          return h('div', { key: acc.id, className: 'qn-row' },
            h('div', { className: 'qn-row-main' },
              h('span', { className: 'qn-row-name' },
                h(Orbit, { state: ok ? (value > 0 ? 'ok' : 'empty') : 'muted' }),
                h('span', { className: 'n', title: acc.nickname || acc.id }, acc.nickname || acc.id),
                isActive && !isPref ? h('span', { className: 'qn-tag' }, provider.lastGood === acc.id ? S.current : S.default) : null),
              h('span', { className: `qn-row-credits${ok && value > 0 ? '' : ' bad'}`, title: ok ? `${S.left} ${fmt(value)}` : (acc.credits?.reason ?? S.readonly) },
                ok ? fmt(value) : S.readonly),
              h('button', {
                type: 'button',
                className: `qn-row-btn${isPref ? ' on' : ''}`,
                disabled: isPref || busy !== '',
                onClick: () => { if (!isPref) void choose(acc.id) },
              }, isPref ? `★ ${S.preferred}` : (busy === acc.id ? '…' : S.prefer))),
            h('div', { className: 'qn-bar' }, h('i', { style: { width: `${ok ? pct : 0}%` } })))
        }),
        h('div', { className: 'qn-note' }, S.hint),
        h('div', { className: 'qn-foot' },
          provider.preferred
            ? h('button', { type: 'button', className: 'qn-row-btn', disabled: busy !== '', onClick: () => void choose('auto') }, busy === 'auto' ? '…' : S.auto)
            : h('span', { className: 'qn-muted', style: { fontSize: '11px' } }, L ? '自动调度中' : 'Auto scheduling'),
          h('a', { href: S.starUrl, target: '_blank', rel: 'noreferrer' }, S.star)),
        msg ? h('div', { className: `qn-msg${msg.ok ? '' : ' bad'}` }, msg.text) : null,
      ) : null

      return h(React.Fragment, null,
        h('style', null, CSS),
        h('button', {
          ref: anchorRef,
          type: 'button',
          className: 'qn-pill',
          title: `${S.brand} · ${provider.label ?? providerId} · ${activeRow?.nickname ?? ''} · ${S.left} ${total !== null ? fmt(total) : '—'}`,
          'aria-haspopup': 'dialog',
          'aria-expanded': open,
          onClick: () => { if (canOpen) setOpen((v) => !v) },
          style: canOpen ? undefined : { cursor: 'default' },
        },
          h(Orbit, { state: total === null ? 'muted' : total > 0 ? 'ok' : 'empty' }),
          h('span', { className: 'qn-name' }, activeRow?.nickname || activeRow?.id || '—'),
          h('span', { className: 'qn-sep' }, '·'),
          h('span', { className: 'qn-muted' }, S.left),
          h('span', { className: `qn-num${total !== null && total > 0 ? '' : ' bad'}` }, total !== null ? fmt(total) : '—'),
          preferred ? h('span', { className: 'qn-tag' }, S.preferred) : null,
        ),
        popover && createPortal ? createPortal(popover, document.body) : popover,
      )
    }

    function QuotaNova({ useProjection }) {
      const [state, setState] = useState(null)
      const [error, setError] = useState('')
      const [watched, setWatched] = useState(undefined)
      const lastFetch = useRef(0)
      const alive = useRef(true)

      let projected
      try { projected = typeof useProjection === 'function' ? useProjection('modelSelection') : undefined } catch { projected = undefined }
      const projectedProvider = projected?.next?.provider ?? projected?.lastUsed?.provider ?? undefined
      const provider = typeof projectedProvider === 'string' ? projectedProvider : watched

      // 兜底：替换型模型选择器不写 data-provider-id 时投影仍可用；原生选择器则读 DOM。
      useEffect(() => {
        if (typeof document === 'undefined') return undefined
        const tick = () => {
          const nodes = document.querySelectorAll('span[data-provider-id]')
          let seen
          for (const node of nodes) {
            const id = node.getAttribute('data-provider-id')
            if (typeof id === 'string' && id.length > 0) seen = id
          }
          setWatched((prev) => (prev === seen ? prev : seen))
        }
        tick()
        const timer = setInterval(tick, 2000)
        return () => clearInterval(timer)
      }, [])

      const mounted = typeof provider === 'string' && provider.startsWith(WB_PREFIX)

      const load = async (force) => {
        if (!alive.current) return
        if (!force && Date.now() - lastFetch.current < 20_000) return
        lastFetch.current = Date.now()
        try {
          const next = await api('/state', { method: 'GET' })
          if (!alive.current) return
          setState(next)
          setError(next?.ok === true ? '' : (next?.reason || S.degraded))
        } catch (e) {
          if (alive.current) setError(String(e?.message ?? e))
        }
      }

      useEffect(() => {
        alive.current = true
        if (mounted) void load(true)
        const timer = setInterval(() => { if (mounted) void load(true) }, TTL_MS)
        return () => { alive.current = false; clearInterval(timer) }
      }, [mounted])

      if (!mounted) return null
      const providerId = provider.slice(WB_PREFIX.length)
      const entry = state?.providers?.[providerId]
      if (entry === undefined || !Array.isArray(entry.accounts) || entry.accounts.length === 0) {
        if (error || state?.degraded) {
          return h(React.Fragment, null,
            h('style', null, CSS),
            h('span', { className: 'qn-pill', title: error || S.degraded, style: { cursor: 'default', opacity: .7 } },
              h(Orbit, { state: 'muted' }), h('span', { className: 'qn-muted' }, S.noData)))
        }
        return null
      }
      return h(Pill, { provider: entry, providerId, onChanged: (next) => { if (next?.ok === true) { setState(next); lastFetch.current = Date.now() } else { void load(true) } } })
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        try {
          ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
            name: 'conversation.input.right',
            id: 'quota-nova',
            order: 5,
          }, (props) => h(QuotaNova, props)))
        } catch (failure) {
          try { console.warn('[quota-nova] register failed', failure) } catch { /* ignore */ }
        }
      },
    }
  },
})
