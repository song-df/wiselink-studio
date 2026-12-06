const { MembershipError } = require('./membership.cjs')
const { projectHistory } = require('./history-context.cjs')
const { createServer } = require('node:http')
const { randomBytes } = require('node:crypto')
const { Readable } = require('node:stream')
const { pipeline } = require('node:stream/promises')

const api = 'https://api.wiselink.cc/v1'
const alias = 'wiselink-auto'

function candidates(list) {
  const excluded = /embed|rerank|whisper|tts|transcri|moderation|dall-e|image-gen|video-gen|stable-diffusion/i
  const ids = [...new Set((list.data || []).map(m => m?.id).filter(id =>
    typeof id === 'string' && id.length > 0 && id !== alias && !excluded.test(id)))]
  const rank = id => /deepseek.*(flash|chat)/i.test(id) ? 0 :
    /deepseek|gpt|claude|qwen|gemini|glm|kimi/i.test(id) ? 1 : 2
  return ids.sort((a, b) => rank(a) - rank(b))
}

async function modelCatalog(getToken, request = fetch, signal = AbortSignal.timeout(20000)) {
  const result = await request(api + '/models', {headers:{authorization:'Bearer ' + await getToken()}, redirect:'error', signal})
  if (!result.ok) throw Error('WiseLink 模型目录请求失败（HTTP ' + result.status + '）。请部署者检查服务授权。')
  return candidates(await result.json())
}

async function quotaRejection(response) {
  if (response.status !== 403 && response.status !== 429) return null
  const data = await response.json().catch(() => null)
  const error = data?.error
  if (response.status === 429 && error?.code === 'claude_quota_exhausted') return 'quota'
  if (error?.code !== 'insufficient_user_quota' || typeof error.message !== 'string') return null
  // Only this reservation error guarantees that no upstream call was made.
  if (error.message.includes('额度不足以覆盖本次请求的最高费用')) return 'before-dispatch'
  return error.message.includes('subscription quota insufficient') ? 'quota' : null
}

function automaticModel(models) {
  return models.find(id => id.startsWith('claude/haiku-')) || models[0]
}

async function openGateway(getToken, models, request = fetch) {
  const token = randomBytes(32).toString('hex')
  const initial = typeof models === 'string' ? [models] : models
  let allowed = new Set(initial)
  let selected = automaticModel(initial)

  async function refreshModels(signal) {
    const ids = await modelCatalog(getToken, request, signal)
    allowed = new Set(ids)
    if (!allowed.has(selected)) selected = automaticModel(ids)
    return ids
  }

  async function dispatch(payload, signal) {
    const automatic = payload.model === alias
    const choices = [automatic ? selected : payload.model]
    for (const id of choices) {
      const response = await request(api + '/chat/completions', {
        method:'POST', redirect:'error', headers:{authorization:'Bearer ' + await getToken(), 'content-type':'application/json'},
        body:JSON.stringify({...payload,model:id}), signal
      })
      const rejection = await quotaRejection(response)
      if (!rejection) {
        if (automatic && response.ok && allowed.has(id)) selected = id
        return response
      }
      if (rejection === 'quota') throw new MembershipError('quota')
      if (!automatic) throw new MembershipError('requestBudget')
      if (choices.length === 1 && id.startsWith('claude/')) {
        const alternatives = (await refreshModels(signal)).filter(name => name.startsWith('claude/') && name !== id)
        const first = automaticModel(alternatives)
        if (first) choices.push(first, ...alternatives.filter(name => name !== first))
      }
    }
    throw new MembershipError('requestBudget')
  }

  const server = createServer(async (req, res) => {
    const fail = (status, message) => {
      if (res.headersSent || res.destroyed) return res.destroy()
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { message } }))
    }
    if (req.headers.authorization !== 'Bearer ' + token || req.headers.origin) return fail(403, 'Access denied')
    const controller = new AbortController()
    res.once('close', () => controller.abort())
    try {
      if (req.method === 'GET' && req.url === '/v1/models') {
        const ids = await refreshModels(AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
        res.writeHead(200, {'content-type':'application/json', 'cache-control':'no-store'})
        return res.end(JSON.stringify({object:'list', data:(ids.length ? [alias, ...ids] : []).map(id => ({id, object:'model'}))}))
      }
      if (req.method !== 'POST' || req.url !== '/v1/chat/completions') return fail(404, 'Unknown route')
      const parts = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 32 * 1024 * 1024) return fail(413, '本次请求内容超过客户端的 32 MiB 大小限制。请减少附件或缩短上下文后重试。')
        parts.push(chunk)
      }
      let payload
      try { payload = JSON.parse(Buffer.concat(parts)) } catch { return fail(400, 'Invalid JSON') }
      if (!Array.isArray(payload?.messages)) return fail(400, 'Invalid messages')
      if (payload.model === alias ? !selected : !allowed.has(payload.model)) return fail(400, '当前账号没有此模型，请重新选择。')
      const messages = projectHistory(payload.messages)
      const upstream = await dispatch({...payload,messages}, AbortSignal.any([controller.signal, AbortSignal.timeout(600000)]))
      if (!upstream.ok) {
        if (!upstream.bodyUsed) await upstream.body?.cancel()
        if (upstream.status === 413) return fail(413, '本次请求内容超过服务的大小限制。请减少附件或缩短上下文后重试。')
        return fail(upstream.status, 'WiseLink 请求失败（HTTP ' + upstream.status + '）。')
      }
      if (!upstream.body) return fail(502, 'WiseLink 响应为空。')
      res.writeHead(200, { 'content-type': upstream.headers.get('content-type') || 'application/json', 'cache-control': 'no-store' })
      await pipeline(Readable.fromWeb(upstream.body), res)
    } catch (error) {
      if (error instanceof MembershipError) {
        if (error.code === 'quota') return fail(429, 'insufficient_quota — ' + error.message)
        if (error.code === 'requestBudget') return fail(400, error.message)
        return fail(({inactive:403,forbidden:403,login:401})[error.code] || 503, error.message)
      }
      fail(502, '无法完成 WiseLink 请求。请检查网络。')
    }
  })
  await new Promise((ok, no) => { server.once('error', no); server.listen(0, '127.0.0.1', ok) })
  return { token, baseURL: 'http://127.0.0.1:' + server.address().port + '/v1',
    close() { server.close(); server.closeAllConnections() } }
}

function profile(baseURL, models = []) {
  return [
    { insert: [{ id: 'wiselink-managed-provider', name: '@deepseek-ai/dsh-llm-pi-ai/provider', config: {
      provider: 'wiselink', apiKeyEnv: 'WLS_SESSION_TOKEN', displayName: 'WiseLink 会员', api: 'openai-completions', baseURL,
      models: [{ id: alias, name: 'WiseLink 自动模型' }, ...models.map(id => ({id, name:id}))]
    } }] },
    { id: 'agent-default-model', config: { provider: 'wiselink', model: alias } },
    // Keep the built-in title from the first message; separate title inference can bill even when the chat is refused.
    { id: 'session-title-llm', disabled: true }
  ]
}
module.exports = { alias, candidates, modelCatalog, openGateway, profile }
