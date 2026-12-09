// Platform integration contract: OAuth device authorization and a membership-checked model grant.
const { setTimeout: delay } = require('node:timers/promises')
const portal = 'https://t.wiselink.cc'
const clientId = 'wiselink-studio'
const audience = 'https://api.wiselink.cc'
const messages = {
  login: '请登录 WiseLink 并授权这台设备。',
  inactive: '当前账号没有有效的 Claude 套餐。请兑换会员码或开通 Plus、Pro 后重新检查。',
  denied: '本次设备授权已取消，可重新登录。',
  expired: '本次授权已过期，请重新登录。',
  quota: '当前套餐的可用额度已用尽，请前往会员中心查看用量。',
  requestBudget: '本次请求超过单次处理预算。请减少上下文后重试。',
  forbidden: '该账号或设备的应用访问权限已被限制，请联系平台。',
  offline: '暂时无法连接会员服务，请检查网络后重试。',
  setup: '平台尚未提供应用所需的授权接口，请联系平台运营方。'
}
class MembershipError extends Error {
  constructor(code) { super(messages[code]); this.code = code }
}
function trusted(url) {
  let parsed
  try { parsed = new URL(url) } catch { throw new MembershipError('setup') }
  if (parsed.origin !== portal || parsed.username || parsed.password || parsed.hash) throw new MembershipError('setup')
  return parsed.href
}
function token(s) { return typeof s === 'string' && s.length && s.length <= 16384 && !/\s/.test(s) }
function seconds(n) { return Number.isSafeInteger(n) && n > 0 && n < 2147483 }

function quotaWindow(value) {
  if (!Number.isSafeInteger(value?.used) || value.used < 0 || !Number.isSafeInteger(value.limit) || value.limit <= 0) return null
  return {used:value.used, limit:value.limit}
}

function accountName(value) {
  return typeof value === 'string' ? value.trim().slice(0, 100) || undefined : undefined
}

function createMembership({store, request = fetch, now = Date.now, sleep = delay}) {
  let config, session, refreshing
  async function call(url, options = {}) {
    let response
    try {
      response = await request(trusted(url), {...options, redirect:'error',
        signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000)})
    } catch { throw new MembershipError('offline') }
    let data
    try { data = await response.json() } catch { throw new MembershipError(response.status >= 500 ? 'offline' : 'setup') }
    return {status:response.status, ok:response.ok, data:data || {}}
  }
  async function discovery() {
    if (config) return config
    const {ok,data} = await call(portal + '/.well-known/oauth-authorization-server')
    if (!ok || data.issuer !== portal) throw new MembershipError('setup')
    config = {device:trusted(data.device_authorization_endpoint), token:trusted(data.token_endpoint), grant:trusted(data.wiselink_membership_endpoint), account:data.wiselink_account_endpoint}
    return config
  }
  const form = (values,signal) => ({method:'POST', body:new URLSearchParams({client_id:clientId,...values}),signal})
  async function accept(data, previous) {
    if (!token(data.access_token) || String(data.token_type).toLowerCase() !== 'bearer' || !seconds(data.expires_in)) throw new MembershipError('setup')
    const refresh = data.refresh_token ?? previous
    if (!token(refresh)) throw new MembershipError('setup')
    if (refresh !== previous) await store.save(refresh)
    session = {access:data.access_token, until:now() + data.expires_in * 1000}
    return session.access
  }
  async function refreshSession() {
    const saved = await store.read()
    if (!saved) throw new MembershipError('login')
    const cfg = await discovery()
    const {ok,data,status} = await call(cfg.token, form({grant_type:'refresh_token',refresh_token:saved}))
    if (!ok) {
      if (data.error === 'invalid_grant') { session = undefined; await store.clear(); throw new MembershipError('login') }
      throw new MembershipError(status >= 500 || status === 429 ? 'offline' : 'setup')
    }
    return accept(data,saved)
  }
  async function access() {
    if (session && session.until > now() + 3000) return session.access
    refreshing ??= refreshSession().finally(()=>{refreshing=undefined})
    return refreshing
  }
  async function login(show, signal) {
    const cfg = await discovery()
    const {ok,data} = await call(cfg.device, form({scope:'offline_access studio.membership'},signal))
    if (!ok || !token(data.device_code) || !token(data.user_code) || !seconds(data.expires_in)) throw new MembershipError('setup')
    const url = new URL(trusted(data.verification_uri_complete ?? data.verification_uri))
    url.searchParams.set('user_code', data.user_code)
    const expires = now() + data.expires_in * 1000
    let interval = (seconds(data.interval) ? data.interval : 5) * 1000
    await show({url: url.href})
    while (now() + interval < expires) {
      await sleep(interval,undefined,{signal})
      const reply = await call(cfg.token,form({grant_type:'urn:ietf:params:oauth:grant-type:device_code',device_code:data.device_code},signal))
      if (reply.ok) { signal?.throwIfAborted(); await accept(reply.data); return }
      if (reply.data.error === 'authorization_pending') continue
      if (reply.data.error === 'slow_down') { interval += 5000; continue }
      if (reply.data.error === 'access_denied') throw new MembershipError('denied')
      if (reply.data.error === 'expired_token') throw new MembershipError('expired')
      throw new MembershipError(reply.status >= 500 ? 'offline' : 'setup')
    }
    throw new MembershipError('expired')
  }
  async function grant() {
    for (let attempt = 0; attempt < 2; attempt++) {
      const bearer = await access()
      const cfg = await discovery()
      const {ok,data,status} = await call(cfg.grant,{method:'POST',headers:{authorization:'Bearer '+bearer,'content-type':'application/json'},body:JSON.stringify({audience})})
      if (status === 401 && attempt === 0) { if (session?.access === bearer) session = undefined; continue }
      if (status === 401) throw new MembershipError('login')
      if (status === 429 && data.error === 'quota_exhausted') throw new MembershipError('quota')
      if (status === 403) throw new MembershipError(data.error === 'membership_required' ? 'inactive' : 'forbidden')
      if (ok && data.membership_status !== 'active') throw new MembershipError('inactive')
      if (!ok) throw new MembershipError(status >= 500 || status === 429 ? 'offline' : 'setup')
      if (data.audience !== audience || !token(data.model_token) || !seconds(data.expires_in) || data.expires_in > 300) throw new MembershipError('setup')
      const end = Date.parse(data.membership_expires_at)
      if (!Number.isFinite(end)) throw new MembershipError('setup')
      if (end <= now()) throw new MembershipError('inactive')
      return data.model_token
    }
  }
  async function account() {
    try {
      const cfg = await discovery()
      if (!cfg.account) return {status:'unavailable'}
      const endpoint = trusted(cfg.account)
      for (let attempt = 0; attempt < 2; attempt++) {
        const bearer = await access()
        const {ok,data,status} = await call(endpoint,{headers:{authorization:'Bearer '+bearer}})
        if (status === 401 && attempt === 0) { if (session?.access === bearer) session = undefined; continue }
        if (status === 401) return {status:'expired'}
        if (status === 403) return {status:'restricted'}
        if (!ok) return {status:'unavailable'}
        const username = accountName(data.user?.username)
        const name = accountName(data.user?.display_name) ?? username
        if (!name) return {status:'unavailable'}
        return {status:'ready', name, ...(username ? {username} : {}), week:quotaWindow(data.usage?.week), month:quotaWindow(data.usage?.month)}
      }
    } catch (error) {
      if (error instanceof MembershipError && error.code === 'login') return {status:'expired'}
    }
    return {status:'unavailable'}
  }
  return {login, grant, account}
}
module.exports = {portal, createMembership, MembershipError}
